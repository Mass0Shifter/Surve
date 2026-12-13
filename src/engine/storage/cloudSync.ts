/**
 * Cloud project library sync (Supabase table `public.projects`, migration 0002).
 *
 * The device library in IndexedDB stays the working copy, so the app keeps working
 * offline. When the user is signed in, projects are mirrored to the cloud so they
 * show up on their other devices, for their firm, and for AI agents (MCP server).
 *
 * Rules
 * - Push: after every local save (debounced), only projects the user owns or that
 *   are already in the cloud. Guest/sample projects stay on the device.
 * - Pull: on sign-in, when the window regains focus (at most once a minute), and
 *   when the device comes back online.
 * - Conflicts: if the same project changed in both places since the last sync, the
 *   cloud copy wins and the device copy is kept as "(copy from this device)".
 * - Deletes are soft in the cloud (deleted_at) so every device removes the project.
 */

import { supabase } from '../../lib/supabase';
import { getCurrentUser } from '../auth/authEngine';
import type { NSurveyBundle } from './nsurvBundle';
import type { StoredProject } from './projectDatabase';
import { NigerianGridBelt } from '../types';

interface CloudSummary {
  id: string;
  owner_user_id: string;
  organization_id: string | null;
  version: number;
  updated_at: string;
  deleted_at: string | null;
}

/** Per project: cloud updated_at and local updatedAt at the last successful sync. */
type SyncState = Record<string, { cloudAt: string; localAt: number }>;

const SAMPLE_ID = 'proj_sample_001';
const STATE_KEY = (uid: string) => `nsurvey_cloud_sync_v1_${uid}`;

let tableMissing = false;
let syncing: Promise<void> | null = null;
let lastPull = 0;
const pushTimers = new Map<string, ReturnType<typeof setTimeout>>();

function readState(uid: string): SyncState {
  try { return JSON.parse(localStorage.getItem(STATE_KEY(uid)) || '{}') as SyncState; } catch { return {}; }
}
function writeState(uid: string, s: SyncState): void {
  try { localStorage.setItem(STATE_KEY(uid), JSON.stringify(s)); } catch { /* storage full */ }
}

function activeUserId(): string | null {
  if (!supabase || tableMissing) return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  return getCurrentUser()?.id ?? null;
}

function noteMissingTable(message: string | undefined): void {
  if (message && /relation .*projects.* does not exist|Could not find the table/i.test(message)) {
    tableMissing = true; // migration 0002 not applied on this server yet: stay local-only
  }
}

function emit(name: string, detail?: unknown): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(name, { detail }));
}

function fromCloud(row: CloudSummary & { bundle: NSurveyBundle }): StoredProject {
  const b = row.bundle;
  return {
    id: row.id,
    title: b.project?.title || 'UNTITLED SURVEY PLAN',
    code: b.project?.code || '',
    clientName: b.project?.clientName || '',
    location: b.project?.location || '',
    surveyFirm: b.project?.surveyFirm || '',
    surveyorName: b.project?.surveyorName || '',
    ownerUserId: row.owner_user_id,
    organizationId: row.organization_id || undefined,
    organizationName: b.scope?.organizationName,
    pointsCount: (b.points ?? []).filter(p => p.role !== 'detail').length,
    parcelsCount: b.parcels?.length ?? 0,
    gridBelt: b.project?.gridBelt || NigerianGridBelt.MID_BELT,
    bundle: b,
    createdAt: Date.parse(row.updated_at),
    updatedAt: Date.parse(row.updated_at)
  };
}

/** Uploads one project. Returns the new cloud updated_at, or null if skipped/failed. */
async function pushNow(p: StoredProject, uid: string): Promise<string | null> {
  if (!supabase || p.id === SAMPLE_ID) return null;
  const state = readState(uid);
  const known = !!state[p.id];
  if (!known && p.ownerUserId !== uid) return null;

  const { data: updated, error: upErr } = await supabase
    .from('projects')
    .update({ bundle: p.bundle, organization_id: p.organizationId ?? null })
    .eq('id', p.id)
    .select('updated_at');
  if (upErr) { noteMissingTable(upErr.message); console.warn('Cloud sync: update failed', upErr.message); return null; }

  let cloudAt = updated?.[0]?.updated_at as string | undefined;
  if (!cloudAt) {
    if (p.ownerUserId !== uid) return null; // no longer allowed to see it
    const { data: inserted, error: insErr } = await supabase
      .from('projects')
      .insert({ id: p.id, owner_user_id: uid, organization_id: p.organizationId ?? null, bundle: p.bundle })
      .select('updated_at')
      .single();
    if (insErr) { noteMissingTable(insErr.message); console.warn('Cloud sync: insert failed', insErr.message); return null; }
    cloudAt = inserted.updated_at as string;
  }
  const s = readState(uid);
  s[p.id] = { cloudAt, localAt: p.updatedAt };
  writeState(uid, s);
  return cloudAt;
}

/** Called by the library after a local save. Debounced per project (autosave fires often). */
export function scheduleCloudPush(p: StoredProject): void {
  const uid = activeUserId();
  if (!uid || p.id === SAMPLE_ID) return;
  clearTimeout(pushTimers.get(p.id));
  pushTimers.set(p.id, setTimeout(async () => {
    pushTimers.delete(p.id);
    const { getProjectFromLibrary } = await import('./projectDatabase');
    const latest = await getProjectFromLibrary(p.id);
    if (latest) await pushNow(latest, uid);
  }, 2500));
}

/** Called by the library after a local delete. */
export async function cloudDelete(projectId: string): Promise<void> {
  const uid = activeUserId();
  if (!uid || !supabase || projectId === SAMPLE_ID) return;
  clearTimeout(pushTimers.get(projectId));
  const state = readState(uid);
  if (!state[projectId]) return; // never synced
  const { error } = await supabase.from('projects').update({ deleted_at: new Date().toISOString() }).eq('id', projectId);
  if (error) { noteMissingTable(error.message); console.warn('Cloud sync: delete failed', error.message); return; }
  delete state[projectId];
  writeState(uid, state);
}

/** Two-way sync of the whole library. Safe to call often; runs one at a time. */
export function syncProjectLibrary(opts: { force?: boolean } = {}): Promise<void> {
  if (syncing) return syncing;
  if (!opts.force && Date.now() - lastPull < 60_000) return Promise.resolve();
  const uid = activeUserId();
  if (!uid || !supabase) return Promise.resolve();
  const sb = supabase;

  syncing = (async () => {
    lastPull = Date.now();
    emit('nsurvey_cloud_sync', { state: 'syncing' });
    const db = await import('./projectDatabase');

    const { data: rows, error } = await sb
      .from('projects')
      .select('id,owner_user_id,organization_id,version,updated_at,deleted_at')
      .order('updated_at', { ascending: false })
      .limit(5000);
    if (error) { noteMissingTable(error.message); throw new Error(error.message); }

    const cloud = new Map((rows as CloudSummary[]).map(r => [r.id, r]));
    const local = new Map((await db.listProjects()).map(p => [p.id, p]));
    const state = readState(uid);
    const toDownload: string[] = [];
    const toPush: StoredProject[] = [];
    const toDeleteLocal: string[] = [];
    const conflictCopies: StoredProject[] = [];

    for (const row of cloud.values()) {
      const mine = local.get(row.id);
      const seen = state[row.id];
      if (row.deleted_at) {
        if (mine && seen) toDeleteLocal.push(row.id);
        delete state[row.id];
        continue;
      }
      if (!mine) { toDownload.push(row.id); continue; }
      const cloudChanged = !seen || seen.cloudAt !== row.updated_at;
      const localChanged = !seen || mine.updatedAt > seen.localAt;
      if (cloudChanged && !localChanged) toDownload.push(row.id);
      else if (localChanged && !cloudChanged) toPush.push(mine);
      else if (cloudChanged && localChanged) {
        if (seen) {
          // Edited in both places: keep the cloud copy, save this device's version alongside it.
          conflictCopies.push({
            ...mine,
            id: `${mine.id}_copy_${Date.now().toString(36)}`,
            title: `${mine.title} (copy from this device)`,
            ownerUserId: uid,
            bundle: { ...mine.bundle, project: { ...mine.bundle.project, title: `${mine.bundle.project.title} (copy from this device)` } },
            updatedAt: Date.now()
          });
        }
        toDownload.push(row.id);
      }
    }

    for (const p of local.values()) {
      if (cloud.has(p.id) || p.id === SAMPLE_ID) continue;
      if (state[p.id]) { delete state[p.id]; continue; } // removed from cloud or access lost: keep on device
      if (p.ownerUserId === uid) toPush.push(p);
    }
    writeState(uid, state);

    // Download in batches (bundles can be large).
    const downloaded: StoredProject[] = [];
    for (let i = 0; i < toDownload.length; i += 20) {
      const ids = toDownload.slice(i, i + 20);
      const { data, error: dlErr } = await sb
        .from('projects')
        .select('id,owner_user_id,organization_id,version,updated_at,deleted_at,bundle')
        .in('id', ids);
      if (dlErr) throw new Error(dlErr.message);
      for (const r of (data ?? []) as (CloudSummary & { bundle: NSurveyBundle })[]) downloaded.push(fromCloud(r));
    }

    if (conflictCopies.length) await db.putProjectsFromCloud(conflictCopies);
    if (downloaded.length) {
      await db.putProjectsFromCloud(downloaded);
      const s = readState(uid);
      for (const p of downloaded) s[p.id] = { cloudAt: cloud.get(p.id)!.updated_at, localAt: p.updatedAt };
      writeState(uid, s);
      emit('nsurvey_cloud_projects_updated', downloaded.map(p => p.id));
    }
    for (const id of toDeleteLocal) await db.deleteProjectFromDeviceOnly(id);
    for (const p of [...toPush, ...conflictCopies]) await pushNow(p, uid);

    emit('nsurvey_cloud_sync', { state: 'done', downloaded: downloaded.length, uploaded: toPush.length + conflictCopies.length });
  })()
    .catch(err => {
      if (!tableMissing) console.warn('Cloud sync failed:', err);
      emit('nsurvey_cloud_sync', { state: tableMissing ? 'off' : 'error' });
    })
    .finally(() => { syncing = null; });

  return syncing;
}

/** True once we know the server has no cloud projects table (sync stays off). */
export function isCloudSyncAvailable(): boolean {
  return !!supabase && !tableMissing;
}

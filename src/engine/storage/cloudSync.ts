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
 * - Conflicts: pushes are version-checked (`update … where version = expected`). If
 *   someone else saved first, or the project changed in both places since the last
 *   sync, nothing is overwritten: a `nsurvey_cloud_conflict` event asks the user to
 *   "Reload" (take the cloud copy) or "Keep mine as a copy".
 * - Sharing (migration 0003): roles come from `my_project_roles`. Viewers never push.
 *   When access to someone else's project is removed, it is dropped from this device
 *   (unsynced edits are kept as the user's own copy) and `nsurvey_cloud_access_removed`
 *   tells the app.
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

/** Per project: cloud updated_at, cloud version and local updatedAt at the last successful sync. */
type SyncState = Record<string, { cloudAt: string; localAt: number; version?: number }>;

/** Same values as sharingApi's ProjectRole (kept local so the API bundle doesn't pull in the sharing UI). */
export type CloudProjectRole = 'OWNER' | 'ORG_OWNER' | 'ORG_ADMIN' | 'ORG_SURVEYOR' | 'ORG_VIEWER' | 'EDITOR' | 'VIEWER';
const READ_ONLY_ROLES: CloudProjectRole[] = ['VIEWER', 'ORG_VIEWER'];
export const isReadOnlyRole = (r: CloudProjectRole | null | undefined) => !!r && READ_ONLY_ROLES.includes(r);

export interface CloudConflict { projectId: string; title: string; cloudAt: string }

const SAMPLE_ID = 'proj_sample_001';
const STATE_KEY = (uid: string) => `nsurvey_cloud_sync_v1_${uid}`;
const ROLES_KEY = (uid: string) => `nsurvey_cloud_roles_v1_${uid}`;

let tableMissing = false;
let syncing: Promise<void> | null = null;
let lastPull = 0;
let rolesRpcMissing = false;
const pushTimers = new Map<string, ReturnType<typeof setTimeout>>();
const conflicts = new Map<string, CloudConflict>();

function readState(uid: string): SyncState {
  try { return JSON.parse(localStorage.getItem(STATE_KEY(uid)) || '{}') as SyncState; } catch { return {}; }
}
function writeState(uid: string, s: SyncState): void {
  try { localStorage.setItem(STATE_KEY(uid), JSON.stringify(s)); } catch { /* storage full */ }
}

function readRoles(uid: string): Record<string, CloudProjectRole> {
  try { return JSON.parse(localStorage.getItem(ROLES_KEY(uid)) || '{}'); } catch { return {}; }
}

/** The signed-in user's role on a cloud project, or null for device-only projects / unknown. */
export function getProjectAccessRole(projectId: string | null | undefined): CloudProjectRole | null {
  const uid = getCurrentUser()?.id;
  if (!uid || !projectId) return null;
  return readRoles(uid)[projectId] ?? null;
}

/** All known roles for the signed-in user (for the library's "Shared with me" section). */
export function getProjectAccessRoles(): Record<string, CloudProjectRole> {
  const uid = getCurrentUser()?.id;
  return uid ? readRoles(uid) : {};
}

export function getCloudConflicts(): CloudConflict[] {
  return [...conflicts.values()];
}

function noteConflict(c: CloudConflict): void {
  const had = conflicts.get(c.projectId);
  conflicts.set(c.projectId, c);
  if (!had || had.cloudAt !== c.cloudAt) emit('nsurvey_cloud_conflict', c);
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

/** Uploads one project. Returns the new cloud updated_at, or null if skipped/failed/conflicted. */
async function pushNow(p: StoredProject, uid: string, opts: { force?: boolean } = {}): Promise<string | null> {
  if (!supabase || p.id === SAMPLE_ID) return null;
  const state = readState(uid);
  const seen = state[p.id];
  if (!seen && p.ownerUserId !== uid) return null;
  if (isReadOnlyRole(readRoles(uid)[p.id])) return null; // viewers never write
  if (conflicts.has(p.id) && !opts.force) return null; // waiting for the user to choose

  // Optimistic concurrency: only overwrite the version this device last saw.
  let q = supabase
    .from('projects')
    .update({ bundle: p.bundle, organization_id: p.organizationId ?? null })
    .eq('id', p.id);
  if (seen?.version !== undefined && !opts.force) q = q.eq('version', seen.version);
  const { data: updated, error: upErr } = await q.select('updated_at,version');
  if (upErr) { noteMissingTable(upErr.message); console.warn('Cloud sync: update failed', upErr.message); return null; }

  let row = updated?.[0] as { updated_at: string; version: number } | undefined;
  if (!row) {
    // Either someone else saved first, the row doesn't exist yet, or access was removed.
    const { data: current } = await supabase.from('projects').select('updated_at,version,deleted_at').eq('id', p.id).maybeSingle();
    if (current && !current.deleted_at) {
      noteConflict({ projectId: p.id, title: p.title, cloudAt: current.updated_at as string });
      return null;
    }
    if (current || p.ownerUserId !== uid) return null; // deleted in the cloud, or no longer allowed to see it
    const { data: inserted, error: insErr } = await supabase
      .from('projects')
      .insert({ id: p.id, owner_user_id: uid, organization_id: p.organizationId ?? null, bundle: p.bundle })
      .select('updated_at,version')
      .single();
    if (insErr) { noteMissingTable(insErr.message); console.warn('Cloud sync: insert failed', insErr.message); return null; }
    row = inserted as { updated_at: string; version: number };
  }
  const s = readState(uid);
  s[p.id] = { cloudAt: row.updated_at, localAt: p.updatedAt, version: row.version };
  writeState(uid, s);
  return row.updated_at;
}

/** Downloads one project from the cloud into the device library (overwriting the local copy). */
async function downloadOne(projectId: string, uid: string): Promise<StoredProject | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('projects')
    .select('id,owner_user_id,organization_id,version,updated_at,deleted_at,bundle')
    .eq('id', projectId)
    .maybeSingle();
  if (error || !data || data.deleted_at) return null;
  const p = fromCloud(data as CloudSummary & { bundle: NSurveyBundle });
  const db = await import('./projectDatabase');
  await db.putProjectsFromCloud([p]);
  const s = readState(uid);
  s[p.id] = { cloudAt: (data as CloudSummary).updated_at, localAt: p.updatedAt, version: (data as CloudSummary).version };
  writeState(uid, s);
  emit('nsurvey_cloud_projects_updated', [p.id]);
  return p;
}

/**
 * Answers a conflict prompt. "reload" takes the cloud copy. "keep_copy" saves this
 * device's version as a new project owned by the user, then takes the cloud copy.
 * Returns the cloud copy (now in the device library) and, for keep_copy, the new copy.
 */
export async function resolveCloudConflict(projectId: string, choice: 'reload' | 'keep_copy'): Promise<{ cloud: StoredProject | null; copy: StoredProject | null }> {
  const uid = activeUserId();
  if (!uid) return { cloud: null, copy: null };
  clearTimeout(pushTimers.get(projectId));
  const db = await import('./projectDatabase');
  let copy: StoredProject | null = null;
  if (choice === 'keep_copy') {
    const mine = await db.getProjectFromLibrary(projectId);
    if (mine) {
      copy = makeOwnCopy(mine, uid, 'my copy');
      await db.putProjectsFromCloud([copy]);
      await pushNow(copy, uid);
    }
  }
  conflicts.delete(projectId);
  const cloud = await downloadOne(projectId, uid);
  emit('nsurvey_cloud_conflict_resolved', { projectId });
  return { cloud, copy };
}

function makeOwnCopy(p: StoredProject, uid: string, suffix: string): StoredProject {
  const title = `${p.title} (${suffix})`;
  return {
    ...p,
    id: `${p.id}_copy_${Date.now().toString(36)}`,
    title,
    ownerUserId: uid,
    organizationId: undefined,
    organizationName: undefined,
    bundle: { ...p.bundle, project: { ...p.bundle.project, title } },
    updatedAt: Date.now()
  };
}

/** Fetches this user's roles on every cloud project they can open (migration 0003). */
async function refreshRoles(uid: string): Promise<Record<string, CloudProjectRole> | null> {
  if (!supabase || rolesRpcMissing) return null;
  const { data, error } = await supabase.rpc('my_project_roles');
  if (error) {
    if (/my_project_roles|function .* does not exist|PGRST202/i.test(error.message + (error.code ?? ''))) rolesRpcMissing = true;
    return null;
  }
  const roles: Record<string, CloudProjectRole> = {};
  for (const r of (data ?? []) as { project_id: string; role: CloudProjectRole }[]) roles[r.project_id] = r.role;
  try { localStorage.setItem(ROLES_KEY(uid), JSON.stringify(roles)); } catch { /* storage full */ }
  emit('nsurvey_cloud_roles', roles);
  return roles;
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
    const roles = (await refreshRoles(uid)) ?? readRoles(uid);
    const state = readState(uid);
    const toDownload: string[] = [];
    const toPush: StoredProject[] = [];
    const toDeleteLocal: string[] = [];
    const keptCopies: StoredProject[] = [];
    const accessRemoved: { id: string; title: string }[] = [];

    for (const row of cloud.values()) {
      const mine = local.get(row.id);
      const seen = state[row.id];
      if (row.deleted_at) {
        if (mine && seen) toDeleteLocal.push(row.id);
        delete state[row.id];
        continue;
      }
      if (!mine) { toDownload.push(row.id); continue; }
      if (seen && seen.version === undefined && seen.cloudAt === row.updated_at) seen.version = row.version;
      const readOnly = isReadOnlyRole(roles[row.id]);
      const cloudChanged = !seen || seen.cloudAt !== row.updated_at;
      const localChanged = !seen || mine.updatedAt > seen.localAt;
      if (readOnly) {
        // Viewers: the cloud copy always wins; there is nothing of theirs to keep.
        if (cloudChanged || localChanged) toDownload.push(row.id);
        conflicts.delete(row.id);
      } else if (cloudChanged && !localChanged) toDownload.push(row.id);
      else if (localChanged && !cloudChanged) toPush.push(mine);
      else if (cloudChanged && localChanged) {
        if (seen) {
          // Edited in both places: ask the user (Reload / Keep mine as a copy).
          noteConflict({ projectId: row.id, title: mine.title, cloudAt: row.updated_at });
        } else {
          toDownload.push(row.id); // first sync on this device: cloud copy wins
        }
      }
    }

    for (const p of local.values()) {
      if (cloud.has(p.id) || p.id === SAMPLE_ID) continue;
      const seen = state[p.id];
      if (seen) {
        delete state[p.id];
        conflicts.delete(p.id);
        if (p.ownerUserId !== uid) {
          // Someone else's project that we can no longer open: access was removed.
          if (p.updatedAt > seen.localAt) keptCopies.push(makeOwnCopy(p, uid, 'kept after access ended'));
          toDeleteLocal.push(p.id);
          accessRemoved.push({ id: p.id, title: p.title });
        }
        continue; // own project removed from the cloud elsewhere: keep on device
      }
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

    if (keptCopies.length) await db.putProjectsFromCloud(keptCopies);
    if (downloaded.length) {
      await db.putProjectsFromCloud(downloaded);
      const s = readState(uid);
      for (const p of downloaded) {
        const c = cloud.get(p.id)!;
        s[p.id] = { cloudAt: c.updated_at, localAt: p.updatedAt, version: c.version };
      }
      writeState(uid, s);
      emit('nsurvey_cloud_projects_updated', downloaded.map(p => p.id));
    }
    for (const id of toDeleteLocal) await db.deleteProjectFromDeviceOnly(id);
    if (accessRemoved.length) emit('nsurvey_cloud_access_removed', { projects: accessRemoved, keptCopies: keptCopies.map(p => p.title) });
    for (const p of [...toPush, ...keptCopies]) await pushNow(p, uid);

    emit('nsurvey_cloud_sync', { state: 'done', downloaded: downloaded.length, uploaded: toPush.length + keptCopies.length });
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

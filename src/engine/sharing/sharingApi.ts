/**
 * Client for project sharing (migration 0003): collaborators, general link access, share
 * links, access requests and the activity log. Every call goes through a security-definer
 * RPC, which checks permissions on the server; nothing here is trusted for access control.
 */
import { supabase, requireSupabase } from '../../lib/supabase';

export type ProjectRole = 'OWNER' | 'ORG_OWNER' | 'ORG_ADMIN' | 'ORG_SURVEYOR' | 'ORG_VIEWER' | 'EDITOR' | 'VIEWER';
export type CollaboratorRole = 'VIEWER' | 'EDITOR';
export type LinkAccess = 'restricted' | 'view' | 'view_request_edit';

export const EDIT_ROLES: ProjectRole[] = ['OWNER', 'ORG_OWNER', 'ORG_ADMIN', 'ORG_SURVEYOR', 'EDITOR'];
export const canEditWithRole = (r: ProjectRole | null | undefined) => !r || EDIT_ROLES.includes(r);

export const ROLE_LABEL: Record<ProjectRole, string> = {
  OWNER: 'Owner',
  ORG_OWNER: 'Firm owner',
  ORG_ADMIN: 'Firm admin',
  ORG_SURVEYOR: 'Firm surveyor',
  ORG_VIEWER: 'Firm viewer',
  EDITOR: 'Editor',
  VIEWER: 'Viewer'
};

export interface ProjectPerson {
  kind: 'owner' | 'org' | 'collaborator';
  id: string | null;
  user_id: string | null;
  email: string;
  full_name: string;
  role: ProjectRole;
  last_opened_at: string | null;
  pending: boolean;
}

export interface ShareLink {
  id: string;
  project_id: string;
  token: string;
  label: string;
  kind: 'project' | 'compare';
  compare_project_id: string | null;
  compare_options: Record<string, unknown>;
  access: 'view' | 'view_request_edit';
  mode: 'live' | 'snapshot';
  show_coordinates: boolean;
  expires_at: string | null;
  revoked_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
  created_at: string;
}

export interface AccessRequest {
  id: string;
  project_id: string;
  project_title: string;
  project_code?: string;
  requester_email?: string;
  requester_name?: string;
  requested_role: CollaboratorRole;
  message?: string;
  status: 'PENDING' | 'APPROVED' | 'DENIED' | 'CANCELLED';
  created_at: string;
  decided_at: string | null;
}

export interface ActivityEntry {
  id: number;
  action: string;
  detail: Record<string, any>;
  created_at: string;
  actor_email: string;
  actor_name: string;
}

export interface ProjectSharingState {
  link_access: LinkAccess;
  editors_can_share: boolean;
  owner_user_id: string;
  title: string;
}

/** Turns "function does not exist" (migration 0003 not applied yet) into a clear message. */
function explain(err: any): Error {
  const msg: string = err?.message || String(err);
  if (/Could not find the function|function .* does not exist|schema cache/i.test(msg)) {
    return new Error('Sharing is not switched on for this SealedPlan server yet (database update 0003 pending).');
  }
  return new Error(msg);
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await requireSupabase().rpc(fn, args);
  if (error) throw explain(error);
  return data as T;
}

export const sharingAvailable = () => !!supabase;

export function shareUrl(token: string): string {
  return `${window.location.origin}/view/${token}`;
}

export function projectUrl(projectId: string): string {
  return `${window.location.origin}/app/?project=${encodeURIComponent(projectId)}`;
}

export async function getSharingState(projectId: string): Promise<ProjectSharingState> {
  const { data, error } = await requireSupabase()
    .from('projects')
    .select('link_access,editors_can_share,owner_user_id,title')
    .eq('id', projectId)
    .maybeSingle();
  if (error) throw explain(error);
  if (!data) throw new Error('This project is not in the cloud yet. Sign in and let it sync, then share it.');
  return data as ProjectSharingState;
}

export const getMyRole = (projectId: string) => rpc<ProjectRole | null>('project_role', { p_project: projectId });
export const listPeople = (projectId: string) => rpc<ProjectPerson[]>('list_project_people', { p_project: projectId });
export const inviteCollaborator = (projectId: string, email: string, role: CollaboratorRole) =>
  rpc<string>('invite_project_collaborator', { p_project: projectId, p_email: email, p_role: role });
export const updateCollaborator = (id: string, role: CollaboratorRole) => rpc<void>('update_project_collaborator', { p_id: id, p_role: role });
export const removeCollaborator = (id: string) => rpc<void>('remove_project_collaborator', { p_id: id });
export const setLinkAccess = (projectId: string, level: LinkAccess) => rpc<void>('set_project_link_access', { p_project: projectId, p_level: level });
export const setEditorsCanShare = (projectId: string, on: boolean) => rpc<void>('set_project_editors_can_share', { p_project: projectId, p_on: on });

export async function listShareLinks(projectId: string): Promise<ShareLink[]> {
  const { data, error } = await requireSupabase()
    .from('project_shares')
    .select('id,project_id,token,label,kind,compare_project_id,compare_options,access,mode,show_coordinates,expires_at,revoked_at,view_count,last_viewed_at,created_at')
    .or(`project_id.eq.${projectId},compare_project_id.eq.${projectId}`)
    .order('created_at', { ascending: false });
  if (error) throw explain(error);
  return (data ?? []) as ShareLink[];
}

export interface CreateShareInput {
  projectId: string;
  label?: string;
  access?: 'view' | 'view_request_edit';
  mode?: 'live' | 'snapshot';
  expiresAt?: string | null;
  kind?: 'project' | 'compare';
  compareProjectId?: string | null;
  showCoordinates?: boolean;
  compareOptions?: Record<string, unknown>;
}

export const createShareLink = (i: CreateShareInput) =>
  rpc<{ id: string; token: string }>('create_project_share', {
    p_project: i.projectId,
    p_label: i.label ?? '',
    p_access: i.access ?? 'view',
    p_mode: i.mode ?? 'live',
    p_expires_at: i.expiresAt ?? null,
    p_kind: i.kind ?? 'project',
    p_compare_project: i.compareProjectId ?? null,
    p_show_coordinates: i.showCoordinates ?? true,
    p_compare_options: i.compareOptions ?? {}
  });
export const revokeShareLink = (id: string) => rpc<void>('revoke_project_share', { p_id: id });

export const requestAccess = (target: string, role: CollaboratorRole, message: string) =>
  rpc<{ id: string; status: string }>('request_project_access', { p_target: target, p_role: role, p_message: message });
export const listAccessRequests = (projectId?: string | null, status: string | null = 'PENDING') =>
  rpc<AccessRequest[]>('list_access_requests', { p_project: projectId ?? null, p_status: status });
export const myAccessRequests = () => rpc<AccessRequest[]>('my_access_requests');
export const decideAccessRequest = (id: string, status: 'APPROVED' | 'DENIED', role?: CollaboratorRole) =>
  rpc<void>('decide_access_request', { p_id: id, p_status: status, p_role: role ?? null });
export const listActivity = (projectId: string, limit = 100) => rpc<ActivityEntry[]>('list_project_activity', { p_project: projectId, p_limit: limit });
export const touchProjectOpen = (projectId: string) => rpc<void>('touch_project_open', { p_project: projectId }).catch(() => undefined);

export async function myProjectRoles(): Promise<Map<string, ProjectRole>> {
  const rows = await rpc<{ project_id: string; role: ProjectRole }[]>('my_project_roles');
  return new Map((rows ?? []).map(r => [r.project_id, r.role]));
}

export async function lastEditor(projectId: string): Promise<{ full_name: string; email: string; updated_at: string } | null> {
  try {
    const rows = await rpc<{ full_name: string; email: string; updated_at: string }[]>('project_last_editor', { p_project: projectId });
    return rows?.[0] ?? null;
  } catch {
    return null;
  }
}

/** Public: resolve a /view/<token> link (works signed out). */
export interface SharedViewResult {
  status: 'ok' | 'restricted';
  can_request?: boolean;
  signed_in?: boolean;
  has_access?: boolean;
  kind?: 'project' | 'compare';
  label?: string;
  access?: 'view' | 'view_request_edit';
  mode?: 'live' | 'snapshot';
  compare_options?: Record<string, unknown>;
  payload?: { a: SharedPayload; b: SharedPayload | null; taken_at: string };
  your_role?: ProjectRole | null;
  project_id?: string;
  compare_project_id?: string | null;
}

export interface SharedPayload {
  project: { title: string; code: string; location: string; gridBelt: number; scale: number; date: string };
  points: import('../types').CoordinatePoint[];
  parcels: import('../types').Parcel[];
  features: import('../types').SiteFeature[];
  coordinatesShifted: boolean;
}

export const getSharedView = (token: string) => rpc<SharedViewResult>('get_shared_view', { p_token: token });

// ─── Pending request remembered through sign-in ──────────────────────────────
const PENDING_KEY = 'nsurvey_pending_access_request';
export interface PendingAccessRequest { target: string; role: CollaboratorRole; message: string; returnTo: string }
export function rememberPendingRequest(r: PendingAccessRequest): void {
  try { sessionStorage.setItem(PENDING_KEY, JSON.stringify(r)); } catch { /* private mode */ }
}
export function takePendingRequest(): PendingAccessRequest | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_KEY);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
export function peekPendingRequest(): PendingAccessRequest | null {
  try { const raw = sessionStorage.getItem(PENDING_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

export function describeActivity(a: ActivityEntry): string {
  const who = a.actor_name || a.actor_email || (a.action === 'view_link' ? 'Someone' : 'A user');
  const d = a.detail || {};
  switch (a.action) {
    case 'edit': return `${who} edited the project`;
    case 'open': return `${who} opened the project`;
    case 'share':
      if (d.editors_can_share !== undefined) return `${who} turned "Editors can share" ${d.editors_can_share ? 'on' : 'off'}`;
      if (d.link) return `${who} created link "${d.label || 'untitled'}" (${d.kind === 'compare' ? 'compare, ' : ''}${d.access === 'view_request_edit' ? 'view + request edit' : 'view only'})`;
      return `${who} shared with ${d.email} as ${String(d.role || '').toLowerCase()}${d.pending ? ' (invite pending)' : ''}`;
    case 'role_change': return `${who} changed ${d.email} from ${String(d.from).toLowerCase()} to ${String(d.to).toLowerCase()}`;
    case 'revoke': return d.link ? `${who} withdrew link "${d.label || 'untitled'}"` : `${who} removed ${d.email}`;
    case 'request': return `${d.email} asked for ${String(d.role).toLowerCase()} access`;
    case 'approve': return `${who} approved ${d.email} as ${String(d.role).toLowerCase()}`;
    case 'deny': return `${who} denied ${d.email}`;
    case 'view_link': return `Link "${d.label || 'untitled'}" was opened`;
    case 'link_access': return `${who} set general access to ${d.level === 'restricted' ? 'restricted' : d.level === 'view' ? 'anyone with the link can view' : 'anyone with the link can view and request edit'}`;
    default: return `${who}: ${a.action}`;
  }
}

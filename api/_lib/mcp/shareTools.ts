import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { McpAuth } from './auth.js';

/**
 * Sharing tools (migration 0003): people, general access, view links and access
 * requests. Everything goes through the same security-definer RPCs the app uses,
 * as the caller, so the database decides who may share what.
 */

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;

const roleSchema = z.enum(['VIEWER', 'EDITOR']);

function ok(data: unknown, note?: string): CallToolResult {
  const text = JSON.stringify(data, null, 2);
  return { content: [{ type: 'text', text: note ? `${note}\n\n${text}` : text }] };
}
function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}
function explain(message: string): string {
  if (/Could not find the function|function .* does not exist|PGRST202|relation .*(project_shares|project_collaborators|project_access_requests).* does not exist|column .*link_access/i.test(message)) {
    return 'Sharing is not switched on for this SealedPlan server yet (database migration 0003).';
  }
  return message;
}
function safe<A>(fn: (args: A) => Promise<CallToolResult>) {
  return async (args: A): Promise<CallToolResult> => {
    try {
      return await fn(args);
    } catch (err) {
      return fail(explain(err instanceof Error ? err.message : 'The request failed.'));
    }
  };
}

export function registerShareTools(server: McpServer, auth: McpAuth, origin: string): void {
  const db = auth.db;
  const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as T;
  };
  const viewUrl = (token: string) => `${origin}/view/${token}`;

  server.registerTool('share_project', {
    title: 'Share a project with someone',
    description: 'Give a person access to a project by email, as VIEWER (read only) or EDITOR. If they have no SealedPlan account yet, access waits for them when they sign up with that email. Only the owner, firm admins, or editors when the owner allows it can share. Confirm the email and role with the user first.',
    inputSchema: { projectId: z.string(), email: z.string().email(), role: roleSchema.default('VIEWER') },
    annotations: WRITE
  }, safe(async ({ projectId, email, role }) => {
    const id = await rpc<string>('invite_project_collaborator', { p_project: projectId, p_email: email, p_role: role });
    return ok({ collaboratorId: id, email: email.toLowerCase(), role }, `Shared with ${email} as ${role.toLowerCase()}.`);
  }));

  server.registerTool('list_collaborators', {
    title: 'Who has access',
    description: 'Everyone with access to a project: the owner, firm members and people it was shared with (with role, pending invites and when they last opened it), plus its general access setting.',
    inputSchema: { projectId: z.string() },
    annotations: RO
  }, safe(async ({ projectId }) => {
    const people = await rpc<unknown[]>('list_project_people', { p_project: projectId });
    const { data } = await db.from('projects').select('link_access,editors_can_share').eq('id', projectId).maybeSingle();
    return ok({ generalAccess: data?.link_access ?? 'restricted', editorsCanShare: data?.editors_can_share ?? false, people });
  }));

  server.registerTool('remove_collaborator', {
    title: 'Remove someone\'s access',
    description: 'Remove a person from a project (by collaborator id from list_collaborators, or by email). They lose access straight away and the project is removed from their devices on next sync. Confirm with the user first.',
    inputSchema: { projectId: z.string(), collaboratorId: z.string().uuid().optional(), email: z.string().email().optional() },
    annotations: DESTRUCTIVE
  }, safe(async ({ projectId, collaboratorId, email }) => {
    let id = collaboratorId;
    if (!id) {
      if (!email) return fail('Give collaboratorId or email.');
      const people = await rpc<{ kind: string; id: string | null; email: string }[]>('list_project_people', { p_project: projectId });
      id = people.find(p => p.kind === 'collaborator' && p.email?.toLowerCase() === email.toLowerCase())?.id ?? undefined;
      if (!id) return fail(`${email} is not a collaborator on this project.`);
    }
    await rpc('remove_project_collaborator', { p_id: id });
    return ok({ removed: id });
  }));

  server.registerTool('set_link_access', {
    title: 'Set general access',
    description: 'General access for a project\'s links: "restricted" (only people with access), "view" (anyone with a view link can view) or "view_request_edit" (can view and ask to edit). A view link never gives more than this. Owner only for some settings. Confirm with the user before opening a project up.',
    inputSchema: { projectId: z.string(), level: z.enum(['restricted', 'view', 'view_request_edit']) },
    annotations: WRITE
  }, safe(async ({ projectId, level }) => {
    await rpc('set_project_link_access', { p_project: projectId, p_level: level });
    return ok({ projectId, generalAccess: level });
  }));

  server.registerTool('create_share_link', {
    title: 'Create a view link',
    description: 'Create a read-only web link (/view/…) for a project, or for a comparison of two projects (kind "compare", needs sharing rights on both). Live links follow edits; snapshots freeze the project as it is now. showCoordinates false shifts positions to a local origin (shapes and areas stay true). The link only works while general access is not "restricted". No CSV download is offered on view links.',
    inputSchema: {
      projectId: z.string(),
      label: z.string().max(120).default(''),
      access: z.enum(['view', 'view_request_edit']).default('view'),
      mode: z.enum(['live', 'snapshot']).default('live'),
      expiresAt: z.string().datetime().optional().describe('ISO date-time; omit for no expiry'),
      showCoordinates: z.boolean().default(true),
      kind: z.enum(['project', 'compare']).default('project'),
      compareProjectId: z.string().optional().describe('Second project (B) for kind "compare"'),
      compareOptions: z.record(z.string(), z.unknown()).optional().describe('Compare settings saved with the link, e.g. {"tolerance":0.1}')
    },
    annotations: WRITE
  }, safe(async (a) => {
    const r = await rpc<{ id: string; token: string }>('create_project_share', {
      p_project: a.projectId, p_label: a.label, p_access: a.access, p_mode: a.mode, p_expires_at: a.expiresAt ?? null,
      p_kind: a.kind, p_compare_project: a.compareProjectId ?? null, p_show_coordinates: a.showCoordinates, p_compare_options: a.compareOptions ?? {}
    });
    const { data } = await db.from('projects').select('link_access').eq('id', a.projectId).maybeSingle();
    const note = data?.link_access === 'restricted'
      ? 'Link created, but general access is "restricted", so people opening it are asked to request access. Use set_link_access to open it up (ask the user first).'
      : 'Link created.';
    return ok({ id: r.id, url: viewUrl(r.token), label: a.label, kind: a.kind, access: a.access, mode: a.mode }, note);
  }));

  server.registerTool('list_share_links', {
    title: 'List view links',
    description: 'A project\'s view links (including comparison links it is part of) with label, access, mode, expiry, whether withdrawn, view count and last viewed.',
    inputSchema: { projectId: z.string(), includeWithdrawn: z.boolean().default(false) },
    annotations: RO
  }, safe(async ({ projectId, includeWithdrawn }) => {
    let q = db.from('project_shares')
      .select('id,token,label,kind,project_id,compare_project_id,access,mode,show_coordinates,expires_at,revoked_at,view_count,last_viewed_at,created_at')
      .or(`project_id.eq.${projectId},compare_project_id.eq.${projectId}`)
      .order('created_at', { ascending: false });
    if (!includeWithdrawn) q = q.is('revoked_at', null);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return ok((data ?? []).map((l: any) => ({ ...l, url: viewUrl(l.token), token: undefined })));
  }));

  server.registerTool('revoke_share_link', {
    title: 'Withdraw a view link',
    description: 'Withdraw a view link (id from list_share_links). Anyone using it sees "restricted" straight away. Confirm with the user first.',
    inputSchema: { linkId: z.string().uuid() },
    annotations: DESTRUCTIVE
  }, safe(async ({ linkId }) => {
    await rpc('revoke_project_share', { p_id: linkId });
    return ok({ withdrawn: linkId });
  }));

  server.registerTool('list_access_requests', {
    title: 'Access requests',
    description: 'Requests from people asking for access to the user\'s projects (all projects they can manage, or one).',
    inputSchema: { projectId: z.string().optional(), status: z.enum(['PENDING', 'APPROVED', 'DENIED', 'CANCELLED']).optional().default('PENDING') },
    annotations: RO
  }, safe(async ({ projectId, status }) => {
    return ok(await rpc('list_access_requests', { p_project: projectId ?? null, p_status: status ?? null }));
  }));

  server.registerTool('decide_access_request', {
    title: 'Approve or deny an access request',
    description: 'Approve (as VIEWER or EDITOR; defaults to what they asked for) or deny an access request. Ask the user before approving.',
    inputSchema: { requestId: z.string().uuid(), decision: z.enum(['APPROVED', 'DENIED']), role: roleSchema.optional() },
    annotations: WRITE
  }, safe(async ({ requestId, decision, role }) => {
    await rpc('decide_access_request', { p_id: requestId, p_status: decision, p_role: role ?? null });
    return ok({ requestId, decision, role: role ?? null });
  }));
}

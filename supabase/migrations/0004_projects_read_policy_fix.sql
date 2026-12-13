-- 0004: fix "new row violates row-level security policy for table projects" on create.
--
-- 0003's select policy on projects was `can_view_project(id)`, which looks the project up
-- by id. During INSERT ... RETURNING (and upsert ... RETURNING, which supabase-js uses)
-- the new row isn't visible to that lookup yet, so the RETURNING check failed and every
-- new project was rejected. Check the row's own columns first, then fall back to the
-- lookup for collaborators.
--
-- The other 0003 policies were checked and don't look their own row up by id:
--   project_collaborators: user_id = auth.uid() or can_view_project(project_id)  (the project, another table)
--   project_shares / project_activity: can_manage_sharing(project_id)            (the project, another table)
--   project_access_requests: requester_id = auth.uid() or can_manage_sharing(project_id)
-- and their rows are only written by security definer RPCs, so they are left as they are.
-- Additive and safe to re-run.

drop policy if exists "projects: read with access" on public.projects;
create policy "projects: read with access" on public.projects
  for select using (
    owner_user_id = auth.uid()
    or (organization_id is not null and public.is_org_member(organization_id))
    or public.can_view_project(id)
  );

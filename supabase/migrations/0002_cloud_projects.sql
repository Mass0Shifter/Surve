-- SealedPlan — cloud project library (sync between devices, org sharing, AI agent access via MCP).
-- Additive only: creates one new table, its policies and triggers. Nothing existing is changed.
--
-- A row holds one project in the same .nsurv bundle shape the app keeps in IndexedDB.
-- Who can see it:   the owner, plus every member of its organization (if it belongs to one).
-- Who can edit it:  the owner, plus org members with role OWNER / ADMIN / SURVEYOR (not VIEWER).
-- Who can delete:   the owner, plus org OWNER / ADMIN. Deletes are soft (deleted_at) so other
--                   devices learn about them on their next sync.

create table if not exists public.projects (
  id text primary key check (char_length(id) between 3 and 100),
  owner_user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete set null,
  title text not null default '',
  code text not null default '',
  client_name text not null default '',
  location text not null default '',
  survey_firm text not null default '',
  surveyor_name text not null default '',
  grid_belt numeric not null default 8.5,
  points_count int not null default 0,
  parcels_count int not null default 0,
  bundle jsonb not null,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  deleted_at timestamptz,
  constraint projects_bundle_size check (octet_length(bundle::text) <= 8 * 1024 * 1024)
);

create index if not exists projects_owner_idx on public.projects(owner_user_id, updated_at desc);
create index if not exists projects_org_idx on public.projects(organization_id, updated_at desc) where organization_id is not null;

alter table public.projects enable row level security;

create or replace function public.can_edit_project(p_owner uuid, p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_owner = auth.uid()
      or (p_org is not null and public.org_role(p_org) in ('OWNER','ADMIN','SURVEYOR'));
$$;

drop policy if exists "projects: read own or org" on public.projects;
create policy "projects: read own or org" on public.projects
  for select using (
    owner_user_id = auth.uid()
    or (organization_id is not null and public.is_org_member(organization_id))
  );

drop policy if exists "projects: insert own" on public.projects;
create policy "projects: insert own" on public.projects
  for insert with check (
    owner_user_id = auth.uid()
    and (organization_id is null or public.org_role(organization_id) in ('OWNER','ADMIN','SURVEYOR'))
  );

drop policy if exists "projects: update own or org editor" on public.projects;
create policy "projects: update own or org editor" on public.projects
  for update using (public.can_edit_project(owner_user_id, organization_id))
  with check (
    public.can_edit_project(owner_user_id, organization_id)
    and (organization_id is null or public.is_org_member(organization_id))
  );

drop policy if exists "projects: delete own or org admin" on public.projects;
create policy "projects: delete own or org admin" on public.projects
  for delete using (
    owner_user_id = auth.uid()
    or (organization_id is not null and public.org_role(organization_id) in ('OWNER','ADMIN'))
  );

-- Keeps the summary columns in step with the bundle, bumps the version on every
-- change, and stops anyone re-assigning a project's owner.
create or replace function public.projects_before_write()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if coalesce(auth.role(), '') <> 'service_role' then
      new.owner_user_id := old.owner_user_id;
      new.created_at := old.created_at;
      -- Only the owner or an org OWNER/ADMIN may soft-delete or restore.
      if new.deleted_at is distinct from old.deleted_at
         and not (old.owner_user_id = auth.uid()
                  or (old.organization_id is not null and public.org_role(old.organization_id) in ('OWNER','ADMIN'))) then
        raise exception 'Only the project owner or a firm admin can delete or restore this project.';
      end if;
    end if;
    new.version := old.version + 1;
  else
    new.version := 1;
    new.created_at := coalesce(new.created_at, now());
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.title := coalesce(new.bundle #>> '{project,title}', new.title, '');
  new.code := coalesce(new.bundle #>> '{project,code}', new.code, '');
  new.client_name := coalesce(new.bundle #>> '{project,clientName}', new.client_name, '');
  new.location := coalesce(new.bundle #>> '{project,location}', new.location, '');
  new.survey_firm := coalesce(new.bundle #>> '{project,surveyFirm}', new.survey_firm, '');
  new.surveyor_name := coalesce(new.bundle #>> '{project,surveyorName}', new.surveyor_name, '');
  new.grid_belt := case when jsonb_typeof(new.bundle #> '{project,gridBelt}') = 'number'
    then (new.bundle #>> '{project,gridBelt}')::numeric else coalesce(new.grid_belt, 8.5) end;
  new.points_count := case when jsonb_typeof(new.bundle -> 'points') = 'array' then jsonb_array_length(new.bundle -> 'points') else 0 end;
  new.parcels_count := case when jsonb_typeof(new.bundle -> 'parcels') = 'array' then jsonb_array_length(new.bundle -> 'parcels') else 0 end;
  return new;
end $$;

drop trigger if exists projects_before_write on public.projects;
create trigger projects_before_write
  before insert or update on public.projects
  for each row execute function public.projects_before_write();

grant select, insert, update, delete on public.projects to authenticated;

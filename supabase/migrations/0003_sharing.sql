-- SealedPlan — Google-Docs-style sharing, access requests, activity log, and features_count.
-- Additive: new tables, new functions, new columns. 0002's four `projects` policies are
-- replaced (drop policy if exists + create policy) and two 0001/0002 functions are
-- redefined with `create or replace` (handle_new_user also claims project invites;
-- projects_before_write also guards sharing fields and counts features).
--
-- Who can do what on a project (project_role):
--   OWNER            the project's owner
--   ORG_OWNER/ADMIN  firm owners/admins (if the project belongs to a firm)
--   ORG_SURVEYOR     firm surveyors
--   ORG_VIEWER       firm viewers
--   EDITOR / VIEWER  direct collaborators (inside or outside the firm)
-- Read:   any role.          Edit: OWNER, ORG_OWNER, ORG_ADMIN, ORG_SURVEYOR, EDITOR.
-- Delete: OWNER, ORG_OWNER, ORG_ADMIN (soft delete, as before).
-- Manage sharing: OWNER, ORG_OWNER, ORG_ADMIN; plus EDITOR/ORG_SURVEYOR when the owner
--   switched on "Editors can share". Only the owner flips that switch.
-- Anonymous visitors never edit. They can only read a link's sanitised payload through
-- get_shared_view(token), and only while the project's general access allows it.

-- ─── Columns on projects ─────────────────────────────────────────────────────
alter table public.projects add column if not exists link_access text not null default 'restricted';
alter table public.projects add column if not exists editors_can_share boolean not null default false;
alter table public.projects add column if not exists features_count int not null default 0;
do $$ begin
  alter table public.projects add constraint projects_link_access_check
    check (link_access in ('restricted','view','view_request_edit'));
exception when duplicate_object then null; end $$;

-- ─── Tables ──────────────────────────────────────────────────────────────────
create table if not exists public.project_collaborators (
  id uuid primary key default gen_random_uuid(),
  project_id text not null references public.projects(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,   -- null while the invite is pending
  email text not null check (email = lower(email)),
  role text not null check (role in ('VIEWER','EDITOR')),
  invited_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  last_opened_at timestamptz,
  unique (project_id, email)
);
create index if not exists project_collab_user_idx on public.project_collaborators(user_id);
create index if not exists project_collab_email_idx on public.project_collaborators(email) where user_id is null;

create table if not exists public.project_shares (
  id uuid primary key default gen_random_uuid(),
  project_id text not null references public.projects(id) on delete cascade,
  token text not null unique check (char_length(token) >= 24),
  label text not null default '' check (char_length(label) <= 120),
  kind text not null default 'project' check (kind in ('project','compare')),
  compare_project_id text references public.projects(id) on delete cascade,
  compare_options jsonb not null default '{}'::jsonb,
  access text not null default 'view' check (access in ('view','view_request_edit')),
  mode text not null default 'live' check (mode in ('live','snapshot')),
  show_coordinates boolean not null default true,
  snapshot jsonb,
  expires_at timestamptz,
  revoked_at timestamptz,
  view_count int not null default 0,
  last_viewed_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  constraint project_shares_compare check ((kind = 'compare') = (compare_project_id is not null))
);
create index if not exists project_shares_project_idx on public.project_shares(project_id);

create table if not exists public.project_access_requests (
  id uuid primary key default gen_random_uuid(),
  project_id text not null references public.projects(id) on delete cascade,
  requester_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  requester_email text not null,
  requested_role text not null check (requested_role in ('VIEWER','EDITOR')),
  message text not null default '' check (char_length(message) <= 500),
  via_share_id uuid references public.project_shares(id) on delete set null,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','DENIED','CANCELLED')),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists project_requests_project_idx on public.project_access_requests(project_id, status);
create index if not exists project_requests_requester_idx on public.project_access_requests(requester_id, created_at desc);

create table if not exists public.project_activity (
  id bigserial primary key,
  project_id text not null references public.projects(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,          -- edit, open, share, role_change, revoke, request, approve, deny, view_link, link_access
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists project_activity_project_idx on public.project_activity(project_id, created_at desc);

alter table public.project_collaborators enable row level security;
alter table public.project_shares enable row level security;
alter table public.project_access_requests enable row level security;
alter table public.project_activity enable row level security;

-- ─── Access helpers ──────────────────────────────────────────────────────────
create or replace function public.project_role(p_project text)
returns text language sql stable security definer set search_path = public as $$
  with p as (select owner_user_id, organization_id from projects where id = p_project),
  roles as (
    select 'OWNER'::text as r, 7 as rank from p where p.owner_user_id = auth.uid()
    union all
    select 'ORG_' || m.role, case m.role when 'OWNER' then 6 when 'ADMIN' then 5 when 'SURVEYOR' then 4 else 2 end
      from p join organization_members m on m.organization_id = p.organization_id and m.user_id = auth.uid()
    union all
    select c.role, case c.role when 'EDITOR' then 3 else 1 end
      from project_collaborators c where c.project_id = p_project and c.user_id = auth.uid()
  )
  select r from roles where auth.uid() is not null order by rank desc limit 1;
$$;

create or replace function public.can_view_project(p_project text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.project_role(p_project) is not null;
$$;

create or replace function public.can_edit_project_v2(p_project text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.project_role(p_project) in ('OWNER','ORG_OWNER','ORG_ADMIN','ORG_SURVEYOR','EDITOR'), false);
$$;

create or replace function public.can_manage_sharing(p_project text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when public.project_role(p_project) in ('OWNER','ORG_OWNER','ORG_ADMIN') then true
    when public.project_role(p_project) in ('EDITOR','ORG_SURVEYOR')
      then coalesce((select editors_can_share from projects where id = p_project), false)
    else false end;
$$;

create or replace function public.log_project_activity(p_project text, p_action text, p_detail jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into project_activity(project_id, actor_id, action, detail) values (p_project, auth.uid(), p_action, coalesce(p_detail, '{}'::jsonb));
$$;

-- ─── projects: replace 0002's policies ──────────────────────────────────────
drop policy if exists "projects: read own or org" on public.projects;
drop policy if exists "projects: read with access" on public.projects;
create policy "projects: read with access" on public.projects
  for select using (public.can_view_project(id));

drop policy if exists "projects: insert own" on public.projects;
create policy "projects: insert own" on public.projects
  for insert with check (
    owner_user_id = auth.uid()
    and (organization_id is null or public.org_role(organization_id) in ('OWNER','ADMIN','SURVEYOR'))
  );

drop policy if exists "projects: update own or org editor" on public.projects;
drop policy if exists "projects: update editors" on public.projects;
create policy "projects: update editors" on public.projects
  for update using (public.can_edit_project_v2(id))
  with check (public.can_edit_project_v2(id));

drop policy if exists "projects: delete own or org admin" on public.projects;
create policy "projects: delete own or org admin" on public.projects
  for delete using (public.project_role(id) in ('OWNER','ORG_OWNER','ORG_ADMIN'));

-- Same as 0002, plus: guards for owner/org/sharing fields, features_count, and an
-- (at most every 10 minutes per person) 'edit' entry in the activity log.
create or replace function public.projects_before_write()
returns trigger language plpgsql set search_path = public as $$
declare
  r text;
begin
  if tg_op = 'UPDATE' then
    if coalesce(auth.role(), '') <> 'service_role' then
      r := public.project_role(old.id);
      new.owner_user_id := old.owner_user_id;
      new.created_at := old.created_at;
      -- Only the owner or an org OWNER/ADMIN may soft-delete or restore.
      if new.deleted_at is distinct from old.deleted_at and coalesce(r, '') not in ('OWNER','ORG_OWNER','ORG_ADMIN') then
        raise exception 'Only the project owner or a firm admin can delete or restore this project.';
      end if;
      -- Moving a project between firms: owner or firm admin, into a firm where they can add projects.
      if new.organization_id is distinct from old.organization_id then
        if coalesce(r, '') not in ('OWNER','ORG_OWNER','ORG_ADMIN') then
          raise exception 'Only the project owner or a firm admin can move this project.';
        end if;
        if new.organization_id is not null and coalesce(public.org_role(new.organization_id), '') not in ('OWNER','ADMIN','SURVEYOR') then
          raise exception 'You can only move a project into a firm where you can add projects.';
        end if;
      end if;
      if new.link_access is distinct from old.link_access and not public.can_manage_sharing(old.id) then
        raise exception 'You are not allowed to change who can open this project.';
      end if;
      if new.editors_can_share is distinct from old.editors_can_share and coalesce(r, '') <> 'OWNER' then
        raise exception 'Only the project owner can change "Editors can share".';
      end if;
    end if;
    -- Sharing switches alone don't count as an edit (no version bump, so open editors aren't
    -- told the project changed under them).
    if new.bundle is distinct from old.bundle or new.deleted_at is distinct from old.deleted_at
       or new.organization_id is distinct from old.organization_id then
      new.version := old.version + 1;
      new.updated_at := now();
      new.updated_by := coalesce(auth.uid(), new.updated_by);
    else
      new.version := old.version;
      new.updated_at := old.updated_at;
      new.updated_by := old.updated_by;
    end if;
  else
    new.version := 1;
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    new.created_at := coalesce(new.created_at, now());
    if coalesce(auth.role(), '') <> 'service_role' then
      new.link_access := 'restricted';
      new.editors_can_share := false;
    end if;
  end if;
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
  new.features_count := case when jsonb_typeof(new.bundle -> 'features') = 'array' then jsonb_array_length(new.bundle -> 'features') else 0 end;
  return new;
end $$;

create or replace function public.projects_after_update_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.bundle is distinct from old.bundle and not exists (
    select 1 from project_activity a
     where a.project_id = new.id and a.actor_id = auth.uid() and a.action = 'edit'
       and a.created_at > now() - interval '10 minutes'
  ) then
    insert into project_activity(project_id, actor_id, action, detail) values (new.id, auth.uid(), 'edit', jsonb_build_object('version', new.version));
  end if;
  return null;
end $$;

drop trigger if exists projects_after_update_log on public.projects;
create trigger projects_after_update_log
  after update on public.projects
  for each row execute function public.projects_after_update_log();

-- ─── Policies on the new tables (reads only; writes go through the RPCs) ────
drop policy if exists "collaborators: read with access" on public.project_collaborators;
create policy "collaborators: read with access" on public.project_collaborators
  for select using (user_id = auth.uid() or public.can_view_project(project_id));

drop policy if exists "shares: managers read" on public.project_shares;
create policy "shares: managers read" on public.project_shares
  for select using (public.can_manage_sharing(project_id));

drop policy if exists "requests: own or approvers read" on public.project_access_requests;
create policy "requests: own or approvers read" on public.project_access_requests
  for select using (requester_id = auth.uid() or public.can_manage_sharing(project_id));

drop policy if exists "activity: managers read" on public.project_activity;
create policy "activity: managers read" on public.project_activity
  for select using (public.can_manage_sharing(project_id));

-- ─── Collaborators ───────────────────────────────────────────────────────────
create or replace function public.invite_project_collaborator(p_project text, p_email text, p_role text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  e text := lower(trim(p_email));
  uid uuid;
  owner uuid;
  rid uuid;
begin
  if not public.can_manage_sharing(p_project) then raise exception 'You are not allowed to share this project.'; end if;
  if p_role not in ('VIEWER','EDITOR') then raise exception 'Role must be VIEWER or EDITOR.'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address.'; end if;
  select owner_user_id into owner from projects where id = p_project;
  select id into uid from auth.users where lower(email) = e;
  if uid is not null and uid = owner then raise exception 'That is the project owner.'; end if;
  insert into project_collaborators(project_id, user_id, email, role)
  values (p_project, uid, e, p_role)
  on conflict (project_id, email) do update set role = excluded.role
  returning id into rid;
  perform public.log_project_activity(p_project, 'share', jsonb_build_object('email', e, 'role', p_role, 'pending', uid is null));
  return rid;
end $$;

create or replace function public.update_project_collaborator(p_id uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare c project_collaborators;
begin
  select * into c from project_collaborators where id = p_id;
  if c.id is null or not public.can_manage_sharing(c.project_id) then raise exception 'Not allowed.'; end if;
  if p_role not in ('VIEWER','EDITOR') then raise exception 'Role must be VIEWER or EDITOR.'; end if;
  update project_collaborators set role = p_role where id = p_id;
  perform public.log_project_activity(c.project_id, 'role_change', jsonb_build_object('email', c.email, 'from', c.role, 'to', p_role));
end $$;

create or replace function public.remove_project_collaborator(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c project_collaborators;
begin
  select * into c from project_collaborators where id = p_id;
  if c.id is null then raise exception 'Not found.'; end if;
  -- Managers can remove anyone; a collaborator can always leave.
  if not (public.can_manage_sharing(c.project_id) or c.user_id = auth.uid()) then raise exception 'Not allowed.'; end if;
  delete from project_collaborators where id = p_id;
  perform public.log_project_activity(c.project_id, 'revoke', jsonb_build_object('email', c.email, 'role', c.role));
end $$;

create or replace function public.list_project_people(p_project text)
returns table(kind text, id uuid, user_id uuid, email text, full_name text, role text, last_opened_at timestamptz, pending boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_view_project(p_project) then raise exception 'Not allowed.'; end if;
  return query
    select 'owner'::text, null::uuid, p.owner_user_id, pr.email, pr.full_name, 'OWNER'::text, null::timestamptz, false
      from projects p left join profiles pr on pr.id = p.owner_user_id where p.id = p_project
    union all
    select 'org', m.id, m.user_id, m.email, m.full_name, 'ORG_' || m.role, null::timestamptz, m.user_id is null
      from projects p join organization_members m on m.organization_id = p.organization_id
     where p.id = p_project and m.user_id is distinct from p.owner_user_id
    union all
    select 'collaborator', c.id, c.user_id, c.email, coalesce(pr.full_name, ''), c.role, c.last_opened_at, c.user_id is null
      from project_collaborators c left join profiles pr on pr.id = c.user_id where c.project_id = p_project;
end $$;

-- Projects shared with the caller and the caller's role on every project they can see.
create or replace function public.my_project_roles()
returns table(project_id text, role text)
language sql stable security definer set search_path = public as $$
  select p.id, public.project_role(p.id) from projects p
   where p.owner_user_id = auth.uid()
      or exists (select 1 from organization_members m where m.organization_id = p.organization_id and m.user_id = auth.uid())
      or exists (select 1 from project_collaborators c where c.project_id = p.id and c.user_id = auth.uid());
$$;

create or replace function public.touch_project_open(p_project text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update project_collaborators set last_opened_at = now() where project_id = p_project and user_id = auth.uid();
  if found and not exists (select 1 from project_activity a where a.project_id = p_project and a.actor_id = auth.uid()
                             and a.action = 'open' and a.created_at > now() - interval '1 hour') then
    perform public.log_project_activity(p_project, 'open', '{}'::jsonb);
  end if;
end $$;

create or replace function public.project_last_editor(p_project text)
returns table(full_name text, email text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select coalesce(pr.full_name, ''), coalesce(pr.email, ''), p.updated_at
    from projects p left join profiles pr on pr.id = p.updated_by
   where p.id = p_project and public.can_view_project(p_project);
$$;

create or replace function public.claim_project_invites()
returns int language plpgsql security definer set search_path = public as $$
declare n int; e text;
begin
  select lower(email) into e from auth.users where id = auth.uid();
  if e is null then return 0; end if;
  update project_collaborators set user_id = auth.uid() where user_id is null and email = e;
  get diagnostics n = row_count;
  return n;
end $$;

-- Same as 0001, plus claiming pending project invites.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, email, full_name, title, surcon_number, nis_chapter, phone, company_name)
  values (
    new.id, lower(new.email),
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.raw_user_meta_data->>'title', 'Surv.'),
    new.raw_user_meta_data->>'surcon_number',
    new.raw_user_meta_data->>'nis_chapter',
    new.raw_user_meta_data->>'phone',
    new.raw_user_meta_data->>'company_name'
  ) on conflict (id) do nothing;
  update organization_members set user_id = new.id
   where user_id is null and lower(email) = lower(new.email);
  update project_collaborators set user_id = new.id
   where user_id is null and email = lower(new.email);
  return new;
end $$;

-- ─── General link access and link rows ───────────────────────────────────────
create or replace function public.set_project_link_access(p_project text, p_level text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage_sharing(p_project) then raise exception 'You are not allowed to change who can open this project.'; end if;
  if p_level not in ('restricted','view','view_request_edit') then raise exception 'Unknown access level.'; end if;
  update projects set link_access = p_level where id = p_project;
  perform public.log_project_activity(p_project, 'link_access', jsonb_build_object('level', p_level));
end $$;

create or replace function public.set_project_editors_can_share(p_project text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.project_role(p_project) is distinct from 'OWNER' then raise exception 'Only the project owner can change this.'; end if;
  update projects set editors_can_share = p_on where id = p_project;
  perform public.log_project_activity(p_project, 'share', jsonb_build_object('editors_can_share', p_on));
end $$;

-- What a link may show: title block basics, points, plots (no owner names), features.
-- No surveyor phone/address/client, TDP settings, notes or seals. With show_coordinates
-- off, coordinates are shifted to a local origin (shape and sizes stay true).
-- p_also: the other project of a comparison, so both are shifted by the same origin
-- when coordinates are hidden (shapes and differences stay true, positions don't).
create or replace function public.sanitize_project_bundle(b jsonb, p_show_coordinates boolean, p_also jsonb default null)
returns jsonb language plpgsql immutable set search_path = public as $$
declare
  e0 numeric := 0; n0 numeric := 0;
  pts jsonb;
begin
  if not p_show_coordinates then
    select coalesce(min((p->>'easting')::numeric), 0), coalesce(min((p->>'northing')::numeric), 0)
      into e0, n0
      from jsonb_array_elements(coalesce(b->'points', '[]'::jsonb) || coalesce(p_also->'points', '[]'::jsonb)) p;
  end if;
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', p->>'id',
           'easting', (p->>'easting')::numeric - e0,
           'northing', (p->>'northing')::numeric - n0,
           'elevation', p->'elevation',
           'code', p->'code',
           'description', p->'description',
           'isControl', p->'isControl',
           'role', p->'role',
           'hidden', p->'hidden'))), '[]'::jsonb)
    into pts from jsonb_array_elements(coalesce(b->'points', '[]'::jsonb)) p;
  return jsonb_build_object(
    'project', jsonb_build_object(
      'title', coalesce(b #>> '{project,title}', ''),
      'code', coalesce(b #>> '{project,code}', ''),
      'location', coalesce(b #>> '{project,location}', ''),
      'gridBelt', coalesce(b #> '{project,gridBelt}', '8.5'::jsonb),
      'scale', coalesce(b #> '{project,scale}', '1000'::jsonb),
      'date', coalesce(b #>> '{project,date}', '')),
    'points', pts,
    'parcels', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', x->>'id', 'plotNumber', x->>'plotNumber', 'blockNumber', x->'blockNumber',
        'pointIds', x->'pointIds', 'color', x->'color', 'hidden', x->'hidden')))
      from jsonb_array_elements(coalesce(b->'parcels', '[]'::jsonb)) x), '[]'::jsonb),
    'features', coalesce(b->'features', '[]'::jsonb),
    'coordinatesShifted', not p_show_coordinates
  );
end $$;

create or replace function public.create_project_share(
  p_project text,
  p_label text default '',
  p_access text default 'view',
  p_mode text default 'live',
  p_expires_at timestamptz default null,
  p_kind text default 'project',
  p_compare_project text default null,
  p_show_coordinates boolean default true,
  p_compare_options jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t text := replace(gen_random_uuid()::text, '-', '') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  sid uuid;
  snap jsonb;
begin
  if not public.can_manage_sharing(p_project) then raise exception 'You are not allowed to share this project.'; end if;
  if p_kind = 'compare' then
    if p_compare_project is null or not public.can_manage_sharing(p_compare_project) then
      raise exception 'You need sharing rights on both projects to share a comparison.';
    end if;
  elsif p_compare_project is not null then
    raise exception 'Only compare links take a second project.';
  end if;
  if p_access not in ('view','view_request_edit') then raise exception 'Unknown access level.'; end if;
  if p_mode not in ('live','snapshot') then raise exception 'Unknown link mode.'; end if;
  if p_mode = 'snapshot' then
    select jsonb_build_object('a', public.sanitize_project_bundle(a.bundle, p_show_coordinates, b.bundle),
                              'b', case when p_kind = 'compare' then public.sanitize_project_bundle(b.bundle, p_show_coordinates, a.bundle) end,
                              'taken_at', now())
      into snap from projects a left join projects b on b.id = p_compare_project where a.id = p_project;
  end if;
  insert into project_shares(project_id, token, label, kind, compare_project_id, compare_options, access, mode, show_coordinates, snapshot, expires_at)
  values (p_project, t, left(coalesce(p_label, ''), 120), p_kind, p_compare_project, coalesce(p_compare_options, '{}'::jsonb), p_access, p_mode, p_show_coordinates, snap, p_expires_at)
  returning id into sid;
  perform public.log_project_activity(p_project, 'share', jsonb_build_object('link', sid, 'label', p_label, 'access', p_access, 'kind', p_kind));
  return jsonb_build_object('id', sid, 'token', t);
end $$;

create or replace function public.revoke_project_share(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s project_shares;
begin
  select * into s from project_shares where id = p_id;
  if s.id is null or not public.can_manage_sharing(s.project_id) then raise exception 'Not allowed.'; end if;
  update project_shares set revoked_at = coalesce(revoked_at, now()) where id = p_id;
  perform public.log_project_activity(s.project_id, 'revoke', jsonb_build_object('link', p_id, 'label', s.label));
end $$;

create or replace function public.access_rank(level text)
returns int language sql immutable as $$
  select case level when 'view_request_edit' then 2 when 'view' then 1 else 0 end;
$$;

-- Public read for /view/<token>. Granted to anon. Returns only sanitised data, and only
-- when the link is live and the project's general access allows it.
create or replace function public.get_shared_view(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s project_shares;
  a projects;
  b projects;
  lvl int;
  my_role text;
  payload jsonb;
begin
  select * into s from project_shares where token = p_token;
  if s.id is null or s.revoked_at is not null or (s.expires_at is not null and s.expires_at < now()) then
    return jsonb_build_object('status', 'restricted', 'can_request', false);
  end if;
  select * into a from projects where id = s.project_id;
  if a.id is null or a.deleted_at is not null then
    return jsonb_build_object('status', 'restricted', 'can_request', false);
  end if;
  lvl := least(public.access_rank(s.access), public.access_rank(a.link_access));
  if s.kind = 'compare' then
    select * into b from projects where id = s.compare_project_id;
    if b.id is null or b.deleted_at is not null then
      return jsonb_build_object('status', 'restricted', 'can_request', false);
    end if;
    lvl := least(lvl, public.access_rank(b.link_access));
  end if;
  my_role := public.project_role(a.id);
  if lvl = 0 then
    -- Restricted: say nothing about the project (not even its title) until access is granted.
    return jsonb_build_object('status', 'restricted', 'can_request', true, 'signed_in', auth.uid() is not null,
                              'has_access', my_role is not null, 'project_id', case when my_role is not null then a.id end);
  end if;

  update project_shares set view_count = view_count + 1, last_viewed_at = now() where id = s.id;
  if not exists (select 1 from project_activity x where x.project_id = a.id and x.action = 'view_link'
                   and x.detail->>'link' = s.id::text and x.created_at > now() - interval '10 minutes') then
    insert into project_activity(project_id, actor_id, action, detail)
    values (a.id, auth.uid(), 'view_link', jsonb_build_object('link', s.id, 'label', s.label));
  end if;

  if s.mode = 'snapshot' and s.snapshot is not null then
    payload := s.snapshot;
  else
    payload := jsonb_build_object('a', public.sanitize_project_bundle(a.bundle, s.show_coordinates, b.bundle),
                                  'b', case when s.kind = 'compare' then public.sanitize_project_bundle(b.bundle, s.show_coordinates, a.bundle) end,
                                  'taken_at', a.updated_at);
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'kind', s.kind,
    'label', s.label,
    'access', case lvl when 2 then 'view_request_edit' else 'view' end,
    'mode', s.mode,
    'compare_options', s.compare_options,
    'payload', payload,
    'signed_in', auth.uid() is not null,
    'your_role', my_role,
    'project_id', a.id,
    'compare_project_id', s.compare_project_id
  );
end $$;

-- ─── Access requests ─────────────────────────────────────────────────────────
-- p_target is a share token or a project id. Ask once per project per 24 h.
create or replace function public.request_project_access(p_target text, p_role text, p_message text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  pid text;
  sid uuid;
  e text;
  cur text;
  rid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to request access.'; end if;
  if p_role not in ('VIEWER','EDITOR') then raise exception 'Ask for VIEWER or EDITOR access.'; end if;
  select s.project_id, s.id into pid, sid from project_shares s
   where s.token = p_target and s.revoked_at is null and (s.expires_at is null or s.expires_at > now());
  if pid is null then
    select id into pid from projects where id = p_target and deleted_at is null;
  end if;
  if pid is null then raise exception 'This link or project is not available.'; end if;
  cur := public.project_role(pid);
  if cur is not null and (p_role = 'VIEWER' or cur in ('OWNER','ORG_OWNER','ORG_ADMIN','ORG_SURVEYOR','EDITOR')) then
    raise exception 'You already have this access.';
  end if;
  if exists (select 1 from project_access_requests r where r.project_id = pid and r.requester_id = auth.uid()
               and (r.status = 'PENDING' or r.created_at > now() - interval '24 hours')) then
    raise exception 'You already asked for access to this project in the last 24 hours. The owner has been told.';
  end if;
  select lower(email) into e from auth.users where id = auth.uid();
  insert into project_access_requests(project_id, requester_id, requester_email, requested_role, message, via_share_id)
  values (pid, auth.uid(), e, p_role, left(coalesce(p_message, ''), 500), sid)
  returning id into rid;
  perform public.log_project_activity(pid, 'request', jsonb_build_object('email', e, 'role', p_role, 'request', rid));
  return jsonb_build_object('id', rid, 'status', 'PENDING');
end $$;

create or replace function public.list_access_requests(p_project text default null, p_status text default 'PENDING')
returns table(id uuid, project_id text, project_title text, project_code text, requester_email text, requester_name text,
              requested_role text, message text, status text, created_at timestamptz, decided_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.project_id, p.title, p.code, r.requester_email, coalesce(pr.full_name, ''), r.requested_role, r.message,
         r.status, r.created_at, r.decided_at
    from project_access_requests r
    join projects p on p.id = r.project_id
    left join profiles pr on pr.id = r.requester_id
   where (p_project is null or r.project_id = p_project)
     and (p_status is null or r.status = p_status)
     and p.deleted_at is null
     and public.can_manage_sharing(r.project_id)
   order by r.created_at desc
   limit 200;
$$;

-- The caller's own requests. The project title stays hidden until approved.
create or replace function public.my_access_requests()
returns table(id uuid, project_id text, project_title text, requested_role text, status text, created_at timestamptz, decided_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.project_id, case when r.status = 'APPROVED' then p.title else 'a SealedPlan project' end,
         r.requested_role, r.status, r.created_at, r.decided_at
    from project_access_requests r join projects p on p.id = r.project_id
   where r.requester_id = auth.uid()
   order by r.created_at desc limit 50;
$$;

create or replace function public.decide_access_request(p_id uuid, p_status text, p_role text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  r project_access_requests;
  role_to_grant text;
begin
  select * into r from project_access_requests where id = p_id;
  if r.id is null or not public.can_manage_sharing(r.project_id) then raise exception 'Not allowed.'; end if;
  if r.status <> 'PENDING' then raise exception 'This request was already answered.'; end if;
  if p_status not in ('APPROVED','DENIED') then raise exception 'Answer APPROVED or DENIED.'; end if;
  if p_status = 'APPROVED' then
    role_to_grant := coalesce(p_role, r.requested_role);
    if role_to_grant not in ('VIEWER','EDITOR') then raise exception 'Role must be VIEWER or EDITOR.'; end if;
    insert into project_collaborators(project_id, user_id, email, role)
    values (r.project_id, r.requester_id, r.requester_email, role_to_grant)
    on conflict (project_id, email) do update set role = excluded.role, user_id = excluded.user_id;
  end if;
  update project_access_requests
     set status = p_status, decided_by = auth.uid(), decided_at = now()
   where id = p_id;
  perform public.log_project_activity(r.project_id, case p_status when 'APPROVED' then 'approve' else 'deny' end,
    jsonb_build_object('email', r.requester_email, 'role', coalesce(role_to_grant, r.requested_role), 'request', p_id));
end $$;

create or replace function public.cancel_access_request(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update project_access_requests set status = 'CANCELLED', decided_at = now()
   where id = p_id and requester_id = auth.uid() and status = 'PENDING';
$$;

create or replace function public.list_project_activity(p_project text, p_limit int default 100)
returns table(id bigint, action text, detail jsonb, created_at timestamptz, actor_email text, actor_name text)
language sql stable security definer set search_path = public as $$
  select a.id, a.action, a.detail, a.created_at, coalesce(pr.email, ''), coalesce(pr.full_name, '')
    from project_activity a left join profiles pr on pr.id = a.actor_id
   where a.project_id = p_project and public.can_manage_sharing(p_project)
   order by a.created_at desc
   limit least(greatest(p_limit, 1), 500);
$$;

-- ─── Grants ──────────────────────────────────────────────────────────────────
grant select on public.project_collaborators, public.project_shares, public.project_access_requests, public.project_activity to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.project_role(text)', 'public.can_view_project(text)', 'public.can_edit_project_v2(text)',
    'public.can_manage_sharing(text)', 'public.log_project_activity(text,text,jsonb)',
    'public.invite_project_collaborator(text,text,text)', 'public.update_project_collaborator(uuid,text)',
    'public.remove_project_collaborator(uuid)', 'public.list_project_people(text)', 'public.my_project_roles()',
    'public.touch_project_open(text)', 'public.project_last_editor(text)', 'public.claim_project_invites()',
    'public.set_project_link_access(text,text)', 'public.set_project_editors_can_share(text,boolean)',
    'public.create_project_share(text,text,text,text,timestamptz,text,text,boolean,jsonb)',
    'public.revoke_project_share(uuid)', 'public.request_project_access(text,text,text)',
    'public.list_access_requests(text,text)', 'public.my_access_requests()',
    'public.decide_access_request(uuid,text,text)', 'public.cancel_access_request(uuid)',
    'public.list_project_activity(text,int)', 'public.get_shared_view(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Internal only.
revoke execute on function public.log_project_activity(text,text,jsonb) from authenticated;
revoke execute on function public.projects_after_update_log() from public, anon, authenticated;
revoke execute on function public.sanitize_project_bundle(jsonb,boolean,jsonb) from public, anon, authenticated;
-- The one anonymous entry point.
grant execute on function public.get_shared_view(text) to anon;

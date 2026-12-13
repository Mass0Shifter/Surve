-- Project creation checks for migration 0004 (insert/upsert ... RETURNING under RLS).
-- Paste into the Supabase SQL editor and run. Everything is rolled back at the end.
-- Finishes with "CREATE TESTS PASSED"; stops with "assertion failed: ..." otherwise.
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1', 'create.owner@sealedplan.invalid',    '{"full_name":"Owner"}'),
  ('00000000-0000-4000-8000-0000000000a2', 'create.surveyor@sealedplan.invalid', '{"full_name":"Surveyor"}'),
  ('00000000-0000-4000-8000-0000000000a3', 'create.outsider@sealedplan.invalid', '{"full_name":"Outsider"}');
insert into public.organizations (id, name, slug, owner_user_id) values
  ('00000000-0000-4000-8000-0000000000f1', 'Create Test Firm', 'create-test-firm-0004', '00000000-0000-4000-8000-0000000000a1');
insert into public.organization_members (organization_id, user_id, email, role) values
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000a1', 'create.owner@sealedplan.invalid', 'OWNER'),
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000a2', 'create.surveyor@sealedplan.invalid', 'SURVEYOR')
on conflict do nothing;

-- ── Personal project: insert ... returning, and upsert ... returning (what supabase-js sends) ──
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$ declare v int; i text; begin
  insert into public.projects (id, owner_user_id, bundle) values ('test_create_personal', auth.uid(), '{"project":{"title":"P"}}') returning id into i;
  assert i = 'test_create_personal', 'personal insert ... returning';
  insert into public.projects (id, owner_user_id, bundle) values ('test_create_upsert', auth.uid(), '{"project":{"title":"U"}}')
    on conflict (id) do update set bundle = excluded.bundle returning version into v;
  assert v = 1, 'personal upsert ... returning (new row)';
  insert into public.projects (id, owner_user_id, bundle) values ('test_create_upsert', auth.uid(), '{"project":{"title":"U2"}}')
    on conflict (id) do update set bundle = excluded.bundle returning version into v;
  assert v = 2, 'personal upsert ... returning (existing row)';
end $$;

-- ── Firm project, created by a SURVEYOR member ──
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}';
do $$ declare i text; begin
  insert into public.projects (id, owner_user_id, organization_id, bundle)
  values ('test_create_firm', auth.uid(), '00000000-0000-4000-8000-0000000000f1', '{"project":{"title":"F"}}') returning id into i;
  assert i = 'test_create_firm', 'firm insert ... returning';
end $$;

-- ── The firm owner sees the firm project; an outsider sees neither and can't create in the firm ──
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$ begin
  assert (select count(*) from projects where id = 'test_create_firm') = 1, 'firm owner reads the firm project';
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-0000000000a3","role":"authenticated"}';
do $$ declare failed boolean := false; begin
  assert (select count(*) from projects where id in ('test_create_personal','test_create_upsert','test_create_firm')) = 0, 'outsider reads nothing';
  begin
    insert into public.projects (id, owner_user_id, organization_id, bundle)
    values ('test_create_intruder', auth.uid(), '00000000-0000-4000-8000-0000000000f1', '{}');
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'outsider cannot create a project in a firm';
end $$;

reset role;
select 'CREATE TESTS PASSED' as result;
rollback;

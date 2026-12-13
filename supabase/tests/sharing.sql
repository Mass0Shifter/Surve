-- Sharing / RLS checks for migration 0003. Paste into the Supabase SQL editor and run.
-- Everything happens inside one transaction that is rolled back at the end, so no data is kept.
-- Each check is an ASSERT: the script stops with "assertion failed: <message>" on the first failure,
-- and finishes with "SHARING TESTS PASSED" when all pass.
begin;

-- Test users (handle_new_user creates their profiles).
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000000a', 'owner.test@sealedplan.invalid',    '{"full_name":"Owner"}'),
  ('00000000-0000-4000-8000-00000000000b', 'viewer.test@sealedplan.invalid',   '{"full_name":"Viewer"}'),
  ('00000000-0000-4000-8000-00000000000c', 'editor.test@sealedplan.invalid',   '{"full_name":"Editor"}'),
  ('00000000-0000-4000-8000-00000000000d', 'outsider.test@sealedplan.invalid', '{"full_name":"Outsider"}');

-- ── Owner creates a project and invites a viewer and an editor ──
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}';
insert into public.projects (id, owner_user_id, bundle)
values ('test_share_proj', '00000000-0000-4000-8000-00000000000a',
        '{"format":"NSURVEY_PROJECT_BUNDLE","project":{"title":"Secret Title","code":"T1","phone":"0800"},"points":[{"id":"A","easting":100,"northing":200}],"parcels":[{"id":"P","plotNumber":"1","ownerName":"Private Name","pointIds":["A"]}],"features":[{"id":"f","kind":"building","name":"House","geometry":"point","pointIds":["A"]}]}');
do $$ begin
  assert (select features_count from projects where id = 'test_share_proj') = 1, 'features_count filled from bundle';
  assert (select link_access from projects where id = 'test_share_proj') = 'restricted', 'new projects start restricted';
end $$;
select public.invite_project_collaborator('test_share_proj', 'viewer.test@sealedplan.invalid', 'VIEWER');
select public.invite_project_collaborator('test_share_proj', 'EDITOR.test@sealedplan.invalid', 'EDITOR');
select set_config('test.link', (public.create_project_share('test_share_proj', 'test link', 'view', 'live'))::text, true);

-- ── 1. An outsider can't read a restricted project ──
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}';
do $$ declare n int; begin
  assert (select count(*) from projects where id = 'test_share_proj') = 0, 'outsider must not read a restricted project';
  update projects set bundle = bundle where id = 'test_share_proj';
  get diagnostics n = row_count;
  assert n = 0, 'outsider must not update';
end $$;

-- ── 2. A VIEWER collaborator can read but not update ──
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}';
do $$ declare n int; begin
  assert (select count(*) from projects where id = 'test_share_proj') = 1, 'viewer can read';
  assert public.project_role('test_share_proj') = 'VIEWER', 'viewer role';
  update projects set bundle = bundle || '{"notes":"x"}' where id = 'test_share_proj';
  get diagnostics n = row_count;
  assert n = 0, 'viewer must not update';
  assert (select count(*) from project_shares) = 0, 'viewer must not see link tokens';
end $$;

-- ── 3. An EDITOR can update but not delete or change sharing ──
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}';
do $$ declare n int; ok boolean; begin
  assert public.project_role('test_share_proj') = 'EDITOR', 'editor role (email matched case-insensitively)';
  update projects set bundle = bundle || '{"notes":"edited"}' where id = 'test_share_proj';
  get diagnostics n = row_count;
  assert n = 1, 'editor can update';
  delete from projects where id = 'test_share_proj';
  get diagnostics n = row_count;
  assert n = 0, 'editor must not hard-delete';
  ok := false;
  begin update projects set deleted_at = now() where id = 'test_share_proj'; exception when others then ok := true; end;
  assert ok, 'editor must not soft-delete';
  ok := false;
  begin update projects set link_access = 'view' where id = 'test_share_proj'; exception when others then ok := true; end;
  assert ok, 'editor must not change link access directly';
  ok := false;
  begin perform public.set_project_link_access('test_share_proj', 'view'); exception when others then ok := true; end;
  assert ok, 'editor must not change link access via RPC';
  ok := false;
  begin perform public.invite_project_collaborator('test_share_proj', 'x@sealedplan.invalid', 'EDITOR'); exception when others then ok := true; end;
  assert ok, 'editor must not invite while "Editors can share" is off';
end $$;

-- ── 4. Link access 'view' works for anon via get_shared_view; restricted otherwise ──
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ declare r jsonb; begin
  r := public.get_shared_view((current_setting('test.link')::jsonb->>'token'));
  assert r->>'status' = 'restricted', 'link on a restricted project returns restricted';
  assert (r->>'can_request')::boolean, 'restricted link offers request access';
  assert r::text not like '%Secret Title%', 'restricted response must not leak the title';
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}';
select public.set_project_link_access('test_share_proj', 'view');
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ declare r jsonb; begin
  r := public.get_shared_view((current_setting('test.link')::jsonb->>'token'));
  assert r->>'status' = 'ok', 'anon can open a view link once the project allows it';
  assert r #>> '{payload,a,project,title}' = 'Secret Title', 'payload has the title';
  assert r::text not like '%Private Name%', 'owner names are stripped';
  assert r::text not like '%0800%', 'phone is stripped';
  assert jsonb_array_length(r #> '{payload,a,features}') = 1, 'features are included';
  begin
    assert (select count(*) from projects) = 0, 'anon still cannot read the table';
  exception when insufficient_privilege then null; -- no table grant for anon: also fine
  end;
end $$;

-- ── 5. A revoked link returns restricted ──
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}';
select public.revoke_project_share((current_setting('test.link')::jsonb->>'id')::uuid);
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ declare r jsonb; begin
  r := public.get_shared_view((current_setting('test.link')::jsonb->>'token'));
  assert r->>'status' = 'restricted', 'revoked link is restricted';
  assert not (r->>'can_request')::boolean, 'revoked link offers nothing';
end $$;

-- ── 6. An approved request grants exactly the approved role ──
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}';
select set_config('test.req', (public.request_project_access('test_share_proj', 'EDITOR', 'please'))->>'id', true);
do $$ declare ok boolean := false; begin
  begin perform public.request_project_access('test_share_proj', 'EDITOR', 'again'); exception when others then ok := true; end;
  assert ok, 'second request within 24 h is refused';
  assert (select project_title from public.my_access_requests() limit 1) = 'a SealedPlan project', 'title hidden before approval';
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}';
do $$ begin
  assert (select count(*) from public.list_access_requests('test_share_proj')) = 1, 'owner sees the request';
end $$;
select public.decide_access_request(current_setting('test.req')::uuid, 'APPROVED', 'VIEWER');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}';
do $$ declare n int; begin
  assert public.project_role('test_share_proj') = 'VIEWER', 'approved as VIEWER even though EDITOR was asked';
  update projects set bundle = bundle where id = 'test_share_proj';
  get diagnostics n = row_count;
  assert n = 0, 'approved viewer still cannot edit';
end $$;

-- ── 7. A removed collaborator loses access immediately ──
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}';
select public.remove_project_collaborator((select id from project_collaborators where project_id = 'test_share_proj' and email = 'editor.test@sealedplan.invalid'));
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}';
do $$ begin
  assert (select count(*) from projects where id = 'test_share_proj') = 0, 'removed editor can no longer read';
end $$;

-- ── 8. Pending invite is claimed on sign-up ──
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}';
select public.invite_project_collaborator('test_share_proj', 'later.test@sealedplan.invalid', 'EDITOR');
reset role;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-4000-8000-00000000000e', 'Later.Test@sealedplan.invalid', '{}');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000e","role":"authenticated"}';
do $$ begin
  assert public.project_role('test_share_proj') = 'EDITOR', 'invite claimed at sign-up';
  raise notice 'SHARING TESTS PASSED';
end $$;

reset role;
rollback;

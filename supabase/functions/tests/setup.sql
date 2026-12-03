\set ON_ERROR_STOP on
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values (:'owner_id', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', :'owner_email', '', now(), now(), now(), '{}', '{}');
insert into core.workspaces (id, name, settings) values (:'workspace_id', 'Functions test', jsonb_build_object('ingest_key_hash', private.hash_token(:'ingest_key')));
insert into core.members (workspace_id, user_id, role) values (:'workspace_id', :'owner_id', 'owner');
insert into core.mail_accounts (id, workspace_id, provider, login_email) values (:'mail_account_id', :'workspace_id', 'gmail', :'owner_email');
select set_config('request.jwt.claims', json_build_object('sub', :'owner_id', 'role', 'authenticated')::text, false);
select api_v1.start_mailbox_connect(:'mail_account_id');

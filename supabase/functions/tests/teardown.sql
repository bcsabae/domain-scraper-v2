delete from vault.secrets where name = 'mailbox_token:' || :'mail_account_id';
delete from core.workspaces where id = :'workspace_id';
delete from auth.users where id = :'owner_id';

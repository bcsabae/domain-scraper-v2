select cron.schedule('emit-due-tasks', '*/5 * * * *', 'select private.emit_due_tasks()');
select cron.schedule('reclaim-expired-jobs', '* * * * *', 'select private.reclaim_expired_jobs()');
select cron.schedule('schedule-due-steps', '*/5 * * * *', 'select private.schedule_due_steps()');
select cron.schedule('queue-gmail-sync', '*/5 * * * *', 'select private.queue_gmail_sync()');
select cron.schedule('queue-due-recrawls', '17 3 * * *', 'select private.queue_due_recrawls()');
select cron.schedule('purge-expired-oauth-states', '7 * * * *', 'select private.purge_expired_oauth_states()');
select cron.schedule('purge-old-records', '37 2 * * *', 'select private.purge_old_records()');

grant execute on all functions in schema api_v1 to authenticated;
revoke execute on function
  api_v1.ingest_lead(text, jsonb),
  api_v1.check_oauth_state(text),
  api_v1.store_mailbox_token(text, jsonb)
from authenticated;
grant execute on function
  api_v1.ingest_lead(text, jsonb),
  api_v1.check_oauth_state(text),
  api_v1.store_mailbox_token(text, jsonb)
to service_role;

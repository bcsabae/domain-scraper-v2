export const VIEW_COLUMNS = {
  "campaign_board": [
    "attributes",
    "campaign_id",
    "company_attributes",
    "company_id",
    "company_name",
    "contact_email",
    "contact_id",
    "contact_name",
    "crawl_error",
    "crawl_finished_at",
    "crawl_status",
    "created_at",
    "current_step_id",
    "domain",
    "id",
    "latest_enrichments",
    "latest_jobs",
    "next_action_at",
    "outcome_reason",
    "owner_id",
    "source",
    "stage_id",
    "stage_is_automatic",
    "stage_key",
    "stage_kind",
    "stage_label",
    "stage_position",
    "updated_at"
  ],
  "campaigns": [
    "archived_at",
    "contacted_count",
    "crawled_count",
    "created_at",
    "default_send_mode",
    "enrolled_count",
    "id",
    "name",
    "pipeline_id",
    "replied_count",
    "scrape_profile_id",
    "sender_identity_id",
    "settings",
    "stage_counts",
    "status",
    "updated_at",
    "view"
  ],
  "companies": [
    "address",
    "archived_at",
    "attributes",
    "country",
    "created_at",
    "domain",
    "id",
    "last_activity_at",
    "legal_name",
    "name",
    "owner_id",
    "phone",
    "primary_contact_email",
    "primary_contact_id",
    "primary_contact_name",
    "reg_no",
    "source",
    "tax_no",
    "updated_at"
  ],
  "company_detail": [
    "address",
    "archived_at",
    "attributes",
    "contacts",
    "country",
    "created_at",
    "deals",
    "enrollments",
    "id",
    "latest_crawl",
    "legal_name",
    "name",
    "owner_id",
    "phone",
    "presences",
    "primary_contact_id",
    "reg_no",
    "source",
    "tax_no",
    "updated_at"
  ],
  "contacts": [
    "archived_at",
    "attributes",
    "company_id",
    "company_name",
    "created_at",
    "email",
    "email_status",
    "full_name",
    "id",
    "is_primary",
    "kind",
    "phone_e164",
    "role",
    "source",
    "updated_at"
  ],
  "crawl_runs": [
    "company_id",
    "created_at",
    "error",
    "extracts",
    "finished_at",
    "id",
    "identifier",
    "job_id",
    "presence_id",
    "raw_bytes",
    "scrape_profile_id",
    "screenshots",
    "signals",
    "started_at",
    "stats",
    "status"
  ],
  "deal_board": [
    "attributes",
    "closed_at",
    "company_id",
    "company_name",
    "contact_id",
    "created_at",
    "currency",
    "enrollment_id",
    "expected_close",
    "id",
    "name",
    "outcome_reason",
    "owner_id",
    "pipeline_id",
    "stage_id",
    "stage_key",
    "stage_kind",
    "stage_label",
    "stage_position",
    "updated_at",
    "value"
  ],
  "enrichers": [
    "condition",
    "config",
    "created_at",
    "enabled",
    "id",
    "kind",
    "name",
    "refresh_after",
    "trigger",
    "updated_at",
    "writes"
  ],
  "enrollment_detail": [
    "attributes",
    "campaign_id",
    "company_attributes",
    "company_id",
    "company_name",
    "contact_email",
    "contact_id",
    "contact_name",
    "created_at",
    "current_step_id",
    "domain",
    "id",
    "messages",
    "next_action_at",
    "outcome_reason",
    "owner_id",
    "source",
    "stage_id",
    "stage_key",
    "stage_kind",
    "stage_label",
    "stage_position",
    "tasks",
    "timeline",
    "updated_at"
  ],
  "facts": [
    "crawl_run_id",
    "created_at",
    "enricher_id",
    "entity",
    "field_key",
    "id",
    "observed_at",
    "priority",
    "retracted_at",
    "source",
    "source_url",
    "subject_id",
    "value"
  ],
  "field_definitions": [
    "campaign_id",
    "created_at",
    "entity",
    "id",
    "key",
    "label",
    "options",
    "type",
    "updated_at"
  ],
  "inbox": [
    "approved_at",
    "body",
    "campaign_id",
    "company_id",
    "company_name",
    "contact_id",
    "contact_name",
    "created_at",
    "delivery",
    "direction",
    "enrollment_id",
    "id",
    "scheduled_at",
    "sender_email",
    "sender_identity_id",
    "sent_at",
    "status",
    "step_id",
    "subject",
    "template_id",
    "thread_id",
    "to_email",
    "updated_at"
  ],
  "jobs": [
    "attempts",
    "company_id",
    "created_at",
    "enricher_id",
    "id",
    "kind",
    "last_error",
    "locked_until",
    "max_attempts",
    "payload",
    "presence_id",
    "priority",
    "result",
    "run_after",
    "scrape_profile_id",
    "status",
    "updated_at"
  ],
  "members": [
    "created_at",
    "deactivated_at",
    "email",
    "role",
    "user_id",
    "workspace_id"
  ],
  "my_tasks": [
    "company_id",
    "company_name",
    "contact_id",
    "contact_name",
    "created_at",
    "deal_id",
    "due_at",
    "enrollment_id",
    "id",
    "is_mine",
    "kind",
    "notes",
    "owner_id",
    "step_id"
  ],
  "pipelines": [
    "created_at",
    "id",
    "kind",
    "name",
    "updated_at"
  ],
  "qualification_rules": [
    "campaign_id",
    "condition",
    "created_at",
    "id",
    "outcome_reason",
    "position",
    "stage_id",
    "updated_at"
  ],
  "scrape_profiles": [
    "config",
    "created_at",
    "id",
    "is_default",
    "name",
    "secret_names",
    "updated_at"
  ],
  "segments": [
    "created_at",
    "filter",
    "id",
    "kind",
    "member_count",
    "name",
    "updated_at",
    "view"
  ],
  "sender_identities": [
    "connected",
    "created_at",
    "display_name",
    "email",
    "id",
    "login_email",
    "mail_account_id",
    "provider",
    "signature_html",
    "updated_at"
  ],
  "sequence_steps": [
    "campaign_id",
    "channel",
    "created_at",
    "delay_days",
    "id",
    "position",
    "template_id",
    "updated_at"
  ],
  "signals": [
    "created_at",
    "enabled",
    "fails_run",
    "field_definition_id",
    "field_key",
    "id",
    "kind",
    "name",
    "target",
    "updated_at",
    "value"
  ],
  "stages": [
    "created_at",
    "id",
    "is_automatic",
    "key",
    "kind",
    "label",
    "pipeline_id",
    "position",
    "updated_at"
  ],
  "suppressions": [
    "created_at",
    "id",
    "kind",
    "reason",
    "value"
  ],
  "templates": [
    "active",
    "body",
    "channel",
    "created_at",
    "id",
    "key",
    "placeholders",
    "subject",
    "updated_at",
    "version"
  ],
  "timeline": [
    "actor_kind",
    "actor_user_id",
    "company_id",
    "contact_id",
    "created_at",
    "deal_id",
    "enrollment_id",
    "id",
    "payload",
    "type"
  ],
  "webhooks": [
    "created_at",
    "event",
    "filter",
    "has_secret",
    "id",
    "options",
    "updated_at",
    "url"
  ],
  "workspaces": [
    "created_at",
    "id",
    "name",
    "role",
    "settings",
    "updated_at"
  ]
} as const;

export const RPC_ARGS = {
  "activate_template": [
    "p_id"
  ],
  "add_note": [
    "p_subject",
    "p_text"
  ],
  "add_presence": [
    "p_company_id",
    "p_contact_id",
    "p_identifier",
    "p_kind",
    "p_url"
  ],
  "add_suppression": [
    "p_kind",
    "p_reason",
    "p_value"
  ],
  "add_to_segment": [
    "p_company_ids",
    "p_segment_id"
  ],
  "approve_message": [
    "p_message_id"
  ],
  "archive": [
    "p_entity",
    "p_id"
  ],
  "assign_owner": [
    "p_entity",
    "p_id",
    "p_user_id"
  ],
  "backfill_signal": [
    "p_signal_id"
  ],
  "check_oauth_state": [
    "p_state"
  ],
  "claim_jobs": [
    "p_kinds",
    "p_lease_seconds",
    "p_n",
    "p_worker"
  ],
  "close_deal": [
    "p_deal_id",
    "p_reason",
    "p_won"
  ],
  "complete_job": [
    "p_job_id",
    "p_result",
    "p_worker"
  ],
  "complete_task": [
    "p_id"
  ],
  "create_campaign": [
    "p_values"
  ],
  "create_deal": [
    "p_company_id",
    "p_enrollment_id",
    "p_values"
  ],
  "create_gmail_draft": [
    "p_message_id"
  ],
  "create_task": [
    "p_due_at",
    "p_kind",
    "p_notes",
    "p_owner",
    "p_subject"
  ],
  "define_field": [
    "p_campaign_id",
    "p_entity",
    "p_key",
    "p_label",
    "p_options",
    "p_type"
  ],
  "delete_webhook": [
    "p_id"
  ],
  "draft_message": [
    "p_enrollment_id",
    "p_step_id"
  ],
  "enroll": [
    "p_campaign_id",
    "p_company_ids",
    "p_contact_ids",
    "p_source"
  ],
  "erase_company": [
    "p_company_id",
    "p_suppress"
  ],
  "erase_contact": [
    "p_contact_id",
    "p_suppress"
  ],
  "fail_job": [
    "p_error",
    "p_job_id",
    "p_retry",
    "p_worker"
  ],
  "ingest_lead": [
    "p_key",
    "p_payload"
  ],
  "maps_search": [
    "p_campaign_id",
    "p_location",
    "p_query"
  ],
  "mark_sent": [
    "p_message_id",
    "p_sent_at"
  ],
  "merge_companies": [
    "p_loser",
    "p_winner"
  ],
  "merge_contacts": [
    "p_loser",
    "p_winner"
  ],
  "move_deal": [
    "p_deal_id",
    "p_stage_key"
  ],
  "move_stage": [
    "p_enrollment_id",
    "p_reason",
    "p_stage_key"
  ],
  "pick_contact": [
    "p_company_id",
    "p_email",
    "p_name",
    "p_phone",
    "p_source_url"
  ],
  "queue_crawl": [
    "p_company_ids",
    "p_profile_id"
  ],
  "read_secret": [
    "p_ref"
  ],
  "release_job": [
    "p_job_id",
    "p_worker"
  ],
  "remove_from_segment": [
    "p_company_ids",
    "p_segment_id"
  ],
  "remove_suppression": [
    "p_id"
  ],
  "renew_job": [
    "p_job_id",
    "p_lease_seconds",
    "p_worker"
  ],
  "restore": [
    "p_entity",
    "p_id"
  ],
  "retract_fact": [
    "p_fact_id"
  ],
  "rotate_ingest_key": [],
  "run_enricher": [
    "p_company_ids",
    "p_enricher_id"
  ],
  "save_crawl_run": [
    "p_job_id",
    "p_values",
    "p_worker"
  ],
  "save_enricher": [
    "p_values"
  ],
  "save_mail_account": [
    "p_login_email",
    "p_provider"
  ],
  "save_messages": [
    "p_cursor",
    "p_job_id",
    "p_messages",
    "p_sender_identity_id",
    "p_worker"
  ],
  "save_pipeline": [
    "p_values"
  ],
  "save_qualification_rules": [
    "p_campaign_id",
    "p_rules"
  ],
  "save_registry_result": [
    "p_data",
    "p_job_id",
    "p_worker"
  ],
  "save_scrape_profile": [
    "p_values"
  ],
  "save_segment": [
    "p_values"
  ],
  "save_sender_identity": [
    "p_values"
  ],
  "save_sequence_steps": [
    "p_campaign_id",
    "p_steps"
  ],
  "save_signal": [
    "p_values"
  ],
  "save_template": [
    "p_values"
  ],
  "save_webhook": [
    "p_values"
  ],
  "schedule_message": [
    "p_message_id",
    "p_send_at"
  ],
  "segment_companies": [
    "p_segment_id"
  ],
  "send_now": [
    "p_message_id"
  ],
  "set_fields": [
    "p_entity",
    "p_id",
    "p_source",
    "p_source_url",
    "p_values"
  ],
  "set_primary_contact": [
    "p_company_id",
    "p_contact_id"
  ],
  "start_mailbox_connect": [
    "p_mail_account_id"
  ],
  "store_mailbox_token": [
    "p_state",
    "p_token"
  ],
  "store_secret": [
    "p_key",
    "p_kind",
    "p_value"
  ],
  "sync_relevance": [
    "p_items",
    "p_job_id",
    "p_worker"
  ],
  "trigger_webhook": [
    "p_subject",
    "p_webhook_id"
  ],
  "unschedule_message": [
    "p_message_id"
  ],
  "update_campaign": [
    "p_id",
    "p_values"
  ],
  "update_field": [
    "p_id",
    "p_label",
    "p_options"
  ],
  "update_workspace_settings": [
    "p_values"
  ],
  "upsert_company": [
    "p_presences",
    "p_source",
    "p_values"
  ],
  "upsert_contact": [
    "p_values"
  ]
} as const;

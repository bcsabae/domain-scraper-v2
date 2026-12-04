
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "api_v1": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            "campaign_board": {
                  Row: {
                    "attributes": NonNullable<Json>,"campaign_id": string,"company_attributes": Json | null,"company_id": string | null,"company_name": string | null,"contact_email": string | null,"contact_id": string | null,"contact_name": string | null,"crawl_error": string | null,"crawl_finished_at": string | null,"crawl_status": string | null,"created_at": string,"current_step_id": string | null,"domain": string | null,"id": string,"latest_enrichments": Json | null,"latest_jobs": Json | null,"next_action_at": string | null,"outcome_reason": string | null,"owner_id": string | null,"source": string | null,"stage_id": string,"stage_is_automatic": boolean,"stage_key": string | null,"stage_kind": string,"stage_label": string,"stage_position": number,"updated_at": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"campaigns": {
                  Row: {
                    "archived_at": string | null,"contacted_count": number | null,"crawled_count": number | null,"created_at": string,"default_send_mode": string,"enrolled_count": number | null,"id": string,"name": string,"pipeline_id": string,"replied_count": number | null,"scrape_profile_id": string | null,"sender_identity_id": string,"settings": NonNullable<Json>,"stage_counts": Json | null,"status": string,"updated_at": string,"view": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                           "archived_at"?: string | null,"contacted_count"?: never,"crawled_count"?: never,"created_at"?: string | null,"default_send_mode"?: string | null,"enrolled_count"?: never,"id"?: string | null,"name"?: string | null,"pipeline_id"?: string | null,"replied_count"?: never,"scrape_profile_id"?: string | null,"sender_identity_id"?: string | null,"settings"?: Json | null,"stage_counts"?: never,"status"?: string | null,"updated_at"?: string | null,"view"?: Json | null
                         }
                        Update: {
                           "archived_at"?: string | null,"contacted_count"?: never,"crawled_count"?: never,"created_at"?: string | null,"default_send_mode"?: string | null,"enrolled_count"?: never,"id"?: string | null,"name"?: string | null,"pipeline_id"?: string | null,"replied_count"?: never,"scrape_profile_id"?: string | null,"sender_identity_id"?: string | null,"settings"?: Json | null,"stage_counts"?: never,"status"?: string | null,"updated_at"?: string | null,"view"?: Json | null
                         }
                        Relationships: [
                    
                  ]
                },"companies": {
                  Row: {
                    "address": string | null,"archived_at": string | null,"attributes": NonNullable<Json>,"country": string | null,"created_at": string,"domain": string | null,"id": string,"last_activity_at": string | null,"legal_name": string | null,"name": string | null,"owner_id": string | null,"phone": string | null,"primary_contact_email": string | null,"primary_contact_id": string | null,"primary_contact_name": string | null,"reg_no": string | null,"source": string | null,"tax_no": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"company_detail": {
                  Row: {
                    "address": string | null,"archived_at": string | null,"attributes": NonNullable<Json>,"contacts": Json | null,"country": string | null,"created_at": string,"deals": Json | null,"enrollments": Json | null,"id": string,"latest_crawl": Json | null,"legal_name": string | null,"name": string | null,"owner_id": string | null,"phone": string | null,"presences": Json | null,"primary_contact_id": string | null,"reg_no": string | null,"source": string | null,"tax_no": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                           "address"?: string | null,"archived_at"?: string | null,"attributes"?: Json | null,"contacts"?: never,"country"?: never,"created_at"?: string | null,"deals"?: never,"enrollments"?: never,"id"?: string | null,"latest_crawl"?: never,"legal_name"?: string | null,"name"?: string | null,"owner_id"?: string | null,"phone"?: string | null,"presences"?: never,"primary_contact_id"?: string | null,"reg_no"?: string | null,"source"?: string | null,"tax_no"?: string | null,"updated_at"?: string | null
                         }
                        Update: {
                           "address"?: string | null,"archived_at"?: string | null,"attributes"?: Json | null,"contacts"?: never,"country"?: never,"created_at"?: string | null,"deals"?: never,"enrollments"?: never,"id"?: string | null,"latest_crawl"?: never,"legal_name"?: string | null,"name"?: string | null,"owner_id"?: string | null,"phone"?: string | null,"presences"?: never,"primary_contact_id"?: string | null,"reg_no"?: string | null,"source"?: string | null,"tax_no"?: string | null,"updated_at"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"contacts": {
                  Row: {
                    "archived_at": string | null,"attributes": NonNullable<Json>,"company_id": string | null,"company_name": string | null,"created_at": string,"email": string | null,"email_status": string,"full_name": string | null,"id": string,"is_primary": boolean | null,"kind": string,"phone_e164": string | null,"role": string | null,"source": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"crawl_runs": {
                  Row: {
                    "company_id": string | null,"created_at": string,"error": string | null,"extracts": NonNullable<Json>,"finished_at": string | null,"id": string,"identifier": string,"job_id": string | null,"presence_id": string,"raw_bytes": number | null,"scrape_profile_id": string | null,"screenshots": NonNullable<Json>,"signals": NonNullable<Json>,"started_at": string | null,"stats": NonNullable<Json>,"status": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"deal_board": {
                  Row: {
                    "attributes": NonNullable<Json>,"closed_at": string | null,"company_id": string,"company_name": string | null,"contact_id": string | null,"created_at": string,"currency": string | null,"enrollment_id": string | null,"expected_close": string | null,"id": string,"name": string,"outcome_reason": string | null,"owner_id": string | null,"pipeline_id": string,"stage_id": string,"stage_key": string | null,"stage_kind": string,"stage_label": string,"stage_position": number,"updated_at": string,"value": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"enrichers": {
                  Row: {
                    "condition": Json | null,"config": NonNullable<Json>,"created_at": string,"enabled": boolean,"id": string,"kind": string,"name": string,"refresh_after": string | null,"trigger": string,"updated_at": string,"writes": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                           "condition"?: Json | null,"config"?: Json | null,"created_at"?: string | null,"enabled"?: boolean | null,"id"?: string | null,"kind"?: string | null,"name"?: string | null,"refresh_after"?: string | null,"trigger"?: string | null,"updated_at"?: string | null,"writes"?: (string)[] | null
                         }
                        Update: {
                           "condition"?: Json | null,"config"?: Json | null,"created_at"?: string | null,"enabled"?: boolean | null,"id"?: string | null,"kind"?: string | null,"name"?: string | null,"refresh_after"?: string | null,"trigger"?: string | null,"updated_at"?: string | null,"writes"?: (string)[] | null
                         }
                        Relationships: [
                    
                  ]
                },"enrollment_detail": {
                  Row: {
                    "attributes": NonNullable<Json>,"campaign_id": string,"company_attributes": Json | null,"company_id": string | null,"company_name": string | null,"contact_email": string | null,"contact_id": string | null,"contact_name": string | null,"created_at": string,"current_step_id": string | null,"domain": string | null,"id": string,"messages": Json | null,"next_action_at": string | null,"outcome_reason": string | null,"owner_id": string | null,"source": string | null,"stage_id": string,"stage_key": string | null,"stage_kind": string,"stage_label": string,"stage_position": number,"tasks": Json | null,"timeline": Json | null,"updated_at": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"facts": {
                  Row: {
                    "crawl_run_id": string | null,"created_at": string,"enricher_id": string | null,"entity": string | null,"field_key": string | null,"id": string,"observed_at": string,"priority": number,"retracted_at": string | null,"source": string,"source_url": string | null,"subject_id": string | null,"value": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                           "crawl_run_id"?: string | null,"created_at"?: string | null,"enricher_id"?: string | null,"entity"?: never,"field_key"?: never,"id"?: string | null,"observed_at"?: string | null,"priority"?: number | null,"retracted_at"?: string | null,"source"?: string | null,"source_url"?: string | null,"subject_id"?: never,"value"?: Json | null
                         }
                        Update: {
                           "crawl_run_id"?: string | null,"created_at"?: string | null,"enricher_id"?: string | null,"entity"?: never,"field_key"?: never,"id"?: string | null,"observed_at"?: string | null,"priority"?: number | null,"retracted_at"?: string | null,"source"?: string | null,"source_url"?: string | null,"subject_id"?: never,"value"?: Json | null
                         }
                        Relationships: [
                    
                  ]
                },"field_definitions": {
                  Row: {
                    "campaign_id": string | null,"created_at": string,"entity": string,"id": string,"key": string | null,"label": string,"options": NonNullable<Json>,"type": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                           "campaign_id"?: string | null,"created_at"?: string | null,"entity"?: string | null,"id"?: string | null,"key"?: never,"label"?: string | null,"options"?: Json | null,"type"?: string | null,"updated_at"?: string | null
                         }
                        Update: {
                           "campaign_id"?: string | null,"created_at"?: string | null,"entity"?: string | null,"id"?: string | null,"key"?: never,"label"?: string | null,"options"?: Json | null,"type"?: string | null,"updated_at"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"inbox": {
                  Row: {
                    "approved_at": string | null,"body": string | null,"campaign_id": string | null,"company_id": string | null,"company_name": string | null,"contact_id": string | null,"contact_name": string | null,"created_at": string,"delivery": string | null,"direction": string,"enrollment_id": string | null,"id": string,"scheduled_at": string | null,"sender_email": string | null,"sender_identity_id": string | null,"sent_at": string | null,"status": string,"step_id": string | null,"subject": string | null,"template_id": string | null,"thread_id": string | null,"to_email": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"jobs": {
                  Row: {
                    "attempts": number,"company_id": string | null,"created_at": string,"enricher_id": string | null,"id": string,"kind": string,"last_error": string | null,"locked_until": string | null,"max_attempts": number,"payload": NonNullable<Json>,"presence_id": string | null,"priority": number,"result": Json | null,"run_after": string,"scrape_profile_id": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                           "attempts"?: number | null,"company_id"?: string | null,"created_at"?: string | null,"enricher_id"?: string | null,"id"?: string | null,"kind"?: string | null,"last_error"?: string | null,"locked_until"?: string | null,"max_attempts"?: number | null,"payload"?: Json | null,"presence_id"?: string | null,"priority"?: number | null,"result"?: Json | null,"run_after"?: string | null,"scrape_profile_id"?: string | null,"status"?: string | null,"updated_at"?: string | null
                         }
                        Update: {
                           "attempts"?: number | null,"company_id"?: string | null,"created_at"?: string | null,"enricher_id"?: string | null,"id"?: string | null,"kind"?: string | null,"last_error"?: string | null,"locked_until"?: string | null,"max_attempts"?: number | null,"payload"?: Json | null,"presence_id"?: string | null,"priority"?: number | null,"result"?: Json | null,"run_after"?: string | null,"scrape_profile_id"?: string | null,"status"?: string | null,"updated_at"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"members": {
                  Row: {
                    "created_at": string,"deactivated_at": string | null,"email": string | null,"role": string,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                           "created_at"?: string | null,"deactivated_at"?: string | null,"email"?: never,"role"?: string | null,"user_id"?: string | null,"workspace_id"?: string | null
                         }
                        Update: {
                           "created_at"?: string | null,"deactivated_at"?: string | null,"email"?: never,"role"?: string | null,"user_id"?: string | null,"workspace_id"?: string | null
                         }
                        Relationships: [
                    {
      foreignKeyName: "members_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"my_tasks": {
                  Row: {
                    "company_id": string | null,"company_name": string | null,"contact_id": string | null,"contact_name": string | null,"created_at": string,"deal_id": string | null,"due_at": string | null,"enrollment_id": string | null,"id": string,"is_mine": boolean | null,"kind": string,"notes": string | null,"owner_id": string | null,"step_id": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"pipelines": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                           "created_at"?: string | null,"id"?: string | null,"kind"?: string | null,"name"?: string | null,"updated_at"?: string | null
                         }
                        Update: {
                           "created_at"?: string | null,"id"?: string | null,"kind"?: string | null,"name"?: string | null,"updated_at"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"qualification_rules": {
                  Row: {
                    "campaign_id": string,"condition": NonNullable<Json>,"created_at": string,"id": string,"outcome_reason": string | null,"position": number,"stage_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                           "campaign_id"?: string | null,"condition"?: Json | null,"created_at"?: string | null,"id"?: string | null,"outcome_reason"?: string | null,"position"?: number | null,"stage_id"?: string | null,"updated_at"?: string | null
                         }
                        Update: {
                           "campaign_id"?: string | null,"condition"?: Json | null,"created_at"?: string | null,"id"?: string | null,"outcome_reason"?: string | null,"position"?: number | null,"stage_id"?: string | null,"updated_at"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"scrape_profiles": {
                  Row: {
                    "config": NonNullable<Json>,"created_at": string,"id": string,"is_default": boolean,"name": string,"secret_names": (string)[] | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                           "config"?: Json | null,"created_at"?: string | null,"id"?: string | null,"is_default"?: boolean | null,"name"?: string | null,"secret_names"?: never,"updated_at"?: string | null
                         }
                        Update: {
                           "config"?: Json | null,"created_at"?: string | null,"id"?: string | null,"is_default"?: boolean | null,"name"?: string | null,"secret_names"?: never,"updated_at"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"segments": {
                  Row: {
                    "created_at": string,"filter": Json | null,"id": string,"kind": string,"member_count": number | null,"name": string,"updated_at": string,"view": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                           "created_at"?: string | null,"filter"?: Json | null,"id"?: string | null,"kind"?: string | null,"member_count"?: never,"name"?: string | null,"updated_at"?: string | null,"view"?: Json | null
                         }
                        Update: {
                           "created_at"?: string | null,"filter"?: Json | null,"id"?: string | null,"kind"?: string | null,"member_count"?: never,"name"?: string | null,"updated_at"?: string | null,"view"?: Json | null
                         }
                        Relationships: [
                    
                  ]
                },"sender_identities": {
                  Row: {
                    "connected": boolean | null,"created_at": string,"display_name": string | null,"email": string,"id": string,"login_email": string,"mail_account_id": string,"provider": string,"signature_html": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"sequence_steps": {
                  Row: {
                    "campaign_id": string,"channel": string,"created_at": string,"delay_days": number,"id": string,"position": number,"template_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                           "campaign_id"?: string | null,"channel"?: string | null,"created_at"?: string | null,"delay_days"?: number | null,"id"?: string | null,"position"?: number | null,"template_id"?: string | null,"updated_at"?: string | null
                         }
                        Update: {
                           "campaign_id"?: string | null,"channel"?: string | null,"created_at"?: string | null,"delay_days"?: number | null,"id"?: string | null,"position"?: number | null,"template_id"?: string | null,"updated_at"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"signals": {
                  Row: {
                    "created_at": string,"enabled": boolean,"fails_run": boolean,"field_definition_id": string,"field_key": string | null,"id": string,"kind": string,"name": string,"target": string,"updated_at": string,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"stages": {
                  Row: {
                    "created_at": string,"id": string,"is_automatic": boolean,"key": string | null,"kind": string,"label": string,"pipeline_id": string,"position": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                           "created_at"?: string | null,"id"?: string | null,"is_automatic"?: boolean | null,"key"?: never,"kind"?: string | null,"label"?: string | null,"pipeline_id"?: string | null,"position"?: number | null,"updated_at"?: string | null
                         }
                        Update: {
                           "created_at"?: string | null,"id"?: string | null,"is_automatic"?: boolean | null,"key"?: never,"kind"?: string | null,"label"?: string | null,"pipeline_id"?: string | null,"position"?: number | null,"updated_at"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"suppressions": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"reason": string | null,"value": string
                  }
                  ComputedFields: never
                  Insert: {
                           "created_at"?: string | null,"id"?: string | null,"kind"?: string | null,"reason"?: string | null,"value"?: string | null
                         }
                        Update: {
                           "created_at"?: string | null,"id"?: string | null,"kind"?: string | null,"reason"?: string | null,"value"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"templates": {
                  Row: {
                    "active": boolean,"body": string,"channel": string,"created_at": string,"id": string,"key": string,"placeholders": (string)[] | null,"subject": string | null,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                           "active"?: boolean | null,"body"?: string | null,"channel"?: string | null,"created_at"?: string | null,"id"?: string | null,"key"?: string | null,"placeholders"?: never,"subject"?: string | null,"updated_at"?: string | null,"version"?: number | null
                         }
                        Update: {
                           "active"?: boolean | null,"body"?: string | null,"channel"?: string | null,"created_at"?: string | null,"id"?: string | null,"key"?: string | null,"placeholders"?: never,"subject"?: string | null,"updated_at"?: string | null,"version"?: number | null
                         }
                        Relationships: [
                    
                  ]
                },"timeline": {
                  Row: {
                    "actor_kind": string,"actor_user_id": string | null,"company_id": string | null,"contact_id": string | null,"created_at": string,"deal_id": string | null,"enrollment_id": string | null,"id": string,"payload": NonNullable<Json>,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                           "actor_kind"?: string | null,"actor_user_id"?: string | null,"company_id"?: string | null,"contact_id"?: string | null,"created_at"?: string | null,"deal_id"?: string | null,"enrollment_id"?: string | null,"id"?: string | null,"payload"?: Json | null,"type"?: string | null
                         }
                        Update: {
                           "actor_kind"?: string | null,"actor_user_id"?: string | null,"company_id"?: string | null,"contact_id"?: string | null,"created_at"?: string | null,"deal_id"?: string | null,"enrollment_id"?: string | null,"id"?: string | null,"payload"?: Json | null,"type"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"webhooks": {
                  Row: {
                    "created_at": string,"event": string,"filter": NonNullable<Json>,"has_secret": boolean | null,"id": string,"options": NonNullable<Json>,"updated_at": string,"url": string
                  }
                  ComputedFields: never
                  Insert: {
                           "created_at"?: string | null,"event"?: string | null,"filter"?: Json | null,"has_secret"?: never,"id"?: string | null,"options"?: Json | null,"updated_at"?: string | null,"url"?: string | null
                         }
                        Update: {
                           "created_at"?: string | null,"event"?: string | null,"filter"?: Json | null,"has_secret"?: never,"id"?: string | null,"options"?: Json | null,"updated_at"?: string | null,"url"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"workspaces": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"role": string | null,"settings": Json | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                           "created_at"?: string | null,"id"?: string | null,"name"?: string | null,"role"?: never,"settings"?: never,"updated_at"?: string | null
                         }
                        Update: {
                           "created_at"?: string | null,"id"?: string | null,"name"?: string | null,"role"?: never,"settings"?: never,"updated_at"?: string | null
                         }
                        Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "activate_template":
{ Args: { "p_id": string }; Returns: undefined
                           },
"add_note":
{ Args: { "p_subject": Json,"p_text": string }; Returns: string
                           },
"add_presence":
{ Args: { "p_company_id": string,"p_contact_id": string,"p_identifier"?: string,"p_kind": string,"p_url": string }; Returns: string
                           },
"add_suppression":
{ Args: { "p_kind": string,"p_reason"?: string,"p_value": string }; Returns: string
                           },
"add_to_segment":
{ Args: { "p_company_ids": (string)[],"p_segment_id": string }; Returns: undefined
                           },
"approve_message":
{ Args: { "p_message_id": string }; Returns: undefined
                           },
"archive":
{ Args: { "p_entity": string,"p_id": string }; Returns: undefined
                           },
"assign_owner":
{ Args: { "p_entity": string,"p_id": string,"p_user_id": string }; Returns: undefined
                           },
"backfill_signal":
{ Args: { "p_signal_id": string }; Returns: number
                           },
"check_oauth_state":
{ Args: { "p_state": string }; Returns: boolean
                           },
"claim_jobs":
{ Args: { "p_kinds": (string)[],"p_lease_seconds"?: number,"p_n": number,"p_worker": string }; Returns: {
              "attempts": number,"company_id": string,"context": Json,"id": string,"kind": string,"locked_until": string,"max_attempts": number,"payload": Json
            }[]
                           },
"close_deal":
{ Args: { "p_deal_id": string,"p_reason"?: string,"p_won": boolean }; Returns: undefined
                           },
"complete_job":
{ Args: { "p_job_id": string,"p_result"?: Json,"p_worker": string }; Returns: undefined
                           },
"complete_task":
{ Args: { "p_id": string }; Returns: undefined
                           },
"create_campaign":
{ Args: { "p_values": Json }; Returns: string
                           },
"create_deal":
{ Args: { "p_company_id": string,"p_enrollment_id": string,"p_values"?: Json }; Returns: string
                           },
"create_gmail_draft":
{ Args: { "p_message_id": string }; Returns: undefined
                           },
"create_task":
{ Args: { "p_due_at": string,"p_kind": string,"p_notes"?: string,"p_owner"?: string,"p_subject": Json }; Returns: string
                           },
"define_field":
{ Args: { "p_campaign_id"?: string,"p_entity": string,"p_key": string,"p_label": string,"p_options"?: Json,"p_type": string }; Returns: string
                           },
"delete_webhook":
{ Args: { "p_id": string }; Returns: undefined
                           },
"draft_message":
{ Args: { "p_enrollment_id": string,"p_step_id"?: string }; Returns: string
                           },
"enroll":
{ Args: { "p_campaign_id": string,"p_company_ids"?: (string)[],"p_contact_ids"?: (string)[],"p_source"?: string }; Returns: string[]
                           },
"erase_company":
{ Args: { "p_company_id": string,"p_suppress"?: boolean }; Returns: undefined
                           },
"erase_contact":
{ Args: { "p_contact_id": string,"p_suppress"?: boolean }; Returns: undefined
                           },
"fail_job":
{ Args: { "p_error": string,"p_job_id": string,"p_retry"?: boolean,"p_worker": string }; Returns: string
                           },
"ingest_lead":
{ Args: { "p_key": string,"p_payload": Json }; Returns: Json
                           },
"maps_search":
{ Args: { "p_campaign_id"?: string,"p_location"?: string,"p_query": string }; Returns: string
                           },
"mark_sent":
{ Args: { "p_message_id": string,"p_sent_at"?: string }; Returns: undefined
                           },
"merge_companies":
{ Args: { "p_loser": string,"p_winner": string }; Returns: undefined
                           },
"merge_contacts":
{ Args: { "p_loser": string,"p_winner": string }; Returns: undefined
                           },
"move_deal":
{ Args: { "p_deal_id": string,"p_stage_key": string }; Returns: undefined
                           },
"move_stage":
{ Args: { "p_enrollment_id": string,"p_reason"?: string,"p_stage_key": string }; Returns: undefined
                           },
"pick_contact":
{ Args: { "p_company_id": string,"p_email"?: string,"p_name"?: string,"p_phone"?: string,"p_source_url"?: string }; Returns: string
                           },
"queue_crawl":
{ Args: { "p_company_ids": (string)[],"p_profile_id"?: string }; Returns: number
                           },
"read_secret":
{ Args: { "p_ref": string }; Returns: string
                           },
"release_job":
{ Args: { "p_job_id": string,"p_worker": string }; Returns: string
                           },
"remove_from_segment":
{ Args: { "p_company_ids": (string)[],"p_segment_id": string }; Returns: undefined
                           },
"remove_suppression":
{ Args: { "p_id": string }; Returns: undefined
                           },
"renew_job":
{ Args: { "p_job_id": string,"p_lease_seconds"?: number,"p_worker": string }; Returns: string
                           },
"restore":
{ Args: { "p_entity": string,"p_id": string }; Returns: undefined
                           },
"retract_fact":
{ Args: { "p_fact_id": string }; Returns: undefined
                           },
"rotate_ingest_key":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"run_enricher":
{ Args: { "p_company_ids": (string)[],"p_enricher_id": string }; Returns: number
                           },
"save_crawl_run":
{ Args: { "p_job_id": string,"p_values": Json,"p_worker": string }; Returns: string
                           },
"save_enricher":
{ Args: { "p_values": Json }; Returns: string
                           },
"save_mail_account":
{ Args: { "p_login_email": string,"p_provider": string }; Returns: string
                           },
"save_messages":
{ Args: { "p_cursor": string,"p_job_id": string,"p_messages": Json,"p_sender_identity_id": string,"p_worker": string }; Returns: number
                           },
"save_pipeline":
{ Args: { "p_values": Json }; Returns: string
                           },
"save_qualification_rules":
{ Args: { "p_campaign_id": string,"p_rules": Json }; Returns: undefined
                           },
"save_registry_result":
{ Args: { "p_data": Json,"p_job_id": string,"p_worker": string }; Returns: undefined
                           },
"save_scrape_profile":
{ Args: { "p_values": Json }; Returns: string
                           },
"save_segment":
{ Args: { "p_values": Json }; Returns: string
                           },
"save_sender_identity":
{ Args: { "p_values": Json }; Returns: string
                           },
"save_sequence_steps":
{ Args: { "p_campaign_id": string,"p_steps": Json }; Returns: undefined
                           },
"save_signal":
{ Args: { "p_values": Json }; Returns: string
                           },
"save_template":
{ Args: { "p_values": Json }; Returns: string
                           },
"save_webhook":
{ Args: { "p_values": Json }; Returns: string
                           },
"schedule_message":
{ Args: { "p_message_id": string,"p_send_at": string }; Returns: undefined
                           },
"segment_companies":
{ Args: { "p_segment_id": string }; Returns: {
              "address": string | null,
"archived_at": string | null,
"attributes": NonNullable<Json>,
"country": string | null,
"created_at": string,
"domain": string | null,
"id": string,
"last_activity_at": string | null,
"legal_name": string | null,
"name": string | null,
"owner_id": string | null,
"phone": string | null,
"primary_contact_email": string | null,
"primary_contact_id": string | null,
"primary_contact_name": string | null,
"reg_no": string | null,
"source": string | null,
"tax_no": string | null,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "companies"
        isOneToOne: false
        isSetofReturn: true
      } },
"send_now":
{ Args: { "p_message_id": string }; Returns: undefined
                           },
"set_fields":
{ Args: { "p_entity": string,"p_id": string,"p_source"?: string,"p_source_url"?: string,"p_values": Json }; Returns: Json
                           },
"set_primary_contact":
{ Args: { "p_company_id": string,"p_contact_id": string }; Returns: undefined
                           },
"start_mailbox_connect":
{ Args: { "p_mail_account_id": string }; Returns: string
                           },
"store_mailbox_token":
{ Args: { "p_state": string,"p_token": Json }; Returns: string
                           },
"store_secret":
{ Args: { "p_key": string,"p_kind": string,"p_value": string }; Returns: string
                           },
"sync_relevance":
{ Args: { "p_items": Json,"p_job_id": string,"p_worker": string }; Returns: Json
                           },
"trigger_webhook":
{ Args: { "p_subject": Json,"p_webhook_id": string }; Returns: string
                           },
"unschedule_message":
{ Args: { "p_message_id": string }; Returns: undefined
                           },
"update_campaign":
{ Args: { "p_id": string,"p_values": Json }; Returns: undefined
                           },
"update_field":
{ Args: { "p_id": string,"p_label"?: string,"p_options"?: Json }; Returns: undefined
                           },
"update_workspace_settings":
{ Args: { "p_values": Json }; Returns: Json
                           },
"upsert_company":
{ Args: { "p_presences"?: Json,"p_source"?: string,"p_values": Json }; Returns: string
                           },
"upsert_contact":
{ Args: { "p_values": Json }; Returns: string
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "api_v1">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "api_v1": {
          Enums: {
            
          }
        }
} as const

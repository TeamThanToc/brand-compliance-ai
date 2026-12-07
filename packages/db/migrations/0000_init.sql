CREATE SEQUENCE "public"."asset_display_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 101 CACHE 1;--> statement-breakpoint
CREATE SEQUENCE "public"."claim_display_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE SEQUENCE "public"."release_display_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE SEQUENCE "public"."approval_display_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE SEQUENCE "public"."decision_display_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE SEQUENCE "public"."run_display_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "asset" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_id" text DEFAULT ('AS-' || nextval('asset_display_seq')) NOT NULL,
	"campaign_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_by" uuid NOT NULL,
	"version_counter" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_display_id_unique" UNIQUE("display_id")
);
--> statement-breakpoint
CREATE TABLE "asset_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"asset_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"r2_key" text NOT NULL,
	"sha256" text NOT NULL,
	"original_name" text NOT NULL,
	"mime" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"page_count" integer NOT NULL,
	"prepared_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"channel" text,
	"intent" text,
	"market" text DEFAULT 'SG' NOT NULL,
	"caption" text,
	"landing_url" text,
	"submitted_at" timestamp with time zone,
	"escalated" boolean DEFAULT false NOT NULL,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_version_no_uq" UNIQUE("asset_id","version_no"),
	CONSTRAINT "asset_version_status_ck" CHECK ("asset_version"."status" in ('draft', 'discarded', 'scoring', 'scoring_failed', 'in_review', 'approved', 'rejected', 'released')),
	CONSTRAINT "asset_version_channel_ck" CHECK ("asset_version"."channel" is null or "asset_version"."channel" in ('social', 'web', 'email', 'print', 'event')),
	CONSTRAINT "asset_version_intent_ck" CHECK ("asset_version"."intent" is null or "asset_version"."intent" in ('brand_identity', 'education', 'product_offer', 'unclear')),
	CONSTRAINT "asset_version_mime_ck" CHECK ("asset_version"."mime" in ('image/png', 'image/jpeg', 'application/pdf')),
	CONSTRAINT "asset_version_size_ck" CHECK ("asset_version"."size_bytes" > 0 and "asset_version"."size_bytes" <= 20971520),
	CONSTRAINT "asset_version_landing_ck" CHECK ("asset_version"."landing_url" is null or "asset_version"."landing_url" like 'https://%')
);
--> statement-breakpoint
CREATE TABLE "claim" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_id" text DEFAULT ('CLM-' || lpad(nextval('claim_display_seq')::text, 3, '0')) NOT NULL,
	"version_id" uuid NOT NULL,
	"text" text NOT NULL,
	"source_ref" text NOT NULL,
	"source_r2_key" text,
	"source_file_name" text,
	"limits" text,
	"valid_until" timestamp with time zone,
	"location" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claim_display_id_unique" UNIQUE("display_id")
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"org_role" text DEFAULT 'member' NOT NULL,
	"display_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email"),
	CONSTRAINT "user_org_role_ck" CHECK ("user"."org_role" in ('member', 'org_admin'))
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" uuid PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "allowed_mark" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"label" text NOT NULL,
	"owner_name" text NOT NULL,
	"r2_key" text NOT NULL,
	"sha256" text NOT NULL,
	"original_name" text NOT NULL,
	"mime" text NOT NULL,
	"channels" text[] NOT NULL,
	"valid_from" timestamp with time zone NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"permission_ref" text NOT NULL,
	"added_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "allowed_mark_channels_ck" CHECK ("allowed_mark"."channels" <@ array['social', 'web', 'email', 'print', 'event']::text[]),
	CONSTRAINT "allowed_mark_mime_ck" CHECK ("allowed_mark"."mime" in ('image/png', 'image/jpeg')),
	CONSTRAINT "allowed_mark_validity_ck" CHECK ("allowed_mark"."valid_until" > "allowed_mark"."valid_from")
);
--> statement-breakpoint
CREATE TABLE "campaign" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"market" text DEFAULT 'SG' NOT NULL,
	"review_deadline" timestamp with time zone,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_status_ck" CHECK ("campaign"."status" in ('active', 'locked', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "campaign_member" (
	"campaign_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"granted_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_member_campaign_id_user_id_role_pk" PRIMARY KEY("campaign_id","user_id","role"),
	CONSTRAINT "campaign_member_role_ck" CHECK ("campaign_member"."role" in ('maker', 'checker', 'admin'))
);
--> statement-breakpoint
CREATE TABLE "campaign_pack" (
	"campaign_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"pack_id" uuid NOT NULL,
	CONSTRAINT "campaign_pack_campaign_id_channel_pk" PRIMARY KEY("campaign_id","channel"),
	CONSTRAINT "campaign_pack_channel_ck" CHECK ("campaign_pack"."channel" in ('social', 'web', 'email', 'print', 'event'))
);
--> statement-breakpoint
CREATE TABLE "audit_event" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" uuid,
	"actor_roles" text[] DEFAULT '{}'::text[] NOT NULL,
	"action" text NOT NULL,
	"outcome" text NOT NULL,
	"reason" text,
	"campaign_id" uuid,
	"asset_id" uuid,
	"version_id" uuid,
	"file_sha256" text,
	"run_id" uuid,
	"pack_ref" text,
	"decision_id" uuid,
	"release_id" uuid,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"request_id" text NOT NULL,
	CONSTRAINT "audit_event_event_id_unique" UNIQUE("event_id"),
	CONSTRAINT "audit_event_outcome_ck" CHECK ("audit_event"."outcome" in ('ok', 'denied', 'blocked'))
);
--> statement-breakpoint
CREATE TABLE "invitation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"email" text NOT NULL,
	"roles" text[] NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"email_status" text DEFAULT 'pending' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitation_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "invitation_roles_ck" CHECK ("invitation"."roles" <@ array['maker', 'checker', 'admin']::text[]),
	CONSTRAINT "invitation_email_status_ck" CHECK ("invitation"."email_status" in ('pending', 'sent', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "password_reset" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"email_status" text DEFAULT 'pending' NOT NULL,
	"issued_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "password_reset_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "password_reset_email_status_ck" CHECK ("password_reset"."email_status" in ('pending', 'sent', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	"email_status" text DEFAULT 'none' NOT NULL,
	CONSTRAINT "notification_kind_ck" CHECK ("notification"."kind" in ('version_scored', 'scoring_failed', 'version_rejected', 'version_escalated', 'escalation_resolved', 'version_approved', 'approval_superseded', 'version_released')),
	CONSTRAINT "notification_email_status_ck" CHECK ("notification"."email_status" in ('pending', 'sent', 'failed', 'none'))
);
--> statement-breakpoint
CREATE TABLE "feature_flag" (
	"key" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"rules" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "release" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_id" text DEFAULT ('REL-' || lpad(nextval('release_display_seq')::text, 3, '0')) NOT NULL,
	"version_id" uuid NOT NULL,
	"approval_id" uuid NOT NULL,
	"pack_ids" uuid[] NOT NULL,
	"sha256" text NOT NULL,
	"released_by" uuid NOT NULL,
	"released_at" timestamp with time zone DEFAULT now() NOT NULL,
	"manifest" jsonb NOT NULL,
	"export_r2_key" text,
	CONSTRAINT "release_display_id_unique" UNIQUE("display_id"),
	CONSTRAINT "release_version_id_unique" UNIQUE("version_id")
);
--> statement-breakpoint
CREATE TABLE "decision" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_id" text NOT NULL,
	"version_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"actor_role" text NOT NULL,
	"check_type" text,
	"from_band" text,
	"to_band" text,
	"comment" text,
	"evidence_r2_key" text,
	"evidence_file_name" text,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"actor_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "decision_display_id_unique" UNIQUE("display_id"),
	CONSTRAINT "decision_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "decision_kind_ck" CHECK ("decision"."kind" in ('approve', 'reject', 'override', 'escalate', 'resolve_escalation', 'confirm_na')),
	CONSTRAINT "decision_actor_role_ck" CHECK ("decision"."actor_role" in ('checker', 'admin')),
	CONSTRAINT "decision_override_ck" CHECK ("decision"."kind" <> 'override' or ("decision"."check_type" is not null and "decision"."to_band" in ('pass', 'review') and "decision"."comment" is not null and "decision"."evidence_r2_key" is not null)),
	CONSTRAINT "decision_comment_ck" CHECK ("decision"."kind" not in ('reject', 'escalate', 'resolve_escalation') or "decision"."comment" is not null),
	CONSTRAINT "decision_confirm_na_ck" CHECK ("decision"."kind" <> 'confirm_na' or "decision"."check_type" is not null)
);
--> statement-breakpoint
CREATE TABLE "guideline" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"version_label" text NOT NULL,
	"kind" text NOT NULL,
	"language" text NOT NULL,
	"r2_key" text NOT NULL,
	"sha256" text NOT NULL,
	"original_name" text NOT NULL,
	"page_texts_r2_key" text NOT NULL,
	"page_count" integer NOT NULL,
	"ingestion_status" text DEFAULT 'pending' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guideline_code_version_uq" UNIQUE("code","version_label"),
	CONSTRAINT "guideline_kind_ck" CHECK ("guideline"."kind" in ('brand', 'regulation')),
	CONSTRAINT "guideline_status_ck" CHECK ("guideline"."ingestion_status" in ('pending', 'extracting', 'in_review', 'approved', 'failed')),
	CONSTRAINT "guideline_language_ck" CHECK ("guideline"."language" in ('vi', 'en'))
);
--> statement-breakpoint
CREATE TABLE "pack_rule" (
	"pack_id" uuid NOT NULL,
	"rule_id" uuid NOT NULL,
	CONSTRAINT "pack_rule_pack_id_rule_id_pk" PRIMARY KEY("pack_id","rule_id")
);
--> statement-breakpoint
CREATE TABLE "rule" (
	"id" uuid PRIMARY KEY NOT NULL,
	"guideline_id" uuid NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"standard_text" text NOT NULL,
	"how_to_check" text,
	"test_case" text,
	"page" integer NOT NULL,
	"check_type" text NOT NULL,
	"applies_to" text DEFAULT 'asset' NOT NULL,
	"channels" text[] DEFAULT '{}'::text[] NOT NULL,
	"intents" text[] DEFAULT '{}'::text[] NOT NULL,
	"severity" text NOT NULL,
	"overridable" boolean DEFAULT true NOT NULL,
	"needs_manual" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rule_guideline_code_uq" UNIQUE("guideline_id","code"),
	CONSTRAINT "rule_check_type_ck" CHECK ("rule"."check_type" in ('logo', 'brand', 'mas')),
	CONSTRAINT "rule_applies_to_ck" CHECK ("rule"."applies_to" in ('asset', 'process')),
	CONSTRAINT "rule_severity_ck" CHECK ("rule"."severity" in ('blocking', 'major', 'minor')),
	CONSTRAINT "rule_status_ck" CHECK ("rule"."status" in ('draft', 'approved', 'retired')),
	CONSTRAINT "rule_channels_ck" CHECK ("rule"."channels" <@ array['social', 'web', 'email', 'print', 'event']::text[]),
	CONSTRAINT "rule_intents_ck" CHECK ("rule"."intents" <@ array['brand_identity', 'education', 'product_offer', 'unclear']::text[]),
	CONSTRAINT "rule_approved_ck" CHECK ("rule"."status" <> 'approved' or ("rule"."approved_by" is not null and "rule"."approved_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "rule_pack" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"version" text NOT NULL,
	"market" text DEFAULT 'SG' NOT NULL,
	"channels" text[] NOT NULL,
	"valid_from" timestamp with time zone NOT NULL,
	"valid_until" timestamp with time zone,
	"status" text DEFAULT 'draft' NOT NULL,
	"manifest" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"revoked_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rule_pack_code_version_uq" UNIQUE("code","version"),
	CONSTRAINT "rule_pack_status_ck" CHECK ("rule_pack"."status" in ('draft', 'published', 'revoked')),
	CONSTRAINT "rule_pack_channels_ck" CHECK ("rule_pack"."channels" <@ array['social', 'web', 'email', 'print', 'event']::text[]),
	CONSTRAINT "rule_pack_version_ck" CHECK ("rule_pack"."version" ~ '^[0-9]+[.][0-9]+[.][0-9]+$'),
	CONSTRAINT "rule_pack_revoked_reason_ck" CHECK ("rule_pack"."status" <> 'revoked' or "rule_pack"."revoked_reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "ai_usage_day" (
	"day" date NOT NULL,
	"provider" text NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_usage_day_day_provider_pk" PRIMARY KEY("day","provider")
);
--> statement-breakpoint
CREATE TABLE "check_result" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"check_type" text NOT NULL,
	"model_score" integer NOT NULL,
	"final_score" integer NOT NULL,
	"band" text NOT NULL,
	"gates_applied" text[] DEFAULT '{}'::text[] NOT NULL,
	"reason" text NOT NULL,
	"uncertainty" text NOT NULL,
	"model_id" text NOT NULL,
	"prompt_version" text NOT NULL,
	"schema_version" text NOT NULL,
	"raw_ref" text NOT NULL,
	"reused" boolean DEFAULT false NOT NULL,
	"reused_from_result_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "check_result_run_id_unique" UNIQUE("run_id"),
	CONSTRAINT "check_result_scores_ck" CHECK ("check_result"."model_score" between 0 and 100 and "check_result"."final_score" between 0 and 100),
	CONSTRAINT "check_result_band_ck" CHECK (("check_result"."band" = 'pass' and "check_result"."final_score" >= 71) or ("check_result"."band" = 'review' and "check_result"."final_score" between 31 and 70) or ("check_result"."band" = 'fail' and "check_result"."final_score" <= 30)),
	CONSTRAINT "check_result_gates_ck" CHECK ("check_result"."gates_applied" <@ array['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7']::text[]),
	CONSTRAINT "check_result_uncertainty_ck" CHECK ("check_result"."uncertainty" in ('low', 'medium', 'high')),
	CONSTRAINT "check_result_reuse_ck" CHECK ("check_result"."reused" = ("check_result"."reused_from_result_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "check_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_id" text DEFAULT ('RUN-' || lpad(nextval('run_display_seq')::text, 4, '0')) NOT NULL,
	"version_id" uuid NOT NULL,
	"check_type" text NOT NULL,
	"round" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"na_reason" text,
	"pack_id" uuid,
	"attempts" integer DEFAULT 0 NOT NULL,
	"lease_until" timestamp with time zone,
	"error_code" text,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "check_run_display_id_unique" UNIQUE("display_id"),
	CONSTRAINT "check_run_round_uq" UNIQUE("version_id","check_type","round"),
	CONSTRAINT "check_run_type_ck" CHECK ("check_run"."check_type" in ('logo', 'brand', 'mas')),
	CONSTRAINT "check_run_status_ck" CHECK ("check_run"."status" in ('pending', 'running', 'succeeded', 'failed', 'na')),
	CONSTRAINT "check_run_error_ck" CHECK ("check_run"."error_code" is null or "check_run"."error_code" in ('timeout', 'rate_limited', 'provider_error', 'invalid_output', 'upload_failed', 'blocked', 'quota_reached')),
	CONSTRAINT "check_run_na_ck" CHECK ("check_run"."status" <> 'na' or "check_run"."na_reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "finding" (
	"id" uuid PRIMARY KEY NOT NULL,
	"result_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"rule_id" uuid,
	"quote" text,
	"quote_verified" boolean DEFAULT false NOT NULL,
	"evidence" text,
	"page" integer,
	"region" jsonb,
	"severity" text,
	"confidence" real,
	CONSTRAINT "finding_kind_ck" CHECK ("finding"."kind" in ('violation', 'missing_evidence', 'manual_check', 'suspected_injection', 'unreadable')),
	CONSTRAINT "finding_severity_ck" CHECK ("finding"."severity" is null or "finding"."severity" in ('blocking', 'major', 'minor')),
	CONSTRAINT "finding_confidence_ck" CHECK ("finding"."confidence" is null or "finding"."confidence" between 0 and 1)
);
--> statement-breakpoint
CREATE TABLE "provider_file" (
	"version_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"file_ref" text NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "provider_file_version_id_provider_pk" PRIMARY KEY("version_id","provider")
);
--> statement-breakpoint
ALTER TABLE "asset" ADD CONSTRAINT "asset_campaign_id_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaign"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset" ADD CONSTRAINT "asset_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_version" ADD CONSTRAINT "asset_version_asset_id_asset_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_version" ADD CONSTRAINT "asset_version_prepared_by_user_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim" ADD CONSTRAINT "claim_version_id_asset_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."asset_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allowed_mark" ADD CONSTRAINT "allowed_mark_campaign_id_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaign"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allowed_mark" ADD CONSTRAINT "allowed_mark_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_member" ADD CONSTRAINT "campaign_member_campaign_id_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaign"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_member" ADD CONSTRAINT "campaign_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_member" ADD CONSTRAINT "campaign_member_granted_by_user_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_pack" ADD CONSTRAINT "campaign_pack_campaign_id_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaign"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_pack" ADD CONSTRAINT "campaign_pack_pack_id_rule_pack_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."rule_pack"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_campaign_id_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaign"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_reset" ADD CONSTRAINT "password_reset_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_reset" ADD CONSTRAINT "password_reset_issued_by_user_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature_flag" ADD CONSTRAINT "feature_flag_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release" ADD CONSTRAINT "release_version_id_asset_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."asset_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release" ADD CONSTRAINT "release_approval_id_decision_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."decision"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release" ADD CONSTRAINT "release_released_by_user_id_fk" FOREIGN KEY ("released_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_version_id_asset_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."asset_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guideline" ADD CONSTRAINT "guideline_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_rule" ADD CONSTRAINT "pack_rule_pack_id_rule_pack_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."rule_pack"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_rule" ADD CONSTRAINT "pack_rule_rule_id_rule_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."rule"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule" ADD CONSTRAINT "rule_guideline_id_guideline_id_fk" FOREIGN KEY ("guideline_id") REFERENCES "public"."guideline"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule" ADD CONSTRAINT "rule_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_pack" ADD CONSTRAINT "rule_pack_published_by_user_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_result" ADD CONSTRAINT "check_result_run_id_check_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."check_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_result" ADD CONSTRAINT "check_result_version_id_asset_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."asset_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_run" ADD CONSTRAINT "check_run_version_id_asset_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."asset_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_run" ADD CONSTRAINT "check_run_pack_id_rule_pack_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."rule_pack"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding" ADD CONSTRAINT "finding_result_id_check_result_id_fk" FOREIGN KEY ("result_id") REFERENCES "public"."check_result"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding" ADD CONSTRAINT "finding_rule_id_rule_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."rule"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_file" ADD CONSTRAINT "provider_file_version_id_asset_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."asset_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_campaign_idx" ON "asset" USING btree ("campaign_id");--> statement-breakpoint
CREATE UNIQUE INDEX "asset_version_in_flight_uq" ON "asset_version" USING btree ("asset_id") WHERE "asset_version"."status" in ('draft', 'scoring', 'in_review');--> statement-breakpoint
CREATE INDEX "asset_version_asset_no_idx" ON "asset_version" USING btree ("asset_id","version_no" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "asset_version_status_changed_idx" ON "asset_version" USING btree ("status","status_changed_at");--> statement-breakpoint
CREATE INDEX "asset_version_prepared_by_idx" ON "asset_version" USING btree ("prepared_by");--> statement-breakpoint
CREATE INDEX "claim_version_idx" ON "claim" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "allowed_mark_campaign_idx" ON "allowed_mark" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "campaign_member_user_idx" ON "campaign_member" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "audit_event_campaign_at_idx" ON "audit_event" USING btree ("campaign_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_event_version_at_idx" ON "audit_event" USING btree ("version_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_event_actor_at_idx" ON "audit_event" USING btree ("actor_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_event_not_ok_idx" ON "audit_event" USING btree ("outcome") WHERE "audit_event"."outcome" <> 'ok';--> statement-breakpoint
CREATE INDEX "invitation_campaign_idx" ON "invitation" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "password_reset_user_idx" ON "password_reset" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notification_user_created_idx" ON "notification" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "decision_version_created_idx" ON "decision" USING btree ("version_id","created_at");--> statement-breakpoint
CREATE INDEX "decision_kind_type_created_idx" ON "decision" USING btree ("kind","check_type","created_at");--> statement-breakpoint
CREATE INDEX "rule_guideline_status_type_idx" ON "rule" USING btree ("guideline_id","status","check_type");--> statement-breakpoint
CREATE INDEX "rule_channels_gin" ON "rule" USING gin ("channels");--> statement-breakpoint
CREATE INDEX "rule_intents_gin" ON "rule" USING gin ("intents");--> statement-breakpoint
CREATE INDEX "check_result_version_type_idx" ON "check_result" USING btree ("version_id","check_type");--> statement-breakpoint
CREATE INDEX "check_run_status_lease_idx" ON "check_run" USING btree ("status","lease_until");--> statement-breakpoint
CREATE INDEX "check_run_version_type_round_idx" ON "check_run" USING btree ("version_id","check_type","round" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "finding_result_idx" ON "finding" USING btree ("result_id");--> statement-breakpoint
CREATE INDEX "finding_rule_idx" ON "finding" USING btree ("rule_id");
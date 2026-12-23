


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE OR REPLACE FUNCTION "public"."check_rate_limit"("p_key" "text", "p_max_requests" integer, "p_window_ms" integer) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_now timestamptz := clock_timestamp();
  v_window interval := (greatest(p_window_ms, 1000) || ' milliseconds')::interval;
  v_count integer;
  v_reset_at timestamptz;
  v_retry_sec integer;
begin
  -- Opportunistic cleanup of expired buckets (~2% of calls)
  if random() < 0.02 then
    delete from public.rate_limit_buckets where reset_at < v_now - interval '5 minutes';
  end if;

  insert into public.rate_limit_buckets (key, count, reset_at)
  values (p_key, 1, v_now + v_window)
  on conflict (key) do update
  set
    count = case
      when public.rate_limit_buckets.reset_at <= v_now then 1
      else public.rate_limit_buckets.count + 1
    end,
    reset_at = case
      when public.rate_limit_buckets.reset_at <= v_now then v_now + v_window
      else public.rate_limit_buckets.reset_at
    end
  returning count, reset_at into v_count, v_reset_at;

  if v_count > p_max_requests then
    v_retry_sec := greatest(1, ceil(extract(epoch from (v_reset_at - v_now)))::integer);
    return jsonb_build_object('allowed', false, 'retry_after_sec', v_retry_sec);
  end if;

  return jsonb_build_object('allowed', true, 'retry_after_sec', 0);
end;
$$;


ALTER FUNCTION "public"."check_rate_limit"("p_key" "text", "p_max_requests" integer, "p_window_ms" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."current_program_id"() RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select program_id from public.profiles
  where id = auth.uid() and status = 'approved';
$$;


ALTER FUNCTION "public"."current_program_id"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_unified_leaderboard"("p_program_id" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("candidate_id" "uuid", "full_name" "text", "email" "text", "program_id" "uuid", "program_name" "text", "task_points" numeric, "question_points" numeric, "solved_questions" bigint, "completed_count" bigint, "assigned_count" bigint, "total_penalty" numeric, "total_points" numeric)
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public'
    AS $$
  WITH target_profiles AS (
    SELECT
      p.id,
      p.full_name,
      p.email,
      p.program_id,
      pr.name AS program_name
    FROM public.profiles p
    LEFT JOIN public.programs pr
      ON pr.id = p.program_id
    WHERE p.role = 'candidate'
      AND p.status = 'approved'
      AND (p_program_id IS NULL OR p.program_id = p_program_id)
  ),
  task_agg AS (
    SELECT
      ta.candidate_id,
      COUNT(*)::bigint AS assigned_count,
      COUNT(*) FILTER (WHERE ta.status = 'completed')::bigint AS completed_count,
      COALESCE(SUM(ta.awarded_points) FILTER (WHERE ta.status = 'completed'), 0)::numeric AS task_points,
      COALESCE(SUM(ta.penalty_points) FILTER (WHERE ta.status = 'completed'), 0)::numeric AS total_penalty
    FROM public.task_assignments ta
    INNER JOIN target_profiles tp
      ON tp.id = ta.candidate_id
    WHERE ta.status <> 'cancelled'
      AND (p_program_id IS NULL OR ta.program_id = p_program_id)
    GROUP BY ta.candidate_id
  ),
  question_agg AS (
    SELECT
      qs.candidate_id,
      COUNT(*)::bigint AS solved_questions,
      COALESCE(
        SUM(
          CASE
            WHEN COALESCE(qs.awarded_points, 0) > 0 THEN qs.awarded_points
            ELSE CASE LOWER(COALESCE(q.difficulty, 'medium'))
              WHEN 'easy' THEN 5
              WHEN 'hard' THEN 15
              ELSE 10
            END
          END
        ),
        0
      )::numeric AS question_points
    FROM public.question_solutions qs
    INNER JOIN target_profiles tp
      ON tp.id = qs.candidate_id
    LEFT JOIN public.questions q
      ON q.id = qs.question_id
    WHERE qs.solved = true
      AND (p_program_id IS NULL OR q.program_id IS NULL OR q.program_id = p_program_id)
    GROUP BY qs.candidate_id
  )
  SELECT
    tp.id::uuid AS candidate_id,
    tp.full_name::text AS full_name,
    tp.email::text AS email,
    tp.program_id::uuid AS program_id,
    tp.program_name::text AS program_name,
    COALESCE(ta.task_points, 0)::numeric AS task_points,
    COALESCE(qa.question_points, 0)::numeric AS question_points,
    COALESCE(qa.solved_questions, 0)::bigint AS solved_questions,
    COALESCE(ta.completed_count, 0)::bigint AS completed_count,
    COALESCE(ta.assigned_count, 0)::bigint AS assigned_count,
    COALESCE(ta.total_penalty, 0)::numeric AS total_penalty,
    (COALESCE(ta.task_points, 0) + COALESCE(qa.question_points, 0))::numeric AS total_points
  FROM target_profiles tp
  LEFT JOIN task_agg ta
    ON ta.candidate_id = tp.id
  LEFT JOIN question_agg qa
    ON qa.candidate_id = tp.id
  ORDER BY
    (COALESCE(ta.task_points, 0) + COALESCE(qa.question_points, 0)) DESC,
    (COALESCE(ta.completed_count, 0) + COALESCE(qa.solved_questions, 0)) DESC,
    COALESCE(ta.total_penalty, 0) ASC,
    LOWER(COALESCE(NULLIF(tp.full_name, ''), NULLIF(tp.email, ''), 'Candidate')) ASC;
$$;


ALTER FUNCTION "public"."get_unified_leaderboard"("p_program_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."handle_new_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name),
        avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url),
        updated_at = now();
  return new;
end;
$$;


ALTER FUNCTION "public"."handle_new_user"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin', 'superadmin') and status = 'approved'
  );
$$;


ALTER FUNCTION "public"."is_admin"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_approved"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'approved'
  );
$$;


ALTER FUNCTION "public"."is_approved"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_superadmin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'superadmin' and status = 'approved'
  );
$$;


ALTER FUNCTION "public"."is_superadmin"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."platform_settings" (
    "id" integer DEFAULT 1 NOT NULL,
    "supported_languages" "text"[] DEFAULT ARRAY['C'::"text", 'C++'::"text", 'Python'::"text", 'Java'::"text"] NOT NULL,
    "promotion_threshold" integer DEFAULT 75 NOT NULL,
    "min_completed_assessments" integer DEFAULT 2 NOT NULL,
    "leaderboard_visibility" "text" DEFAULT 'approved'::"text" NOT NULL,
    "evaluation_mode" "text" DEFAULT 'tests_and_ai'::"text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "platform_settings_evaluation_mode_check" CHECK (("evaluation_mode" = ANY (ARRAY['tests_only'::"text", 'tests_and_ai'::"text"]))),
    CONSTRAINT "platform_settings_id_check" CHECK (("id" = 1)),
    CONSTRAINT "platform_settings_min_completed_assessments_check" CHECK (("min_completed_assessments" >= 1)),
    CONSTRAINT "platform_settings_promotion_threshold_check" CHECK ((("promotion_threshold" >= 1) AND ("promotion_threshold" <= 100)))
);


ALTER TABLE "public"."platform_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profiles" (
    "id" "uuid" NOT NULL,
    "email" "text" NOT NULL,
    "full_name" "text" NOT NULL,
    "avatar_url" "text",
    "role" "text" DEFAULT 'candidate'::"text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "rank_title" "text" DEFAULT 'Beginner'::"text" NOT NULL,
    "points" integer DEFAULT 0 NOT NULL,
    "completed_assessments" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "program_id" "uuid",
    CONSTRAINT "profiles_role_check" CHECK (("role" = ANY (ARRAY['superadmin'::"text", 'admin'::"text", 'candidate'::"text"]))),
    CONSTRAINT "profiles_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'approved'::"text", 'rejected'::"text"])))
);


ALTER TABLE "public"."profiles" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."program_chat_messages" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "program_id" "uuid" NOT NULL,
    "sender_id" "uuid" NOT NULL,
    "sender_name" "text" DEFAULT 'Member'::"text" NOT NULL,
    "sender_role" "text" DEFAULT 'candidate'::"text" NOT NULL,
    "body" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "program_chat_messages_body_check" CHECK ((("char_length"(TRIM(BOTH FROM "body")) > 0) AND ("char_length"("body") <= 2000)))
);


ALTER TABLE "public"."program_chat_messages" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."program_tasks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "program_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text" DEFAULT ''::"text" NOT NULL,
    "points" integer DEFAULT 10 NOT NULL,
    "starts_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "due_at" timestamp with time zone NOT NULL,
    "assign_scope" "text" DEFAULT 'all'::"text" NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "requires_zip" boolean DEFAULT false NOT NULL,
    "expected_zip_name" "text",
    CONSTRAINT "program_tasks_assign_scope_check" CHECK (("assign_scope" = ANY (ARRAY['all'::"text", 'selected'::"text"]))),
    CONSTRAINT "program_tasks_points_check" CHECK (("points" >= 0))
);


ALTER TABLE "public"."program_tasks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."programs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "slug" "text" NOT NULL,
    "description" "text" DEFAULT ''::"text" NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."programs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."question_solutions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "question_id" "uuid" NOT NULL,
    "candidate_id" "uuid" NOT NULL,
    "language" "text" DEFAULT 'javascript'::"text" NOT NULL,
    "code" "text" DEFAULT ''::"text" NOT NULL,
    "passed_tests" integer DEFAULT 0 NOT NULL,
    "total_tests" integer DEFAULT 0 NOT NULL,
    "solved" boolean DEFAULT false NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "awarded_points" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."question_solutions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."question_submission_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "question_id" "uuid" NOT NULL,
    "candidate_id" "uuid" NOT NULL,
    "program_id" "uuid",
    "language" "text" DEFAULT 'javascript'::"text" NOT NULL,
    "code" "text" NOT NULL,
    "code_hash" "text" NOT NULL,
    "stdout" "text" DEFAULT ''::"text" NOT NULL,
    "stderr" "text" DEFAULT ''::"text" NOT NULL,
    "passed_tests" integer DEFAULT 0 NOT NULL,
    "total_tests" integer DEFAULT 0 NOT NULL,
    "is_correct" boolean DEFAULT false NOT NULL,
    "verdict" "text" DEFAULT 'Incorrect'::"text" NOT NULL,
    "ai_provider" "text" DEFAULT 'gemini'::"text" NOT NULL,
    "ai_quality_score" integer,
    "ai_analysis" "text" DEFAULT ''::"text" NOT NULL,
    "ai_cached" boolean DEFAULT false NOT NULL,
    "awarded_points" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."question_submission_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."questions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "title" "text" NOT NULL,
    "difficulty" "text" DEFAULT 'Medium'::"text" NOT NULL,
    "statement" "text" NOT NULL,
    "allowed_languages" "text"[] DEFAULT ARRAY['C'::"text", 'C++'::"text", 'Python'::"text", 'Java'::"text"] NOT NULL,
    "points" integer DEFAULT 10 NOT NULL,
    "sample_input" "text" DEFAULT ''::"text" NOT NULL,
    "sample_output" "text" DEFAULT ''::"text" NOT NULL,
    "attachment_url" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "program_id" "uuid" NOT NULL,
    CONSTRAINT "questions_difficulty_check" CHECK (("difficulty" = ANY (ARRAY['Easy'::"text", 'Medium'::"text", 'Hard'::"text"]))),
    CONSTRAINT "questions_points_check" CHECK (("points" > 0))
);


ALTER TABLE "public"."questions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."rate_limit_buckets" (
    "key" "text" NOT NULL,
    "count" integer DEFAULT 1 NOT NULL,
    "reset_at" timestamp with time zone NOT NULL
);


ALTER TABLE "public"."rate_limit_buckets" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."task_assignments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "task_id" "uuid" NOT NULL,
    "program_id" "uuid" NOT NULL,
    "candidate_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'scheduled'::"text" NOT NULL,
    "allocated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "delay_minutes" integer DEFAULT 0 NOT NULL,
    "penalty_points" integer DEFAULT 0 NOT NULL,
    "awarded_points" integer DEFAULT 0 NOT NULL,
    "submission_file_name" "text",
    "submission_file_path" "text",
    "submission_file_size" integer,
    "submission_uploaded_at" timestamp with time zone,
    CONSTRAINT "task_assignments_status_check" CHECK (("status" = ANY (ARRAY['scheduled'::"text", 'in_progress'::"text", 'completed'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."task_assignments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."test_cases" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "question_id" "uuid" NOT NULL,
    "stdin" "text" DEFAULT ''::"text" NOT NULL,
    "expected_stdout" "text" DEFAULT ''::"text" NOT NULL,
    "weight" integer DEFAULT 1 NOT NULL,
    "is_hidden" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "test_cases_weight_check" CHECK (("weight" > 0))
);


ALTER TABLE "public"."test_cases" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_bans" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "banned_by" "uuid",
    "reason" "text" DEFAULT 'Policy violation'::"text" NOT NULL,
    "expires_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "lifted_at" timestamp with time zone,
    "lifted_by" "uuid"
);


ALTER TABLE "public"."user_bans" OWNER TO "postgres";


ALTER TABLE ONLY "public"."platform_settings"
    ADD CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."program_chat_messages"
    ADD CONSTRAINT "program_chat_messages_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."program_tasks"
    ADD CONSTRAINT "program_tasks_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."programs"
    ADD CONSTRAINT "programs_name_key" UNIQUE ("name");



ALTER TABLE ONLY "public"."programs"
    ADD CONSTRAINT "programs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."programs"
    ADD CONSTRAINT "programs_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."question_solutions"
    ADD CONSTRAINT "question_solutions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."question_solutions"
    ADD CONSTRAINT "question_solutions_question_id_candidate_id_key" UNIQUE ("question_id", "candidate_id");



ALTER TABLE ONLY "public"."question_submission_logs"
    ADD CONSTRAINT "question_submission_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."questions"
    ADD CONSTRAINT "questions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."rate_limit_buckets"
    ADD CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("key");



ALTER TABLE ONLY "public"."task_assignments"
    ADD CONSTRAINT "task_assignments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."task_assignments"
    ADD CONSTRAINT "task_assignments_task_id_candidate_id_key" UNIQUE ("task_id", "candidate_id");



ALTER TABLE ONLY "public"."test_cases"
    ADD CONSTRAINT "test_cases_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_bans"
    ADD CONSTRAINT "user_bans_pkey" PRIMARY KEY ("id");



CREATE INDEX "idx_chat_program_created" ON "public"."program_chat_messages" USING "btree" ("program_id", "created_at" DESC);



CREATE INDEX "idx_profiles_program" ON "public"."profiles" USING "btree" ("program_id");



CREATE INDEX "idx_profiles_program_status_points" ON "public"."profiles" USING "btree" ("program_id", "status", "points" DESC);



CREATE INDEX "idx_profiles_role_status_program" ON "public"."profiles" USING "btree" ("role", "status", "program_id");



CREATE INDEX "idx_profiles_status_created" ON "public"."profiles" USING "btree" ("status", "created_at" DESC);



CREATE INDEX "idx_program_chat_prog_created" ON "public"."program_chat_messages" USING "btree" ("program_id", "created_at" DESC);



CREATE INDEX "idx_program_chat_program_created" ON "public"."program_chat_messages" USING "btree" ("program_id", "created_at" DESC);



CREATE INDEX "idx_program_tasks_due_at" ON "public"."program_tasks" USING "btree" ("due_at");



CREATE INDEX "idx_program_tasks_program_id" ON "public"."program_tasks" USING "btree" ("program_id");



CREATE INDEX "idx_qs_candidate_solved" ON "public"."question_solutions" USING "btree" ("candidate_id", "solved");



CREATE INDEX "idx_qs_solved_candidate" ON "public"."question_solutions" USING "btree" ("candidate_id", "question_id") WHERE ("solved" = true);



CREATE INDEX "idx_qsl_candidate_question" ON "public"."question_submission_logs" USING "btree" ("candidate_id", "question_id", "created_at" DESC);



CREATE INDEX "idx_qsl_created_at_desc" ON "public"."question_submission_logs" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_qsl_program_created" ON "public"."question_submission_logs" USING "btree" ("program_id", "created_at" DESC);



CREATE INDEX "idx_qsub_logs_cand_q_created" ON "public"."question_submission_logs" USING "btree" ("candidate_id", "question_id", "created_at" DESC);



CREATE INDEX "idx_qsub_logs_candidate" ON "public"."question_submission_logs" USING "btree" ("candidate_id", "created_at" DESC);



CREATE INDEX "idx_qsub_logs_created" ON "public"."question_submission_logs" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_qsub_logs_program" ON "public"."question_submission_logs" USING "btree" ("program_id", "created_at" DESC);



CREATE INDEX "idx_qsub_logs_program_created" ON "public"."question_submission_logs" USING "btree" ("program_id", "created_at" DESC);



CREATE INDEX "idx_qsub_logs_question" ON "public"."question_submission_logs" USING "btree" ("question_id");



CREATE INDEX "idx_question_solutions_cand_solved" ON "public"."question_solutions" USING "btree" ("candidate_id", "solved");



CREATE INDEX "idx_question_solutions_candidate" ON "public"."question_solutions" USING "btree" ("candidate_id");



CREATE INDEX "idx_question_solutions_candidate_solved" ON "public"."question_solutions" USING "btree" ("candidate_id", "question_id") WHERE ("solved" = true);



CREATE INDEX "idx_question_solutions_question" ON "public"."question_solutions" USING "btree" ("question_id");



CREATE INDEX "idx_question_submission_logs_created" ON "public"."question_submission_logs" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_question_submission_logs_program_created" ON "public"."question_submission_logs" USING "btree" ("program_id", "created_at" DESC);



CREATE INDEX "idx_questions_program" ON "public"."questions" USING "btree" ("program_id");



CREATE INDEX "idx_questions_program_created" ON "public"."questions" USING "btree" ("program_id", "created_at" DESC);



CREATE INDEX "idx_ta_candidate_status" ON "public"."task_assignments" USING "btree" ("candidate_id", "status");



CREATE INDEX "idx_ta_program_status_candidate" ON "public"."task_assignments" USING "btree" ("program_id", "status", "candidate_id");



CREATE INDEX "idx_task_assignments_cand_status" ON "public"."task_assignments" USING "btree" ("candidate_id", "status");



CREATE INDEX "idx_task_assignments_candidate" ON "public"."task_assignments" USING "btree" ("candidate_id");



CREATE INDEX "idx_task_assignments_program" ON "public"."task_assignments" USING "btree" ("program_id");



CREATE INDEX "idx_task_assignments_program_candidate" ON "public"."task_assignments" USING "btree" ("program_id", "candidate_id") WHERE ("status" <> 'cancelled'::"text");



CREATE INDEX "idx_task_assignments_task" ON "public"."task_assignments" USING "btree" ("task_id");



CREATE INDEX "idx_test_cases_question" ON "public"."test_cases" USING "btree" ("question_id");



CREATE INDEX "idx_test_cases_question_id" ON "public"."test_cases" USING "btree" ("question_id");



CREATE INDEX "idx_user_bans_active" ON "public"."user_bans" USING "btree" ("user_id", "lifted_at", "expires_at");



CREATE INDEX "idx_user_bans_active_lookup" ON "public"."user_bans" USING "btree" ("user_id", "created_at" DESC) WHERE ("lifted_at" IS NULL);



CREATE INDEX "idx_user_bans_user_id" ON "public"."user_bans" USING "btree" ("user_id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."program_chat_messages"
    ADD CONSTRAINT "program_chat_messages_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."program_chat_messages"
    ADD CONSTRAINT "program_chat_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."program_tasks"
    ADD CONSTRAINT "program_tasks_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."program_tasks"
    ADD CONSTRAINT "program_tasks_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."programs"
    ADD CONSTRAINT "programs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."question_solutions"
    ADD CONSTRAINT "question_solutions_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."question_solutions"
    ADD CONSTRAINT "question_solutions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."question_submission_logs"
    ADD CONSTRAINT "question_submission_logs_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."question_submission_logs"
    ADD CONSTRAINT "question_submission_logs_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."question_submission_logs"
    ADD CONSTRAINT "question_submission_logs_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."questions"
    ADD CONSTRAINT "questions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."questions"
    ADD CONSTRAINT "questions_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."task_assignments"
    ADD CONSTRAINT "task_assignments_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."task_assignments"
    ADD CONSTRAINT "task_assignments_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."task_assignments"
    ADD CONSTRAINT "task_assignments_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "public"."program_tasks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."test_cases"
    ADD CONSTRAINT "test_cases_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_bans"
    ADD CONSTRAINT "user_bans_banned_by_fkey" FOREIGN KEY ("banned_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."user_bans"
    ADD CONSTRAINT "user_bans_lifted_by_fkey" FOREIGN KEY ("lifted_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."user_bans"
    ADD CONSTRAINT "user_bans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



CREATE POLICY "Admins can manage program_tasks" ON "public"."program_tasks" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"]))))));



CREATE POLICY "Admins can manage task_assignments" ON "public"."task_assignments" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"]))))));



CREATE POLICY "Admins can manage user_bans" ON "public"."user_bans" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"]))))));



CREATE POLICY "Admins can view all question_solutions" ON "public"."question_solutions" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"]))))));



CREATE POLICY "Admins can view all question_submission_logs" ON "public"."question_submission_logs" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"]))))));



CREATE POLICY "Candidates can read questions in their program" ON "public"."questions" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND (("p"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"])) OR ("questions"."program_id" IS NULL) OR ("questions"."program_id" = "p"."program_id"))))));



CREATE POLICY "Candidates can view assigned program_tasks" ON "public"."program_tasks" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."task_assignments" "ta"
  WHERE (("ta"."task_id" = "program_tasks"."id") AND ("ta"."candidate_id" = "auth"."uid"())))));



CREATE POLICY "Candidates can view own question_solutions" ON "public"."question_solutions" FOR SELECT TO "authenticated" USING (("candidate_id" = "auth"."uid"()));



CREATE POLICY "Candidates can view own question_submission_logs" ON "public"."question_submission_logs" FOR SELECT TO "authenticated" USING (("candidate_id" = "auth"."uid"()));



CREATE POLICY "Candidates can view own task_assignments" ON "public"."task_assignments" FOR SELECT TO "authenticated" USING (("candidate_id" = "auth"."uid"()));



CREATE POLICY "Only admins can delete questions" ON "public"."questions" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"]))))));



CREATE POLICY "Only admins can insert questions" ON "public"."questions" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"]))))));



CREATE POLICY "Only admins can update questions" ON "public"."questions" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"]))))));



CREATE POLICY "Program members and admins can read chat" ON "public"."program_chat_messages" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."id" = "auth"."uid"()) AND (("p"."role" = ANY (ARRAY['admin'::"text", 'superadmin'::"text"])) OR ("p"."program_id" = "program_chat_messages"."program_id"))))));



CREATE POLICY "Users can view their own ban status" ON "public"."user_bans" FOR SELECT USING (("auth"."uid"() = "user_id"));



ALTER TABLE "public"."platform_settings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "profiles_admin_update" ON "public"."profiles" FOR UPDATE USING ("public"."is_admin"());



CREATE POLICY "profiles_select_self_or_approved" ON "public"."profiles" FOR SELECT USING ((("id" = "auth"."uid"()) OR "public"."is_admin"() OR ("public"."is_approved"() AND ("status" = 'approved'::"text") AND ("role" = 'candidate'::"text") AND ("program_id" IS NOT NULL) AND ("program_id" = "public"."current_program_id"()))));



ALTER TABLE "public"."program_chat_messages" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."program_tasks" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."programs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "programs_select" ON "public"."programs" FOR SELECT USING (("public"."is_admin"() OR ("public"."is_approved"() AND ("id" = "public"."current_program_id"()))));



CREATE POLICY "programs_superadmin_write" ON "public"."programs" USING ("public"."is_superadmin"());



ALTER TABLE "public"."question_solutions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."question_submission_logs" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."questions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."rate_limit_buckets" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "settings_admin_all" ON "public"."platform_settings" USING ("public"."is_admin"());



CREATE POLICY "settings_read" ON "public"."platform_settings" FOR SELECT USING (("public"."is_approved"() OR "public"."is_admin"()));



ALTER TABLE "public"."task_assignments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."test_cases" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "test_cases_admin_all" ON "public"."test_cases" USING ("public"."is_admin"());



CREATE POLICY "test_cases_candidate_visible" ON "public"."test_cases" FOR SELECT USING ((("is_hidden" = false) AND "public"."is_approved"()));



ALTER TABLE "public"."user_bans" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_rate_limit"("p_key" "text", "p_max_requests" integer, "p_window_ms" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_rate_limit"("p_key" "text", "p_max_requests" integer, "p_window_ms" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_unified_leaderboard"("p_program_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_unified_leaderboard"("p_program_id" "uuid") TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."platform_settings" TO "anon";
GRANT ALL ON TABLE "public"."platform_settings" TO "authenticated";
GRANT ALL ON TABLE "public"."platform_settings" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."profiles" TO "anon";
GRANT ALL ON TABLE "public"."profiles" TO "authenticated";
GRANT ALL ON TABLE "public"."profiles" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."program_chat_messages" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."program_chat_messages" TO "authenticated";
GRANT ALL ON TABLE "public"."program_chat_messages" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."program_tasks" TO "anon";
GRANT ALL ON TABLE "public"."program_tasks" TO "authenticated";
GRANT ALL ON TABLE "public"."program_tasks" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."programs" TO "anon";
GRANT ALL ON TABLE "public"."programs" TO "authenticated";
GRANT ALL ON TABLE "public"."programs" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."question_solutions" TO "anon";
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."question_solutions" TO "authenticated";
GRANT ALL ON TABLE "public"."question_solutions" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."question_submission_logs" TO "anon";
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."question_submission_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."question_submission_logs" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."questions" TO "anon";
GRANT ALL ON TABLE "public"."questions" TO "authenticated";
GRANT ALL ON TABLE "public"."questions" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."rate_limit_buckets" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."task_assignments" TO "anon";
GRANT ALL ON TABLE "public"."task_assignments" TO "authenticated";
GRANT ALL ON TABLE "public"."task_assignments" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."test_cases" TO "anon";
GRANT ALL ON TABLE "public"."test_cases" TO "authenticated";
GRANT ALL ON TABLE "public"."test_cases" TO "service_role";



GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."user_bans" TO "anon";
GRANT ALL ON TABLE "public"."user_bans" TO "authenticated";
GRANT ALL ON TABLE "public"."user_bans" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO "service_role";








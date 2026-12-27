-- ==============================================================================
-- MIGRATION: 20261226000001_admin_console_and_security_hardening.sql
-- TARGET: STAGED LOCALLY ONLY — DO NOT EXECUTE ON PRODUCTION WITHOUT REVIEW
-- MỤC TIÊU:
--   1. Admin Console Audit Logs (`public.admin_audit_logs`) & Owner-only RLS
--   2. Privileged Profile Columns Guard Trigger (`public.protect_profile_privileged_columns`)
--   3. Wallet & Payment Transactions Hardening (`user_wallets`, `payment_transactions.user_id DROP NOT NULL`)
--   4. Encrypted/Isolated 2FA Secrets (`public.user_security_secrets`) & Server-side TOTP RPCs
--   5. Workspace, Coupon & Redemption RLS Tightening + Atomic `redeem_dynamic_coupon`
--   6. Preserved AI & Payment RPCs with `app.bypass_profile_protection` + `sync_periodic_credit_reset`
--   7. Cloud-First Calendar Sync (`public.planner_blocks`)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------------------------
-- 1. PUBLIC.ADMIN_AUDIT_LOGS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_table TEXT,
  target_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at ON public.admin_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_actor ON public.admin_audit_logs (actor_id);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_audit_logs_service_role" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_service_role" ON public.admin_audit_logs
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "admin_audit_logs_owner_select" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_owner_select" ON public.admin_audit_logs
  FOR SELECT TO authenticated
  USING (
    ((auth.jwt()->'app_metadata'->>'role') IN ('admin', 'founder'))
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (select auth.uid())
        AND (p.is_owner = true OR p.role IN ('founder', 'admin'))
    )
  );

REVOKE ALL ON public.admin_audit_logs FROM anon;

-- ------------------------------------------------------------------------------
-- 2. PRIVILEGED PROFILE COLUMNS PROTECTION TRIGGER
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS is_owner BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS is_lifetime BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS plan TEXT DEFAULT 'free';
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS pro_expires_at TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS credits BIGINT DEFAULT 50;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS ai_credits_balance BIGINT DEFAULT 50;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS free_credits BIGINT NOT NULL DEFAULT 50;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS purchased_credits BIGINT NOT NULL DEFAULT 0;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS last_weekly_reset TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS last_monthly_reset TIMESTAMPTZ DEFAULT NOW();

CREATE OR REPLACE FUNCTION public.protect_profile_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Bypass for service_role, explicit internal RPC bypass flag, or nested triggers
  -- (inside this trigger itself pg_trigger_depth() = 1, so parent triggers like
  --  auth.users -> handle_new_user() run at depth > 1 while direct client INSERTs run at depth = 1)
  IF current_setting('role', true) = 'service_role'
     OR COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
     OR COALESCE(current_setting('app.bypass_profile_protection', true), '') = 'true'
     OR pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.role := 'user';
    NEW.is_owner := FALSE;
    NEW.is_lifetime := FALSE;
    NEW.plan := 'free';
    NEW.plan_expires_at := NULL;
    NEW.pro_expires_at := NULL;
    NEW.credits := 50;
    NEW.ai_credits_balance := 50;
    NEW.free_credits := 50;
    NEW.purchased_credits := 0;
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.is_owner IS DISTINCT FROM OLD.is_owner
     OR NEW.is_lifetime IS DISTINCT FROM OLD.is_lifetime
     OR NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.plan_expires_at IS DISTINCT FROM OLD.plan_expires_at
     OR NEW.pro_expires_at IS DISTINCT FROM OLD.pro_expires_at
     OR NEW.credits IS DISTINCT FROM OLD.credits
     OR NEW.ai_credits_balance IS DISTINCT FROM OLD.ai_credits_balance
     OR NEW.free_credits IS DISTINCT FROM OLD.free_credits
     OR NEW.purchased_credits IS DISTINCT FROM OLD.purchased_credits THEN
    RAISE EXCEPTION 'Forbidden: privileged profile columns require service_role';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_privileged_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_privileged_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_privileged_columns();

-- ------------------------------------------------------------------------------
-- 3. PUBLIC.USER_WALLETS & PUBLIC.PAYMENT_TRANSACTIONS HARDENING
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.user_wallets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users update own wallet" ON public.user_wallets;
DROP POLICY IF EXISTS "user_wallets_update_own" ON public.user_wallets;
DROP POLICY IF EXISTS "Allow user update own wallet" ON public.user_wallets;
DROP POLICY IF EXISTS "Users read own wallet" ON public.user_wallets;
DROP POLICY IF EXISTS "user_wallets_select_own" ON public.user_wallets;
DROP POLICY IF EXISTS "user_wallets_service_role" ON public.user_wallets;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN (
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'user_wallets'
      AND (
        cmd IN ('INSERT', 'UPDATE', 'DELETE')
        OR 'anon' = ANY(roles)
        OR 'public' = ANY(roles)
      )
  ) LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.user_wallets', r.policyname);
  END LOOP;
END $$;

CREATE POLICY "user_wallets_select_own" ON public.user_wallets
  FOR SELECT TO authenticated
  USING ((select auth.uid())::text = user_id::text);

CREATE POLICY "user_wallets_service_role" ON public.user_wallets
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

REVOKE ALL ON public.user_wallets FROM anon;

-- Allow NULL user_id on unmatched SePay transactions pending manual reconciliation
ALTER TABLE IF EXISTS public.payment_transactions ALTER COLUMN user_id DROP NOT NULL;

-- ------------------------------------------------------------------------------
-- 4. PUBLIC.USER_SECURITY_SECRETS & SERVER-SIDE TOTP RPCS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_security_secrets (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  totp_secret TEXT,
  backup_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_security_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_security_secrets_service_role" ON public.user_security_secrets;
CREATE POLICY "user_security_secrets_service_role" ON public.user_security_secrets
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

REVOKE ALL ON public.user_security_secrets FROM anon, authenticated;

-- Backfill non-empty 2FA secrets from public.profiles into isolated table, then scrub profiles
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'totp_secret'
  ) THEN
    INSERT INTO public.user_security_secrets (user_id, totp_secret, backup_codes, updated_at)
    SELECT
      p.id::uuid,
      p.totp_secret,
      COALESCE(p.backup_codes, '[]'::jsonb),
      NOW()
    FROM public.profiles p
    INNER JOIN auth.users u ON u.id = p.id::uuid
    WHERE (p.totp_secret IS NOT NULL AND p.totp_secret <> '')
       OR (p.backup_codes IS NOT NULL AND jsonb_array_length(p.backup_codes) > 0)
    ON CONFLICT (user_id) DO UPDATE
    SET
      totp_secret = COALESCE(NULLIF(EXCLUDED.totp_secret, ''), public.user_security_secrets.totp_secret),
      backup_codes = CASE
        WHEN jsonb_array_length(EXCLUDED.backup_codes) > 0 THEN EXCLUDED.backup_codes
        ELSE public.user_security_secrets.backup_codes
      END,
      updated_at = NOW();

    PERFORM set_config('app.bypass_profile_protection', 'true', true);
    UPDATE public.profiles
    SET
      secondary_password_hash = NULL,
      totp_secret = NULL,
      backup_codes = '[]'::jsonb
    WHERE secondary_password_hash IS NOT NULL
       OR totp_secret IS NOT NULL
       OR (backup_codes IS NOT NULL AND backup_codes <> '[]'::jsonb);
  END IF;
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;

-- Internal Base32 + RFC 6238 HMAC-SHA1 TOTP helper (pgcrypto)
CREATE OR REPLACE FUNCTION public._verify_rfc6238_totp(p_secret TEXT, p_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_secret TEXT := UPPER(REGEXP_REPLACE(COALESCE(p_secret, ''), '[^A-Z2-7]', '', 'g'));
  v_clean_code TEXT := REGEXP_REPLACE(COALESCE(p_code, ''), '\D', '', 'g');
  v_alphabet TEXT := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  v_bits BIGINT := 0;
  v_bit_count INT := 0;
  v_key BYTEA := ''::bytea;
  v_i INT;
  v_val INT;
  v_step BIGINT := FLOOR(EXTRACT(EPOCH FROM NOW()) / 30);
  v_offset_step INT;
  v_counter BIGINT;
  v_counter_bytes BYTEA;
  v_hmac BYTEA;
  v_dyn_offset INT;
  v_bin_code INT;
  v_otp TEXT;
BEGIN
  IF LENGTH(v_clean_secret) < 8 OR LENGTH(v_clean_code) <> 6 THEN
    RETURN FALSE;
  END IF;

  -- Decode Base32 secret to bytea
  FOR v_i IN 1..LENGTH(v_clean_secret) LOOP
    v_val := POSITION(SUBSTR(v_clean_secret, v_i, 1) IN v_alphabet) - 1;
    IF v_val < 0 THEN
      RETURN FALSE;
    END IF;
    v_bits := (v_bits << 5) | v_val;
    v_bit_count := v_bit_count + 5;
    IF v_bit_count >= 8 THEN
      v_bit_count := v_bit_count - 8;
      v_key := v_key || SET_BYTE('\x00'::bytea, 0, ((v_bits >> v_bit_count) & 255)::INT);
    END IF;
  END LOOP;

  -- Check window [-1, 0, +1] (30-second steps)
  FOR v_offset_step IN -1..1 LOOP
    v_counter := v_step + v_offset_step;
    v_counter_bytes := DECODE(LPAD(TO_HEX(v_counter), 16, '0'), 'hex');
    v_hmac := public.hmac(v_counter_bytes, v_key, 'sha1');
    v_dyn_offset := GET_BYTE(v_hmac, 19) & 15;
    v_bin_code := ((GET_BYTE(v_hmac, v_dyn_offset) & 127) << 24)
                | ((GET_BYTE(v_hmac, v_dyn_offset + 1) & 255) << 16)
                | ((GET_BYTE(v_hmac, v_dyn_offset + 2) & 255) << 8)
                | (GET_BYTE(v_hmac, v_dyn_offset + 3) & 255);
    v_otp := LPAD((v_bin_code % 1000000)::TEXT, 6, '0');
    IF v_otp = v_clean_code THEN
      RETURN TRUE;
    END IF;
  END LOOP;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public._verify_rfc6238_totp(TEXT, TEXT) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enable_user_totp(p_secret TEXT, p_backup_codes JSONB DEFAULT '[]'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  INSERT INTO public.user_security_secrets (user_id, totp_secret, backup_codes, updated_at)
  VALUES (v_uid, p_secret, COALESCE(p_backup_codes, '[]'::jsonb), NOW())
  ON CONFLICT (user_id) DO UPDATE
  SET
    totp_secret = EXCLUDED.totp_secret,
    backup_codes = EXCLUDED.backup_codes,
    updated_at = NOW();

  PERFORM set_config('app.bypass_profile_protection', 'true', true);
  UPDATE public.profiles
  SET
    two_factor_enabled = TRUE,
    is_2fa_enabled = TRUE,
    totp_secret = NULL,
    backup_codes = '[]'::jsonb,
    updated_at = NOW()
  WHERE id::text = v_uid::text;

  RETURN jsonb_build_object('success', true, 'is_enabled', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_user_totp(p_code TEXT DEFAULT NULL, p_user_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_uid UUID := auth.uid();
  v_target_uid UUID := COALESCE(p_user_id, auth.uid());
  v_secret_row RECORD;
  v_profile_enabled BOOLEAN := FALSE;
  v_is_enabled BOOLEAN := FALSE;
  v_clean_input TEXT := UPPER(REGEXP_REPLACE(COALESCE(p_code, ''), '[\s-]', '', 'g'));
  v_totp_valid BOOLEAN := FALSE;
  v_used_backup BOOLEAN := FALSE;
  v_remaining_codes JSONB := '[]'::jsonb;
  v_code_elem TEXT;
BEGIN
  IF current_setting('role', true) <> 'service_role' THEN
    IF v_caller_uid IS NULL OR v_target_uid IS NULL OR v_target_uid <> v_caller_uid THEN
      RAISE EXCEPTION 'Forbidden';
    END IF;
  END IF;

  SELECT COALESCE(two_factor_enabled, is_2fa_enabled, false) INTO v_profile_enabled
  FROM public.profiles
  WHERE id::text = v_target_uid::text
  LIMIT 1;

  SELECT * INTO v_secret_row
  FROM public.user_security_secrets
  WHERE user_id = v_target_uid;

  v_is_enabled := COALESCE(v_profile_enabled, false)
    OR (v_secret_row.totp_secret IS NOT NULL AND v_secret_row.totp_secret <> '');

  -- Status-only check when p_code is omitted/NULL: NEVER expose totp_secret or backup_codes
  IF p_code IS NULL OR TRIM(p_code) = '' THEN
    RETURN jsonb_build_object('is_enabled', v_is_enabled);
  END IF;

  IF NOT FOUND OR v_secret_row.totp_secret IS NULL OR v_secret_row.totp_secret = '' THEN
    RETURN jsonb_build_object('is_enabled', v_is_enabled, 'valid', false, 'used_backup_code', false);
  END IF;

  -- 1. Check 6-digit RFC 6238 TOTP
  IF LENGTH(REGEXP_REPLACE(COALESCE(p_code, ''), '\D', '', 'g')) = 6 THEN
    v_totp_valid := public._verify_rfc6238_totp(v_secret_row.totp_secret, p_code);
    IF v_totp_valid THEN
      RETURN jsonb_build_object('is_enabled', true, 'valid', true, 'used_backup_code', false);
    END IF;
  END IF;

  -- 2. Check & consume one-time backup code
  IF v_secret_row.backup_codes IS NOT NULL AND jsonb_typeof(v_secret_row.backup_codes) = 'array' THEN
    FOR v_code_elem IN SELECT jsonb_array_elements_text(v_secret_row.backup_codes) LOOP
      IF NOT v_used_backup AND UPPER(REGEXP_REPLACE(COALESCE(v_code_elem, ''), '[\s-]', '', 'g')) = v_clean_input THEN
        v_used_backup := TRUE;
      ELSE
        v_remaining_codes := v_remaining_codes || to_jsonb(v_code_elem);
      END IF;
    END LOOP;

    IF v_used_backup THEN
      UPDATE public.user_security_secrets
      SET backup_codes = v_remaining_codes,
          updated_at = NOW()
      WHERE user_id = v_target_uid;

      RETURN jsonb_build_object('is_enabled', true, 'valid', true, 'used_backup_code', true);
    END IF;
  END IF;

  RETURN jsonb_build_object('is_enabled', v_is_enabled, 'valid', false, 'used_backup_code', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.disable_user_totp()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  DELETE FROM public.user_security_secrets WHERE user_id = v_uid;

  PERFORM set_config('app.bypass_profile_protection', 'true', true);
  UPDATE public.profiles
  SET
    two_factor_enabled = FALSE,
    is_2fa_enabled = FALSE,
    totp_secret = NULL,
    backup_codes = '[]'::jsonb,
    updated_at = NOW()
  WHERE id::text = v_uid::text;

  RETURN jsonb_build_object('success', true, 'is_enabled', false);
END;
$$;

REVOKE ALL ON FUNCTION public.enable_user_totp(TEXT, JSONB) FROM public, anon;
REVOKE ALL ON FUNCTION public.verify_user_totp(TEXT, UUID) FROM public, anon;
REVOKE ALL ON FUNCTION public.disable_user_totp() FROM public, anon;

GRANT EXECUTE ON FUNCTION public.enable_user_totp(TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_user_totp(TEXT, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.disable_user_totp() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 5. WORKSPACE, COUPONS & REDEMPTIONS RLS TIGHTENING + ATOMIC COUPON ENGINE
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.ai_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.coupon_redemptions ENABLE ROW LEVEL SECURITY;

-- Drop legacy permissive policies across all 6 tables
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN (
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('projects', 'tasks', 'notes', 'ai_conversations', 'ai_messages', 'coupon_redemptions')
  ) LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- Owner-scoped policies for projects
CREATE POLICY "projects_select_own" ON public.projects FOR SELECT TO authenticated USING ((select auth.uid())::text = user_id::text);
CREATE POLICY "projects_insert_own" ON public.projects FOR INSERT TO authenticated WITH CHECK ((select auth.uid())::text = user_id::text);
CREATE POLICY "projects_update_own" ON public.projects FOR UPDATE TO authenticated USING ((select auth.uid())::text = user_id::text) WITH CHECK ((select auth.uid())::text = user_id::text);
CREATE POLICY "projects_delete_own" ON public.projects FOR DELETE TO authenticated USING ((select auth.uid())::text = user_id::text);
CREATE POLICY "projects_service_role" ON public.projects FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Owner-scoped policies for tasks
CREATE POLICY "tasks_select_own" ON public.tasks FOR SELECT TO authenticated USING ((select auth.uid())::text = user_id::text);
CREATE POLICY "tasks_insert_own" ON public.tasks FOR INSERT TO authenticated WITH CHECK ((select auth.uid())::text = user_id::text);
CREATE POLICY "tasks_update_own" ON public.tasks FOR UPDATE TO authenticated USING ((select auth.uid())::text = user_id::text) WITH CHECK ((select auth.uid())::text = user_id::text);
CREATE POLICY "tasks_delete_own" ON public.tasks FOR DELETE TO authenticated USING ((select auth.uid())::text = user_id::text);
CREATE POLICY "tasks_service_role" ON public.tasks FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Owner-scoped policies for notes
CREATE POLICY "notes_select_own" ON public.notes FOR SELECT TO authenticated USING ((select auth.uid())::text = user_id::text);
CREATE POLICY "notes_insert_own" ON public.notes FOR INSERT TO authenticated WITH CHECK ((select auth.uid())::text = user_id::text);
CREATE POLICY "notes_update_own" ON public.notes FOR UPDATE TO authenticated USING ((select auth.uid())::text = user_id::text) WITH CHECK ((select auth.uid())::text = user_id::text);
CREATE POLICY "notes_delete_own" ON public.notes FOR DELETE TO authenticated USING ((select auth.uid())::text = user_id::text);
CREATE POLICY "notes_service_role" ON public.notes FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Owner-scoped policies for ai_conversations
CREATE POLICY "ai_conversations_select_own" ON public.ai_conversations FOR SELECT TO authenticated USING ((select auth.uid())::text = user_id::text);
CREATE POLICY "ai_conversations_insert_own" ON public.ai_conversations FOR INSERT TO authenticated WITH CHECK ((select auth.uid())::text = user_id::text);
CREATE POLICY "ai_conversations_update_own" ON public.ai_conversations FOR UPDATE TO authenticated USING ((select auth.uid())::text = user_id::text) WITH CHECK ((select auth.uid())::text = user_id::text);
CREATE POLICY "ai_conversations_delete_own" ON public.ai_conversations FOR DELETE TO authenticated USING ((select auth.uid())::text = user_id::text);
CREATE POLICY "ai_conversations_service_role" ON public.ai_conversations FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Owner-scoped policies for ai_messages
CREATE POLICY "ai_messages_select_own" ON public.ai_messages FOR SELECT TO authenticated USING ((select auth.uid())::text = user_id::text);
CREATE POLICY "ai_messages_insert_own" ON public.ai_messages FOR INSERT TO authenticated WITH CHECK ((select auth.uid())::text = user_id::text);
CREATE POLICY "ai_messages_update_own" ON public.ai_messages FOR UPDATE TO authenticated USING ((select auth.uid())::text = user_id::text) WITH CHECK ((select auth.uid())::text = user_id::text);
CREATE POLICY "ai_messages_delete_own" ON public.ai_messages FOR DELETE TO authenticated USING ((select auth.uid())::text = user_id::text);
CREATE POLICY "ai_messages_service_role" ON public.ai_messages FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Owner-scoped policies for coupon_redemptions
CREATE POLICY "coupon_redemptions_select_own" ON public.coupon_redemptions FOR SELECT TO authenticated USING ((select auth.uid())::text = user_id::text);
CREATE POLICY "coupon_redemptions_insert_own" ON public.coupon_redemptions FOR INSERT TO authenticated WITH CHECK ((select auth.uid())::text = user_id::text);
CREATE POLICY "coupon_redemptions_service_role" ON public.coupon_redemptions FOR ALL TO service_role USING (true) WITH CHECK (true);

REVOKE ALL ON public.projects FROM anon;
REVOKE ALL ON public.tasks FROM anon;
REVOKE ALL ON public.notes FROM anon;
REVOKE ALL ON public.ai_conversations FROM anon;
REVOKE ALL ON public.ai_messages FROM anon;
REVOKE ALL ON public.coupon_redemptions FROM anon;

-- Atomic redeem_dynamic_coupon(p_code TEXT, p_user_id TEXT)
DROP FUNCTION IF EXISTS public.redeem_dynamic_coupon(TEXT, UUID);

CREATE OR REPLACE FUNCTION public.redeem_dynamic_coupon(p_code TEXT, p_user_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_coupon RECORD;
  v_norm_type TEXT;
  v_discount INTEGER;
  v_days INTEGER;
  v_credits INTEGER;
  v_remaining INTEGER;
  v_is_lifetime BOOLEAN := FALSE;
  v_cur_expires TIMESTAMPTZ;
  v_next_expires TIMESTAMPTZ;
  v_bonus_credits INTEGER := 0;
BEGIN
  IF current_setting('role', true) <> 'service_role'
     AND ((select auth.uid()) IS NULL OR (select auth.uid())::text <> TRIM(COALESCE(p_user_id, ''))) THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Forbidden: xác thực tài khoản không khớp.'
    );
  END IF;

  SELECT * INTO v_coupon
  FROM public.coupons
  WHERE UPPER(TRIM(code)) = UPPER(TRIM(p_code)) AND is_active = TRUE
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Mã coupon không tồn tại hoặc đã bị khóa.'
    );
  END IF;

  IF v_coupon.expires_at IS NOT NULL AND v_coupon.expires_at < NOW() THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Mã coupon này đã hết hạn sử dụng.'
    );
  END IF;

  IF v_coupon.max_uses IS NOT NULL AND v_coupon.max_uses > 0 AND v_coupon.used_count >= v_coupon.max_uses THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Mã coupon đã đạt giới hạn lượt sử dụng!'
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.coupon_redemptions
    WHERE coupon_id = v_coupon.id AND user_id::text = TRIM(p_user_id)
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Bạn đã sử dụng mã ưu đãi này rồi.'
    );
  END IF;

  UPDATE public.coupons
  SET used_count = used_count + 1, updated_at = NOW()
  WHERE id = v_coupon.id;

  INSERT INTO public.coupon_redemptions (coupon_id, user_id)
  VALUES (v_coupon.id, TRIM(p_user_id));

  v_norm_type := CASE
    WHEN v_coupon.type IN ('free_lifetime', 'lifetime') THEN 'lifetime'
    ELSE v_coupon.type
  END;

  v_discount := COALESCE(v_coupon.discount_percent, CASE WHEN v_coupon.type = 'discount_percent' THEN v_coupon.value::integer ELSE 0 END, 0);
  v_days := COALESCE(v_coupon.free_days, CASE WHEN v_coupon.type = 'free_days' THEN v_coupon.value::integer ELSE 0 END, 0);
  v_credits := COALESCE(v_coupon.credits_reward, CASE WHEN v_coupon.type = 'credits' THEN v_coupon.value::integer ELSE 0 END, 0);

  -- Server-side atomic entitlement & credit application
  PERFORM set_config('app.bypass_profile_protection', 'true', true);

  IF v_norm_type = 'lifetime' THEN
    UPDATE public.profiles
    SET
      plan = 'lifetime',
      is_lifetime = TRUE,
      plan_expires_at = NULL,
      pro_expires_at = NULL,
      updated_at = NOW()
    WHERE id::text = TRIM(p_user_id);
  ELSIF v_norm_type = 'free_days' AND v_days > 0 THEN
    SELECT COALESCE(is_lifetime, false) OR plan = 'lifetime', COALESCE(plan_expires_at, pro_expires_at)
    INTO v_is_lifetime, v_cur_expires
    FROM public.profiles
    WHERE id::text = TRIM(p_user_id)
    LIMIT 1;

    IF v_is_lifetime THEN
      v_bonus_credits := CASE WHEN v_days = 7 THEN 750 WHEN v_days = 30 THEN 3000 ELSE GREATEST(100, v_days * 100) END;
      IF TRIM(p_user_id) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
        INSERT INTO public.user_wallets (user_id, credits_balance, purchased_credits, updated_at)
        VALUES (TRIM(p_user_id)::uuid, 50 + v_bonus_credits, v_bonus_credits, NOW())
        ON CONFLICT (user_id) DO UPDATE
        SET
          credits_balance = public.user_wallets.credits_balance + v_bonus_credits,
          purchased_credits = public.user_wallets.purchased_credits + v_bonus_credits,
          updated_at = NOW();
      END IF;
      UPDATE public.profiles
      SET
        credits = COALESCE(credits, 50) + v_bonus_credits,
        ai_credits_balance = COALESCE(ai_credits_balance, 50) + v_bonus_credits,
        purchased_credits = COALESCE(purchased_credits, 0) + v_bonus_credits,
        updated_at = NOW()
      WHERE id::text = TRIM(p_user_id);
    ELSE
      IF v_cur_expires IS NOT NULL AND v_cur_expires > NOW() THEN
        v_next_expires := v_cur_expires + (v_days * INTERVAL '1 day');
      ELSE
        v_next_expires := NOW() + (v_days * INTERVAL '1 day');
      END IF;
      UPDATE public.profiles
      SET
        plan = 'pro',
        plan_expires_at = v_next_expires,
        pro_expires_at = v_next_expires,
        updated_at = NOW()
      WHERE id::text = TRIM(p_user_id);
    END IF;
  ELSIF v_norm_type = 'credits' AND v_credits > 0 THEN
    IF TRIM(p_user_id) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
      INSERT INTO public.user_wallets (user_id, credits_balance, purchased_credits, updated_at)
      VALUES (TRIM(p_user_id)::uuid, 50 + v_credits, v_credits, NOW())
      ON CONFLICT (user_id) DO UPDATE
      SET
        credits_balance = public.user_wallets.credits_balance + v_credits,
        purchased_credits = public.user_wallets.purchased_credits + v_credits,
        updated_at = NOW();
    END IF;
    UPDATE public.profiles
    SET
      credits = COALESCE(credits, 50) + v_credits,
      ai_credits_balance = COALESCE(ai_credits_balance, 50) + v_credits,
      purchased_credits = COALESCE(purchased_credits, 0) + v_credits,
      updated_at = NOW()
    WHERE id::text = TRIM(p_user_id);
  END IF;

  IF v_coupon.max_uses IS NULL THEN
    v_remaining := NULL;
  ELSE
    v_remaining := GREATEST(0, v_coupon.max_uses - (v_coupon.used_count + 1));
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'applied_server_side', true,
    'code', v_coupon.code,
    'type', v_norm_type,
    'description', v_coupon.description,
    'discount_percent', v_discount,
    'free_days', v_days,
    'credits_reward', v_credits,
    'credits_added', CASE WHEN v_bonus_credits > 0 THEN v_bonus_credits ELSE v_credits END,
    'used_count', v_coupon.used_count + 1,
    'max_uses', v_coupon.max_uses,
    'remaining_uses', v_remaining
  );
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_dynamic_coupon(TEXT, TEXT) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.redeem_dynamic_coupon(TEXT, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 6. PRESERVED AI & PAYMENT RPCS WITH PROFILE BYPASS + PERIODIC RESET RPC
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.commit_ai_charge(
  p_user_id UUID,
  p_actual_cost BIGINT DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_owner BOOLEAN;
  v_new_balance BIGINT;
BEGIN
  IF current_setting('role', true) <> 'service_role'
     AND ((select auth.uid()) IS NULL OR (select auth.uid()) <> p_user_id) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Forbidden');
  END IF;

  SELECT is_owner INTO v_is_owner FROM public.profiles WHERE id = p_user_id;
  IF v_is_owner = TRUE THEN
    RETURN jsonb_build_object('success', true, 'is_owner', true);
  END IF;

  PERFORM set_config('app.bypass_profile_protection', 'true', true);

  UPDATE public.user_wallets
  SET credits_balance = credits_balance - p_actual_cost,
      updated_at = NOW()
  WHERE user_id = p_user_id AND credits_balance >= p_actual_cost
  RETURNING credits_balance INTO v_new_balance;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Trừ điểm thất bại do số dư bị thay đổi');
  END IF;

  UPDATE public.profiles
  SET
    credits = v_new_balance,
    ai_credits_balance = v_new_balance,
    last_ai_request_at = NOW(),
    updated_at = NOW()
  WHERE id = p_user_id;

  RETURN jsonb_build_object('success', true, 'remaining_credits', v_new_balance);
END;
$$;

CREATE OR REPLACE FUNCTION public.deduct_ai_credits(
  p_user_id TEXT,
  p_cost INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_current_credits INT;
  v_new_credits INT;
BEGIN
  IF current_setting('role', true) <> 'service_role'
     AND ((select auth.uid()) IS NULL OR (select auth.uid())::text <> TRIM(p_user_id)) THEN
    RETURN jsonb_build_object('success', false, 'error', 'FORBIDDEN', 'message', 'Forbidden');
  END IF;

  SELECT ai_credits_balance INTO v_current_credits
  FROM public.profiles
  WHERE id::text = TRIM(p_user_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'USER_NOT_FOUND', 'message', 'Không tìm thấy hồ sơ người dùng.');
  END IF;

  IF v_current_credits < p_cost THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'INSUFFICIENT_CREDITS',
      'message', 'Số dư AI Credits không đủ.',
      'current_credits', v_current_credits,
      'required_credits', p_cost
    );
  END IF;

  v_new_credits := v_current_credits - p_cost;
  PERFORM set_config('app.bypass_profile_protection', 'true', true);

  UPDATE public.profiles
  SET
    credits = v_new_credits,
    ai_credits_balance = v_new_credits,
    total_ai_queries = COALESCE(total_ai_queries, 0) + 1,
    updated_at = NOW()
  WHERE id::text = TRIM(p_user_id);

  RETURN jsonb_build_object('success', true, 'deducted', p_cost, 'remaining_credits', v_new_credits);
END;
$$;

CREATE OR REPLACE FUNCTION public.add_ai_credits(
  p_user_id TEXT,
  p_amount INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_new_credits INT;
BEGIN
  IF current_setting('role', true) <> 'service_role' THEN
    RETURN jsonb_build_object('success', false, 'error', 'FORBIDDEN');
  END IF;

  PERFORM set_config('app.bypass_profile_protection', 'true', true);

  UPDATE public.profiles
  SET
    credits = COALESCE(credits, 0) + p_amount,
    ai_credits_balance = COALESCE(ai_credits_balance, 0) + p_amount,
    purchased_credits = COALESCE(purchased_credits, 0) + GREATEST(0, p_amount),
    updated_at = NOW()
  WHERE id::text = TRIM(p_user_id)
  RETURNING ai_credits_balance INTO v_new_credits;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'USER_NOT_FOUND');
  END IF;

  RETURN jsonb_build_object('success', true, 'added', p_amount, 'new_balance', v_new_credits);
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_periodic_credit_reset(p_reset_type TEXT DEFAULT 'auto')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_prof RECORD;
  v_free_quota BIGINT := 50;
  v_purchased BIGINT := 0;
  v_new_total BIGINT := 50;
  v_did_reset BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id::text = v_uid::text FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'USER_NOT_FOUND');
  END IF;

  v_purchased := COALESCE(v_prof.purchased_credits, 0);
  IF COALESCE(v_prof.is_lifetime, false) OR v_prof.plan = 'lifetime' THEN
    v_free_quota := 1000;
  ELSE
    v_free_quota := 50;
  END IF;

  PERFORM set_config('app.bypass_profile_protection', 'true', true);

  IF (p_reset_type = 'monthly' OR p_reset_type = 'auto')
     AND (v_prof.last_monthly_reset IS NULL OR v_prof.last_monthly_reset < NOW() - INTERVAL '30 days') THEN
    v_did_reset := TRUE;
    v_new_total := v_free_quota + v_purchased;
    UPDATE public.profiles
    SET
      free_credits = v_free_quota,
      ai_credits_balance = v_new_total,
      credits = v_new_total,
      last_monthly_reset = NOW(),
      updated_at = NOW()
    WHERE id::text = v_uid::text;
  ELSIF (p_reset_type = 'weekly' OR p_reset_type = 'auto')
     AND (v_prof.last_weekly_reset IS NULL OR v_prof.last_weekly_reset < NOW() - INTERVAL '7 days') THEN
    v_did_reset := TRUE;
    v_new_total := GREATEST(COALESCE(v_prof.free_credits, 0), v_free_quota) + v_purchased;
    UPDATE public.profiles
    SET
      free_credits = GREATEST(COALESCE(free_credits, 0), v_free_quota),
      ai_credits_balance = v_new_total,
      credits = v_new_total,
      last_weekly_reset = NOW(),
      updated_at = NOW()
    WHERE id::text = v_uid::text;
  ELSE
    v_new_total := COALESCE(v_prof.ai_credits_balance, v_free_quota + v_purchased);
  END IF;

  RETURN jsonb_build_object('success', true, 'reset', v_did_reset, 'credits_balance', v_new_total);
END;
$$;

REVOKE ALL ON FUNCTION public.commit_ai_charge(UUID, BIGINT) FROM public, anon;
REVOKE ALL ON FUNCTION public.deduct_ai_credits(TEXT, INT) FROM public, anon;
REVOKE ALL ON FUNCTION public.add_ai_credits(TEXT, INT) FROM public, anon;
REVOKE ALL ON FUNCTION public.sync_periodic_credit_reset(TEXT) FROM public, anon;

GRANT EXECUTE ON FUNCTION public.commit_ai_charge(UUID, BIGINT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.deduct_ai_credits(TEXT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.add_ai_credits(TEXT, INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_periodic_credit_reset(TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 7. PUBLIC.PLANNER_BLOCKS (CLOUD-FIRST CALENDAR SYNC)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.planner_blocks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  date_string TEXT NOT NULL,
  start_hour INTEGER NOT NULL CHECK (start_hour BETWEEN 6 AND 23),
  title TEXT NOT NULL,
  task_id TEXT,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_planner_blocks_user_date ON public.planner_blocks (user_id, date_string);

ALTER TABLE public.planner_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "planner_blocks_select_own" ON public.planner_blocks;
CREATE POLICY "planner_blocks_select_own" ON public.planner_blocks
  FOR SELECT TO authenticated
  USING ((select auth.uid())::text = user_id);

DROP POLICY IF EXISTS "planner_blocks_insert_own" ON public.planner_blocks;
CREATE POLICY "planner_blocks_insert_own" ON public.planner_blocks
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid())::text = user_id);

DROP POLICY IF EXISTS "planner_blocks_update_own" ON public.planner_blocks;
CREATE POLICY "planner_blocks_update_own" ON public.planner_blocks
  FOR UPDATE TO authenticated
  USING ((select auth.uid())::text = user_id)
  WITH CHECK ((select auth.uid())::text = user_id);

DROP POLICY IF EXISTS "planner_blocks_delete_own" ON public.planner_blocks;
CREATE POLICY "planner_blocks_delete_own" ON public.planner_blocks
  FOR DELETE TO authenticated
  USING ((select auth.uid())::text = user_id);

DROP POLICY IF EXISTS "planner_blocks_service_role" ON public.planner_blocks;
CREATE POLICY "planner_blocks_service_role" ON public.planner_blocks
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

REVOKE ALL ON public.planner_blocks FROM anon;

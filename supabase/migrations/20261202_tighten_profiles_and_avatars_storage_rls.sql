-- ==============================================================================
-- MIGRATION: 20261202_tighten_profiles_and_avatars_storage_rls.sql
-- MỤC TIÊU:
--   1. Khóa hoàn toàn quyền đọc/ghi ẩn danh (anon/public) trên public.profiles và
--      toàn bộ bảng nhạy cảm (payment_orders, payment_transactions, user_wallets,
--      ai_conversations, ai_messages, study_rooms, room_messages).
--   2. Khởi tạo bucket 'avatars' + RLS chuẩn owner folder để upload avatar bền vững.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. KHÓA ANON TRÊN PUBLIC.PROFILES
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS last_weekly_reset TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS last_monthly_reset TIMESTAMPTZ;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS secondary_password_hash TEXT;

ALTER TABLE IF EXISTS public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read profiles" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_public" ON public.profiles;
DROP POLICY IF EXISTS "Allow public read access to profiles" ON public.profiles;
DROP POLICY IF EXISTS "Allow insert to profiles" ON public.profiles;
DROP POLICY IF EXISTS "Allow user update their own profile" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert_owner" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_owner" ON public.profiles;
DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users insert own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Service role manage profiles" ON public.profiles;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN (
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'profiles',
        'user_wallets',
        'payment_orders',
        'payment_transactions',
        'ai_conversations',
        'ai_messages',
        'room_messages'
      )
      AND (
        'anon' = ANY(roles)
        OR 'public' = ANY(roles)
        OR policyname ILIKE '%public%'
        OR policyname ILIKE '%anon%'
      )
  ) LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

CREATE POLICY "Users read own profile" ON public.profiles
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = id);

CREATE POLICY "Users insert own profile" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = id);

CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = id)
  WITH CHECK ((select auth.uid()) = id);

CREATE POLICY "Service role manage profiles" ON public.profiles
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- Bảo đảm anon không còn quyền SELECT trực tiếp trên profiles / wallets / payments / AI
REVOKE ALL ON public.profiles FROM anon;
REVOKE ALL ON public.user_wallets FROM anon;
REVOKE ALL ON public.payment_orders FROM anon;
REVOKE ALL ON public.payment_transactions FROM anon;
REVOKE ALL ON public.ai_conversations FROM anon;
REVOKE ALL ON public.ai_messages FROM anon;

-- ------------------------------------------------------------------------------
-- 2. KHỞI TẠO & PHÂN QUYỀN STORAGE BUCKET 'avatars'
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "avatars_public_read" ON storage.objects;
CREATE POLICY "avatars_public_read" ON storage.objects
  FOR SELECT
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "avatars_auth_insert_own" ON storage.objects;
CREATE POLICY "avatars_auth_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS "avatars_auth_update_own" ON storage.objects;
CREATE POLICY "avatars_auth_update_own" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS "avatars_auth_delete_own" ON storage.objects;
CREATE POLICY "avatars_auth_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ------------------------------------------------------------------------------
-- 3. KIỂM TRA LẠI PG_POLICIES SAU KHI SIẾT CHẶT
-- ------------------------------------------------------------------------------
SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'profiles',
    'user_wallets',
    'payment_orders',
    'payment_transactions',
    'ai_conversations',
    'ai_messages',
    'study_rooms',
    'room_messages'
  )
ORDER BY tablename, cmd, policyname;

-- ============================================================================
-- MIGRATION: 20261230000001_study_rooms_slug_sync.sql
-- DỰ ÁN: PomoFocus Meet — Cross-device slug persistence for private rooms
-- GHI CHÚ: Additive & idempotent. Không thêm password_hash vào bảng đọc công khai.
-- ============================================================================

ALTER TABLE public.study_rooms
  ADD COLUMN IF NOT EXISTS slug VARCHAR(120),
  ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS settings JSONB DEFAULT '{"allow_mic": true, "allow_screen_share": true, "is_locked": false}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT pg_catalog.now();

UPDATE public.study_rooms
SET owner_id = host_user_id
WHERE owner_id IS NULL AND host_user_id IS NOT NULL;

UPDATE public.study_rooms
SET slug = id::text
WHERE slug IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_study_rooms_slug
  ON public.study_rooms (lower(slug))
  WHERE slug IS NOT NULL;

NOTIFY pgrst, 'reload schema';

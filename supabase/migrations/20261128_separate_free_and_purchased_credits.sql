-- Separate Free (periodic) Credits vs Purchased (permanent) Credits
-- Ensures monthly/weekly resets NEVER wipe out user-purchased credits.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS free_credits BIGINT NOT NULL DEFAULT 50;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS purchased_credits BIGINT NOT NULL DEFAULT 0;

ALTER TABLE public.user_wallets ADD COLUMN IF NOT EXISTS free_credits BIGINT NOT NULL DEFAULT 50;
ALTER TABLE public.user_wallets ADD COLUMN IF NOT EXISTS purchased_credits BIGINT NOT NULL DEFAULT 0;

-- Backfill existing rows safely without lowering anyone's balance:
UPDATE public.profiles
SET
  free_credits = LEAST(COALESCE(ai_credits_balance, 50), CASE WHEN COALESCE(is_lifetime, false) OR plan = 'lifetime' THEN 1000 ELSE 50 END),
  purchased_credits = GREATEST(0, COALESCE(ai_credits_balance, 50) - CASE WHEN COALESCE(is_lifetime, false) OR plan = 'lifetime' THEN 1000 ELSE 50 END)
WHERE purchased_credits = 0 AND COALESCE(ai_credits_balance, 0) > CASE WHEN COALESCE(is_lifetime, false) OR plan = 'lifetime' THEN 1000 ELSE 50 END;

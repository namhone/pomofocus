import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('Staged Migration Static Security & Schema Verification (20261226000001)', () => {
  const migrationPath = path.resolve(
    __dirname,
    '../../supabase/migrations/20261226000001_admin_console_and_security_hardening.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  it('exists locally in supabase/migrations/ and defines admin_audit_logs with owner-only RLS', () => {
    expect(fs.existsSync(migrationPath)).toBe(true);
    expect(sql).toMatch(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+public\.admin_audit_logs/i);
    expect(sql).toMatch(/ALTER\s+TABLE\s+public\.admin_audit_logs\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
    expect(sql).toMatch(/CREATE\s+POLICY\s+"admin_audit_logs_service_role"\s+ON\s+public\.admin_audit_logs\s+FOR\s+ALL\s+TO\s+service_role/i);
    expect(sql).toMatch(/CREATE\s+POLICY\s+"admin_audit_logs_owner_select"\s+ON\s+public\.admin_audit_logs\s+FOR\s+SELECT\s+TO\s+authenticated/i);
    expect(sql).toMatch(/REVOKE\s+ALL\s+ON\s+public\.admin_audit_logs\s+FROM\s+anon/i);
  });

  it('protects privileged profile columns via BEFORE INSERT OR UPDATE trigger with app.bypass_profile_protection', () => {
    expect(sql).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.protect_profile_privileged_columns\s*\(\)/i);
    expect(sql).toMatch(/current_setting\('role',\s*true\)\s*=\s*'service_role'/i);
    expect(sql).toMatch(/current_setting\('app\.bypass_profile_protection',\s*true\),\s*''\)\s*=\s*'true'/i);
    expect(sql).toMatch(/pg_trigger_depth\(\)\s*>\s*1/i);
    expect(sql).toMatch(/IF\s+TG_OP\s*=\s*'INSERT'\s+THEN/i);
    expect(sql).toMatch(/NEW\.role\s*:=\s*'user'/i);
    expect(sql).toMatch(/NEW\.is_owner\s*:=\s*FALSE/i);
    expect(sql).toMatch(/NEW\.is_lifetime\s*:=\s*FALSE/i);
    expect(sql).toMatch(/NEW\.plan\s*:=\s*'free'/i);
    expect(sql).toMatch(/NEW\.plan_expires_at\s*:=\s*NULL/i);
    expect(sql).toMatch(/NEW\.pro_expires_at\s*:=\s*NULL/i);
    expect(sql).toMatch(/NEW\.credits\s*:=\s*50/i);
    expect(sql).toMatch(/NEW\.ai_credits_balance\s*:=\s*50/i);
    expect(sql).toMatch(/NEW\.free_credits\s*:=\s*50/i);
    expect(sql).toMatch(/NEW\.purchased_credits\s*:=\s*0/i);
    for (const col of [
      'role',
      'is_owner',
      'is_lifetime',
      'plan',
      'plan_expires_at',
      'pro_expires_at',
      'credits',
      'ai_credits_balance',
      'free_credits',
      'purchased_credits',
    ]) {
      expect(sql).toMatch(new RegExp(`NEW\\.${col}\\s+IS\\s+DISTINCT\\s+FROM\\s+OLD\\.${col}`, 'i'));
    }
    expect(sql).toMatch(/CREATE\s+TRIGGER\s+trg_protect_profile_privileged_columns\s+BEFORE\s+INSERT\s+OR\s+UPDATE\s+ON\s+public\.profiles/i);
  });

  it('locks down user_wallets UPDATE from authenticated/anon and allows NULL user_id in payment_transactions', () => {
    expect(sql).toMatch(/DROP\s+POLICY\s+IF\s+EXISTS\s+"Users update own wallet"\s+ON\s+public\.user_wallets/i);
    expect(sql).toMatch(/CREATE\s+POLICY\s+"user_wallets_service_role"\s+ON\s+public\.user_wallets\s+FOR\s+ALL\s+TO\s+service_role/i);
    expect(sql).toMatch(/REVOKE\s+ALL\s+ON\s+public\.user_wallets\s+FROM\s+anon/i);
    expect(sql).toMatch(/ALTER\s+TABLE\s+IF\s+EXISTS\s+public\.payment_transactions\s+ALTER\s+COLUMN\s+user_id\s+DROP\s+NOT\s+NULL/i);
  });

  it('isolates 2FA secrets into user_security_secrets and verifies TOTP/backup codes inside Postgres RPCs', () => {
    expect(sql).toMatch(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+public\.user_security_secrets/i);
    expect(sql).toMatch(/REVOKE\s+ALL\s+ON\s+public\.user_security_secrets\s+FROM\s+anon,\s*authenticated/i);
    expect(sql).toMatch(/CREATE\s+POLICY\s+"user_security_secrets_service_role"\s+ON\s+public\.user_security_secrets\s+FOR\s+ALL\s+TO\s+service_role/i);
    expect(sql).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.enable_user_totp\s*\(/i);
    expect(sql).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.verify_user_totp\s*\(/i);
    expect(sql).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.disable_user_totp\s*\(/i);
    expect(sql).toMatch(/public\.hmac\s*\(/i);
    expect(sql).toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.verify_user_totp\(TEXT,\s*UUID\)\s+TO\s+authenticated,\s*service_role/i);
    expect(sql).toMatch(/REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.verify_user_totp\(TEXT,\s*UUID\)\s+FROM\s+public,\s*anon/i);
  });

  it('tightens RLS on projects, tasks, notes, ai_conversations, ai_messages, and coupon_redemptions', () => {
    for (const table of ['projects', 'tasks', 'notes', 'ai_conversations', 'ai_messages']) {
      expect(sql).toMatch(new RegExp(`ALTER\\s+TABLE\\s+IF\\s+EXISTS\\s+public\\.${table}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i'));
      expect(sql).toMatch(new RegExp(`CREATE\\s+POLICY\\s+"${table}_select_own"\\s+ON\\s+public\\.${table}\\s+FOR\\s+SELECT\\s+TO\\s+authenticated\\s+USING\\s+\\(\\(\\s*select\\s+auth\\.uid\\(\\)\\s*\\)::text\\s*=\\s*user_id::text\\)`, 'i'));
      expect(sql).toMatch(new RegExp(`REVOKE\\s+ALL\\s+ON\\s+public\\.${table}\\s+FROM\\s+anon`, 'i'));
    }

    expect(sql).toMatch(/CREATE\s+POLICY\s+"coupon_redemptions_select_own"\s+ON\s+public\.coupon_redemptions\s+FOR\s+SELECT\s+TO\s+authenticated\s+USING\s+\(\(\s*select\s+auth\.uid\(\)\s*\)::text\s*=\s*user_id::text\)/i);
    expect(sql).toMatch(/CREATE\s+POLICY\s+"coupon_redemptions_insert_own"\s+ON\s+public\.coupon_redemptions\s+FOR\s+INSERT\s+TO\s+authenticated\s+WITH\s+CHECK\s+\(\(\s*select\s+auth\.uid\(\)\s*\)::text\s*=\s*user_id::text\)/i);
    expect(sql).toMatch(/REVOKE\s+ALL\s+ON\s+public\.coupon_redemptions\s+FROM\s+anon/i);
  });

  it('hardens redeem_dynamic_coupon(TEXT, TEXT) and preserves AI RPC signatures', () => {
    expect(sql).toMatch(/DROP\s+FUNCTION\s+IF\s+EXISTS\s+public\.redeem_dynamic_coupon\(TEXT,\s*UUID\)/i);
    expect(sql).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.redeem_dynamic_coupon\(p_code\s+TEXT,\s*p_user_id\s+TEXT\)/i);
    expect(sql).toMatch(/REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.redeem_dynamic_coupon\(TEXT,\s*TEXT\)\s+FROM\s+anon,\s*public/i);
    expect(sql).toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.redeem_dynamic_coupon\(TEXT,\s*TEXT\)\s+TO\s+authenticated,\s*service_role/i);
    expect(sql).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.commit_ai_charge\s*\(\s*p_user_id\s+UUID,\s*p_actual_cost\s+BIGINT/i);
    expect(sql).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.deduct_ai_credits\s*\(\s*p_user_id\s+TEXT,\s*p_cost\s+INT/i);
    expect(sql).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.add_ai_credits\s*\(\s*p_user_id\s+TEXT,\s*p_amount\s+INT/i);
    expect(sql).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.sync_periodic_credit_reset\s*\(/i);
  });

  it('creates public.planner_blocks with owner-scoped RLS and user_id/date_string index', () => {
    expect(sql).toMatch(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+public\.planner_blocks/i);
    expect(sql).toMatch(/CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_planner_blocks_user_date\s+ON\s+public\.planner_blocks\s+\(user_id,\s*date_string\)/i);
    expect(sql).toMatch(/ALTER\s+TABLE\s+public\.planner_blocks\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
    expect(sql).toMatch(/CREATE\s+POLICY\s+"planner_blocks_select_own"\s+ON\s+public\.planner_blocks\s+FOR\s+SELECT\s+TO\s+authenticated\s+USING\s+\(\(\s*select\s+auth\.uid\(\)\s*\)::text\s*=\s*user_id\)/i);
    expect(sql).toMatch(/REVOKE\s+ALL\s+ON\s+public\.planner_blocks\s+FROM\s+anon/i);
  });
});

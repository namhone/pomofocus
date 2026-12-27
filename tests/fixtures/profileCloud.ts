import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { afterEach, vi } from 'vitest';
import { localProfileCache } from '../../src/services/profileService';
import { verifyTotpCode, totpService } from '../../src/services/totpService';

function encodeTestJwt(userId: string, email: string): string {
  const toB64Url = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf-8')
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${toB64Url({ alg: 'HS256', typ: 'JWT' })}.${toB64Url({ sub: userId, email })}.fixture-sig`;
}

function decodeSubFromAuthHeader(headers?: HeadersInit): string | null {
  if (!headers) return null;
  let auth = '';
  if (headers instanceof Headers) {
    auth = headers.get('Authorization') || headers.get('authorization') || '';
  } else if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === 'authorization');
    auth = found ? found[1] : '';
  } else {
    auth = (headers as Record<string, string>).Authorization || (headers as Record<string, string>).authorization || '';
  }
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  const parts = token.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8'));
      return payload.sub || null;
    } catch {}
  }
  return null;
}

// External Auth/PostgREST/RPC transport for service tests. Product services and
// their cache, persistence, avatar precedence and 2FA logic remain real.
export function installProfileCloud() {
  localProfileCache.clear();
  totpService.clearMemoryCache();
  const tables = new Map<string, Map<string, any>>();
  const accounts = new Map<string, { user: any; password: string }>();
  const recoveryOtps = new Map<string, string>();
  let lastActiveUserId: string | null = null;

  const ensureTable = (name: string) => {
    if (!tables.has(name)) tables.set(name, new Map());
    return tables.get(name)!;
  };

  const json = (data: any, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method || 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : {};

    // 1. GoTrue SignUp & Password Grant
    if (url.pathname === '/auth/v1/signup' || url.searchParams.get('grant_type') === 'password') {
      const email = String(body.email || '').trim().toLowerCase();
      let account = accounts.get(email);
      if (!account) {
        const profile = [...(tables.get('profiles')?.values() || [])].find((row) => row.email === email);
        account = {
          user: {
            id: profile?.id || randomUUID(),
            email,
            app_metadata: { role: 'user' },
            user_metadata: { full_name: body.data?.full_name || email.split('@')[0] },
          },
          password: body.password,
        };
        accounts.set(email, account);
      }
      if (account.password !== body.password) {
        return json({ message: 'Invalid login credentials' }, 400);
      }
      lastActiveUserId = account.user.id;
      return json({
        user: account.user,
        access_token: encodeTestJwt(account.user.id, email),
        refresh_token: 'fixture-refresh',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      });
    }

    // 2. GoTrue Recover (Password Reset OTP)
    if (url.pathname === '/auth/v1/recover' && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      const otp = String(Math.floor(100000 + Math.random() * 900000));
      recoveryOtps.set(email, otp);
      return json({});
    }

    // 3. GoTrue Verify OTP
    if (url.pathname === '/auth/v1/verify' && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      const expected = recoveryOtps.get(email);
      if (!expected || expected !== String(body.token || '').trim()) {
        return json({ message: 'Mã OTP xác thực không chính xác hoặc đã hết hạn.' }, 400);
      }
      recoveryOtps.delete(email);
      let account = accounts.get(email);
      if (!account) {
        account = {
          user: { id: randomUUID(), email, app_metadata: { role: 'user' }, user_metadata: {} },
          password: '',
        };
        accounts.set(email, account);
      }
      lastActiveUserId = account.user.id;
      return json({
        user: account.user,
        access_token: encodeTestJwt(account.user.id, email),
        refresh_token: 'fixture-refresh',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      });
    }

    // 4. GoTrue PUT /auth/v1/user
    if (url.pathname === '/auth/v1/user' && method === 'PUT') {
      const uid = decodeSubFromAuthHeader(init?.headers) || lastActiveUserId;
      const entry = [...accounts.values()].find((a) => a.user.id === uid);
      if (!entry) {
        return json({ message: 'Unauthorized' }, 401);
      }
      if (body.password) {
        entry.password = body.password;
      }
      if (body.data) {
        entry.user.user_metadata = { ...(entry.user.user_metadata || {}), ...body.data };
      }
      return json({ user: entry.user });
    }

    // 5. PostgREST RPCs
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const rpcName = url.pathname.slice('/rest/v1/rpc/'.length);
      const callerUid = decodeSubFromAuthHeader(init?.headers) || body.p_user_id || lastActiveUserId;

      if (rpcName === 'enable_user_totp') {
        const secrets = ensureTable('user_security_secrets');
        if (!callerUid) return json({ message: 'Unauthorized' }, 401);
        secrets.set(callerUid, {
          user_id: callerUid,
          totp_secret: body.p_secret,
          backup_codes: Array.isArray(body.p_backup_codes) ? [...body.p_backup_codes] : [],
        });
        const profiles = ensureTable('profiles');
        const prof = profiles.get(callerUid);
        if (prof) {
          profiles.set(callerUid, { ...prof, two_factor_enabled: true, is_2fa_enabled: true });
        }
        return json({ success: true });
      }

      if (rpcName === 'verify_user_totp') {
        const targetUid = body.p_user_id || callerUid;
        const secrets = ensureTable('user_security_secrets');
        const secretRow = targetUid ? secrets.get(targetUid) : null;
        const isEnabled = Boolean(secretRow?.totp_secret);
        if (body.p_code === null || body.p_code === undefined) {
          return json({ is_enabled: isEnabled });
        }
        if (!isEnabled) {
          return json({ is_enabled: false, valid: false, used_backup_code: false });
        }
        const clean = String(body.p_code).trim().toUpperCase();
        if (/^\d{6}$/.test(clean)) {
          const check = await verifyTotpCode(secretRow.totp_secret, clean);
          if (check.valid) {
            return json({ is_enabled: true, valid: true, used_backup_code: false });
          }
        }
        const idx = (secretRow.backup_codes || []).findIndex((c: string) => c.toUpperCase() === clean);
        if (idx !== -1) {
          secretRow.backup_codes.splice(idx, 1);
          secrets.set(targetUid, secretRow);
          return json({ is_enabled: true, valid: true, used_backup_code: true });
        }
        return json({ is_enabled: true, valid: false, used_backup_code: false });
      }

      if (rpcName === 'disable_user_totp') {
        if (!callerUid) return json({ message: 'Unauthorized' }, 401);
        ensureTable('user_security_secrets').delete(callerUid);
        const profiles = ensureTable('profiles');
        const prof = profiles.get(callerUid);
        if (prof) {
          profiles.set(callerUid, { ...prof, two_factor_enabled: false, is_2fa_enabled: false });
        }
        return json({ success: true });
      }

      if (rpcName === 'commit_ai_charge' || rpcName === 'deduct_ai_credits') {
        const profiles = ensureTable('profiles');
        const prof = callerUid ? profiles.get(callerUid) : null;
        const cost = Number(body.p_actual_cost ?? body.p_cost ?? 0);
        const cur = prof?.ai_credits_balance ?? 50;
        const next = Math.max(0, cur - cost);
        if (prof) profiles.set(callerUid, { ...prof, ai_credits_balance: next });
        return json({ success: true, remaining_credits: next });
      }

      if (rpcName === 'add_ai_credits') {
        const profiles = ensureTable('profiles');
        const prof = callerUid ? profiles.get(callerUid) : null;
        const amount = Number(body.p_amount ?? 0);
        const next = (prof?.ai_credits_balance ?? 50) + amount;
        if (prof) profiles.set(callerUid, { ...prof, ai_credits_balance: next });
        return json({ success: true, new_balance: next });
      }

      if (rpcName === 'sync_periodic_credit_reset') {
        return json({ success: true });
      }
    }

    // 6. PostgREST Tables
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.slice('/rest/v1/'.length);
      const rows = ensureTable(table);
      const matches = (row: any) =>
        [...url.searchParams].every(([key, value]) => !value.startsWith('eq.') || String(row[key]) === value.slice(3));
      if (method === 'GET') return json([...rows.values()].filter(matches));
      if (method === 'POST') {
        const saved = (Array.isArray(body) ? body : [body]).map((row) => {
          const id = row.id || randomUUID();
          const merged = { ...rows.get(id), ...row, id };
          rows.set(id, merged);
          return merged;
        });
        return json(saved);
      }
      const affected: any[] = [];
      for (const [id, row] of rows)
        if (matches(row)) {
          if (method === 'PATCH') {
            rows.set(id, { ...row, ...body });
            affected.push(rows.get(id));
          }
          if (method === 'DELETE') rows.delete(id);
        }
      return json(affected);
    }
    return json({ message: `Unarranged test transport: ${method} ${url.pathname}` }, 503);
  });

  vi.stubGlobal('fetch', request);
  return { tables, accounts, recoveryOtps, request };
}

afterEach(() => vi.unstubAllGlobals());

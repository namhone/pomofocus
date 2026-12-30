export const OWNER_EMAILS = [
  'namho03052k9@gmail.com',
  'huyentrantt09@gmail.com',
] as const;

export interface VerifiedSupabaseUser {
  id: string;
  email: string | null;
  emailConfirmed: boolean;
  appRole: string | null;
  isAdmin: boolean;
  raw: Record<string, any>;
}

const EXACT_ALLOWED_ORIGINS = new Set<string>([
  'https://pomofocus-workspace.vercel.app',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

const PREVIEW_ORIGIN_REGEX = /^https:\/\/pomodoro-workspace[a-z0-9-]*\.vercel\.app$/i;

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return false;
  if (EXACT_ALLOWED_ORIGINS.has(origin)) return true;
  if (PREVIEW_ORIGIN_REGEX.test(origin)) return true;

  const extraCsv = (process.env.ALLOWED_ORIGINS || '').trim();
  if (extraCsv) {
    const extras = extraCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (extras.includes(origin)) return true;
  }
  return false;
}

export function buildServiceHeaders(key: string, extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { apikey: key, ...extra };
  if (key && !key.startsWith('sb_secret_') && !key.startsWith('sb_publishable_')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export function getServiceRoleConfig(): {
  supabaseUrl: string;
  serviceRoleKey: string;
  secretKey: string;
  anonKey: string;
  configured: boolean;
} {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const secretKey = (process.env.SUPABASE_SECRET_KEY || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return {
    supabaseUrl,
    serviceRoleKey,
    secretKey,
    anonKey,
    configured: Boolean(supabaseUrl && (serviceRoleKey || secretKey)),
  };
}

export function applyCorsHeaders(
  req: any,
  res: any,
  methods = 'GET, POST, OPTIONS',
  extraHeaders = ''
): boolean {
  const originHeader = req?.headers?.origin || req?.headers?.Origin;
  const origin = typeof originHeader === 'string' ? originHeader.trim() : '';

  const setHeader =
    typeof res?.setHeader === 'function'
      ? (k: string, v: string) => res.setHeader(k, v)
      : (k: string, v: string) => {
          if (res && typeof res === 'object') {
            res.headers = res.headers || {};
            res.headers[k.toLowerCase()] = v;
          }
        };

  setHeader('Vary', 'Origin');
  if (origin && isAllowedOrigin(origin)) {
    setHeader('Access-Control-Allow-Origin', origin);
    setHeader('Access-Control-Allow-Credentials', 'true');
  }
  setHeader('Access-Control-Allow-Methods', methods);
  const baseHeaders = 'Content-Type, Authorization, apikey';
  const mergedHeaders = extraHeaders ? `${baseHeaders}, ${extraHeaders}` : baseHeaders;
  setHeader('Access-Control-Allow-Headers', mergedHeaders);

  if (req?.method === 'OPTIONS') {
    if (origin && !isAllowedOrigin(origin)) {
      res?.status?.(403)?.json?.({ success: false, error: 'Origin not allowed' });
      return true;
    }
    if (typeof res?.status === 'function') {
      const statusRes = res.status(200);
      if (typeof statusRes?.end === 'function') {
        statusRes.end();
      } else if (typeof res?.end === 'function') {
        res.end();
      }
    }
    return true;
  }

  return false;
}

export async function verifySupabaseUser(authHeader?: string): Promise<VerifiedSupabaseUser | null> {
  if (!authHeader || typeof authHeader !== 'string' || !/^Bearer\s+/i.test(authHeader)) {
    return null;
  }
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;

  const { supabaseUrl, serviceRoleKey, secretKey, anonKey } = getServiceRoleConfig();
  const apiKey = anonKey || secretKey || serviceRoleKey;
  if (!supabaseUrl || !apiKey) return null;

  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!response.ok) return null;
    const raw = (await response.json()) as Record<string, any>;
    const id = typeof raw?.id === 'string' ? raw.id.trim() : '';
    if (!id) return null;

    const email = typeof raw?.email === 'string' ? raw.email.trim().toLowerCase() : null;
    const emailConfirmed = Boolean(raw?.email_confirmed_at || raw?.confirmed_at);
    const appRole = typeof raw?.app_metadata?.role === 'string' ? raw.app_metadata.role.trim().toLowerCase() : null;
    const isAdmin = appRole === 'admin' || appRole === 'founder';

    return {
      id,
      email,
      emailConfirmed,
      appRole,
      isAdmin,
      raw,
    };
  } catch {
    return null;
  }
}

export async function verifyAdminOrOwner(
  req: any,
  options?: { allowOwnerEmailWithConfirmedEmail?: boolean }
): Promise<{ authorized: boolean; user?: VerifiedSupabaseUser; status: 200 | 401 | 403 | 500; error?: string }> {
  const { supabaseUrl, serviceRoleKey, secretKey } = getServiceRoleConfig();
  const writeKey = secretKey || serviceRoleKey;
  if (supabaseUrl && !writeKey) {
    return {
      authorized: false,
      status: 500,
      error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required',
    };
  }

  const authHeader = req?.headers?.authorization || req?.headers?.Authorization;
  const user = await verifySupabaseUser(authHeader);
  if (!user) {
    return {
      authorized: false,
      status: 401,
      error: 'Unauthorized: Valid Bearer JWT is required',
    };
  }

  const allowOwnerEmail = options?.allowOwnerEmailWithConfirmedEmail !== false;
  const isOwnerEmailConfirmed = Boolean(
    allowOwnerEmail &&
      user.email &&
      user.emailConfirmed &&
      (OWNER_EMAILS as readonly string[]).includes(user.email)
  );

  if (!user.isAdmin && !isOwnerEmailConfirmed) {
    return {
      authorized: false,
      user,
      status: 403,
      error: 'Forbidden: Admin or Founder privilege required',
    };
  }

  return {
    authorized: true,
    user: { ...user, isAdmin: true },
    status: 200,
  };
}

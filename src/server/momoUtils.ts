import { createHmac } from 'crypto';

export interface MoMoConfig {
  partnerCode: string;
  accessKey: string;
  secretKey: string;
  endpoint: string;
}

export function isMoMoSandboxMode(): boolean {
  return process.env.MOMO_SANDBOX_MODE === 'true';
}

export function getMoMoConfig(): MoMoConfig {
  const sandbox = isMoMoSandboxMode();
  return {
    partnerCode: process.env.MOMO_PARTNER_CODE || (sandbox ? 'MOMOBKUN20180529' : ''),
    accessKey: process.env.MOMO_ACCESS_KEY || (sandbox ? 'klm05TvNBzhg7h7j' : ''),
    secretKey: process.env.MOMO_SECRET_KEY || (sandbox ? 'at67qH6mk8w5Y1nAyMoYKMWACiEi2Aca' : ''),
    endpoint:
      process.env.MOMO_API_ENDPOINT ||
      (sandbox ? 'https://test-payment.momo.vn/v2/gateway/api/create' : 'https://payment.momo.vn/v2/gateway/api/create'),
  };
}

export const DEFAULT_MOMO_CONFIG: MoMoConfig = {
  get partnerCode() {
    return getMoMoConfig().partnerCode;
  },
  get accessKey() {
    return getMoMoConfig().accessKey;
  },
  get secretKey() {
    return getMoMoConfig().secretKey;
  },
  get endpoint() {
    return getMoMoConfig().endpoint;
  },
};

export function computeHmacSha256Node(secretKey: string, rawSignature: string): string {
  return createHmac('sha256', secretKey).update(rawSignature).digest('hex');
}

export function buildCreatePaymentSignature(params: {
  accessKey: string;
  amount: number;
  extraData: string;
  ipnUrl: string;
  orderId: string;
  orderInfo: string;
  partnerCode: string;
  redirectUrl: string;
  requestId: string;
  requestType: string;
  secretKey: string;
}): string {
  const rawSignature = `accessKey=${params.accessKey}&amount=${params.amount}&extraData=${params.extraData}&ipnUrl=${params.ipnUrl}&orderId=${params.orderId}&orderInfo=${params.orderInfo}&partnerCode=${params.partnerCode}&redirectUrl=${params.redirectUrl}&requestId=${params.requestId}&requestType=${params.requestType}`;
  return computeHmacSha256Node(params.secretKey, rawSignature);
}

export function buildIpnSignature(params: {
  accessKey: string;
  amount: number | string;
  extraData: string;
  message: string;
  orderId: string;
  orderInfo: string;
  orderType: string;
  partnerCode: string;
  payType: string;
  requestId: string;
  responseTime: number | string;
  resultCode: number | string;
  transId: number | string;
  secretKey: string;
}): string {
  const rawSignature = `accessKey=${params.accessKey}&amount=${params.amount}&extraData=${params.extraData}&message=${params.message}&orderId=${params.orderId}&orderInfo=${params.orderInfo}&orderType=${params.orderType}&partnerCode=${params.partnerCode}&payType=${params.payType}&requestId=${params.requestId}&responseTime=${params.responseTime}&resultCode=${params.resultCode}&transId=${params.transId}`;
  return computeHmacSha256Node(params.secretKey, rawSignature);
}

function buildMomoSbHeaders(key: string, extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: key, ...extra };
  if (key && !key.startsWith('sb_secret_') && !key.startsWith('sb_publishable_')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export async function callSupabaseActivatePro(params: {
  userId: string;
  orderId: string;
  amount: number;
  planType: string;
  durationDays: number | null;
}): Promise<{ success: boolean; data?: unknown; error?: string }> {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return {
      success: false,
      error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required',
    };
  }

  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/rpc/activate_pro_subscription`, {
      method: 'POST',
      headers: buildMomoSbHeaders(serviceRoleKey, {
        Prefer: 'return=representation',
      }),
      body: JSON.stringify({
        p_user_id: params.userId,
        p_order_id: params.orderId,
        p_amount: params.amount,
        p_plan_type: params.planType,
        p_duration_days: params.durationDays,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return { success: false, error: `Supabase RPC lỗi [${res.status}]: ${errText}` };
    }

    const data = await res.json();
    return { success: true, data };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}

export async function savePendingOrder(params: {
  userId: string;
  orderId: string;
  amount: number;
  planType: string;
}): Promise<{ success: boolean; error?: string }> {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!supabaseUrl || !serviceRoleKey || !params.userId || params.userId === 'guest_user') {
    return {
      success: false,
      error: !serviceRoleKey ? 'SUPABASE_SERVICE_ROLE_KEY is required' : 'Missing params',
    };
  }

  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/payment_transactions`, {
      method: 'POST',
      headers: buildMomoSbHeaders(serviceRoleKey, {
        Prefer: 'resolution=merge-duplicates',
      }),
      body: JSON.stringify({
        order_id: params.orderId,
        user_id: params.userId,
        amount: params.amount,
        plan_type: params.planType,
        payment_method: 'vcb_vietqr',
        status: 'pending',
      }),
    });
    return { success: res.ok };
  } catch (err) {
    console.warn('Không thể lưu pending order lên Supabase:', err);
    return { success: false, error: String(err) };
  }
}

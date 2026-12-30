import { applyCorsHeaders, buildServiceHeaders, getServiceRoleConfig, verifySupabaseUser } from './_lib/auth.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 5;
const rateBuckets = new Map<string, number[]>();

export function resetContactRateLimitForTests(): void {
  rateBuckets.clear();
}

function getClientIp(req: any): string {
  const fwd = req.headers?.['x-forwarded-for'] || req.headers?.['x-real-ip'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function isRateLimited(ip: string, now = Date.now()): boolean {
  const history = (rateBuckets.get(ip) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (history.length >= RATE_MAX_REQUESTS) {
    rateBuckets.set(ip, history);
    return true;
  }
  history.push(now);
  rateBuckets.set(ip, history);
  return false;
}

async function saveSupportTicket(payload: {
  userId: string | null;
  name: string;
  email: string;
  topic: string;
  orderCode: string | null;
  message: string;
}): Promise<string | null> {
  const { supabaseUrl, serviceRoleKey, secretKey } = getServiceRoleConfig();
  const writeKey = secretKey || serviceRoleKey;
  if (!supabaseUrl || !writeKey) return null;

  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/support_tickets`, {
      method: 'POST',
      headers: buildServiceHeaders(writeKey, {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      }),
      body: JSON.stringify({
        user_id: payload.userId,
        name: payload.name,
        email: payload.email,
        topic: payload.topic,
        order_code: payload.orderCode,
        message: payload.message,
        status: 'open',
      }),
    });
    if (!res.ok) return null;
    const rows = await res.json().catch(() => []);
    return Array.isArray(rows) && rows[0]?.id ? String(rows[0].id) : 'saved';
  } catch {
    return null;
  }
}

export default async function handler(req: any, res: any) {
  if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Chỉ hỗ trợ phương thức POST.' });
  }

  const body = typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })() : (req.body || {});
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const topic = typeof body.topic === 'string' && body.topic.trim() ? body.topic.trim().slice(0, 40) : 'support';
  const orderCode = typeof body.orderCode === 'string' && body.orderCode.trim() ? body.orderCode.trim().slice(0, 80) : null;
  const honeypot = typeof body.website === 'string' ? body.website.trim() : (typeof body.hp === 'string' ? body.hp.trim() : '');

  if (honeypot) {
    return res.status(400).json({ ok: false, code: 'SPAM_DETECTED', error: 'Yêu cầu không hợp lệ.' });
  }

  if (!name || name.length > 120) {
    return res.status(400).json({ ok: false, code: 'INVALID_NAME', error: 'Vui lòng nhập họ và tên hợp lệ (tối đa 120 ký tự).' });
  }
  if (!EMAIL_REGEX.test(email) || email.length > 180) {
    return res.status(400).json({ ok: false, code: 'INVALID_EMAIL', error: 'Địa chỉ email không hợp lệ.' });
  }
  if (!message || message.length < 5 || message.length > 4000) {
    return res.status(400).json({ ok: false, code: 'INVALID_MESSAGE', error: 'Nội dung tin nhắn cần từ 5 đến 4000 ký tự.' });
  }

  const ip = getClientIp(req);
  if (isRateLimited(ip)) {
    return res.status(429).json({ ok: false, code: 'RATE_LIMITED', error: 'Bạn gửi quá nhiều yêu cầu. Vui lòng thử lại sau vài phút.' });
  }

  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  const authUser = authHeader ? await verifySupabaseUser(authHeader) : null;

  // 1. Luôn thử lưu vào bảng support_tickets trên Supabase nếu có service_role
  //    để báo lỗi đơn hàng/gói cước không bao giờ bị mất ngay cả khi chưa có Resend.
  const ticketId = await saveSupportTicket({
    userId: authUser?.id || null,
    name,
    email,
    topic,
    orderCode,
    message,
  });

  // 2. Gửi email thông báo qua Resend nếu đã cấu hình RESEND_API_KEY
  const resendApiKey = process.env.RESEND_API_KEY;
  if (!resendApiKey) {
    if (ticketId) {
      return res.status(200).json({
        ok: true,
        sent: true,
        savedTicket: true,
        ticketId,
      });
    }
    return res.status(501).json({
      ok: false,
      sent: false,
      code: 'MAILER_NOT_CONFIGURED',
      fallback: 'mailto',
      error: 'Máy chủ gửi mail chưa được cấu hình. Vui lòng gửi qua ứng dụng email.',
    });
  }

  const fromAddress = process.env.CONTACT_FROM_EMAIL || 'PomoFocus <onboarding@resend.dev>';
  const toAddress = process.env.CONTACT_TO_EMAIL || 'support@pomofocus.vn';
  const subjectOrder = orderCode ? ` [${orderCode}]` : '';

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [toAddress],
        reply_to: email,
        subject: `[PomoFocus ${topic}]${subjectOrder} Từ ${name}`,
        text: `Người gửi: ${name} <${email}>\nChủ đề: ${topic}${orderCode ? `\nMã đơn: ${orderCode}` : ''}\n\n${message}`,
      }),
    });

    if (!response.ok) {
      if (ticketId) {
        return res.status(200).json({
          ok: true,
          sent: true,
          savedTicket: true,
          ticketId,
        });
      }
      const detail = await response.text().catch(() => '');
      return res.status(502).json({
        ok: false,
        sent: false,
        code: 'MAIL_PROVIDER_ERROR',
        fallback: 'mailto',
        error: `Không thể gửi email qua cổng thư (${response.status}).`,
        detail: detail.slice(0, 200),
      });
    }

    const data = await response.json().catch(() => ({}));
    return res.status(200).json({
      ok: true,
      sent: true,
      savedTicket: Boolean(ticketId),
      ticketId,
      id: data?.id || null,
    });
  } catch (err: any) {
    if (ticketId) {
      return res.status(200).json({
        ok: true,
        sent: true,
        savedTicket: true,
        ticketId,
      });
    }
    return res.status(502).json({
      ok: false,
      sent: false,
      code: 'MAIL_NETWORK_ERROR',
      fallback: 'mailto',
      error: err?.message || 'Lỗi kết nối cổng gửi email.',
    });
  }
}

import { applyCorsHeaders } from './_lib/auth.js';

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

  const resendApiKey = process.env.RESEND_API_KEY;
  if (!resendApiKey) {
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
        subject: `[PomoFocus Contact] Góp ý từ ${name}`,
        text: `Người gửi: ${name} <${email}>\n\n${message}`,
      }),
    });

    if (!response.ok) {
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
    return res.status(200).json({ ok: true, sent: true, id: data?.id || null });
  } catch (err: any) {
    return res.status(502).json({
      ok: false,
      sent: false,
      code: 'MAIL_NETWORK_ERROR',
      fallback: 'mailto',
      error: err?.message || 'Lỗi kết nối cổng gửi email.',
    });
  }
}

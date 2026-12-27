import { describe, it, expect, beforeEach, vi } from 'vitest';
import handler, { resetContactRateLimitForTests } from '../../api/contact';
import { AudioContextManager } from '../../src/services/audioContextManager';

function createMockRes() {
  const res: any = { statusCode: 200, body: null };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload: any) => {
    res.body = payload;
    return res;
  };
  return res;
}

describe('Batch 1: api/contact.ts & AudioContextManager', () => {
  beforeEach(() => {
    resetContactRateLimitForTests();
    delete process.env.RESEND_API_KEY;
    vi.restoreAllMocks();
  });

  it('rejects non-POST methods with 405', async () => {
    const res = createMockRes();
    await handler({ method: 'GET', headers: {} }, res);
    expect(res.statusCode).toBe(405);
    expect(res.body.code).toBe('METHOD_NOT_ALLOWED');
  });

  it('validates name, email, message and honeypot', async () => {
    const res1 = createMockRes();
    await handler({ method: 'POST', headers: {}, body: { name: '', email: 'a@b.com', message: 'Hello world' } }, res1);
    expect(res1.statusCode).toBe(400);
    expect(res1.body.code).toBe('INVALID_NAME');

    const res2 = createMockRes();
    await handler({ method: 'POST', headers: {}, body: { name: 'Nam', email: 'bad-email', message: 'Hello world' } }, res2);
    expect(res2.statusCode).toBe(400);
    expect(res2.body.code).toBe('INVALID_EMAIL');

    const res3 = createMockRes();
    await handler({ method: 'POST', headers: {}, body: { name: 'Nam', email: 'a@b.com', message: 'Hi' } }, res3);
    expect(res3.statusCode).toBe(400);
    expect(res3.body.code).toBe('INVALID_MESSAGE');

    const res4 = createMockRes();
    await handler({ method: 'POST', headers: {}, body: { name: 'Nam', email: 'a@b.com', message: 'Valid message', website: 'http://spam.example' } }, res4);
    expect(res4.statusCode).toBe(400);
    expect(res4.body.code).toBe('SPAM_DETECTED');
  });

  it('returns 501 MAILER_NOT_CONFIGURED with mailto fallback when RESEND_API_KEY is missing', async () => {
    const res = createMockRes();
    await handler({ method: 'POST', headers: { 'x-forwarded-for': '1.2.3.4' }, body: { name: 'Hoàng Nam', email: 'nam@example.com', message: 'Góp ý giao diện.' } }, res);
    expect(res.statusCode).toBe(501);
    expect(res.body.ok).toBe(false);
    expect(res.body.sent).toBe(false);
    expect(res.body.code).toBe('MAILER_NOT_CONFIGURED');
    expect(res.body.fallback).toBe('mailto');
  });

  it('enforces rate limit after 5 requests from the same IP', async () => {
    for (let i = 0; i < 5; i++) {
      const res = createMockRes();
      await handler({ method: 'POST', headers: { 'x-forwarded-for': '9.9.9.9' }, body: { name: 'Nam', email: 'nam@example.com', message: 'Test message #' + i } }, res);
      expect(res.statusCode).toBe(501);
    }
    const blocked = createMockRes();
    await handler({ method: 'POST', headers: { 'x-forwarded-for': '9.9.9.9' }, body: { name: 'Nam', email: 'nam@example.com', message: 'Test message #6' } }, blocked);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMITED');
  });

  it('sends email via Resend when RESEND_API_KEY is set', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'email_123' }),
    } as any);

    const res = createMockRes();
    await handler({ method: 'POST', headers: { 'x-forwarded-for': '5.5.5.5' }, body: { name: 'Nam', email: 'nam@example.com', message: 'Xin chào PomoFocus!' } }, res);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ ok: true, sent: true, id: 'email_123' });
  });

  it('AudioContextManager.close() clears context cleanly without throwing', () => {
    const mgr = AudioContextManager.getInstance();
    expect(() => mgr.close()).not.toThrow();
    expect(mgr.isRunning()).toBe(false);
  });
});

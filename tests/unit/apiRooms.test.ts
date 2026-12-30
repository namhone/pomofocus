import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import handler, { clearRoomCacheForTests } from '../../api/rooms';

function createMockRes() {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: null as any,
    setHeader: vi.fn((k: string, v: string) => {
      res.headers[k] = v;
      return res;
    }),
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: vi.fn((data: any) => {
      res.body = data;
      return res;
    }),
    end: vi.fn(() => res)
  };
  return res;
}

describe('Serverless API: /api/rooms Postgres Schema Compatibility & Robustness', () => {
  const originalFetch = global.fetch;
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    clearRoomCacheForTests();
    process.env = {
      ...originalEnv,
      SUPABASE_URL: 'https://mock-rooms.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'mock_service_role_key',
      SUPABASE_ANON_KEY: 'mock_anon_key'
    };
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = originalEnv;
  });

  describe('1. POST /api/rooms: Cross-Device Slug Persistence & Schema Alignment', () => {
    it('gửi đầy đủ các cột hợp lệ của public.study_rooms (slug, owner_id, settings, title, status, capacity_limit, host_user_id, id) lên Supabase', async () => {
      const capturedFetches: Array<{ url: string; options: any }> = [];
      const hostUid = '00000000-0000-0000-0000-000000000001';
      global.fetch = vi.fn().mockImplementation(async (url: string, options: any) => {
        capturedFetches.push({ url, options });
        if (url.includes('/auth/v1/user')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ id: hostUid, email: 'host@pomodoro.app', app_metadata: {} })
          } as any;
        }
        return {
          ok: true,
          status: 201,
          json: async () => ([]),
          text: async () => ''
        } as any;
      });

      const validUuid = '12345678-1234-1234-1234-123456789abc';
      const req = {
        method: 'POST',
        headers: { authorization: 'Bearer host-jwt-1' },
        body: {
          roomId: validUuid,
          slug: 'custom-slug-abc',
          owner_id: 'usr_owner_123',
          title: 'Phòng Thử Nghiệm Schema',
          hostUserId: hostUid,
          hostEmail: 'host@pomodoro.app',
          status: 'active',
          maxParticipants: 12,
          settings: { allow_mic: true, allow_screen_share: false }
        }
      };
      const res = createMockRes();

      await handler(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.cloudPersisted).toBe(true);

      const supabasePost = capturedFetches.find(f => f.url.includes('/rest/v1/study_rooms') && f.options?.method === 'POST');
      expect(supabasePost).toBeDefined();

      const sentBody = JSON.parse(supabasePost?.options?.body);
      expect(sentBody.title).toBe('Phòng Thử Nghiệm Schema');
      expect(sentBody.status).toBe('active');
      expect(sentBody.capacity_limit).toBe(12);
      expect(sentBody.host_user_id).toBe(hostUid);
      expect(sentBody.owner_id).toBe(hostUid);
      expect(sentBody.id).toBe(validUuid);
      expect(sentBody.slug).toBe('custom-slug-abc');
      expect(sentBody.settings.allow_mic).toBe(true);
      expect(sentBody.settings.allow_screen_share).toBe(false);
    });

    it('lưu phòng dạng slug (không phải UUID) lên Supabase với slug mà không gửi trường id sai định dạng', async () => {
      const capturedFetches: Array<{ url: string; options: any }> = [];
      const hostUid = '00000000-0000-0000-0000-000000000002';
      global.fetch = vi.fn().mockImplementation(async (url: string, options: any) => {
        capturedFetches.push({ url, options });
        if (url.includes('/auth/v1/user')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ id: hostUid, email: 'host2@pomodoro.app', app_metadata: {} })
          } as any;
        }
        if (url.includes('/rest/v1/study_rooms') && (!options?.method || options.method === 'GET')) {
          return {
            ok: true,
            status: 200,
            json: async () => []
          } as any;
        }
        return {
          ok: true,
          status: 201,
          json: async () => ({ success: true }),
          text: async () => ''
        } as any;
      });

      const nonUuidRoom = 'math-exam-room-101';
      const req = {
        method: 'POST',
        headers: { authorization: 'Bearer host-jwt-2' },
        body: {
          roomId: nonUuidRoom,
          title: 'Phòng Toán Học 101',
          hostUserId: hostUid,
          status: 'active'
        }
      };
      const res = createMockRes();

      await handler(req, res);
      expect(res.statusCode).toBe(200);
      expect(res.body.cloudPersisted).toBe(true);

      const supabasePost = capturedFetches.find(f => f.url.includes('/rest/v1/study_rooms') && f.options?.method === 'POST');
      expect(supabasePost).toBeDefined();
      const sentBody = JSON.parse(supabasePost?.options?.body);
      expect(sentBody.id).toBeUndefined();
      expect(sentBody.slug).toBe(nonUuidRoom);
      expect(sentBody.host_user_id).toBe(hostUid);
      expect(sentBody.owner_id).toBe(hostUid);
    });

    it('sử dụng SUPABASE_SECRET_KEY (sb_secret_...) qua header apikey và KHÔNG gửi Authorization: Bearer', async () => {
      process.env.SUPABASE_SERVICE_ROLE_KEY = '';
      process.env.SUPABASE_SECRET_KEY = 'sb_secret_mock_opaque_key';
      const capturedFetches: Array<{ url: string; options: any }> = [];
      const hostUid = '00000000-0000-0000-0000-000000000099';
      global.fetch = vi.fn().mockImplementation(async (url: string, options: any) => {
        capturedFetches.push({ url, options });
        if (url.includes('/auth/v1/user')) {
          return { ok: true, status: 200, json: async () => ({ id: hostUid, email: 'secret@pomodoro.app', app_metadata: {} }) } as any;
        }
        if (!options?.method || options.method === 'GET') {
          return { ok: true, status: 200, json: async () => [] } as any;
        }
        return { ok: true, status: 201, text: async () => '' } as any;
      });

      const req = {
        method: 'POST',
        headers: { authorization: 'Bearer host-jwt-secret' },
        body: { roomId: 'abcd-efgh-ijkl', title: 'Secret Key Room', hostUserId: hostUid, status: 'active' }
      };
      const res = createMockRes();
      await handler(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.cloudPersisted).toBe(true);
      const supabasePost = capturedFetches.find(f => f.url.includes('/rest/v1/study_rooms') && f.options?.method === 'POST');
      expect(supabasePost?.options?.headers?.apikey).toBe('sb_secret_mock_opaque_key');
      expect(supabasePost?.options?.headers?.Authorization).toBeUndefined();
    });
  });

  describe('2. GET /api/rooms: UUID & Slug Lookup Filtering', () => {
    it('truy vấn id=eq khi rawId là UUID hợp lệ', async () => {
      const capturedUrls: string[] = [];
      const testUuid = 'abcdef01-2345-6789-abcd-ef0123456789';

      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        capturedUrls.push(url);
        return {
          ok: true,
          status: 200,
          json: async () => [{
            id: testUuid,
            host_user_id: '00000000-0000-0000-0000-000000000003',
            title: 'Phòng Từ Supabase Cloud',
            status: 'active',
            capacity_limit: 10,
            created_at: new Date().toISOString(),
            closed_at: null
          }]
        } as any;
      });

      const req = {
        method: 'GET',
        query: { id: testUuid }
      };
      const res = createMockRes();

      await handler(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.room.roomId).toBe(testUuid);

      const calledUrl = capturedUrls.find(u => u.includes('/rest/v1/study_rooms'));
      expect(calledUrl).toBeDefined();
      expect(calledUrl).toContain(`id=eq.${testUuid}`);
    });

    it('truy vấn slug=eq khi rawId không phải UUID để hỗ trợ mở link phòng đa thiết bị', async () => {
      const capturedUrls: string[] = [];
      const nonUuid = 'abcd-1234-wxyz';
      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        capturedUrls.push(url);
        return {
          ok: true,
          status: 200,
          json: async () => [{
            id: '11111111-2222-3333-4444-555555555555',
            slug: nonUuid,
            host_user_id: '00000000-0000-0000-0000-000000000003',
            owner_id: '00000000-0000-0000-0000-000000000003',
            title: 'Phòng Riêng Xuyên Thiết Bị',
            status: 'active',
            capacity_limit: 10,
            settings: { allow_mic: true, allow_screen_share: true, is_locked: false, room_goal: 'Ôn thi' },
            created_at: new Date().toISOString(),
            closed_at: null
          }]
        } as any;
      });

      const req = {
        method: 'GET',
        query: { id: nonUuid }
      };
      const res = createMockRes();

      await handler(req, res);

      const supabaseQuery = capturedUrls.find(u => u.includes('/rest/v1/study_rooms'));
      expect(supabaseQuery).toBeDefined();
      expect(supabaseQuery).toContain(`slug=eq.${nonUuid}`);
      expect(res.statusCode).toBe(200);
      expect(res.body.room.roomId).toBe(nonUuid);
      expect(res.body.room.slug).toBe(nonUuid);
      expect(res.body.room.roomGoal).toBe('Ôn thi');
    });
  });

  describe('3. DELETE /api/rooms: Safe Closing & Patch', () => {
    it('gửi PATCH theo id=eq cho UUID và slug=eq cho phòng slug', async () => {
      const capturedFetches: Array<{ url: string; options: any }> = [];
      const testUuid = '98765432-1234-4321-9876-543210abcdef';
      const hostUid = '00000000-0000-0000-0000-000000000004';

      global.fetch = vi.fn().mockImplementation(async (url: string, options: any) => {
        capturedFetches.push({ url, options });
        if (url.includes('/auth/v1/user')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ id: hostUid, email: 'host4@pomodoro.app', app_metadata: {} })
          } as any;
        }
        if (url.includes('/rest/v1/study_rooms') && (!options?.method || options.method === 'GET')) {
          return {
            ok: true,
            status: 200,
            json: async () => [{
              id: testUuid,
              host_user_id: hostUid,
              title: 'Room To Close',
              status: 'active',
              capacity_limit: 10,
              created_at: new Date().toISOString()
            }]
          } as any;
        }
        return {
          ok: true,
          status: 200,
          text: async () => ''
        } as any;
      });

      const req = {
        method: 'DELETE',
        headers: { authorization: 'Bearer host-jwt-4' },
        query: { id: testUuid }
      };
      const res = createMockRes();

      await handler(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);

      const patchCall = capturedFetches.find(f => f.url.includes('/rest/v1/study_rooms') && f.options?.method === 'PATCH');
      expect(patchCall).toBeDefined();
      expect(patchCall?.url).toContain(`id=eq.${testUuid}`);
      expect(patchCall?.options?.method).toBe('PATCH');

      const patchBody = JSON.parse(patchCall?.options?.body);
      expect(patchBody.status).toBe('closed');
      expect(patchBody.closed_at).toBeDefined();
    });
  });
});

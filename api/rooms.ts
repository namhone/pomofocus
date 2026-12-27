import {
  OWNER_EMAILS,
  VerifiedSupabaseUser,
  applyCorsHeaders,
  getServiceRoleConfig,
  verifySupabaseUser,
} from './_lib/auth.js';

export interface StudyRoomData {
  roomId: string;
  slug?: string;
  owner_id?: string;
  title: string;
  hostUserId: string;
  hostEmail: string;
  createdAt: number;
  status: 'active' | 'closed';
  allowFreeGuests: boolean;
  maxParticipants?: number;
  isFreeRoom?: boolean;
  maxDurationMinutes?: number;
  passcode?: string | null;
  roomGoal?: string | null;
  roomCategory?: string | null;
  silentMode?: boolean;
  requireCam?: boolean;
  hostOnlyTimer?: boolean;
  settings?: {
    allow_mic?: boolean;
    allow_screen_share?: boolean;
    is_locked?: boolean;
  };
  activeInviteToken?: string | null;
  inviteTokens?: Record<string, any>;
  participants?: Record<string, any>;
  created_at?: number;
  updated_at?: number;
}

const globalRoomCache = new Map<string, StudyRoomData>();
const MAX_CACHE_ENTRIES = 500;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function clearRoomCacheForTests(): void {
  globalRoomCache.clear();
}

function isRoomAdmin(user: VerifiedSupabaseUser | null): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  return Boolean(
    user.email &&
      user.emailConfirmed &&
      (OWNER_EMAILS as readonly string[]).includes(user.email)
  );
}

function isRoomOwnerOrAdmin(room: StudyRoomData, user: VerifiedSupabaseUser | null): boolean {
  if (!user) return false;
  if (isRoomAdmin(user)) return true;
  return room.hostUserId === user.id || room.owner_id === user.id;
}

function sanitizeRoomForCaller(room: StudyRoomData, caller: VerifiedSupabaseUser | null): StudyRoomData {
  if (isRoomOwnerOrAdmin(room, caller)) {
    return room;
  }
  const { passcode: _p, activeInviteToken: _ait, inviteTokens: _its, hostEmail: _he, ...publicSafe } = room;
  return {
    ...publicSafe,
    hostEmail: '',
  };
}

function setCacheRoom(room: StudyRoomData): void {
  if (globalRoomCache.size >= MAX_CACHE_ENTRIES) {
    let evictKey: string | null = null;
    for (const [k, r] of globalRoomCache.entries()) {
      if (r.status === 'closed') {
        evictKey = k;
        break;
      }
    }
    if (!evictKey) {
      evictKey = globalRoomCache.keys().next().value || null;
    }
    if (evictKey) {
      globalRoomCache.delete(evictKey);
    }
  }
  globalRoomCache.set(room.roomId.toLowerCase(), room);
  if (room.slug) {
    globalRoomCache.set(room.slug.toLowerCase(), room);
  }
}

function findCachedRoom(rawId: string): StudyRoomData | null {
  const direct = globalRoomCache.get(rawId);
  if (direct) return direct;
  for (const r of globalRoomCache.values()) {
    if (r.roomId.toLowerCase() === rawId || (r.slug && r.slug.toLowerCase() === rawId)) {
      return r;
    }
  }
  return null;
}

async function fetchCloudRoom(
  rawId: string,
  supabaseUrl: string,
  readKey: string
): Promise<StudyRoomData | null> {
  if (!supabaseUrl || !readKey || !UUID_REGEX.test(rawId)) return null;
  try {
    const fetchUrl = `${supabaseUrl}/rest/v1/study_rooms?id=eq.${encodeURIComponent(rawId)}&select=id,host_user_id,title,status,capacity_limit,created_at,closed_at&limit=1`;
    const sbRes = await fetch(fetchUrl, {
      headers: {
        apikey: readKey,
        Authorization: `Bearer ${readKey}`,
      },
    });
    if (!sbRes.ok) return null;
    const rows = await sbRes.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const row = rows[0];
    return {
      roomId: row.id,
      slug: row.id,
      owner_id: row.host_user_id,
      title: row.title,
      hostUserId: row.host_user_id,
      hostEmail: '',
      createdAt: new Date(row.created_at).getTime(),
      status: row.status,
      allowFreeGuests: true,
      maxParticipants: row.capacity_limit || 10,
      isFreeRoom: false,
      settings: { allow_mic: true, allow_screen_share: true, is_locked: false },
    };
  } catch {
    return null;
  }
}

export default async function handler(req: any, res: any) {
  if (applyCorsHeaders(req, res, 'GET, POST, DELETE, OPTIONS')) {
    return;
  }

  const { supabaseUrl, serviceRoleKey, anonKey } = getServiceRoleConfig();
  const authHeader = req.headers?.authorization || req.headers?.Authorization;

  // 1. GET: Tra cứu phòng theo ID hoặc Slug
  if (req.method === 'GET') {
    const caller = await verifySupabaseUser(authHeader);
    const rawId = (req.query?.id || req.query?.roomId || req.query?.slug || '').toString().trim().toLowerCase();

    if (!rawId) {
      const seen = new Set<string>();
      const activeRooms: StudyRoomData[] = [];
      for (const r of globalRoomCache.values()) {
        if (r.status === 'active' && !seen.has(r.roomId.toLowerCase())) {
          seen.add(r.roomId.toLowerCase());
          activeRooms.push(sanitizeRoomForCaller(r, caller));
        }
      }
      return res.status(200).json({ success: true, rooms: activeRooms });
    }

    const cached = findCachedRoom(rawId);
    if (cached) {
      return res.status(200).json({ success: true, room: sanitizeRoomForCaller(cached, caller) });
    }

    const readKey = serviceRoleKey || anonKey;
    const cloudRoom = await fetchCloudRoom(rawId, supabaseUrl, readKey);
    if (cloudRoom) {
      setCacheRoom(cloudRoom);
      return res.status(200).json({ success: true, room: sanitizeRoomForCaller(cloudRoom, caller) });
    }

    return res.status(404).json({ success: false, error: 'ROOM_NOT_FOUND', message: 'Phòng học không tồn tại hoặc đã đóng.' });
  }

  // 2. POST: Khởi tạo hoặc cập nhật phòng (Bắt buộc đăng nhập)
  if (req.method === 'POST') {
    try {
      const caller = await verifySupabaseUser(authHeader);
      if (!caller) {
        return res.status(401).json({ success: false, error: 'UNAUTHORIZED', message: 'Yêu cầu đăng nhập để tạo hoặc cập nhật phòng.' });
      }

      if (supabaseUrl && !serviceRoleKey) {
        return res.status(500).json({
          success: false,
          error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required',
        });
      }

      const body: StudyRoomData = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const roomId = (body.roomId || body.slug || '').trim().toLowerCase();
      if (!roomId || roomId.length < 3) {
        return res.status(400).json({ success: false, error: 'INVALID_ROOM_ID', message: 'Mã phòng phải có ít nhất 3 ký tự.' });
      }

      const existing = findCachedRoom(roomId) || (await fetchCloudRoom(roomId, supabaseUrl, serviceRoleKey));
      if (existing && !isRoomOwnerOrAdmin(existing, caller)) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Bạn không có quyền chỉnh sửa phòng học của người khác.',
        });
      }

      const resolvedHostId = existing?.hostUserId || caller.id;
      const resolvedOwnerId = existing?.owner_id || resolvedHostId;

      const roomData: StudyRoomData = {
        roomId,
        slug: body.slug || roomId,
        owner_id: resolvedOwnerId,
        title: body.title?.trim() || existing?.title || `Phòng Học #${roomId}`,
        hostUserId: resolvedHostId,
        hostEmail: existing?.hostEmail || caller.email || '',
        createdAt: existing?.createdAt || body.createdAt || Date.now(),
        status: body.status || 'active',
        allowFreeGuests: body.allowFreeGuests !== undefined ? body.allowFreeGuests : true,
        maxParticipants: body.maxParticipants || 10,
        isFreeRoom: body.isFreeRoom ?? false,
        maxDurationMinutes: body.maxDurationMinutes,
        passcode: body.passcode || null,
        roomGoal: body.roomGoal || null,
        roomCategory: body.roomCategory || null,
        silentMode: Boolean(body.silentMode),
        requireCam: Boolean(body.requireCam),
        hostOnlyTimer: Boolean(body.hostOnlyTimer),
        settings: body.settings || { allow_mic: true, allow_screen_share: true, is_locked: false },
        activeInviteToken: body.activeInviteToken || null,
        inviteTokens: body.inviteTokens || {},
        participants: body.participants || {},
        updated_at: Date.now(),
      };

      setCacheRoom(roomData);

      if (supabaseUrl && serviceRoleKey) {
        try {
          const isUuid = UUID_REGEX.test(roomData.roomId);
          const postPayload: Record<string, any> = {
            title: roomData.title,
            status: roomData.status || 'active',
            capacity_limit: roomData.maxParticipants || 10,
            host_user_id: resolvedHostId,
          };
          if (isUuid) {
            postPayload.id = roomData.roomId;
          }

          await fetch(`${supabaseUrl}/rest/v1/study_rooms`, {
            method: 'POST',
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
              'Content-Type': 'application/json',
              Prefer: 'resolution=merge-duplicates',
            },
            body: JSON.stringify(postPayload),
          });
        } catch {}
      }

      return res.status(200).json({ success: true, room: roomData });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Server error' });
    }
  }

  // 3. DELETE: Đóng phòng (Chỉ chủ phòng hoặc Admin)
  if (req.method === 'DELETE') {
    const caller = await verifySupabaseUser(authHeader);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'UNAUTHORIZED', message: 'Yêu cầu đăng nhập để đóng phòng.' });
    }

    if (supabaseUrl && !serviceRoleKey) {
      return res.status(500).json({
        success: false,
        error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required',
      });
    }

    const rawId = (req.query?.id || req.query?.roomId || req.query?.slug || '').toString().trim().toLowerCase();
    if (!rawId) {
      return res.status(400).json({ success: false, error: 'INVALID_ROOM_ID', message: 'Thiếu mã phòng.' });
    }

    const existing = findCachedRoom(rawId) || (await fetchCloudRoom(rawId, supabaseUrl, serviceRoleKey));
    if (existing && !isRoomOwnerOrAdmin(existing, caller)) {
      return res.status(403).json({
        success: false,
        error: 'FORBIDDEN',
        message: 'Chỉ chủ phòng hoặc Quản trị viên mới có quyền đóng phòng.',
      });
    }

    if (existing) {
      existing.status = 'closed';
      setCacheRoom(existing);
    }
    for (const [k, r] of globalRoomCache.entries()) {
      if (r.roomId.toLowerCase() === rawId || (r.slug && r.slug.toLowerCase() === rawId)) {
        r.status = 'closed';
        globalRoomCache.set(k, r);
      }
    }

    const isUuid = UUID_REGEX.test(rawId);
    if (supabaseUrl && serviceRoleKey && isUuid) {
      try {
        const closedAt = new Date().toISOString();
        const patchUrl = `${supabaseUrl}/rest/v1/study_rooms?id=eq.${encodeURIComponent(rawId)}`;
        await fetch(patchUrl, {
          method: 'PATCH',
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({
            status: 'closed',
            closed_at: closedAt,
          }),
        });
      } catch {}
    }

    return res.status(200).json({ success: true, message: 'Đã đóng phòng.' });
  }

  return res.status(405).json({ error: 'Method Not Allowed' });
}

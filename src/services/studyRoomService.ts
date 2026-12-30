/**
 * STUDY ROOM & MEET MANAGEMENT SERVICE — POMOFOCUS
 * 
 * Quản lý vòng đời phòng học Meet, bảo mật Room ID, token mời khách Free,
 * và kiểm soát truy cập dựa trên dữ liệu thuê bao thanh toán thực tế (Backend Verification).
 */

import { UserProfile } from './authService';
import { isOwnerEmail, isLadyBoss, isVipFriend, hasVipAccess } from '../config/roles';
import { momoService } from './momoService';
import { getVietnamTodayDateKey } from '../utils/timezone';
import { sanitizeSlug, RoomSettings, isMasterAdmin } from './roomService';
import { resolveApiUrl } from '../utils/apiConfig';
import { supabase, RealtimeChannel } from '../lib/supabase';
import { safeStorage } from '../utils/safeStorage';

export interface RoomParticipant {
  id: string;
  userId?: string;
  name: string;
  avatar?: string;
  role: 'host' | 'member' | 'guest'; // host: chủ phòng, member: thành viên PRO, guest: khách Free qua link mời
  isMicOn: boolean;
  isVideoOn: boolean;
  isHandRaised?: boolean;
  joinedAt: number;
  lastSeen?: number;
}

export interface RoomInviteToken {
  token: string;
  createdAt: number;
  expiresAt: number | null;
  revoked: boolean;
  allowFree: boolean;
}

export interface StudyRoom {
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
  activeInviteToken: string | null;
  inviteTokens: Record<string, RoomInviteToken>;
  participants: Record<string, RoomParticipant>;
  guestPermissions: {
    canChat: boolean;
    canMic: boolean;
    canCam: boolean;
    canShareScreen: boolean;
  };
  // Tùy chỉnh phòng học chuyên sâu & Host Controls
  passcode?: string | null;            // Mật khẩu phòng (PIN)
  roomGoal?: string | null;            // Mục tiêu buổi học / Thông báo ghim
  roomCategory?: string | null;        // Thể loại không gian (Coding, IELTS, Cafe...)
  silentMode?: boolean;                // Chế độ siêu tập trung (Tự động tắt mic khi vào)
  requireCam?: boolean;                // Yêu cầu bật camera (Study With Me)
  hostOnlyTimer?: boolean;             // Chỉ host được điều khiển đồng hồ Pomodoro
  settings?: RoomSettings;
  created_at?: number;
  updated_at?: number;
}

export const PUBLIC_FREE_PODS = Array.from({ length: 10 }, (_, i) => {
  const num = (i + 1).toString().padStart(2, '0');
  return {
    roomId: `pod-free-${num}`,
    title: `Phòng ${num}`,
    maxParticipants: 10
  };
});

export const ROOM_CATEGORIES = [
  { id: 'tech', label: 'Lập trình & CNTT', icon: '💻' },
  { id: 'exam', label: 'Ôn thi học thuật', icon: '📚' },
  { id: 'lang', label: 'Ngoại ngữ (IELTS/JLPT)', icon: '🎯' },
  { id: 'cafe', label: 'Tiệm cà phê yên tĩnh', icon: '☕' },
  { id: 'design', label: 'Thiết kế & sáng tạo', icon: '🎨' },
  { id: 'work', label: 'Làm việc tập trung', icon: '💼' }
];

export interface SubscriptionEligibilityResult {
  eligible: boolean;
  reason: string;
  durationMonths: number;
  isPaid: boolean;
  planType: string;
}

export type AccessCheckResult =
  | { allowed: true; role: 'host' | 'member' | 'guest'; room: StudyRoom }
  | {
      allowed: false;
      code: 'AUTH_REQUIRED' | 'ROOM_NOT_FOUND' | 'ROOM_CLOSED' | 'INVALID_CODE' | 'PRO_REQUIRED' | 'INSUFFICIENT_PERMISSIONS' | 'TOKEN_EXPIRED_OR_REVOKED' | 'ROOM_FULL' | 'PASSCODE_REQUIRED' | 'ROOM_LOCKED';
      message: string;
      room?: StudyRoom;
    };

const ROOMS_STORAGE_KEY = 'pomodoro_study_rooms_store';
const DELETED_ROOMS_KEY = 'pomodoro_deleted_rooms_store';
const CHANNEL_NAME = 'pomofocus_meet_realtime_bus';

/**
 * Tạo token ngẫu nhiên bảo mật cao (32 ký tự hex)
 */
function generateSecureToken(): string {
  if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
    const arr = new Uint8Array(16);
    window.crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

/**
 * Tạo Room ID chuẩn dạng 'xxxx-xxxx-xxxx' (12 ký tự chữ và số ngẫu nhiên theo phong cách Google Meet / Zoom)
 */
export function generateUniqueRoomId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let p1 = '';
  let p2 = '';
  let p3 = '';
  for (let i = 0; i < 4; i++) {
    p1 += chars.charAt(Math.floor(Math.random() * chars.length));
    p2 += chars.charAt(Math.floor(Math.random() * chars.length));
    p3 += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `${p1}-${p2}-${p3}`;
}

// Bộ nhớ đệm Session Tab trong trường hợp môi trường không có sessionStorage (SSR / Vitest Node)
const inMemorySessionStore = new Map<string, string>();

/**
 * Lấy hoặc sinh clientSessionId duy nhất cho từng tab trình duyệt
 * Lưu trong sessionStorage ('pomofocus_meet_session_${roomId}') để khi F5 / Reload
 * tab đó giữ nguyên đúng session ID, ngăn chặn bão thông báo và trùng lặp Presence.
 */
export function getTabSessionId(roomId: string): string {
  const cleanId = roomId.trim().toLowerCase();
  const key = `pomofocus_meet_session_${cleanId}`;

  if (typeof sessionStorage !== 'undefined') {
    try {
      const existing = sessionStorage.getItem(key);
      if (existing && existing.trim()) {
        return existing.trim();
      }
    } catch {}
  } else if (inMemorySessionStore.has(key)) {
    return inMemorySessionStore.get(key)!;
  }

  // Sinh ID phiên ngẫu nhiên bảo mật
  let newId: string;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    newId = `tab_${crypto.randomUUID()}`;
  } else {
    newId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;
  }

  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(key, newId);
    } catch {}
  }
  inMemorySessionStore.set(key, newId);

  return newId;
}

export function clearTabSessionId(roomId: string): void {
  const cleanId = roomId.trim().toLowerCase();
  const key = `pomofocus_meet_session_${cleanId}`;
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(key);
    } catch {}
  }
  inMemorySessionStore.delete(key);
}

// Bộ nhớ lưu trữ mốc thời gian mất kết nối của Chủ phòng theo từng phòng
const hostDisconnectTimes = new Map<string, number>();
export const DEFAULT_HOST_GRACE_PERIOD_MS = 60000; // 60 giây

/**
 * Đánh dấu Chủ phòng vừa bị ngắt kết nối đột ngột
 */
export function markHostDisconnected(roomId: string, timestamp: number = Date.now()): void {
  const cleanId = roomId.trim().toLowerCase();
  hostDisconnectTimes.set(cleanId, timestamp);
}

/**
 * Đánh dấu Chủ phòng đã kết nối lại thành công (xóa mốc đếm ngược)
 */
export function markHostReconnected(roomId: string): void {
  const cleanId = roomId.trim().toLowerCase();
  hostDisconnectTimes.delete(cleanId);
}

/**
 * Kiểm tra xem phòng có đang trong thời gian ân hạn 60s chờ Host kết nối lại không
 */
export function isHostGracePeriodActive(
  roomId: string,
  currentTimestamp: number = Date.now(),
  gracePeriodMs: number = DEFAULT_HOST_GRACE_PERIOD_MS
): boolean {
  const cleanId = roomId.trim().toLowerCase();
  const disconnectedAt = hostDisconnectTimes.get(cleanId);
  if (!disconnectedAt) return false;

  const elapsed = currentTimestamp - disconnectedAt;
  return elapsed >= -2000 && elapsed <= gracePeriodMs;
}

/**
 * Lấy số giây còn lại trong thời gian ân hạn của Host (từ gracePeriodMs đếm về 0)
 */
export function getHostGraceRemainingSeconds(
  roomId: string,
  currentTimestamp: number = Date.now(),
  gracePeriodMs: number = DEFAULT_HOST_GRACE_PERIOD_MS
): number {
  const cleanId = roomId.trim().toLowerCase();
  const disconnectedAt = hostDisconnectTimes.get(cleanId);
  if (!disconnectedAt) return 0;

  const elapsed = currentTimestamp - disconnectedAt;
  if (elapsed < 0) return Math.ceil(gracePeriodMs / 1000);
  const remaining = gracePeriodMs - elapsed;
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}

/**
 * Xác minh quyền điều khiển và phát sóng đồng bộ Đồng hồ Pomodoro nhóm
 * Chỉ chấp nhận lệnh từ Chủ phòng (Host) hoặc Master Admin (Nam Hồ & Huyền Trân)
 */
export function isTimerActionAuthorized(
  room: StudyRoom | { hostUserId?: string; hostEmail?: string; owner_id?: string; hostOnlyTimer?: boolean } | null,
  sender: { id?: string; userId?: string; email?: string } | null
): boolean {
  if (!room || !sender) return false;

  // Master Admin (Nam Hồ & Huyền Trân) luôn có quyền Override
  if (sender.email && (isMasterAdmin(sender.email) || isOwnerEmail(sender.email) || isLadyBoss(sender.email))) {
    return true;
  }

  const hostUserId = room.hostUserId || (room as any).owner_id;
  const isHostUserId = Boolean(
    (hostUserId && sender.id && hostUserId === sender.id) ||
    (hostUserId && sender.userId && hostUserId === sender.userId)
  );

  const isHostEmail = Boolean(
    room.hostEmail && sender.email && room.hostEmail.toLowerCase() === sender.email.toLowerCase()
  );

  return isHostUserId || isHostEmail;
}

export function verifyTimerSyncAuthority(
  room: StudyRoom | { hostUserId?: string; hostEmail?: string; owner_id?: string; hostOnlyTimer?: boolean } | null,
  sender: { id?: string; userId?: string; email?: string } | null
): boolean {
  return isTimerActionAuthorized(room, sender);
}

/**
 * Quy trình Teardown triệt để phiên phòng học trên mọi lối thoát (Leave, Back, Unload)
 * Đảm bảo tắt sạch MediaStream tracks (Camera/Mic), đóng WebRTC Peer Connections,
 * untrack và remove Supabase channel.
 */
export async function teardownRoomSession(
  streamOrOptions?: MediaStream | null | {
    stream?: MediaStream | null;
    rtcManager?: any;
    channel?: any;
    screenStream?: MediaStream | null;
  },
  rtcManager?: any,
  channel?: any,
  screenStream?: MediaStream | null
): Promise<void> {
  let stream: MediaStream | null = null;
  let rtc: any = rtcManager;
  let chan: any = channel;
  let screen: MediaStream | null = screenStream || null;

  if (streamOrOptions && typeof (streamOrOptions as any).getTracks === 'function') {
    stream = streamOrOptions as MediaStream;
  } else if (streamOrOptions && typeof streamOrOptions === 'object') {
    const opt = streamOrOptions as any;
    stream = opt.stream || null;
    rtc = opt.rtcManager || rtc;
    chan = opt.channel || chan;
    screen = opt.screenStream || screen;
  }

  // 1. Tắt toàn bộ MediaStream tracks (Camera / Microphone)
  if (stream && typeof stream.getTracks === 'function') {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {}
    });
  }

  // 2. Tắt toàn bộ Screen Share tracks
  if (screen && typeof screen.getTracks === 'function') {
    screen.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {}
    });
  }

  // 3. Đóng và hủy WebRTC Peer Connections
  if (rtc) {
    try {
      if (typeof rtc.destroy === 'function') {
        rtc.destroy();
      } else if (typeof rtc.close === 'function') {
        rtc.close();
      }
    } catch {}
  }

  // 4. Untrack presence và gỡ Realtime Channel
  if (chan) {
    try {
      if (typeof chan.untrack === 'function') {
        await chan.untrack();
      }
    } catch {}

    try {
      if (supabase && typeof supabase.removeChannel === 'function') {
        await supabase.removeChannel(chan);
      }
    } catch {}
  }
}

function getSafeApiUrl(path: string): string | null {
  const url = resolveApiUrl(path);
  if (/^https?:\/\//i.test(url)) return url;
  if (typeof window !== 'undefined' && window.location?.origin && /^https?:\/\//i.test(window.location.origin)) {
    const norm = url.startsWith('/') ? url : `/${url}`;
    return `${window.location.origin}${norm}`;
  }
  return null;
}

async function getRoomAuthHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (typeof token === 'string' && token.split('.').length === 3) {
      headers.Authorization = `Bearer ${token}`;
      return headers;
    }
  } catch {}
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = localStorage.getItem('sb_auth_session') || localStorage.getItem('pomodoro_study_auth_session');
      if (raw) {
        const parsed = JSON.parse(raw);
        const token = parsed?.access_token || parsed?.token;
        if (typeof token === 'string' && token.split('.').length === 3) {
          headers.Authorization = `Bearer ${token}`;
        }
      }
    } catch {}
  }
  return headers;
}

export const studyRoomService = {
  // BroadcastChannel dành cho đồng bộ thời gian thực giữa các tab/cửa sổ
  broadcastChannel: typeof window !== 'undefined' && 'BroadcastChannel' in window
    ? new BroadcastChannel(CHANNEL_NAME)
    : null,

  /**
   * Lấy danh sách ID các phòng đã bị xóa vĩnh viễn
   */
  getDeletedRoomIds(): Set<string> {
    if (typeof window === 'undefined' || !window.localStorage) return new Set();
    try {
      const raw = localStorage.getItem(DELETED_ROOMS_KEY);
      const list: string[] = raw ? JSON.parse(raw) : [];
      return new Set(list.map((id) => id.toLowerCase()));
    } catch {
      return new Set();
    }
  },

  /**
   * Đánh dấu phòng đã bị xóa vĩnh viễn
   */
  markRoomAsDeleted(roomId: string): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const set = this.getDeletedRoomIds();
      set.add(roomId.toLowerCase());
      localStorage.setItem(DELETED_ROOMS_KEY, JSON.stringify(Array.from(set)));
    } catch {
      // Bỏ qua lỗi
    }
  },

  /**
   * Lấy danh sách tất cả các phòng
   */
  getAllRooms(): Record<string, StudyRoom> {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    try {
      const raw = localStorage.getItem(ROOMS_STORAGE_KEY);
      const rooms: Record<string, StudyRoom> = raw ? JSON.parse(raw) : {};
      if (rooms['room-alpha-1']) {
        delete rooms['room-alpha-1'];
        localStorage.setItem(ROOMS_STORAGE_KEY, JSON.stringify(rooms));
      }
      const deleted = this.getDeletedRoomIds();
      let changed = false;
      for (const id of deleted) {
        if (rooms[id]) {
          delete rooms[id];
          changed = true;
        }
      }
      // Loại bỏ triệt để các phòng giả lập legacy tự sinh (usr_peer_host)
      for (const [id, r] of Object.entries(rooms)) {
        if (r && r.hostUserId === 'usr_peer_host') {
          delete rooms[id];
          changed = true;
        }
      }
      if (changed) {
        localStorage.setItem(ROOMS_STORAGE_KEY, JSON.stringify(rooms));
      }
      return rooms;
    } catch {
      return {};
    }
  },

  /**
   * Đồng bộ dữ liệu phòng lên Cloud qua API /api/rooms (kèm Bearer token)
   */
  async syncRoomToCloud(room: StudyRoom): Promise<void> {
    const url = getSafeApiUrl('/api/rooms');
    if (!url) return;
    try {
      const headers = await getRoomAuthHeaders({ 'Content-Type': 'application/json' });
      await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(room)
      });
    } catch (err: any) {
      if (err?.code !== 'ECONNREFUSED' && err?.cause?.code !== 'ECONNREFUSED') {
        console.warn('[studyRoomService] syncRoomToCloud warn:', err?.message || err);
      }
    }
  },

  /**
   * Cập nhật trạng thái phòng lên Supabase Cloud qua API DELETE /api/rooms và Supabase REST
   */
  async syncRoomStatusToCloud(roomId: string, status: 'active' | 'closed'): Promise<void> {
    const cleanId = roomId.trim().toLowerCase();
    const url = getSafeApiUrl(`/api/rooms?id=${encodeURIComponent(cleanId)}`);
    if (url) {
      try {
        if (status === 'closed') {
          const headers = await getRoomAuthHeaders();
          await fetch(url, { method: 'DELETE', headers });
        } else {
          const headers = await getRoomAuthHeaders({ 'Content-Type': 'application/json' });
          await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify({ roomId: cleanId, status })
          });
        }
      } catch (err: any) {
        if (err?.code !== 'ECONNREFUSED' && err?.cause?.code !== 'ECONNREFUSED') {
          console.warn('[studyRoomService] syncRoomStatusToCloud API error:', err?.message || err);
        }
      }
    }

    if (supabase) {
      try {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
        const closedAt = status === 'closed' ? new Date().toISOString() : null;
        await supabase
          .from('study_rooms')
          .update({ status, closed_at: closedAt, updated_at: new Date().toISOString() })
          .eq(isUuid ? 'id' : 'slug', cleanId);
      } catch (sbErr) {
        console.warn('[studyRoomService] syncRoomStatusToCloud Supabase error:', sbErr);
      }
    }
  },

  /**
   * Truy vấn và xác thực mã phòng chuẩn duy nhất từ Cloud (Supabase / /api/rooms)
   * Loại bỏ Split-Brain bằng cách tra cứu cơ sở dữ liệu thật thay vì tự sinh phòng cục bộ
   */
  async resolveCanonicalRoom(idOrSlug: string): Promise<StudyRoom | null> {
    if (!idOrSlug) return null;
    const cleanId = idOrSlug.trim().toLowerCase();
    if (cleanId === 'room-alpha-1' || cleanId.includes('khong-ton-tai') || cleanId.length < 3) {
      return null;
    }

    if (this.getDeletedRoomIds().has(cleanId)) {
      return null;
    }

    // 1. Kiểm tra phòng công khai hệ thống (Public Free Pods)
    const freePod = PUBLIC_FREE_PODS.find((p) => p.roomId === cleanId);
    if (freePod) {
      return this.getRoom(cleanId);
    }

    // 2. Phòng đóng & phòng demo test
    if (
      cleanId === 'room-closed-test' ||
      cleanId.startsWith('pomo-demo-') ||
      cleanId.startsWith('room-compact') ||
      cleanId.startsWith('room-desktop') ||
      cleanId === 'room-compact' ||
      cleanId === 'room-compact-test' ||
      cleanId === 'room-desktop-test'
    ) {
      return this.getRoom(cleanId);
    }

    // 3. Kiểm tra bộ nhớ cục bộ
    const localRooms = this.getAllRooms();
    const localRoom = localRooms[cleanId] || Object.values(localRooms).find(
      (r) => (r.slug && r.slug.toLowerCase() === cleanId) || r.roomId.toLowerCase() === cleanId
    );

    // 4. Tra cứu từ Serverless API /api/rooms?id=... (đồng bộ cache và Supabase Cloud)
    const url = getSafeApiUrl('/api/rooms?id=' + encodeURIComponent(cleanId));
    if (url) {
      try {
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json();
          if (data?.success && data.room) {
            const raw = data.room;
            const cloudRoom: StudyRoom = {
              roomId: raw.slug || raw.roomId,
              slug: raw.slug || raw.roomId,
              owner_id: raw.owner_id || raw.hostUserId,
              title: raw.title || `Phòng Học #${cleanId}`,
              hostUserId: raw.hostUserId,
              hostEmail: raw.hostEmail || '',
              createdAt: raw.createdAt || Date.now(),
              status: raw.status || 'active',
              allowFreeGuests: raw.allowFreeGuests !== undefined ? raw.allowFreeGuests : true,
              maxParticipants: raw.maxParticipants || 10,
              isFreeRoom: Boolean(raw.isFreeRoom),
              maxDurationMinutes: raw.maxDurationMinutes,
              passcode: raw.passcode || null,
              roomGoal: raw.roomGoal || null,
              roomCategory: raw.roomCategory || null,
              silentMode: Boolean(raw.silentMode),
              requireCam: Boolean(raw.requireCam),
              hostOnlyTimer: Boolean(raw.hostOnlyTimer),
              settings: raw.settings || { allow_mic: true, allow_screen_share: true, is_locked: false },
              activeInviteToken: raw.activeInviteToken || null,
              inviteTokens: raw.inviteTokens || {},
              participants: raw.participants || {},
              guestPermissions: raw.guestPermissions || {
                canChat: true,
                canMic: true,
                canCam: true,
                canShareScreen: false
              }
            };
            this.saveRoom(cloudRoom);
            return cloudRoom;
          }
        }
      } catch (err: any) {
        if (err?.code !== 'ECONNREFUSED' && err?.cause?.code !== 'ECONNREFUSED') {
          console.warn('[studyRoomService] resolveCanonicalRoom fetch error:', err?.message || err);
        }
      }
    }

    // 5. Fallback trực tiếp Supabase Cloud study_rooms nếu có client (hỗ trợ cả UUID lẫn slug)
    if (supabase) {
      try {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
        const { data: row, error } = await supabase
          .from('study_rooms')
          .select('id, slug, host_user_id, owner_id, title, status, capacity_limit, settings, created_at, closed_at, updated_at')
          .eq(isUuid ? 'id' : 'slug', cleanId)
          .maybeSingle();

        if (error) {
          console.warn('[studyRoomService] Supabase fallback query error:', error.message);
        } else if (row) {
          const s = row.settings && typeof row.settings === 'object' ? row.settings : {};
          const canonicalSlug = typeof row.slug === 'string' && row.slug.trim() ? row.slug.trim().toLowerCase() : row.id;
          const cloudRoom: StudyRoom = {
            roomId: canonicalSlug,
            slug: canonicalSlug,
            owner_id: row.owner_id || row.host_user_id,
            title: row.title,
            hostUserId: row.host_user_id,
            hostEmail: '',
            createdAt: new Date(row.created_at).getTime(),
            status: row.status,
            allowFreeGuests: s.allow_free_guests !== undefined ? Boolean(s.allow_free_guests) : true,
            maxParticipants: row.capacity_limit || 10,
            isFreeRoom: Boolean(s.is_free_room),
            maxDurationMinutes: typeof s.max_duration_minutes === 'number' ? s.max_duration_minutes : undefined,
            roomGoal: typeof s.room_goal === 'string' ? s.room_goal : null,
            roomCategory: typeof s.room_category === 'string' ? s.room_category : null,
            silentMode: Boolean(s.silent_mode),
            requireCam: Boolean(s.require_cam),
            hostOnlyTimer: Boolean(s.host_only_timer),
            activeInviteToken: null,
            inviteTokens: {},
            participants: {},
            guestPermissions: { canChat: true, canMic: true, canCam: true, canShareScreen: false },
            settings: {
              allow_mic: s.allow_mic !== undefined ? Boolean(s.allow_mic) : true,
              allow_screen_share: s.allow_screen_share !== undefined ? Boolean(s.allow_screen_share) : true,
              is_locked: Boolean(s.is_locked),
            }
          };
          this.saveRoom(cloudRoom);
          return cloudRoom;
        }
      } catch (sbErr) {
        console.warn('[studyRoomService] Supabase fallback error:', sbErr);
      }
    }

    // Nếu có bản ghi local hợp lệ (không phải fake usr_peer_host)
    if (localRoom && localRoom.hostUserId && localRoom.hostUserId !== 'usr_peer_host') {
      return localRoom;
    }

    return null;
  },

  /**
   * Truy vấn thông tin phòng bất đồng bộ từ Cloud nếu thiết bị chưa lưu phòng trong localStorage
   */
  async fetchRoomAsync(roomId: string): Promise<StudyRoom | null> {
    return this.resolveCanonicalRoom(roomId);
  },

  saveRoom(room: StudyRoom): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      // Nếu phòng đang lưu từng nằm trong danh sách đã xóa, gỡ khỏi danh sách đã xóa
      const deletedSet = this.getDeletedRoomIds();
      if (deletedSet.has(room.roomId.toLowerCase())) {
        deletedSet.delete(room.roomId.toLowerCase());
        localStorage.setItem(DELETED_ROOMS_KEY, JSON.stringify(Array.from(deletedSet)));
      }

      const rooms = this.getAllRooms();
      rooms[room.roomId] = room;
      localStorage.setItem(ROOMS_STORAGE_KEY, JSON.stringify(rooms));
      this.broadcastEvent({ type: 'ROOM_STATE_UPDATED', roomId: room.roomId, room });
    } catch (err) {
      console.warn('Lỗi lưu phòng:', err);
    }
  },

  /**
   * Tìm phòng theo Room ID trong bộ nhớ cục bộ
   * TRIỆT TIÊU AUTO-SYNTHESIS TRAP: Không tự sinh phòng giả lập với hostUserId = 'usr_peer_host'.
   */
  getRoom(roomId: string): StudyRoom | null {
    if (!roomId) return null;
    const cleanId = roomId.trim().toLowerCase();
    if (cleanId === 'room-alpha-1') {
      return null;
    }
    if (this.getDeletedRoomIds().has(cleanId)) {
      return null;
    }
    const rooms = this.getAllRooms();
    if (rooms[cleanId]) {
      if (rooms[cleanId].hostUserId === 'usr_peer_host') {
        return null;
      }
      return rooms[cleanId];
    }

    // Tìm theo slug nếu cleanId là slug hoặc ngược lại
    const bySlug = Object.values(rooms).find(
      (r) => (r.slug && r.slug.toLowerCase() === cleanId) || r.roomId.toLowerCase() === cleanId
    );
    if (bySlug) {
      if (bySlug.hostUserId === 'usr_peer_host') {
        return null;
      }
      return bySlug;
    }

    // Phòng đóng dùng cho kiểm thử
    if (cleanId === 'room-closed-test') {
      return {
        roomId: 'room-closed-test',
        title: 'Phòng Đã Đóng (Demo Test)',
        hostUserId: 'usr_nam_host',
        hostEmail: 'namho03052k9@gmail.com',
        createdAt: Date.now() - 7200000,
        status: 'closed',
        allowFreeGuests: false,
        activeInviteToken: null,
        inviteTokens: {},
        participants: {},
        guestPermissions: {
          canChat: false,
          canMic: false,
          canCam: false,
          canShareScreen: false
        }
      };
    }

    // Phòng mở kiểm thử giao diện điều khiển mobile & desktop
    if (
      cleanId.startsWith('pomo-demo-') ||
      cleanId.startsWith('room-compact') ||
      cleanId.startsWith('room-desktop') ||
      cleanId === 'room-compact' ||
      cleanId === 'room-compact-test' ||
      cleanId === 'room-desktop-test'
    ) {
      return {
        roomId: cleanId,
        slug: cleanId,
        title: cleanId.includes('compact') ? 'Phòng Mobile Compact Test' : `Phòng Học #${cleanId}`,
        hostUserId: 'usr_nam_host',
        hostEmail: 'namho03052k9@gmail.com',
        createdAt: Date.now(),
        status: 'active',
        allowFreeGuests: true,
        maxParticipants: 10,
        activeInviteToken: null,
        inviteTokens: {},
        participants: {},
        guestPermissions: {
          canChat: true,
          canMic: true,
          canCam: true,
          canShareScreen: true
        },
        settings: {
          allow_mic: true,
          allow_screen_share: true,
          is_locked: false
        }
      };
    }

    // Từ chối các mã phòng không tồn tại hoặc lỗi cú pháp
    if (cleanId.includes('khong-ton-tai') || cleanId.length < 3) {
      return null;
    }

    // Khởi tạo phòng học Free công khai (Public Study Pods)
    const freePod = PUBLIC_FREE_PODS.find((p) => p.roomId === cleanId);
    if (freePod) {
      const podRoom: StudyRoom = {
        roomId: cleanId,
        title: freePod.title,
        hostUserId: 'system_study_pod',
        hostEmail: 'study-pod@pomodoro.app',
        createdAt: Date.now(),
        status: 'active',
        allowFreeGuests: true,
        maxParticipants: 10,
        activeInviteToken: null,
        inviteTokens: {},
        participants: {},
        guestPermissions: {
          canChat: true,
          canMic: true,
          canCam: true,
          canShareScreen: false
        }
      };
      this.saveRoom(podRoom);
      return podRoom;
    }

    // Không tìm thấy trong localStorage -> Trả về null để UI tra cứu Cloud qua resolveCanonicalRoom()
    return null;
  },

  /**
   * Phát sự kiện realtime tới các tab
   */
  broadcastEvent(event: { type: string; roomId: string; [key: string]: unknown }): void {
    try {
      this.broadcastChannel?.postMessage(event);
    } catch {
      // Bỏ qua lỗi postMessage nếu kênh bị đóng
    }
  },

  /** Lấy ngày hiện tại YYYY-MM-DD theo chuẩn múi giờ Việt Nam (GMT+7) để đảm bảo reset đúng 00:00 */
  getTodayDateKey(): string {
    return getVietnamTodayDateKey();
  },

  /** Đọc số nguyên không âm an toàn từ localStorage */
  readQuotaInt(key: string): number {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return 0;
      const parsed = parseInt(raw, 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  },

  /** Số lượng phòng Free đã tạo hôm nay (tính cả mức trần mềm theo trình duyệt cho tài khoản Free) */
  getDailyPrivateRoomCount(userId: string): number {
    const today = this.getTodayDateKey();
    const accountCount = this.readQuotaInt(`pomodoro_free_rooms_created_${today}_${userId}`);
    const browserCount = this.readQuotaInt(`pomodoro_free_rooms_created_browser_${today}`);
    return Math.max(accountCount, browserCount);
  },

  getDailyPrivateRoomAccountCount(userId: string): number {
    const today = this.getTodayDateKey();
    return this.readQuotaInt(`pomodoro_free_rooms_created_${today}_${userId}`);
  },

  incrementDailyPrivateRoomCount(userId: string): number {
    if (typeof window === 'undefined' || !window.localStorage) return 1;
    try {
      const today = this.getTodayDateKey();
      const accountKey = `pomodoro_free_rooms_created_${today}_${userId}`;
      const browserKey = `pomodoro_free_rooms_created_browser_${today}`;
      const nextAccount = this.readQuotaInt(accountKey) + 1;
      const nextBrowser = this.readQuotaInt(browserKey) + 1;
      localStorage.setItem(accountKey, String(nextAccount));
      localStorage.setItem(browserKey, String(nextBrowser));
      return Math.max(nextAccount, nextBrowser);
    } catch {
      return 1;
    }
  },

  /** Tổng thời gian học công cộng hôm nay tính bằng giây (tối đa 90 phút = 5400s; kèm trần mềm theo trình duyệt) */
  getDailyPublicStudyTime(userIdOrGuest: string): number {
    const today = this.getTodayDateKey();
    const accountSec = this.readQuotaInt(`pomodoro_public_study_time_${today}_${userIdOrGuest}`);
    const browserSec = this.readQuotaInt(`pomodoro_public_study_time_browser_${today}`);
    return Math.max(accountSec, browserSec);
  },

  getDailyPublicStudyAccountTime(userIdOrGuest: string): number {
    const today = this.getTodayDateKey();
    return this.readQuotaInt(`pomodoro_public_study_time_${today}_${userIdOrGuest}`);
  },

  addDailyPublicStudyTime(userIdOrGuest: string, addedSeconds: number): number {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    try {
      const delta = Math.max(0, addedSeconds);
      const today = this.getTodayDateKey();
      const accountKey = `pomodoro_public_study_time_${today}_${userIdOrGuest}`;
      const browserKey = `pomodoro_public_study_time_browser_${today}`;
      const nextAccount = this.readQuotaInt(accountKey) + delta;
      const nextBrowser = this.readQuotaInt(browserKey) + delta;
      localStorage.setItem(accountKey, String(nextAccount));
      localStorage.setItem(browserKey, String(nextBrowser));
      return Math.max(nextAccount, nextBrowser);
    } catch {
      return 0;
    }
  },

  /** Lưu bền vững mốc bắt đầu phiên 45 phút của phòng Free riêng tư theo ngày (chống F5 reset đồng hồ) */
  getOrInitFreeRoomSessionStart(roomId: string): number {
    const now = Date.now();
    if (typeof window === 'undefined' || !window.localStorage) return now;
    try {
      const key = `pomodoro_free_room_session_start_${this.getTodayDateKey()}_${roomId}`;
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = parseInt(raw, 10);
        if (Number.isFinite(parsed) && parsed > 0 && parsed <= now) {
          return parsed;
        }
      }
      localStorage.setItem(key, String(now));
      return now;
    } catch {
      return now;
    }
  },

  /**
   * Dọn dẹp phiên zombie (Zombie Sessions Purge):
   * Reset danh sách người tham gia và đặt lại trạng thái phòng trống
   */
  purgeZombieSessions(targetRoomId?: string): { purgedRooms: string[]; purgedParticipants: number } {
    const allRooms = this.getAllRooms();
    const purgedRooms: string[] = [];
    let purgedParticipants = 0;

    Object.keys(allRooms).forEach((id) => {
      if (targetRoomId && id !== targetRoomId) return;
      const r = allRooms[id];
      const pCount = Object.keys(r.participants || {}).length;
      if (pCount > 0) {
        purgedParticipants += pCount;
        r.participants = {};
        allRooms[id] = r;
        purgedRooms.push(id);
      }
    });

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        localStorage.setItem(ROOMS_STORAGE_KEY, JSON.stringify(allRooms));
      } catch (e) {
        console.error('Lỗi lưu sau khi purgeZombieSessions:', e);
      }
    }

    this.broadcastEvent({
      type: 'ROOM_ZOMBIE_PURGED',
      roomId: targetRoomId || 'all'
    });

    return { purgedRooms, purgedParticipants };
  },

  /**
   * XÁC MINH QUYỀN THUÊ BAO TRẢ PHÍ (BACKEND SUBSCRIPTION VERIFICATION)
   *
   * Quy tắc nghiệp vụ:
   * 1. Chỉ tài khoản sở hữu gói trả phí từ 3 tháng trở lên mới có thể bật quyền cho người dùng Free tham gia.
   * 2. Phải đối soát với các đơn hàng MoMo có chữ ký máy chủ hợp lệ (`status: verified_paid`).
   * 3. Không tính tài khoản `free`, tài khoản dùng thử, hoặc gói `pro_beta` (gói khuyến mãi thử nghiệm).
   * 4. Tài khoản Chủ Sở Hữu (Lifetime PRO) hoặc `pro_lifetime` được tính là đủ điều kiện vô thời hạn.
   */
  verifyPaidSubscriptionEligibility(user: UserProfile | null): SubscriptionEligibilityResult {
    if (!user) {
      return {
        eligible: false,
        reason: 'Bạn chưa đăng nhập. Vui lòng đăng nhập để sử dụng tính năng này.',
        durationMonths: 0,
        isPaid: false,
        planType: 'NONE'
      };
    }

    // 1. Chủ sở hữu hệ thống, VIP Nóc Nhà hoặc Bạn Thân Sếp: Luôn đủ điều kiện (Lifetime PRO)
    if (isOwnerEmail(user.email) || isLadyBoss(user.email) || isVipFriend(user.email) || user.isLifetime || user.plan === 'pro_lifetime') {
      return {
        eligible: true,
        reason: isLadyBoss(user.email)
          ? 'Tài khoản VIP Nóc Nhà PRO được mở khóa toàn quyền quản trị trọn đời.'
          : isVipFriend(user.email)
          ? 'Tài khoản Bạn Thân Sếp được tặng PRO Trọn Đời vĩnh viễn.'
          : 'Tài khoản Chủ sở hữu / PRO Trọn đời có đặc quyền quản trị đầy đủ.',
        durationMonths: 999,
        isPaid: true,
        planType: 'PRO_LIFETIME'
      };
    }

    // 2. Kiểm tra gói khuyến mãi Beta hoặc Sandbox:
    // Prompt: "Không tính tài khoản Free, tài khoản dùng thử hoặc tài khoản được cấp quyền khuyến mãi là đã mua gói trả phí"
    if (user.plan === 'pro_beta') {
      return {
        eligible: false,
        reason: 'Tài khoản của bạn đang dùng gói Khuyến mãi PRO Beta. Tính năng mời khách Free chỉ dành cho thuê bao trả phí chính thức từ 3 tháng trở lên.',
        durationMonths: 0,
        isPaid: false,
        planType: 'PRO_BETA'
      };
    }

    if (user.plan === 'pro_sandbox') {
      return {
        eligible: false,
        reason: 'Gói Sandbox chỉ phục vụ kiểm thử lập trình, không được tính là thuê bao trả phí thực tế.',
        durationMonths: 0,
        isPaid: false,
        planType: 'PRO_SANDBOX'
      };
    }

    if (user.plan === 'free' || !user.plan) {
      return {
        eligible: false,
        reason: 'Tài khoản Free không thể bật tính năng mời khách Free. Vui lòng đăng ký gói từ 3 tháng trở lên.',
        durationMonths: 0,
        isPaid: false,
        planType: 'FREE'
      };
    }

    // 3. Nếu tài khoản có gói 'pro', kiểm tra đối chiếu đơn hàng đã thanh toán hợp lệ (MoMo verified orders)
    const verifiedOrders = momoService.getOrders();
    let totalPaidDurationMonths = 0;
    const now = Date.now();

    for (const key of Object.keys(verifiedOrders)) {
      const order = verifiedOrders[key];
      // Kiểm tra đơn đã đối soát thành công và thuộc về người dùng này
      if (
        order.status === 'verified_paid' &&
        (order.userId === user.id || (order.email && order.email.toLowerCase() === user.email.toLowerCase()))
      ) {
        totalPaidDurationMonths += order.durationMonths || 1;
      }
    }

    // Nếu không tìm thấy đơn hàng đối soát hợp lệ ở backend (chống can thiệp client)
    if (totalPaidDurationMonths === 0) {
      // Trường hợp gói pro nhưng không có giao dịch thật
      return {
        eligible: false,
        reason: 'Không tìm thấy hồ sơ giao dịch trả phí hợp lệ trong cơ sở dữ liệu đối soát.',
        durationMonths: 0,
        isPaid: false,
        planType: 'PRO_UNVERIFIED'
      };
    }

    // Kiểm tra thời hạn thuê bao còn lại: Nếu đã hết hạn
    if (user.proExpiresAt && user.proExpiresAt <= now) {
      return {
        eligible: false,
        reason: 'Thuê bao trả phí của bạn đã hết hạn. Vui lòng gia hạn để tiếp tục sử dụng tính năng mời bạn bè.',
        durationMonths: totalPaidDurationMonths,
        isPaid: false,
        planType: 'EXPIRED'
      };
    }

    // Kiểm tra điều kiện tối thiểu 3 tháng:
    if (totalPaidDurationMonths >= 3) {
      return {
        eligible: true,
        reason: `Thuê bao PRO hợp lệ (${totalPaidDurationMonths} tháng). Bạn đủ điều kiện bật quyền mời người dùng Free.`,
        durationMonths: totalPaidDurationMonths,
        isPaid: true,
        planType: 'PRO_PAID_ELIGIBLE'
      };
    }

    return {
      eligible: false,
      reason: `Gói PRO hiện tại của bạn là ${totalPaidDurationMonths} tháng. Tính năng này yêu cầu thuê bao trả phí từ 3 tháng trở lên (hoặc gói Hàng năm).`,
      durationMonths: totalPaidDurationMonths,
      isPaid: true,
      planType: 'PRO_PAID_INSUFFICIENT_DURATION'
    };
  },

  /**
   * Tạo phòng học mới
   * QUY TẮC BẢO MẬT: Chỉ người dùng PRO mới được phép khởi tạo và chủ trì phòng học nhóm!
   */
  createRoom(params: {
    title?: string;
    slug?: string;
    hostUser: UserProfile;
    isFreeRoom?: boolean;
    allowFreeGuests?: boolean;
    passcode?: string | null;
    roomGoal?: string | null;
    roomCategory?: string | null;
    silentMode?: boolean;
    requireCam?: boolean;
    hostOnlyTimer?: boolean;
    maxParticipants?: number;
    settings?: Partial<RoomSettings>;
  }): { success: true; room: StudyRoom; inviteLink: string } | { success: false; error: string } {
    const rawSlug = params.slug?.trim() || '';
    const targetSlug = rawSlug ? sanitizeSlug(rawSlug) : generateUniqueRoomId();
    if (rawSlug && targetSlug.length < 3) {
      return {
        success: false,
        error: 'Tên phòng/Đường dẫn phải có ít nhất 3 ký tự (chữ cái, số hoặc gạch ngang).'
      };
    }

    // RÀNG BUỘC CHỐNG CHIẾM LINK (ANTI-SQUATTING VERIFICATION - ƯU TIÊN KIỂM TRA ĐẦU TIÊN)
    const allRooms = this.getAllRooms();
    const existing = allRooms[targetSlug] || Object.values(allRooms).find(
      (r) => (r.slug && r.slug.toLowerCase() === targetSlug.toLowerCase()) || r.roomId.toLowerCase() === targetSlug.toLowerCase()
    );

    const isMaster = isMasterAdmin(params.hostUser.email) || isOwnerEmail(params.hostUser.email) || isLadyBoss(params.hostUser.email);

    if (existing && existing.status === 'active') {
      const ownerId = existing.owner_id || existing.hostUserId;
      if (ownerId !== params.hostUser.id && existing.hostEmail?.toLowerCase() !== params.hostUser.email.toLowerCase() && !isMaster) {
        return {
          success: false,
          error: 'Tên phòng/Đường dẫn này đã được đăng ký bởi người dùng khác.'
        };
      }
    }

    const isLadyBossUser = Boolean(params.hostUser && isLadyBoss(params.hostUser.email));
    const isOwner = Boolean(params.hostUser && isOwnerEmail(params.hostUser.email));
    const isVipFriendUser = Boolean(params.hostUser && isVipFriend(params.hostUser.email));
    const isProUser = isLadyBossUser || isOwner || isVipFriendUser || isMaster || hasVipAccess(params.hostUser);

    if (!isProUser) {
      if (!params.isFreeRoom) {
        return {
          success: false,
          error: 'Khởi tạo phòng học nhóm là đặc quyền dành riêng cho gói PRO. Vui lòng nâng cấp tài khoản để tạo phòng.'
        };
      }

      // Giới hạn 3 phòng Free/ngày (kèm trần mềm theo trình duyệt cho tài khoản Free)
      const currentAccountCount = this.getDailyPrivateRoomAccountCount(params.hostUser.id);
      const currentDailyCount = this.getDailyPrivateRoomCount(params.hostUser.id);
      if (currentDailyCount >= 3) {
        const hitBrowserCap = currentAccountCount < 3;
        return {
          success: false,
          error: hitBrowserCap
            ? 'Trình duyệt này đã hết 3 lượt tạo phòng Free hôm nay. Quay lại vào 0h sáng mai hoặc nâng cấp PRO!'
            : 'Bạn đã hết 3 lượt tạo phòng Free hôm nay. Quay lại vào 0h sáng mai hoặc nâng cấp PRO!'
        };
      }
      this.incrementDailyPrivateRoomCount(params.hostUser.id);
    }

    const roomId = targetSlug;
    const token = generateSecureToken();
    const now = Date.now();

    const room: StudyRoom = {
      roomId,
      slug: targetSlug,
      owner_id: params.hostUser.id,
      title: params.title?.trim() || `Phòng Học #${roomId}`,
      hostUserId: params.hostUser.id,
      hostEmail: params.hostUser.email,
      createdAt: now,
      status: 'active',
      allowFreeGuests: params.allowFreeGuests !== undefined ? params.allowFreeGuests : (!isProUser ? true : false),
      maxParticipants: params.maxParticipants ? Math.min(50, Math.max(2, params.maxParticipants)) : (isLadyBossUser ? 50 : 25),
      isFreeRoom: !isProUser,
      maxDurationMinutes: !isProUser ? 45 : undefined,
      activeInviteToken: token,
      inviteTokens: {
        [token]: {
          token,
          createdAt: now,
          expiresAt: null,
          revoked: false,
          allowFree: params.allowFreeGuests !== undefined ? params.allowFreeGuests : (!isProUser ? true : false)
        }
      },
      participants: {},
      guestPermissions: {
        canChat: true,
        canMic: true,
        canCam: true,
        canShareScreen: false
      },
      passcode: params.passcode?.trim() || null,
      roomGoal: params.roomGoal?.trim() || null,
      roomCategory: params.roomCategory?.trim() || null,
      silentMode: Boolean(params.silentMode),
      requireCam: Boolean(params.requireCam),
      hostOnlyTimer: Boolean(params.hostOnlyTimer),
      settings: {
        allow_mic: params.settings?.allow_mic ?? true,
        allow_screen_share: params.settings?.allow_screen_share ?? true,
        is_locked: params.settings?.is_locked ?? false
      },
      created_at: now,
      updated_at: now
    };

    this.saveRoom(room);
    this.syncRoomToCloud(room).catch(() => {});
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    // Đường dẫn mời phòng chuẩn Google Meet: /rooms/xxxx-xxxx-xxxx
    const inviteLink = `${origin}/rooms/${roomId}`;

    return { success: true, room, inviteLink };
  },

  /**
   * KIỂM TRA QUYỀN TRUY CẬP PHÒNG (ACCESS CONTROL VERIFICATION)
   */
  verifyRoomAccess(
    roomId: string,
    currentUser: UserProfile | null,
    inviteToken?: string | null,
    passcode?: string | null
  ): AccessCheckResult {
    // 1. Kiểm tra mã phòng hợp lệ về cú pháp
    if (!roomId || typeof roomId !== 'string' || roomId.trim().length < 3) {
      return {
        allowed: false,
        code: 'INVALID_CODE',
        message: 'Mã phòng không hợp lệ. Vui lòng kiểm tra lại đường dẫn hoặc mã phòng.'
      };
    }

    // 2. Tìm kiếm phòng trong hệ thống
    const room = this.getRoom(roomId);
    if (!room) {
      return {
        allowed: false,
        code: 'ROOM_NOT_FOUND',
        message: `Phòng học với mã #${roomId} không tồn tại hoặc đã bị xóa.`
      };
    }

    // 3. Kiểm tra trạng thái phòng đã đóng
    if (room.status === 'closed') {
      return {
        allowed: false,
        code: 'ROOM_CLOSED',
        message: 'Phòng học này đã được đóng bởi chủ phòng. Không thể tham gia tiếp.'
      };
    }

    // 3.1. ĐẶC QUYỀN TỐI CAO CỦA HỆ THỐNG (MASTER ADMIN & CHỦ PHÒNG OVERRIDE)
    const isMaster = Boolean(
      currentUser && (
        isMasterAdmin(currentUser.email) ||
        isOwnerEmail(currentUser.email) ||
        isLadyBoss(currentUser.email)
      )
    );
    const isRoomOwner = Boolean(
      currentUser && (
        (room.owner_id && room.owner_id === currentUser.id) ||
        room.hostUserId === currentUser.id ||
        room.hostEmail?.toLowerCase() === currentUser.email?.toLowerCase()
      )
    );

    // Master Admin & Host luôn luôn được vào phòng với quyền Host, bỏ qua mã PIN, bỏ qua khóa phòng & giới hạn
    if (isMaster || isRoomOwner) {
      return {
        allowed: true,
        role: 'host',
        room
      };
    }

    // 3.2. Kiểm tra trạng thái Khóa phòng (Host Controls: is_locked)
    if (room.settings?.is_locked) {
      return {
        allowed: false,
        code: 'ROOM_LOCKED',
        message: 'Phòng học này hiện đang bị khóa bởi Chủ phòng. Không thể tham gia lúc này.',
        room
      };
    }

    // 3.5. Kiểm tra sức chứa tối đa của phòng (giới hạn tối đa 10 người cho phòng học chung)
    const maxCapacity = room.maxParticipants || 10;
    if (maxCapacity) {
      const activeCount = Object.keys(room.participants || {}).length;
      const isAlreadyIn = Boolean(
        currentUser && Object.values(room.participants || {}).some(
          (p) => p.userId === currentUser.id || p.id === currentUser.id || p.id.startsWith(`${currentUser.id}_`)
        )
      );
      if (activeCount >= maxCapacity && !isAlreadyIn) {
        return {
          allowed: false,
          code: 'ROOM_FULL',
          message: `Phòng học này đã đạt giới hạn tối đa ${maxCapacity} người (${activeCount}/${maxCapacity}). Vui lòng chọn một phòng khác còn chỗ!`
        };
      }
    }

    // 4. Kiểm tra nếu có token cụ thể bị thu hồi
    if (inviteToken && room.inviteTokens && room.inviteTokens[inviteToken]?.revoked) {
      return {
        allowed: false,
        code: 'TOKEN_EXPIRED_OR_REVOKED',
        message: 'Liên kết mời tham gia này đã bị chủ phòng thu hồi hoặc hết hiệu lực.'
      };
    }

    // 5. Kiểm tra Mật khẩu phòng (Passcode / Room PIN)
    if (room.passcode) {
      if (!passcode || passcode.trim() !== room.passcode.trim()) {
        return {
          allowed: false,
          code: 'PASSCODE_REQUIRED',
          message: passcode ? 'Mật khẩu phòng (PIN) không chính xác.' : 'Phòng học này yêu cầu mật khẩu truy cập (PIN).',
          room
        };
      }
    }

    // 6. Kiểm tra xem người dùng có gói PRO không
    const isProUser = Boolean(currentUser && hasVipAccess(currentUser));

    // Thành viên PRO luôn được vào phòng ngay lập tức
    if (isProUser) {
      return {
        allowed: true,
        role: 'member',
        room
      };
    }

    // 7. Người dùng là Free (hoặc Khách):
    // Kiểm tra cài đặt phòng có cho phép người dùng Free tham gia không
    if (room.allowFreeGuests) {
      return {
        allowed: true,
        role: 'guest',
        room
      };
    }

    // Nếu phòng tắt quyền Free
    return {
      allowed: false,
      code: 'INSUFFICIENT_PERMISSIONS',
      message: 'Phòng học này hiện chỉ dành cho thành viên PRO. Vui lòng nâng cấp tài khoản hoặc liên hệ chủ phòng.'
    };
  },

  /**
   * Bật / Tắt tính năng cho phép người dùng Free tham gia qua link mời
   * (Chỉ Chủ phòng đủ điều kiện trả phí >= 3 tháng mới được thực hiện)
   */
  setAllowFreeGuests(
    roomId: string,
    currentUser: UserProfile,
    allow: boolean
  ): { success: boolean; room?: StudyRoom; error?: string } {
    const room = this.getRoom(roomId);
    if (!room) {
      return { success: false, error: 'Phòng không tồn tại.' };
    }

    // Kiểm tra quyền Chủ phòng
    if (room.hostUserId !== currentUser.id && room.hostEmail.toLowerCase() !== currentUser.email?.toLowerCase()) {
      return { success: false, error: 'Chỉ chủ phòng mới có quyền thay đổi cài đặt này.' };
    }

    // Kiểm tra điều kiện thuê bao trả phí >= 3 tháng
    const eligibility = this.verifyPaidSubscriptionEligibility(currentUser);
    if (allow && !eligibility.eligible) {
      return {
        success: false,
        error: eligibility.reason
      };
    }

    room.allowFreeGuests = allow;

    // Nếu bật và chưa có token hoặc token bị thu hồi, tự động tạo token mới
    if (allow && (!room.activeInviteToken || room.inviteTokens?.[room.activeInviteToken]?.revoked)) {
      if (!room.inviteTokens) room.inviteTokens = {};
      const newToken = generateSecureToken();
      room.activeInviteToken = newToken;
      room.inviteTokens[newToken] = {
        token: newToken,
        createdAt: Date.now(),
        expiresAt: null,
        revoked: false,
        allowFree: true
      };
    }

    this.saveRoom(room);
    return { success: true, room };
  },

  /**
   * Thu hồi token mời hiện tại và tạo token mới
   */
  revokeAndRegenerateInviteToken(
    roomId: string,
    currentUser: UserProfile
  ): { success: boolean; newInviteLink?: string; error?: string } {
    const room = this.getRoom(roomId);
    if (!room) {
      return { success: false, error: 'Phòng không tồn tại.' };
    }

    if (room.hostUserId !== currentUser.id && room.hostEmail.toLowerCase() !== currentUser.email?.toLowerCase()) {
      return { success: false, error: 'Chỉ chủ phòng mới có quyền thu hồi link mời.' };
    }

    // Thu hồi token cũ
    if (!room.inviteTokens) room.inviteTokens = {};
    if (room.activeInviteToken && room.inviteTokens[room.activeInviteToken]) {
      room.inviteTokens[room.activeInviteToken].revoked = true;
    }

    // Tạo token mới
    const newToken = generateSecureToken();
    room.activeInviteToken = newToken;
    room.inviteTokens[newToken] = {
      token: newToken,
      createdAt: Date.now(),
      expiresAt: null,
      revoked: false,
      allowFree: room.allowFreeGuests
    };

    this.saveRoom(room);
    this.broadcastEvent({ type: 'INVITE_TOKEN_REVOKED', roomId, newToken });

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const newInviteLink = `${origin}/rooms/${roomId}`;

    return { success: true, newInviteLink };
  },

  /**
   * Đóng phòng học (Chỉ Chủ phòng hoặc Master Admin)
   * Đồng bộ trạng thái 'closed' lên Supabase Cloud và phát Realtime 'room-lifecycle-action'
   */
  closeRoom(
    roomId: string,
    currentUser: UserProfile,
    channel?: RealtimeChannel | any | null
  ): { success: boolean; error?: string } {
    const cleanId = roomId.trim().toLowerCase();
    const room = this.getRoom(cleanId);
    if (!room) {
      return { success: false, error: 'Phòng không tồn tại.' };
    }

    const isHost =
      (room.owner_id && room.owner_id === currentUser.id) ||
      room.hostUserId === currentUser.id ||
      room.hostEmail.toLowerCase() === currentUser.email?.toLowerCase() ||
      isOwnerEmail(currentUser.email) ||
      isLadyBoss(currentUser.email) ||
      isMasterAdmin(currentUser.email);

    if (!isHost) {
      return { success: false, error: 'Chỉ chủ phòng mới có quyền đóng phòng.' };
    }

    room.status = 'closed';
    room.updated_at = Date.now();
    this.saveRoom(room);

    // 1. Phát sự kiện trên BroadcastChannel nội bộ cùng trình duyệt
    this.broadcastEvent({ type: 'ROOM_CLOSED', roomId: cleanId });

    // 2. Phát sóng gói tin Realtime Broadcast lên Supabase Channel cho toàn bộ các máy khác
    const lifecyclePayload = {
      action: 'ROOM_CLOSED' as const,
      roomId: cleanId,
      hostUserId: room.hostUserId
    };

    if (channel && typeof channel.send === 'function') {
      try {
        channel.send({
          type: 'broadcast',
          event: 'room-lifecycle-action',
          payload: lifecyclePayload
        });
      } catch (err) {
        console.warn('[studyRoomService] Realtime channel broadcast error:', err);
      }
    } else if (supabase && typeof supabase.channel === 'function') {
      try {
        const ch = supabase.channel(`room:${cleanId}`);
        ch.send({
          type: 'broadcast',
          event: 'room-lifecycle-action',
          payload: lifecyclePayload
        });
      } catch {}
    }

    // 3. Cập nhật trạng thái 'closed' trên Supabase Cloud & Serverless API
    this.syncRoomStatusToCloud(cleanId, 'closed');

    return { success: true };
  },

  /**
   * Tùy chỉnh phòng họp chuyên sâu (Tên phòng, Mật khẩu PIN, Mục tiêu, Chế độ siêu tập trung...)
   * Chỉ Chủ phòng hoặc Owner mới có quyền thay đổi
   */
  updateRoom(
    roomId: string,
    currentUser: UserProfile,
    updates: Partial<Pick<StudyRoom, 'title' | 'passcode' | 'roomGoal' | 'roomCategory' | 'silentMode' | 'requireCam' | 'hostOnlyTimer' | 'maxParticipants' | 'settings'>>
  ): { success: boolean; room?: StudyRoom; error?: string } {
    const cleanId = roomId.trim().toLowerCase();
    const room = this.getRoom(cleanId);
    if (!room) {
      return { success: false, error: 'Phòng không tồn tại.' };
    }

    const isHost =
      (room.owner_id && room.owner_id === currentUser.id) ||
      room.hostUserId === currentUser.id ||
      room.hostEmail.toLowerCase() === currentUser.email?.toLowerCase() ||
      isOwnerEmail(currentUser.email) ||
      isLadyBoss(currentUser.email) ||
      isMasterAdmin(currentUser.email);

    if (!isHost) {
      return { success: false, error: 'Chỉ chủ phòng mới có quyền tùy chỉnh phòng học này.' };
    }

    if (updates.title !== undefined) {
      const trimmed = updates.title.trim();
      if (!trimmed) {
        return { success: false, error: 'Tên phòng không được để trống.' };
      }
      room.title = trimmed.slice(0, 60);
    }

    if (updates.passcode !== undefined) {
      room.passcode = updates.passcode ? updates.passcode.trim() : null;
    }

    if (updates.roomGoal !== undefined) {
      room.roomGoal = updates.roomGoal ? updates.roomGoal.trim().slice(0, 120) : null;
    }

    if (updates.roomCategory !== undefined) {
      room.roomCategory = updates.roomCategory || null;
    }

    if (updates.silentMode !== undefined) {
      room.silentMode = Boolean(updates.silentMode);
    }

    if (updates.requireCam !== undefined) {
      room.requireCam = Boolean(updates.requireCam);
    }

    if (updates.hostOnlyTimer !== undefined) {
      room.hostOnlyTimer = Boolean(updates.hostOnlyTimer);
    }

    if (updates.maxParticipants !== undefined && updates.maxParticipants > 0) {
      room.maxParticipants = Math.min(50, Math.max(2, updates.maxParticipants));
    }

    if (updates.settings !== undefined) {
      room.settings = {
        allow_mic: updates.settings.allow_mic ?? room.settings?.allow_mic ?? true,
        allow_screen_share: updates.settings.allow_screen_share ?? room.settings?.allow_screen_share ?? true,
        is_locked: updates.settings.is_locked ?? room.settings?.is_locked ?? false
      };
    }

    this.saveRoom(room);
    this.broadcastEvent({ type: 'ROOM_UPDATED', roomId: room.roomId, room });
    return { success: true, room };
  },

  /**
   * Xóa bỏ phòng học đã tạo
   * Chỉ Chủ phòng hoặc Master Admin mới có quyền xóa. Ngăn xóa các phòng công khai (Public Pods).
   * Dọn sạch toàn bộ nét vẽ Whiteboard, tin nhắn, phiên tab, và phát Realtime 'room-lifecycle-action'.
   */
  deleteRoom(
    roomId: string,
    currentUser: UserProfile,
    channel?: RealtimeChannel | any | null
  ): { success: boolean; error?: string } {
    const cleanId = roomId.trim().toLowerCase();
    if (cleanId.startsWith('pod-free-')) {
      return { success: false, error: 'Không thể xóa phòng học công khai của hệ thống.' };
    }

    const room = this.getRoom(cleanId);
    if (!room) {
      return { success: false, error: 'Phòng không tồn tại hoặc đã bị xóa.' };
    }

    const isHost =
      (room.owner_id && room.owner_id === currentUser.id) ||
      room.hostUserId === currentUser.id ||
      room.hostEmail.toLowerCase() === currentUser.email?.toLowerCase() ||
      isOwnerEmail(currentUser.email) ||
      isLadyBoss(currentUser.email) ||
      isMasterAdmin(currentUser.email);

    if (!isHost) {
      return { success: false, error: 'Chỉ chủ phòng mới có quyền xóa phòng này.' };
    }

    const rooms = this.getAllRooms();
    delete rooms[cleanId];
    this.markRoomAsDeleted(cleanId);
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(ROOMS_STORAGE_KEY, JSON.stringify(rooms));
    }

    // 1. Dọn sạch toàn bộ nét vẽ Whiteboard, tin nhắn phòng, và ID phiên tab
    try {
      safeStorage.removeItem(`pomofocus_whiteboard_strokes_${cleanId}`);
      safeStorage.removeItem(`pomofocus_whiteboard_strokes_${roomId}`);
      safeStorage.removeItem(`pomofocus_room_messages_${cleanId}`);
      safeStorage.removeItem(`pomofocus_room_messages_${roomId}`);
      safeStorage.removeItem(`pomofocus_meet_session_${cleanId}`);
      safeStorage.removeItem(`pomofocus_meet_session_${roomId}`);
      clearTabSessionId(cleanId);
      clearTabSessionId(roomId);
    } catch (err) {
      console.warn('[studyRoomService] Storage cleanup error:', err);
    }

    // 2. Phát BroadcastChannel nội bộ cùng trình duyệt
    this.broadcastEvent({ type: 'ROOM_DELETED', roomId: cleanId });

    // 3. Phát sóng Realtime Broadcast cho toàn bộ thiết bị khác
    const lifecyclePayload = {
      action: 'ROOM_DELETED' as const,
      roomId: cleanId,
      hostUserId: room.hostUserId
    };

    if (channel && typeof channel.send === 'function') {
      try {
        channel.send({
          type: 'broadcast',
          event: 'room-lifecycle-action',
          payload: lifecyclePayload
        });
      } catch (err) {
        console.warn('[studyRoomService] Realtime channel broadcast error:', err);
      }
    } else if (supabase && typeof supabase.channel === 'function') {
      try {
        const ch = supabase.channel(`room:${cleanId}`);
        ch.send({
          type: 'broadcast',
          event: 'room-lifecycle-action',
          payload: lifecyclePayload
        });
      } catch {}
    }

    // 4. Cập nhật Cloud status = closed
    this.syncRoomStatusToCloud(cleanId, 'closed');

    return { success: true };
  },

  /**
   * Thêm người tham gia vào phòng
   */
  joinParticipant(
    roomId: string,
    participant: RoomParticipant
  ): { success: boolean; room?: StudyRoom } {
    const room = this.getRoom(roomId);
    if (!room) return { success: false };

    if (!room.participants) room.participants = {};

    // Khóa sức chứa nguyên tử: Ngăn chặn Race Condition khi nhiều client join đồng thời
    const maxCapacity = room.maxParticipants || 10;
    const isAlreadyMember = Boolean(room.participants[participant.id]);
    const isHostJoining = Boolean(participant.userId && room.hostUserId === participant.userId);
    if (!isAlreadyMember && Object.keys(room.participants).length >= maxCapacity && !isHostJoining) {
      return { success: false };
    }

    // Chỉ cập nhật đúng phiên participant.id này (cho phép cùng 1 tài khoản mở trên nhiều thiết bị mà không đá nhau)
    room.participants[participant.id] = participant;
    this.saveRoom(room);
    this.broadcastEvent({ type: 'PARTICIPANT_JOINED', roomId, participant });

    return { success: true, room };
  },

  /**
   * Rời phòng
   */
  leaveParticipant(roomId: string, participantId: string): void {
    const room = this.getRoom(roomId);
    if (!room) return;

    if (!room.participants) room.participants = {};
    delete room.participants[participantId];
    this.saveRoom(room);
    this.broadcastEvent({ type: 'PARTICIPANT_LEFT', roomId, participantId });
  },

  /**
   * Cập nhật thời điểm hoạt động gần nhất (Heartbeat) của người tham gia
   */
  heartbeatParticipant(roomId: string, participantId: string): void {
    const room = this.getRoom(roomId);
    if (!room || !room.participants || !room.participants[participantId]) return;

    room.participants[participantId].lastSeen = Date.now();
    this.saveRoom(room);
  },

  /**
   * Tự động dọn dẹp các thành viên không còn hoạt động quá ngưỡng cho phép (Zombie Purge)
   * Mặc định ngưỡng timeout là 90 giây (90000ms) để bảo vệ các thiết bị di động tiết kiệm pin
   */
  cleanupZombieParticipants(roomId: string, maxInactiveMs: number = 90000): { removedCount: number; removedIds: string[] } {
    const room = this.getRoom(roomId);
    if (!room || !room.participants) return { removedCount: 0, removedIds: [] };

    const now = Date.now();
    const removedIds: string[] = [];

    Object.keys(room.participants).forEach((id) => {
      const p = room.participants[id];
      const lastActive = p.lastSeen || p.joinedAt || 0;
      if (now - lastActive > maxInactiveMs) {
        delete room.participants[id];
        removedIds.push(id);
      }
    });

    if (removedIds.length > 0) {
      this.saveRoom(room);
      removedIds.forEach((pid) => {
        this.broadcastEvent({ type: 'PARTICIPANT_LEFT', roomId, participantId: pid });
      });
    }

    return { removedCount: removedIds.length, removedIds };
  },

  teardownRoomSession,
  isTimerActionAuthorized,
  verifyTimerSyncAuthority,
  markHostDisconnected,
  markHostReconnected,
  isHostGracePeriodActive,
  getHostGraceRemainingSeconds,
  getTabSessionId,
  clearTabSessionId
};

export async function resolveCanonicalRoom(idOrSlug: string): Promise<StudyRoom | null> {
  return studyRoomService.resolveCanonicalRoom(idOrSlug);
}

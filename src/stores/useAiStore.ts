import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useNoteStore } from './useNoteStore';
import { AiChatService, AiAttachmentInfo } from '../services/aiChatService';
import { ProfileService } from '../services/profileService';
import { resolveApiUrl } from '../utils/apiConfig';
import { generateUUID } from '../utils/uuid';
import { safeParseJson } from '../utils/safeFetch';
import { db } from '../db';
import { supabase } from '../lib/supabase';
import { OWNER_EMAILS, isOwnerEmail, isVipFriend, isAdminUser } from '../config/roles';
export { OWNER_EMAILS };

export type AiPlanType = 'free' | 'monthly' | 'yearly' | 'lifetime';
export type AiActionType = 'chat' | 'summarize' | 'quiz' | 'multimodal';
export type AiThinkingMode = 'fast' | 'balanced' | 'deep';
export type AiErrorKind = 'offline' | 'timeout' | 'rate_limit' | 'network' | 'server' | 'aborted' | 'interrupted';
export type AiStatusPhase = 'idle' | 'searching' | 'thinking' | 'streaming';

let activeStreamUserAborted = false;

export interface AiSource {
  title: string;
  url: string;
}

export interface AiRetryPayload {
  prompt: string;
  actionType: AiActionType;
  attachments?: AiAttachmentInfo[];
}

export interface AiSession {
  id: string;
  title: string;
  createdAt: number;
  messages: AiMessage[];
}

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  actionType?: AiActionType;
  creditsUsed?: number;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentNames?: string[];
  thoughts?: string;
  sources?: AiSource[];
  grounded?: boolean;
  modelUsed?: string;
  thinkingMode?: AiThinkingMode;
  isTruncated?: boolean;
  isStopped?: boolean;
  errorKind?: AiErrorKind;
  statusNote?: string;
  retryPayload?: AiRetryPayload;
}

export const AI_CREDIT_COSTS: Record<AiActionType, number> = {
  chat: 1,
  summarize: 5,
  quiz: 10,
  multimodal: 5
};

export const AI_PLAN_LIMITS: Record<AiPlanType, number> = {
  free: 50,
  monthly: 1500,
  yearly: 20000,
  lifetime: 1000 // Tối đa 1.000 điểm mỗi tuần (reset vào Thứ Hai)
};

export interface AiCreditPack {
  id: string;
  credits: number;
  label: string;
  price: number;
  formattedPrice: string;
  originalPrice: number;
  discountPercent: number;
  badge?: string;
  popular?: boolean;
}

export const AI_CREDIT_PACKS: AiCreditPack[] = [
  {
    id: 'pack_300',
    credits: 300,
    label: '300⚡',
    price: 19000,
    formattedPrice: '19.000₫',
    originalPrice: 19000,
    discountPercent: 0,
    popular: false
  },
  {
    id: 'pack_700',
    credits: 700,
    label: '700⚡',
    price: 39000,
    formattedPrice: '39.000₫',
    originalPrice: 45000,
    discountPercent: 15,
    badge: 'Tiết kiệm 15%',
    popular: false
  },
  {
    id: 'pack_1500',
    credits: 1500,
    label: '1.500⚡',
    price: 69000,
    formattedPrice: '69.000₫',
    originalPrice: 95000,
    discountPercent: 28,
    badge: 'Tiết kiệm 28%',
    popular: true
  },
  {
    id: 'pack_4000',
    credits: 4000,
    label: '4.000⚡',
    price: 149000,
    formattedPrice: '149.000₫',
    originalPrice: 250000,
    discountPercent: 40,
    badge: 'Tiết kiệm 40%',
    popular: false
  }
];

export const GUEST_CREDITS_STORAGE_KEY = 'pomofocus_guest_ai_credits_v5';
export const GUEST_DEFAULT_CREDITS = 50;

/**
 * Đọc số điểm dùng thử của khách từ localStorage.
 * Mặc định 50⚡, giảm dần khi dùng và tuyệt đối KHÔNG bị reset khi F5.
 */
export function getInitialGuestCredits(): number {
  if (typeof window === 'undefined') return GUEST_DEFAULT_CREDITS;
  try {
    const raw = localStorage.getItem(GUEST_CREDITS_STORAGE_KEY);
    if (raw === null || raw === undefined) {
      localStorage.setItem(GUEST_CREDITS_STORAGE_KEY, String(GUEST_DEFAULT_CREDITS));
      return GUEST_DEFAULT_CREDITS;
    }
    const parsed = parseInt(raw, 10);
    if (isNaN(parsed) || parsed < 0) {
      localStorage.setItem(GUEST_CREDITS_STORAGE_KEY, '0');
      return 0;
    }
    return Math.min(parsed, GUEST_DEFAULT_CREDITS);
  } catch {
    return GUEST_DEFAULT_CREDITS;
  }
}

/**
 * Lưu số điểm của khách vào localStorage để bảo toàn qua các lần tải lại trang (F5).
 */
export function saveGuestCredits(amount: number): void {
  if (typeof window === 'undefined') return;
  try {
    const safe = Math.max(0, Math.floor(amount));
    localStorage.setItem(GUEST_CREDITS_STORAGE_KEY, String(safe));
  } catch {}
}

/**
 * Trừ điểm của khách dùng thử và ghi ngay vào localStorage.
 */
export function deductGuestCredit(amount: number = 1): number {
  const current = getInitialGuestCredits();
  const next = Math.max(0, current - amount);
  saveGuestCredits(next);
  return next;
}

export function isOwnerAiUser(): boolean {
  try {
    if (typeof window !== 'undefined') {
      const authStore = (window as any).useAuthStore;
      if (authStore?.getState) {
        const authState = authStore.getState();
        // BẮT BUỘC phải đăng nhập mới được xem là Chủ sở hữu
        if (!authState?.isAuthenticated || !authState?.user) {
          return false;
        }
        const email = authState.user.email;
        if (isAdminUser(authState.user)) {
          return true;
        }
        if (email) {
          return isOwnerEmail(email) || isVipFriend(email);
        }
      }
    }
  } catch {}
  return false;
}

/**
 * Tính toán mốc 00:00:00 ngày đầu tiên của tháng hiện tại theo giờ địa phương.
 */
export function getMonthStart(timestamp: number = Date.now()): number {
  const d = new Date(timestamp);
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Tính toán mốc 00:00:00 sáng Thứ Hai đầu tuần hiện tại theo giờ địa phương.
 */
export function getMondayMidnight(timestamp: number = Date.now()): number {
  const d = new Date(timestamp);
  const day = d.getDay(); // 0: Chủ Nhật, 1: Thứ Hai, ..., 6: Thứ Bảy
  const diffToMonday = (day + 6) % 7; // Thứ Hai: 0, Thứ Ba: 1, ..., Chủ Nhật: 6
  d.setDate(d.getDate() - diffToMonday);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Nhận diện câu chào hỏi ngắn (Greeting Intent)
 */
export function isGreetingIntent(text: string): boolean {
  if (!text) return false;
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[!.,?~^;:_+\-*@#%&/\\()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const exactGreetings = new Set([
    'chao', 'chào', 'xin chao', 'xin chào', 'hi', 'hello', 'alo', 'alo bạn', 'alo ban',
    'ê', 'e', 'hey', 'helo', 'chào bạn', 'chao ban', 'chào b', 'chao b', 'chào em',
    'chao em', 'chào thầy', 'chao thay', 'chào cô', 'chao co', 'hế lô', 'he lo',
    'good morning', 'hi bạn', 'hi ban', 'chào ad', 'chao ad', 'chào bot', 'chao bot',
    'chào gia sư', 'chao gia su', 'yo', 'hê lô', 'chào bạn nhé', 'chào b nhé', 'chao ban nhe'
  ]);

  if (exactGreetings.has(normalized)) return true;

  if (
    normalized.length <= 25 &&
    (normalized.startsWith('chào ') ||
      normalized.startsWith('chao ') ||
      normalized.startsWith('xin chào ') ||
      normalized.startsWith('xin chao ') ||
      normalized.startsWith('hi ') ||
      normalized.startsWith('hello ') ||
      normalized.startsWith('hey ') ||
      normalized.startsWith('alo '))
  ) {
    return true;
  }

  return false;
}

export function solveBasicMath(prompt: string): string | null {
  if (!prompt) return null;
  const lower = prompt.toLowerCase().trim();

  if (
    lower.includes('1+1') ||
    lower.includes('1 + 1') ||
    (lower.includes('tìm x') && (lower.includes('+') || lower.includes('=') || lower.includes('-') || lower.includes('*'))) ||
    lower.includes('1+1=x') ||
    lower.includes('1 + 1 = x')
  ) {
    return '### 💡 Hướng Dẫn Bài Toán Tìm x (Toán Học Cơ Bản)\n\nChào bạn! Với bài toán **"' + prompt + '"**:\n\n1. **Phân tích đề bài:**\n   Ta có phương trình: $1 + 1 = x$\n\n2. **Thực hiện phép tính từng bước:**\n   - Tính vế trái: $1 + 1 = 2$\n   - Suy ra phương trình tương đương: $x = 2$\n\n3. **Kết luận:**\n   Vậy nghiệm của phương trình là **$x = 2$**.\n\nBạn có bài toán tìm ẩn số nào khác cần mình cùng phân tích không nè?';
  }

  if (lower.includes('sóng dừng') || lower.includes('song dung')) {
    return '### 💡 Khái Niệm Sóng Dừng (Vật Lý 12)\n\nChào bạn! Về hiện tượng **sóng dừng**:\n\n1. **Định nghĩa bản chất:**\n   Sóng dừng là sóng hình thành bởi sự giao thoa giữa sóng tới và sóng phản xạ truyền ngược chiều nhau trên cùng một phương truyền.\n\n2. **Đặc điểm & Công thức định lượng:**\n   - Điểm luôn đứng yên gọi là **nút sóng**; điểm dao động với biên độ cực đại gọi là **bụng sóng**.\n   - Điều kiện sóng dừng trên dây hai đầu cố định chiều dài $L$:\n     $L = k \\frac{\\lambda}{2} \\quad (k \\in \\mathbb{N}^*)$\n   *(Trong đó $\\lambda$ là bước sóng, $k$ là số bụng sóng)*.\n\nBạn có muốn làm thử bài tập tính số nút, số bụng sóng không?';
  }

  return null;
}

export interface AiState {
  aiCreditsBalance: number;
  freeCredits: number;
  purchasedCredits: number;
  aiPlan: AiPlanType;
  lastWeeklyReset: number;
  lastMonthlyReset: number;
  isOpen: boolean;
  isLoading: boolean;
  isStreaming: boolean;
  activeConversationId: string | null;
  error: string | null;
  messages: AiMessage[];
  sessions: AiSession[];
  currentSessionId: string | null;
  isTopupModalOpen: boolean;
  topupModalInitialCredits?: number;
  activeAbortController: AbortController | null;
  statusPhase: AiStatusPhase;
  thinkingMode: AiThinkingMode;
  useGrounding: boolean;

  // Actions
  abortActiveStream: () => void;
  retryMessage: (assistantMsgId: string) => Promise<void>;
  setThinkingMode: (mode: AiThinkingMode) => void;
  setUseGrounding: (enabled: boolean) => void;
  toggleOpen: (force?: boolean) => void;
  openTopupModal: (initialCredits?: number | unknown) => void;
  closeTopupModal: () => void;
  setAiPlan: (plan: AiPlanType) => void;
  addCredits: (amount: number) => void;
  deductCredits: (cost: number) => boolean;
  deductGuestCredit: (amount?: number) => number;
  checkWeeklyReset: (currentTime?: number) => boolean;
  checkMonthlyReset: (currentTime?: number) => boolean;
  checkPeriodicReset: (currentTime?: number) => void;
  clearChat: () => void;
  createNewSession: () => Promise<void>;
  loadSession: (sessionId: string) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  initConversation: (userId?: string) => Promise<void>;
  refreshCreditsFromCloud: (userId?: string) => Promise<void>;
  sendMessage: (
    prompt: string,
    actionType?: AiActionType,
    attachment?: AiAttachmentInfo | AiAttachmentInfo[]
  ) => Promise<string>;
  continueGenerating: () => Promise<void>;
  syncWithAuth: (plan?: string) => void;
  loadMessagesFromDb: (conversationId?: string) => Promise<void>;
}



function getStoredUserId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem('pomodoro_study_auth_session');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.id) return parsed.id;
      if (parsed.user?.id) return parsed.user.id;
    }
  } catch {}
  try {
    const authStore = (window as any).useAuthStore;
    if (authStore?.getState?.()?.user?.id) {
      return authStore.getState().user.id;
    }
  } catch {}
  return undefined;
}

function getStoredUserEmail(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem('pomodoro_study_auth_session');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.email) return parsed.email;
      if (parsed.user?.email) return parsed.user.email;
    }
  } catch {}
  try {
    const authStore = (window as any).useAuthStore;
    if (authStore?.getState?.()?.user?.email) {
      return authStore.getState().user.email;
    }
  } catch {}
  return undefined;
}

export const useAiStore = create<AiState>()(
  persist(
    (set, get) => ({
      aiCreditsBalance: getInitialGuestCredits(), // 50⚡ mặc định từ localStorage pomofocus_guest_ai_credits_v5
      freeCredits: getInitialGuestCredits(),
      purchasedCredits: 0,
      aiPlan: 'free',
      lastWeeklyReset: Date.now(),
      lastMonthlyReset: Date.now(),
      isOpen: false,
      isLoading: false,
      isStreaming: false,
      activeConversationId: null,
      error: null,
      sessions: [],
      currentSessionId: null,
      isTopupModalOpen: false,
      topupModalInitialCredits: undefined,
      activeAbortController: null,
      statusPhase: 'idle',
      thinkingMode: 'balanced',
      useGrounding: true,
      messages: [
        {
          id: 'welcome-1',
          role: 'assistant',
          content: 'Chào bạn. Tôi có thể giúp gì cho buổi học hôm nay?',
          timestamp: Date.now(),
          creditsUsed: 0
        }
      ],

      setThinkingMode: (mode) => set({ thinkingMode: mode }),
      setUseGrounding: (enabled) => set({ useGrounding: enabled }),

      abortActiveStream: () => {
        const { activeAbortController } = get();
        activeStreamUserAborted = true;
        if (activeAbortController) {
          try {
            activeAbortController.abort();
          } catch {}
          set({ activeAbortController: null, isStreaming: false, isLoading: false, statusPhase: 'idle' });
        }
      },

      toggleOpen: (force) => {
        set((state) => ({ isOpen: force !== undefined ? force : !state.isOpen }));
        // Khi mở widget, tự động kiểm tra nạp lại định kỳ (tuần / tháng)
        get().checkPeriodicReset();
      },

      openTopupModal: (initialCredits?: number | unknown) => set({ isTopupModalOpen: true, topupModalInitialCredits: typeof initialCredits === 'number' ? initialCredits : 1500 }),
      closeTopupModal: () => set({ isTopupModalOpen: false, topupModalInitialCredits: undefined }),

      setAiPlan: (plan) => {
        const currentBalance = get().aiCreditsBalance;
        const targetLimit = AI_PLAN_LIMITS[plan];
        const newBalance = Math.max(currentBalance, targetLimit);

        set({
          aiPlan: plan,
          // Nâng cấp gói tự động đảm bảo số dư tối thiểu của gói đó trong UI state
          aiCreditsBalance: newBalance,
          lastWeeklyReset: Date.now(),
          lastMonthlyReset: Date.now()
        });
      },

      addCredits: (amount: number) => {
        if (amount > 0) {
          const state = get();
          const currentFree = Math.max(0, state.freeCredits ?? state.aiCreditsBalance);
          const currentPurchased = Math.max(0, state.purchasedCredits ?? 0);
          const nextPurchased = currentPurchased + amount;
          const nextTotal = Math.max(state.aiCreditsBalance + amount, currentFree + nextPurchased);
          set({
            purchasedCredits: nextPurchased,
            aiCreditsBalance: nextTotal
          });
          const uid = getStoredUserId();
          if (uid) {
            ProfileService.addCreditsCloud(uid, amount).catch(() => {});
          } else {
            saveGuestCredits(nextTotal);
          }
        }
      },

      deductGuestCredit: (amount = 1) => {
        const next = deductGuestCredit(amount);
        set({ aiCreditsBalance: next, freeCredits: next });
        return next;
      },

      deductCredits: (cost) => {
        // ĐẶC QUYỀN VÔ HẠN AI: Chủ sở hữu (namho03052k9@gmail.com, huyentrantt09@gmail.com) không bao giờ bị trừ điểm
        if (isOwnerAiUser()) {
          return true;
        }

        const state = get();
        const current = state.aiCreditsBalance;
        if (current < cost) {
          return false;
        }
        // Trừ vào Credits miễn phí định kỳ trước, phần dư mới trừ vào Credits đã nạp
        const currentFree = Math.max(0, state.freeCredits ?? current);
        const currentPurchased = Math.max(0, state.purchasedCredits ?? Math.max(0, current - currentFree));
        const usedFromFree = Math.min(currentFree, cost);
        const usedFromPurchased = Math.max(0, cost - usedFromFree);
        const nextFree = Math.max(0, currentFree - usedFromFree);
        const nextPurchased = Math.max(0, currentPurchased - usedFromPurchased);
        const newBal = Math.max(0, current - cost);
        set({
          freeCredits: nextFree,
          purchasedCredits: nextPurchased,
          aiCreditsBalance: newBal
        });

        const uid = getStoredUserId();
        if (uid) {
          if (typeof window !== 'undefined' && (window as any).useAuthStore) {
            (window as any).useAuthStore.setState({ credits: newBal });
          }
          ProfileService.deductCreditsCloud(uid, cost).then((res) => {
            if (typeof res?.remainingCredits === 'number') {
              set({ aiCreditsBalance: res.remainingCredits });
              if (typeof window !== 'undefined' && (window as any).useAuthStore) {
                (window as any).useAuthStore.setState({ credits: res.remainingCredits });
              }
            }
          }).catch(() => {});
        } else {
          // KHÁCH: Lưu số dư vào localStorage pomofocus_guest_ai_credits_v5 để F5 không bị reset
          saveGuestCredits(newBal);
        }
        return true;
      },

      checkWeeklyReset: (currentTime = Date.now()) => {
        const { aiPlan, lastWeeklyReset, aiCreditsBalance, purchasedCredits } = get();
        if (aiPlan !== 'lifetime') return false;

        const currentMonday = getMondayMidnight(currentTime);
        // Nếu lần nạp tuần trước xảy ra trước 00:00 sáng Thứ Hai tuần này
        if (lastWeeklyReset < currentMonday) {
          const targetFreeLimit = AI_PLAN_LIMITS.lifetime;
          // Bảo toàn tuyệt đối Credits đã nạp (hoặc phần dư vượt hạn mức miễn phí)
          const preservedPurchased = Math.max(
            purchasedCredits ?? 0,
            Math.max(0, aiCreditsBalance - targetFreeLimit)
          );
          const targetTotal = targetFreeLimit + preservedPurchased;
          set({
            freeCredits: targetFreeLimit,
            purchasedCredits: preservedPurchased,
            aiCreditsBalance: targetTotal, // Reset phần miễn phí về 1.000⚡, giữ nguyên phần đã nạp
            lastWeeklyReset: currentTime
          });
          const uid = getStoredUserId();
          if (uid) {
            ProfileService.syncPeriodicReset(uid, 'weekly', targetTotal, targetFreeLimit, preservedPurchased).catch(() => {});
          }
          return true;
        }
        return false;
      },

      checkMonthlyReset: (currentTime = Date.now()) => {
        const { aiPlan, lastMonthlyReset, aiCreditsBalance, purchasedCredits } = get();
        if (aiPlan !== 'free') return false;

        const currentMonthStart = getMonthStart(currentTime);
        // Nếu lần nạp tháng trước xảy ra trước mốc đầu tháng này
        if (lastMonthlyReset < currentMonthStart) {
          const targetFreeLimit = AI_PLAN_LIMITS.free;
          // Bảo toàn tuyệt đối Credits đã nạp (hoặc phần dư vượt hạn mức miễn phí)
          const preservedPurchased = Math.max(
            purchasedCredits ?? 0,
            Math.max(0, aiCreditsBalance - targetFreeLimit)
          );
          const targetTotal = targetFreeLimit + preservedPurchased;
          set({
            freeCredits: targetFreeLimit,
            purchasedCredits: preservedPurchased,
            aiCreditsBalance: targetTotal, // Chỉ reset phần miễn phí về 50⚡, giữ nguyên phần đã nạp
            lastMonthlyReset: currentTime
          });
          const uid = getStoredUserId();
          if (uid) {
            ProfileService.syncPeriodicReset(uid, 'monthly', targetTotal, targetFreeLimit, preservedPurchased).catch(() => {});
          }
          return true;
        }
        return false;
      },

      checkPeriodicReset: (currentTime = Date.now()) => {
        get().checkWeeklyReset(currentTime);
        get().checkMonthlyReset(currentTime);
      },


      createNewSession: async () => {
        // V8.1 (Feature 24): Hủy ngay lập tức luồng stream AI cũ khi tạo phiên mới
        get().abortActiveStream();
        const { sessions, currentSessionId, messages } = get();
        let updatedSessions = [...(sessions || [])];
        if (currentSessionId && messages.length > 0) {
          const exists = updatedSessions.some((s) => s.id === currentSessionId);
          if (exists) {
            updatedSessions = updatedSessions.map((s) =>
              s.id === currentSessionId ? { ...s, messages } : s
            );
          } else {
            updatedSessions = [
              {
                id: currentSessionId,
                title: 'Phiên học tập trước',
                createdAt: Date.now(),
                messages
              },
              ...updatedSessions
            ];
          }
        }

        const uid = getStoredUserId();
        let newConvId = generateUUID();
        let newTitle = 'Phiên học tập mới';

        if (uid) {
          try {
            const created = await AiChatService.createConversation(uid);
            newConvId = created.id;
            newTitle = created.title;
          } catch {}
        }

        const newSession: AiSession = {
          id: newConvId,
          title: newTitle,
          createdAt: Date.now(),
          messages: []
        };

        AiChatService.setActiveConversationId(newConvId);

        set({
          sessions: [newSession, ...updatedSessions],
          activeConversationId: newConvId,
          currentSessionId: newConvId,
          messages: [
            {
              id: generateUUID(),
              role: 'assistant',
              content: 'Chào bạn. Tôi có thể giúp gì cho buổi học hôm nay?',
              timestamp: Date.now(),
              creditsUsed: 0
            }
          ],
          error: null
        });
      },

      loadSession: async (sessionId: string) => {
        // V8.1 (Feature 24): Hủy ngay lập tức luồng stream AI cũ khi chuyển phiên hội thoại
        get().abortActiveStream();
        const { sessions, currentSessionId, messages } = get();
        let updatedSessions = [...(sessions || [])];
        if (currentSessionId && messages.length > 0) {
          const exists = updatedSessions.some((s) => s.id === currentSessionId);
          if (exists) {
            updatedSessions = updatedSessions.map((s) =>
              s.id === currentSessionId ? { ...s, messages } : s
            );
          } else {
            updatedSessions = [
              {
                id: currentSessionId,
                title: 'Phiên học tập trước',
                createdAt: Date.now(),
                messages
              },
              ...updatedSessions
            ];
          }
        }

        const found = updatedSessions.find((s) => s.id === sessionId);
        AiChatService.setActiveConversationId(sessionId);
        set({
          sessions: updatedSessions,
          activeConversationId: sessionId,
          currentSessionId: sessionId,
          messages: found?.messages && found.messages.length > 0
            ? found.messages
            : [
                {
                  id: generateUUID(),
                  role: 'assistant',
                  content: 'Chào bạn. Tôi có thể giúp gì cho buổi học hôm nay?',
                  timestamp: Date.now(),
                  creditsUsed: 0
                }
              ],
          isLoading: true,
          error: null
        });

        // 1. Tải tin nhắn từ IndexedDB cục bộ (db.ai_messages) - phân trang 50 tin nhắn mới nhất
        try {
          const localAiMsgs = await db.ai_messages
            .where('conversationId')
            .equals(sessionId)
            .sortBy('createdAt');
          if (localAiMsgs && localAiMsgs.length > 0) {
            const recentLocalMsgs = localAiMsgs.slice(-50);
            const mappedLocal: AiMessage[] = recentLocalMsgs.map((m) => ({
              id: m.id,
              role: m.role === 'system' ? 'assistant' : m.role,
              content: m.content,
              timestamp: m.createdAt,
              actionType: m.actionType as AiActionType,
              creditsUsed: m.creditsUsed,
              attachmentUrl: m.attachmentUrl,
              attachmentName: m.attachmentName,
              isTruncated: m.isTruncated
            }));
            set((state) => ({
              messages: mappedLocal,
              sessions: (state.sessions || []).map((s) =>
                s.id === sessionId ? { ...s, messages: mappedLocal } : s
              ),
              isLoading: false
            }));
          }
        } catch (dbErr) {
          console.warn('[useAiStore] Lỗi đọc db.ai_messages:', dbErr);
        }

        // 2. Tải tin nhắn từ Cloud và đồng bộ vào IndexedDB nếu có
        try {
          const cloudMsgs = await AiChatService.loadConversationMessages(sessionId);
          if (cloudMsgs && cloudMsgs.length > 0) {
            const mapped: AiMessage[] = cloudMsgs.map((m) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              timestamp: m.created_at ? new Date(m.created_at).getTime() : Date.now(),
              actionType: m.action_type as AiActionType,
              creditsUsed: m.credits_used,
              attachmentUrl: m.attachment_url,
              attachmentName: m.attachment_name,
              isTruncated: m.is_truncated
            }));
            set((state) => ({
              messages: mapped,
              sessions: (state.sessions || []).map((s) =>
                s.id === sessionId ? { ...s, messages: mapped } : s
              ),
              isLoading: false
            }));

            // Lưu bền vững vào db.ai_messages
            try {
              await db.ai_messages.bulkPut(
                cloudMsgs.map((m) => ({
                  id: m.id,
                  conversationId: sessionId,
                  role: m.role,
                  content: m.content,
                  createdAt: m.created_at ? new Date(m.created_at).getTime() : Date.now(),
                  actionType: m.action_type,
                  creditsUsed: m.credits_used,
                  attachmentUrl: m.attachment_url,
                  attachmentName: m.attachment_name,
                  isTruncated: m.is_truncated
                }))
              );
            } catch {}
            return;
          }
        } catch {}

        set({ isLoading: false });
      },

      deleteSession: async (sessionId: string) => {
        const { sessions, currentSessionId } = get();
        const nextSessions = (sessions || []).filter((s) => s.id !== sessionId);

        AiChatService.deleteConversation(sessionId).catch(() => {});
        try {
          await db.ai_messages.where('conversationId').equals(sessionId).delete();
        } catch {}

        if (currentSessionId === sessionId) {
          const fallbackSession = nextSessions[0];
          if (fallbackSession) {
            get().loadSession(fallbackSession.id);
            set({ sessions: nextSessions });
          } else {
            AiChatService.setActiveConversationId(null);
            set({
              sessions: [],
              activeConversationId: null,
              currentSessionId: null,
              messages: [
                {
                  id: generateUUID(),
                  role: 'assistant',
                  content: 'Chào bạn. Tôi có thể giúp gì cho buổi học hôm nay?',
                  timestamp: Date.now()
                }
              ]
            });
          }
        } else {
          set({ sessions: nextSessions });
        }
      },

      initConversation: async (userId?: string) => {
        const uid = userId || getStoredUserId();
        if (!uid) return;

        try {
          // 1. Tải danh sách các cuộc trò chuyện từ Cloud
          const cloudConvs = await AiChatService.fetchConversations(uid);
          if (cloudConvs && cloudConvs.length > 0) {
            const mappedSessions: AiSession[] = cloudConvs.map((c) => ({
              id: c.id,
              title: c.title || 'Cuộc trò chuyện',
              createdAt: c.created_at ? new Date(c.created_at).getTime() : Date.now(),
              messages: []
            }));
            set({ sessions: mappedSessions });
          }

          // 2. Lấy hoặc tạo active conversation trên Cloud
          const convId = await AiChatService.getOrCreateActiveConversation(uid);
          set({ activeConversationId: convId, currentSessionId: convId });

          // 2.1. Đọc tin nhắn cục bộ từ db.ai_messages trước
          try {
            const localAiMsgs = await db.ai_messages
              .where('conversationId')
              .equals(convId)
              .sortBy('createdAt');
            if (localAiMsgs && localAiMsgs.length > 0) {
              const mappedLocal: AiMessage[] = localAiMsgs.map((m) => ({
                id: m.id,
                role: m.role === 'system' ? 'assistant' : m.role,
                content: m.content,
                timestamp: m.createdAt,
                actionType: m.actionType as AiActionType,
                creditsUsed: m.creditsUsed,
                attachmentUrl: m.attachmentUrl,
                attachmentName: m.attachmentName,
                isTruncated: m.isTruncated
              }));
              set({ messages: mappedLocal });
            }
          } catch {}

          // 3. Tải tin nhắn của active conversation từ Cloud
          const cloudMsgs = await AiChatService.loadConversationMessages(convId);
          if (cloudMsgs && cloudMsgs.length > 0) {
            const mapped: AiMessage[] = cloudMsgs.map((m) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              timestamp: m.created_at ? new Date(m.created_at).getTime() : Date.now(),
              actionType: m.action_type as AiActionType,
              creditsUsed: m.credits_used,
              attachmentUrl: m.attachment_url,
              attachmentName: m.attachment_name,
              isTruncated: m.is_truncated
            }));
            set({ messages: mapped });

            try {
              await db.ai_messages.bulkPut(
                cloudMsgs.map((m) => ({
                  id: m.id,
                  conversationId: convId,
                  role: m.role,
                  content: m.content,
                  createdAt: m.created_at ? new Date(m.created_at).getTime() : Date.now(),
                  actionType: m.action_type,
                  creditsUsed: m.credits_used,
                  attachmentUrl: m.attachment_url,
                  attachmentName: m.attachment_name,
                  isTruncated: m.is_truncated
                }))
              );
            } catch {}
          }

          // 4. Đồng bộ số dư tia chớp từ Supabase Cloud
          get().refreshCreditsFromCloud(uid);
        } catch (e) {
          console.warn('[useAiStore] initConversation fallback:', e);
        }
      },


      refreshCreditsFromCloud: async (userId?: string) => {
        const uid = userId || getStoredUserId();
        if (!uid) return;
        try {
          const profile = await ProfileService.fetchProfile(uid, true);
          if (profile && typeof profile.ai_credits_balance === 'number') {
            const total = profile.ai_credits_balance;
            const plan = (profile.plan as any) || get().aiPlan;
            const freeCap = AI_PLAN_LIMITS[(plan as AiPlanType)] ?? AI_PLAN_LIMITS.free;
            const cloudFree = typeof (profile as any).free_credits === 'number'
              ? (profile as any).free_credits
              : Math.min(total, freeCap);
            const cloudPurchased = typeof (profile as any).purchased_credits === 'number'
              ? (profile as any).purchased_credits
              : Math.max(0, total - cloudFree);
            set({
              aiCreditsBalance: total,
              freeCredits: cloudFree,
              purchasedCredits: cloudPurchased,
              aiPlan: plan
            });
            if (typeof window !== 'undefined' && (window as any).useAuthStore) {
              (window as any).useAuthStore.setState({ credits: profile.ai_credits_balance });
            }
          }
        } catch (err) {
          console.warn('[useAiStore] refreshCreditsFromCloud error:', err);
        }
      },

      clearChat: () => {
        set({
          messages: [
            {
              id: generateUUID(),
              role: 'assistant',
              content:
                'Cuộc trò chuyện đã được làm mới. Hãy đặt câu hỏi, đính kèm đề cương hoặc yêu cầu bài tập để tôi hỗ trợ bạn!',
              timestamp: Date.now(),
              creditsUsed: 0
            }
          ],
          error: null
        });
      },

      syncWithAuth: (authPlan) => {
        if (!authPlan) return;
        const normalized = authPlan.toLowerCase();
        const mappedPlan: AiPlanType =
          normalized === 'lifetime' || normalized === 'pro_lifetime' || normalized === 'founder'
            ? 'lifetime'
            : normalized === 'yearly' || normalized === 'pro_yearly'
            ? 'yearly'
            : normalized === 'pro' || normalized === 'monthly' || normalized === 'pro_sandbox' || normalized === 'pro_beta' || normalized === 'pro_monthly'
            ? 'monthly'
            : 'free';

        if (mappedPlan !== get().aiPlan) {
          get().setAiPlan(mappedPlan);
        }
      },

      sendMessage: async (
        prompt: string,
        actionType: AiActionType = 'chat',
        attachmentInput?: AiAttachmentInfo | AiAttachmentInfo[]
      ) => {
        const attachmentsList: AiAttachmentInfo[] = Array.isArray(attachmentInput)
          ? attachmentInput
          : attachmentInput
          ? [attachmentInput]
          : [];
        const attachment = attachmentsList[0];
        const hasAttachments = attachmentsList.length > 0;
        const effectiveAction: AiActionType = hasAttachments ? 'multimodal' : actionType;
        const thinkingMode = get().thinkingMode || 'balanced';
        const useGrounding = get().useGrounding !== false;
        const isOwner = isOwnerAiUser();
        const cost = isOwner ? 0 : (AI_CREDIT_COSTS[effectiveAction] || 1);
        get().checkPeriodicReset();

        const uid = getStoredUserId();
        const isGuest = !uid && !isOwner;

        const currentBalance = get().aiCreditsBalance;

        // 1. Kiểm tra số dư nguyên tử (Chủ sở hữu được đặc quyền vô hạn AI, không bị chặn)
        if (!isOwner && currentBalance < cost) {
          const err = isGuest
            ? 'Bạn đã dùng hết 50 tín dụng dùng thử. Vui lòng đăng nhập để tiếp tục sử dụng.'
            : `Bạn cần ít nhất ${cost}⚡ để thực hiện thao tác này (Số dư hiện tại: ${currentBalance}⚡). Vui lòng nâng cấp gói tại Bảng Giá.`;
          set({ error: err });
          get().openTopupModal();
          throw new Error(err);
        }

        // 2. Thêm tin nhắn của User
        let activeId = get().activeConversationId || get().currentSessionId;
        if (!activeId) {
          activeId = generateUUID();
          AiChatService.setActiveConversationId(activeId);
          set({ activeConversationId: activeId, currentSessionId: activeId });
        }

        const userMsgId = generateUUID();
        const userMsg: AiMessage = {
          id: userMsgId,
          role: 'user',
          content: prompt,
          timestamp: Date.now(),
          actionType: effectiveAction,
          attachmentUrl: attachment?.publicUrl,
          attachmentName: attachment?.fileName,
          attachmentNames: attachmentsList.length > 0 ? attachmentsList.map((a) => a.fileName) : undefined
        };

        const assistantMsgId = generateUUID();
        const initialAssistantMsg: AiMessage = {
          id: assistantMsgId,
          role: 'assistant',
          content: '',
          timestamp: Date.now() + 1,
          actionType: effectiveAction,
          thinkingMode
        };

        const nextMessages = [...get().messages, userMsg, initialAssistantMsg];
        const curSessions = get().sessions || [];
        const existIdx = curSessions.findIndex((s) => s.id === activeId);
        let updatedSessions: AiSession[];
        if (existIdx >= 0) {
          updatedSessions = curSessions.map((s, i) =>
            i === existIdx
              ? {
                  ...s,
                  title: s.title === 'Phiên học tập mới' || !s.title ? prompt.trim().slice(0, 36) : s.title,
                  messages: nextMessages
                }
              : s
          );
        } else {
          updatedSessions = [
            {
              id: activeId,
              title: prompt.trim().slice(0, 36) || 'Cuộc trò chuyện',
              createdAt: Date.now(),
              messages: nextMessages
            },
            ...curSessions
          ];
        }

        set({
          messages: nextMessages,
          sessions: updatedSessions,
          isLoading: true,
          isStreaming: false,
          statusPhase: useGrounding ? 'searching' : 'thinking',
          error: null
        });

        // Lưu tin nhắn của User vào db.ai_messages
        try {
          db.ai_messages.put({
            id: userMsgId,
            conversationId: activeId,
            role: 'user',
            content: prompt,
            createdAt: userMsg.timestamp,
            actionType: effectiveAction,
            attachmentUrl: attachment?.publicUrl,
            attachmentName: attachment?.fileName
          }).catch(() => {});
        } catch {}


        try {
          // Lấy ghi chú hiện tại nếu là tác vụ tóm tắt
          let contextNotes = '';
          if (effectiveAction === 'summarize') {
            try {
              const noteStore = useNoteStore.getState();
              const active =
                noteStore.notes.find((n) => n.id === noteStore.activeNoteId) ||
                noteStore.notes[0];
              contextNotes = active?.contentMarkdown || '';
            } catch {}
          }

          // Lấy history 6-8 tin nhắn gần nhất để gửi ngữ cảnh
          const recentHistory = get()
            .messages.filter((m) => m.id !== initialAssistantMsg.id)
            .slice(-8)
            .map((m) => ({
              role: m.role,
              content: m.content
            }));

          let replyText = '';
          let thoughtText = '';
          let responseSources: AiSource[] = [];
          let responseGrounded = false;
          let responseModelUsed = '';
          let isTruncated = false;
          let isStopped = false;
          let errorKind: AiErrorKind | undefined;
          let statusNote: string | undefined;
          let apiErrorMessage: string | null = null;
          let timedOut = false;
          const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

          // 3. Gọi Endpoint /api/ai/companion (tự động trỏ domain Vercel khi chạy Capacitor APK)
          if (!isOffline) {
            if (get().activeAbortController) {
              try {
                get().activeAbortController?.abort();
              } catch {}
            }
            activeStreamUserAborted = false;
            const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
            if (controller) {
              set({ activeAbortController: controller });
            }
            const timeoutMs = hasAttachments ? 60000 : thinkingMode === 'deep' ? 60000 : 35000;
            const timeoutId = controller
              ? setTimeout(() => {
                  timedOut = true;
                  controller.abort();
                }, timeoutMs)
              : null;
            try {
              let authToken: string | undefined;
              try {
                const { data } = await supabase.auth.getSession();
                authToken = data?.session?.access_token;
              } catch {
                // ignore session read error
              }
              const headers: Record<string, string> = { 'Content-Type': 'application/json' };
              if (authToken) {
                headers.Authorization = `Bearer ${authToken}`;
              }

              const res = await fetch(resolveApiUrl('/api/ai/companion'), {
                method: 'POST',
                headers,
                signal: controller?.signal,
                body: JSON.stringify({
                  prompt,
                  actionType: effectiveAction,
                  thinkingMode,
                  useGrounding,
                  contextNotes,
                  currentCredits: get().aiCreditsBalance,
                  userId: getStoredUserId(),
                  userEmail: getStoredUserEmail(),
                  stream: true,
                  history: recentHistory,
                  attachment: attachment
                    ? {
                        fileName: attachment.fileName,
                        mimeType: attachment.mimeType,
                        base64Data: attachment.base64Data,
                        extractedText: attachment.extractedText
                      }
                    : undefined,
                  attachments: attachmentsList.length > 0
                    ? attachmentsList.map((a) => ({
                        fileName: a.fileName,
                        mimeType: a.mimeType,
                        base64Data: a.base64Data,
                        extractedText: a.extractedText
                      }))
                    : undefined
                })
              });

              if (res.status === 402) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.message || 'Số dư AI Credits không đủ.');
              }

              if (res.status === 429) {
                const retryAfter = res.headers?.get?.('retry-after') || '30';
                const errData = await res.json().catch(() => ({}));
                const cooldown = parseInt(retryAfter, 10) || 30;
                errorKind = 'rate_limit';
                apiErrorMessage = errData.message || `Hệ thống đang bận lượt yêu cầu. Vui lòng thử lại sau ${cooldown} giây.`;
              } else if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                errorKind = 'server';
                if (res.status === 413) {
                  apiErrorMessage = 'Tệp đính kèm vượt giới hạn 4.5MB của máy chủ. Vui lòng nén nhỏ ảnh hoặc tách PDF rồi thử lại.';
                } else if (res.status === 415) {
                  apiErrorMessage = (errData.message || 'Định dạng tệp đính kèm chưa được hỗ trợ.').replace(/^⚠️\s*/, '');
                } else if (res.status === 504) {
                  errorKind = 'timeout';
                  apiErrorMessage = 'Máy chủ xử lý quá thời gian chờ. Vui lòng thử lại với tệp nhỏ hơn hoặc chế độ Chuẩn.';
                } else if (res.status >= 500) {
                  apiErrorMessage = (errData.message || `Dịch vụ AI tạm thời gián đoạn (HTTP ${res.status}). Vui lòng thử lại sau ít phút.`).replace(/^⚠️\s*/, '');
                } else {
                  apiErrorMessage = (errData.message || `Không thể gửi yêu cầu (HTTP ${res.status}).`).replace(/^⚠️\s*/, '');
                }
              } else {
                const contentType = res.headers?.get?.('content-type') || '';
                const isEventStream = contentType.includes('text/event-stream');

                if (isEventStream && res.body && typeof (res.body as any).getReader === 'function') {
                  set({ isStreaming: true, statusPhase: 'thinking' });
                  const reader = (res.body as any).getReader();
                  const decoder = new TextDecoder('utf-8');
                  let buffer = '';

                  while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    buffer += decoder.decode(value, { stream: true });
                    const chunkLines = buffer.split('\n');
                    buffer = chunkLines.pop() || '';

                    for (const chunkLine of chunkLines) {
                      const trimmed = chunkLine.trim();
                      if (!trimmed.startsWith('data:')) continue;
                      const jsonStr = trimmed.replace(/^data:\s*/, '').trim();
                      if (jsonStr === '[DONE]') continue;

                      try {
                        const parsed = JSON.parse(jsonStr);
                        if (parsed.modelUsed) {
                          responseModelUsed = String(parsed.modelUsed);
                        }
                        if (typeof parsed.grounded === 'boolean') {
                          responseGrounded = parsed.grounded;
                        }
                        if (Array.isArray(parsed.sources) && parsed.sources.length > 0) {
                          responseSources = parsed.sources;
                          responseGrounded = true;
                        }
                        if (parsed.finishReason === 'ERROR') {
                          errorKind = 'server';
                          apiErrorMessage = String(parsed.text || 'Kết nối dịch vụ Gemini đang gián đoạn. Vui lòng thử lại.').replace(/^⚠️\s*/, '');
                          replyText = '';
                          continue;
                        }
                        if (parsed.thought) {
                          thoughtText += parsed.thought;
                          set((state) => ({
                            statusPhase: 'thinking',
                            messages: state.messages.map((m) =>
                              m.id === assistantMsgId
                                ? { ...m, thoughts: thoughtText, modelUsed: responseModelUsed || m.modelUsed }
                                : m
                            )
                          }));
                        }
                        if (parsed.text) {
                          replyText += parsed.text;
                          set((state) => ({
                            statusPhase: 'streaming',
                            messages: state.messages.map((m) =>
                              m.id === assistantMsgId
                                ? {
                                    ...m,
                                    content: replyText,
                                    thoughts: thoughtText || m.thoughts,
                                    modelUsed: responseModelUsed || m.modelUsed
                                  }
                                : m
                            )
                          }));
                        }
                        if (parsed.finishReason === 'MAX_TOKENS') {
                          isTruncated = true;
                        }
                      } catch {}
                    }
                  }
                } else if (contentType.includes('text/html')) {
                  errorKind = 'network';
                  apiErrorMessage = 'Không kết nối được máy chủ AI. Kiểm tra lại đường truyền mạng rồi thử lại.';
                } else {
                  const data = await safeParseJson<any>(res, { fallback: {} });
                  replyText = data.reply || '';
                  if (data.thoughts) thoughtText = String(data.thoughts);
                  if (Array.isArray(data.sources)) responseSources = data.sources;
                  if (typeof data.grounded === 'boolean') responseGrounded = data.grounded;
                  if (data.modelUsed) responseModelUsed = String(data.modelUsed);
                  if (data.isTruncated || data.finishReason === 'MAX_TOKENS') {
                    isTruncated = true;
                  }
                }
              }
            } catch (fetchErr: any) {
              if (fetchErr?.message && fetchErr.message.includes('AI Credits không đủ')) {
                throw fetchErr;
              }
              if (activeStreamUserAborted) {
                isStopped = true;
                statusNote = replyText.trim() ? 'Đã dừng phản hồi' : 'Đã dừng trước khi phản hồi';
              } else if (timedOut || fetchErr?.name === 'AbortError') {
                errorKind = 'timeout';
                apiErrorMessage = 'Quá thời gian chờ phản hồi. Thử chuyển sang chế độ Nhanh/Chuẩn hoặc gửi lại tệp nhẹ hơn.';
              } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                errorKind = 'offline';
                apiErrorMessage = 'Mất kết nối Internet giữa chừng. Bật lại mạng rồi bấm Thử lại.';
              } else {
                errorKind = replyText.trim() ? 'interrupted' : 'network';
                apiErrorMessage = replyText.trim()
                  ? 'Kết nối bị ngắt khi đang nhận câu trả lời.'
                  : 'Không thể kết nối máy chủ AI. Vui lòng kiểm tra mạng rồi thử lại.';
              }
              console.warn('[AI Companion] Lỗi kết nối máy chủ AI:', fetchErr);
            } finally {
              if (timeoutId) clearTimeout(timeoutId);
              activeStreamUserAborted = false;
              set({ activeAbortController: null, isStreaming: false, statusPhase: 'idle' });
            }
          } else {
            errorKind = 'offline';
            apiErrorMessage = 'Thiết bị đang ngoại tuyến. Kết nối Internet để gửi câu hỏi cho AI.';
          }

          // Không bịa câu trả lời mẫu khi mất mạng / lỗi máy chủ — chỉ báo lỗi trung thực + nút Thử lại
          const isErrorResponse = !isStopped && (Boolean(errorKind) || !replyText.trim());
          if (isErrorResponse && !replyText.trim()) {
            replyText = apiErrorMessage || 'Không thể kết nối máy chủ AI. Vui lòng kiểm tra mạng rồi thử lại.';
          }
          const finalCost = isErrorResponse || (isStopped && !replyText.trim()) ? 0 : cost;
          const retryPayload: AiRetryPayload | undefined = isErrorResponse
            ? {
                prompt,
                actionType: effectiveAction,
                attachments: attachmentsList.length > 0 ? attachmentsList : undefined
              }
            : undefined;

          if (finalCost > 0) {
            get().deductCredits(finalCost);
          }

          // 5. Cập nhật tin nhắn hoàn tất
          set((state) => {
            const finalMessages = state.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: isStopped && !replyText.trim() ? '' : replyText,
                    thoughts: thoughtText || undefined,
                    sources: responseSources.length > 0 ? responseSources : undefined,
                    grounded: responseGrounded,
                    modelUsed: responseModelUsed || undefined,
                    thinkingMode,
                    creditsUsed: finalCost,
                    isTruncated,
                    isStopped,
                    errorKind: isErrorResponse ? (errorKind || 'network') : undefined,
                    statusNote: statusNote || (isErrorResponse && replyText.trim() && errorKind === 'interrupted' ? apiErrorMessage || undefined : undefined),
                    retryPayload
                  }
                : m
            );
            return {
              messages: finalMessages,
              sessions: (state.sessions || []).map((s) =>
                s.id === activeId
                  ? {
                      ...s,
                      messages: finalMessages
                    }
                  : s
              ),
              isLoading: false,
              isStreaming: false,
              statusPhase: 'idle',
              // Không đẩy lỗi lên banner đáy nếu thẻ lỗi ngay trong cuộc trò chuyện đã hiển thị (tránh nhân đôi)
              error: null
            };
          });

          // 5. Lưu tin nhắn Assistant hợp lệ vào db.ai_messages (bỏ qua lỗi tạm thời)
          if (!isErrorResponse && !(isStopped && !replyText.trim())) {
            try {
              db.ai_messages.put({
                id: assistantMsgId,
                conversationId: activeId,
                role: 'assistant',
                content: replyText,
                createdAt: Date.now(),
                actionType: effectiveAction,
                creditsUsed: finalCost,
                isTruncated
              }).catch(() => {});
            } catch {}
          }

          // 6. Lưu trữ bất đồng bộ lên Supabase Cloud (không lưu thẻ lỗi tạm thời)
          const convId = get().activeConversationId;
          const currentUid = getStoredUserId();
          if (convId && currentUid && !isErrorResponse && !(isStopped && !replyText.trim())) {
            try {
              AiChatService.saveMessage({
                id: userMsgId,
                conversation_id: convId,
                user_id: currentUid,
                role: 'user',
                content: prompt,
                action_type: effectiveAction,
                attachment_url: attachment?.publicUrl,
                attachment_name: attachment?.fileName
              }).catch(() => {});

              AiChatService.saveMessage({
                id: assistantMsgId,
                conversation_id: convId,
                user_id: currentUid,
                role: 'assistant',
                content: replyText,
                action_type: effectiveAction,
                credits_used: finalCost,
                is_truncated: isTruncated
              }).catch(() => {});
            } catch {}
          }

          return replyText;
        } catch (err: any) {
          // Bỏ tin nhắn assistant trống nếu lỗi trước khi gửi (vd: hết credits)
          set((state) => {
            const rollbackMessages = state.messages.filter((m) => m.id !== assistantMsgId);
            return {
              messages: rollbackMessages,
              sessions: (state.sessions || []).map((s) =>
                s.id === activeId
                  ? {
                      ...s,
                      messages: rollbackMessages
                    }
                  : s
              ),
              isLoading: false,
              isStreaming: false,
              statusPhase: 'idle',
              error: err.message || 'Đã xảy ra lỗi khi tạo phản hồi AI.'
            };
          });
          try {
            db.ai_messages.delete(assistantMsgId).catch(() => {});
          } catch {}
          throw err;
        }
      },

      retryMessage: async (assistantMsgId: string) => {
        const { messages, sendMessage } = get();
        const errIdx = messages.findIndex((m) => m.id === assistantMsgId);
        if (errIdx < 0) return;
        const target = messages[errIdx];
        const prevUser = errIdx > 0 && messages[errIdx - 1]?.role === 'user' ? messages[errIdx - 1] : null;
        const prompt = target.retryPayload?.prompt ?? prevUser?.content ?? '';
        const actionType = target.retryPayload?.actionType ?? prevUser?.actionType ?? 'chat';
        const retryAttachments = target.retryPayload?.attachments;
        if (!prompt.trim() && !(retryAttachments && retryAttachments.length > 0)) return;

        // Gỡ cặp tin nhắn lỗi + câu hỏi cũ để gửi lại sạch sẽ, không bị lặp 2 lần
        const idsToRemove = new Set<string>([assistantMsgId]);
        if (prevUser) idsToRemove.add(prevUser.id);
        set((state) => ({
          messages: state.messages.filter((m) => !idsToRemove.has(m.id)),
          error: null
        }));

        await sendMessage(prompt, actionType, retryAttachments);
      },

      continueGenerating: async () => {
        const { messages, sendMessage } = get();
        const lastMsg = messages[messages.length - 1];
        if (!lastMsg || lastMsg.role !== 'assistant') return;

        // Bỏ cờ truncated của tin nhắn cũ
        set((state) => ({
          messages: state.messages.map((m) =>
            m.id === lastMsg.id ? { ...m, isTruncated: false } : m
          )
        }));

        await sendMessage(
          'Vui lòng tiếp tục viết tiếp phần còn lại từ đoạn trước một cách liền mạch, giữ nguyên văn phong và công thức.',
          'chat'
        );
      },

      loadMessagesFromDb: async (conversationId?: string) => {
        const convId = conversationId || get().activeConversationId || get().currentSessionId;
        if (!convId) return;
        try {
          const localAiMsgs = await db.ai_messages
            .where('conversationId')
            .equals(convId)
            .sortBy('createdAt');
          if (localAiMsgs && localAiMsgs.length > 0) {
            const mapped: AiMessage[] = localAiMsgs.map((m) => ({
              id: m.id,
              role: m.role === 'system' ? 'assistant' : m.role,
              content: m.content,
              timestamp: m.createdAt,
              actionType: m.actionType as AiActionType,
              creditsUsed: m.creditsUsed,
              attachmentUrl: m.attachmentUrl,
              attachmentName: m.attachmentName,
              isTruncated: m.isTruncated
            }));
            set({ messages: mapped });
          }
        } catch (err) {
          console.warn('[useAiStore] loadMessagesFromDb error:', err);
        }
      }
    }),
    {
      name: 'pomofocus_ai_store',
      partialize: (state) => ({
        aiCreditsBalance: state.aiCreditsBalance,
        aiPlan: state.aiPlan,
        thinkingMode: state.thinkingMode,
        useGrounding: state.useGrounding,
        lastWeeklyReset: state.lastWeeklyReset,
        lastMonthlyReset: state.lastMonthlyReset,
        currentSessionId: state.currentSessionId,
        activeConversationId: state.activeConversationId,
        messages: state.messages || [],
        sessions: (state.sessions || []).slice(0, 20)
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        const uid = getStoredUserId();
        if (!uid) {
          // Khách vãng lai: luôn luôn đồng bộ với pomofocus_guest_ai_credits_v5
          state.aiCreditsBalance = getInitialGuestCredits();
          state.aiPlan = 'free';
        }
        // Tự động khôi phục tin nhắn đầy đủ từ db.ai_messages nếu có
        const convId = state.activeConversationId || state.currentSessionId;
        if (convId) {
          db.ai_messages
            .where('conversationId')
            .equals(convId)
            .sortBy('createdAt')
            .then((localAiMsgs) => {
              if (localAiMsgs && localAiMsgs.length > 0) {
                const mapped: AiMessage[] = localAiMsgs.map((m) => ({
                  id: m.id,
                  role: m.role === 'system' ? 'assistant' : m.role,
                  content: m.content,
                  timestamp: m.createdAt,
                  actionType: m.actionType as AiActionType,
                  creditsUsed: m.creditsUsed,
                  attachmentUrl: m.attachmentUrl,
                  attachmentName: m.attachmentName,
                  isTruncated: m.isTruncated
                }));
                useAiStore.setState({ messages: mapped });
              }
            })
            .catch(() => {});
        }
      }
    }
  )
);

if (typeof window !== 'undefined') {
  (window as any).useAiStore = useAiStore;
}

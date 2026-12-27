import React, { useState, useEffect, useCallback } from 'react';
import {
  Shield,
  LayoutDashboard,
  Users,
  CreditCard,
  Ticket,
  Video,
  ScrollText,
  ArrowLeft,
  RefreshCw,
  Search,
  Crown,
  Sparkles,
  Ban,
  Plus,
  Minus,
  CheckCircle2,
  AlertCircle,
  Lock,
  Unlock,
  XCircle,
  Trash2,
  Activity,
  Check
} from 'lucide-react';
import { useAuthStore } from '../stores/useAuthStore';
import { useRouter } from '../services/router';
import { isAdminUser, isOwnerEmail, isVipFriend } from '../config/roles';
import { supabase } from '../lib/supabase';
import { resolveApiUrl } from '../utils/apiConfig';
import { AdminCouponManager } from './AdminCouponManager';
import { studyRoomService } from '../services/studyRoomService';
import { MobileSubViewLayout } from './mobile/MobileSubViewLayout';

type AdminTab = 'overview' | 'users' | 'payments' | 'coupons' | 'rooms' | 'audit_logs';

interface AdminOverviewData {
  profilesCount: { total: number; free: number; pro: number; lifetime: number };
  ordersToday: { completed: number; pending: number; expired: number };
  unmatchedCount: number;
  activeRoomsCount: number;
  health: {
    supabaseUrl: boolean;
    serviceRoleKey: boolean;
    sepayKey: boolean;
    resendKey: boolean;
    geminiKey: boolean;
  };
}

interface AdminUserRow {
  id: string;
  email: string;
  full_name?: string | null;
  role?: string | null;
  plan?: string | null;
  plan_expires_at?: string | null;
  ai_credits_balance?: number | null;
  free_credits?: number | null;
  purchased_credits?: number | null;
  two_factor_enabled?: boolean | null;
  is_google_linked?: boolean | null;
  created_at?: string | null;
}

interface PaymentOrderRow {
  id?: string;
  order_code?: string;
  user_id?: string | null;
  amount?: number;
  credits_to_add?: number;
  status?: string;
  created_at?: string;
  expires_at?: string;
}

interface PaymentTransactionRow {
  id: string;
  order_id?: string;
  user_id?: string | null;
  amount?: number;
  plan_type?: string;
  status?: string;
  bank_code?: string;
  gateway?: string;
  created_at?: string;
}

interface StudyRoomRow {
  id: string;
  host_user_id?: string;
  owner_id?: string;
  slug?: string;
  title?: string;
  status?: string;
  capacity_limit?: number;
  settings?: { is_locked?: boolean; [key: string]: unknown };
  created_at?: string;
  updated_at?: string;
}

interface AdminAuditLogRow {
  id: string;
  actor_id?: string | null;
  actor_email: string;
  action: string;
  target_table?: string | null;
  target_id?: string | null;
  details?: Record<string, unknown>;
  created_at: string;
}

async function getAdminAccessToken(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (typeof token === 'string' && token.split('.').length === 3) {
      return token;
    }
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = localStorage.getItem('sb_auth_session') || localStorage.getItem('pomodoro_study_auth_session');
      if (raw) {
        const parsed = JSON.parse(raw);
        const token = parsed?.access_token || parsed?.token;
        if (typeof token === 'string' && token.split('.').length === 3) {
          return token;
        }
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export const AdminRouteGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuthStore();
  const router = useRouter();

  const isConfirmedOwner = Boolean(
    isOwnerEmail(user?.email) && (user as any)?.emailConfirmed !== false
  );
  const isPrivilegedAdmin = Boolean(
    isAuthenticated &&
      user &&
      !isVipFriend(user.email) &&
      (isAdminUser(user) || isConfirmedOwner)
  );

  if (!isPrivilegedAdmin) {
    return (
      <MobileSubViewLayout
        title="Quản trị hệ thống"
        subtitle="403 — Truy cập bị từ chối"
        onBack={() => router.navigate('/app')}
      >
        <div
          data-testid="admin-forbidden-card"
          className="w-full max-w-md mx-auto my-12 p-6 sm:p-8 rounded-3xl border border-white/[0.08] bg-[#101319] shadow-2xl text-center space-y-5"
        >
          <div className="w-12 h-12 mx-auto rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-zinc-300">
            <Lock size={22} strokeWidth={1.5} />
          </div>
          <div className="space-y-2">
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-white/[0.04] border border-white/[0.08] text-zinc-400">
              HTTP 403
            </span>
            <h1 className="text-xl font-bold text-[#ECEFF4]">
              403 — Không có quyền truy cập
            </h1>
            <p className="text-xs text-[#A1A9B8] leading-relaxed">
              Khu vực này chỉ dành riêng cho Quản trị viên &amp; Chủ sở hữu hệ thống PomoFocus.
            </p>
          </div>
          <button
            type="button"
            data-testid="admin-forbidden-back-btn"
            onClick={() => router.navigate('/app')}
            className="w-full min-h-[44px] py-2.5 px-5 rounded-full bg-white hover:bg-zinc-200 text-[#09090b] font-bold text-xs transition cursor-pointer inline-flex items-center justify-center gap-2 active:scale-[0.96]"
          >
            <ArrowLeft size={14} strokeWidth={1.5} />
            <span>Quay lại Workspace (/app)</span>
          </button>
        </div>
      </MobileSubViewLayout>
    );
  }

  return <>{children}</>;
};

export const AdminConsoleView: React.FC = () => {
  return (
    <AdminRouteGuard>
      <AdminConsoleContent />
    </AdminRouteGuard>
  );
};

const AdminConsoleContent: React.FC = () => {
  const router = useRouter();
  const { user } = useAuthStore();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Tab states
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string>>({});
  const [updatingRoleUserId, setUpdatingRoleUserId] = useState<string | null>(null);
  const [userQuery, setUserQuery] = useState('');
  const [orders, setOrders] = useState<PaymentOrderRow[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransactionRow[]>([]);
  const [paymentFilter, setPaymentFilter] = useState<string>('all');
  const [reconcileInputs, setReconcileInputs] = useState<Record<string, { target: string; planType: string; credits: string }>>({});
  const [rooms, setRooms] = useState<StudyRoomRow[]>([]);
  const [publicPodsCount, setPublicPodsCount] = useState(10);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRow[]>([]);

  const showFeedback = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 5000);
  };

  const fetchTabData = useCallback(async (tab: AdminTab, opts?: { q?: string; status?: string }) => {
    if (tab === 'coupons') return;
    setIsLoading(true);
    try {
      const token = await getAdminAccessToken();
      if (!token) {
        showFeedback('error', 'Phiên đăng nhập chưa có JWT hợp lệ để gọi /api/admin.');
        setIsLoading(false);
        return;
      }

      const params = new URLSearchParams({ tab });
      if (tab === 'users' && opts?.q) params.set('q', opts.q);
      if (tab === 'payments' && opts?.status) params.set('status', opts.status);

      const res = await fetch(resolveApiUrl(`/api/admin?${params.toString()}`), {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        showFeedback('error', json?.error || `Lỗi tải dữ liệu quản trị (HTTP ${res.status})`);
        return;
      }

      if (tab === 'overview') setOverview(json.overview || null);
      if (tab === 'users') setUsersList(Array.isArray(json.users) ? json.users : []);
      if (tab === 'payments') {
        setOrders(Array.isArray(json.orders) ? json.orders : []);
        setTransactions(Array.isArray(json.transactions) ? json.transactions : []);
      }
      if (tab === 'rooms') {
        setRooms(Array.isArray(json.rooms) ? json.rooms : []);
        if (typeof json.publicPodsCount === 'number') setPublicPodsCount(json.publicPodsCount);
      }
      if (tab === 'audit_logs') setAuditLogs(Array.isArray(json.logs) ? json.logs : []);
    } catch (err: any) {
      showFeedback('error', err?.message || 'Không thể kết nối /api/admin');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTabData(activeTab, {
      q: userQuery,
      status: paymentFilter,
    });
  }, [activeTab, fetchTabData, paymentFilter]);

  const callAdminMutation = async (payload: Record<string, unknown>, successText: string) => {
    const token = await getAdminAccessToken();
    if (!token) {
      showFeedback('error', 'Thiếu JWT Bearer token.');
      return false;
    }
    try {
      const res = await fetch(resolveApiUrl('/api/admin'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        showFeedback('error', json?.error || `Thao tác thất bại (HTTP ${res.status})`);
        return false;
      }
      showFeedback('success', successText);
      await fetchTabData(activeTab, { q: userQuery, status: paymentFilter });
      return true;
    } catch (err: any) {
      showFeedback('error', err?.message || 'Lỗi kết nối máy chủ quản trị.');
      return false;
    }
  };

  const handleManualReconcile = async (tx: PaymentTransactionRow) => {
    const cfg = reconcileInputs[tx.id] || { target: '', planType: tx.plan_type || 'credit_pack', credits: '300' };
    if (!cfg.target.trim()) {
      showFeedback('error', 'Vui lòng nhập email hoặc UID người nhận trước khi khớp đơn.');
      return;
    }
    await callAdminMutation(
      {
        action: 'reconcile_payment',
        transactionId: tx.id,
        targetUserEmailOrId: cfg.target.trim(),
        planType: cfg.planType,
        creditsToAdd: cfg.planType === 'credit_pack' ? Number(cfg.credits || 300) : undefined,
      },
      `Đã khớp đơn ${tx.order_id || tx.id} cho ${cfg.target.trim()} thành công!`
    );
  };

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ComponentType<any>; testId: string }> = [
    { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard, testId: 'admin-tab-overview' },
    { id: 'users', label: 'Người dùng & Phân quyền', icon: Users, testId: 'admin-tab-users' },
    { id: 'payments', label: 'Đối soát Thanh toán & SePay', icon: CreditCard, testId: 'admin-tab-payments' },
    { id: 'coupons', label: 'Kho Coupon Đám mây', icon: Ticket, testId: 'admin-tab-coupons' },
    { id: 'rooms', label: 'Phòng học & Kiểm duyệt', icon: Video, testId: 'admin-tab-rooms' },
    { id: 'audit_logs', label: 'Nhật ký Quản trị', icon: ScrollText, testId: 'admin-tab-audit-logs' },
  ];

  return (
    <MobileSubViewLayout
      title="Trung tâm Quản trị (/admin)"
      subtitle={user?.email || 'Founder Console'}
      onBack={() => router.navigate('/app')}
      contentClassName="pb-28"
    >
      <div data-testid="admin-console-view" className="w-full max-w-6xl mx-auto p-4 sm:p-8 space-y-6">
        {/* Top Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/[0.06] border border-white/[0.1] flex items-center justify-center text-zinc-200">
              <Shield size={20} strokeWidth={1.5} />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-[#ECEFF4] tracking-tight">
                Bảng điều khiển Quản trị viên
              </h1>
              <p className="text-xs text-[#A1A9B8]">
                Quản lý người dùng, đối soát giao dịch VietQR SePay, kho coupon, phòng học và nhật ký kiểm toán.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => fetchTabData(activeTab, { q: userQuery, status: paymentFilter })}
              disabled={isLoading}
              className="min-h-[44px] px-4 py-2 rounded-full border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-zinc-200 transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={13} strokeWidth={1.5} className={isLoading ? 'animate-spin' : ''} />
              <span>Làm mới</span>
            </button>
            <button
              type="button"
              onClick={() => router.navigate('/app')}
              className="min-h-[44px] px-4 py-2 rounded-full bg-white hover:bg-zinc-200 text-[#09090b] text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft size={13} strokeWidth={1.5} />
              <span>Về Workspace</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Mục quản trị"
          className="flex items-center gap-1.5 p-1.5 rounded-2xl bg-white/[0.03] border border-white/[0.08] overflow-x-auto scrollbar-none"
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={t.testId}
                onClick={() => setActiveTab(t.id)}
                className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-gradient-to-b from-white/[0.14] to-white/[0.07] text-white border border-white/[0.15] shadow-[inset_0_1px_0_rgb(255_255_255/0.15)]'
                    : 'text-[#A1A9B8] hover:text-white hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <Icon size={14} strokeWidth={1.5} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div
            role="status"
            className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-white/[0.05] border-white/[0.15] text-zinc-100'
                : 'bg-rose-950/30 border-rose-500/30 text-rose-300'
            }`}
          >
            {feedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* TAB 1: TỔNG QUAN */}
        {activeTab === 'overview' && (
          <div data-testid="admin-panel-overview" className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl border border-white/[0.08] bg-[#101319] space-y-1.5">
                <div className="text-[11px] text-[#A1A9B8]">Tổng hồ sơ người dùng</div>
                <div className="text-2xl font-bold font-mono text-white">
                  {overview?.profilesCount.total ?? '—'}
                </div>
                <div className="text-[11px] text-zinc-400">
                  Free: {overview?.profilesCount.free ?? 0} • PRO: {overview?.profilesCount.pro ?? 0} • Trọn đời: {overview?.profilesCount.lifetime ?? 0}
                </div>
              </div>

              <div className="p-5 rounded-2xl border border-white/[0.08] bg-[#101319] space-y-1.5">
                <div className="text-[11px] text-[#A1A9B8]">Đơn hàng hôm nay</div>
                <div className="text-2xl font-bold font-mono text-white">
                  {overview?.ordersToday.completed ?? 0}
                </div>
                <div className="text-[11px] text-zinc-400">
                  Đang chờ: {overview?.ordersToday.pending ?? 0} • Hết hạn: {overview?.ordersToday.expired ?? 0}
                </div>
              </div>

              <div className="p-5 rounded-2xl border border-white/[0.08] bg-[#101319] space-y-1.5">
                <div className="text-[11px] text-[#A1A9B8]">Giao dịch chờ khớp tay</div>
                <div className="text-2xl font-bold font-mono text-white">
                  {overview?.unmatchedCount ?? 0}
                </div>
                <div className="text-[11px] text-zinc-400">UNMATCHED_PENDING_MANUAL_REVIEW</div>
              </div>

              <div className="p-5 rounded-2xl border border-white/[0.08] bg-[#101319] space-y-1.5">
                <div className="text-[11px] text-[#A1A9B8]">Phòng học đang mở</div>
                <div className="text-2xl font-bold font-mono text-white">
                  {overview?.activeRoomsCount ?? 0}
                </div>
                <div className="text-[11px] text-zinc-400">+ 10 Public Free Pods</div>
              </div>
            </div>

            <div className="p-5 rounded-2xl border border-white/[0.08] bg-[#101319] space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Activity size={15} strokeWidth={1.5} />
                <span>Tình trạng cấu hình dịch vụ máy chủ</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                {[
                  { label: 'Supabase URL', ok: overview?.health.supabaseUrl },
                  { label: 'Service Role Key', ok: overview?.health.serviceRoleKey },
                  { label: 'SePay Webhook', ok: overview?.health.sepayKey },
                  { label: 'Resend Mail', ok: overview?.health.resendKey },
                  { label: 'Gemini AI Key', ok: overview?.health.geminiKey },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="p-3 rounded-xl border border-white/[0.08] bg-white/[0.02] flex items-center justify-between gap-2"
                  >
                    <span className="text-zinc-300 truncate">{item.label}</span>
                    <span className={`text-[11px] font-mono font-bold ${item.ok ? 'text-emerald-400' : 'text-zinc-400'}`}>
                      {item.ok ? '✓' : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: NGƯỜI DÙNG & PHÂN QUYỀN */}
        {activeTab === 'users' && (
          <div data-testid="admin-panel-users" className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchTabData('users', { q: userQuery });
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <div className="relative flex-1">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  data-testid="admin-user-search-input"
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="Tìm theo email, tên hoặc UUID..."
                  className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl bg-[#101319] border border-white/[0.08] text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-white/30"
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-5 py-2 rounded-xl bg-white hover:bg-zinc-200 text-[#09090b] font-bold text-xs cursor-pointer transition"
              >
                Tìm kiếm
              </button>
            </form>

            <div className="space-y-2.5">
              {usersList.length === 0 ? (
                <div className="p-8 rounded-2xl border border-white/[0.08] bg-[#101319] text-center text-xs text-zinc-400">
                  Không có dữ liệu người dùng khớp bộ lọc.
                </div>
              ) : (
                usersList.map((u) => {
                  const currentRole = (u.role || 'user').toLowerCase();
                  const selectedRole = roleDrafts[u.id] ?? (['user', 'founder', 'admin'].includes(currentRole) ? currentRole : 'user');
                  return (
                  <div
                    key={u.id}
                    data-testid={`admin-user-row-${u.id}`}
                    className="p-4 rounded-2xl border border-white/[0.08] bg-[#101319] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-white truncate">{u.full_name || u.email}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.05] border border-white/[0.08] text-zinc-300">
                          {u.plan || 'free'}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.04] border border-white/[0.08] text-zinc-400">
                          role: {u.role || 'user'}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-zinc-400 truncate">{u.email} • {u.id}</div>
                      <div className="text-[11px] text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>
                          AI Credits: <strong className="text-zinc-200 font-mono">{u.ai_credits_balance ?? 0}⚡</strong>
                        </span>
                        <span>•</span>
                        <span>
                          Free: <strong className="text-zinc-200 font-mono">{u.free_credits ?? 0}⚡</strong>
                        </span>
                        <span>•</span>
                        <span>
                          Đã mua: <strong className="text-zinc-200 font-mono">{u.purchased_credits ?? 0}⚡</strong>
                        </span>
                        <span>•</span>
                        <span>2FA: {u.two_factor_enabled ? 'Bật' : 'Tắt'}</span>
                        <span>•</span>
                        <span>Google: {u.is_google_linked ? 'Đã liên kết' : 'Chưa liên kết'}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="inline-flex items-center gap-1.5">
                        <select
                          data-testid={`admin-user-role-select-${u.id}`}
                          aria-label={`Phân quyền cho ${u.email}`}
                          value={selectedRole}
                          onChange={(e) =>
                            setRoleDrafts((prev) => ({
                              ...prev,
                              [u.id]: e.target.value,
                            }))
                          }
                          className="min-h-[36px] px-2.5 py-1 rounded-lg border border-white/[0.1] bg-zinc-950 text-[11px] text-zinc-200 font-mono focus:outline-none focus:border-white/30"
                        >
                          <option value="user">user</option>
                          <option value="founder">founder</option>
                          <option value="admin">admin</option>
                        </select>
                        <button
                          type="button"
                          data-testid={`admin-user-role-apply-${u.id}`}
                          disabled={updatingRoleUserId === u.id}
                          onClick={async () => {
                            setUpdatingRoleUserId(u.id);
                            try {
                              const ok = await callAdminMutation(
                                { action: 'update_user', targetUserId: u.id, operation: 'set_role', role: selectedRole },
                                `Đã cập nhật quyền ${selectedRole} cho ${u.email}`
                              );
                              if (ok) {
                                setRoleDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[u.id];
                                  return next;
                                });
                              }
                            } finally {
                              setUpdatingRoleUserId(null);
                            }
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-white/[0.12] bg-white/[0.08] hover:bg-white/[0.14] text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Check size={12} />
                          <span>{updatingRoleUserId === u.id ? 'Đang lưu...' : 'Đặt quyền'}</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => callAdminMutation({ action: 'update_user', targetUserId: u.id, operation: 'grant_pro', days: 30 }, `Đã gia hạn +30 ngày PRO cho ${u.email}`)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles size={12} /> +30d PRO
                      </button>
                      <button
                        type="button"
                        onClick={() => callAdminMutation({ action: 'update_user', targetUserId: u.id, operation: 'grant_lifetime' }, `Đã cấp PRO Trọn đời cho ${u.email}`)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Crown size={12} /> Trọn đời
                      </button>
                      <button
                        type="button"
                        onClick={() => callAdminMutation({ action: 'update_user', targetUserId: u.id, operation: 'revoke_pro' }, `Đã chuyển ${u.email} về Free`)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-[11px] text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Ban size={12} /> Về Free
                      </button>
                      <button
                        type="button"
                        onClick={() => callAdminMutation({ action: 'update_user', targetUserId: u.id, operation: 'adjust_credits', creditsDelta: 500 }, `Đã cộng +500⚡ cho ${u.email}`)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={12} /> 500⚡
                      </button>
                      <button
                        type="button"
                        onClick={() => callAdminMutation({ action: 'update_user', targetUserId: u.id, operation: 'adjust_credits', creditsDelta: -100 }, `Đã trừ 100⚡ của ${u.email}`)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-[11px] text-zinc-400 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Minus size={12} /> 100⚡
                      </button>
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 3: ĐỐI SOÁT THANH TOÁN & SEPAY */}
        {activeTab === 'payments' && (
          <div data-testid="admin-panel-payments" className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              {['all', 'UNMATCHED_PENDING_MANUAL_REVIEW', 'pending', 'completed', 'expired'].map((st) => (
                <button
                  key={st}
                  type="button"
                  data-testid={`admin-payment-filter-${st}`}
                  onClick={() => setPaymentFilter(st)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-full text-xs font-medium border transition cursor-pointer ${
                    paymentFilter === st
                      ? 'bg-white text-[#09090b] border-white font-bold'
                      : 'bg-[#101319] border-white/[0.08] text-[#A1A9B8] hover:text-white'
                  }`}
                >
                  {st === 'all' ? 'Tất cả' : st}
                </button>
              ))}
            </div>

            {/* Giao dịch payment_transactions */}
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-white">
                Giao dịch SePay / Chuyển khoản ({transactions.length})
              </h2>
              {transactions.length === 0 ? (
                <div className="p-6 rounded-2xl border border-white/[0.08] bg-[#101319] text-center text-xs text-zinc-400">
                  Không có giao dịch nào trong trạng thái đã chọn.
                </div>
              ) : (
                transactions.map((tx) => {
                  const isUnmatched = tx.status === 'UNMATCHED_PENDING_MANUAL_REVIEW' || !tx.user_id;
                  const inputState = reconcileInputs[tx.id] || {
                    target: tx.user_id || '',
                    planType: tx.plan_type || 'credit_pack',
                    credits: String(Math.max(50, Math.round(Number(tx.amount || 0) / 200))),
                  };

                  return (
                    <div
                      key={tx.id}
                      data-testid={`admin-tx-row-${tx.id}`}
                      className="p-4 rounded-2xl border border-white/[0.08] bg-[#101319] space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-sm text-white">{tx.order_id || tx.id}</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.06] border border-white/[0.1] text-zinc-200">
                              {tx.status || 'unknown'}
                            </span>
                          </div>
                          <div className="text-xs text-zinc-400 font-mono">
                            Số tiền: {Number(tx.amount || 0).toLocaleString('vi-VN')}₫ • Gói: {tx.plan_type || 'N/A'} • User: {tx.user_id || 'Chưa gán'}
                          </div>
                        </div>
                      </div>

                      {isUnmatched && (
                        <div className="pt-2 border-t border-white/[0.06] flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            data-testid={`admin-reconcile-target-${tx.id}`}
                            value={inputState.target}
                            onChange={(e) =>
                              setReconcileInputs((prev) => ({
                                ...prev,
                                [tx.id]: { ...inputState, target: e.target.value },
                              }))
                            }
                            placeholder="Email hoặc UUID người nhận..."
                            className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-zinc-950 border border-white/[0.1] text-xs text-white"
                          />
                          <select
                            value={inputState.planType}
                            onChange={(e) =>
                              setReconcileInputs((prev) => ({
                                ...prev,
                                [tx.id]: { ...inputState, planType: e.target.value },
                              }))
                            }
                            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-zinc-950 border border-white/[0.1] text-xs text-white"
                          >
                            <option value="credit_pack">Nạp Credits</option>
                            <option value="1_month">PRO 1 Tháng</option>
                            <option value="1_year">PRO 1 Năm</option>
                            <option value="lifetime">PRO Trọn Đời</option>
                          </select>
                          <button
                            type="button"
                            data-testid={`btn-reconcile-${tx.id}`}
                            onClick={() => handleManualReconcile(tx)}
                            className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                          >
                            <Check size={14} />
                            <span>Khớp đơn thủ công</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Đơn hàng payment_orders */}
            <div className="space-y-2.5">
              <h2 className="text-sm font-semibold text-white">Đơn hàng nạp Credits ({orders.length})</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {orders.slice(0, 20).map((ord, idx) => (
                  <div
                    key={ord.id || ord.order_code || idx}
                    className="p-3.5 rounded-xl border border-white/[0.08] bg-[#101319] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-white truncate">{ord.order_code}</div>
                      <div className="text-[11px] text-zinc-400">
                        {Number(ord.amount || 0).toLocaleString('vi-VN')}₫ • +{ord.credits_to_add || 0}⚡
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.05] border border-white/[0.08] text-zinc-300 shrink-0">
                      {ord.status || 'pending'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: KHO COUPON ĐÁM MÂY */}
        {activeTab === 'coupons' && (
          <div data-testid="admin-panel-coupons">
            <AdminCouponManager />
          </div>
        )}

        {/* TAB 5: PHÒNG HỌC & KIỂM DUYỆT */}
        {activeTab === 'rooms' && (
          <div data-testid="admin-panel-rooms" className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border border-white/[0.08] bg-[#101319]">
              <div>
                <div className="text-sm font-semibold text-white">Kiểm duyệt phòng học nhóm</div>
                <div className="text-xs text-zinc-400">
                  {rooms.length} phòng trên Cloud • {publicPodsCount} Public Free Pods mặc định
                </div>
              </div>
              <button
                type="button"
                data-testid="btn-admin-purge-zombies"
                onClick={async () => {
                  studyRoomService.purgeZombieSessions();
                  await callAdminMutation(
                    { action: 'moderate_room', operation: 'purge_zombies' },
                    'Đã dọn dẹp toàn bộ phiên phòng học zombie!'
                  );
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-zinc-200 text-[#09090b] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 size={14} />
                <span>Dọn dẹp phiên zombie</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {rooms.map((r) => {
                const isLocked = Boolean(r.settings?.is_locked);
                return (
                  <div
                    key={r.id}
                    className="p-4 rounded-2xl border border-white/[0.08] bg-[#101319] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-white truncate">{r.title || r.slug || r.id}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.05] border border-white/[0.08] text-zinc-300">
                          {r.status || 'active'}
                        </span>
                        {isLocked && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.08] text-zinc-200">
                            Đã khóa
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono text-zinc-400 truncate">
                        ID: {r.id} • Giới hạn: {r.capacity_limit ?? 10} người
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          callAdminMutation(
                            { action: 'moderate_room', roomId: r.id, operation: isLocked ? 'unlock' : 'lock' },
                            isLocked ? 'Đã mở khóa phòng.' : 'Đã khóa phòng.'
                          )
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {isLocked ? <Unlock size={13} /> : <Lock size={13} />}
                        <span>{isLocked ? 'Mở khóa' : 'Khóa'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          callAdminMutation(
                            { action: 'moderate_room', roomId: r.id, operation: 'close' },
                            'Đã đóng phòng học.'
                          )
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-rose-500/30 bg-rose-950/20 hover:bg-rose-950/40 text-xs text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle size={13} />
                        <span>Đóng phòng</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 6: NHẬT KÝ QUẢN TRỊ */}
        {activeTab === 'audit_logs' && (
          <div data-testid="admin-panel-audit-logs" className="space-y-2.5">
            {auditLogs.length === 0 ? (
              <div className="p-8 rounded-2xl border border-white/[0.08] bg-[#101319] text-center text-xs text-zinc-400">
                Chưa có bản ghi nhật ký quản trị nào.
              </div>
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-4 rounded-2xl border border-white/[0.08] bg-[#101319] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-white">{log.action}</span>
                      <span className="text-zinc-400">• {log.actor_email}</span>
                    </div>
                    <div className="text-[11px] font-mono text-zinc-400 truncate">
                      {log.target_table || 'system'}:{log.target_id || '—'}
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400 shrink-0">
                    {log.created_at ? new Date(log.created_at).toLocaleString('vi-VN') : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </MobileSubViewLayout>
  );
};

export default AdminConsoleView;

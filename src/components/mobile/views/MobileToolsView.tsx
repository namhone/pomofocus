import {
  Video,
  FileText,
  Calendar,
  BarChart3,
  Headphones,
  Palette,
  Sparkles,
  Settings,
  User,
  Crown,
  ChevronRight,
  Shield,
} from 'lucide-react';
import { useRouter } from '../../../services/router';
import { useAudioStore } from '../../../stores/useAudioStore';
import { useAiStore } from '../../../stores/useAiStore';
import { useAuthStore } from '../../../stores/useAuthStore';
import { hasVipAccess, isOwnerEmail, isAdminUser } from '../../../config/roles';

export interface MobileToolsViewProps {
  onOpenNotes: () => void;
  onOpenSpaces?: () => void;
  onOpenAi?: () => void;
  onOpenSettings?: () => void;
}

export function MobileToolsView({
  onOpenNotes,
  onOpenSpaces,
  onOpenAi,
  onOpenSettings,
}: MobileToolsViewProps) {
  const router = useRouter();
  const tracks = useAudioStore((s) => s.tracks);
  const activeAudioCount = tracks.filter((t) => t.isPlaying).length;
  const aiCredits = useAiStore((s) => s.aiCreditsBalance);
  const user = useAuthStore((s) => s.user);
  const isAdminStore = useAuthStore((s) => s.isAdmin);
  const isOwnerStore = useAuthStore((s) => s.isOwner);
  const isOwnerOrAdmin = Boolean(
    user && (isAdminStore || isOwnerStore || isAdminUser(user) || isOwnerEmail(user.email))
  );
  const isVip = Boolean(user && (hasVipAccess(user) || isOwnerOrAdmin));

  const coreTools = [
    {
      id: 'rooms',
      label: 'Phòng học Meet',
      description: 'Học nhóm gọi video',
      icon: Video,
      accent: 'text-[#60A5FA]',
      open: () => router.navigate('/rooms'),
    },
    {
      id: 'spaces',
      label: 'Kho không gian',
      description: 'Hình nền & hiệu ứng',
      icon: Palette,
      accent: 'text-zinc-200',
      open: () => (onOpenSpaces ? onOpenSpaces() : router.navigate('/app?tab=spaces')),
    },
    {
      id: 'calendar',
      label: 'Lịch học',
      description: 'Time-blocking theo ngày',
      icon: Calendar,
      accent: 'text-zinc-200',
      open: () => router.navigate('/calendar'),
    },
    {
      id: 'dashboard',
      label: 'Thống kê',
      description: 'Tiến độ tập trung',
      icon: BarChart3,
      accent: 'text-zinc-200',
      open: () => router.navigate('/dashboard'),
    },
    {
      id: 'notes',
      label: 'Ghi chú nhanh',
      description: 'Lưu ý tưởng & công thức',
      icon: FileText,
      accent: 'text-zinc-200',
      open: onOpenNotes,
    },
    {
      id: 'settings',
      label: 'Cài đặt',
      description: 'Âm báo, giao diện & tài khoản',
      icon: Settings,
      accent: 'text-zinc-200',
      open: () => (onOpenSettings ? onOpenSettings() : router.navigate('/settings')),
    },
  ];

  return (
    <section
      aria-labelledby="mobile-tools-title"
      data-testid="mobile-utilities-bento"
      className="h-full overflow-y-auto px-4 pt-4 pb-28 pb-safe space-y-3"
    >
      {/* Header */}
      <div className="pomo-glass rounded-2xl px-4 py-3 flex items-center justify-between border border-white/10">
        <div>
          <h1 id="mobile-tools-title" className="text-lg font-semibold text-white">
            Tiện ích học tập
          </h1>
          <p className="text-xs text-zinc-400">Truy cập nhanh công cụ tập trung</p>
        </div>
        {isVip && (
          <span
            data-testid="mobile-tools-vip-badge"
            className="px-2.5 py-1 rounded-full bg-[#60A5FA]/15 border border-[#60A5FA]/35 text-[#60A5FA] text-[11px] font-semibold flex items-center gap-1"
          >
            <Crown size={12} />
            <span>{isOwnerOrAdmin ? 'Founder VIP' : 'PRO'}</span>
          </span>
        )}
      </div>

      {/* Bento Row 1: Featured Quick Launch (Âm thanh nền + Trợ lý AI) */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          data-testid="bento-audio-btn"
          onClick={() => (onOpenSpaces ? onOpenSpaces() : router.navigate('/app?tab=spaces'))}
          className="pomo-glass rounded-2xl p-4 text-left min-h-[112px] border border-white/10 flex flex-col justify-between active:scale-[0.98] transition-transform touch-manipulation cursor-pointer"
        >
          <div className="flex items-center justify-between w-full">
            <span className="w-9 h-9 rounded-xl bg-[#60A5FA]/15 border border-[#60A5FA]/30 flex items-center justify-center text-[#60A5FA]">
              <Headphones size={18} />
            </span>
            {activeAudioCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#60A5FA] text-[#0B1120] text-[10px] font-bold">
                {activeAudioCount} đang phát
              </span>
            )}
          </div>
          <div className="mt-3">
            <span className="block text-sm font-semibold text-white">Âm thanh nền</span>
            <span className="block text-[11px] text-zinc-400 mt-0.5">Mưa, suối, sóng não</span>
          </div>
        </button>

        <button
          type="button"
          data-testid="bento-ai-btn"
          onClick={() => (onOpenAi ? onOpenAi() : router.navigate('/app?tab=ai'))}
          className="pomo-glass rounded-2xl p-4 text-left min-h-[112px] border border-white/10 flex flex-col justify-between active:scale-[0.98] transition-transform touch-manipulation cursor-pointer"
        >
          <div className="flex items-center justify-between w-full">
            <span className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-white">
              <Sparkles size={18} />
            </span>
            <span
              data-testid="bento-ai-credits-badge"
              className="px-2 py-0.5 rounded-full bg-white/10 text-zinc-200 text-[10px] font-mono"
            >
              {isOwnerOrAdmin ? 'Credits ∞' : `${aiCredits} ⚡`}
            </span>
          </div>
          <div className="mt-3">
            <span className="block text-sm font-semibold text-white">Trợ lý AI</span>
            <span className="block text-[11px] text-zinc-400 mt-0.5">Giải bài & tóm tắt</span>
          </div>
        </button>
      </div>

      {/* Bento Row 2: Core 2x3 Study Grid */}
      <div className="grid grid-cols-2 gap-3">
        {coreTools.map(({ id, label, description, icon: Icon, accent, open }) => (
          <button
            key={id}
            type="button"
            data-testid={`bento-${id}-btn`}
            onClick={open}
            className="pomo-glass rounded-2xl p-4 text-left min-h-[104px] border border-white/10 flex flex-col justify-between active:scale-[0.98] touch-manipulation transition-transform cursor-pointer"
          >
            <Icon size={20} strokeWidth={1.6} className={accent} />
            <div className="mt-3">
              <span className="block text-sm font-semibold text-white">{label}</span>
              <span className="block mt-0.5 text-[11px] text-zinc-400">{description}</span>
            </div>
          </button>
        ))}
      </div>

      {/* Bento Row 3: Admin Console (Strictly Owners/Admins only, excluding VIP_FRIEND_EMAILS) */}
      {isOwnerOrAdmin && (
        <button
          type="button"
          data-testid="bento-admin-btn"
          onClick={() => router.navigate('/admin')}
          className="w-full pomo-glass rounded-2xl px-4 py-3.5 min-h-[56px] border border-[#60A5FA]/25 bg-[#60A5FA]/[0.06] flex items-center justify-between text-left active:scale-[0.98] transition-transform touch-manipulation cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#60A5FA]/15 border border-[#60A5FA]/30 flex items-center justify-center text-[#60A5FA] shrink-0">
              <Shield size={18} />
            </span>
            <div className="min-w-0">
              <span className="block text-sm font-semibold text-white truncate">
                Quản trị hệ thống (/admin)
              </span>
              <span className="block text-[11px] text-zinc-400 truncate">
                Người dùng, thanh toán, phòng học & nhật ký
              </span>
            </div>
          </div>
          <ChevronRight size={18} className="text-[#60A5FA] shrink-0" />
        </button>
      )}

      {/* Bento Row 4: Hồ sơ & Gói PRO */}
      <button
        type="button"
        data-testid="bento-profile-btn"
        onClick={() => router.navigate('/profile')}
        className="w-full pomo-glass rounded-2xl px-4 py-3.5 min-h-[56px] border border-white/10 flex items-center justify-between text-left active:scale-[0.98] transition-transform touch-manipulation cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center text-zinc-200 shrink-0">
            <User size={18} />
          </span>
          <div className="min-w-0">
            <span className="block text-sm font-semibold text-white truncate">
              {user?.displayName || 'Hồ sơ & Đồng bộ Cloud'}
            </span>
            <span className="block text-[11px] text-zinc-400 truncate">
              {isVip ? 'Đã mở khóa toàn bộ tính năng PRO' : 'Đăng nhập hoặc quản lý gói PRO'}
            </span>
          </div>
        </div>
        <ChevronRight size={18} className="text-zinc-400 shrink-0" />
      </button>
    </section>
  );
}

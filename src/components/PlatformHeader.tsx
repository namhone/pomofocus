import { UiLabel } from './common/UiSymbol';
import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from '../services/router';
import { useAuthStore } from '../stores/useAuthStore';
import { useLayoutStore } from '../stores/useLayoutStore';
import { useAiStore, isOwnerAiUser, getInitialGuestCredits } from '../stores/useAiStore';
import { isOwnerEmail, isVipFriend, hasVipAccess, isAdminUser } from '../config/roles';
import { getSubscriptionBadge } from '../utils/userBadge';
import { useDeviceDetection } from '../hooks/useDeviceDetection';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { UserAvatar } from './common/UserAvatar';
import { PomoFocusLogo } from './PomoFocusLogo';
import { liquidPointerProps } from '../utils/liquidPointer';
import {
  Database,
  Users,
  Calendar,
  CreditCard,
  LogOut,
  User,
  Layout,
  BarChart3,
  HelpCircle,
  X,
  Shield,
  Mail,
  Home,
  Settings,
  ChevronDown,
  ChevronUp,
  Zap,
  CheckCircle2,
  Menu,
  Download,
  Gem,
  Lock,
  Pin
} from 'lucide-react';

interface PlatformHeaderProps {
  isDownloadPage?: boolean;
  forceStandardHeader?: boolean;
}

export const PlatformHeader: React.FC<PlatformHeaderProps> = ({ isDownloadPage: isDownloadPageProp, forceStandardHeader = false }) => {
  const { isNativeCapacitor } = useDeviceDetection();
  if (isNativeCapacitor) return null;

  const router = useRouter();
  const currentPath = router.currentRoute.path;
  const isDownloadPage =
    isDownloadPageProp ??
    (currentPath === '/download' || currentPath === '/downloads' || currentPath === '/apk');
  const { user, isAuthenticated, logout, isPro, isLifetime, isAdmin } = useAuthStore();
  const isMobileViewport = useMediaQuery('(max-width: 639px)');

  const isFocusDimmed = useLayoutStore((s) => s.isFocusDimmed);
  const aiCreditsBalance = useAiStore((s) => s.aiCreditsBalance);
  const isAiOpen = useAiStore((s) => s.isOpen);
  const isHeaderExpanded = useLayoutStore((s) => s.isHeaderExpanded);
  const setHeaderExpanded = useLayoutStore((s) => s.setHeaderExpanded);
  const setMobileHeaderOpen = useLayoutStore((s) => s.setMobileHeaderOpen);
  const isEcoMode = useLayoutStore((s) => s.isEcoMode);

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isGuestMenuOpen, setIsGuestMenuOpen] = useState(false);
  const [isUserDropdownOpen, setIsUserDropdownOpen] = useState(false);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const [showLogoutToast, setShowLogoutToast] = useState(false);

  // Quyền Quản trị hệ thống (/admin) CHỈ dành cho Admin / Founder đã xác thực hoặc OWNER_EMAILS;
  // TUYỆT ĐỐI loại trừ VIP_FRIEND_EMAILS (tony31082009@gmail.com) và các trường display do client tự gán.
  const canAccessAdmin = Boolean(
    isAuthenticated && (isAdmin || isAdminUser(user) || isOwnerEmail(user?.email))
  );

  const isOwner = canAccessAdmin;

  const isLifetimeAccount = Boolean(
    isAuthenticated &&
      (isOwner ||
        isLifetime ||
        user?.isLifetime ||
        user?.plan === 'lifetime' ||
        user?.plan === 'pro_lifetime' ||
        user?.role === 'founder')
  );

  const isVipOrOwner = Boolean(
    isAuthenticated && (isOwner || isVipFriend(user?.email) || isOwnerAiUser())
  );

  const badgeInfo = getSubscriptionBadge(isAuthenticated ? user : null);

  const isProAccount = Boolean(
    isAuthenticated &&
      (badgeInfo.tier === 'founder' ||
        badgeInfo.tier === 'pro' ||
        isLifetimeAccount ||
        isPro ||
        hasVipAccess(user) ||
        user?.plan === 'pro' ||
        (user?.plan as string) === 'pro_sandbox' ||
        (user?.plan as string) === 'pro_monthly' ||
        (user?.plan as string) === 'pro_yearly' ||
        (user?.plan as string) === 'pro_beta')
  );

  const effectiveBadge = isAuthenticated ? badgeInfo.label : 'Free';

  const safeCreditsNum = !isAuthenticated
    ? (typeof aiCreditsBalance === 'number' && Number.isFinite(aiCreditsBalance)
        ? Math.min(Math.max(0, aiCreditsBalance), getInitialGuestCredits())
        : getInitialGuestCredits())
    : typeof aiCreditsBalance === 'number' && Number.isFinite(aiCreditsBalance) && !Number.isNaN(aiCreditsBalance)
    ? Math.max(0, aiCreditsBalance)
    : 50;

  const displayCredits = !isAuthenticated
    ? `${safeCreditsNum.toLocaleString('vi-VN')} Credits`
    : isVipOrOwner
    ? 'Credits ∞'
    : `${safeCreditsNum.toLocaleString('vi-VN')} Credits`;

  const capsuleCreditsLabel = !isAuthenticated
    ? safeCreditsNum.toLocaleString('vi-VN')
    : isVipOrOwner
    ? '∞'
    : safeCreditsNum.toLocaleString('vi-VN');

  const handleCreditsBadgeClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    useAiStore.getState().openTopupModal();
  };

  const dropdownRef = useRef<HTMLDivElement>(null);
  const isWorkspace = !forceStandardHeader && currentPath === '/app';

  const [isHeaderPinned, setIsHeaderPinned] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('pomodoro_header_pinned') === 'true';
    } catch {
      return false;
    }
  });
  const togglePinHeader = () => {
    setIsHeaderPinned((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pomodoro_header_pinned', String(next));
      } catch {}
      if (next) {
        setHeaderExpanded(true);
      }
      return next;
    });
  };



  // Tại /app, luôn giữ Header ở trạng thái thu gọn mặc định (!isHeaderPinned)
  useEffect(() => {
    if (isWorkspace && !isHeaderPinned) {
      setHeaderExpanded(false);
    }
  }, [isWorkspace, isHeaderPinned, setHeaderExpanded]);

  // Lắng nghe Click Outside để đóng Dropdown Avatar
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsUserDropdownOpen(false);
    setMobileHeaderOpen(false);
    setHeaderExpanded(false);
      }
    };

    if (isUserDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [isUserDropdownOpen]);

  // Phím tắt Esc đóng modal và dropdown
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsUserDropdownOpen(false);
        setIsGuestMenuOpen(false);
        setMobileHeaderOpen(false);
        setHeaderExpanded(false);
        setIsLogoutModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Khóa cuộn trang khi Dropdown Menu (Mobile, Avatar hoặc Menu Khách) mở
  useEffect(() => {
    if (isMobileMenuOpen || isUserDropdownOpen || isGuestMenuOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isMobileMenuOpen, isUserDropdownOpen, isGuestMenuOpen]);

  const navItems = [
    { path: '/app', label: 'Workspace', icon: Layout, testId: 'header-nav-app' },
    { path: '/billing', label: 'Bảng giá', icon: CreditCard, testId: 'header-nav-billing' },
    { path: '/rooms', label: 'Phòng học', icon: Users, testId: 'header-nav-rooms' },
    { path: '/calendar', label: 'Lịch', icon: Calendar, testId: 'header-nav-calendar' },
    { path: '/dashboard', label: 'Thống kê', icon: BarChart3, testId: 'header-nav-dashboard' },
    { path: '/download', label: 'Tải app', icon: Download, testId: 'header-nav-download' },
    { path: '/help', label: 'Trợ giúp', icon: HelpCircle, testId: 'header-nav-help' },
    { path: '/contact', label: 'Liên hệ', icon: Mail, testId: 'header-nav-contact' }
  ];

  const handleNavigate = (path: string) => {
    setIsMobileMenuOpen(false);
    setIsGuestMenuOpen(false);
    setIsUserDropdownOpen(false);
    setMobileHeaderOpen(false);
    setHeaderExpanded(false);
    router.navigate(path);
  };

  const handleHeaderLoginClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const isMobile = useLayoutStore.getState().isMobile || (typeof window !== 'undefined' && window.innerWidth < 768);
    if (isMobile) {
      setIsGuestMenuOpen((prev) => !prev);
    } else {
      handleNavigate('/login');
    }
  };

  const handleAvatarClick = () => {
    setIsUserDropdownOpen((prev) => !prev);
  };

  const handleConfirmLogout = () => {
    logout();
    setIsLogoutModalOpen(false);
    setIsUserDropdownOpen(false);
    setMobileHeaderOpen(false);
    setHeaderExpanded(false);
    setShowLogoutToast(true);
    setTimeout(() => {
      setShowLogoutToast(false);
    }, 3000);
  };

  return (
    <>
      {/* ========================================================================= */}
      {/* 1. HÌNH THÁI THU GỌN (!isHeaderExpanded): VIÊN NANG KÍNH MỜ NỔI DUY NHẤT */}
      {/* ========================================================================= */}
      {isWorkspace && (
        <aside
          data-testid="floating-header-capsule"
          aria-label="Thanh điều hướng thu gọn"
          style={{ top: 'calc(max(env(safe-area-inset-top, 0px), var(--sat-native, 0px)) + 0.75rem)' }}
          {...liquidPointerProps}
          className={`liquid-glass-screen ${isEcoMode ? 'liquid-eco' : ''} fixed ${
            isAiOpen
              ? 'right-4 sm:right-[376px] lg:right-[396px] xl:right-[436px]'
              : 'right-4 sm:right-6'
          } z-40 flex items-center gap-2 px-3 py-1.5 rounded-full ${
            isEcoMode ? 'bg-[#0c0c0e]/95 border border-white/10 shadow-xl' : 'lg-surface-clear lg-rim-ring lg-interactive'
          } transition-[right,transform,opacity] duration-300 ease-[cubic-bezier(0.22,1.32,0.36,1)] select-none ${
            !isHeaderExpanded
              ? isAiOpen
                ? 'opacity-100 translate-y-0 pointer-events-auto scale-100 max-sm:opacity-0 max-sm:-translate-y-2 max-sm:pointer-events-none max-sm:invisible'
                : 'opacity-100 translate-y-0 pointer-events-auto scale-100'
              : 'opacity-0 -translate-y-2 pointer-events-none scale-90 hidden'
          }`}
        >
          {/* Avatar tròn 24px */}
          <button
            type="button"
            data-testid="capsule-avatar-btn"
            onClick={() => {
              if (!isAuthenticated) {
                setIsGuestMenuOpen(true);
              } else {
                setHeaderExpanded(true);
              }
            }}
            className="flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95"
            title={isAuthenticated && user ? `${user.displayName || user.email} · Bấm để mở menu` : 'Khách · Bấm mở menu tiện ích'}
            aria-label="Tài khoản và menu"
          >
            <UserAvatar
              user={isAuthenticated ? user : null}
              size="xs"
              ring={isAuthenticated ? 'ring-1 ring-white/20' : 'ring-1 ring-zinc-700/60'}
              alt={user?.displayName || 'Avatar'}
              testId="capsule-user-avatar"
            />
          </button>

          {/* ⚡ Số Credits */}
          <button
            type="button"
            data-testid="capsule-credits-btn"
            onClick={handleCreditsBadgeClick}
            aria-label="Số dư AI credits"
            className="relative z-10 flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-zinc-100 text-[11px] font-mono font-medium transition cursor-pointer shrink-0 active:scale-95 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
            title={
              isVipOrOwner
                ? 'Đặc quyền Chủ sở hữu: ⚡ ∞ Không giới hạn'
                : `Số dư AI: ${safeCreditsNum.toLocaleString('vi-VN')}⚡ · Bấm xem chi tiết AI Credits`
            }
          >
            <Zap size={11} className="fill-[#60A5FA] text-[#60A5FA] shrink-0" />
            <span className="tabular-nums">{capsuleCreditsLabel}</span>
          </button>

          {/* 🏠 Về Trang Chủ (Home) */}
          <button
            type="button"
            data-testid="capsule-home-btn"
            onClick={() => handleNavigate('/')}
            className="relative z-10 p-1.5 rounded-full hover:bg-white/12 text-zinc-300 hover:text-white transition cursor-pointer shrink-0 active:scale-95"
            title="Về trang chủ"
            aria-label="Về trang chủ"
          >
            <Home size={14} className="shrink-0" />
          </button>

          {/* ⚙️ Cài đặt */}
          <button
            type="button"
            data-testid="capsule-settings-btn"
            onClick={(e) => {
              e.stopPropagation();
              useLayoutStore.getState().openWidget('settings');
              if (useLayoutStore.getState().isMobile) {
                useLayoutStore.getState().setActiveMobileTab('settings');
                setTimeout(() => {
                  document.querySelector('[data-testid="widget-container-settings"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 50);
              }
            }}
            className="relative z-10 p-1.5 rounded-full hover:bg-white/12 text-zinc-300 hover:text-white transition cursor-pointer shrink-0 active:scale-95"
            title="Mở cài đặt hệ thống ()"
            aria-label="Cài đặt"
          >
            <Settings size={14} className="shrink-0" />
          </button>

          {/* ▾ Mở menu */}
          <button
            type="button"
            data-testid="capsule-expand-btn"
            onClick={() => setHeaderExpanded(true)}
            className="relative z-10 flex items-center gap-1 pl-1.5 pr-2 py-1 rounded-full hover:bg-white/12 text-zinc-300 hover:text-white text-[11px] font-medium transition cursor-pointer shrink-0 active:scale-95"
            title="Mở thanh header đầy đủ"
            aria-label="Mở menu"
          >
            <span className="hidden xs:inline">Menu</span>
            <ChevronDown size={13} className="text-zinc-400 shrink-0" />
          </button>
        </aside>
      )}

      {/* ========================================================================= */}
      {/* 2. HÌNH THÁI MỞ RỘNG (isHeaderExpanded HOẶC KHI NGOÀI /app)               */}
      {/* ========================================================================= */}
      <header
        data-testid="platform-unified-header"
        aria-hidden={isWorkspace && !isHeaderExpanded}
        className={`liquid-glass-screen ${isEcoMode ? 'liquid-eco' : ''} ${
          isWorkspace
            ? `fixed top-0 left-0 right-0 w-full min-h-14 h-auto pt-safe z-50 ${
                isEcoMode ? 'bg-[#171A21]' : 'bg-[#111520]/72 backdrop-blur-2xl backdrop-saturate-[165%]'
              } border-b border-white/[0.10] shadow-[0_8px_28px_rgba(0,0,0,0.28),inset_0_-1px_0_rgba(255,255,255,0.06)] px-3 sm:px-4 xl:px-5 flex items-center justify-between gap-2 select-none text-xs transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                isHeaderExpanded
                  ? 'translate-y-0 opacity-100 pointer-events-auto'
                  : '-translate-y-full opacity-0 pointer-events-none invisible'
              } ${isFocusDimmed && isHeaderExpanded ? 'opacity-30 hover:opacity-100' : ''}`
            : `sticky top-0 left-0 right-0 z-50 min-h-14 h-auto pt-safe w-full border-b border-white/[0.09] ${
                isEcoMode ? 'bg-[#171A21]' : 'bg-[#111520]/78 backdrop-blur-2xl backdrop-saturate-[160%]'
              } px-3 sm:px-4 xl:px-5 flex items-center justify-between gap-2 select-none text-xs`
        }`}
      >
        {/* Brand & Plan Badge */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0 min-w-0">
          <button
            type="button"
            onClick={() => handleNavigate('/')}
            className="min-h-[44px] md:min-h-0 md:h-9 flex items-center gap-1.5 sm:gap-2 text-[#ECEFF4] hover:opacity-90 transition cursor-pointer"
            title="Về trang chủ PomoFocus"
          >
            <PomoFocusLogo size={isWorkspace ? 18 : 24} showWordmark={true} wordmarkClassName="inline-block text-xs font-bold text-white tracking-tight" />
          </button>

          {isAuthenticated && (isProAccount || isLifetimeAccount || isOwner || hasVipAccess(user)) && (
          <button
            type="button"
            onClick={() => handleNavigate('/billing')}
            data-testid="header-plan-badge"
            className={`hidden sm:inline-flex px-2 py-0.5 rounded-full text-[9px] font-mono font-medium tracking-wide border cursor-pointer transition shrink-0 whitespace-nowrap ${
              badgeInfo.tier === 'debug'
                ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                : isLifetimeAccount
                ? 'border-zinc-500/40 bg-zinc-700/10 text-zinc-300 shadow-sm'
                : 'border-zinc-500/30 bg-zinc-700/10 text-zinc-300'
            }`}
            title={badgeInfo.tier === 'debug' ? 'Tài khoản Debug nội bộ (mở toàn bộ tính năng, không phải gói Pro)' : 'Xem chi tiết gói dịch vụ'}
          >
            <span className="hidden sm:inline">{effectiveBadge}</span>
            <span className="sm:hidden">{badgeInfo.tier === 'debug' ? 'DBG' : isLifetimeAccount ? 'PRO ★' : 'PRO'}</span>
          </button>
        )}
        </div>

        {/* Desktop Navigation Links (>= xl) */}
        <nav className="hidden xl:flex items-center gap-1 xl:gap-1.5 py-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.path === '/app'
                ? currentPath === '/app'
                : item.path.startsWith('/rooms')
                ? currentPath.startsWith('/rooms')
                : currentPath === item.path;

            return (
              <button
                key={item.path}
                type="button"
                data-testid={item.testId}
                onClick={() => handleNavigate(item.path)}
                className={`flex items-center gap-1.5 h-8 px-2.5 rounded-lg transition cursor-pointer shrink-0 whitespace-nowrap text-[11px] ${
                  isActive
                    ? 'bg-white/[0.09] text-white font-medium border border-white/[0.10]'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.05] border border-transparent'
                }`}
              >
                <Icon size={13} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* User Actions & Mobile Toggle (giữ hiển thị trên Header mở rộng vì AI drawer nằm bên dưới top-14/top-16) */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 transition-all duration-200 opacity-100">
          {/* Nút Ghim Header (Pin) chỉ hiển thị khi ở /app */}
          {isWorkspace && (
            <button
              type="button"
              data-testid="header-pin-btn"
              onClick={togglePinHeader}
              className={`h-9 w-9 flex items-center justify-center rounded-lg border transition cursor-pointer shrink-0 ${
                isHeaderPinned
                  ? 'bg-white/[0.10] text-white border-white/[0.16]'
                  : 'bg-white/[0.04] text-zinc-400 hover:text-white hover:bg-white/[0.08] border-white/[0.08]'
              }`}
              title={isHeaderPinned ? 'Bỏ ghim Header (Bật tự động ẩn)' : 'Ghim cố định Header'}
              aria-label="Ghim Header"
            >
              <Pin size={14} className={isHeaderPinned ? 'rotate-45' : ''} />
            </button>
          )}
          {/* Nút Thu gọn Header về Viên nang khi ở /app */}
          {isWorkspace && (
            <button
              type="button"
              data-testid="header-collapse-btn"
              onClick={() => setHeaderExpanded(false)}
              className="flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] text-zinc-300 hover:text-white border border-white/[0.08] text-[11px] font-medium transition cursor-pointer active:scale-95 shrink-0"
              title="Thu gọn header thành viên nang"
              aria-label="Thu gọn header"
            >
              <ChevronUp size={13} className="text-zinc-400 shrink-0" />
              <span className="hidden sm:inline">Thu gọn</span>
            </button>
          )}

          {/* AI Study Companion Quick HUD */}
          <button
            type="button"
            data-testid="header-ai-btn"
            aria-label={
              isVipOrOwner
                ? 'Đặc quyền Chủ sở hữu: Credits vô hạn'
                : isWorkspace
                  ? 'Mở Trợ lý AI Companion'
                  : 'Xem số dư và nạp AI Credits'
            }
            onClick={(e) => {
              e.stopPropagation();
              if (isWorkspace) {
                useAiStore.getState().toggleOpen();
              } else {
                useAiStore.getState().openTopupModal();
              }
            }}
            className="flex items-center gap-1.5 min-h-[44px] h-11 md:min-h-0 md:h-9 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.10] text-[#ECEFF4] font-medium text-xs border border-white/[0.09] transition active:scale-95 cursor-pointer shadow-none shrink-0 whitespace-nowrap"
            title={
              isVipOrOwner
                ? 'Đặc quyền Chủ sở hữu: ⚡ ∞ / Vô Hạn'
                : isWorkspace
                  ? `Mở Trợ lý AI Companion (${safeCreditsNum.toLocaleString('vi-VN')}⚡)`
                  : `Xem số dư & nạp AI Credits (${safeCreditsNum.toLocaleString('vi-VN')}⚡)`
            }
          >
            <Zap size={13} className="text-[#60A5FA] fill-[#60A5FA]/20 shrink-0 stroke-[1.75]" />
            <span className="font-medium text-[#ECEFF4] sm:hidden tabular-nums">{capsuleCreditsLabel}</span>
            <span className="font-medium text-[#ECEFF4] hidden sm:inline tabular-nums">{displayCredits}</span>
          </button>

          {/* Quick jump to workspace button when outside /app */}
          {!isWorkspace && (
            <button
              type="button"
              data-testid="header-enter-workspace-btn"
              onClick={() => handleNavigate('/app')}
              className="hidden md:flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-semibold text-xs transition active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Layout size={13} className="shrink-0" />
              <span className="inline">Mở Workspace</span>
            </button>
          )}

          {/* User state: Avatar Dropdown when logged in, or Login button when guest */}
          {isAuthenticated && user ? (
            <div className="relative" ref={dropdownRef}>
              {/* Circular Avatar Trigger */}
              <button
                type="button"
                data-testid="header-user-avatar-btn"
                onClick={handleAvatarClick}
                className={`min-h-[44px] h-11 md:min-h-0 md:h-9 flex items-center gap-2 pl-1.5 pr-2.5 rounded-lg transition cursor-pointer shrink-0 border text-xs ${
                  isUserDropdownOpen
                    ? 'bg-white/[0.12] border-white/[0.20] text-[#ECEFF4]'
                    : 'bg-white/[0.05] hover:bg-white/[0.10] border-white/[0.09] text-[#ECEFF4]'
                }`}
                title="Tài khoản & cài đặt"
                aria-label="Tài khoản và menu"
                aria-expanded={isUserDropdownOpen}
                aria-haspopup="menu"
              >
                <UserAvatar
                  user={user}
                  size="xs"
                  ring="ring-1 ring-zinc-700"
                  alt={user.displayName}
                  testId="desktop-header-profile-avatar"
                />
                <span className="text-xs font-medium truncate hidden md:inline-block max-w-[130px] xl:max-w-[160px]">
                  <UiLabel text={user.displayName} />
                </span>
                <ChevronDown
                  size={12}
                  className={`text-neutral-400 transition-transform duration-200 hidden xs:inline-block ${
                    isUserDropdownOpen ? 'rotate-180 text-white' : ''
                  }`}
                />
              </button>

              {/* User Dropdown Menu */}
              {isUserDropdownOpen && (
                <div
                  data-testid="header-user-dropdown"
                  className="absolute right-0 top-full mt-2 w-64 rounded-2xl border border-zinc-800 bg-zinc-950/95 backdrop-blur-xl p-2 shadow-2xl z-[60] animate-in fade-in zoom-in-95 duration-150"
                >
                  {/* Mini Header Profile Info */}
                  <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/5 flex items-center gap-2.5 mb-1.5">
                    <UserAvatar
                      user={user}
                      size="sm"
                      ring="ring-1 ring-zinc-700"
                      alt={user.displayName}
                      testId="dropdown-user-avatar"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate">
                        <UiLabel text={user.displayName} />
                      </div>
                      <div className="text-[10px] text-zinc-400 font-mono truncate">
                        {user.email}
                      </div>
                    </div>
                    <span
                      data-testid="header-user-badge"
                      className={`px-1.5 py-0.5 rounded-md text-[9px] font-semibold border shrink-0 ${
                        badgeInfo.tier === 'founder'
                          ? 'bg-zinc-700/20 text-zinc-300 border-zinc-400/40'
                          : badgeInfo.tier === 'debug'
                          ? 'bg-amber-500/15 text-amber-200 border-amber-400/40 font-mono'
                          : badgeInfo.tier === 'pro'
                          ? 'bg-zinc-700/20 text-zinc-300 border-zinc-500/30'
                          : 'bg-white/10 text-neutral-300 border-white/10'
                      }`}
                    >
                      {effectiveBadge}
                    </span>
                  </div>

                  {/* Dropdown Options */}
                  <div className="space-y-0.5">
                    {/* Lối tắt điều hướng nhanh */}








                    <div className="border-t border-white/10 my-1.5" />

                    {canAccessAdmin && (
                      <button
                        type="button"
                        data-testid="header-user-admin-btn"
                        onClick={() => handleNavigate('/admin')}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-neutral-200 hover:text-white hover:bg-white/10 transition cursor-pointer text-left"
                      >
                        <Shield size={14} className="text-[#60A5FA] shrink-0" />
                        <span className="font-medium">Quản trị hệ thống</span>
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid="header-user-profile-btn"
                      onClick={() => handleNavigate('/profile')}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-neutral-200 hover:text-white hover:bg-white/10 transition cursor-pointer text-left"
                    >
                      <User size={14} className="text-zinc-400 shrink-0" />
                      <span className="font-medium">Hồ sơ cá nhân &amp; avatar</span>
                    </button>

                    <button
                      type="button"
                      data-testid="header-user-settings-btn"
                      onClick={() => {
                        setIsUserDropdownOpen(false);
    setMobileHeaderOpen(false);
    setHeaderExpanded(false);
                        if (isWorkspace) {
                          useLayoutStore.getState().openWidget('settings');
                        } else {
                          handleNavigate('/settings');
                        }
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-neutral-200 hover:text-white hover:bg-white/10 transition cursor-pointer text-left"
                    >
                      <Settings size={14} className="text-zinc-400 shrink-0" />
                      <span className="font-medium">Cài đặt hệ thống</span>
                    </button>

                    <button
                      type="button"
                      data-testid="header-user-security-btn"
                      onClick={() => handleNavigate('/account/security')}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-neutral-200 hover:text-white hover:bg-white/10 transition cursor-pointer text-left"
                    >
                      <Shield size={14} className="text-zinc-400 shrink-0" />
                      <span className="font-medium">Bảo mật &amp; phiên đăng nhập</span>
                    </button>

                    <button
                      type="button"
                      data-testid="header-user-privacy-btn"
                      onClick={() => handleNavigate('/privacy-data')}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-neutral-200 hover:text-white hover:bg-white/10 transition cursor-pointer text-left"
                    >
                      <Database size={14} className="text-zinc-400 shrink-0" />
                      <span className="font-medium">Quyền riêng tư &amp; dữ liệu</span>
                    </button>

                                      </div>

                  <div className="border-t border-white/10 my-1.5" />

                  {/* Logout item triggers Confirm Modal */}
                  <button
                    type="button"
                    data-testid="header-logout-btn"
                    onClick={() => {
                      setIsUserDropdownOpen(false);
    setMobileHeaderOpen(false);
    setHeaderExpanded(false);
                      setIsLogoutModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition cursor-pointer text-left font-medium"
                  >
                    <LogOut size={14} className="shrink-0" />
                    <span>Đăng xuất tài khoản</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              id="header-login-btn"
              data-testid="header-login-btn"
              onClick={handleHeaderLoginClick}
              className="min-h-[44px] h-11 md:min-h-0 md:h-9 flex items-center gap-1.5 px-3.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.10] text-[#ECEFF4] text-xs font-medium transition cursor-pointer whitespace-nowrap border border-white/[0.14] active:scale-95"
              title="Đăng nhập tài khoản hoặc mở menu tiện ích"
            >
              <User size={13} className="text-[#A1A9B8] shrink-0" />
              <span>Đăng nhập</span>
            </button>
          )}

          {/* Nút Hamburger Menu ☰ trên Web Mobile (44x44px chuẩn HIG, luôn hiện ở mọi route kể cả /download và khi đã đăng nhập) */}
          <button
            type="button"
            id="header-mobile-menu-btn"
            data-testid="header-mobile-menu-btn"
            onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            className="xl:hidden w-11 h-11 min-w-[44px] min-h-[44px] md:w-9 md:h-9 md:min-w-0 md:min-h-0 flex items-center justify-center rounded-lg bg-white/[0.05] hover:bg-white/[0.10] text-zinc-200 hover:text-white border border-white/[0.09] transition cursor-pointer shrink-0 active:scale-95"
            title="Menu điều hướng"
            aria-label="Menu điều hướng"
            aria-expanded={isMobileMenuOpen}
          >
            {isMobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </header>

      {/* ========================================================================= */}
      {/* MOBILE SLIDE-DOWN DROPDOWN MENU (LINEAR / LIFEAT SOFT DROPDOWN)           */}
      {/* ========================================================================= */}

      {/* 1. Lớp phủ mờ bắt sự kiện click outside */}
      <div
        data-testid="mobile-drawer-backdrop"
        className={`fixed inset-0 z-40 bg-black/50 backdrop-blur-md transition-opacity duration-200 ${
          isMobileMenuOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none invisible'
        }`}
        onClick={() => setIsMobileMenuOpen(false)}
        aria-hidden="true"
      />

      {/* 2. Menu Header dạng Thả Xuống (Apple Liquid Glass Drawer) định vị tại top-16 right-3 w-64 */}
      <div
        id="mobile-slidedown-menu"
        data-testid="mobile-navigation-drawer"
        role="dialog"
        aria-modal="true"
        aria-hidden={!isMobileMenuOpen}
        aria-label="Menu điều hướng"
        className={`xl:hidden fixed top-16 right-3 sm:right-6 w-64 max-h-[calc(100dvh-76px)] overflow-y-auto z-[60] bg-zinc-950/92 backdrop-blur-2xl border border-white/[0.12] rounded-2xl shadow-2xl p-2 flex flex-col gap-1 transition-all duration-200 ease-out origin-top select-none ${
          isMobileMenuOpen
            ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 scale-95 -translate-y-2 pointer-events-none invisible'
        }`}
      >
        {/* Danh sách các trang Web Mobile Portal */}
        <nav className="flex flex-col space-y-0.5">
          <button
            type="button"
            data-testid="mobile-drawer-link-home"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleNavigate('/');
            }}
            className={`w-full min-h-[44px] flex items-center justify-between py-2.5 px-3 rounded-xl text-sm font-medium transition cursor-pointer text-left ${
              currentPath === '/'
                ? 'bg-white/10 text-white font-semibold'
                : 'text-zinc-100 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Home size={16} className={currentPath === '/' ? 'text-white' : 'text-zinc-400'} />
              <span>Trang chủ</span>
            </div>
            {currentPath === '/' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            data-testid="mobile-drawer-link-app"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleNavigate(isMobileViewport ? '/app?desktop=1' : '/app');
            }}
            className={`w-full min-h-[44px] flex items-center justify-between py-2.5 px-3 rounded-xl text-sm font-medium transition cursor-pointer text-left ${
              currentPath === '/app'
                ? 'bg-white/10 text-white font-semibold'
                : 'text-zinc-100 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Layout size={16} className={currentPath === '/app' ? 'text-white' : 'text-zinc-400'} />
              <span>{isMobileViewport ? 'Mở bản Web đầy đủ' : 'Workspace'}</span>
            </div>
            {currentPath === '/app' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            data-testid="mobile-drawer-link-rooms"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleNavigate('/rooms');
            }}
            className={`w-full min-h-[44px] md:min-h-0 md:h-9 flex items-center justify-between px-3 rounded-lg text-sm md:text-xs font-medium transition cursor-pointer text-left ${
              currentPath.startsWith('/rooms')
                ? 'bg-white/10 text-white font-semibold'
                : 'text-zinc-200 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Users size={15} className={currentPath.startsWith('/rooms') ? 'text-white' : 'text-zinc-400'} />
              <span>Phòng học (Meet)</span>
            </div>
            {currentPath.startsWith('/rooms') && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            data-testid="mobile-drawer-link-calendar"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleNavigate('/calendar');
            }}
            className={`w-full min-h-[44px] md:min-h-0 md:h-9 flex items-center justify-between px-3 rounded-lg text-sm md:text-xs font-medium transition cursor-pointer text-left ${
              currentPath === '/calendar'
                ? 'bg-white/10 text-white font-semibold'
                : 'text-zinc-200 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Calendar size={15} className={currentPath === '/calendar' ? 'text-white' : 'text-zinc-400'} />
              <span>Lịch</span>
            </div>
            {currentPath === '/calendar' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            data-testid="mobile-drawer-link-stats"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleNavigate('/stats');
            }}
            className={`w-full min-h-[44px] md:min-h-0 md:h-9 flex items-center justify-between px-3 rounded-lg text-sm md:text-xs font-medium transition cursor-pointer text-left ${
              currentPath === '/stats'
                ? 'bg-white/10 text-white font-semibold'
                : 'text-zinc-200 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <BarChart3 size={15} className={currentPath === '/stats' ? 'text-white' : 'text-zinc-400'} />
              <span>Thống kê</span>
            </div>
            {currentPath === '/stats' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            data-testid="mobile-drawer-link-help"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleNavigate('/help');
            }}
            className={`w-full min-h-[44px] md:min-h-0 md:h-9 flex items-center justify-between px-3 rounded-lg text-sm md:text-xs font-medium transition cursor-pointer text-left ${
              currentPath === '/help'
                ? 'bg-white/10 text-white font-semibold'
                : 'text-zinc-200 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <HelpCircle size={15} className={currentPath === '/help' ? 'text-white' : 'text-zinc-400'} />
              <span>Trợ giúp</span>
            </div>
            {currentPath === '/help' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            data-testid="mobile-drawer-link-contact"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleNavigate('/contact');
            }}
            className={`w-full min-h-[44px] md:min-h-0 md:h-9 flex items-center justify-between px-3 rounded-lg text-sm md:text-xs font-medium transition cursor-pointer text-left ${
              currentPath === '/contact'
                ? 'bg-white/10 text-white font-semibold'
                : 'text-zinc-200 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Mail size={15} className={currentPath === '/contact' ? 'text-white' : 'text-zinc-400'} />
              <span>Liên hệ</span>
            </div>
            {currentPath === '/contact' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>

          {canAccessAdmin && (
            <button
              type="button"
              data-testid="mobile-drawer-link-admin"
              onClick={() => {
                setIsMobileMenuOpen(false);
                handleNavigate('/admin');
              }}
              className={`w-full min-h-[44px] flex items-center justify-between py-2.5 px-3 rounded-xl text-sm font-medium transition cursor-pointer text-left ${
                currentPath === '/admin'
                  ? 'bg-white/10 text-white font-semibold'
                  : 'text-zinc-100 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Shield size={16} className={currentPath === '/admin' ? 'text-white' : 'text-[#60A5FA]'} />
                <span>Quản trị hệ thống</span>
              </div>
              {currentPath === '/admin' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
            </button>
          )}

          <button
            type="button"
            data-testid="mobile-drawer-link-profile"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleNavigate('/profile');
            }}
            className={`w-full min-h-[44px] flex items-center justify-between py-2.5 px-3 rounded-xl text-sm font-medium transition cursor-pointer text-left ${
              currentPath === '/profile'
                ? 'bg-white/10 text-white font-semibold'
                : 'text-zinc-100 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <User size={16} className={currentPath === '/profile' ? 'text-white' : 'text-zinc-400'} />
              <span>Tài khoản</span>
            </div>
            {currentPath === '/profile' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            data-testid="mobile-drawer-link-billing"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleNavigate('/billing');
            }}
            className={`w-full min-h-[44px] flex items-center justify-between py-2.5 px-3 rounded-xl text-sm font-medium transition cursor-pointer text-left ${
              currentPath === '/billing'
                ? 'bg-white/10 text-white font-semibold'
                : 'text-zinc-100 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Gem size={16} className={currentPath === '/billing' ? 'text-white' : 'text-zinc-400'} />
              <span>Gói &amp; Credits</span>
            </div>
            {currentPath === '/billing' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            data-testid="mobile-drawer-link-security"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleNavigate('/account/security');
            }}
            className={`w-full min-h-[44px] flex items-center justify-between py-2.5 px-3 rounded-xl text-sm font-medium transition cursor-pointer text-left ${
              currentPath === '/account/security' || currentPath === '/security'
                ? 'bg-white/10 text-white font-semibold'
                : 'text-zinc-100 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Lock size={16} className={currentPath === '/account/security' || currentPath === '/security' ? 'text-white' : 'text-zinc-400'} />
              <span>Bảo mật</span>
            </div>
            {(currentPath === '/account/security' || currentPath === '/security') && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            data-testid="mobile-drawer-link-download"
            onClick={() => {
              setIsMobileMenuOpen(false);
              handleNavigate('/download');
            }}
            className={`w-full min-h-[44px] flex items-center justify-between py-2.5 px-3 rounded-xl text-sm font-medium transition cursor-pointer text-left ${
              isDownloadPage
                ? 'bg-white/10 text-white font-semibold'
                : 'text-zinc-100 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Download size={16} className={isDownloadPage ? 'text-white' : 'text-zinc-400'} />
              <span>Tải APK</span>
            </div>
            {isDownloadPage && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>
        </nav>

        {/* Chân menu: Nút Đăng Nhập / Đăng Ký hoặc Thẻ profile + Đăng xuất */}
        {isAuthenticated && user ? (
          <div className="pt-2 mt-1 border-t border-zinc-800/80 space-y-1.5">
            <div className="p-2 rounded-xl bg-zinc-900/90 border border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <UserAvatar
                  user={user}
                  size="sm"
                  ring="ring-1 ring-zinc-700"
                  alt={user.displayName}
                  testId="drawer-user-avatar"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate"><UiLabel text={user.displayName} /></div>
                  <div className="text-[9px] text-zinc-400 font-mono truncate">{user.email}</div>
                </div>
              </div>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[8px] font-semibold border shrink-0 ${
                  badgeInfo.tier === 'debug'
                    ? 'bg-amber-500/15 text-amber-200 border-amber-400/40 font-mono'
                    : isLifetimeAccount
                    ? 'bg-zinc-950 text-zinc-300 border-zinc-400/40'
                    : isProAccount
                    ? 'bg-zinc-950 text-zinc-300 border-zinc-500/30'
                    : 'bg-zinc-950 text-zinc-400 border-zinc-800'
                }`}
              >
                {effectiveBadge}
              </span>
            </div>

            <button
              type="button"
              data-testid="drawer-logout-btn"
              onClick={() => {
                setIsMobileMenuOpen(false);
                setIsLogoutModalOpen(true);
              }}
              className="w-full min-h-[44px] h-11 flex items-center justify-center gap-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 text-xs font-medium transition cursor-pointer active:scale-98"
            >
              <LogOut size={13} />
              <span>Đăng xuất</span>
            </button>
          </div>
        ) : (
          <div className="pt-2 mt-1 border-t border-zinc-800/80">
            <button
              type="button"
              id="mobile-menu-login-btn"
              data-testid="mobile-menu-login-btn"
              onClick={() => {
                setIsMobileMenuOpen(false);
                handleNavigate('/login');
              }}
              className="w-full min-h-[44px] h-11 flex items-center justify-center gap-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-900 font-semibold text-sm transition active:scale-98 shadow-md cursor-pointer"
            >
              <User size={15} className="shrink-0" />
              <span>Đăng nhập / đăng ký</span>
            </button>
          </div>
        )}
      </div>

      {/* Confirm Logout Dialog (Modal) */}
      {isLogoutModalOpen && (
        <div
          data-testid="confirm-logout-modal-backdrop"
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsLogoutModalOpen(false);
          }}
        >
          <div
            data-testid="confirm-logout-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-dialog-title"
            className="relative max-w-sm w-full rounded-3xl border border-white/15 bg-[#101319] p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.15),0_24px_64px_rgba(0,0,0,0.6)] text-left select-none animate-in zoom-in-95 duration-150"
          >
            <div className="w-11 h-11 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mb-4">
              <LogOut size={20} className="-translate-y-[0.5px]" />
            </div>

            <h3 id="logout-dialog-title" className="text-base sm:text-lg font-bold text-white tracking-tight">
              Đăng xuất
            </h3>
            <p className="text-xs sm:text-sm text-zinc-400 mt-2 leading-relaxed">
              Bạn có chắc chắn muốn đăng xuất khỏi tài khoản không? Mọi dữ liệu đã lưu trữ cục bộ và đồng bộ sẽ được bảo toàn an toàn.
            </p>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                data-testid="btn-cancel-logout"
                onClick={() => setIsLogoutModalOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-zinc-700 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] active:opacity-90 cursor-pointer min-h-[44px] flex items-center justify-center"
              >
                Hủy
              </button>
              <button
                type="button"
                data-testid="confirm-logout-btn"
                onClick={handleConfirmLogout}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] active:opacity-90 cursor-pointer shadow-lg shadow-rose-600/30 flex items-center justify-center gap-1.5 min-h-[44px]"
              >
                <LogOut size={13} className="-translate-y-[0.5px]" />
                <span>Đăng xuất</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Logout Success Toast */}
      {showLogoutToast && (
        <div
          data-testid="logout-success-toast"
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-80 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900/95 border border-zinc-500/30 text-zinc-300 text-xs shadow-2xl backdrop-blur-xl animate-in fade-in slide-in-from-bottom-2 duration-200"
        >
          <CheckCircle2 size={15} className="text-zinc-300 shrink-0" />
          <span className="font-medium text-white">Đã đăng xuất thành công.</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. MODAL / ACTION DRAWER TIỆN ÍCH DÀNH CHO KHÁCH (Z-[100])                  */}
      {/* ========================================================================= */}
      {isGuestMenuOpen && (
        <>
          <div
            data-testid="guest-quick-menu-backdrop"
            onClick={() => setIsGuestMenuOpen(false)}
            className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm transition-opacity duration-200 animate-in fade-in"
            aria-hidden="true"
          />
          <div
            data-testid="guest-quick-menu-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Tài khoản và menu tiện ích khách"
            className="fixed bottom-0 left-0 right-0 sm:bottom-auto sm:top-16 sm:right-6 sm:left-auto sm:w-80 z-[100] bg-[#101319] border border-white/15 rounded-t-3xl sm:rounded-2xl shadow-2xl p-4 sm:p-5 flex flex-col gap-3 animate-in slide-in-from-bottom sm:slide-in-from-top-2 duration-200 select-none"
          >
            {/* Mobile Drag Indicator */}
            <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mb-1 sm:hidden cursor-pointer" onClick={() => setIsGuestMenuOpen(false)} />

            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-zinc-700/15 border border-zinc-500/30 text-zinc-300 flex items-center justify-center font-bold text-xs shrink-0">
                  <User size={16} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <span>Chế độ khách</span>
                    <span className="px-1.5 py-0.5 rounded bg-white/10 text-zinc-300 text-[10px] font-mono border border-white/10 inline-flex items-center gap-1">
                      <span>50</span>
                      <Zap size={9} className="stroke-[1.5] text-zinc-300" />
                    </span>
                  </div>
                  <div className="text-[10px] text-zinc-400">Chọn thao tác hoặc nâng cấp</div>
                </div>
              </div>
              <button
                type="button"
                data-testid="guest-menu-close-btn"
                onClick={() => setIsGuestMenuOpen(false)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                aria-label="Đóng"
              >
                <X size={16} />
              </button>
            </div>

            {/* Quick Menu Options */}
            <div className="space-y-1.5">
              {/* 1. Đăng Nhập / Đăng Ký */}
              <button
                type="button"
                data-testid="guest-menu-login-btn"
                onClick={() => {
                  setIsGuestMenuOpen(false);
                  handleNavigate('/login');
                }}
                className="w-full flex items-center gap-3 p-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] active:scale-95 border border-white/10 transition cursor-pointer text-left group"
              >
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-zinc-700/20 text-zinc-300 group-hover:bg-zinc-700/30 transition shrink-0">
                  <User size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white group-hover:text-zinc-300 transition">
                    Đăng nhập / đăng ký
                  </div>
                  <div className="text-[10px] text-zinc-400 leading-tight">
                    Đồng bộ dữ liệu giữa các thiết bị
                  </div>
                </div>
              </button>

              {/* 2. Bảng Giá PRO */}
              <button
                type="button"
                data-testid="guest-menu-billing-btn"
                onClick={() => {
                  setIsGuestMenuOpen(false);
                  handleNavigate('/billing');
                }}
                className="w-full flex items-center gap-3 p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] active:scale-95 border border-white/10 transition cursor-pointer text-left group"
              >
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-zinc-700/20 text-zinc-300 group-hover:bg-zinc-700/30 transition shrink-0">
                  <CreditCard size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white group-hover:text-zinc-300 transition">
                    Bảng giá PRO &amp; VIP
                  </div>
                  <div className="text-[10px] text-zinc-400 leading-tight">
                    Khám phá gói hội viên, mở khóa tính năng cao cấp
                  </div>
                </div>
              </button>

              {/* 3. Cài Đặt Giao Diện */}
              <button
                type="button"
                data-testid="guest-menu-settings-btn"
                onClick={() => {
                  setIsGuestMenuOpen(false);
                  setMobileHeaderOpen(false);
                  setHeaderExpanded(false);
                  useLayoutStore.getState().openWidget('settings');
                  if (useLayoutStore.getState().isMobile) {
                    useLayoutStore.getState().setActiveMobileTab('settings');
                    setTimeout(() => {
                      document.querySelector('[data-testid="widget-container-settings"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }, 60);
                  }
                }}
                className="w-full flex items-center gap-3 p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] active:scale-95 border border-white/10 transition cursor-pointer text-left group"
              >
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-zinc-700/20 text-zinc-300 group-hover:bg-zinc-700/30 transition shrink-0">
                  <Settings size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white group-hover:text-zinc-300 transition">
                    Cài đặt giao diện
                  </div>
                  <div className="text-[10px] text-zinc-400 leading-tight">
                    Tùy chỉnh đồng hồ, âm thanh lofi, kính mờ &amp; widget
                  </div>
                </div>
              </button>

              {/* 4. Về Trang Chủ */}
              <button
                type="button"
                data-testid="guest-menu-home-btn"
                onClick={() => {
                  setIsGuestMenuOpen(false);
                  handleNavigate('/');
                }}
                className="w-full flex items-center gap-3 p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] active:scale-95 border border-white/10 transition cursor-pointer text-left group"
              >
                <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-zinc-700/20 text-zinc-300 group-hover:bg-zinc-700/30 transition shrink-0">
                  <Home size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white group-hover:text-zinc-300 transition">
                    Về trang chủ
                  </div>
                  <div className="text-[10px] text-zinc-400 leading-tight">
                    Tìm hiểu tính năng, phương pháp Pomodoro &amp; cộng đồng
                  </div>
                </div>
              </button>
            </div>
          </div>
        </>
      )}

    </>
  );
};

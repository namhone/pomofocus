import React, { useState, useEffect, useRef } from 'react';
import { Shield, ChevronRight, X } from 'lucide-react';
import { useRouter } from '../services/router';
import { Capacitor } from '@capacitor/core';
import { useDeviceDetection } from '../hooks/useDeviceDetection';
import { useLayoutStore } from '../stores/useLayoutStore';
import { useAiStore } from '../stores/useAiStore';

export const CONSENT_STORAGE_KEY = 'pomofocus_consent_v1';

export const CookieConsentBanner: React.FC = () => {
  const router = useRouter();
  const { isNativeCapacitor } = useDeviceDetection();
  const [isVisible, setIsVisible] = useState(false);
  const bannerRef = useRef<HTMLElement | null>(null);

  const isNative =
    isNativeCapacitor ||
    Capacitor.isNativePlatform() ||
    (typeof window !== 'undefined' && Boolean((window as any).Capacitor?.isNativePlatform?.()));
  const isRoomRoute = router.currentRoute.pathname.startsWith('/rooms/');
  const isWorkspace = router.currentRoute.pathname === '/app';
  const dockPosition = useLayoutStore((s) => s.dockPosition);
  const isAiOpen = useAiStore((s) => s.isOpen);
  const shouldRender = !isNative && isVisible && !isRoomRoute;

  const desktopPositionClass =
    isWorkspace && isAiOpen
      ? 'sm:bottom-6 sm:left-6 sm:right-auto'
      : isWorkspace && dockPosition === 'right'
      ? 'sm:bottom-6 sm:left-auto sm:right-24'
      : isWorkspace && dockPosition === 'bottom-right'
      ? 'sm:bottom-24 sm:left-6 sm:right-auto'
      : isWorkspace
      ? 'sm:bottom-24 sm:left-auto sm:right-6'
      : 'sm:bottom-4 sm:left-auto sm:right-6';

  useEffect(() => {
    try {
      if (Capacitor.isNativePlatform() || (typeof window !== 'undefined' && Boolean((window as any).Capacitor?.isNativePlatform?.()))) {
        return;
      }
      const consent = localStorage.getItem(CONSENT_STORAGE_KEY);
      if (!consent) {
        // Trì hoãn nhẹ 800ms để trải nghiệm mượt mà không chặn giao diện tức thì
        const timer = setTimeout(() => setIsVisible(true), 800);
        return () => clearTimeout(timer);
      }
    } catch {
      // LocalStorage không khả dụng (Private browsing)
    }
  }, []);

  // Kỹ thuật C43 WCAG 2.4.11: Đảm bảo banner ở đáy không che phần tử đang focus bàn phím
  // Lưu ý: html & body đang fixed inset-0 overflow-hidden (#root là scroll container 100% height),
  // tuyệt đối KHÔNG đặt padding-bottom lên html/body để tránh co chiều cao #root tạo dải đen ở đáy màn hình.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!shouldRender) {
      document.documentElement.style.removeProperty('scroll-padding-bottom');
      const rootEl = document.getElementById('root');
      if (rootEl) {
        rootEl.style.removeProperty('scroll-padding-bottom');
      }
      return;
    }

    const applyPadding = () => {
      const h = bannerRef.current?.offsetHeight || 168;
      const safePad = `${h + 24}px`;
      document.documentElement.style.scrollPaddingBottom = safePad;
      const rootEl = document.getElementById('root');
      if (rootEl) {
        rootEl.style.scrollPaddingBottom = safePad;
      }
    };

    applyPadding();
    const ro = typeof ResizeObserver !== 'undefined' && bannerRef.current ? new ResizeObserver(applyPadding) : null;
    if (ro && bannerRef.current) ro.observe(bannerRef.current);

    return () => {
      ro?.disconnect();
      document.documentElement.style.removeProperty('scroll-padding-bottom');
      const rootEl = document.getElementById('root');
      if (rootEl) {
        rootEl.style.removeProperty('scroll-padding-bottom');
      }
    };
  }, [shouldRender]);

  const handleAccept = () => {
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, 'accepted');
    } catch {
      // Bỏ qua lỗi lưu
    }
    setIsVisible(false);
  };

  const handleDecline = () => {
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, 'declined');
    } catch {
      // Bỏ qua lỗi lưu
    }
    setIsVisible(false);
  };

  const handleClose = () => {
    // Đóng tạm thời banner mà KHÔNG ghi nhận là đồng ý (Điều 9 khoản 4 điểm d Luật 91/2025/QH15)
    setIsVisible(false);
  };

  const handleOpenPrivacy = () => {
    router.navigate('/privacy');
  };

  if (!shouldRender) return null;

  return (
    <aside
      ref={bannerRef}
      data-testid="cookie-consent-banner"
      role="region"
      aria-label="Thông báo bảo vệ dữ liệu và cookie"
      className={`lg-surface-regular lg-rim-ring lg-materialize fixed bottom-3 left-3 right-3 ${desktopPositionClass} sm:max-w-md z-40 p-4 rounded-[24px] text-[#ECEFF4] select-none`}
    >
      <div className="space-y-2.5 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-[#ECEFF4] tracking-wide flex items-center gap-2 min-w-0">
            <Shield size={18} className="text-[#93C5FD] stroke-[1.75] shrink-0" />
            <span className="truncate">Bảo vệ dữ liệu &amp; quyền riêng tư</span>
          </h4>
          <button
            type="button"
            data-testid="consent-close-btn"
            onClick={handleClose}
            aria-label="Đóng thông báo (không đồng ý)"
            className="w-11 h-11 min-w-[44px] min-h-[44px] -mr-2.5 -mt-2.5 -mb-2 flex items-center justify-center rounded-xl text-[#A1A9B8] hover:text-[#ECEFF4] hover:bg-[#29303D] transition cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <p className="text-[11px] text-[#A1A9B8] leading-relaxed text-pretty">
          PomoFocus lưu công việc và cài đặt ngay trên thiết bị để bạn dùng được cả khi mất mạng, tuân thủ Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 và Nghị định 356/2025/NĐ-CP.{' '}
          <button
            type="button"
            data-testid="consent-details-btn"
            onClick={handleOpenPrivacy}
            className="inline-flex items-center min-h-[44px] px-1 gap-0.5 text-[11px] font-medium text-white/90 hover:text-white underline decoration-white/30 underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer align-baseline"
          >
            <span>Xem chính sách</span>
            <ChevronRight size={12} className="shrink-0" />
          </button>
        </p>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            data-testid="consent-decline-btn"
            onClick={handleDecline}
            className="min-h-[42px] px-3 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border-0 text-[#F5F5F7] text-xs font-medium whitespace-nowrap shrink-0 active:scale-95 transition cursor-pointer flex items-center justify-center"
          >
            Từ chối
          </button>
          <button
            type="button"
            data-testid="consent-accept-btn"
            onClick={handleAccept}
            className="min-h-[42px] px-3 py-2 rounded-full bg-[#F5F5F7] hover:bg-white text-[#09090b] text-xs font-semibold whitespace-nowrap shrink-0 active:scale-95 transition cursor-pointer flex items-center justify-center shadow-sm"
          >
            Đồng ý &amp; tiếp tục
          </button>
        </div>
      </div>
    </aside>
  );
};

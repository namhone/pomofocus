import React, { useEffect, useRef } from 'react';
import { ArrowRight, Download, Home, LogIn, Monitor, Smartphone, UserRound } from 'lucide-react';
import { Link, useRouter } from '../services/router';
import { useAuthStore } from '../stores/useAuthStore';
import { PlatformHeader } from './PlatformHeader';

export const MobileWebPortal: React.FC = () => {
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const user = useAuthStore((s) => s.user);
  const isGuest = !isAuthenticated || !user;
  const fullWebHref = router.currentRoute.path.startsWith('/rooms')
    ? `${router.currentRoute.path}?desktop=1`
    : '/app?desktop=1';

  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  const action = 'min-h-[48px] min-w-[44px] px-4 py-3 rounded-xl inline-flex items-center justify-center gap-2 text-sm font-semibold touch-manipulation transition active:scale-[0.98]';

  return (
    <div className="min-h-[100dvh] bg-[#0F1115] text-[#ECEFF4] flex flex-col font-sans">
      <PlatformHeader forceStandardHeader={true} />
      <main data-testid="mobile-web-portal" className="flex-1 px-4 sm:px-6 pt-4 pb-safe">
        <div className="mx-auto w-full max-w-lg py-6 sm:py-10">
          <div className="rounded-2xl border border-[#2A303C] bg-[#171A21] p-6 sm:p-8 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] space-y-6">
            <section className="space-y-4" aria-labelledby="mobile-portal-title">
              <div aria-hidden="true" className="flex items-center gap-3 text-[#93C5FD]">
                <Monitor size={26} strokeWidth={1.5} /><span className="h-px w-8 bg-[#2A303C]" /><Smartphone size={22} strokeWidth={1.5} />
              </div>
              <h1 id="mobile-portal-title" ref={heading} tabIndex={-1} className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight text-[#ECEFF4] focus:outline focus:outline-2 focus-visible:!outline-transparent">
                Chọn nơi tập trung của bạn
              </h1>
              <p className="text-sm leading-relaxed text-[#A1A9B8]">
                Không gian tập trung và phòng học nhóm đầy đủ dành cho trình duyệt máy tính hoặc ứng dụng Android.
              </p>
              <p className="text-sm leading-relaxed text-[#7A8291]">
                Trên trình duyệt điện thoại, bạn vẫn có thể vào bản web đầy đủ, đăng nhập, quản lý hồ sơ, mua gói và nạp AI Credits.
              </p>
            </section>
            <nav aria-label="Chọn trải nghiệm PomoFocus" className="grid gap-3 pt-2">
              <Link href="/download" className={`${action} bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold shadow-[0_8px_24px_rgba(96,165,250,0.22)]`}>
                <Download size={18} strokeWidth={1.75} aria-hidden="true" />Tải APK cho Android
              </Link>
              <Link href={fullWebHref} data-testid="mobile-portal-desktop-link" className={`${action} border-[1.5px] border-[#5F697A] bg-white/[0.04] hover:bg-[#29303D] text-[#ECEFF4]`}>
                <Monitor size={18} strokeWidth={1.5} aria-hidden="true" />Dùng bản web đầy đủ
              </Link>
              <div className={`grid gap-3 ${isGuest ? 'grid-cols-2' : 'grid-cols-1'}`}>
                <Link href="/" data-testid="mobile-portal-home-link" className={`${action} border-[1.5px] border-[#5F697A] bg-transparent hover:bg-[#29303D] text-[#ECEFF4]`}>
                  <Home size={18} strokeWidth={1.5} aria-hidden="true" />Trang chủ
                </Link>
                {isGuest && (
                  <Link href="/login" data-testid="mobile-portal-login-link" className={`${action} bg-white hover:bg-zinc-200 text-zinc-950 font-bold`}>
                    <LogIn size={18} strokeWidth={1.5} aria-hidden="true" />Đăng nhập
                  </Link>
                )}
              </div>
              <Link href="/profile" className={`${action} border-[1.5px] border-[#5F697A] bg-transparent hover:bg-[#29303D] text-[#ECEFF4]`}>
                <UserRound size={18} strokeWidth={1.5} aria-hidden="true" />Quản lý tài khoản
              </Link>
              <Link href="/billing" className={`${action} border-[1.5px] border-[#5F697A] bg-transparent hover:bg-[#29303D] text-[#ECEFF4]`}>
                Mua gói / Nạp điểm<ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
              </Link>
            </nav>
          </div>
        </div>
      </main>
    </div>
  );
};

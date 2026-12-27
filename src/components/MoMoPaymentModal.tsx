import { UiLabel } from './common/UiSymbol';
import { UiSymbol } from './common/UiSymbol';
import React, { useState, useEffect, useRef } from 'react';
import { momoService, MoMoOrder, BANKING_CONFIG } from '../services/momoService';
import { useAuthStore } from '../stores/useAuthStore';
import { googleAuthService } from '../services/googleAuthService';
import { PRICING_PLANS, PlanCycle } from '../config/pricing';
import { couponService } from '../services/couponService';
import { triggerConfetti } from '../utils/confetti';
import { supabase } from '../lib/supabase';
import { resolveApiUrl } from '../utils/apiConfig';
import { getEffectiveAvatarUrl, generateInitialsAvatarSvg } from '../services/authService';
import { useRouter } from '../services/router';
import {
  X,
  Copy,
  Check,
  CheckCircle2,
  Clock,
  QrCode,
  RefreshCw,
  ArrowRight,
  AlertCircle,
  FlaskConical,
  Gift,
  Smartphone,
  Sparkles,
  Building2,
  Lock,
  Loader2
} from 'lucide-react';

async function getPaymentBearerHeader(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (typeof token === 'string' && token.split('.').length === 3) {
      return { Authorization: `Bearer ${token}` };
    }
  } catch {}
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = localStorage.getItem('sb_auth_session') || localStorage.getItem('pomodoro_study_auth_session');
      if (raw) {
        const parsed = JSON.parse(raw);
        const token = parsed?.access_token || parsed?.token;
        if (typeof token === 'string' && token.split('.').length === 3) {
          return { Authorization: `Bearer ${token}` };
        }
      }
    } catch {}
  }
  return {};
}

interface MoMoVietQrDisplayProps {
  qrUrl: string;
  memo: string;
  amount: number;
}

const MoMoVietQrDisplay = React.memo<MoMoVietQrDisplayProps>(({ qrUrl, memo, amount }) => {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const prevUrlRef = useRef<string>('');

  useEffect(() => {
    if (qrUrl && qrUrl !== prevUrlRef.current) {
      prevUrlRef.current = qrUrl;
      setImageLoaded(false);
      setHasError(false);
    }
  }, [qrUrl]);

  return (
    <div className="relative w-56 h-56 sm:w-64 sm:h-64 rounded-2xl bg-white p-3 flex items-center justify-center shadow-xl border border-zinc-200">
      {!imageLoaded && !hasError && (
        <div className="absolute inset-0 bg-white/95 backdrop-blur-[2px] flex flex-col items-center justify-center rounded-2xl z-10 space-y-1.5">
          <Loader2 size={24} className="animate-spin text-zinc-400" />
          <span className="text-[10px] text-zinc-400 font-medium">Đang tải mã VietQR...</span>
        </div>
      )}
      {!hasError && qrUrl ? (
        <img
          key={memo || qrUrl}
          src={qrUrl}
          alt="Mã VietQR thanh toán SePay VPBank"
          data-testid="momo-qr-image"
          loading="eager"
          decoding="async"
          onLoad={() => setImageLoaded(true)}
          onError={() => {
            console.warn('Không tải được ảnh VietQR trực tiếp, chuyển sang QR engine dự phòng');
            setHasError(true);
          }}
          className={`w-full h-full object-contain transition-opacity duration-200 ${
            imageLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center text-center p-3 text-zinc-900 bg-zinc-50 rounded-xl">
          <QrCode size={36} className="text-zinc-400 mb-1" />
          <span className="text-xs font-bold text-zinc-800">VPBank (SePay VA)</span>
          <span className="text-sm font-mono font-black text-zinc-700 tracking-wider">AGBSPTJE34IA3A8SAAX</span>
          <span className="text-[11px] text-zinc-400 mt-1">Nội dung ck: <strong className="font-mono">{memo}</strong></span>
          <span className="text-[10px] text-zinc-400 mt-0.5">Số tiền: {amount.toLocaleString('vi-VN')}đ</span>
        </div>
      )}
    </div>
  );
});
MoMoVietQrDisplay.displayName = 'MoMoVietQrDisplay';

interface MoMoCountdownTimerProps {
  initialSeconds?: number;
  onExpire?: () => void;
}

const MoMoCountdownTimer = React.memo<MoMoCountdownTimerProps>(({ initialSeconds = 600, onExpire }) => {
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);

  useEffect(() => {
    setSecondsLeft(initialSeconds);
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          onExpire?.();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [initialSeconds, onExpire]);

  const m = Math.floor(secondsLeft / 60);
  const s = secondsLeft % 60;
  return (
    <span className="font-bold text-zinc-300">
      {`${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`}
    </span>
  );
});
MoMoCountdownTimer.displayName = 'MoMoCountdownTimer';

interface MoMoPaymentModalProps {
  cycle: PlanCycle;
  isOpen: boolean;
  initialCoupon?: string;
  initialDiscountPercent?: number;
  onClose: () => void;
  onSuccess: () => void;
}

export const MoMoPaymentModal: React.FC<MoMoPaymentModalProps> = ({
  cycle,
  isOpen,
  initialCoupon,
  initialDiscountPercent,
  onClose,
  onSuccess
}) => {
  const { user, activateProFromPayment, loginWithGoogle } = useAuthStore();
  const router = useRouter();
  const [email, setEmail] = useState(user?.email || 'student@studyworkspace.io');
  const [order, setOrder] = useState<MoMoOrder | null>(null);
  const [copiedMemo, setCopiedMemo] = useState(false);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [copiedName, setCopiedName] = useState(false);
  const [copiedAmount, setCopiedAmount] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSuccessState, setIsSuccessState] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [couponFeedback, setCouponFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const pollTimerRef = useRef<any>(null);

  const planConfig = PRICING_PLANS[cycle] || PRICING_PLANS.monthly;

  // 1. Khởi tạo đơn hàng khi mở modal & Khóa cuộn trang web bên ngoài (Chống lỗi 2 thanh cuộn)
  useEffect(() => {
    if (isOpen) {
      if (!user?.id || user.id === 'guest' || user.id === 'guest_user' || (user as any).isGuest) {
        return;
      }

      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      const initialEmail = user?.email || email;
      const initialOrder = momoService.createOrder(
        initialEmail,
        cycle,
        user?.id,
        user?.authProvider
      );
      if (initialDiscountPercent && initialDiscountPercent > 0) {
        setDiscountPercent(initialDiscountPercent);
        if (initialCoupon) setCouponInput(initialCoupon);
        const discountedAmount = Math.round(initialOrder.amount * (100 - initialDiscountPercent) / 100);
        initialOrder.amount = discountedAmount;
        initialOrder.qrUrl = momoService.getQrImageUrl(discountedAmount, initialOrder.memo);
        setCouponFeedback({
          success: true,
          message: `Đã áp dụng mã ${initialCoupon || ''} (-${initialDiscountPercent}%)`
        });
      }
      setOrder(initialOrder);
      setIsSuccessState(false);

      // Gọi backend tạo mã đơn kèm Bearer JWT
      const planKey = cycle === 'yearly' ? '1_year' : cycle === 'lifetime' ? 'lifetime' : '1_month';
      const trimmedCoupon = initialCoupon?.trim() || undefined;
      getPaymentBearerHeader()
        .then(async (authHeaders) => {
          const res = await fetch(resolveApiUrl('/api/momo/create-payment'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({
              userId: user?.id,
              userEmail: initialEmail,
              orderId: initialOrder.orderId,
              planId: planKey,
              ...(trimmedCoupon ? { couponCode: trimmedCoupon } : {}),
              returnUrl: typeof window !== 'undefined' ? window.location.href : undefined
            })
          });
          if (res.ok) return res.json();
          return momoService.createOnlinePayment({
            userId: user?.id,
            userEmail: initialEmail,
            orderId: initialOrder.orderId,
            cycle,
            ...(trimmedCoupon ? { couponCode: trimmedCoupon } : {}),
            returnUrl: typeof window !== 'undefined' ? window.location.href : undefined
          });
        })
        .then((res) => {
          if (res && (res.orderId || res.freeGranted)) {
            setOrder((prev) => {
              if (!prev) return null;
              const nextOrderId = res.orderId || prev.orderId;
              const nextAmount = typeof res.amount === 'number' ? res.amount : prev.amount;
              const nextMemo = res.memo || res.orderId || prev.memo;
              const nextQrUrl =
                res.qrCodeUrl ||
                (nextAmount > 0 ? momoService.getQrImageUrl(nextAmount, nextMemo) : '');
              return {
                ...prev,
                orderId: nextOrderId,
                amount: nextAmount,
                memo: nextMemo,
                qrUrl: nextQrUrl
              };
            });

            if (res.freeGranted) {
              const durationDays = typeof res.durationDays === 'number' ? res.durationDays : null;
              const proExpiresAt =
                durationDays && durationDays > 0
                  ? new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString()
                  : null;
              handlePaymentSuccess(res.orderId || initialOrder.orderId, proExpiresAt);
            }
          }
        })
        .catch((err) => {
          console.warn('Lỗi gọi API create-payment:', err);
        });

      return () => {
        document.body.style.overflow = originalOverflow || 'unset';
        if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      };
    }

    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, cycle, user?.id, (user as any)?.isGuest]);

  // 2. Kích hoạt thành công & Confetti
  const handlePaymentSuccess = (_orderId: string, proExpiresAt?: string | null) => {
    if (isSuccessState) return;
    setIsSuccessState(true);
    triggerConfetti(3500);

    const planType = cycle === 'yearly' ? '1_year' : cycle === 'lifetime' ? 'lifetime' : '1_month';
    activateProFromPayment(planType, proExpiresAt);

    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
  };

  // 3. Tự động kiểm tra trạng thái thanh toán (Realtime Auto-detection mỗi 2 giây)
  useEffect(() => {
    if (!isOpen || isSuccessState || !order) return;

    // Polling API check-status mỗi 2.0s kèm Bearer JWT
    pollTimerRef.current = setInterval(async () => {
      try {
        const authHeaders = await getPaymentBearerHeader();
        let res: { isPaid?: boolean; proExpiresAt?: string | null } | null = null;
        if (authHeaders.Authorization) {
          const apiRes = await fetch(
            resolveApiUrl(`/api/momo/check-status?orderId=${encodeURIComponent(order.orderId)}&userId=${encodeURIComponent(user?.id || '')}`),
            { headers: authHeaders }
          );
          if (apiRes.ok) {
            res = await apiRes.json();
          }
        }
        if (!res) {
          res = await momoService.checkPaymentStatus(order.orderId, user?.id);
        }
        if (res.isPaid) {
          handlePaymentSuccess(order.orderId, res.proExpiresAt);
        }
      } catch (err) {
        console.warn('Lỗi kiểm tra trạng thái thanh toán:', err);
      }
    }, 2000);

    // Lắng nghe Supabase Realtime channel nếu có kết nối
    let channel: any = null;
    try {
      if (user?.id) {
        channel = supabase.channel(`entitlement_${user.id}`);
        channel.on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'user_entitlements',
          filter: `user_id=eq.${user.id}`
        }, (payload: any) => {
          if (payload.new && payload.new.is_pro) {
            handlePaymentSuccess(order.orderId, payload.new.pro_expires_at);
          }
        }).subscribe();
      }
    } catch {
      // realtime fallback
    }

    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (channel) supabase.removeChannel(channel);
    };
  }, [isOpen, isSuccessState, order?.orderId, user?.id]);

  if (!isOpen) return null;

  // Chặn khách chưa đăng nhập tài khoản thật tạo đơn / quét QR (BUG-14)
  if (!user?.id || user.id === 'guest' || user.id === 'guest_user' || (user as any).isGuest) {
    return (
      <div
        data-testid="momo-payment-modal"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        style={{ zIndex: 100 }}
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 overflow-y-auto"
      >
        <div className="relative z-[101] w-full max-w-sm rounded-3xl border border-white/[0.1] bg-zinc-950/92 backdrop-blur-2xl text-zinc-100 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.15),0_24px_64px_rgba(0,0,0,0.6)] p-6 my-auto text-center space-y-4">
          <button
            type="button"
            data-testid="btn-close-payment-modal"
            onClick={onClose}
            className="hit-slop-48 absolute top-3.5 right-3.5 text-zinc-400 hover:text-white min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-zinc-800 transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] cursor-pointer z-10"
          >
            <X size={18} />
          </button>
          <div className="w-12 h-12 rounded-2xl bg-zinc-800/80 border border-white/10 flex items-center justify-center mx-auto text-zinc-300">
            <Lock size={22} />
          </div>
          <div className="space-y-1.5">
            <h4 className="text-base font-bold text-white">Yêu cầu đăng nhập tài khoản thật</h4>
            <p className="text-xs text-zinc-400 max-w-xs mx-auto leading-relaxed">
              Vui lòng đăng nhập tài khoản trước khi tiến hành thanh toán gói PRO để quyền lợi được lưu trữ và đồng bộ an toàn trên tài khoản của bạn.
            </p>
          </div>
          <div className="pt-2 flex flex-col gap-2">
            <button
              type="button"
              data-testid="btn-login-to-pay"
              onClick={() => {
                onClose();
                router.navigate('/login');
              }}
              className="w-full py-3 rounded-xl bg-white text-zinc-950 text-xs font-bold hover:bg-zinc-200 transition active:scale-98 cursor-pointer shadow-lg"
            >
              Đăng nhập ngay
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-medium text-xs transition cursor-pointer"
            >
              Để sau
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!order) return null;

  const formatCurrency = (amt: number) => {
    return amt.toLocaleString('vi-VN') + ' VNĐ';
  };

  const handleCopy = (text: string, type: 'memo' | 'account' | 'name' | 'amount') => {
    navigator.clipboard.writeText(text);
    if (type === 'memo') {
      setCopiedMemo(true);
      setTimeout(() => setCopiedMemo(false), 2000);
    } else if (type === 'account') {
      setCopiedAccount(true);
      setTimeout(() => setCopiedAccount(false), 2000);
    } else if (type === 'name') {
      setCopiedName(true);
      setTimeout(() => setCopiedName(false), 2000);
    } else if (type === 'amount') {
      setCopiedAmount(true);
      setTimeout(() => setCopiedAmount(false), 2000);
    }
  };

  const handleApplyCoupon = async () => {
    if (!couponInput.trim()) return;
    const studentUser = user || {
      id: `usr_${Date.now()}`,
      email: email || 'student@pomofocus.local',
      displayName: 'Học Viên',
      plan: 'free',
      createdAt: Date.now()
    };
    const res = await couponService.redeemCouponAsync(couponInput, studentUser);
    setCouponFeedback({ success: res.success, message: res.message });
    if (res.success) {
      if (res.coupon?.type === 'free_lifetime' || res.coupon?.type === 'free_days') {
        if (order) {
          handlePaymentSuccess(order.orderId, null);
        }
      } else if (res.discountPercent && order) {
        setDiscountPercent(res.discountPercent);
        const newAmount = Math.round(order.amount * (100 - res.discountPercent) / 100);
        setOrder({
          ...order,
          amount: newAmount,
          qrUrl: momoService.getQrImageUrl(newAmount, order.memo)
        });
      }
    }
  };

  const handleQuickGoogleSignIn = async () => {
    try {
      if (typeof window !== 'undefined' && (window as any).Capacitor?.isNativePlatform?.()) {
        await googleAuthService.loginWithGoogleNative();
        return;
      }
      const googleUser = await googleAuthService.signInWithPopup();
      if (googleUser && googleUser.email) {
        await loginWithGoogle(googleUser);
        setEmail(googleUser.email);
      }
    } catch (err) {
      console.warn('Lỗi đăng nhập Google nhanh:', err);
    }
  };

  // 5. Mô phỏng thanh toán thành công (Sandbox Demo)
  const handleSimulatePaymentSuccess = async () => {
    setIsProcessing(true);
    try {
      const planType = cycle === 'yearly' ? '1_year' : cycle === 'lifetime' ? 'lifetime' : '1_month';
      const durationDays = planConfig.durationDays;
      await momoService.simulateOnlinePayment({
        orderId: order.orderId,
        userId: user?.id || 'demo_user',
        planType,
        durationDays,
        amount: order.amount
      });
      setIsProcessing(false);
      handlePaymentSuccess(order.orderId, null);
    } catch {
      setIsProcessing(false);
      handlePaymentSuccess(order.orderId, null);
    }
  };

  // Cấu hình link VietQR chuẩn xác VietQR SePay (VPBank)
  const bankCode = 'VPBank';
  const accountNo = 'AGBSPTJE34IA3A8SAAX';

  const cleanMemo = order.memo.startsWith('POMO_') ? order.memo : `POMO_${order.memo}`;
  const realVietQrUrl = order.qrUrl || (!order.memo || !order.amount ? '' : `https://vietqr.app/img?acc=${accountNo}&bank=${bankCode}&amount=${order.amount}&des=${encodeURIComponent(cleanMemo)}`);

  return (
    <div
      data-testid="momo-payment-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{ zIndex: 100 }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 overflow-y-auto"
    >
      <div className="relative z-[101] w-full max-w-md rounded-3xl border border-white/[0.1] bg-zinc-950/92 backdrop-blur-2xl text-zinc-100 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.15),0_24px_64px_rgba(0,0,0,0.6)] p-5 sm:p-6 my-auto max-h-[88vh] overflow-y-auto selection:bg-white selection:text-black">
        {/* Nút đóng (Hit slop >= 48px + Snappy spring) */}
        <button
          type="button"
          data-testid="btn-close-payment-modal"
          onClick={onClose}
          className="hit-slop-48 absolute top-3.5 right-3.5 text-zinc-400 hover:text-white min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-zinc-800 transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] cursor-pointer z-10"
        >
          <X size={18} />
        </button>

        {!isSuccessState ? (
          <div className="space-y-4">
            {/* Header: Chuyển Khoản Ngân Hàng VietQR SePay (VPBank) - Có pr-12 chống đè nút [X] */}
            <div className="flex items-center gap-3 pb-3 border-b border-zinc-800 pr-12">
              <div className="w-10 h-10 rounded-xl bg-white text-black font-extrabold text-xs flex flex-col items-center justify-center shadow-md leading-none shrink-0">
                <span className="text-[10px] tracking-tight font-black">VPB</span>
                <span className="text-[8px] font-mono font-bold text-zinc-700">QR</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-base font-bold text-white truncate">
                    VietQR SePay (VPBank)
                  </h3>
                  <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-zinc-700/20 text-zinc-300 border border-zinc-500/30 shrink-0">
                    {planConfig.label}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Mở app ngân hàng quét mã VietQR • kích hoạt PRO tự động qua SePay
                </p>
              </div>
            </div>

            {/* Trạng thái cổng thanh toán tự động */}
            <div data-testid="sepay-gateway-notice" className="px-3 py-1.5 rounded-lg border border-zinc-500/30 bg-zinc-700/10 text-zinc-200 text-xs flex items-center gap-2">
              <Sparkles size={14} className="text-zinc-300 shrink-0" />
              <div className="font-semibold text-zinc-300 text-[11px]">Cổng thanh toán tự động VietQR SePay (VPBank 24/7)</div>
            </div>

            {/* Thông tin tài khoản nhận PRO */}
            <div className="bg-zinc-950/60 border border-zinc-800 p-3 rounded-xl text-xs">
              {user ? (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5 truncate">
                    <div className="w-7 h-7 rounded-full bg-zinc-800 overflow-hidden border border-zinc-700 shrink-0 flex items-center justify-center">
                      <img
                        src={getEffectiveAvatarUrl(user)}
                        alt={user.displayName}
                        className="w-full h-full object-cover bg-zinc-800"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = generateInitialsAvatarSvg(user?.displayName, 56);
                        }}
                      />
                    </div>
                    <div className="truncate">
                      <div className="text-xs font-semibold text-white truncate"><UiLabel text={user.displayName} /></div>
                      <div className="text-[11px] font-mono text-zinc-400 truncate">{user.email}</div>
                    </div>
                  </div>
                  <span className="flex items-center gap-1 font-mono text-zinc-300 text-[11px] shrink-0">
                    <CheckCircle2 size={13} />
                    <span>Đã xác thực</span>
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400 text-[11px]">Chưa đăng nhập:</span>
                  <button
                    type="button"
                    onClick={handleQuickGoogleSignIn}
                    className="py-1 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-medium text-[11px] flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <span>Liên kết Google</span>
                  </button>
                </div>
              )}
            </div>

            {/* Hộp mã QR trung tâm & Đồng hồ đếm ngược */}
            <div className="flex flex-col items-center gap-3 p-4 rounded-2xl bg-zinc-950 border border-zinc-800 text-center">
              {/* Đồng hồ đếm ngược 10:00 */}
              <div className="inline-flex items-center gap-1.5 font-mono text-xs text-zinc-400 bg-zinc-900 border border-zinc-800 px-3 py-1 rounded-full">
                <Clock size={12} className="text-zinc-300" />
                <span>Mã QR hết hạn sau:</span>
                <MoMoCountdownTimer initialSeconds={600} />
              </div>

              {/* Khung Mã VietQR Động Thật 100% */}
              <MoMoVietQrDisplay
                qrUrl={realVietQrUrl}
                memo={cleanMemo}
                amount={order.amount}
              />

              {/* Nút bấm trên thiết bị di động */}
              <a
                href={realVietQrUrl}
                target="_blank"
                rel="noreferrer"
                className="w-full max-w-xs py-2.5 px-4 rounded-xl bg-white hover:bg-zinc-200 text-black font-bold text-xs transition flex items-center justify-center gap-2 shadow-lg cursor-pointer"
              >
                <Smartphone size={15} />
                <span>Mở app ngân hàng để quét QR</span>
              </a>

              {/* Chi tiết tài khoản VietQR SePay (VPBank) nhận tiền */}
              <div className="w-full max-w-sm pt-2 border-t border-zinc-800/80 text-xs space-y-2 text-left">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Số tiền thanh toán:</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                      {formatCurrency(order.amount)}
                    </span>
                    <button
                      type="button"
                      data-testid="btn-copy-amount"
                      onClick={() => handleCopy(order.amount.toString(), 'amount')}
                      className="p-1.5 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-zinc-800 hover:text-white text-zinc-400 transition cursor-pointer"
                      title="Sao chép số tiền"
                    >
                      {copiedAmount ? <Check size={14} className="text-zinc-300" /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>

                <div className="flex items-start justify-between gap-3 text-zinc-300 font-mono text-xs">
                  <span className="text-zinc-400 flex items-center gap-1 whitespace-nowrap shrink-0">
                    <Building2 size={13} className="text-zinc-300 shrink-0" />
                    <span>Ngân hàng:</span>
                  </span>
                  <span className="font-semibold text-white text-right">VPBank (Ngân hàng Việt Nam Thịnh Vượng)</span>
                </div>

                <div className="flex items-center justify-between text-zinc-300 font-mono text-xs">
                  <span className="text-zinc-400">Số tài khoản VA (SePay):</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-zinc-300 font-mono text-sm tracking-wider">{BANKING_CONFIG.accountNumber}</span>
                    <button
                      type="button"
                      data-testid="btn-copy-stk"
                      onClick={() => handleCopy(BANKING_CONFIG.accountNumber, 'account')}
                      className="p-1.5 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-zinc-800 hover:text-white text-zinc-400 transition cursor-pointer"
                      title="Sao chép số tài khoản"
                    >
                      {copiedAccount ? <Check size={14} className="text-zinc-300" /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-zinc-300 font-mono text-xs">
                  <span className="text-zinc-400">Chủ tài khoản:</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-white">{BANKING_CONFIG.recipientName}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(BANKING_CONFIG.recipientName, 'name')}
                      className="p-1.5 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-zinc-800 hover:text-white text-zinc-400 transition cursor-pointer"
                      title="Sao chép tên chủ tài khoản"
                    >
                      {copiedName ? <Check size={14} className="text-zinc-300" /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>

                <div>
                  <span className="text-zinc-400 block text-[11px] mb-1">Nội dung chuyển khoản (bắt buộc):</span>
                  <div className="flex items-center justify-between gap-1 bg-black/60 border border-zinc-800 rounded-lg px-2.5 py-1.5 font-mono text-white text-xs">
                    <span className="truncate font-semibold text-zinc-300 text-sm tracking-wide">{cleanMemo}</span>
                    <button
                      type="button"
                      data-testid="btn-copy-momo-memo"
                      onClick={() => handleCopy(cleanMemo, 'memo')}
                      className="p-1.5 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-zinc-800 hover:text-white text-zinc-400 transition cursor-pointer shrink-0"
                      title="Sao chép nội dung chuyển khoản"
                    >
                      {copiedMemo ? <Check size={14} className="text-zinc-300" /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Hộp nhập Coupon */}
            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs space-y-2">
              <div className="flex items-center justify-between text-[11px] text-zinc-300">
                <span className="font-semibold flex items-center gap-1.5">
                  <Gift size={13} className="text-zinc-300" />
                  <span>Mã giảm giá &amp; quà tặng (coupon)</span>
                </span>
                {discountPercent > 0 && (
                  <span className="px-2 py-0.5 rounded bg-zinc-700/20 text-zinc-300 font-bold font-mono">
                    Đã giảm {discountPercent}%
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  data-testid="input-coupon-code"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Nhập mã coupon (vd: pro50)..."
                  className="flex-1 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-white font-mono text-xs normal-case focus:outline-none focus:border-white"
                />
                <button
                  type="button"
                  data-testid="btn-apply-coupon"
                  onClick={handleApplyCoupon}
                  className="px-3.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-white text-black font-bold text-xs transition cursor-pointer shrink-0"
                >
                  Áp dụng
                </button>
              </div>
              {couponFeedback && (
                <div className={`text-[11px] font-medium flex items-center gap-1.5 ${couponFeedback.success ? 'text-zinc-300' : 'text-rose-400'}`}>
                  {couponFeedback.success ? <Check size={12} /> : <AlertCircle size={12} />}
                  <span>{couponFeedback.message}</span>
                </div>
              )}
            </div>

            {/* Radar lắng nghe tự động từ VietQR SePay (VPBank) & Nút Sandbox Test (DEV) */}
            <div className="space-y-2.5 pt-1">
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-500/20 text-xs space-y-1">
                <div className="flex items-center gap-2 text-zinc-300 font-medium">
                  <div className="relative flex items-center justify-center w-3 h-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-zinc-700 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-zinc-700" />
                  </div>
                  <span className="text-[11px] font-semibold text-zinc-300">
                    Hệ thống đang tự động chờ giao dịch xác nhận 3–10 giây qua SePay (VPBank)...
                  </span>
                </div>
                <p className="text-[10px] text-zinc-400 pl-5">
                  (Mở khóa PRO tự động sau 3 - 10 giây khi nhận được tiền qua VietQR SePay, không cần bấm xác nhận)
                </p>
              </div>

              {/* Nút Sandbox cho Developer & QA (DEV only) */}
              {import.meta.env.DEV && (
                <button
                  type="button"
                  data-testid="btn-momo-simulate-sandbox"
                  disabled={isProcessing}
                  onClick={handleSimulatePaymentSuccess}
                  className="w-full py-2.5 px-3 rounded-xl border border-dashed border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-mono transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isProcessing ? (
                    <>
                      <RefreshCw size={13} className="animate-spin text-zinc-300" />
                      <span>Đang kích hoạt mô phỏng...</span>
                    </>
                  ) : (
                    <>
                      <FlaskConical size={14} className="text-zinc-300" />
                      <span>Xác nhận đã chuyển khoản (Dev Sandbox)</span>
                    </>
                  )}
                </button>
              )}

              {/* Cam kết tuân thủ Luật 122/2025/QH15 & Luật 19/2023/QH15 */}
              <p className="text-[10px] text-zinc-400 text-center leading-relaxed pt-1">
                Bằng việc quét mã thanh toán, bạn đồng ý với{' '}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    router.navigate('/terms');
                  }}
                  className="text-zinc-300 underline hover:text-white transition cursor-pointer"
                >
                  Điều khoản dịch vụ
                </button>
                {' '}và{' '}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    router.navigate('/privacy');
                  }}
                  className="text-zinc-300 underline hover:text-white transition cursor-pointer"
                >
                  Chính sách bảo mật
                </button>
                . Cam kết hoàn tiền 100% trong 07 ngày nếu phát sinh lỗi hệ thống theo Luật Bảo vệ quyền lợi người tiêu dùng.
              </p>
            </div>
          </div>
        ) : (
          /* MÀN HÌNH CHÚC MỪNG NÂNG CẤP PRO THÀNH CÔNG (CONFETTI ACTIVE) */
          <div data-testid="momo-success-view" className="py-6 text-center space-y-5">
            <div className="w-16 h-16 rounded-full bg-white text-black flex items-center justify-center mx-auto shadow-[0_0_30px_rgba(255,255,255,0.4)]">
              <Sparkles size={32} />
            </div>

            <div>
              <span className="text-[11px] font-mono text-zinc-300 normal-case tracking-widest block mb-1">
                Thanh toán thành công <UiSymbol name="🎉" />
              </span>
              <h3 className="text-2xl font-extrabold text-white mb-1.5">
                Chúc mừng bạn đã được nâng cấp lên gói PRO!
              </h3>
              <p className="text-xs text-zinc-300 max-w-sm mx-auto leading-relaxed">
                Tài khoản của bạn đã được mở khóa toàn bộ quyền lợi PRO, bảng vẽ chung thời gian thực, và không gian học nhóm meet không giới hạn.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs max-w-sm mx-auto text-left space-y-2 font-mono text-zinc-400">
              <div className="flex justify-between">
                <span>Mã đơn hàng:</span>
                <span className="text-white font-semibold">{order.orderId}</span>
              </div>
              <div className="flex justify-between">
                <span>Gói dịch vụ:</span>
                <span className="text-zinc-300 font-semibold">{planConfig.label}</span>
              </div>
              <div className="flex justify-between">
                <span>Trạng thái:</span>
                <span className="text-zinc-300 font-semibold">Đã kích hoạt PRO tức thì ✓</span>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                data-testid="btn-momo-go-to-workspace"
                onClick={() => {
                  onSuccess();
                  onClose();
                }}
                className="w-full max-w-sm mx-auto py-3 px-4 rounded-xl bg-white hover:bg-zinc-200 text-black font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer shadow-xl"
              >
                <span>Bắt đầu trải nghiệm PRO ngay</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

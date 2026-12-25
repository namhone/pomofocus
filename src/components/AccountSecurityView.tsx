import { useSatelliteDialog } from '../hooks/useSatelliteDialog';
import '../styles/satellitePages.css';
import React, { useState } from 'react';
import { useAuthStore } from '../stores/useAuthStore';
import { useRouter } from '../services/router';
import { useDeviceDetection } from '../hooks/useDeviceDetection';
import { MobileSubViewLayout } from './mobile/MobileSubViewLayout';
import {
  ArrowLeft,
  Shield,
  Key,
  CheckCircle2,
  AlertCircle,
  Lock,
  Globe,
  Smartphone,
  LogOut,
  Info,
  User,
  Database,
  CreditCard,
  Trash2,
  AlertTriangle,
  X,
  QrCode,
  Copy,
  Check,
  ShieldCheck
} from 'lucide-react';
import { totpService } from '../services/totpService';
import { isOwnerEmail, authService } from '../services/authService';

export const AccountSecurityView: React.FC = () => {
  const router = useRouter();
  const { isMobile, isNativeCapacitor } = useDeviceDetection();
  const isMobileOrNative = isMobile || isNativeCapacitor;
  const {
    user,
    isAuthenticated,
    changePassword,
    logout,
    deleteAccount,
    signOutOtherDevices,
    enableTotp2Fa,
    disableTotp2Fa,
    sendPasswordResetOtp,
    verifyPasswordResetOtp,
    setSecondaryPasswordForOAuth
  } = useAuthStore();

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPass, setIsChangingPass] = useState(false);
  const [isSigningOutOthers, setIsSigningOutOthers] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Mật khẩu phụ cho Google OAuth
  const [googleSecondaryPassword, setGoogleSecondaryPassword] = useState('');
  const [googleConfirmPassword, setGoogleConfirmPassword] = useState('');
  const [isSettingGooglePassword, setIsSettingGooglePassword] = useState(false);
  const [hasGooglePasswordSet, setHasGooglePasswordSet] = useState(
    Boolean(user?.authProvider === 'google' && ((user as any)?.hasSecondaryPassword || (user as any)?.passwordHash))
  );

  // Đổi mật khẩu qua OTP Email
  const [showEmailOtpMode, setShowEmailOtpMode] = useState(false);
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [isSendingEmailOtp, setIsSendingEmailOtp] = useState(false);

  // TOTP 2FA (Google Authenticator / Authy) State
  const [showTotpSetupModal, setShowTotpSetupModal] = useState(false);
  const [totpSetupData, setTotpSetupData] = useState<{
    secret: string;
    formattedSecret: string;
    otpauthUri: string;
    qrCodeUrl: string;
    backupCodes: string[];
  } | null>(null);
  const [totpInputCode, setTotpInputCode] = useState('');
  const [totpError, setTotpError] = useState<string | null>(null);
  const [isVerifyingTotp, setIsVerifyingTotp] = useState(false);
  const [hasCopiedSecret, setHasCopiedSecret] = useState(false);
  const [hasCopiedBackupCodes, setHasCopiedBackupCodes] = useState(false);

  // View Backup Codes & Disable 2FA modals
  const [showBackupCodesModal, setShowBackupCodesModal] = useState(false);
  const [showDisable2FaModal, setShowDisable2FaModal] = useState(false);
  const [isDisabling2Fa, setIsDisabling2Fa] = useState(false);

  // Danger Zone - Xóa tài khoản
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const setupDialog = useSatelliteDialog(showTotpSetupModal, () => setShowTotpSetupModal(false));
  const backupDialog = useSatelliteDialog(showBackupCodesModal, () => setShowBackupCodesModal(false));
  const disableDialog = useSatelliteDialog(showDisable2FaModal, () => setShowDisable2FaModal(false));
  const deleteDialog = useSatelliteDialog(showDeleteModal, () => setShowDeleteModal(false));

  if (!isAuthenticated || !user) {
    return (
      <MobileSubViewLayout
        className="max-md:[&_button]:min-h-[44px] max-md:[&_button]:min-w-[44px] max-md:[&_button]:touch-manipulation"
        title="Bảo mật tài khoản"
        subtitle="Yêu cầu đăng nhập"
        onBack={() => router.navigate('/app')}
      >
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full p-8 rounded-2xl border border-zinc-800 bg-zinc-900/40 text-center space-y-5">
            <h1 className="text-xl font-bold text-[#ECEFF4]">Bảo mật & 2FA</h1>
            <p className="text-xs text-zinc-400">
              Đăng nhập để quản lý mật khẩu, phiên đăng nhập và xác thực hai bước (2FA).
            </p>
            <button
              type="button"
              onClick={() => router.navigate('/login')}
              className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold text-xs transition cursor-pointer"
            >
              Đăng nhập ngay
            </button>
          </div>
        </div>
      </MobileSubViewLayout>
    );
  }

  const isGoogleAccount = Boolean(
    user.authProvider === 'google' ||
    user.googleId ||
    (user as any).isGoogleLinked ||
    isOwnerEmail(user.email)
  );
  const is2FaActive = Boolean(user.twoFactorEnabled) || (typeof window !== 'undefined' && Boolean(localStorage.getItem('pomofocus_totp_secret_' + user.id)));

  // Bắt đầu quy trình thiết lập TOTP 2FA thật
  const handleOpenTotpSetup = () => {
    setTotpError(null);
    setTotpInputCode('');
    setHasCopiedSecret(false);
    setHasCopiedBackupCodes(false);
    const setup = totpService.startSetup(user.email);
    setTotpSetupData(setup);
    setShowTotpSetupModal(true);
  };

  // Xác minh mã từ điện thoại thật và kích hoạt 2FA
  const handleConfirmTotpSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!totpSetupData) return;
    setTotpError(null);
    setIsVerifyingTotp(true);

    const res = await enableTotp2Fa(
      totpSetupData.secret,
      totpInputCode,
      totpSetupData.backupCodes
    );

    setIsVerifyingTotp(false);

    if (!res.success) {
      setTotpError(res.message);
      return;
    }

    setShowTotpSetupModal(false);
    setTotpInputCode('');
    setTotpSetupData(null);
    setStatusMessage({ type: 'success', text: res.message });
    setTimeout(() => setStatusMessage(null), 5000);
  };

  // Tắt 2FA
  const handleConfirmDisable2Fa = async () => {
    setIsDisabling2Fa(true);
    const res = await disableTotp2Fa();
    setIsDisabling2Fa(false);
    setShowDisable2FaModal(false);

    setStatusMessage({
      type: res.success ? 'success' : 'error',
      text: res.message
    });
    setTimeout(() => setStatusMessage(null), 5000);
  };

  const handleCopySecret = () => {
    if (!totpSetupData) return;
    navigator.clipboard.writeText(totpSetupData.secret);
    setHasCopiedSecret(true);
    setTimeout(() => setHasCopiedSecret(false), 2000);
  };

  const handleCopyBackupCodes = (codes: string[]) => {
    navigator.clipboard.writeText(codes.join('\n'));
    setHasCopiedBackupCodes(true);
    setTimeout(() => setHasCopiedBackupCodes(false), 2000);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    if (newPassword.length < 6) {
      setStatusMessage({ type: 'error', text: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
      return;
    }

    if (newPassword !== confirmPassword) {
      setStatusMessage({ type: 'error', text: 'Mật khẩu xác nhận không khớp.' });
      return;
    }

    setIsChangingPass(true);
    const success = await changePassword(oldPassword, newPassword);
    setIsChangingPass(false);

    if (success) {
      setStatusMessage({ type: 'success', text: 'Đổi mật khẩu thành công!' });
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => setStatusMessage(null), 5000);
    } else {
      setStatusMessage({
        type: 'error',
        text: 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu cũ.'
      });
    }
  };

  const handleSetGoogleSecondaryPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    if (googleSecondaryPassword.length < 6) {
      setStatusMessage({ type: 'error', text: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
      return;
    }
    if (googleSecondaryPassword !== googleConfirmPassword) {
      setStatusMessage({ type: 'error', text: 'Mật khẩu xác nhận không khớp.' });
      return;
    }
    setIsSettingGooglePassword(true);
    const res = await setSecondaryPasswordForOAuth(googleSecondaryPassword);
    setIsSettingGooglePassword(false);
    if (res.success) {
      setHasGooglePasswordSet(true);
      setGoogleSecondaryPassword('');
      setGoogleConfirmPassword('');
      setStatusMessage({ type: 'success', text: res.message });
      setTimeout(() => setStatusMessage(null), 5000);
    } else {
      setStatusMessage({ type: 'error', text: res.message });
    }
  };

  const handleSendEmailOtp = async () => {
    setIsSendingEmailOtp(true);
    setStatusMessage(null);
    const res = await sendPasswordResetOtp(user.email);
    setIsSendingEmailOtp(false);
    setStatusMessage({
      type: res.success ? 'success' : 'error',
      text: res.message
    });
    if (res.success && res.otp) {
      setEmailOtpCode(res.otp);
    }
  };

  const handleVerifyEmailOtpChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    if (!emailOtpCode.trim()) {
      setStatusMessage({ type: 'error', text: 'Vui lòng nhập mã OTP 6 số từ Email.' });
      return;
    }
    if (newPassword.length < 6) {
      setStatusMessage({ type: 'error', text: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setStatusMessage({ type: 'error', text: 'Mật khẩu xác nhận không khớp.' });
      return;
    }
    setIsChangingPass(true);
    const res = await verifyPasswordResetOtp(user.email, emailOtpCode, newPassword);
    setIsChangingPass(false);
    if (res.success) {
      setStatusMessage({ type: 'success', text: res.message });
      setNewPassword('');
      setConfirmPassword('');
      setEmailOtpCode('');
      setShowEmailOtpMode(false);
      setTimeout(() => setStatusMessage(null), 5000);
    } else {
      setStatusMessage({ type: 'error', text: res.message });
    }
  };

  const handleSignOutOtherDevices = async () => {
    setIsSigningOutOthers(true);
    const res = await signOutOtherDevices();
    setIsSigningOutOthers(false);
    setStatusMessage({ type: 'success', text: res.message });
    setTimeout(() => setStatusMessage(null), 4000);
  };

  const handleConfirmDeleteAccount = async () => {
    if (deleteConfirmationText.trim() !== 'XOA TAI KHOAN') return;

    setIsDeletingAccount(true);
    const success = await deleteAccount();
    setIsDeletingAccount(false);

    if (success) {
      setShowDeleteModal(false);
      setStatusMessage({
        type: 'success',
        text: 'Tài khoản và toàn bộ dữ liệu của bạn đã được xóa vĩnh viễn theo chuẩn bảo mật.'
      });
      setTimeout(() => {
        router.navigate('/');
      }, 600);
    } else {
      setStatusMessage({
        type: 'error',
        text: 'Không thể xóa tài khoản lúc này. Vui lòng thử lại sau.'
      });
    }
  };

  const savedBackupCodes = totpService.getBackupCodes(user.id);

  return (
    <MobileSubViewLayout
      title="Bảo mật & xác thực"
      subtitle={user?.email}
      backTestId="back-to-workspace-btn"
      onBack={() => router.navigate('/app')}
      className="max-md:[&_button]:min-h-[44px] max-md:[&_button]:min-w-[44px] max-md:[&_button]:touch-manipulation selection:bg-white selection:text-black"
    >
      <div
        data-testid="account-security-view"
        className="satellite-content w-full max-w-3xl mx-auto pt-4 sm:pt-6 pb-16 px-4 space-y-6"
      >
        {/* Nút Quay Lại Bàn Học & User ID cho Desktop Web */}
        {!isMobileOrNative && (
          <div className="flex items-center justify-between">
            <button
              type="button"
              data-testid="back-to-workspace-btn"
              onClick={() => router.navigate('/app')}
              className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer group py-1"
            >
              <ArrowLeft size={16} className="transition-transform group-hover:-translate-x-1 text-zinc-400 group-hover:text-white" />
              <span>Quay lại Workspace</span>
            </button>

            <span
              className="text-[11px] sm:text-xs text-zinc-400 font-mono truncate max-w-[120px] sm:max-w-xs"
              title={user.id}
            >
              ID: {user.id.slice(0, 10)}...
            </span>
          </div>
        )}

        {/* Sub-nav Tabs: Hồ sơ | Bảo mật | Gói cước | Dữ liệu (Full Width Scrollable) */}
        <div className="w-full pb-3 border-b border-zinc-800">
          <div className="grid grid-cols-2 min-[380px]:grid-cols-4 sm:flex sm:items-center gap-1.5 p-1 bg-zinc-900/80 rounded-xl border border-zinc-800 text-xs [&_button]:justify-center max-sm:[&_svg]:hidden">
            <button
              type="button"
              data-testid="nav-tab-profile"
              onClick={() => router.navigate('/profile')}
              className="px-3.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <User size={13} className="text-zinc-400" />
              <span>Hồ sơ</span>
            </button>
            <button
              type="button"
              className="px-3.5 py-1.5 rounded-lg bg-zinc-800 text-white font-medium border border-zinc-700 shadow-sm transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Shield size={13} className="text-zinc-200" />
              <span>Bảo mật</span>
            </button>
            <button
              type="button"
              data-testid="nav-tab-billing"
              onClick={() => router.navigate('/billing')}
              className="px-3.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <CreditCard size={13} className="text-zinc-400" />
              <span>Gói cước</span>
            </button>
            <button
              type="button"
              data-testid="nav-tab-privacy"
              onClick={() => router.navigate('/privacy-data')}
              className="px-3.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Database size={13} className="text-zinc-400" />
              <span>Dữ liệu</span>
            </button>
          </div>
        </div>

        {/* Header Tiêu Đề Trang */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <Shield size={20} className="text-zinc-200 shrink-0" />
            <h1 className="text-xl sm:text-2xl font-bold text-[#ECEFF4] tracking-tight">
              Trung tâm bảo mật tài khoản
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
            Quản lý phương thức đăng nhập và bảo mật 2 lớp (2FA).
          </p>
        </div>

        {statusMessage && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 shadow-sm ${
              statusMessage.type === 'success'
                ? 'border-zinc-700 bg-zinc-900 text-zinc-200'
                : 'border-rose-900/40 bg-zinc-900 text-rose-300'
            }`}
          >
            {statusMessage.type === 'success' ? (
              <CheckCircle2 size={15} className="shrink-0 text-zinc-200" />
            ) : (
              <AlertCircle size={15} className="shrink-0 text-rose-400" />
            )}
            <span className="font-medium">{statusMessage.text}</span>
          </div>
        )}

        {/* ========================================================================= */}
        {/* MỤC 1: XÁC THỰC 2 BƯỚC THẬT 100% (GOOGLE AUTHENTICATOR / TOTP 2FA)       */}
        {/* ========================================================================= */}
        <div data-testid="totp-security-card" className="p-5 sm:p-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-zinc-800 text-zinc-200 flex items-center justify-center border border-zinc-700">
                <QrCode size={16} />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">Xác thực 2 bước (Authenticator / TOTP 2FA)</h2>
                <div className="text-[11px] text-zinc-400">
                  Chuẩn bảo mật quốc tế tương thích Google Authenticator, Microsoft Authenticator, Authy, Apple Keychain.
                </div>
              </div>
            </div>

            <span
              className="border border-zinc-800 bg-zinc-900/60 text-zinc-300 text-xs px-2.5 py-1 rounded-md flex items-center gap-1.5 shrink-0 whitespace-nowrap"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  is2FaActive ? 'bg-zinc-100 shadow-[0_0_6px_rgba(255,255,255,0.4)]' : 'bg-zinc-600'
                }`}
              />
              <span className="font-mono text-[11px]">
                {is2FaActive ? 'Đã kích hoạt (bảo mật cao)' : 'Chưa kích hoạt'}
              </span>
            </span>
          </div>

          {is2FaActive ? (
            /* Trạng thái ĐÃ KÍCH HOẠT 2FA */
            <div className="space-y-3 pt-1">
              <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-zinc-800 text-zinc-200 flex items-center justify-center border border-zinc-700 shrink-0">
                    <ShieldCheck size={16} className="text-zinc-200" />
                  </div>
                  <div>
                    <div className="font-semibold text-white flex items-center gap-2 flex-wrap">
                      <span>Ứng dụng xác thực (rfc 6238 totp)</span>
                      <span className="border border-zinc-800 bg-zinc-900/80 text-zinc-300 text-[10px] px-2 py-0.5 rounded font-mono">
                        Mã 6 số / 30s
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      Bảo vệ tài khoản mỗi khi đăng nhập từ trình duyệt hoặc thiết bị mới.
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {savedBackupCodes.length > 0 && (
                    <button
                      type="button"
                      data-testid="btn-view-backup-codes"
                      onClick={() => setShowBackupCodesModal(true)}
                      className="px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-xs font-medium transition cursor-pointer whitespace-nowrap"
                    >
                      Mã dự phòng ({savedBackupCodes.length})
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="btn-disable-2fa"
                    onClick={() => setShowDisable2FaModal(true)}
                    className="px-3 py-1.5 rounded-lg border border-zinc-800 hover:border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white text-xs font-medium transition cursor-pointer whitespace-nowrap"
                  >
                    Tắt 2FA
                  </button>
                </div>
              </div>

              </div>
          ) : (
            /* Trạng thái CHƯA KÍCH HOẠT 2FA */
            <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-zinc-800 text-zinc-400 flex items-center justify-center border border-zinc-700 shrink-0">
                  <Smartphone size={16} />
                </div>
                <div>
                  <div className="font-semibold text-white">Chưa thiết lập ứng dụng xác thực 2 bước</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    Quét mã QR bằng ứng dụng Google Authenticator trên điện thoại để bảo vệ tài khoản khỏi đánh cắp mật khẩu.
                  </div>
                </div>
              </div>

              <button
                type="button"
                data-testid="btn-open-totp-setup"
                onClick={handleOpenTotpSetup}
                className="px-4 py-2 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-medium text-xs transition cursor-pointer shrink-0 shadow-sm whitespace-nowrap flex items-center gap-1.5"
              >
                <QrCode size={14} />
                <span>Bật 2FA bằng ứng dụng</span>
              </button>
            </div>
          )}
        </div>

        {/* ========================================================================= */}
        {/* MỤC 2: PHƯƠNG THỨC XÁC THỰC ĐÃ LIÊN KẾT                                  */}
        {/* ========================================================================= */}
        <div className="p-5 sm:p-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-4">
          <h2 className="text-sm font-semibold text-white">Phương thức xác thực đã liên kết</h2>

          <div className="space-y-3">
            <div className="flex items-center justify-between p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 text-xs gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-100 font-bold text-sm shrink-0">
                  G
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-white truncate">Google</div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {isGoogleAccount
                      ? `Đã liên kết với Google ID (${user.googleId || 'Verified'})`
                      : 'Chưa liên kết tài khoản Google'}
                  </div>
                </div>
              </div>

              {isGoogleAccount ? (
                <span className="border border-zinc-800 bg-zinc-900/60 text-zinc-300 text-xs px-2.5 py-1 rounded-md flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-zinc-700 shadow-[0_0_6px_rgba(255,255,255,0.6)]" />
                  <span className="font-mono text-[10px] text-zinc-300 font-bold">Đã kết nối</span>
                </span>
              ) : (
                <button
                  type="button"
                  data-testid="btn-link-google-account"
                  onClick={async () => {
                    await authService.signInWithOAuth('google');
                  }}
                  className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-medium transition cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap shadow-sm"
                >
                  <span>Liên kết Google</span>
                </button>
              )}
            </div>

            <div className="flex items-center justify-between p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 text-xs gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-300 shrink-0">
                  <Key size={15} />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-white truncate">Mật khẩu cá nhân</div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {isGoogleAccount
                      ? 'Đăng nhập trực tiếp bằng Google (không dùng mật khẩu cục bộ)'
                      : 'Đang bảo vệ tài khoản bằng mật khẩu cục bộ đã băm SHA-256'}
                  </div>
                </div>
              </div>

              <span className="border border-zinc-800 bg-zinc-900/60 text-zinc-300 text-xs px-2.5 py-1 rounded-md flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-400" />
                <span className="font-mono text-[10px]">
                  {isGoogleAccount ? 'Tùy chọn' : 'Đang hoạt động'}
                </span>
              </span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-zinc-950/40 border border-zinc-800/80 text-[11px] text-zinc-400 flex items-start gap-2 leading-relaxed">
            <Info size={14} className="text-zinc-400 shrink-0 mt-0.5" />
            <span>
              <strong>Bảo mật tài khoản đa nền tảng:</strong> Bạn có thể sử dụng phương thức đăng nhập Google một chạm, mật khẩu an toàn kết hợp với mã xác thực 2 bước TOTP để bảo vệ dữ liệu tối đa.
            </span>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* MỤC 3: ĐỔI MẬT KHẨU HOẶC THIẾT LẬP MẬT KHẨU PHỤ CHO GOOGLE OAUTH       */}
        {/* ========================================================================= */}
        {isGoogleAccount ? (
          <div className="p-5 sm:p-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Lock size={15} className="text-zinc-300 shrink-0" />
                <span>Thiết lập mật khẩu phụ cho tài khoản Google</span>
              </h2>
              {hasGooglePasswordSet && (
                <span className="px-2.5 py-0.5 rounded-full bg-zinc-700/10 border border-zinc-500/30 text-zinc-300 text-[10px] font-mono self-start sm:self-auto">
                  ✓ Đã có mật khẩu phụ
                </span>
              )}
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Bạn đang liên kết đăng nhập bằng <strong>Google</strong>. Thiết lập thêm mật khẩu phụ độc lập giúp bạn có thể đăng nhập trên máy tính công cộng bằng email &amp; mật khẩu mà không cần đăng nhập Google cá nhân.
            </p>

            <form onSubmit={handleSetGoogleSecondaryPassword} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-zinc-300 font-medium mb-1.5">
                    Mật khẩu mới (tối thiểu 6 ký tự)
                  </label>
                  <input
                    type="password"
                    aria-label="Mật khẩu phụ mới" data-testid="input-google-secondary-password"
                    value={googleSecondaryPassword}
                    onChange={(e) => setGoogleSecondaryPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-950 text-white focus:outline-none focus:border-zinc-400 transition"
                    placeholder="Nhập mật khẩu phụ mới..."
                    required
                  />
                </div>
                <div>
                  <label className="block text-zinc-300 font-medium mb-1.5">
                    Xác nhận mật khẩu mới
                  </label>
                  <input
                    type="password"
                    aria-label="Xác nhận mật khẩu phụ" data-testid="input-google-confirm-password"
                    value={googleConfirmPassword}
                    onChange={(e) => setGoogleConfirmPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-950 text-white focus:outline-none focus:border-zinc-400 transition"
                    placeholder="Nhập lại mật khẩu phụ..."
                    required
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={isSettingGooglePassword}
                  data-testid="btn-submit-google-secondary-password"
                  className="px-5 py-2.5 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold text-xs transition cursor-pointer shadow-sm active:scale-98 disabled:opacity-50"
                >
                  {isSettingGooglePassword
                    ? 'Đang lưu...'
                    : hasGooglePasswordSet
                    ? 'Cập Nhật Mật Khẩu Phụ'
                    : 'Thiết lập mật khẩu phụ'}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="p-5 sm:p-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Lock size={15} className="text-zinc-400 shrink-0" />
                <span>Đổi mật khẩu cá nhân</span>
              </h2>

              <button
                type="button"
                onClick={() => {
                  setShowEmailOtpMode(!showEmailOtpMode);
                  setStatusMessage(null);
                }}
                className="text-xs text-zinc-300 hover:underline cursor-pointer"
              >
                {showEmailOtpMode ? '← Đổi bằng mật khẩu cũ' : 'Đổi nhanh qua mã OTP Email →'}
              </button>
            </div>

            {showEmailOtpMode ? (
              /* ĐỔI MẬT KHẨU QUA OTP EMAIL */
              <form onSubmit={handleVerifyEmailOtpChangePassword} className="space-y-4 text-xs">
                <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800 text-[11px] text-zinc-400 flex items-center justify-between gap-3">
                  <span>Hệ thống sẽ gửi mã 6 số về email: <strong className="text-white">{user.email}</strong></span>
                  <button
                    type="button"
                    onClick={handleSendEmailOtp}
                    disabled={isSendingEmailOtp}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium shrink-0 transition cursor-pointer"
                  >
                    {isSendingEmailOtp ? 'Đang gửi...' : 'Gửi Mã Xác Minh'}
                  </button>
                </div>

                <div>
                  <label className="block text-zinc-300 font-medium mb-1.5">
                    Mã otp 6 số từ email
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    aria-label="Mã xác thực email" data-testid="input-email-otp"
                    value={emailOtpCode}
                    onChange={(e) => setEmailOtpCode(e.target.value.replace(/\s+/g, ''))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-500/40 bg-zinc-950 text-white font-mono text-center tracking-widest text-base font-bold focus:outline-none focus:border-zinc-400 transition"
                    placeholder="123456"
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-zinc-300 font-medium mb-1.5">
                      Mật khẩu mới (tối thiểu 6 ký tự)
                    </label>
                    <input
                      type="password"
                      aria-label="Mật khẩu mới" data-testid="input-new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-950 text-white focus:outline-none focus:border-zinc-400 transition"
                      placeholder="Mật khẩu mới an toàn..."
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-300 font-medium mb-1.5">
                      Xác nhận mật khẩu mới
                    </label>
                    <input
                      type="password"
                      aria-label="Xác nhận mật khẩu mới" data-testid="input-confirm-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-950 text-white focus:outline-none focus:border-zinc-400 transition"
                      placeholder="Nhập lại mật khẩu mới..."
                      required
                    />
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={isChangingPass}
                    data-testid="btn-submit-change-password-otp"
                    className="px-5 py-2.5 rounded-xl bg-zinc-700 hover:bg-zinc-700 text-white font-bold text-xs transition cursor-pointer shadow-sm active:scale-98 disabled:opacity-50"
                  >
                    {isChangingPass ? 'Đang cập nhật...' : 'Xác Nhận & Đổi Mật Khẩu'}
                  </button>
                </div>
              </form>
            ) : (
              /* ĐỔI MẬT KHẨU TRUYỀN THỐNG */
              <form onSubmit={handleChangePassword} className="space-y-4 text-xs">
                <div>
                  <label className="block text-zinc-300 font-medium mb-1.5">
                    Mật khẩu hiện tại
                  </label>
                  <input
                    type="password"
                    aria-label="Mật khẩu hiện tại" data-testid="input-old-password"
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-950 text-white focus:outline-none focus:border-zinc-400 transition"
                    placeholder="Nhập mật khẩu cũ của bạn..."
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-zinc-300 font-medium mb-1.5">
                      Mật khẩu mới (tối thiểu 6 ký tự)
                    </label>
                    <input aria-label="Mật khẩu mới"
                      type="password"
                      data-testid="input-new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-950 text-white focus:outline-none focus:border-zinc-400 transition"
                      placeholder="Mật khẩu mới an toàn..."
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-300 font-medium mb-1.5">
                      Xác nhận mật khẩu mới
                    </label>
                    <input aria-label="Xác nhận mật khẩu mới"
                      type="password"
                      data-testid="input-confirm-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-950 text-white focus:outline-none focus:border-zinc-400 transition"
                      placeholder="Nhập lại mật khẩu mới..."
                      required
                    />
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={isChangingPass}
                    data-testid="btn-submit-change-password"
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold text-xs transition cursor-pointer shadow-sm active:scale-98 disabled:opacity-50"
                  >
                    {isChangingPass ? 'Đang cập nhật...' : 'Cập Nhật Mật Khẩu'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* MỤC 4: QUẢN LÝ PHIÊN ĐĂNG NHẬP                                           */}
        {/* ========================================================================= */}
        <div className="p-5 sm:p-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Globe size={15} className="text-zinc-400 shrink-0" />
              <span className="whitespace-nowrap">Quản lý phiên đăng nhập (session security)</span>
            </h2>
            <button
              type="button"
              onClick={logout}
              className="text-xs text-zinc-400 hover:text-white flex items-center gap-1.5 transition cursor-pointer self-start sm:self-auto shrink-0"
            >
              <LogOut size={13} />
              <span>Đăng xuất phiên này</span>
            </button>
          </div>

          <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <Smartphone size={16} className="text-zinc-400 shrink-0 mt-0.5 sm:mt-0" />
              <div className="min-w-0">
                <div className="font-semibold text-white flex items-center gap-2 flex-wrap">
                  <span>Thiết bị đang sử dụng</span>
                  <span className="border border-zinc-800 bg-zinc-900/80 text-zinc-300 text-[10px] px-2 py-0.5 rounded font-mono">
                    Phiên hiện tại
                  </span>
                </div>
                <div
                  className="text-[11px] text-zinc-400 font-mono truncate max-w-[200px] sm:max-w-xs mt-0.5"
                  title={typeof navigator !== 'undefined' ? navigator.userAgent : 'Client Session'}
                >
                  {typeof navigator !== 'undefined' ? navigator.userAgent : 'Client Session'}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-zinc-400 font-mono sm:text-right shrink-0 whitespace-nowrap">
              Phiên bảo mật cục bộ
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-zinc-950/40 border border-zinc-800">
            <div>
              <div className="text-xs font-semibold text-zinc-200">Đăng xuất khỏi tất cả các thiết bị khác</div>
              <div className="text-[11px] text-zinc-400">Vô hiệu hóa phiên làm việc trên các máy tính lạ hoặc thiết bị công cộng khác.</div>
            </div>
            <button
              type="button"
              data-testid="btn-signout-others"
              disabled={isSigningOutOthers}
              onClick={handleSignOutOtherDevices}
              className="px-4 py-2 rounded-xl border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white text-xs font-medium transition cursor-pointer shrink-0 whitespace-nowrap"
            >
              {isSigningOutOthers ? 'Đang xử lý...' : 'Đăng xuất thiết bị khác'}
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* MỤC 5: VÙNG NGUY HIỂM (DANGER ZONE - GDPR)                               */}
        {/* ========================================================================= */}
        <div className="p-5 sm:p-6 rounded-2xl border border-zinc-800 bg-zinc-900/30 space-y-4">
          <div className="flex items-center gap-2 text-zinc-300">
            <AlertTriangle size={16} className="text-zinc-400" />
            <h2 className="text-sm font-semibold text-white">Vùng nguy hiểm (danger zone)</h2>
          </div>

          <p className="text-xs text-zinc-400 leading-relaxed">
            Sau khi xóa tài khoản, toàn bộ thông tin cá nhân, hồ sơ học tập, ghi chú, danh sách nhiệm vụ và quyền lợi gói cước sẽ bị xóa sạch vĩnh viễn khỏi hệ thống.
          </p>

          <div className="pt-1 flex items-center justify-between flex-wrap gap-3">
            <div className="text-xs text-zinc-400">
              Hành động này không thể hoàn tác sau khi đã thực hiện.
            </div>
            <button
              type="button"
              data-testid="btn-open-delete-account"
              onClick={() => setShowDeleteModal(true)}
              className="px-4 py-2 rounded-xl border border-zinc-800 hover:border-rose-900/50 bg-zinc-900/60 hover:bg-rose-950/20 text-zinc-400 hover:text-rose-300 text-xs font-medium transition flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 size={13} />
              <span>Xóa tài khoản vĩnh viễn</span>
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: THIẾT LẬP GOOGLE AUTHENTICATOR (TOTP 2FA) THẬT 100%             */}
      {/* ========================================================================= */}
      {showTotpSetupModal && totpSetupData && (
        <div ref={setupDialog} role="dialog" aria-modal="true" aria-label="Thiết lập xác thực hai bước" tabIndex={-1} className="satellite-content fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-lg rounded-2xl bg-zinc-900 border border-zinc-800 p-6 text-white shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-2 font-bold text-sm text-zinc-100">
                <QrCode size={18} />
                <span>Thiết lập xác thực 2 bước (Google Authenticator)</span>
              </div>
              <button aria-label="Đóng hộp thoại"
                type="button"
                onClick={() => {
                  setShowTotpSetupModal(false);
                  setTotpError(null);
                }}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
              >
                <X size={16} />
              </button>
            </div>

            {totpError && (
              <div className="p-3 rounded-xl border border-rose-900/40 bg-zinc-950 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0 text-rose-400" />
                <span>{totpError}</span>
              </div>
            )}

            {/* Bước 1: Quét mã QR */}
            <div className="space-y-2 text-xs">
              <div className="font-semibold text-zinc-200">
                Bước 1: quét mã QR bằng ứng dụng authenticator
              </div>
              <p className="text-zinc-400">
                Mở ứng dụng <strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong> hoặc <strong>Authy</strong> trên điện thoại và quét mã QR này:
              </p>
              <div className="flex justify-center py-2">
                <div className="bg-white p-3 rounded-2xl inline-block shadow-md">
                  <img
                    src={totpSetupData.qrCodeUrl}
                    alt="Mã QR TOTP"
                    className="w-48 h-48 block"
                  />
                </div>
              </div>
            </div>

            {/* Bước 2: Hoặc nhập mã thủ công */}
            <div className="space-y-2 text-xs border-t border-zinc-800 pt-3">
              <div className="font-semibold text-zinc-200">
                Bước 2: hoặc nhập mã khóa bí mật thủ công
              </div>
              <p className="text-zinc-400">
                Nếu camera không quét được, hãy chọn &quot;nhập khóa thiết lập&quot; trên ứng dụng:
              </p>
              <div className="flex items-center gap-2 bg-zinc-950 p-2.5 rounded-xl border border-zinc-800">
                <code className="font-mono text-xs tracking-wider text-zinc-200 flex-1 select-all break-all">
                  {totpSetupData.formattedSecret}
                </code>
                <button
                  type="button"
                  onClick={handleCopySecret}
                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1 cursor-pointer transition"
                >
                  {hasCopiedSecret ? <Check size={12} className="text-zinc-200" /> : <Copy size={12} />}
                  <span>{hasCopiedSecret ? 'Đã chép' : 'Sao chép'}</span>
                </button>
              </div>
            </div>

            {/* Mã dự phòng khôi phục */}
            <div className="space-y-2 text-xs border-t border-zinc-800 pt-3">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-zinc-200">
                  Mã khôi phục dự phòng (lưu lại đề phòng mất điện thoại)
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyBackupCodes(totpSetupData.backupCodes)}
                  className="text-zinc-400 hover:text-white flex items-center gap-1 text-[11px] cursor-pointer"
                >
                  {hasCopiedBackupCodes ? <Check size={11} className="text-zinc-200" /> : <Copy size={11} />}
                  <span>{hasCopiedBackupCodes ? 'Đã sao chép' : 'Chép 8 mã'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 font-mono text-[11px] text-zinc-300 text-center">
                {totpSetupData.backupCodes.map((code, i) => (
                  <div key={i} className="p-1 rounded bg-zinc-900/60 border border-zinc-800/80">
                    {code}
                  </div>
                ))}
              </div>
            </div>

            {/* Bước 3: Nhập mã 6 số từ điện thoại để kích hoạt */}
            <form onSubmit={handleConfirmTotpSetup} className="space-y-3 border-t border-zinc-800 pt-3">
              <div className="space-y-1">
                <label className="block text-zinc-200 text-xs font-semibold">
                  Bước 3: nhập mã xác thực 6 chữ số từ app điện thoại
                </label>
                <input
                  type="text"
                  maxLength={6}
                  autoFocus
                  aria-label="Mã xác thực hai bước" data-testid="input-totp-verify-code"
                  value={totpInputCode}
                  onChange={(e) => setTotpInputCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full px-3.5 py-3 rounded-xl border border-zinc-700 bg-zinc-950 text-white text-center font-mono text-xl tracking-[0.3em] focus:outline-none focus:border-zinc-300 transition"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setShowTotpSetupModal(false)}
                  className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-300 transition cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  data-testid="btn-confirm-enable-totp"
                  disabled={totpInputCode.length !== 6 || isVerifyingTotp}
                  className="px-5 py-2 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B1120] text-xs font-semibold transition cursor-pointer shadow-sm"
                >
                  {isVerifyingTotp ? 'Đang xác minh...' : 'Kích hoạt 2FA'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: XEM LẠI MÃ DỰ PHÒNG KHÔI PHỤC (BACKUP CODES MODAL)               */}
      {/* ========================================================================= */}
      {showBackupCodesModal && (
        <div ref={backupDialog} role="dialog" aria-modal="true" aria-label="Mã dự phòng" tabIndex={-1} className="satellite-content fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-zinc-800 p-6 text-white shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
              <div className="flex items-center gap-2 font-bold text-sm text-zinc-200">
                <Key size={16} />
                <span>Mã dự phòng khôi phục</span>
              </div>
              <button aria-label="Đóng hộp thoại"
                type="button"
                onClick={() => setShowBackupCodesModal(false)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white"
              >
                <X size={15} />
              </button>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Mỗi mã dự phòng chỉ có thể sử dụng 1 lần để đăng nhập khi bạn không mang theo điện thoại:
            </p>

            <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-zinc-950 border border-zinc-800 font-mono text-xs text-zinc-300 text-center">
              {savedBackupCodes.map((code, idx) => (
                <div key={idx} className="p-1.5 rounded bg-zinc-900 border border-zinc-800">
                  {code}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => handleCopyBackupCodes(savedBackupCodes)}
                className="px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                {hasCopiedBackupCodes ? <Check size={12} className="text-zinc-200" /> : <Copy size={12} />}
                <span>{hasCopiedBackupCodes ? 'Đã sao chép' : 'Sao chép mã'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowBackupCodesModal(false)}
                className="px-4 py-1.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: XÁC NHẬN TẮT 2FA                                                */}
      {/* ========================================================================= */}
      {showDisable2FaModal && (
        <div ref={disableDialog} role="dialog" aria-modal="true" aria-label="Tắt xác thực hai bước" tabIndex={-1} className="satellite-content fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-zinc-800 p-6 text-white shadow-2xl space-y-4">
            <div className="flex items-center gap-2 font-bold text-sm text-zinc-200">
              <AlertTriangle size={16} className="text-zinc-400" />
              <span>Tắt xác thực 2 bước</span>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Bạn có chắc chắn muốn tắt tính năng xác thực 2 bước? Tài khoản sẽ mất đi lớp bảo vệ bổ sung khi đăng nhập từ thiết bị lạ.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setShowDisable2FaModal(false)}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-300 transition cursor-pointer"
              >
                Giữ lại
              </button>
              <button
                type="button"
                data-testid="btn-confirm-disable-2fa"
                disabled={isDisabling2Fa}
                onClick={handleConfirmDisable2Fa}
                className="px-4 py-2 rounded-xl border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white text-xs font-medium transition cursor-pointer"
              >
                {isDisabling2Fa ? 'Đang tắt...' : 'Xác nhận tắt'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: XÁC NHẬN XÓA TÀI KHOẢN VĨNH VIỄN (GDPR)                         */}
      {/* ========================================================================= */}
      {showDeleteModal && (
        <div ref={deleteDialog} role="dialog" aria-modal="true" aria-label="Xóa tài khoản" tabIndex={-1} className="satellite-content fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-2xl bg-zinc-900 border border-zinc-800 p-6 text-white shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
              <div className="flex items-center gap-2 font-bold text-sm text-zinc-200">
                <AlertTriangle size={16} className="text-rose-400" />
                <span>Cảnh báo: xóa tài khoản vĩnh viễn</span>
              </div>
              <button aria-label="Đóng hộp thoại"
                type="button"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeleteConfirmationText('');
                }}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
              >
                <X size={15} />
              </button>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Bạn đang chuẩn bị xóa tài khoản <strong>{user.email}</strong>. Mọi công việc, ghi chú trên thiết bị và phiên đăng nhập sẽ bị xóa hoàn toàn khỏi cơ sở dữ liệu.
            </p>

            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-300 text-xs">
              Để xác nhận xóa, vui lòng nhập chính xác cụm từ: <strong className="font-mono text-white select-all">XOA TAI KHOAN</strong>
            </div>

            <div>
              <input
                type="text"
                autoFocus
                aria-label="Cụm từ xác nhận xóa tài khoản" data-testid="input-confirm-delete-phrase"
                value={deleteConfirmationText}
                onChange={(e) => setDeleteConfirmationText(e.target.value)}
                placeholder="Gõ 'xoa tai khoan' vào đây..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-950 text-white text-xs font-mono tracking-wider focus:outline-none focus:border-zinc-400 transition"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeleteConfirmationText('');
                }}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-300 transition cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                data-testid="btn-confirm-delete-account"
                disabled={deleteConfirmationText.trim() !== 'XOA TAI KHOAN' || isDeletingAccount}
                onClick={handleConfirmDeleteAccount}
                className="px-5 py-2 rounded-xl border border-zinc-800 hover:border-rose-900/50 bg-zinc-900/60 hover:bg-rose-950/20 disabled:opacity-40 disabled:cursor-not-allowed text-rose-300 text-xs font-medium transition flex items-center gap-1.5 cursor-pointer"
              >
                {isDeletingAccount ? 'Đang xóa...' : 'Xác nhận xóa vĩnh viễn'}
              </button>
            </div>
          </div>
        </div>
      )}
    </MobileSubViewLayout>
  );
};

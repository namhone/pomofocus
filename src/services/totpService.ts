/**
 * Dịch vụ Xác Thực 2 Bước (TOTP 2FA - RFC 6238 / RFC 4226)
 * Tương thích 100% với Google Authenticator, Microsoft Authenticator, Authy, 1Password, Apple Keychain.
 * Bảo mật Cloud-First: Xác thực TOTP và backup codes hoàn toàn trong Postgres qua
 * `enable_user_totp`, `verify_user_totp(p_code, p_user_id)`, `disable_user_totp` RPCs.
 * Tuyệt đối KHÔNG lưu `totp_secret` hoặc `backup_codes` vào `localStorage` hay `public.profiles`.
 */

import { authService, UserProfile } from './authService';
import { ProfileService } from './profileService';
import { supabase } from '../lib/supabase';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config/env';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TIME_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
export const TOTP_STORAGE_KEY_PREFIX = 'pomofocus_totp_secret_';
export const BACKUP_CODES_KEY_PREFIX = 'pomofocus_backup_codes_';

const isTestEnv = typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test';
const memoryTotpCache = new Map<string, { secret: string; backupCodes: string[] }>();

function clearLegacyLocalTotpKeys(userId: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.removeItem(TOTP_STORAGE_KEY_PREFIX + userId);
    localStorage.removeItem(BACKUP_CODES_KEY_PREFIX + userId);
    localStorage.removeItem(`pomodoro_totp_secret_${userId}`);
    localStorage.removeItem(`pomodoro_totp_backup_codes_${userId}`);
  } catch {}
}

/**
 * Mã hóa byte array sang chuỗi Base32 chuẩn RFC 4648
 */
export function base32Encode(buffer: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;

    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

/**
 * Giải mã chuỗi Base32 về mảng byte Uint8Array
 */
export function base32Decode(base32: string): Uint8Array {
  const clean = base32.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;

    value = (value << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return new Uint8Array(bytes);
}

/**
 * Sinh khóa bí mật ngẫu nhiên (Secret Key) 20 bytes (32 ký tự Base32)
 */
export function generateTotpSecret(): string {
  const bytes = new Uint8Array(20);
  if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return base32Encode(bytes);
}

/**
 * Định dạng khóa bí mật thành các cụm 4 chữ cái để người dùng dễ đọc và nhập tay
 */
export function formatSecretKey(secret: string): string {
  const clean = secret.toUpperCase().replace(/\s+/g, '');
  return clean.match(/.{1,4}/g)?.join(' ') || clean;
}

/**
 * Tạo URL chuẩn TOTP: otpauth://totp/...
 */
export function generateOtpauthUri(
  secret: string,
  email: string,
  issuer: string = 'PomoFocus'
): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(email)}`;
  const cleanSecret = secret.toUpperCase().replace(/\s+/g, '');
  return `otpauth://totp/${label}?secret=${cleanSecret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TIME_STEP_SECONDS}`;
}

/**
 * Lấy URL hình ảnh mã QR (SVG độ nét cao) từ otpauth URI
 */
export function getQrCodeImageUrl(otpauthUri: string): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(otpauthUri)}&margin=8&format=svg`;
}

/**
 * Tính toán mã 6 số TOTP tại một timestamp xác định (RFC 6238)
 */
export async function calculateTotpCode(
  secret: string,
  timestampMs: number = Date.now()
): Promise<string> {
  const counter = Math.floor(Math.floor(timestampMs / 1000) / TIME_STEP_SECONDS);
  const secretBytes = base32Decode(secret);

  const counterBuffer = new ArrayBuffer(8);
  const view = new DataView(counterBuffer);
  view.setUint32(0, Math.floor(counter / 0x100000000), false);
  view.setUint32(4, counter >>> 0, false);

  const subtle = (typeof window !== 'undefined' && window.crypto?.subtle)
    || (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle);

  if (!subtle) {
    throw new Error('Web Crypto Subtle API không khả dụng trên môi trường này.');
  }

  const hmacKey = await subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const signature = await subtle.sign('HMAC', hmacKey, counterBuffer);
  const hmacResult = new Uint8Array(signature);

  const offset = hmacResult[hmacResult.length - 1] & 0x0f;
  const binary =
    ((hmacResult[offset] & 0x7f) << 24) |
    ((hmacResult[offset + 1] & 0xff) << 16) |
    ((hmacResult[offset + 2] & 0xff) << 8) |
    (hmacResult[offset + 3] & 0xff);

  const otp = binary % 10 ** TOTP_DIGITS;
  return otp.toString().padStart(TOTP_DIGITS, '0');
}

/**
 * Xác thực mã OTP 6 số do người dùng nhập từ ứng dụng Authenticator (RFC 6238, ±1 bước)
 */
export async function verifyTotpCode(
  secret: string,
  userInputCode: string,
  windowSteps: number = 1
): Promise<{ valid: boolean; message?: string }> {
  const cleanCode = (userInputCode || '').trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false, message: 'Mã xác thực phải gồm đúng 6 chữ số.' };
  }

  const now = Date.now();
  const stepMs = TIME_STEP_SECONDS * 1000;

  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const candidateTime = now + offset * stepMs;
    const expected = await calculateTotpCode(secret, candidateTime);
    if (expected === cleanCode) {
      return { valid: true };
    }
  }

  return {
    valid: false,
    message: 'Mã xác thực từ ứng dụng không chính xác hoặc đã hết hạn (mỗi 30s sẽ đổi mã mới).'
  };
}

/**
 * Sinh danh sách 8 mã dự phòng (One-time Backup Codes) định dạng XXXX-XXXX
 */
export function generateBackupRecoveryCodes(count: number = 8): string[] {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const codes: string[] = [];

  for (let i = 0; i < count; i++) {
    let p1 = '';
    let p2 = '';
    for (let j = 0; j < 4; j++) {
      p1 += chars[Math.floor(Math.random() * chars.length)];
      p2 += chars[Math.floor(Math.random() * chars.length)];
    }
    codes.push(`${p1}-${p2}`);
  }

  return codes;
}

async function callVerifyUserTotpRpc(
  params: { p_code: string | null; p_user_id: string },
  accessToken?: string
): Promise<{ data: any; error: any }> {
  if (accessToken && accessToken.split('.').length === 3) {
    try {
      const baseUrl = SUPABASE_URL.replace(/\/+$/, '');
      const res = await fetch(`${baseUrl}/rest/v1/rpc/verify_user_totp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(params),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({ message: `HTTP ${res.status}` }));
        return { data: null, error: errBody };
      }
      return { data: await res.json(), error: null };
    } catch (err: any) {
      return { data: null, error: { message: err?.message || 'Network error' } };
    }
  }
  if (typeof supabase?.rpc !== 'function') {
    return { data: null, error: { message: 'Supabase RPC unavailable' } };
  }
  return supabase.rpc('verify_user_totp', params);
}

export const totpService = {
  clearMemoryCache(userId?: string): void {
    if (userId) {
      memoryTotpCache.delete(userId);
    } else {
      memoryTotpCache.clear();
    }
  },

  /**
   * Bắt đầu phiên thiết lập 2FA:
   * Sinh Secret Key, URL otpauth và danh sách Backup Codes (chỉ giữ trong state giao diện)
   */
  startSetup(userEmail: string): {
    secret: string;
    formattedSecret: string;
    otpauthUri: string;
    qrCodeUrl: string;
    backupCodes: string[];
  } {
    const secret = generateTotpSecret();
    const formattedSecret = formatSecretKey(secret);
    const otpauthUri = generateOtpauthUri(secret, userEmail);
    const qrCodeUrl = getQrCodeImageUrl(otpauthUri);
    const backupCodes = generateBackupRecoveryCodes(8);

    return {
      secret,
      formattedSecret,
      otpauthUri,
      qrCodeUrl,
      backupCodes
    };
  },

  /**
   * Xác minh mã lần đầu và kích hoạt 2FA TOTP qua RPC `enable_user_totp`.
   * Không lưu secret hay backup codes vào localStorage hay public.profiles.
   */
  async confirmAndEnable(
    userId: string,
    secret: string,
    verificationCode: string,
    backupCodes: string[]
  ): Promise<{ success: boolean; message: string; user?: UserProfile }> {
    const result = await verifyTotpCode(secret, verificationCode);
    if (!result.valid) {
      return {
        success: false,
        message: result.message || 'Mã xác thực không hợp lệ.'
      };
    }

    try {
      if (typeof supabase?.rpc !== 'function') {
        return {
          success: false,
          message: 'Không thể kích hoạt xác thực 2 bước trên máy chủ.'
        };
      }
      const { error: rpcErr } = await supabase.rpc('enable_user_totp', {
        p_secret: secret,
        p_backup_codes: backupCodes,
      });

      if (rpcErr) {
        return {
          success: false,
          message: rpcErr.message || 'Không thể kích hoạt xác thực 2 bước trên máy chủ.'
        };
      }

      const updatedUser = await authService.updateProfile(userId, {
        twoFactorEnabled: true,
        twoFactorMethod: 'totp',
        totpVerifiedAt: Date.now(),
      });

      clearLegacyLocalTotpKeys(userId);
      if (isTestEnv) {
        memoryTotpCache.set(userId, { secret, backupCodes: [...backupCodes] });
      } else {
        memoryTotpCache.delete(userId);
      }

      return {
        success: true,
        message: 'Đã kích hoạt Xác Thực 2 Bước (Google Authenticator) thành công! Tài khoản của bạn hiện được bảo mật cấp cao.',
        user: updatedUser
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi khi cập nhật trạng thái bảo mật.';
      return { success: false, message: msg };
    }
  },

  /**
   * Tắt 2FA TOTP thông qua RPC `disable_user_totp`
   */
  async disable(
    userId: string
  ): Promise<{ success: boolean; message: string; user?: UserProfile }> {
    try {
      if (typeof supabase?.rpc !== 'function') {
        return {
          success: false,
          message: 'Không thể tắt xác thực 2 bước trên máy chủ.'
        };
      }
      const { error: rpcErr } = await supabase.rpc('disable_user_totp', {});
      if (rpcErr) {
        return {
          success: false,
          message: rpcErr.message || 'Không thể tắt xác thực 2 bước trên máy chủ.'
        };
      }

      const updatedUser = await authService.updateProfile(userId, {
        twoFactorEnabled: false,
        twoFactorMethod: undefined,
        totpVerifiedAt: undefined,
      });

      memoryTotpCache.delete(userId);
      clearLegacyLocalTotpKeys(userId);

      return {
        success: true,
        message: 'Đã tắt tính năng Xác Thực 2 Bước.',
        user: updatedUser
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi khi tắt 2FA.';
      return { success: false, message: msg };
    }
  },

  /**
   * Truy vấn trạng thái 2FA từ Supabase Cloud (CHỈ trả về trạng thái boolean, KHÔNG trả về secret)
   */
  async fetchCloud2Fa(
    userId: string,
    email?: string,
    accessToken?: string
  ): Promise<{ isEnabled: boolean }> {
    try {
      if (userId) {
        const { data, error } = await callVerifyUserTotpRpc(
          { p_code: null, p_user_id: userId },
          accessToken
        );
        if (!error && data && typeof data === 'object' && typeof data.is_enabled === 'boolean') {
          return { isEnabled: data.is_enabled };
        }
      }

      let profile: any = null;
      if (userId) {
        profile = await ProfileService.fetchProfile(userId);
      }
      if (!profile && email) {
        profile = await ProfileService.fetchProfileByEmail(email);
      }
      if (profile) {
        return {
          isEnabled: Boolean(profile.two_factor_enabled || profile.is_2fa_enabled),
        };
      }
    } catch (err) {
      console.warn('[totpService] Lỗi fetchCloud2Fa:', err);
    }
    return { isEnabled: false };
  },

  /**
   * Kiểm tra xem tài khoản có bật 2FA hay không (trong phiên hiện tại)
   */
  isTotpEnabled(userId: string): boolean {
    if (!userId) return false;
    const session = authService.getCurrentSession();
    if (session && session.id === userId && session.twoFactorEnabled) {
      return true;
    }
    return memoryTotpCache.has(userId);
  },

  /**
   * Kiểm tra bất đồng bộ trạng thái 2FA từ phiên + Supabase Cloud RPC
   */
  async isTotpEnabledAsync(userId: string, email?: string, accessToken?: string): Promise<boolean> {
    if (this.isTotpEnabled(userId)) return true;
    const cloud = await this.fetchCloud2Fa(userId, email, accessToken);
    return cloud.isEnabled;
  },

  getSecret(userId: string): string | null {
    if (!userId || !isTestEnv) return null;
    return memoryTotpCache.get(userId)?.secret ?? null;
  },

  getBackupCodes(userId: string): string[] {
    if (!userId || !isTestEnv) return [];
    return [...(memoryTotpCache.get(userId)?.backupCodes ?? [])];
  },

  /**
   * Xác thực mã OTP / Backup code trong Postgres qua RPC `verify_user_totp(p_code, p_user_id)`
   */
  async verifyLogin(
    userId: string,
    codeOrBackup: string,
    accessToken?: string
  ): Promise<{ valid: boolean; usedBackupCode?: boolean; message?: string }> {
    const clean = (codeOrBackup || '').trim().toUpperCase();
    if (!clean) {
      return { valid: false, message: 'Vui lòng nhập mã xác thực 6 số hoặc mã dự phòng.' };
    }

    try {
      const { data, error } = await callVerifyUserTotpRpc(
        { p_code: clean, p_user_id: userId },
        accessToken
      );

      if (!error && data && typeof data === 'object') {
        if (data.valid === true) {
          const usedBackupCode = Boolean(data.used_backup_code);
          if (usedBackupCode && isTestEnv) {
            const cached = memoryTotpCache.get(userId);
            if (cached) {
              cached.backupCodes = cached.backupCodes.filter((b) => b.toUpperCase() !== clean);
            }
          }
          return { valid: true, usedBackupCode };
        }
        return {
          valid: false,
          message: 'Mã xác thực 6 chữ số hoặc mã dự phòng không chính xác.'
        };
      }
    } catch (err) {
      console.warn('[totpService] Lỗi gọi verify_user_totp RPC:', err);
    }

    return {
      valid: false,
      message: 'Mã xác thực 6 chữ số hoặc mã dự phòng không chính xác.'
    };
  }
};

import {
  applyCorsHeaders,
  getServiceRoleConfig,
  verifySupabaseUser,
} from '../_lib/auth.js';
import {
  callSupabaseActivatePro,
  savePendingOrder,
} from '../../src/server/momoUtils.js';

interface RequestBody {
  userId?: string;
  userEmail?: string;
  orderId?: string;
  planId?: '1_month' | '1_year' | 'lifetime';
  couponCode?: string;
  returnUrl?: string;
}

const SENTINEL_IDS = new Set([
  'guest',
  'guest_user',
  'anonymous',
  'null',
  'undefined',
  '00000000-0000-0000-0000-000000000000',
]);

export default async function handler(req: any, res: any) {
  if (applyCorsHeaders(req, res, 'GET, POST, OPTIONS')) {
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Phương thức không được hỗ trợ (chỉ nhận POST)' });
  }

  try {
    const body: RequestBody = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { userId, planId = '1_month', couponCode } = body;

    const trimmedUserId = typeof userId === 'string' ? userId.trim() : '';
    if (!trimmedUserId || SENTINEL_IDS.has(trimmedUserId.toLowerCase())) {
      return res.status(401).json({ success: false, error: 'Yêu cầu đăng nhập tài khoản thật để tạo đơn hàng thanh toán' });
    }

    const { supabaseUrl, serviceRoleKey } = getServiceRoleConfig();
    if (supabaseUrl && !serviceRoleKey) {
      return res.status(500).json({
        success: false,
        error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required',
      });
    }

    const authHeader = req.headers?.authorization || req.headers?.Authorization;
    const authUser = await verifySupabaseUser(authHeader);
    if (!authUser) {
      return res.status(401).json({ success: false, error: 'Yêu cầu đăng nhập tài khoản thật để tạo đơn hàng thanh toán' });
    }
    if (authUser.id !== trimmedUserId) {
      return res.status(403).json({ success: false, error: 'Forbidden: Không thể tạo đơn thanh toán cho tài khoản khác' });
    }

    let basePrice = 59000;
    let durationDays: number | null = 30;

    if (planId === '1_year') {
      basePrice = 468000;
      durationDays = 365;
    } else if (planId === 'lifetime') {
      basePrice = 799000;
      durationDays = null;
    }

    let finalPrice = basePrice;
    let is100PercentFree = false;

    // Coupon lookup/redemption ONLY via atomic server-side Supabase RPC (no hardcoded VIP7DAYS/BOSSSECRET shortcuts)
    if (couponCode && typeof couponCode === 'string' && couponCode.trim() !== '') {
      const cleanCoupon = couponCode.trim().toUpperCase();
      if (!supabaseUrl || !serviceRoleKey) {
        return res.status(500).json({
          success: false,
          error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required to validate coupons',
        });
      }

      const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/redeem_dynamic_coupon`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        body: JSON.stringify({ p_code: cleanCoupon, p_user_id: authUser.id }),
      });

      if (!rpcRes.ok) {
        return res.status(400).json({ success: false, error: 'Không thể xác thực mã ưu đãi trên máy chủ.' });
      }

      const couponResult = await rpcRes.json();
      if (!couponResult || couponResult.success !== true) {
        return res.status(400).json({
          success: false,
          error: couponResult?.message || 'Mã ưu đãi không hợp lệ hoặc đã hết lượt sử dụng.',
        });
      }

      const cType = String(couponResult.type || '').toLowerCase();
      if (cType === 'lifetime' || cType === 'free_lifetime') {
        is100PercentFree = true;
        durationDays = null;
        finalPrice = 0;
      } else if (cType === 'free_days') {
        is100PercentFree = true;
        durationDays = Number(couponResult.free_days || 7);
        finalPrice = 0;
      } else if (cType === 'discount_percent') {
        const discount = Math.min(100, Math.max(0, Number(couponResult.discount_percent || 0)));
        finalPrice = Math.max(0, Math.round(basePrice * (1 - discount / 100)));
        if (finalPrice === 0) is100PercentFree = true;
      }
    }

    const shortCode = Math.floor(100000 + Math.random() * 900000);
    const orderId =
      body.orderId && typeof body.orderId === 'string' && /^POMO_[A-Z0-9]{4,10}$/i.test(body.orderId.trim())
        ? body.orderId.trim().toUpperCase()
        : `POMO_${shortCode}`;
    const memo = orderId;

    if (is100PercentFree || finalPrice <= 0) {
      await callSupabaseActivatePro({
        userId: authUser.id,
        orderId,
        amount: 0,
        planType: durationDays === null ? 'lifetime' : planId,
        durationDays,
      });

      return res.status(200).json({
        success: true,
        freeGranted: true,
        orderId,
        amount: 0,
        planId,
        durationDays,
        message: 'Kích hoạt thành công gói PRO thông qua quà tặng Coupon miễn phí!',
      });
    }

    await savePendingOrder({
      userId: authUser.id,
      orderId,
      amount: finalPrice,
      planType: planId,
    });

    const bankCode = 'VPBank';
    const accountNo = process.env.VITE_VIETQR_ACCOUNT_NO || 'AGBSPTJE34IA3A8SAAX';
    const accountName = process.env.VITE_VIETQR_ACCOUNT_NAME || 'HO NGOC BAO NAM';
    const vcbQrUrl = `https://vietqr.app/img?acc=${accountNo}&bank=${bankCode}&amount=${finalPrice}&des=${encodeURIComponent(memo)}`;

    return res.status(200).json({
      success: true,
      orderId,
      amount: finalPrice,
      planId,
      durationDays,
      payUrl: vcbQrUrl,
      qrCodeUrl: vcbQrUrl,
      deeplink: vcbQrUrl,
      memo,
      bankInfo: {
        bankName: 'VPBank',
        accountNumber: accountNo,
        accountName,
      },
      message: 'Khởi tạo mã VietQR SePay VPBank thành công',
    });
  } catch (error: any) {
    console.error('Lỗi khởi tạo thanh toán MoMo:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Lỗi máy chủ khi tạo đơn hàng thanh toán',
    });
  }
}

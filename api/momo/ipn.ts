import { applyCorsHeaders, getServiceRoleConfig } from '../_lib/auth.js';
import {
  buildIpnSignature,
  callSupabaseActivatePro,
  getMoMoConfig,
  isMoMoSandboxMode,
} from '../../src/server/momoUtils.js';

export default async function handler(req: any, res: any) {
  if (applyCorsHeaders(req, res, 'GET, POST, OPTIONS')) {
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  try {
    const momoConfig = getMoMoConfig();
    const { supabaseUrl, serviceRoleKey } = getServiceRoleConfig();

    if (!isMoMoSandboxMode()) {
      if (!momoConfig.secretKey) {
        return res.status(500).json({
          success: false,
          message: 'Server configuration error: MOMO_SECRET_KEY is required outside sandbox mode',
        });
      }
      if (supabaseUrl && !serviceRoleKey) {
        return res.status(500).json({
          success: false,
          message: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required',
        });
      }
    }

    const payload = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const {
      partnerCode,
      orderId,
      requestId,
      amount,
      orderInfo = '',
      orderType = '',
      transId = '',
      resultCode,
      message = '',
      payType = '',
      responseTime = Date.now(),
      extraData = '',
      signature,
      accessKey = momoConfig.accessKey,
    } = payload;

    if (!orderId || !signature) {
      return res.status(400).json({ message: 'Thiếu thông tin đơn hàng hoặc chữ ký' });
    }

    const expectedSignature = buildIpnSignature({
      accessKey,
      amount,
      extraData,
      message,
      orderId,
      orderInfo,
      orderType,
      partnerCode,
      payType,
      requestId,
      responseTime,
      resultCode,
      transId,
      secretKey: momoConfig.secretKey,
    });

    if (signature !== expectedSignature) {
      console.error('[MoMo IPN Security] Chữ ký không hợp lệ! Từ chối xử lý đơn hàng:', orderId);
      return res.status(400).json({ message: 'Invalid signature' });
    }

    if (Number(resultCode) === 0) {
      let parsedExtra: any = {};
      try {
        const decodedStr = Buffer.from(extraData, 'base64').toString('utf-8');
        parsedExtra = JSON.parse(decodedStr);
      } catch {
        try {
          parsedExtra = JSON.parse(extraData);
        } catch {
          parsedExtra = {};
        }
      }

      const userId = parsedExtra.userId;
      const planType = parsedExtra.planType || '1_month';
      const durationDays = parsedExtra.durationDays !== undefined ? parsedExtra.durationDays : 30;

      if (userId && userId !== 'guest_user') {
        const dbResult = await callSupabaseActivatePro({
          userId,
          orderId,
          amount: Number(amount) || 0,
          planType,
          durationDays,
        });

        if (!dbResult.success) {
          console.error('[MoMo IPN] Lỗi gọi activate_pro_subscription RPC:', dbResult.error);
          return res.status(500).json({ message: dbResult.error || 'Failed to activate subscription' });
        }
      }
    } else {
      console.warn(`[MoMo IPN] Giao dịch không thành công hoặc người dùng hủy đơn: resultCode=${resultCode}, orderId=${orderId}`);
    }

    return res.status(200).json({ resultCode: 0, message: 'Success' });
  } catch (err: any) {
    console.error('[MoMo IPN Exception]:', err);
    return res.status(500).json({ message: err.message || 'Internal Server Error' });
  }
}

import {
  applyCorsHeaders,
  getServiceRoleConfig,
  verifySupabaseUser,
} from '../_lib/auth.js';

export default async function handler(req: any, res: any) {
  if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { userId, amount, creditsToAdd, userEmail, email } = body;

    const trimmedUserId = typeof userId === 'string' ? userId.trim() : '';
    const lowerUserId = trimmedUserId.toLowerCase();
    if (
      !trimmedUserId ||
      lowerUserId === 'guest' ||
      lowerUserId === 'guest_user' ||
      lowerUserId === 'anonymous' ||
      lowerUserId === 'null' ||
      lowerUserId === 'undefined' ||
      lowerUserId === '00000000-0000-0000-0000-000000000000'
    ) {
      return res.status(401).json({ error: 'Yêu cầu đăng nhập tài khoản thật để tạo đơn hàng thanh toán' });
    }

    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) {
      return res.status(400).json({ error: 'Số tiền nạp không hợp lệ' });
    }

    const numAmount = Number(amount);
    const numCredits = Number(creditsToAdd || Math.round(numAmount / 100));
    const effectiveUserId = trimmedUserId;
    const effectiveUserEmail = (userEmail || email || '').trim().toLowerCase();

    const { supabaseUrl, serviceRoleKey } = getServiceRoleConfig();
    const hasServiceRoleKey = Boolean(serviceRoleKey);

    if (supabaseUrl && !hasServiceRoleKey) {
      console.error('[create-order] CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing when executing service-role privileged operations.');
      return res.status(500).json({
        success: false,
        error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required for payment order creation',
      });
    }

    if (supabaseUrl) {
      const authHeader = req.headers?.authorization || req.headers?.Authorization;
      const authUser = await verifySupabaseUser(authHeader);
      if (!authUser) {
        return res.status(401).json({ error: 'Yêu cầu đăng nhập tài khoản thật để tạo đơn hàng thanh toán' });
      }
      if (authUser.id !== effectiveUserId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Không thể tạo đơn hàng cho tài khoản khác',
        });
      }
    }

    let orderCode = '';
    let expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const createdAt = new Date().toISOString();

    if (supabaseUrl && hasServiceRoleKey) {
      try {
        const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/get_or_create_payment_order`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
          },
          body: JSON.stringify({
            p_user_id: effectiveUserId,
            p_amount: numAmount,
            p_credits: numCredits,
            p_email: effectiveUserEmail || null,
          }),
        });

        if (rpcRes.ok) {
          const data = await rpcRes.json();
          orderCode = typeof data === 'string' ? data : data?.order_code || '';
        } else {
          const rpcErr = await rpcRes.text();
          console.warn('[create-order] RPC returned status', rpcRes.status, rpcErr);
        }
      } catch (err) {
        console.warn('[create-order] RPC get_or_create_payment_order error:', err);
      }

      if (!orderCode && hasServiceRoleKey) {
        try {
          const filter = effectiveUserEmail
            ? `or=(user_id.eq.${encodeURIComponent(effectiveUserId)},user_email.eq.${encodeURIComponent(effectiveUserEmail)})`
            : `user_id=eq.${encodeURIComponent(effectiveUserId)}`;
          const existingRes = await fetch(
            `${supabaseUrl}/rest/v1/payment_orders?${filter}&status=eq.pending&amount=eq.${numAmount}&expires_at=gt.${encodeURIComponent(new Date().toISOString())}&order=created_at.desc&limit=1`,
            {
              headers: {
                apikey: serviceRoleKey,
                Authorization: `Bearer ${serviceRoleKey}`,
              },
            }
          );
          if (existingRes.ok) {
            const list = await existingRes.json();
            if (Array.isArray(list) && list.length > 0) {
              orderCode = list[0].order_code;
              if (list[0].expires_at) expiresAt = list[0].expires_at;
            }
          }
        } catch (fetchErr) {
          console.warn('[create-order] Direct query payment_orders error:', fetchErr);
        }

        if (!orderCode) {
          const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
          let randomCode = 'PF';
          for (let i = 0; i < 5; i++) {
            randomCode += chars.charAt(Math.floor(Math.random() * chars.length));
          }
          orderCode = randomCode;

          try {
            const insertRes = await fetch(`${supabaseUrl}/rest/v1/payment_orders`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                apikey: serviceRoleKey,
                Authorization: `Bearer ${serviceRoleKey}`,
                Prefer: 'return=minimal',
              },
              body: JSON.stringify({
                order_code: orderCode,
                user_id: effectiveUserId,
                user_email: effectiveUserEmail || null,
                amount: numAmount,
                credits_to_add: numCredits,
                status: 'pending',
                expires_at: expiresAt,
              }),
            });
            if (!insertRes.ok) {
              const insErr = await insertRes.text();
              console.warn('[create-order] Direct insert payment_orders returned', insertRes.status, insErr);
              orderCode = '';
            }
          } catch (insertErr) {
            console.warn('[create-order] Direct insert payment_orders error:', insertErr);
            orderCode = '';
          }
        }
      }
    }

    if (!orderCode && supabaseUrl) {
      console.error('[create-order] Failed to persist payment order to database.');
      return res.status(500).json({
        success: false,
        error: 'Không thể tạo đơn hàng thanh toán trên cơ sở dữ liệu. Vui lòng thử lại sau.',
      });
    }

    if (!orderCode) {
      const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
      let randomCode = 'PF';
      for (let i = 0; i < 5; i++) {
        randomCode += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      orderCode = randomCode;
    }

    const bankAccount = process.env.VITE_VIETQR_ACCOUNT_NO || 'AGBSPTJE34IA3A8SAAX';
    const bankName = process.env.VITE_VIETQR_BANK_NAME || 'VPBank';
    const accountName = process.env.VITE_VIETQR_ACCOUNT_NAME || 'HO NGOC BAO NAM';

    const vietQrUrl = `https://vietqr.app/img?acc=${bankAccount}&bank=${bankName}&amount=${numAmount}&des=${encodeURIComponent(
      orderCode
    )}`;

    return res.status(200).json({
      success: true,
      orderCode,
      amount: numAmount,
      creditsToAdd: numCredits,
      expiresInMinutes: 15,
      expiresAt,
      createdAt,
      vietQrUrl,
      bankInfo: {
        bankName,
        accountNo: bankAccount,
        accountName,
        content: orderCode,
      },
    });
  } catch (error: any) {
    console.error('[create-order] Error:', error);
    return res.status(500).json({ error: 'Internal Server Error', message: error.message });
  }
}

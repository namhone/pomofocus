import {
  applyCorsHeaders,
  getServiceRoleConfig,
  verifySupabaseUser,
} from '../_lib/auth.js';

export default async function handler(req: any, res: any) {
  if (applyCorsHeaders(req, res, 'GET, POST, OPTIONS')) {
    return;
  }

  const orderId = req.query?.orderId || req.body?.orderId || req.query?.orderCode || req.body?.orderCode;
  const requestedUserId = req.query?.userId || req.body?.userId;

  const { supabaseUrl, serviceRoleKey } = getServiceRoleConfig();
  if (supabaseUrl && !serviceRoleKey) {
    return res.status(500).json({
      isPaid: false,
      isPro: false,
      error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required',
    });
  }

  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  const authUser = await verifySupabaseUser(authHeader);
  if (!authUser) {
    return res.status(401).json({
      success: false,
      isPaid: false,
      isPro: false,
      error: 'Unauthorized: Yêu cầu đăng nhập để kiểm tra trạng thái đơn hàng.',
    });
  }

  const cleanRequestedUserId =
    typeof requestedUserId === 'string' && requestedUserId.trim() !== '' ? requestedUserId.trim() : '';
  if (
    cleanRequestedUserId &&
    cleanRequestedUserId !== 'guest' &&
    cleanRequestedUserId !== 'guest_user' &&
    cleanRequestedUserId !== authUser.id &&
    !authUser.isAdmin
  ) {
    return res.status(403).json({
      success: false,
      isPaid: false,
      isPro: false,
      error: 'Forbidden: Không có quyền truy vấn thông tin người dùng khác.',
    });
  }

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(200).json({ isPaid: false, isPro: false, note: 'Supabase env not configured' });
  }

  try {
    let isPaid = false;
    let isPro = false;
    let proExpiresAt: string | null = null;

    if (orderId) {
      const txRes = await fetch(
        `${supabaseUrl}/rest/v1/payment_transactions?order_id=eq.${encodeURIComponent(String(orderId))}&select=user_id,status,amount,plan_type,created_at`,
        {
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
          },
        }
      );
      if (txRes.ok) {
        const txs = await txRes.json();
        if (Array.isArray(txs) && txs.length > 0) {
          const tx = txs[0];
          if (tx.user_id && String(tx.user_id).trim() !== authUser.id && !authUser.isAdmin) {
            return res.status(403).json({
              success: false,
              isPaid: false,
              isPro: false,
              error: 'Forbidden: Giao dịch không thuộc về tài khoản của bạn.',
            });
          }
          if (tx.status === 'completed' || tx.status === 'verified_paid') {
            isPaid = true;
          }
        }
      }

      if (!isPaid) {
        const orderRes = await fetch(
          `${supabaseUrl}/rest/v1/payment_orders?order_code=eq.${encodeURIComponent(String(orderId).toUpperCase().trim())}&select=user_id,user_email,status`,
          {
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
            },
          }
        );
        if (orderRes.ok) {
          const orders = await orderRes.json();
          if (Array.isArray(orders) && orders.length > 0) {
            const ord = orders[0];
            const ownerMatch =
              String(ord.user_id || '').trim() === authUser.id ||
              (authUser.email && String(ord.user_email || '').trim().toLowerCase() === authUser.email);
            if (!ownerMatch && !authUser.isAdmin) {
              return res.status(403).json({
                success: false,
                isPaid: false,
                isPro: false,
                error: 'Forbidden: Đơn hàng không thuộc về tài khoản của bạn.',
              });
            }
            if (ord.status === 'completed') {
              isPaid = true;
            }
          }
        }
      }
    }

    const targetEntitlementUserId = authUser.isAdmin && cleanRequestedUserId ? cleanRequestedUserId : authUser.id;
    const entRes = await fetch(
      `${supabaseUrl}/rest/v1/user_entitlements?user_id=eq.${encodeURIComponent(targetEntitlementUserId)}&select=is_pro,pro_expires_at`,
      {
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
      }
    );
    if (entRes.ok) {
      const ents = await entRes.json();
      if (Array.isArray(ents) && ents.length > 0) {
        isPro = Boolean(ents[0].is_pro);
        proExpiresAt = ents[0].pro_expires_at;
      }
    }

    return res.status(200).json({
      isPaid,
      isPro,
      proExpiresAt,
      orderId,
      userId: targetEntitlementUserId,
    });
  } catch (err: any) {
    return res.status(200).json({ isPaid: false, isPro: false, error: err.message });
  }
}

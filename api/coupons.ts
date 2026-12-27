import {
  applyCorsHeaders,
  getServiceRoleConfig,
  verifyAdminOrOwner,
  verifySupabaseUser,
} from './_lib/auth.js';

export type CouponType = 'lifetime' | 'free_lifetime' | 'discount_percent' | 'free_days' | 'credits';

export interface CouponItem {
  id?: string;
  code: string;
  type: CouponType;
  value: number;
  discountPercent?: number;
  freeDays?: number;
  creditsReward?: number;
  maxUses: number | null;
  usedCount: number;
  isActive?: boolean;
  expiresAt: number | null;
  createdAt: number;
  description?: string;
  createdBy?: string;
}

const OFFICIAL_COUPONS: Record<string, CouponItem> = {
  EIU: {
    code: 'EIU',
    type: 'free_lifetime',
    value: 0,
    maxUses: 1,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: 1730000000000,
    description: 'Đặc quyền EIU - Kích hoạt PRO TRỌN ĐỜI vĩnh viễn',
  },
  PRO50: {
    code: 'PRO50',
    type: 'discount_percent',
    value: 50,
    discountPercent: 50,
    maxUses: 1000,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: 1730000000000,
    description: 'Giảm giá 50% tất cả các gói',
  },
  VIP7DAYS: {
    code: 'VIP7DAYS',
    type: 'free_days',
    value: 7,
    freeDays: 7,
    maxUses: 1000,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: 1730000000000,
    description: 'Trải nghiệm 7 ngày PRO Miễn Phí',
  },
  VIP30DAYS: {
    code: 'VIP30DAYS',
    type: 'free_days',
    value: 30,
    freeDays: 30,
    maxUses: 500,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: 1730000000000,
    description: 'Trải nghiệm 30 ngày PRO Miễn Phí',
  },
  BOSSSECRET: {
    code: 'BOSSSECRET',
    type: 'free_lifetime',
    value: 0,
    maxUses: 100,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: 1730000000000,
    description: 'Mã bí mật Chủ sở hữu: Kích hoạt PRO Trọn đời',
  },
  STUDENT100: {
    code: 'STUDENT100',
    type: 'free_days',
    value: 14,
    freeDays: 14,
    maxUses: 1000,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: 1730000000000,
    description: 'Học sinh sinh viên: 14 ngày PRO Miễn Phí',
  },
  STUDYFOCUS: {
    code: 'STUDYFOCUS',
    type: 'discount_percent',
    value: 30,
    discountPercent: 30,
    maxUses: 500,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: 1730000000000,
    description: 'Giảm giá 30% cho không gian học tập',
  },
  POMO2026: {
    code: 'POMO2026',
    type: 'discount_percent',
    value: 20,
    discountPercent: 20,
    maxUses: 1000,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: 1730000000000,
    description: 'Khởi đầu năm mới cùng PomoFocus 2026',
  },
  LADYBOSS: {
    code: 'LADYBOSS',
    type: 'free_lifetime',
    value: 0,
    maxUses: 10,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: 1730000000000,
    description: 'Đặc quyền Nóc Nhà: Kích hoạt PRO Trọn đời',
  },
  NAMHO: {
    code: 'NAMHO',
    type: 'free_lifetime',
    value: 0,
    maxUses: 10,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: 1730000000000,
    description: 'Đặc quyền Chủ sở hữu: Kích hoạt PRO Trọn đời',
  },
  HUYENTRAN: {
    code: 'HUYENTRAN',
    type: 'free_lifetime',
    value: 0,
    maxUses: 10,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: 1730000000000,
    description: 'Đặc quyền Vợ Sếp: Kích hoạt PRO Trọn đời',
  },
};

const dynamicCoupons: Map<string, CouponItem> = new Map();
const redeemedUsers: Map<string, Set<string>> = new Map();

function sanitizePublicCoupon(c: CouponItem): Omit<CouponItem, 'createdBy'> {
  return {
    id: c.id,
    code: c.code,
    type: c.type,
    value: c.value,
    discountPercent: c.discountPercent,
    freeDays: c.freeDays,
    creditsReward: c.creditsReward,
    maxUses: c.maxUses,
    usedCount: c.usedCount,
    isActive: c.isActive,
    expiresAt: c.expiresAt,
    createdAt: c.createdAt,
    description: c.description,
  };
}

function mapCloudCouponRow(r: any): CouponItem {
  return {
    id: r.id,
    code: r.code,
    type: r.type,
    value: Number(r.value || r.discount_percent || r.free_days || r.credits_reward || 0),
    discountPercent: Number(r.discount_percent || (r.type === 'discount_percent' ? r.value : 0)),
    freeDays: Number(r.free_days || (r.type === 'free_days' ? r.value : 0)),
    creditsReward: Number(r.credits_reward || (r.type === 'credits' ? r.value : 0)),
    maxUses: r.max_uses !== null && r.max_uses !== undefined ? Number(r.max_uses) : null,
    usedCount: Number(r.used_count || 0),
    isActive: r.is_active !== false,
    expiresAt: r.expires_at ? new Date(r.expires_at).getTime() : null,
    createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
    description: r.description,
    createdBy: r.created_by,
  };
}

async function applyCouponEntitlementServerSide(
  supabaseUrl: string,
  serviceRoleKey: string,
  userId: string,
  rpcData: Record<string, any>
): Promise<{ creditsAdded?: number }> {
  if (rpcData.applied_server_side === true) {
    return { creditsAdded: Number(rpcData.credits_added || rpcData.credits_reward || 0) || undefined };
  }

  const couponType = String(rpcData.type || '').toLowerCase();
  const freeDays = Number(rpcData.free_days || 0);
  const creditsReward = Number(rpcData.credits_reward || 0);

  if (couponType !== 'lifetime' && couponType !== 'free_lifetime' && couponType !== 'free_days' && couponType !== 'credits') {
    return {};
  }

  const profRes = await fetch(
    `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=id,plan,is_lifetime,plan_expires_at,pro_expires_at,credits,ai_credits_balance,purchased_credits&limit=1`,
    {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    }
  );
  const profiles = profRes.ok ? await profRes.json() : [];
  const profile = Array.isArray(profiles) && profiles.length > 0 ? profiles[0] : null;
  const nowIso = new Date().toISOString();

  if (couponType === 'lifetime' || couponType === 'free_lifetime') {
    await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        plan: 'lifetime',
        is_lifetime: true,
        plan_expires_at: null,
        pro_expires_at: null,
        updated_at: nowIso,
      }),
    });
    return {};
  }

  if (couponType === 'free_days') {
    const isAlreadyLifetime = Boolean(profile?.is_lifetime || profile?.plan === 'lifetime');
    if (isAlreadyLifetime) {
      const bonusCredits = freeDays === 7 ? 750 : freeDays === 30 ? 3000 : Math.max(100, freeDays * 100);
      await creditUserWalletAndProfile(supabaseUrl, serviceRoleKey, userId, profile, bonusCredits);
      return { creditsAdded: bonusCredits };
    }

    const currentExpMs = profile?.plan_expires_at
      ? new Date(profile.plan_expires_at).getTime()
      : profile?.pro_expires_at
      ? new Date(profile.pro_expires_at).getTime()
      : 0;
    const baseMs = currentExpMs > Date.now() ? currentExpMs : Date.now();
    const nextExpIso = new Date(baseMs + Math.max(1, freeDays) * 86400_000).toISOString();

    await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        plan: 'pro',
        plan_expires_at: nextExpIso,
        pro_expires_at: nextExpIso,
        updated_at: nowIso,
      }),
    });
    return {};
  }

  if (couponType === 'credits' && creditsReward > 0) {
    await creditUserWalletAndProfile(supabaseUrl, serviceRoleKey, userId, profile, creditsReward);
    return { creditsAdded: creditsReward };
  }

  return {};
}

async function creditUserWalletAndProfile(
  supabaseUrl: string,
  serviceRoleKey: string,
  userId: string,
  profile: any,
  delta: number
): Promise<void> {
  const nowIso = new Date().toISOString();
  const walletRes = await fetch(
    `${supabaseUrl}/rest/v1/user_wallets?user_id=eq.${encodeURIComponent(userId)}&select=credits_balance,purchased_credits&limit=1`,
    {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    }
  );
  const wallets = walletRes.ok ? await walletRes.json() : [];
  const currentWalletBal = Array.isArray(wallets) && wallets.length > 0 ? Number(wallets[0].credits_balance || 0) : Number(profile?.ai_credits_balance || 50);
  const currentWalletPurchased = Array.isArray(wallets) && wallets.length > 0 ? Number(wallets[0].purchased_credits || 0) : Number(profile?.purchased_credits || 0);

  await fetch(`${supabaseUrl}/rest/v1/user_wallets`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({
      user_id: userId,
      credits_balance: currentWalletBal + delta,
      purchased_credits: currentWalletPurchased + delta,
      updated_at: nowIso,
    }),
  });

  const curAiBal = Number(profile?.ai_credits_balance ?? currentWalletBal);
  const curCredits = Number(profile?.credits ?? curAiBal);
  const curPurchased = Number(profile?.purchased_credits ?? currentWalletPurchased);

  await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({
      credits: curCredits + delta,
      ai_credits_balance: curAiBal + delta,
      purchased_credits: curPurchased + delta,
      updated_at: nowIso,
    }),
  });
}

export default async function handler(req: any, res: any) {
  if (applyCorsHeaders(req, res, 'GET, POST, OPTIONS')) {
    return;
  }

  const { supabaseUrl, serviceRoleKey, anonKey } = getServiceRoleConfig();

  // 1. GET: Truy vấn danh sách coupon (Admin/Owner only) hoặc kiểm tra 1 mã cụ thể (?code=)
  if (req.method === 'GET') {
    const rawCode = (req.query?.code || '').toString().trim().toUpperCase();

    if (!rawCode) {
      const authCheck = await verifyAdminOrOwner(req, { allowOwnerEmailWithConfirmedEmail: true });
      if (!authCheck.authorized) {
        return res.status(authCheck.status).json({ success: false, error: authCheck.error });
      }

      let cloudList: CouponItem[] = [];
      if (supabaseUrl && serviceRoleKey) {
        try {
          const sbRes = await fetch(`${supabaseUrl}/rest/v1/coupons?select=*&order=created_at.desc`, {
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
              Accept: 'application/json',
            },
          });
          if (sbRes.ok) {
            const rows = await sbRes.json();
            if (Array.isArray(rows)) {
              cloudList = rows.map(mapCloudCouponRow);
            }
          }
        } catch {}
      }

      const map = new Map<string, CouponItem>();
      for (const c of Object.values(OFFICIAL_COUPONS)) map.set(c.code, c);
      for (const c of dynamicCoupons.values()) map.set(c.code, c);
      for (const c of cloudList) map.set(c.code, c);

      const all = Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
      return res.status(200).json({ success: true, count: all.length, coupons: all });
    }

    // Public single-code lookup (sanitized; never leaks createdBy PII)
    let found = OFFICIAL_COUPONS[rawCode] || dynamicCoupons.get(rawCode) || null;
    const readKey = serviceRoleKey || anonKey;
    if (supabaseUrl && readKey) {
      try {
        const sbRes = await fetch(`${supabaseUrl}/rest/v1/coupons?code=eq.${encodeURIComponent(rawCode)}&select=id,code,type,value,discount_percent,free_days,credits_reward,max_uses,used_count,is_active,expires_at,created_at,description`, {
          headers: {
            apikey: readKey,
            Authorization: `Bearer ${readKey}`,
            Accept: 'application/json',
          },
        });
        if (sbRes.ok) {
          const rows = await sbRes.json();
          if (Array.isArray(rows) && rows.length > 0) {
            found = mapCloudCouponRow(rows[0]);
            dynamicCoupons.set(rawCode, found);
          }
        }
      } catch {}
    }

    if (!found) {
      return res.status(200).json({ success: false, error: 'Mã coupon không tồn tại hoặc đã bị khóa.' });
    }
    if (found.isActive === false) {
      return res.status(200).json({ success: false, error: 'Mã coupon này đang tạm thời bị khóa.' });
    }
    if (found.maxUses !== null && found.maxUses > 0 && found.usedCount >= found.maxUses) {
      return res.status(200).json({ success: false, error: 'Mã coupon đã đạt giới hạn lượt sử dụng!' });
    }
    if (found.expiresAt && Date.now() > found.expiresAt) {
      return res.status(200).json({ success: false, error: 'Mã coupon này đã hết hạn sử dụng.' });
    }

    return res.status(200).json({ success: true, coupon: sanitizePublicCoupon(found) });
  }

  // 2. POST: Redeem (authenticated user) or Admin mutations (Admin/Owner only)
  if (req.method === 'POST') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const action = body?.action || 'create';

      // 2.1. REDEEM / REDEEM_DYNAMIC (authenticated user only, server-derived userId)
      if (action === 'redeem' || action === 'redeem_dynamic') {
        const authHeader = req.headers?.authorization || req.headers?.Authorization;
        const authUser = await verifySupabaseUser(authHeader);
        if (!authUser) {
          return res.status(401).json({ success: false, error: 'Unauthorized: Vui lòng đăng nhập để đổi mã ưu đãi.' });
        }

        const requestedUserId = typeof (body?.userId || body?.user_id) === 'string' ? (body.userId || body.user_id).trim() : '';
        if (requestedUserId && requestedUserId !== authUser.id) {
          return res.status(403).json({ success: false, error: 'Forbidden: Không thể đổi mã cho tài khoản khác.' });
        }

        const userId = authUser.id;
        const rawCode = (body?.code || '').toString().trim().toUpperCase();
        if (!rawCode) {
          return res.status(400).json({ success: false, message: 'Mã coupon không được để trống.' });
        }

        if (supabaseUrl) {
          if (!serviceRoleKey) {
            return res.status(500).json({
              success: false,
              error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required',
            });
          }

          try {
            const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/redeem_dynamic_coupon`, {
              method: 'POST',
              headers: {
                apikey: serviceRoleKey,
                Authorization: `Bearer ${serviceRoleKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ p_code: rawCode, p_user_id: userId }),
            });

            if (!rpcRes.ok) {
              return res.status(502).json({
                success: false,
                error: 'Coupon redemption service unavailable',
              });
            }

            const rpcData = await rpcRes.json().catch(() => null);
            if (!rpcData || typeof rpcData !== 'object') {
              return res.status(502).json({
                success: false,
                error: 'Invalid response from coupon redemption service',
              });
            }

            if (rpcData.success === true) {
              const applied = await applyCouponEntitlementServerSide(supabaseUrl, serviceRoleKey, userId, rpcData);
              return res.status(200).json({
                ...rpcData,
                credits_added: applied.creditsAdded ?? rpcData.credits_added ?? rpcData.credits_reward ?? 0,
                serverApplied: true,
              });
            }
            return res.status(200).json(rpcData);
          } catch {
            return res.status(502).json({
              success: false,
              error: 'Coupon redemption service unavailable',
            });
          }
        }

        // Pure local in-memory fallback strictly when SUPABASE_URL is not configured (!supabaseUrl)
        const found = OFFICIAL_COUPONS[rawCode] || dynamicCoupons.get(rawCode) || null;
        if (!found) {
          return res.status(200).json({ success: false, message: 'Mã coupon không tồn tại hoặc đã bị khóa.' });
        }
        if (found.isActive === false) {
          return res.status(200).json({ success: false, message: 'Mã coupon này đang bị khóa.' });
        }
        if (found.expiresAt && Date.now() > found.expiresAt) {
          return res.status(200).json({ success: false, message: 'Mã coupon này đã hết hạn sử dụng.' });
        }
        if (found.maxUses !== null && found.maxUses > 0 && found.usedCount >= found.maxUses) {
          return res.status(200).json({ success: false, message: 'Mã coupon đã đạt giới hạn lượt sử dụng!' });
        }

        const userSet = redeemedUsers.get(rawCode) || new Set<string>();
        if (userSet.has(userId)) {
          return res.status(200).json({ success: false, message: 'Bạn đã sử dụng mã ưu đãi này rồi.' });
        }
        userSet.add(userId);
        redeemedUsers.set(rawCode, userSet);

        found.usedCount += 1;
        dynamicCoupons.set(rawCode, found);

        return res.status(200).json({
          success: true,
          code: found.code,
          type: found.type === 'free_lifetime' ? 'lifetime' : found.type,
          discount_percent: found.discountPercent || (found.type === 'discount_percent' ? found.value : 0),
          free_days: found.freeDays || (found.type === 'free_days' ? found.value : 0),
          credits_reward: found.creditsReward || (found.type === 'credits' ? found.value : 0),
          used_count: found.usedCount,
          max_uses: found.maxUses,
          remaining_uses: found.maxUses !== null ? Math.max(0, found.maxUses - found.usedCount) : null,
        });
      }

      // 2.2. All admin coupon mutations require Admin/Owner
      const adminCheck = await verifyAdminOrOwner(req, { allowOwnerEmailWithConfirmedEmail: true });
      if (!adminCheck.authorized) {
        return res.status(adminCheck.status).json({ success: false, error: adminCheck.error });
      }

      if (supabaseUrl && !serviceRoleKey) {
        return res.status(500).json({
          success: false,
          error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required',
        });
      }

      if (action === 'create') {
        const cleanCode = (body?.code || '').toString().trim().toUpperCase();
        if (!cleanCode) {
          return res.status(400).json({ success: false, error: 'Mã coupon không được để trống.' });
        }

        const rawType = body.type || 'lifetime';
        const normType: CouponType =
          rawType === 'lifetime' || rawType === 'free_lifetime'
            ? 'lifetime'
            : rawType === 'credits'
            ? 'credits'
            : rawType === 'free_days'
            ? 'free_days'
            : 'discount_percent';

        const numVal = Number(body.value || body.discount_percent || body.free_days || body.credits_reward || 0);
        const maxUses =
          body.maxUses !== null && body.maxUses !== undefined && body.maxUses !== ''
            ? Number(body.maxUses)
            : null;

        const newCoupon: CouponItem = {
          code: cleanCode,
          type: normType,
          value: numVal,
          discountPercent: normType === 'discount_percent' ? numVal : 0,
          freeDays: normType === 'free_days' ? numVal : 0,
          creditsReward: normType === 'credits' ? numVal : 0,
          maxUses,
          usedCount: 0,
          isActive: true,
          expiresAt: body.expiresAt ? Number(body.expiresAt) : null,
          createdAt: Date.now(),
          description: (body.description || '').toString().trim(),
          createdBy: adminCheck.user?.id,
        };

        if (supabaseUrl && serviceRoleKey) {
          await fetch(`${supabaseUrl}/rest/v1/coupons`, {
            method: 'POST',
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
              'Content-Type': 'application/json',
              Prefer: 'resolution=merge-duplicates,return=minimal',
            },
            body: JSON.stringify({
              code: cleanCode,
              type: normType,
              value: numVal,
              discount_percent: newCoupon.discountPercent,
              free_days: newCoupon.freeDays,
              credits_reward: newCoupon.creditsReward,
              max_uses: maxUses,
              used_count: 0,
              is_active: true,
              expires_at: newCoupon.expiresAt ? new Date(newCoupon.expiresAt).toISOString() : null,
              description: newCoupon.description,
              created_by: adminCheck.user?.id || null,
            }),
          });
        }

        dynamicCoupons.set(cleanCode, newCoupon);
        return res.status(200).json({ success: true, coupon: newCoupon });
      }

      if (action === 'toggle_active') {
        const cleanCode = (body?.code || '').toString().trim().toUpperCase();
        const nextActive = Boolean(body?.isActive ?? body?.is_active ?? true);

        if (supabaseUrl && serviceRoleKey) {
          await fetch(`${supabaseUrl}/rest/v1/coupons?code=eq.${encodeURIComponent(cleanCode)}`, {
            method: 'PATCH',
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
              'Content-Type': 'application/json',
              Prefer: 'return=minimal',
            },
            body: JSON.stringify({ is_active: nextActive, updated_at: new Date().toISOString() }),
          });
        }

        const existing = dynamicCoupons.get(cleanCode);
        if (existing) {
          existing.isActive = nextActive;
          dynamicCoupons.set(cleanCode, existing);
        }

        return res.status(200).json({ success: true, code: cleanCode, isActive: nextActive });
      }

      if (action === 'delete') {
        const cleanCode = (body?.code || '').toString().trim().toUpperCase();

        if (supabaseUrl && serviceRoleKey) {
          await fetch(`${supabaseUrl}/rest/v1/coupons?code=eq.${encodeURIComponent(cleanCode)}`, {
            method: 'DELETE',
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
            },
          });
        }

        dynamicCoupons.delete(cleanCode);
        delete OFFICIAL_COUPONS[cleanCode];

        return res.status(200).json({ success: true, message: `Đã xóa mã ${cleanCode}` });
      }

      if (action === 'update_max_uses') {
        const cleanCode = (body?.code || '').toString().trim().toUpperCase();
        const maxUses =
          body.maxUses !== null && body.maxUses !== undefined && body.maxUses !== ''
            ? Number(body.maxUses)
            : null;

        if (supabaseUrl && serviceRoleKey) {
          await fetch(`${supabaseUrl}/rest/v1/coupons?code=eq.${encodeURIComponent(cleanCode)}`, {
            method: 'PATCH',
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
              'Content-Type': 'application/json',
              Prefer: 'return=minimal',
            },
            body: JSON.stringify({ max_uses: maxUses, updated_at: new Date().toISOString() }),
          });
        }

        const existing = dynamicCoupons.get(cleanCode) || OFFICIAL_COUPONS[cleanCode];
        if (existing) {
          existing.maxUses = maxUses;
          dynamicCoupons.set(cleanCode, existing);
        }

        return res.status(200).json({ success: true, code: cleanCode, maxUses });
      }

      return res.status(400).json({ success: false, error: 'Hành động không hợp lệ.' });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Lỗi xử lý serverless coupon' });
    }
  }

  return res.status(405).json({ success: false, error: 'Phương thức không được hỗ trợ.' });
}

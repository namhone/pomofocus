import {
  VerifiedSupabaseUser,
  applyCorsHeaders,
  buildServiceHeaders,
  getServiceRoleConfig,
  verifyAdminOrOwner,
} from './_lib/auth.js';
import { callSupabaseActivatePro } from '../src/server/momoUtils.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sbHeaders(serviceRoleKey: string, extra?: Record<string, string>): Record<string, string> {
  return buildServiceHeaders(serviceRoleKey, {
    'Content-Type': 'application/json',
    ...(extra || {}),
  });
}

async function writeAuditLog(
  supabaseUrl: string,
  serviceRoleKey: string,
  actor: VerifiedSupabaseUser,
  action: string,
  targetTable: string,
  targetId: string,
  details: Record<string, unknown>
): Promise<void> {
  try {
    await fetch(`${supabaseUrl}/rest/v1/admin_audit_logs`, {
      method: 'POST',
      headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
      body: JSON.stringify({
        actor_id: UUID_REGEX.test(actor.id) ? actor.id : null,
        actor_email: actor.email || actor.id,
        action,
        target_table: targetTable,
        target_id: targetId,
        details,
      }),
    });
  } catch (err) {
    console.warn('[api/admin] Failed to write audit log:', err);
  }
}

export default async function handler(req: any, res: any) {
  if (applyCorsHeaders(req, res, 'GET, POST, PATCH, DELETE, OPTIONS')) {
    return;
  }

  const authCheck = await verifyAdminOrOwner(req, { allowOwnerEmailWithConfirmedEmail: true });
  if (!authCheck.authorized || !authCheck.user) {
    return res.status(authCheck.status).json({ success: false, error: authCheck.error });
  }

  const { supabaseUrl, serviceRoleKey: legacyRoleKey, secretKey } = getServiceRoleConfig();
  const serviceRoleKey = secretKey || legacyRoleKey;
  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({
      success: false,
      error: 'Server configuration error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required',
    });
  }

  const actor = authCheck.user;
  const headers = sbHeaders(serviceRoleKey);

  // =========================================================================
  // GET: overview | users | payments | rooms | audit_logs
  // =========================================================================
  if (req.method === 'GET') {
    const tab = (req.query?.tab || 'overview').toString().trim().toLowerCase();

    try {
      if (tab === 'overview') {
        const todayStartIso = new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString();
        const [profilesRes, ordersTodayRes, unmatchedRes, roomsRes] = await Promise.all([
          fetch(`${supabaseUrl}/rest/v1/profiles?select=plan,is_lifetime`, { headers }),
          fetch(`${supabaseUrl}/rest/v1/payment_orders?created_at=gte.${encodeURIComponent(todayStartIso)}&select=status,expires_at`, { headers }),
          fetch(`${supabaseUrl}/rest/v1/payment_transactions?status=eq.UNMATCHED_PENDING_MANUAL_REVIEW&select=id`, { headers }),
          fetch(`${supabaseUrl}/rest/v1/study_rooms?status=eq.active&select=id`, { headers }),
        ]);

        const profiles = profilesRes.ok ? await profilesRes.json() : [];
        const ordersToday = ordersTodayRes.ok ? await ordersTodayRes.json() : [];
        const unmatched = unmatchedRes.ok ? await unmatchedRes.json() : [];
        const activeRooms = roomsRes.ok ? await roomsRes.json() : [];

        const profilesCount = { total: 0, free: 0, pro: 0, lifetime: 0 };
        if (Array.isArray(profiles)) {
          profilesCount.total = profiles.length;
          for (const p of profiles) {
            const plan = String(p?.plan || 'free').toLowerCase();
            if (p?.is_lifetime || plan === 'lifetime' || plan === 'pro_lifetime') {
              profilesCount.lifetime += 1;
            } else if (plan === 'pro' || plan === 'pro_beta' || plan === 'monthly' || plan === 'yearly') {
              profilesCount.pro += 1;
            } else {
              profilesCount.free += 1;
            }
          }
        }

        const ordersSummary = { completed: 0, pending: 0, expired: 0 };
        if (Array.isArray(ordersToday)) {
          const now = Date.now();
          for (const o of ordersToday) {
            const st = String(o?.status || 'pending');
            if (st === 'completed') ordersSummary.completed += 1;
            else if (st === 'expired' || (st === 'pending' && o?.expires_at && new Date(o.expires_at).getTime() < now)) {
              ordersSummary.expired += 1;
            } else {
              ordersSummary.pending += 1;
            }
          }
        }

        return res.status(200).json({
          success: true,
          overview: {
            profilesCount,
            ordersToday: ordersSummary,
            unmatchedCount: Array.isArray(unmatched) ? unmatched.length : 0,
            activeRoomsCount: Array.isArray(activeRooms) ? activeRooms.length : 0,
            health: {
              supabaseUrl: Boolean(supabaseUrl),
              serviceRoleKey: Boolean(serviceRoleKey),
              sepayKey: Boolean(process.env.SEPAY_WEBHOOK_API_KEY || process.env.POMO_VCB_SECRET_KEY),
              resendKey: Boolean(process.env.RESEND_API_KEY),
              geminiKey: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY),
            },
          },
        });
      }

      if (tab === 'users') {
        const q = (req.query?.q || '').toString().trim();
        const limit = Math.min(200, Math.max(1, parseInt(String(req.query?.limit || '50'), 10) || 50));
        const safeColumns =
          'id,email,full_name,role,plan,plan_expires_at,ai_credits_balance,free_credits,purchased_credits,two_factor_enabled,is_google_linked,created_at';
        let queryUrl = `${supabaseUrl}/rest/v1/profiles?select=${safeColumns}&order=created_at.desc&limit=${limit}`;
        if (q) {
          if (UUID_REGEX.test(q)) {
            queryUrl = `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(q)}&select=${safeColumns}&limit=${limit}`;
          } else {
            const safeQ = q.replace(/[,()]/g, '');
            queryUrl = `${supabaseUrl}/rest/v1/profiles?or=(email.ilike.*${encodeURIComponent(safeQ)}*,full_name.ilike.*${encodeURIComponent(safeQ)}*)&select=${safeColumns}&order=created_at.desc&limit=${limit}`;
          }
        }
        const usersRes = await fetch(queryUrl, { headers });
        const users = usersRes.ok ? await usersRes.json() : [];
        return res.status(200).json({ success: true, users: Array.isArray(users) ? users : [] });
      }

      if (tab === 'payments') {
        const statusFilter = (req.query?.status || 'all').toString().trim();
        let ordersUrl = `${supabaseUrl}/rest/v1/payment_orders?select=*&order=created_at.desc&limit=100`;
        let txUrl = `${supabaseUrl}/rest/v1/payment_transactions?select=*&order=created_at.desc&limit=100`;

        if (statusFilter !== 'all') {
          if (statusFilter !== 'UNMATCHED_PENDING_MANUAL_REVIEW') {
            ordersUrl = `${supabaseUrl}/rest/v1/payment_orders?status=eq.${encodeURIComponent(statusFilter)}&select=*&order=created_at.desc&limit=100`;
          }
          txUrl = `${supabaseUrl}/rest/v1/payment_transactions?status=eq.${encodeURIComponent(statusFilter)}&select=*&order=created_at.desc&limit=100`;
        }

        const [ordersRes, txRes] = await Promise.all([
          fetch(ordersUrl, { headers }),
          fetch(txUrl, { headers }),
        ]);

        const orders = ordersRes.ok ? await ordersRes.json() : [];
        const transactions = txRes.ok ? await txRes.json() : [];

        return res.status(200).json({
          success: true,
          orders: Array.isArray(orders) ? orders : [],
          transactions: Array.isArray(transactions) ? transactions : [],
        });
      }

      if (tab === 'rooms') {
        const roomsRes = await fetch(
          `${supabaseUrl}/rest/v1/study_rooms?select=id,host_user_id,owner_id,slug,title,status,capacity_limit,settings,created_at,updated_at,closed_at&order=created_at.desc&limit=100`,
          { headers }
        );
        const rooms = roomsRes.ok ? await roomsRes.json() : [];
        return res.status(200).json({
          success: true,
          rooms: Array.isArray(rooms) ? rooms : [],
          publicPodsCount: 10,
        });
      }

      if (tab === 'audit_logs') {
        const limit = Math.min(300, Math.max(1, parseInt(String(req.query?.limit || '100'), 10) || 100));
        const logsRes = await fetch(
          `${supabaseUrl}/rest/v1/admin_audit_logs?select=*&order=created_at.desc&limit=${limit}`,
          { headers }
        );
        const logs = logsRes.ok ? await logsRes.json() : [];
        return res.status(200).json({ success: true, logs: Array.isArray(logs) ? logs : [] });
      }

      return res.status(400).json({ success: false, error: `Unknown admin tab: ${tab}` });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Admin query failed' });
    }
  }

  // =========================================================================
  // POST / PATCH / DELETE: Admin mutations (all audited)
  // =========================================================================
  if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'DELETE') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const action = (body?.action || '').toString().trim();

      if (action === 'update_user') {
        const targetUserId = (body?.targetUserId || '').toString().trim();
        const operation = (body?.operation || '').toString().trim();
        if (!targetUserId) {
          return res.status(400).json({ success: false, error: 'Missing targetUserId' });
        }

        const profRes = await fetch(
          `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(targetUserId)}&select=id,email,role,plan,is_lifetime,plan_expires_at,pro_expires_at,credits,ai_credits_balance,purchased_credits&limit=1`,
          { headers }
        );
        const profRows = profRes.ok ? await profRes.json() : [];
        if (!Array.isArray(profRows) || profRows.length === 0) {
          return res.status(404).json({ success: false, error: 'Target profile not found' });
        }
        const profile = profRows[0];
        const nowIso = new Date().toISOString();

        if (operation === 'grant_pro') {
          const days = Math.max(1, Number(body?.days || 30));
          const currentExp = profile.plan_expires_at || profile.pro_expires_at;
          const baseMs = currentExp && new Date(currentExp).getTime() > Date.now() ? new Date(currentExp).getTime() : Date.now();
          const nextExp = new Date(baseMs + days * 86400_000).toISOString();

          await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(targetUserId)}`, {
            method: 'PATCH',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
            body: JSON.stringify({
              plan: 'pro',
              is_lifetime: false,
              plan_expires_at: nextExp,
              pro_expires_at: nextExp,
              updated_at: nowIso,
            }),
          });
          await writeAuditLog(supabaseUrl, serviceRoleKey, actor, 'update_user:grant_pro', 'profiles', targetUserId, {
            days,
            plan_expires_at: nextExp,
            target_email: profile.email,
          });
          return res.status(200).json({ success: true, operation, targetUserId, plan_expires_at: nextExp });
        }

        if (operation === 'grant_lifetime') {
          await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(targetUserId)}`, {
            method: 'PATCH',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
            body: JSON.stringify({
              plan: 'lifetime',
              is_lifetime: true,
              plan_expires_at: null,
              pro_expires_at: null,
              updated_at: nowIso,
            }),
          });
          await writeAuditLog(supabaseUrl, serviceRoleKey, actor, 'update_user:grant_lifetime', 'profiles', targetUserId, {
            target_email: profile.email,
          });
          return res.status(200).json({ success: true, operation, targetUserId });
        }

        if (operation === 'revoke_pro') {
          await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(targetUserId)}`, {
            method: 'PATCH',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
            body: JSON.stringify({
              plan: 'free',
              is_lifetime: false,
              plan_expires_at: null,
              pro_expires_at: null,
              updated_at: nowIso,
            }),
          });
          await writeAuditLog(supabaseUrl, serviceRoleKey, actor, 'update_user:revoke_pro', 'profiles', targetUserId, {
            target_email: profile.email,
          });
          return res.status(200).json({ success: true, operation, targetUserId });
        }

        if (operation === 'adjust_credits') {
          const delta = Math.trunc(Number(body?.creditsDelta || 0));
          if (!delta || !Number.isFinite(delta)) {
            return res.status(400).json({ success: false, error: 'Invalid creditsDelta' });
          }

          const walletRes = await fetch(
            `${supabaseUrl}/rest/v1/user_wallets?user_id=eq.${encodeURIComponent(targetUserId)}&select=credits_balance,purchased_credits&limit=1`,
            { headers }
          );
          const wallets = walletRes.ok ? await walletRes.json() : [];
          const curWalletBal = Array.isArray(wallets) && wallets.length > 0 ? Number(wallets[0].credits_balance || 0) : Number(profile.ai_credits_balance || 0);
          const nextWalletBal = Math.max(0, curWalletBal + delta);
          const nextPurchased = Math.max(0, Number(profile.purchased_credits || 0) + (delta > 0 ? delta : 0));

          await fetch(`${supabaseUrl}/rest/v1/user_wallets`, {
            method: 'POST',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
            body: JSON.stringify({
              user_id: targetUserId,
              credits_balance: nextWalletBal,
              purchased_credits: nextPurchased,
              updated_at: nowIso,
            }),
          });

          const nextProfileBal = Math.max(0, Number(profile.ai_credits_balance ?? profile.credits ?? curWalletBal) + delta);
          await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(targetUserId)}`, {
            method: 'PATCH',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
            body: JSON.stringify({
              credits: nextProfileBal,
              ai_credits_balance: nextProfileBal,
              purchased_credits: nextPurchased,
              updated_at: nowIso,
            }),
          });

          await writeAuditLog(supabaseUrl, serviceRoleKey, actor, 'update_user:adjust_credits', 'profiles', targetUserId, {
            creditsDelta: delta,
            newBalance: nextProfileBal,
            target_email: profile.email,
          });
          return res.status(200).json({ success: true, operation, targetUserId, newBalance: nextProfileBal });
        }

        if (operation === 'set_role') {
          const role = (body?.role || 'user').toString().trim().toLowerCase();
          if (!['user', 'founder', 'admin'].includes(role)) {
            return res.status(400).json({ success: false, error: 'Invalid role' });
          }

          await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(targetUserId)}`, {
            method: 'PATCH',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
            body: JSON.stringify({
              role,
              is_owner: role === 'founder' || role === 'admin',
              updated_at: nowIso,
            }),
          });

          if (UUID_REGEX.test(targetUserId)) {
            await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(targetUserId)}`, {
              method: 'PUT',
              headers,
              body: JSON.stringify({ app_metadata: { role } }),
            });
          }

          await writeAuditLog(supabaseUrl, serviceRoleKey, actor, 'update_user:set_role', 'profiles', targetUserId, {
            role,
            target_email: profile.email,
          });
          return res.status(200).json({ success: true, operation, targetUserId, role });
        }

        return res.status(400).json({ success: false, error: `Unknown operation: ${operation}` });
      }

      if (action === 'reconcile_payment') {
        const transactionId = (body?.transactionId || '').toString().trim();
        const targetUserEmailOrId = (body?.targetUserEmailOrId || '').toString().trim();
        const planType = (body?.planType || 'credit_pack').toString().trim();
        const explicitCredits = Number(body?.creditsToAdd || 0);

        if (!transactionId || !targetUserEmailOrId) {
          return res.status(400).json({ success: false, error: 'Missing transactionId or targetUserEmailOrId' });
        }

        const txLookupUrl = UUID_REGEX.test(transactionId)
          ? `${supabaseUrl}/rest/v1/payment_transactions?id=eq.${encodeURIComponent(transactionId)}&limit=1`
          : `${supabaseUrl}/rest/v1/payment_transactions?order_id=eq.${encodeURIComponent(transactionId)}&limit=1`;
        const txRes = await fetch(txLookupUrl, { headers });
        const txRows = txRes.ok ? await txRes.json() : [];
        if (!Array.isArray(txRows) || txRows.length === 0) {
          return res.status(404).json({ success: false, error: 'Transaction not found' });
        }
        const tx = txRows[0];

        const userFilter = UUID_REGEX.test(targetUserEmailOrId)
          ? `id=eq.${encodeURIComponent(targetUserEmailOrId)}`
          : `email=eq.${encodeURIComponent(targetUserEmailOrId.toLowerCase())}`;
        const profRes = await fetch(
          `${supabaseUrl}/rest/v1/profiles?${userFilter}&select=id,email,credits,ai_credits_balance,purchased_credits&limit=1`,
          { headers }
        );
        const profRows = profRes.ok ? await profRes.json() : [];
        if (!Array.isArray(profRows) || profRows.length === 0) {
          return res.status(404).json({ success: false, error: 'Target user profile not found' });
        }
        const targetProfile = profRows[0];
        const targetId = targetProfile.id;
        const nowIso = new Date().toISOString();

        if (planType === '1_month' || planType === '1_year' || planType === 'lifetime') {
          const durationDays = planType === 'lifetime' ? null : planType === '1_year' ? 365 : 30;
          await callSupabaseActivatePro({
            userId: targetId,
            orderId: tx.order_id,
            amount: Number(tx.amount || 0),
            planType,
            durationDays,
          });
          await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(targetId)}`, {
            method: 'PATCH',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
            body: JSON.stringify({
              plan: planType === 'lifetime' ? 'lifetime' : 'pro',
              is_lifetime: planType === 'lifetime',
              plan_expires_at: durationDays === null ? null : new Date(Date.now() + durationDays * 86400_000).toISOString(),
              updated_at: nowIso,
            }),
          });
        } else {
          const credits = explicitCredits > 0 ? explicitCredits : Math.max(50, Math.round(Number(tx.amount || 0) / 200));
          const curBal = Number(targetProfile.ai_credits_balance ?? targetProfile.credits ?? 50);
          const nextBal = curBal + credits;
          const nextPurchased = Number(targetProfile.purchased_credits || 0) + credits;

          await fetch(`${supabaseUrl}/rest/v1/user_wallets`, {
            method: 'POST',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
            body: JSON.stringify({
              user_id: targetId,
              credits_balance: nextBal,
              purchased_credits: nextPurchased,
              updated_at: nowIso,
            }),
          });
          await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(targetId)}`, {
            method: 'PATCH',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
            body: JSON.stringify({
              credits: nextBal,
              ai_credits_balance: nextBal,
              purchased_credits: nextPurchased,
              updated_at: nowIso,
            }),
          });
        }

        await fetch(`${supabaseUrl}/rest/v1/payment_transactions?id=eq.${encodeURIComponent(tx.id)}`, {
          method: 'PATCH',
          headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
          body: JSON.stringify({
            status: 'completed',
            user_id: targetId,
            plan_type: planType,
            updated_at: nowIso,
          }),
        });

        await writeAuditLog(supabaseUrl, serviceRoleKey, actor, 'reconcile_payment', 'payment_transactions', String(tx.id), {
          order_id: tx.order_id,
          target_user_id: targetId,
          target_email: targetProfile.email,
          planType,
          creditsToAdd: explicitCredits || undefined,
        });

        return res.status(200).json({ success: true, transactionId: tx.id, targetUserId: targetId, planType });
      }

      if (action === 'moderate_room') {
        const roomId = (body?.roomId || '').toString().trim();
        const operation = (body?.operation || '').toString().trim();
        const nowIso = new Date().toISOString();

        if (operation === 'purge_zombies') {
          const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
          await fetch(`${supabaseUrl}/rest/v1/study_rooms?status=eq.active&updated_at=lt.${encodeURIComponent(cutoffIso)}`, {
            method: 'PATCH',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
            body: JSON.stringify({ status: 'closed', closed_at: nowIso, updated_at: nowIso }),
          });
          await writeAuditLog(supabaseUrl, serviceRoleKey, actor, 'moderate_room:purge_zombies', 'study_rooms', 'bulk', {
            cutoffIso,
          });
          return res.status(200).json({ success: true, operation });
        }

        if (!roomId) {
          return res.status(400).json({ success: false, error: 'Missing roomId' });
        }

        if (operation === 'close') {
          await fetch(`${supabaseUrl}/rest/v1/study_rooms?id=eq.${encodeURIComponent(roomId)}`, {
            method: 'PATCH',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
            body: JSON.stringify({ status: 'closed', closed_at: nowIso, updated_at: nowIso }),
          });
        } else if (operation === 'lock' || operation === 'unlock') {
          const isLocked = operation === 'lock';
          const roomRes = await fetch(`${supabaseUrl}/rest/v1/study_rooms?id=eq.${encodeURIComponent(roomId)}&select=settings&limit=1`, { headers });
          const roomRows = roomRes.ok ? await roomRes.json() : [];
          const currentSettings = (Array.isArray(roomRows) && roomRows[0]?.settings) || {};
          await fetch(`${supabaseUrl}/rest/v1/study_rooms?id=eq.${encodeURIComponent(roomId)}`, {
            method: 'PATCH',
            headers: sbHeaders(serviceRoleKey, { Prefer: 'return=minimal' }),
            body: JSON.stringify({
              settings: { ...currentSettings, is_locked: isLocked },
              updated_at: nowIso,
            }),
          });
        } else {
          return res.status(400).json({ success: false, error: `Unknown room operation: ${operation}` });
        }

        await writeAuditLog(supabaseUrl, serviceRoleKey, actor, `moderate_room:${operation}`, 'study_rooms', roomId, {});
        return res.status(200).json({ success: true, roomId, operation });
      }

      return res.status(400).json({ success: false, error: `Unknown admin action: ${action}` });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Admin mutation failed' });
    }
  }

  return res.status(405).json({ success: false, error: 'Method Not Allowed' });
}

import {
  applyCorsHeaders,
  buildServiceHeaders,
  getServiceRoleConfig,
  verifySupabaseUser,
} from '../_lib/auth.js';

export default async function handler(req: any, res: any) {
  if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  const { supabaseUrl, serviceRoleKey, secretKey } = getServiceRoleConfig();
  const writeKey = secretKey || serviceRoleKey;
  if (supabaseUrl && !writeKey) {
    return res.status(500).json({
      success: false,
      error: 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required',
    });
  }

  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  const authUser = await verifySupabaseUser(authHeader);
  if (!authUser) {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized: Yêu cầu đăng nhập để xóa tài khoản.',
    });
  }

  if (!supabaseUrl || !writeKey) {
    return res.status(500).json({
      success: false,
      error: 'Server configuration error: Supabase credentials missing',
    });
  }

  const headers = buildServiceHeaders(writeKey, {
    'Content-Type': 'application/json',
  });

  const userId = authUser.id;
  const encodedUid = encodeURIComponent(userId);

  try {
    // 1. Cascading cleanup across user-owned tables
    const userOwnedTables: Array<{ table: string; col: string }> = [
      { table: 'ai_messages', col: 'user_id' },
      { table: 'ai_conversations', col: 'user_id' },
      { table: 'notes', col: 'user_id' },
      { table: 'tasks', col: 'user_id' },
      { table: 'projects', col: 'user_id' },
      { table: 'planner_blocks', col: 'user_id' },
      { table: 'focus_sessions', col: 'user_id' },
      { table: 'coupon_redemptions', col: 'user_id' },
      { table: 'user_security_secrets', col: 'user_id' },
      { table: 'user_wallets', col: 'user_id' },
      { table: 'user_entitlements', col: 'user_id' },
      { table: 'profiles', col: 'id' },
    ];

    for (const { table, col } of userOwnedTables) {
      try {
        await fetch(`${supabaseUrl}/rest/v1/${table}?${col}=eq.${encodedUid}`, {
          method: 'DELETE',
          headers,
        });
      } catch {}
    }

    // 2. Best-effort cleanup of avatar storage objects under avatars/${userId}/
    try {
      const listRes = await fetch(`${supabaseUrl}/storage/v1/object/list/avatars`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ prefix: `${userId}/`, limit: 100 }),
      });
      if (listRes.ok) {
        const files = await listRes.json();
        if (Array.isArray(files) && files.length > 0) {
          const prefixes = files
            .map((f: any) => (f?.name ? `${userId}/${f.name}` : null))
            .filter(Boolean);
          if (prefixes.length > 0) {
            await fetch(`${supabaseUrl}/storage/v1/object/avatars`, {
              method: 'DELETE',
              headers,
              body: JSON.stringify({ prefixes }),
            });
          }
        }
      }
    } catch {}

    // 3. Delete Supabase Auth user via GoTrue Admin API
    const deleteAuthRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodedUid}`, {
      method: 'DELETE',
      headers,
    });

    if (!deleteAuthRes.ok) {
      const errText = await deleteAuthRes.text().catch(() => '');
      return res.status(502).json({
        success: false,
        error: `Không thể xóa tài khoản xác thực (${deleteAuthRes.status}): ${errText.slice(0, 160)}`,
      });
    }

    return res.status(200).json({
      success: true,
      deletedUserId: userId,
      message: 'Tài khoản và toàn bộ dữ liệu liên quan đã được xóa vĩnh viễn.',
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Lỗi máy chủ khi xóa tài khoản.',
    });
  }
}

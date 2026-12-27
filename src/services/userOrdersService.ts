import { supabase } from '../lib/supabase';
import { resolveApiUrl } from '../utils/apiConfig';

export interface UserOrderRecord {
  id: string;
  order_code: string;
  amount: number;
  credits_to_add?: number | null;
  status: string;
  created_at: string;
  expires_at?: string | null;
}

export interface OrderRecheckResult {
  success: boolean;
  status?: string;
  paid?: boolean;
  message: string;
}

/**
 * Tải danh sách đơn hàng của chính người dùng đang đăng nhập (RLS protected).
 */
export async function fetchMyOrders(userId: string): Promise<{ orders: UserOrderRecord[]; error?: string }> {
  if (!userId) return { orders: [] };
  try {
    const { data, error } = await supabase
      .from('payment_orders')
      .select('id,order_code,amount,credits_to_add,status,created_at,expires_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) {
      return { orders: [], error: error.message || 'Không thể tải lịch sử đơn hàng.' };
    }
    return { orders: Array.isArray(data) ? (data as UserOrderRecord[]) : [] };
  } catch (err: any) {
    return { orders: [], error: err?.message || 'Lỗi kết nối khi tải đơn hàng.' };
  }
}

/**
 * Kiểm tra / khôi phục lại trạng thái đơn hàng từ server khi người dùng đã chuyển khoản
 * nhưng lỡ đóng tab hoặc mạng chập chờn.
 */
export async function recheckOrderStatus(orderCode: string): Promise<OrderRecheckResult> {
  const code = (orderCode || '').trim();
  if (!code) return { success: false, message: 'Mã đơn hàng không hợp lệ.' };
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(resolveApiUrl(`/api/payment/check-status?orderCode=${encodeURIComponent(code)}`), {
      headers,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        success: false,
        message: json?.error || json?.message || `Không thể kiểm tra đơn (${res.status}).`,
      };
    }
    const status = String(json?.status || '').toLowerCase();
    const paid = Boolean(json?.paid || status === 'completed' || status === 'paid');
    if (paid) {
      return {
        success: true,
        paid: true,
        status: 'completed',
        message: 'Đã xác nhận thanh toán! Gói / tín dụng của bạn đã được đồng bộ.',
      };
    }
    return {
      success: true,
      paid: false,
      status: status || 'pending',
      message:
        status === 'expired'
          ? 'Đơn hàng đã hết hạn. Nếu bạn đã chuyển khoản, hãy bấm Báo lỗi đơn hàng để được hỗ trợ ngay.'
          : 'Đơn hàng đang chờ xác nhận ngân hàng. Vui lòng thử lại sau 1–2 phút nếu bạn vừa chuyển khoản.',
    };
  } catch {
    return { success: false, message: 'Lỗi mạng khi kiểm tra đơn hàng. Vui lòng thử lại.' };
  }
}

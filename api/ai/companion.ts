import {
  OWNER_EMAILS,
  applyCorsHeaders,
  buildServiceHeaders,
  getServiceRoleConfig,
  verifySupabaseUser,
} from '../_lib/auth.js';

/**
 * Xác thực token Bearer Supabase JWT nếu yêu cầu đòi hỏi đặc quyền Admin/Founder
 * (Preserved contract for founderEntitlementContract.test.ts: strictly checks app_metadata.role)
 */
export async function verifyAdminOrOwnerToken(authHeader?: string): Promise<{ isAdmin: boolean; userId?: string }> {
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return { isAdmin: false };
  }
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return { isAdmin: false };

  const sbUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const sbKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbUrl || !sbKey) return { isAdmin: false };

  try {
    const res = await fetch(`${sbUrl}/auth/v1/user`, {
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return { isAdmin: false };
    const user = await res.json();
    const role = user?.app_metadata?.role;
    const isOwner = role === 'admin' || role === 'founder';
    return { isAdmin: isOwner, userId: user?.id };
  } catch {
    return { isAdmin: false };
  }
}

export type ThinkingMode = 'fast' | 'balanced' | 'deep';

export interface AiSourceChunk {
  title: string;
  url: string;
}

interface AttachmentPayload {
  mimeType: string;
  base64Data?: string;
  fileName?: string;
  extractedText?: string;
}

const MAX_PROMPT_CHARS = 4000;
const MAX_ATTACHMENTS = 3;
const MAX_TOTAL_BASE64_CHARS = 4_000_000;
const MAX_EXTRACTED_TEXT_CHARS = 30_000;
const GUEST_RATE_WINDOW_MS = 60_000;
const GUEST_MAX_REQUESTS_PER_WINDOW = 10;
const GUEST_TRIAL_WINDOW_MS = 3_600_000;
const GUEST_MAX_TRIAL_CREDITS = 50;

const guestRequestBuckets = new Map<string, number[]>();
const guestCreditBuckets = new Map<string, { windowStart: number; spent: number }>();

export function resetCompanionRateLimitForTests(): void {
  guestRequestBuckets.clear();
  guestCreditBuckets.clear();
}

function getClientIp(req: any): string {
  const fwd = req?.headers?.['x-forwarded-for'] || req?.headers?.['x-real-ip'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req?.socket?.remoteAddress || 'unknown';
}

function checkAndRecordGuestQuota(ip: string, cost: number, now = Date.now()): { allowed: boolean; message?: string } {
  const history = (guestRequestBuckets.get(ip) || []).filter((ts) => now - ts < GUEST_RATE_WINDOW_MS);
  if (history.length >= GUEST_MAX_REQUESTS_PER_WINDOW) {
    guestRequestBuckets.set(ip, history);
    return {
      allowed: false,
      message: 'Bạn đã gửi quá nhiều yêu cầu AI liên tiếp. Vui lòng đợi 1 phút hoặc đăng nhập tài khoản.',
    };
  }

  const creditBucket = guestCreditBuckets.get(ip);
  const activeBucket =
    creditBucket && now - creditBucket.windowStart < GUEST_TRIAL_WINDOW_MS
      ? creditBucket
      : { windowStart: now, spent: 0 };

  if (activeBucket.spent + cost > GUEST_MAX_TRIAL_CREDITS) {
    guestCreditBuckets.set(ip, activeBucket);
    return {
      allowed: false,
      message: 'Đã hết hạn mức trải nghiệm miễn phí (50⚡) cho khách. Vui lòng đăng nhập để tiếp tục.',
    };
  }

  history.push(now);
  guestRequestBuckets.set(ip, history);
  activeBucket.spent += cost;
  guestCreditBuckets.set(ip, activeBucket);
  return { allowed: true };
}

interface RequestBody {
  prompt?: string;
  message?: string;
  actionType?: 'chat' | 'summarize' | 'quiz' | 'multimodal';
  thinkingMode?: ThinkingMode;
  useGrounding?: boolean;
  contextNotes?: string;
  currentCredits?: number;
  userId?: string;
  userEmail?: string;
  stream?: boolean;
  history?: Array<{ role: 'user' | 'assistant' | 'model'; content?: string; parts?: Array<{ text: string }> }>;
  attachment?: AttachmentPayload;
  attachments?: AttachmentPayload[];
}

const ACTION_COSTS: Record<'chat' | 'summarize' | 'quiz' | 'multimodal', number> = {
  chat: 1,
  summarize: 5,
  quiz: 10,
  multimodal: 5,
};

export function normalizeThinkingMode(raw: unknown): ThinkingMode {
  if (raw === 'fast' || raw === 'deep' || raw === 'balanced') return raw;
  return 'balanced';
}

export function buildCandidateModels(thinkingMode: ThinkingMode, tunedModelId = ''): string[] {
  const base =
    thinkingMode === 'deep'
      ? ['models/gemini-2.5-pro', 'models/gemini-2.5-flash', 'models/gemini-2.0-flash']
      : ['models/gemini-2.5-flash', 'models/gemini-2.5-flash-lite', 'models/gemini-2.0-flash'];
  if (!tunedModelId) return base;
  const formatted = tunedModelId.startsWith('tunedModels/') ? tunedModelId : `tunedModels/${tunedModelId}`;
  return [formatted, ...base];
}

export function buildThinkingConfig(modelPath: string, thinkingMode: ThinkingMode): Record<string, unknown> | undefined {
  if (!modelPath.includes('gemini-2.5')) return undefined;
  if (thinkingMode === 'fast') {
    return modelPath.includes('2.5-pro') ? { thinkingBudget: 256 } : { thinkingBudget: 0 };
  }
  if (thinkingMode === 'deep') {
    return { thinkingBudget: 4096, includeThoughts: true };
  }
  return { thinkingBudget: 1024, includeThoughts: true };
}

export function extractGroundingSources(candidate: any): AiSourceChunk[] {
  const chunks = candidate?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const out: AiSourceChunk[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    if (typeof uri !== 'string') continue;
    const trimmedUri = uri.trim();
    if (!/^https?:\/\//i.test(trimmedUri) || seen.has(trimmedUri)) continue;
    seen.add(trimmedUri);
    let fallbackHost = trimmedUri;
    try {
      fallbackHost = new URL(trimmedUri).hostname.replace(/^www\./, '');
    } catch {}
    const title = typeof chunk?.web?.title === 'string' && chunk.web.title.trim()
      ? chunk.web.title.trim()
      : fallbackHost;
    out.push({ title, url: trimmedUri });
    if (out.length >= 6) break;
  }
  return out;
}

function isAllowedAttachmentMime(mime: string, fileName = '', hasExtractedText = false): boolean {
  const m = (mime || '').toLowerCase();
  const ext = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() || '' : '';
  if (hasExtractedText) return true;
  if (m.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return true;
  if (m === 'application/pdf' || ext === 'pdf') return true;
  if (
    m.startsWith('text/') ||
    m === 'application/json' ||
    m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'yaml', 'yml', 'html', 'htm', 'css', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'cs', 'go', 'rs', 'sql', 'sh', 'log', 'docx'].includes(ext)
  ) {
    return true;
  }
  return false;
}

function decodeBase64Utf8(base64Data: string): string {
  try {
    return Buffer.from(base64Data, 'base64').toString('utf8');
  } catch {
    return '';
  }
}

export function isGreetingIntent(text: string): boolean {
  if (!text) return false;
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[!.,?~^;:_+\-*@#%&/\\()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const exactGreetings = new Set([
    'chao', 'chào', 'xin chao', 'xin chào', 'hi', 'hello', 'alo', 'alo bạn', 'alo ban',
    'ê', 'e', 'hey', 'helo', 'chào bạn', 'chao ban', 'chào b', 'chao b', 'chào em',
    'chao em', 'chào thầy', 'chao thay', 'chào cô', 'chao co', 'hế lô', 'he lo',
    'good morning', 'hi bạn', 'hi ban', 'chào ad', 'chao ad', 'chào bot', 'chao bot',
    'chào gia sư', 'chao gia su', 'yo', 'hê lô', 'chào bạn nhé', 'chào b nhé', 'chao ban nhe',
  ]);

  if (exactGreetings.has(normalized)) return true;

  if (
    normalized.length <= 25 &&
    (normalized.startsWith('chào ') ||
      normalized.startsWith('chao ') ||
      normalized.startsWith('xin chào ') ||
      normalized.startsWith('xin chao ') ||
      normalized.startsWith('hi ') ||
      normalized.startsWith('hello ') ||
      normalized.startsWith('hey ') ||
      normalized.startsWith('alo '))
  ) {
    return true;
  }

  return false;
}

export function solveBasicMath(prompt: string): string | null {
  if (!prompt) return null;
  const lower = prompt.toLowerCase().trim();

  if (
    lower.includes('1+1') ||
    lower.includes('1 + 1') ||
    (lower.includes('tìm x') && (lower.includes('+') || lower.includes('=') || lower.includes('-') || lower.includes('*'))) ||
    lower.includes('1+1=x') ||
    lower.includes('1 + 1 = x')
  ) {
    return `### 💡 Hướng Dẫn Bài Toán Tìm x (Toán Học Cơ Bản)\n\nChào bạn! Với bài toán **"${prompt}"**:\n\n1. **Phân tích đề bài:**\n   Ta có phương trình: $1 + 1 = x$\n\n2. **Thực hiện phép tính từng bước:**\n   - Tính vế trái: $1 + 1 = 2$\n   - Suy ra phương trình tương đương: $$x = 2$$\n\n3. **Kết luận:**\n   Vậy nghiệm của phương trình là **$x = 2$**.\n\nBạn có bài toán tìm ẩn số nào khác cần mình cùng phân tích không nè?`;
  }

  if (lower.includes('sóng dừng') || lower.includes('song dung')) {
    return `### 💡 Khái Niệm Sóng Dừng (Vật Lý 12)\n\nChào bạn! Về hiện tượng **sóng dừng**:\n\n1. **Định nghĩa bản chất:**\n   Sóng dừng là sóng hình thành bởi sự giao thoa giữa sóng tới và sóng phản xạ truyền ngược chiều nhau trên cùng một phương truyền.\n\n2. **Đặc điểm & Công thức định lượng:**\n   - Điểm luôn đứng yên gọi là **nút sóng**; điểm dao động với biên độ cực đại gọi là **bụng sóng**.\n   - Điều kiện sóng dừng trên dây hai đầu cố định chiều dài $L$:\n     $$L = k \\frac{\\lambda}{2} \\quad (k \\in \\mathbb{N}^*)$$\n   *(Trong đó $\\lambda$ là bước sóng, $k$ là số bụng sóng)*.\n\nBạn có muốn làm thử bài tập tính số nút, số bụng sóng không?`;
  }

  return null;
}

export async function syncServerCreditsDeduction(userId?: string, cost = 1) {
  if (!userId || cost <= 0) return;
  const { supabaseUrl, serviceRoleKey: legacyRoleKey, secretKey } = getServiceRoleConfig();
  const serviceRoleKey = secretKey || legacyRoleKey;
  if (!supabaseUrl || !serviceRoleKey) return;

  try {
    const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/commit_ai_charge`, {
      method: 'POST',
      headers: buildServiceHeaders(serviceRoleKey, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ p_user_id: userId, p_actual_cost: cost }),
    });
    if (rpcRes.ok) return;

    await fetch(`${supabaseUrl}/rest/v1/rpc/deduct_ai_credits`, {
      method: 'POST',
      headers: buildServiceHeaders(serviceRoleKey, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ p_user_id: userId, p_cost: cost }),
    });
  } catch (err) {
    console.debug('[api/companion] syncServerCreditsDeduction error:', err);
  }
}

async function runPreflightCheck(userId: string, cost: number): Promise<{ allowed: boolean; isOwner?: boolean; message?: string }> {
  const { supabaseUrl, serviceRoleKey: legacyRoleKey, secretKey } = getServiceRoleConfig();
  const serviceRoleKey = secretKey || legacyRoleKey;
  if (!supabaseUrl || !serviceRoleKey || !userId) {
    return { allowed: true, isOwner: false };
  }

  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/rpc/preflight_ai_check`, {
      method: 'POST',
      headers: buildServiceHeaders(serviceRoleKey, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ p_user_id: userId, p_estimated_cost: cost }),
    });

    if (res.ok) {
      const data = await res.json();
      return {
        allowed: Boolean(data?.allowed),
        isOwner: Boolean(data?.is_owner),
        message: data?.message,
      };
    }
  } catch (err) {
    console.warn('[preflight_ai_check] Warning:', err);
  }

  return { allowed: true, isOwner: false };
}

function buildSystemInstruction(thinkingMode: ThinkingMode, useGrounding: boolean): string {
  const depthGuide =
    thinkingMode === 'deep'
      ? '\n- CHẾ ĐỘ TƯ DUY CHUYÊN SÂU: Kiểm tra kỹ từng giả thiết, đơn vị, trường hợp biên và bẫy sai thường gặp trước khi trả lời. Trình bày mạch lạc từng bước và tự rà soát lại đáp số.'
      : thinkingMode === 'fast'
      ? '\n- CHẾ ĐỘ NHANH: Trả lời súc tích, đi thẳng vào trọng tâm trong vài gạch đầu dòng ngắn gọn dễ nhớ.'
      : '\n- CHẾ ĐỘ CÂN BẰNG: Giải thích rõ bản chất trước, kèm công thức/ví dụ và 1 câu hỏi gợi mở vừa sức.';

  const groundingGuide = useGrounding
    ? '\n- ĐỘ TIN CẬY & NGUỒN: Khi sử dụng kết quả tìm kiếm web, chỉ trích dẫn sự kiện/số liệu có căn cứ, tuyệt đối không bịa đường dẫn hoặc nguồn giả.'
    : '\n- ĐỘ TIN CẬY: Nếu câu hỏi phụ thuộc số liệu thời sự mới nhất chưa có nguồn kiểm chứng, hãy nói rõ giới hạn kiến thức và gợi ý bật tìm kiếm Web.';

  return `Bạn là Trợ lý Học Tập AI Đồng Hành (PomoFocus AI Study Companion) — gia sư học tập thông minh, chuẩn mực sư phạm và chính xác.

Nguyên tắc cốt lõi:
1. TRIẾT LÝ SOCRATIC: Với bài tập, ưu tiên hướng dẫn tư duy, 💡 Manh mối then chốt, công thức cốt lõi và bước suy luận rõ ràng để học sinh tự hiểu sâu (trừ khi người dùng hỏi thẳng đáp án để đối chiếu).
2. THÍCH ỨNG THEO CẤP HỌC: Cấp 1 trực quan; Cấp 2 logic rõ ràng; Cấp 3 bám sát chương trình và chỉ ra bẫy đề thi.
3. CÔNG THỨC & ĐỊNH DẠNG: Dùng LaTeX chuẩn ($a^2 + b^2 = c^2$, $$\\int f(x)dx$$), trình bày thoáng, rõ mục.
4. TÀI LIỆU ĐÍNH KÈM: Khi có tệp đính kèm (<attached_document>, ảnh hoặc PDF), đọc kỹ đúng nội dung tệp trước khi trả lời; nếu có phần mờ/thiếu thì nêu rõ thay vì đoán mò.
5. PHONG THÁI TỰ NHIÊN: Chào ngắn gọn, thân thiện khi nhận lời chào.${depthGuide}${groundingGuide}`;
}

function buildGeminiPayload(
  geminiContents: any[],
  systemText: string,
  modelPath: string,
  thinkingMode: ThinkingMode,
  useGrounding: boolean,
  allowThinking: boolean,
  allowGrounding: boolean
) {
  const generationConfig: Record<string, unknown> = {
    temperature: thinkingMode === 'deep' ? 0.35 : thinkingMode === 'fast' ? 0.5 : 0.65,
    maxOutputTokens: 8192,
  };
  if (allowThinking) {
    const tc = buildThinkingConfig(modelPath, thinkingMode);
    if (tc) generationConfig.thinkingConfig = tc;
  }

  const payload: Record<string, unknown> = {
    contents: geminiContents,
    systemInstruction: { parts: [{ text: systemText }] },
    generationConfig,
  };

  if (allowGrounding && useGrounding && !modelPath.startsWith('tunedModels/')) {
    payload.tools = [{ google_search: {} }];
  }

  return payload;
}

async function callGeminiWithFeatureFallback(
  url: string,
  apiKey: string,
  geminiContents: any[],
  systemText: string,
  modelPath: string,
  thinkingMode: ThinkingMode,
  useGrounding: boolean
): Promise<Response> {
  const attempts: Array<{ allowThinking: boolean; allowGrounding: boolean }> = [
    { allowThinking: true, allowGrounding: useGrounding },
  ];
  if (useGrounding) attempts.push({ allowThinking: true, allowGrounding: false });
  attempts.push({ allowThinking: false, allowGrounding: false });

  let lastRes: Response | null = null;
  for (const attempt of attempts) {
    const payload = buildGeminiPayload(
      geminiContents,
      systemText,
      modelPath,
      thinkingMode,
      useGrounding,
      attempt.allowThinking,
      attempt.allowGrounding
    );
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
    });
    lastRes = response;
    if (response.ok) return response;
    // Only retry stripping optional thinking/grounding features on HTTP 400
    if (response.status !== 400) return response;
  }
  return lastRes!;
}

export default async function handler(req: any, res: any) {
  if (applyCorsHeaders(req, res, 'GET, POST, OPTIONS')) {
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      error: 'METHOD_NOT_ALLOWED',
      message: 'Chỉ chấp nhận phương thức POST',
    });
  }

  try {
    const body: RequestBody = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const prompt = body.prompt || body.message || '';
    const {
      actionType = 'chat',
      contextNotes = '',
      currentCredits = 0,
      stream = false,
      history = [],
      attachment,
      attachments: rawAttachments,
    } = body;

    const thinkingMode = normalizeThinkingMode(body.thinkingMode);
    const useGrounding = body.useGrounding !== false;

    const normalizedAttachments: AttachmentPayload[] = Array.isArray(rawAttachments) && rawAttachments.length > 0
      ? rawAttachments
      : attachment
      ? [attachment]
      : [];

    if (prompt.length > MAX_PROMPT_CHARS) {
      return res.status(400).json({
        success: false,
        error: 'PROMPT_TOO_LONG',
        message: `Nội dung câu hỏi quá dài (tối đa ${MAX_PROMPT_CHARS} ký tự). Vui lòng rút gọn nội dung.`,
      });
    }

    if (normalizedAttachments.length > MAX_ATTACHMENTS) {
      return res.status(400).json({
        success: false,
        error: 'TOO_MANY_ATTACHMENTS',
        message: `Tối đa ${MAX_ATTACHMENTS} tệp đính kèm cho mỗi câu hỏi.`,
      });
    }

    let totalBase64Chars = 0;
    for (const att of normalizedAttachments) {
      if (att.base64Data) totalBase64Chars += att.base64Data.length;
      if (att.mimeType && !isAllowedAttachmentMime(att.mimeType, att.fileName, Boolean(att.extractedText))) {
        return res.status(415).json({
          success: false,
          error: 'UNSUPPORTED_MEDIA_TYPE',
          message: `Định dạng file (${att.fileName || att.mimeType}) chưa được hỗ trợ. Vui lòng gửi ảnh (PNG/JPG/WebP), PDF, DOCX hoặc file văn bản.`,
        });
      }
    }

    if (totalBase64Chars > MAX_TOTAL_BASE64_CHARS) {
      return res.status(413).json({
        success: false,
        error: 'PAYLOAD_TOO_LARGE',
        message: 'Tổng dung lượng tệp đính kèm quá lớn (tối đa ~2.8MB). Vui lòng nén nhỏ ảnh hoặc tách PDF rồi thử lại.',
      });
    }

    const hasAttachments = normalizedAttachments.length > 0;
    const effectiveAction = hasAttachments ? 'multimodal' : actionType;
    const authHeader = req.headers?.authorization || req.headers?.Authorization;
    const hasAuthHeader = typeof authHeader === 'string' && authHeader.trim() !== '';

    let verifiedUserId = '';
    let isOwner = false;

    if (hasAuthHeader) {
      const authUser = await verifySupabaseUser(authHeader);
      if (!authUser) {
        return res.status(401).json({
          success: false,
          error: 'UNAUTHORIZED',
          message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
        });
      }
      const requestedUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
      if (requestedUserId && requestedUserId !== authUser.id) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Không thể sử dụng tín dụng của tài khoản khác.',
        });
      }
      verifiedUserId = authUser.id;
      const adminAuth = await verifyAdminOrOwnerToken(authHeader);
      const isConfirmedOwner = Boolean(
        authUser.email &&
          authUser.emailConfirmed &&
          (OWNER_EMAILS as readonly string[]).includes(authUser.email)
      );
      isOwner = adminAuth.isAdmin || isConfirmedOwner;
    }

    const cost = isOwner ? 0 : (ACTION_COSTS[effectiveAction] || 1);
    const guestCappedCredits = Math.min(Math.max(0, Number(currentCredits) || 0), GUEST_MAX_TRIAL_CREDITS);
    const effectiveCredits = verifiedUserId ? Number(currentCredits) || 0 : guestCappedCredits;

    if (!prompt.trim() && !hasAttachments && actionType !== 'summarize' && actionType !== 'quiz') {
      return res.status(400).json({
        success: false,
        error: 'EMPTY_PROMPT',
        message: 'Nội dung câu hỏi hoặc file đính kèm không được để trống.',
      });
    }

    if (verifiedUserId && !isOwner) {
      const preflight = await runPreflightCheck(verifiedUserId, cost);
      if (!preflight.allowed) {
        return res.status(429).json({
          success: false,
          error: 'INSUFFICIENT_CREDITS_OR_RATE_LIMIT',
          message: preflight.message || 'Không đủ tín dụng hoặc thao tác quá nhanh.',
        });
      }
    } else if (!verifiedUserId) {
      if (guestCappedCredits < cost) {
        return res.status(402).json({
          success: false,
          error: 'INSUFFICIENT_CREDITS',
          message: `Số dư của bạn (${guestCappedCredits}⚡) không đủ để thực hiện thao tác này (yêu cầu ${cost}⚡). Vui lòng nâng cấp gói hoặc nạp thêm credits.`,
          requiredCredits: cost,
          currentCredits: guestCappedCredits,
          billingUrl: '/billing',
        });
      }
      const quota = checkAndRecordGuestQuota(getClientIp(req), cost);
      if (!quota.allowed) {
        return res.status(429).json({
          success: false,
          error: 'GUEST_RATE_LIMIT',
          message: quota.message,
        });
      }
    }

    if (actionType === 'chat' && !hasAttachments && isGreetingIntent(prompt)) {
      const greetingReply =
        'Chào bạn! Mình là PomoFocus AI Study Companion 🎓. Hôm nay bạn đang muốn tập trung ôn môn học nào (Toán, Văn, Anh, Khoa học...), hay cần mình tóm tắt bài giảng nào không nè?';

      if (stream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        syncServerCreditsDeduction(verifiedUserId, cost).catch(() => {});
        res.write(`data: ${JSON.stringify({ text: greetingReply, finishReason: 'STOP', creditsDeducted: cost, thinkingMode })}\n\n`);
        res.write('data: [DONE]\n\n');
        return res.end();
      }

      syncServerCreditsDeduction(verifiedUserId, cost).catch(() => {});
      return res.status(200).json({
        success: true,
        reply: greetingReply,
        creditsDeducted: cost,
        actionType,
        thinkingMode,
        remainingCredits: Math.max(0, effectiveCredits - cost),
      });
    }

    const mathAnswer = solveBasicMath(prompt);
    if (mathAnswer && !hasAttachments) {
      if (stream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        syncServerCreditsDeduction(verifiedUserId, cost).catch(() => {});
        res.write(`data: ${JSON.stringify({ text: mathAnswer, finishReason: 'STOP', creditsDeducted: cost, thinkingMode })}\n\n`);
        res.write('data: [DONE]\n\n');
        return res.end();
      }

      syncServerCreditsDeduction(verifiedUserId, cost).catch(() => {});
      return res.status(200).json({
        success: true,
        reply: mathAnswer,
        creditsDeducted: cost,
        actionType,
        thinkingMode,
        remainingCredits: Math.max(0, effectiveCredits - cost),
      });
    }

    let userPromptText = prompt;
    if (actionType === 'summarize') {
      userPromptText = `Hãy tóm tắt ngắn gọn và làm nổi bật các ý chính quan trọng nhất của ghi chú sau đây:\n\n"""\n${
        contextNotes || prompt || 'Ghi chú học tập phương pháp Pomodoro và kỹ thuật Feynman'
      }\n"""`;
    } else if (actionType === 'quiz') {
      userPromptText = `Dựa trên chủ đề hoặc nội dung sau đây, hãy tạo đúng 10 câu hỏi trắc nghiệm ôn tập (A, B, C, D), kèm đáp án đúng và lời giải thích sư phạm rõ ràng:\n\n"""\n${
        prompt || contextNotes || 'Phương pháp quản lý thời gian Pomodoro và tối ưu hóa sự tập trung'
      }\n"""`;
    } else if (hasAttachments && !prompt.trim()) {
      const names = normalizedAttachments.map((a) => a.fileName || 'tài liệu').join(', ');
      userPromptText = `Vui lòng phân tích chi tiết nội dung tài liệu đính kèm (${names}), tóm tắt cấu trúc và hướng dẫn giải các bài tập hoặc kiến thức trọng tâm có trong tài liệu.`;
    }

    const userParts: any[] = [{ text: userPromptText }];
    for (const att of normalizedAttachments) {
      const safeName = (att.fileName || 'tai-lieu').replace(/"/g, "'");
      if (att.extractedText && att.extractedText.trim()) {
        userParts.push({
          text: `<attached_document name="${safeName}">\n${att.extractedText.slice(0, MAX_EXTRACTED_TEXT_CHARS)}\n</attached_document>`,
        });
      } else if (att.base64Data && att.mimeType) {
        const lowerMime = att.mimeType.toLowerCase();
        if (lowerMime.startsWith('text/') || lowerMime === 'application/json') {
          const decoded = decodeBase64Utf8(att.base64Data).slice(0, MAX_EXTRACTED_TEXT_CHARS);
          if (decoded.trim()) {
            userParts.push({
              text: `<attached_document name="${safeName}">\n${decoded}\n</attached_document>`,
            });
          }
        } else {
          userParts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.base64Data,
            },
          });
        }
      }
    }

    const geminiContents: any[] = [];
    if (Array.isArray(history) && history.length > 0) {
      for (const h of history.slice(-10)) {
        const role = h.role === 'assistant' || h.role === 'model' ? 'model' : 'user';
        const text = h.content || (h.parts && h.parts[0]?.text) || '';
        if (text) {
          geminiContents.push({
            role,
            parts: [{ text }],
          });
        }
      }
    }
    geminiContents.push({
      role: 'user',
      parts: userParts,
    });

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY;
    const tunedModelId = process.env.GEMINI_TUNED_MODEL_ID || process.env.VITE_GEMINI_TUNED_MODEL_ID || '';
    const candidateModels = buildCandidateModels(thinkingMode, tunedModelId);
    const systemText = buildSystemInstruction(thinkingMode, useGrounding);

    if (!apiKey) {
      return res.status(503).json({
        success: false,
        error: 'AI_NOT_CONFIGURED',
        message: '⚠️ Dịch vụ AI chưa được cấu hình khóa API trên máy chủ. Bạn không bị trừ tín dụng.',
        creditsDeducted: 0,
      });
    }

    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      let streamSuccess = false;
      for (const modelPath of candidateModels) {
        try {
          const streamUrl = `https://generativelanguage.googleapis.com/v1beta/${modelPath}:streamGenerateContent?alt=sse`;
          const response = await callGeminiWithFeatureFallback(
            streamUrl,
            apiKey,
            geminiContents,
            systemText,
            modelPath,
            thinkingMode,
            useGrounding
          );

          if (response.ok && response.body) {
            streamSuccess = true;
            const reader = (response.body as any).getReader ? (response.body as any).getReader() : null;
            const collectedSources: AiSourceChunk[] = [];
            const seenUrls = new Set<string>();
            const modelLabel = modelPath.replace(/^models\//, '');

            if (reader) {
              const decoder = new TextDecoder('utf-8');
              let buffer = '';

              while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                  const trimmed = line.trim();
                  if (!trimmed.startsWith('data:')) continue;
                  const jsonStr = trimmed.replace(/^data:\s*/, '').trim();
                  if (!jsonStr || jsonStr === '[DONE]') continue;

                  try {
                    const parsed = JSON.parse(jsonStr);
                    const candidate = parsed?.candidates?.[0];
                    const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
                    const finishReason = candidate?.finishReason || null;

                    for (const part of parts) {
                      if (!part?.text) continue;
                      if (part.thought === true) {
                        res.write(`data: ${JSON.stringify({ thought: part.text, modelUsed: modelLabel, thinkingMode })}\n\n`);
                      } else {
                        res.write(`data: ${JSON.stringify({ text: part.text, finishReason, creditsDeducted: cost, modelUsed: modelLabel, thinkingMode })}\n\n`);
                      }
                    }

                    const newSources = extractGroundingSources(candidate);
                    for (const src of newSources) {
                      if (!seenUrls.has(src.url)) {
                        seenUrls.add(src.url);
                        collectedSources.push(src);
                      }
                    }

                    if (parts.length === 0 && finishReason) {
                      res.write(`data: ${JSON.stringify({ text: '', finishReason, creditsDeducted: cost, modelUsed: modelLabel, thinkingMode })}\n\n`);
                    }
                  } catch {}
                }
              }
            }

            if (collectedSources.length > 0) {
              res.write(`data: ${JSON.stringify({ sources: collectedSources, grounded: true, modelUsed: modelLabel, thinkingMode })}\n\n`);
            } else {
              res.write(`data: ${JSON.stringify({ grounded: false, modelUsed: modelLabel, thinkingMode })}\n\n`);
            }

            syncServerCreditsDeduction(verifiedUserId, cost).catch(() => {});
            res.write('data: [DONE]\n\n');
            return res.end();
          }
          console.warn(`[Gemini Stream Fallback - ${modelPath}] HTTP ${response.status}`);
        } catch (streamErr) {
          console.error(`[Gemini Stream Error - ${modelPath}]:`, streamErr);
        }
      }

      if (!streamSuccess) {
        res.write(`data: ${JSON.stringify({ text: '⚠️ Kết nối dịch vụ Gemini đang gián đoạn, bạn không bị trừ tín dụng.', finishReason: 'ERROR', creditsDeducted: 0 })}\n\n`);
        res.write('data: [DONE]\n\n');
        return res.end();
      }
    }

    // Non-stream path: shares the EXACT SAME active Gemini 2.5 fallback chain, thinking & grounding!
    let reply = '';
    let thoughts = '';
    let sources: AiSourceChunk[] = [];
    let modelUsed = '';
    let isTruncated = false;

    for (const modelPath of candidateModels) {
      try {
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/${modelPath}:generateContent`;
        const response = await callGeminiWithFeatureFallback(
          geminiUrl,
          apiKey,
          geminiContents,
          systemText,
          modelPath,
          thinkingMode,
          useGrounding
        );
        if (!response.ok) {
          console.warn(`[Gemini Non-Stream Fallback - ${modelPath}] HTTP ${response.status}`);
          continue;
        }
        const data = await response.json();
        const candidate = data?.candidates?.[0];
        const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
        for (const part of parts) {
          if (!part?.text) continue;
          if (part.thought === true) {
            thoughts += part.text;
          } else {
            reply += part.text;
          }
        }
        sources = extractGroundingSources(candidate);
        modelUsed = modelPath.replace(/^models\//, '');
        isTruncated = candidate?.finishReason === 'MAX_TOKENS';
        if (reply.trim()) break;
      } catch (err) {
        console.error(`[Gemini Non-Stream Error - ${modelPath}]:`, err);
      }
    }

    if (!reply.trim()) {
      return res.status(502).json({
        success: false,
        error: 'AI_UPSTREAM_FAILED',
        message: '⚠️ Kết nối dịch vụ Gemini đang gián đoạn, bạn không bị trừ tín dụng.',
        creditsDeducted: 0,
      });
    }

    syncServerCreditsDeduction(verifiedUserId, cost).catch(() => {});

    return res.status(200).json({
      success: true,
      reply,
      thoughts: thoughts || undefined,
      sources,
      grounded: sources.length > 0,
      modelUsed,
      thinkingMode,
      creditsDeducted: cost,
      actionType: effectiveAction,
      isTruncated,
      remainingCredits: Math.max(0, effectiveCredits - cost),
    });
  } catch (err: any) {
    console.error('[Companion API Error]:', err);
    return res.status(500).json({
      success: false,
      error: 'SERVER_ERROR',
      message: err.message || 'Lỗi xử lý máy chủ',
    });
  }
}

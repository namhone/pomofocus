/**
 * Nén ảnh Client-side bằng HTMLCanvasElement xuống tối đa 1600px và ~200-300KB
 * Giúp triệt tiêu lỗi sập trần 4.5MB Payload của Vercel Serverless Function
 */
async function compressImageClient(
  file: File,
  maxDimension: number = 1600,
  quality: number = 0.8
): Promise<{ blob: Blob; base64: string }> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      // Môi trường Node.js kiểm thử: fallback đọc trực tiếp
      const reader = new FileReader();
      reader.onload = () => {
        const res = reader.result as string;
        const comma = res.indexOf(',');
        resolve({ blob: file, base64: comma !== -1 ? res.substring(comma + 1) : res });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          const res = reader.result as string;
          const comma = res.indexOf(',');
          return resolve({ blob: file, base64: comma !== -1 ? res.substring(comma + 1) : res });
        }

        ctx.drawImage(img, 0, 0, width, height);

        const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              const res = reader.result as string;
              const comma = res.indexOf(',');
              return resolve({ blob: file, base64: comma !== -1 ? res.substring(comma + 1) : res });
            }
            const dataUrl = canvas.toDataURL(mime, quality);
            const comma = dataUrl.indexOf(',');
            const base64 = comma !== -1 ? dataUrl.substring(comma + 1) : dataUrl;
            resolve({ blob, base64 });
          },
          mime,
          quality
        );
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * AI CHAT & STORAGE SERVICE (SUPABASE PERSISTENCE & MULTIMODAL)
 * ==============================================================================
 * Quản lý đồng bộ lịch sử hội thoại trên Cloud Supabase (ai_conversations, ai_messages)
 * và upload tài liệu/đề cương lên bucket ai-attachments.
 */

import { supabase } from '../lib/supabase';
import { generateUUID } from '../utils/uuid';
import {
  AttachmentKind,
  classifyAttachmentKind,
  extractDocxTextFromBuffer,
  inferAttachmentMime,
  truncateExtractedText,
} from '../utils/aiAttachmentUtils';

export interface AiConversation {
  id: string;
  user_id: string;
  title: string;
  created_at?: string;
  updated_at?: string;
}

export interface AiMessageRecord {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  action_type?: string;
  credits_used?: number;
  attachment_url?: string;
  attachment_name?: string;
  is_truncated?: boolean;
  created_at?: string;
}

export interface AiAttachmentInfo {
  fileName: string;
  mimeType: string;
  base64Data: string;
  fileSize: number;
  kind?: AttachmentKind;
  extractedText?: string;
  extractedChars?: number;
  isTruncated?: boolean;
  previewDataUrl?: string;
  publicUrl?: string;
}

export class AiChatService {
  private static activeConversationId: string | null = null;

  static setActiveConversationId(id: string | null): void {
    this.activeConversationId = id;
  }

  static getActiveConversationId(): string | null {
    return this.activeConversationId;
  }

  /**
   * Tải toàn bộ danh sách phiên chat của người dùng từ Supabase Cloud
   */
  static async fetchConversations(userId: string): Promise<AiConversation[]> {
    if (!userId) return [];
    try {
      const { data, error } = await supabase
        .from('ai_conversations')
        .select('*')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false });

      if (error || !Array.isArray(data)) {
        return [];
      }
      return data as AiConversation[];
    } catch (err) {
      console.warn('[AiChatService] Lỗi fetchConversations:', err);
      return [];
    }
  }

  /**
   * Tạo cuộc trò chuyện mới trên Supabase Cloud
   */
  static async createConversation(userId: string, title: string = 'Phiên học tập mới'): Promise<AiConversation> {
    const newConvId = generateUUID();
    const newConv: AiConversation = {
      id: newConvId,
      user_id: userId,
      title: title.trim(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    try {
      const { data } = await supabase.from('ai_conversations').insert(newConv);
      this.activeConversationId = (data as AiConversation)?.id || newConvId;
      return (data as AiConversation) || newConv;
    } catch (err) {
      console.warn('[AiChatService] Lỗi createConversation:', err);
      this.activeConversationId = newConvId;
      return newConv;
    }
  }

  /**
   * Xóa một cuộc trò chuyện trên Supabase Cloud
   */
  static async deleteConversation(conversationId: string): Promise<boolean> {
    if (!conversationId) return false;
    try {
      if (this.activeConversationId === conversationId) {
        this.activeConversationId = null;
      }
      await supabase.from('ai_messages').delete().eq('conversation_id', conversationId);
      const { error } = await supabase.from('ai_conversations').delete().eq('id', conversationId);
      return !error;
    } catch (err) {
      console.warn('[AiChatService] Lỗi deleteConversation:', err);
      return false;
    }
  }

  /**
   * Khởi tạo hoặc lấy cuộc trò chuyện đang hoạt động của người dùng
   */
  static async getOrCreateActiveConversation(userId: string): Promise<string> {
    if (this.activeConversationId) {
      return this.activeConversationId;
    }

    try {
      // 1. Tìm cuộc trò chuyện mới nhất
      const { data, error } = await supabase
        .from('ai_conversations')
        .select('*')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(1);

      if (!error && Array.isArray(data) && data.length > 0 && data[0].id) {
        this.activeConversationId = data[0].id;
        return this.activeConversationId!;
      }

      // 2. Nếu chưa có, tạo mới
      const created = await this.createConversation(userId, 'Phiên học tập mới');
      this.activeConversationId = created.id;
      return this.activeConversationId;
    } catch (err) {
      console.warn('[AiChatService] Không thể kết nối Supabase ai_conversations, dùng ID cục bộ:', err);
      this.activeConversationId = generateUUID();
      return this.activeConversationId;
    }
  }

  /**
   * Tải danh sách tin nhắn của cuộc trò chuyện (hỗ trợ phân trang)
   */
  static async loadConversationMessages(
    conversationId: string,
    limit: number = 50,
    beforeCreatedAt?: string
  ): Promise<AiMessageRecord[]> {
    try {
      let query = supabase
        .from('ai_messages')
        .select('*')
        .eq('conversation_id', conversationId);

      if (beforeCreatedAt) {
        query = query.lt('created_at', beforeCreatedAt);
      }

      const { data, error } = await query
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error || !Array.isArray(data)) {
        return [];
      }

      // Đảo ngược lại theo thứ tự thời gian tăng dần để hiển thị
      return (data as AiMessageRecord[]).reverse();
    } catch (err) {
      console.warn('[AiChatService] Lỗi nạp tin nhắn từ Supabase:', err);
      return [];
    }
  }

  /**
   * Lưu tin nhắn lên Supabase Cloud
   */
  static async saveMessage(record: Omit<AiMessageRecord, 'created_at'>): Promise<AiMessageRecord | null> {
    const payload: AiMessageRecord = {
      ...record,
      created_at: new Date().toISOString()
    };

    try {
      const { data, error } = await supabase.from('ai_messages').insert(payload);
      if (error) {
        const msg = String(error.message || '').toLowerCase();
        if (msg.includes('schema cache') || msg.includes('column')) {
          const corePayload = {
            id: payload.id,
            conversation_id: payload.conversation_id,
            role: payload.role,
            content: payload.content,
            created_at: payload.created_at,
          };
          const { error: fallbackErr } = await supabase.from('ai_messages').insert(corePayload);
          if (fallbackErr) {
            console.warn('[AiChatService] Lỗi lưu tin nhắn Supabase (fallback):', fallbackErr.message);
            return payload;
          }
        } else {
          console.warn('[AiChatService] Lỗi lưu tin nhắn Supabase:', error.message);
          return payload;
        }
      }

      // Cập nhật updated_at và tự động đặt tiêu đề gợi nhớ nếu là câu hỏi đầu tiên
      try {
        if (record.role === 'user' && record.content) {
          const shortTitle = record.content.trim().slice(0, 36);
          await supabase
            .from('ai_conversations')
            .update({
              title: shortTitle,
              updated_at: new Date().toISOString()
            })
            .eq('id', record.conversation_id)
            .eq('title', 'Phiên học tập mới');
        } else {
          await supabase
            .from('ai_conversations')
            .update({ updated_at: new Date().toISOString() })
            .eq('id', record.conversation_id);
        }
      } catch {}

      return (data as AiMessageRecord) || payload;
    } catch (err) {
      console.warn('[AiChatService] Không thể ghi tin nhắn Supabase:', err);
      return payload;
    }
  }

  /**
   * Chuyển đổi File sang Base64/Text trích xuất (hỗ trợ ảnh nén, PDF, DOCX, TXT/MD/CSV/JSON/code) và upload lên Supabase Storage
   */
  static async processAttachment(file: File, userId: string): Promise<AiAttachmentInfo> {
    const MAX_RAW_BYTES = 10 * 1024 * 1024; // 10MB trước nén cho ảnh
    const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024; // 2MB cho tệp văn bản/DOCX
    const MAX_BASE64_CHARS = 3_800_000; // Giữ tổng JSON body < 4.5MB (giới hạn Vercel Serverless)

    if (file.size > MAX_RAW_BYTES) {
      throw new Error(`Kích thước file (${(file.size / 1024 / 1024).toFixed(1)}MB) vượt quá giới hạn cho phép (tối đa 10MB).`);
    }

    const kind = classifyAttachmentKind(file.name, file.type || '');
    const effectiveMimeBase = inferAttachmentMime(file.name, file.type || '');

    if (!kind) {
      throw new Error(
        `Định dạng "${file.name}" chưa được AI hỗ trợ. Vui lòng gửi ảnh (PNG/JPG/WebP), PDF, DOCX hoặc tệp văn bản/code.`
      );
    }

    const readAsBase64 = (blob: Blob) =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          const commaIdx = result.indexOf(',');
          resolve(commaIdx !== -1 ? result.substring(commaIdx + 1) : result);
        };
        reader.onerror = (e) => reject(e);
        reader.readAsDataURL(blob);
      });

    let uploadPayload: File | Blob = file;
    let base64Data = '';
    let effectiveMime = effectiveMimeBase;
    let extractedText: string | undefined;
    let extractedChars: number | undefined;
    let isTruncated = false;
    let previewDataUrl: string | undefined;

    if (kind === 'image') {
      try {
        const compressed = await compressImageClient(file, 1600, 0.8);
        uploadPayload = compressed.blob;
        base64Data = compressed.base64;
        if (compressed.blob.type) effectiveMime = compressed.blob.type;
        if (base64Data.length > MAX_BASE64_CHARS) {
          const jpegFile = new File([file], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' });
          const tighter = await compressImageClient(jpegFile, 1280, 0.72);
          uploadPayload = tighter.blob;
          base64Data = tighter.base64;
          effectiveMime = 'image/jpeg';
        }
      } catch {
        base64Data = await readAsBase64(file);
      }
      if (base64Data && base64Data.length < 1_200_000) {
        previewDataUrl = `data:${effectiveMime};base64,${base64Data}`;
      }
    } else if (kind === 'docx') {
      if (file.size > MAX_TEXT_FILE_BYTES) {
        throw new Error(`File "${file.name}" quá lớn (tối đa 2MB cho tệp .docx).`);
      }
      const buffer = await file.arrayBuffer();
      const rawDocxText = await extractDocxTextFromBuffer(buffer);
      const processed = truncateExtractedText(rawDocxText);
      extractedText = processed.text;
      extractedChars = processed.originalLength;
      isTruncated = processed.truncated;
    } else if (kind === 'text') {
      if (file.size > MAX_TEXT_FILE_BYTES) {
        throw new Error(`File văn bản "${file.name}" quá lớn (tối đa 2MB).`);
      }
      const rawText = typeof file.text === 'function'
        ? await file.text()
        : new TextDecoder('utf-8').decode(await file.arrayBuffer());
      const processed = truncateExtractedText(rawText);
      extractedText = processed.text;
      extractedChars = processed.originalLength;
      isTruncated = processed.truncated;
    } else {
      // PDF binary
      base64Data = await readAsBase64(file);
    }

    if (base64Data.length > MAX_BASE64_CHARS) {
      const approxMb = (file.size / (1024 * 1024)).toFixed(1);
      throw new Error(
        `File "${file.name}" (${approxMb}MB) vượt quá giới hạn truyền tải của máy chủ AI (tối đa ~2.8MB cho PDF/tài liệu). Vui lòng nén nhỏ hoặc tách trang trước khi gửi.`
      );
    }

    // Upload lên bucket ai-attachments (lưu trữ bản gốc nếu khả dụng)
    let publicUrl: string | undefined;
    try {
      const cleanFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${userId}/${Date.now()}_${cleanFileName}`;
      const { error: uploadError } = await supabase.storage
        .from('ai-attachments')
        .upload(storagePath, uploadPayload, { contentType: effectiveMime, upsert: true });

      if (!uploadError) {
        const { data } = supabase.storage.from('ai-attachments').getPublicUrl(storagePath);
        publicUrl = data.publicUrl;
      }
    } catch (storageErr) {
      console.warn('[AiChatService] Upload bucket ai-attachments bỏ qua hoặc chưa khởi tạo:', storageErr);
    }

    return {
      fileName: file.name,
      mimeType: effectiveMime,
      base64Data,
      fileSize: file.size,
      kind,
      extractedText,
      extractedChars,
      isTruncated,
      previewDataUrl,
      publicUrl,
    };
  }
}

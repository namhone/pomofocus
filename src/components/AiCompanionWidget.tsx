import { UiSymbol } from './common/UiSymbol';
import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Zap,
  Copy,
  Check,
  RotateCcw,
  X,
  AlertTriangle,
  AlertCircle,
  WifiOff,
  Clock,
  RefreshCw,
  Square,
  Paperclip,
  FileCheck,
  Play,
  Plus,
  History,
  Trash2,
  Pin,
  BookOpen,
  FileText,
  HelpCircle,
  Globe,
  Brain,
  ChevronDown,
  ExternalLink,
  Upload
} from 'lucide-react';
import { useAiStore, AiActionType, AiThinkingMode, AI_CREDIT_COSTS, isOwnerAiUser } from '../stores/useAiStore';
import { MAX_ATTACHMENTS_PER_MESSAGE } from '../utils/aiAttachmentUtils';
import { useLayoutStore } from '../stores/useLayoutStore';
import { useNoteStore } from '../stores/useNoteStore';
import { useAuthStore } from '../stores/useAuthStore';
import { isOwnerEmail, isAdminUser, hasVipAccess } from '../config/roles';
import { AiChatService, AiAttachmentInfo } from '../services/aiChatService';
import { AiCodeBlock, FormattedAiMessage } from './AiMessageMarkdown';
import { copyToClipboard } from '../utils/clipboard';
export { AiCodeBlock, FormattedAiMessage };
export const AiCompanionWidget: React.FC = () => {
  const isHeaderExpanded = useLayoutStore(s => s.isHeaderExpanded);
  const isEcoMode = useLayoutStore(s => s.isEcoMode);
  const { user, isOwner: authIsOwner, isAdmin } = useAuthStore();
  const isOwner = Boolean(
    authIsOwner ||
    isAdmin ||
    isAdminUser(user) ||
    isOwnerEmail(user?.email) ||
    user?.role === 'founder' ||
    user?.role === 'admin' ||
    (user as any)?.app_metadata?.role === 'admin' ||
    isOwnerAiUser()
  );
  const hasVip = isOwner || hasVipAccess(user);
  const {
    isOpen,
    toggleOpen,
    aiCreditsBalance,
    aiPlan,
    messages,
    isLoading,
    isStreaming,
    statusPhase,
    abortActiveStream,
    retryMessage,
    error,
    sendMessage,
    continueGenerating,
    clearChat,
    initConversation,
    sessions,
    createNewSession,
    loadSession,
    deleteSession,
    openTopupModal,
    thinkingMode,
    useGrounding,
    setThinkingMode,
    setUseGrounding
  } = useAiStore();

  const [inputPrompt, setInputPrompt] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [insertedNoteId, setInsertedNoteId] = useState<string | null>(null);
  const [showHistoryDropdown, setShowHistoryDropdown] = useState(false);
  const [expandedThoughts, setExpandedThoughts] = useState<Record<string, boolean>>({});
  const [isDragOver, setIsDragOver] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [pendingConfirmation, setPendingConfirmation] = useState<{
    prompt: string;
    actionType: AiActionType;
    cost: number;
  } | null>(null);

  // Multi-attachment state (up to 3 files per message)
  const [attachments, setAttachments] = useState<AiAttachmentInfo[]>([]);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const hasSelectedFile = attachments.length > 0;

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Khởi tạo cuộc trò chuyện khi widget mở và user đã đăng nhập
  useEffect(() => {
    if (isOpen && user?.id) {
      initConversation(user.id);
      useAiStore.getState().refreshCreditsFromCloud(user.id);
    }
  }, [isOpen, user?.id]);

  // Tự động cuộn xuống đáy khi có tin nhắn mới hoặc streaming
  useEffect(() => {
    if (isOpen && typeof messagesEndRef.current?.scrollIntoView === 'function') {
      messagesEndRef.current.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
    }
  }, [messages, isOpen, isLoading, isStreaming]);

  // Focus ô nhập khi mở
  useEffect(() => {
    if (isOpen) {
      const focusTimer = setTimeout(() => inputRef.current?.focus(), 150);
      return () => clearTimeout(focusTimer);
    }
  }, [isOpen]);

  // Theo dõi trạng thái mạng trực tiếp để báo ngoại tuyến tức thì
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Bộ đếm giây khi AI đang suy nghĩ / tìm nguồn / phản hồi
  useEffect(() => {
    if (!isLoading && !isStreaming) {
      setElapsedSeconds(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isLoading, isStreaming]);

  const formatElapsed = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const getThinkingLabel = () => {
    if (statusPhase === 'searching') return 'Đang tìm nguồn web';
    if (thinkingMode === 'deep') return 'Đang suy luận sâu';
    return 'Đang suy nghĩ';
  };

  const isEmptyWelcomeState =
    messages.length === 1 && messages[0].role === 'assistant' && messages[0].id === 'welcome-1';
  const lastMessage = messages[messages.length - 1];
  const hasInlineErrorCard = Boolean(
    lastMessage &&
      lastMessage.role === 'assistant' &&
      (lastMessage.errorKind || (!lastMessage.isStopped && lastMessage.content.startsWith('⚠️')))
  );

  // Tự động dãn nở chiều cao textarea theo nội dung (tối đa 140px)
  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
      inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 140)}px`;
    }
  }, [inputPrompt]);

  // if (!isOpen) return null; // Giữ trong DOM để kích hoạt CSS Transition trượt mượt mà (slide-over animation)

  
  const handleCopy = async (id: string, text: string) => {
    try {
      await copyToClipboard(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      console.warn('Lỗi sao chép văn bản:', err);
    }
  };

  const handleInsertToNote = async (text: string, msgId: string) => {
    try {
      const store = useNoteStore.getState();
      let targetNote = store.notes.find((n) => n.id === store.activeNoteId) || store.notes[0];

      if (!targetNote) {
        targetNote = await store.createNote('Ghi chú từ AI Companion');
      }

      const separator = targetNote.contentMarkdown ? '\n\n---\n### Trợ lý AI giải đáp:\n' : '### Trợ lý AI giải đáp:\n';
      const updatedContent = `${targetNote.contentMarkdown}${separator}${text}`;

      store.updateNoteContent(targetNote.id, updatedContent);
      await store.saveNow(targetNote.id);

      setInsertedNoteId(msgId);
      setTimeout(() => setInsertedNoteId(null), 2500);
    } catch (err) {
      console.warn('Lỗi chèn vào ghi chú:', err);
    }
  };

  const processIncomingFiles = async (files: File[]) => {
    if (!files.length) return;
    setFileError(null);
    const remainingSlots = MAX_ATTACHMENTS_PER_MESSAGE - attachments.length;
    if (remainingSlots <= 0) {
      setFileError(`Tối đa ${MAX_ATTACHMENTS_PER_MESSAGE} tệp đính kèm cho mỗi câu hỏi.`);
      return;
    }
    const queue = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      setFileError(`Chỉ thêm ${remainingSlots} tệp đầu tiên (tối đa ${MAX_ATTACHMENTS_PER_MESSAGE} tệp/lượt).`);
    }
    setIsProcessingFile(true);
    try {
      const processedList: AiAttachmentInfo[] = [];
      for (const file of queue) {
        const processed = await AiChatService.processAttachment(file, user?.id || 'guest');
        processedList.push(processed);
      }
      setAttachments((prev) => [...prev, ...processedList].slice(0, MAX_ATTACHMENTS_PER_MESSAGE));
    } catch (err: any) {
      setFileError(err.message || 'Lỗi xử lý file đính kèm.');
    } finally {
      setIsProcessingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    await processIncomingFiles(files);
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      await processIncomingFiles(files);
    }
  };

  const handleRemoveFile = (index?: number) => {
    if (typeof index === 'number') {
      setAttachments((prev) => prev.filter((_, idx) => idx !== index));
    } else {
      setAttachments([]);
    }
    setFileError(null);
  };

  const executeSendMessage = async (
    textToSend: string,
    effectiveAction: AiActionType,
    attachmentPayload?: AiAttachmentInfo[]
  ) => {
    const cost = isOwner ? 0 : (AI_CREDIT_COSTS[effectiveAction] || 1);
    if (!isOwner && aiCreditsBalance < cost) {
      openTopupModal();
      return;
    }

    setInputPrompt('');
    setAttachments([]);
    setFileError(null);

    try {
      await sendMessage(textToSend, effectiveAction, attachmentPayload);
    } catch (e) {
      console.warn('Lỗi gửi tin nhắn AI:', e);
    }
  };

  const handleSend = async (action: AiActionType = 'chat', customText?: string) => {
    const textToSend = customText !== undefined ? customText : inputPrompt;
    if (!textToSend.trim() && attachments.length === 0) return;

    const effectiveAction = attachments.length > 0 ? 'multimodal' : action;
    const lower = textToSend.toLowerCase();
    const isHighCost =
      effectiveAction === 'summarize' ||
      effectiveAction === 'quiz' ||
      lower.includes('tóm tắt') ||
      lower.includes('trắc nghiệm') ||
      lower.includes('quiz') ||
      lower.includes('đề thi');

    if (isHighCost && !customText && attachments.length === 0 && !isOwner) {
      const determinedAction: AiActionType =
        lower.includes('trắc nghiệm') || lower.includes('quiz') ? 'quiz' : 'summarize';
      const cost = AI_CREDIT_COSTS[determinedAction];
      setPendingConfirmation({
        prompt: textToSend,
        actionType: determinedAction,
        cost
      });
      return;
    }

    await executeSendMessage(textToSend, effectiveAction, attachments.length > 0 ? attachments : undefined);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (Boolean(e.nativeEvent?.isComposing || (e as any).isComposing)) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend('chat');
    }
  };

  return (
    <>
      {/* Lớp nền mờ tối khi mở AI trên màn hình nhỏ (Backdrop cho < lg) */}
      <div
        data-testid="ai-backdrop"
        className={`fixed inset-0 z-[35] bg-black/50 backdrop-blur-xs transition-opacity duration-300 lg:hidden ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none invisible'
        }`}
        onClick={() => toggleOpen(false)}
        aria-hidden="true"
      />

      {/* Khung chat AI Companion với hiệu ứng trượt mượt mà (Linear / Apple slide-over) */}
      <div
        data-testid="ai-companion-drawer"
        aria-hidden={!isOpen}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragOver) setIsDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setIsDragOver(false);
        }}
        onDrop={async (e) => {
          e.preventDefault();
          setIsDragOver(false);
          const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
          await processIncomingFiles(dropped);
        }}
        className={`fixed ${isHeaderExpanded ? 'top-14 sm:top-16' : 'top-0'} bottom-0 right-0 z-40 w-full sm:w-[360px] lg:w-[380px] xl:w-[420px] sm:min-w-[340px] sm:max-w-[460px] max-w-full sm:rounded-l-[24px] flex flex-col will-change-transform transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] transform overflow-hidden ${
          isEcoMode
            ? 'bg-[#101319] border-l border-white/[0.08] shadow-[-16px_0_40px_rgba(0,0,0,0.5)]'
            : 'lg-drawer-sheet border-l border-white/[0.10]'
        } ${
          isOpen
            ? 'translate-x-0 opacity-100 pointer-events-auto'
            : 'translate-x-full opacity-0 pointer-events-none invisible'
        }`}
      >
        {isDragOver && (
          <div className="pointer-events-none absolute inset-2 z-[60] rounded-2xl border-2 border-dashed border-white/40 bg-[#101319]/90 backdrop-blur-md flex flex-col items-center justify-center gap-2 text-center p-6">
            <Upload size={28} className="text-zinc-200" />
            <p className="text-sm font-semibold text-white">Thả tệp vào đây để AI phân tích</p>
            <p className="text-xs text-zinc-400">Hỗ trợ ảnh (PNG/JPG/WebP), PDF, DOCX, TXT, MD, CSV, code (tối đa 3 tệp)</p>
          </div>
        )}
      {/* 1. Header tối giản hòa chung 1 tấm kính (không cắt nền đen đặc) */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-white/[0.06] bg-transparent shrink-0 gap-2.5">
        <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
          <h2 className="text-[14px] font-semibold text-zinc-100 tracking-tight truncate" title="AI Study Companion">
            Trợ lý học tập
          </h2>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* Cụm hiển thị số dư ⚡ Gom 1 Badge Duy Nhất Monospace Không Đè Text */}
          <button
            type="button"
            data-testid="ai-credits-topup-btn"
            onClick={() => openTopupModal()}
            className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-zinc-200 hover:bg-white/15 text-[11px] font-medium cursor-pointer transition-all select-none shrink-0"
            title="Bấm để nạp thêm AI credits (chiết khấu tới 40%)"
          >
            <Zap size={11} className="text-zinc-300 stroke-[1.5] shrink-0" />
            <span className="font-mono text-[11px] font-semibold" data-testid="ai-hud-credits">
              <span data-testid="ai-credits-badge">
                {isOwner
                  ? '∞ Vô hạn'
                  : hasVip || aiPlan === 'lifetime'
                  ? `VIP ${aiCreditsBalance.toLocaleString('vi-VN')}`
                  : `${aiCreditsBalance.toLocaleString('vi-VN')}`}
              </span>
            </span>
          </button>

          {/* Nút Tạo đoạn chat mới */}
          <button
            type="button"
            data-testid="ai-new-chat-btn"
            onClick={() => createNewSession()}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition cursor-pointer"
            title="Tạo đoạn chat mới"
          >
            <Plus size={14} />
          </button>

          {/* Nút Lịch sử trò chuyện */}
          <button
            type="button"
            data-testid="ai-history-btn"
            onClick={() => setShowHistoryDropdown((prev) => !prev)}
            className={`p-1 rounded-md transition cursor-pointer ${
              showHistoryDropdown
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
            }`}
            title="Lịch sử cuộc trò chuyện"
          >
            <History size={14} />
          </button>

          {/* Nút Làm mới phiên chat */}
          <button
            type="button"
            data-testid="ai-clear-chat-btn"
            onClick={clearChat}
            disabled={messages.length <= 1 || isLoading || isStreaming}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
            title="Làm mới cuộc trò chuyện"
            aria-label="Làm mới cuộc trò chuyện"
          >
            <RotateCcw size={14} />
          </button>

          {/* Nút đóng ✕ */}
          <button
            type="button"
            data-testid="ai-close-drawer-btn ai-btn-close-drawer"
            onClick={() => toggleOpen(false)}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition cursor-pointer ml-0.5"
            title="Đóng (Esc)"
            aria-label="Đóng cửa sổ"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Dropdown Lịch Sử Cuộc Trò Chuyện Kính Mờ */}
      {showHistoryDropdown && (
        <div
          data-testid="ai-history-dropdown"
          className={`absolute top-14 right-3 w-72 rounded-2xl p-2.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150 space-y-1.5 ${
            isEcoMode
              ? 'border border-white/10 bg-[#171A21] shadow-2xl'
              : 'lg-surface-regular'
          }`}
        >
          <div className="flex items-center justify-between pb-1.5 border-b border-zinc-800 text-xs font-semibold text-zinc-300">
            <span className="flex items-center gap-1.5">
              <History size={13} className="text-zinc-300" />
              Lịch sử trò chuyện
            </span>
            <button
              type="button"
              onClick={() => {
                createNewSession();
                setShowHistoryDropdown(false);
              }}
              className="text-[10px] text-zinc-300 hover:text-zinc-300 font-medium cursor-pointer"
            >
              + Tạo mới
            </button>
          </div>

          <div className="max-h-60 overflow-y-auto space-y-1 pr-1">
            {(!sessions || sessions.length === 0) ? (
              <div className="text-[11px] text-zinc-400 text-center py-4">
                Chưa có phiên trò chuyện nào được lưu.
              </div>
            ) : (
              sessions.map((sess) => (
                <div
                  key={sess.id}
                  data-testid={`ai-session-item-${sess.id}`}
                  className="group flex items-center justify-between p-2 rounded-xl hover:bg-zinc-900 border border-transparent hover:border-zinc-800 text-xs transition cursor-pointer"
                  onClick={() => {
                    loadSession(sess.id);
                    setShowHistoryDropdown(false);
                  }}
                >
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="text-zinc-200 font-medium truncate text-xs">
                      {sess.title || 'Cuộc trò chuyện'}
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      {new Date(sess.createdAt).toLocaleDateString('vi-VN')} {new Date(sess.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`ai-delete-session-${sess.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSession(sess.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 focus:opacity-100 p-1 text-zinc-400 hover:text-rose-400 transition cursor-pointer"
                    title="Xóa phiên này"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Banner mất mạng nhẹ nhàng khi thiết bị ngoại tuyến */}
      {!isOnline && (
        <div
          data-testid="ai-offline-banner"
          className="px-4 py-2 bg-white/[0.04] border-b border-white/[0.06] flex items-center gap-2 text-[11px] text-zinc-300 shrink-0"
        >
          <WifiOff size={12} className="text-zinc-400 shrink-0" />
          <span>Mất kết nối mạng. Kiểm tra Wi-Fi hoặc dữ liệu di động để tiếp tục gửi câu hỏi.</span>
        </div>
      )}

      {/* 2. Vùng Cuộn Tin Nhắn (Open Canvas + mềm biên trên/dưới khi cuộn) */}
      <div className="lg-scroll-fade flex-1 overflow-y-auto min-h-0 px-4 py-5 space-y-6">
        {isEmptyWelcomeState ? (
          <div className="h-full flex flex-col justify-center items-start max-w-[340px] mx-auto py-8 gap-5">
            <div className="space-y-1.5">
              <h3 className="text-[19px] font-semibold tracking-tight text-white">
                Cần gỡ rối phần nào?
              </h3>
              <p className="text-[13px] leading-relaxed text-zinc-400">
                Hỏi bài, dán ảnh chụp đề hoặc thả tài liệu PDF, DOCX, mã nguồn để phân tích từng bước.
              </p>
            </div>

            <div className="flex flex-col w-full gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setInputPrompt('Giải bài tập: ');
                  inputRef.current?.focus();
                }}
                className="w-full text-left px-3.5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 hover:text-white text-[12.5px] transition cursor-pointer flex items-center gap-2.5"
              >
                <BookOpen size={14} className="stroke-[1.5] text-zinc-400 shrink-0" />
                <span>Giải bài tập từng bước</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setInputPrompt('Tóm tắt bài học: ');
                  inputRef.current?.focus();
                }}
                className="w-full text-left px-3.5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 hover:text-white text-[12.5px] transition cursor-pointer flex items-center gap-2.5"
              >
                <FileText size={14} className="stroke-[1.5] text-zinc-400 shrink-0" />
                <span>Tóm tắt ghi chú đang mở</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setInputPrompt('Tạo 5 câu trắc nghiệm: ');
                  inputRef.current?.focus();
                }}
                className="w-full text-left px-3.5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 hover:text-white text-[12.5px] transition cursor-pointer flex items-center gap-2.5"
              >
                <HelpCircle size={14} className="stroke-[1.5] text-zinc-400 shrink-0" />
                <span>Tạo bộ câu hỏi ôn tập</span>
              </button>
            </div>
          </div>
        ) : messages.map((msg) => {
          // Ẩn tin nhắn chào mặc định sau khi người dùng đã bắt đầu hỏi để tránh lặp thừa
          if (msg.id === 'welcome-1') return null;
          const isUser = msg.role === 'user';
          if (isUser) {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl px-3.5 py-2.5 bg-white/[0.08] text-zinc-100 text-[13px] leading-[1.55]">
                  {/* File đính kèm nếu có */}
                  {(msg.attachmentNames && msg.attachmentNames.length > 0 ? msg.attachmentNames : msg.attachmentName ? [msg.attachmentName] : []).map((name, idx) => (
                    <div key={`${name}-${idx}`} className="mb-1.5 bg-black/25 px-2.5 py-1.5 rounded-lg text-[11.5px] flex items-center gap-2 text-zinc-200">
                      <FileCheck size={12} className="text-zinc-400 shrink-0" />
                      <span className="font-medium truncate max-w-[200px]">{name}</span>
                    </div>
                  ))}

                  <div className="whitespace-pre-wrap select-text">{msg.content}</div>
                </div>
              </div>
            );
          }

          // AI Error Card (1 thẻ duy nhất, đúng loại lỗi, nút Thử lại giữ nguyên câu hỏi & tệp)
          const isErrorMsg = Boolean(
            msg.errorKind || (!msg.isStopped && msg.content.startsWith('⚠️'))
          );
          if (isErrorMsg) {
            const cleanText = msg.content.replace(/^⚠️\s*/, '');
            const ErrorIcon =
              msg.errorKind === 'offline'
                ? WifiOff
                : msg.errorKind === 'timeout'
                ? Clock
                : AlertCircle;
            const errorTitle =
              msg.errorKind === 'offline'
                ? 'Đang ngoại tuyến'
                : msg.errorKind === 'timeout'
                ? 'Hết thời gian chờ'
                : msg.errorKind === 'rate_limit'
                ? 'Hệ thống đang bận'
                : msg.errorKind === 'interrupted'
                ? 'Mất kết nối giữa chừng'
                : 'Chưa thể phản hồi';

            return (
              <div key={msg.id} data-testid="ai-error-card" className="w-full">
                <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <ErrorIcon size={15} className="text-zinc-300 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[12.5px] font-medium text-zinc-100">{errorTitle}</div>
                      <p className="text-[12px] leading-relaxed text-zinc-400">{cleanText}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pl-[25px]">
                    <span className="text-[10.5px] text-zinc-500">Không trừ tín dụng</span>
                    <button
                      type="button"
                      data-testid="ai-retry-btn"
                      onClick={() => retryMessage(msg.id)}
                      disabled={isLoading || isStreaming}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.09] hover:bg-white/[0.15] text-[11.5px] font-medium text-zinc-100 transition cursor-pointer disabled:opacity-40"
                    >
                      <RefreshCw size={11} />
                      <span>Thử lại</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          }

          // AI Thinking / Live Streaming Thoughts state
          const isThinking = !msg.content && !msg.isStopped;
          const isLastAssistantMsg = msg.id === lastMessage?.id;
          const isStoppedEmpty = Boolean(msg.isStopped && !msg.content);

          if (isStoppedEmpty) {
            return (
              <div key={msg.id} className="flex items-center justify-between gap-2 text-[11.5px] text-zinc-500 py-1">
                <span>{msg.statusNote || 'Đã dừng trước khi phản hồi.'}</span>
                <button
                  type="button"
                  data-testid="ai-retry-btn"
                  onClick={() => retryMessage(msg.id)}
                  disabled={isLoading || isStreaming}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-white/[0.07] text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
                >
                  <RefreshCw size={10} />
                  <span>Gửi lại</span>
                </button>
              </div>
            );
          }

          return (
            <div key={msg.id} className="w-full min-w-0">
              <div className="w-full text-zinc-200 text-[13px] leading-[1.65]">
                {isThinking ? (
                  <div className="space-y-2 py-1" data-testid="ai-thinking-indicator">
                    <div className="flex items-center gap-2 text-[12.5px] text-zinc-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-zinc-200 animate-pulse shrink-0" />
                      <span className="font-medium">{getThinkingLabel()}</span>
                      {isLastAssistantMsg && elapsedSeconds > 0 && (
                        <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                          {formatElapsed(elapsedSeconds)}
                        </span>
                      )}
                    </div>
                    {msg.thoughts && (
                      <div className="pl-3.5 border-l border-white/[0.1] text-[11.5px] leading-relaxed text-zinc-400 whitespace-pre-wrap max-h-36 overflow-y-auto">
                        {msg.thoughts}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Quá trình tư duy (thu gọn mặc định để câu trả lời luôn thoáng) */}
                    {msg.thoughts && (
                      <div className="mb-2.5">
                        <button
                          type="button"
                          data-testid={`ai-thoughts-toggle-${msg.id}`}
                          onClick={() =>
                            setExpandedThoughts((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                          }
                          className="inline-flex items-center gap-1.5 px-2 py-1 -ml-2 rounded-lg hover:bg-white/[0.06] text-[11px] font-medium text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
                        >
                          <Brain size={12} className="shrink-0" />
                          <span>Quá trình tư duy</span>
                          <ChevronDown
                            size={11}
                            className={`transition-transform duration-150 ${expandedThoughts[msg.id] ? 'rotate-180' : ''}`}
                          />
                        </button>
                        {expandedThoughts[msg.id] && (
                          <div className="mt-1.5 pl-3 border-l border-white/[0.12] text-[11.5px] leading-relaxed text-zinc-400 whitespace-pre-wrap max-h-48 overflow-y-auto">
                            {msg.thoughts}
                          </div>
                        )}
                      </div>
                    )}

                    <FormattedAiMessage content={msg.content} />

                    {msg.isStopped && (
                      <div className="mt-2 text-[11px] text-zinc-500">
                        {msg.statusNote || 'Đã dừng phản hồi'}
                      </div>
                    )}

                    {/* Nguồn tham khảo từ Google Search Grounding (chỉ URL thật từ Gemini) */}
                    {msg.sources && msg.sources.length > 0 && (
                      <div data-testid="ai-sources-list" className="mt-3 pt-2.5 border-t border-white/[0.06] space-y-1.5">
                        <div className="flex items-center gap-1 text-[10.5px] font-medium text-zinc-400">
                          <Globe size={10} className="shrink-0" />
                          <span>Nguồn tham khảo ({msg.sources.length})</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.sources.map((src) => (
                            <a
                              key={src.url}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.11] text-[10.5px] text-zinc-300 hover:text-white transition truncate"
                              title={src.url}
                            >
                              <span className="truncate max-w-[180px]">{src.title}</span>
                              <ExternalLink size={9} className="shrink-0 opacity-60" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Nút Viết Tiếp... Nếu chạm trần Tokens */}
                    {msg.isTruncated && (
                      <div className="pt-2.5 mt-2.5 border-t border-white/[0.06]">
                        <button
                          type="button"
                          data-testid="ai-continue-btn"
                          onClick={continueGenerating}
                          disabled={isLoading}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100 text-[11.5px] font-medium transition cursor-pointer"
                        >
                          <Play size={11} className="stroke-[1.5]" />
                          Viết tiếp
                        </button>
                      </div>
                    )}

                    {/* Chân phản hồi AI: tách dòng nút hành động và minh bạch pháp lý để không bó chữ */}
                    <div className="flex flex-col gap-1.5 pt-2.5 mt-2.5 border-t border-white/[0.06] text-[11px] text-zinc-400">
                      <div className="flex flex-wrap items-center gap-1">
                        {/* Nút Sao chép */}
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.content)}
                          className="flex items-center gap-1 px-2 py-0.5 -ml-2 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] transition cursor-pointer whitespace-nowrap shrink-0"
                          title="Sao chép câu trả lời"
                          aria-label="Sao chép vào bộ nhớ tạm"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check size={11} className="text-zinc-200 shrink-0" />
                              <span className="text-[10.5px] text-zinc-200">Đã chép</span>
                            </>
                          ) : (
                            <>
                              <Copy size={11} className="shrink-0" />
                              <span className="text-[10.5px]">Sao chép</span>
                            </>
                          )}
                        </button>

                        {/* Nút Chèn vào Ghi chú */}
                        <button
                          type="button"
                          data-testid="ai-insert-note-btn"
                          onClick={() => handleInsertToNote(msg.content, msg.id)}
                          className="flex items-center gap-1 px-2 py-0.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] transition cursor-pointer whitespace-nowrap shrink-0"
                          title="Chèn nội dung giải đáp này vào ghi chú đang mở"
                        >
                          {insertedNoteId === msg.id ? (
                            <>
                              <Check size={11} className="text-zinc-200 shrink-0" />
                              <span className="text-[10.5px] text-zinc-200">Đã chèn</span>
                            </>
                          ) : (
                            <span className="text-[10.5px] flex items-center gap-1">
                              <Pin size={10} className="stroke-[1.5] shrink-0" />
                              Chèn vào ghi chú
                            </span>
                          )}
                        </button>
                      </div>

                      {/* Nhãn minh bạch AI gọn (chi tiết pháp lý đặt ở /terms) */}
                      {msg.role === 'assistant' && (
                        <div className="flex items-center gap-x-1.5 gap-y-0.5 text-[10px] text-zinc-500 font-sans flex-wrap">
                          <span>Nội dung do AI tạo</span>
                          {msg.modelUsed && (
                            <>
                              <span>·</span>
                              <span className="font-mono text-[9.5px] text-zinc-500">{msg.modelUsed}</span>
                            </>
                          )}
                          {msg.grounded && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-0.5 text-zinc-400">
                                <Globe size={9} />
                                Web
                              </span>
                            </>
                          )}
                          {typeof msg.creditsUsed === 'number' && msg.creditsUsed > 0 && (
                            <>
                              <span>·</span>
                              <span>-{msg.creditsUsed}⚡</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {/* Loading fallback nếu isLoading mà chưa có assistant message trong danh sách */}
        {isLoading && messages[messages.length - 1]?.role !== 'assistant' && (
          <div className="flex items-center gap-2 text-[12.5px] text-zinc-300 py-1" data-testid="ai-thinking-indicator">
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-200 animate-pulse shrink-0" />
            <span className="font-medium">{getThinkingLabel()}</span>
            {elapsedSeconds > 0 && (
              <span className="font-mono text-[11px] text-zinc-500 tabular-nums">{formatElapsed(elapsedSeconds)}</span>
            )}
          </div>
        )}

        {/* Error Alert (chỉ hiện cho lỗi trước khi gửi như hết credits — tránh nhân đôi với thẻ lỗi trong luồng chat) */}
        {error && !hasInlineErrorCard && (
          <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p>{error}</p>
              {!isOwner && aiCreditsBalance <= 0 && (
                <button
                  type="button"
                  data-testid="ai-error-billing-link"
                  onClick={() => openTopupModal()}
                  className="font-bold underline text-zinc-300 hover:text-zinc-200 cursor-pointer block text-[11px]"
                >
                  Nạp thêm AI credits ngay chỉ từ 19.000đ →
                </button>
              )}
            </div>
          </div>
        )}

        {/* Inline Confirmation Card khi có yêu cầu tốn nhiều credits */}
        {pendingConfirmation && (
          <div
            data-testid="ai-confirmation-box"
            className="p-3.5 rounded-2xl bg-gradient-to-r from-zinc-700/10 to-zinc-700/10 border border-zinc-500/30 text-xs shadow-lg space-y-2.5 animate-in fade-in"
          >
            <div className="flex items-start gap-2">
              <Zap size={15} className="text-zinc-300 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-zinc-100">
                  Xác nhận thực hiện yêu cầu chuyên sâu
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  Yêu cầu này cần <span className="font-bold text-zinc-200">-{pendingConfirmation.cost} Credits</span>. Bạn có muốn tiếp tục không?
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="ai-confirm-action-btn"
                onClick={() => {
                  const { prompt, actionType } = pendingConfirmation;
                  setPendingConfirmation(null);
                  executeSendMessage(prompt, actionType);
                }}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-bold text-xs flex items-center gap-1.5 transition active:scale-95 cursor-pointer shadow-sm"
              >
                <Zap size={12} className="stroke-[1.5] text-zinc-950" />
                <span>Xác nhận thực hiện (-{pendingConfirmation.cost} Credits)</span>
              </button>
              <button
                type="button"
                data-testid="ai-cancel-action-btn"
                onClick={() => setPendingConfirmation(null)}
                className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs transition cursor-pointer"
              >
                Để sau
              </button>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* 4. Khung Nhập Liệu hòa chung nền kính mờ (bỏ dải đáy đen đặc nặng nề) */}
      <div className={`relative z-10 p-3 pt-2.5 pb-[calc(1rem+max(env(safe-area-inset-bottom,0px),var(--sab-native,0px)))] shrink-0 ${
        isEcoMode
          ? 'bg-[#13161d] border-t border-white/[0.06]'
          : 'bg-gradient-to-t from-black/25 via-black/10 to-transparent border-t border-white/[0.06]'
      }`}>
        {/* Multi-file Attachment Preview Chips (tối đa 3 tệp) */}
        {attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5" data-testid="ai-attachment-preview-list">
            {attachments.map((att, idx) => (
              <div
                key={`${att.fileName}-${idx}`}
                className="flex items-center gap-2 rounded-xl bg-white/[0.06] border border-white/10 pl-1.5 pr-1 py-1 text-xs text-zinc-200 max-w-full"
              >
                {att.previewDataUrl ? (
                  <img
                    src={att.previewDataUrl}
                    alt={att.fileName}
                    className="w-7 h-7 rounded-lg object-cover shrink-0 border border-white/10"
                  />
                ) : (
                  <span className="w-7 h-7 rounded-lg bg-white/[0.08] flex items-center justify-center shrink-0">
                    <FileCheck size={13} className="text-zinc-300" />
                  </span>
                )}
                <div className="min-w-0">
                  <div className="font-medium truncate max-w-[160px] text-[11px]">{att.fileName}</div>
                  <div className="text-[9.5px] text-zinc-400">
                    {att.extractedChars
                      ? `${att.kind?.toUpperCase() || 'DOC'} · ${att.extractedChars.toLocaleString('vi-VN')} ký tự`
                      : `${att.kind === 'image' ? 'Ảnh đã nén' : 'PDF'} · ${(att.fileSize / 1024).toFixed(0)} KB`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveFile(idx)}
                  className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
                  title="Xóa file đính kèm"
                  aria-label="Xóa file đính kèm"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
            {isProcessingFile && (
              <span className="inline-flex items-center px-2 py-1 text-[10px] text-zinc-400">Đang xử lý tệp...</span>
            )}
          </div>
        )}

        {fileError && (
          <div className="mb-2 text-[11px] text-rose-400 px-1">
            <UiSymbol name="⚠️" /> {fileError}
          </div>
        )}

        {/* Thinking Depth + Web Grounding Bar (Apple monochrome micro-controls) */}
        <div className="flex items-center justify-between gap-2 mb-2 px-0.5">
          <div
            role="group"
            aria-label="Mức độ tư duy AI"
            className="inline-flex items-center p-0.5 rounded-full bg-white/[0.06] gap-0.5"
          >
            {(
              [
                { id: 'fast', label: 'Nhanh' },
                { id: 'balanced', label: 'Chuẩn' },
                { id: 'deep', label: 'Sâu' }
              ] as Array<{ id: AiThinkingMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`ai-thinking-${opt.id}`}
                aria-pressed={thinkingMode === opt.id}
                onClick={() => setThinkingMode(opt.id)}
                className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-medium transition cursor-pointer ${
                  thinkingMode === opt.id
                    ? 'bg-white/[0.16] text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="ai-grounding-toggle"
            aria-pressed={useGrounding}
            onClick={() => setUseGrounding(!useGrounding)}
            title="Tìm kiếm nguồn tham khảo Web trực tiếp (Google Search Grounding)"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-medium transition cursor-pointer ${
              useGrounding
                ? 'bg-white/[0.16] text-white shadow-sm'
                : 'bg-white/[0.05] text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Globe size={11} className="shrink-0" />
            <span>Nguồn Web</span>
          </button>
        </div>

        {/* Input ẩn để chọn file (đã bỏ .doc cũ không hỗ trợ, thêm .md/.csv/.json/code) */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".docx,.pdf,.jpg,.jpeg,.png,.webp,.gif,.txt,.md,.csv,.json,.js,.ts,.tsx,.py,.html,.css,.sql,.xml,text/*"
          className="hidden"
          onChange={handleFileSelect}
        />

        {/* Nút Dừng khi AI đang suy nghĩ hoặc stream (thay vì nút Gửi) */}
        {(isStreaming || isLoading) && (
          <div className="flex justify-center mb-2">
            <button
              type="button"
              data-testid="ai-stop-streaming-btn"
              onClick={() => abortActiveStream()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-zinc-200 text-[11.5px] font-medium active:scale-95 transition cursor-pointer"
            >
              <Square size={10} className="fill-current" />
              <span>Dừng tạo câu trả lời</span>
            </button>
          </div>
        )}

        {/* Form Nhập Liệu Kính Lỏng Hợp Nhất (Liquid Glass Unified Capsule) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isOwner && aiCreditsBalance < 1) {
              openTopupModal();
              return;
            }
            handleSend('chat');
          }}
          className="w-full flex items-center gap-2 bg-white/[0.07] hover:bg-white/[0.09] focus-within:bg-white/[0.10] border border-white/[0.08] focus-within:ring-1 focus-within:ring-white/30 focus-within:border-white/25 rounded-2xl px-3 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition-all duration-200"
        >
          {/* Nút Ghim Đính Kèm File */}
          <button
            type="button"
            data-testid="ai-attach-file-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoading || isProcessingFile}
            title="Đính kèm tài liệu (ảnh, PDF, DOCX, TXT/MD/code — tối đa 3 tệp)"
            aria-label="Đính kèm đề cương / tài liệu ôn tập"
            className={`w-7 h-7 rounded-xl flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer ${
              hasSelectedFile
                ? 'bg-white/[0.14] text-white'
                : 'text-zinc-400 hover:text-white hover:bg-white/10'
            }`}
          >
            <Paperclip size={15} />
          </button>

          {/* Ô Nhập Câu Hỏi Liền Mạch Tự Dãn Nở Đa Dòng (Shift+Enter để xuống dòng, Ctrl+V dán ảnh) */}
          <textarea
            ref={inputRef}
            rows={1}
            data-testid="ai-prompt-input"
            aria-label="Câu hỏi cho trợ lý AI"
            enterKeyHint="send"
            value={inputPrompt}
            onChange={(e) => setInputPrompt(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={
              !isOwner && aiCreditsBalance < 1
                ? 'Hết AI Credits. Bấm để nạp thêm...'
                : hasSelectedFile
                ? `Hỏi về ${attachments.length} tệp đính kèm... (Shift+Enter xuống dòng)`
                : 'Hỏi bài, dán ảnh, kéo thả tệp... (Shift+Enter xuống dòng)'
            }
            className="no-focus-ring flex-1 bg-transparent border-0 outline-none focus:outline-none focus:ring-0 text-xs md:text-sm text-zinc-100 placeholder-zinc-400 py-1.5 px-1 leading-relaxed resize-none max-h-36 overflow-y-auto scrollbar-none"
          />

          {/* Nút Gửi Máy Bay Giấy Thông Minh */}
          <button
            type="submit"
            data-testid="ai-submit-btn"
            disabled={(!inputPrompt.trim() && !hasSelectedFile) || isLoading || isProcessingFile}
            title="Gửi câu hỏi (Enter)"
            aria-label="Gửi câu hỏi"
            className={`w-7 h-7 rounded-xl flex items-center justify-center transition-all duration-150 active:scale-95 shrink-0 ${
              (inputPrompt.trim() || hasSelectedFile) && !isLoading && !isProcessingFile
                ? 'bg-white text-zinc-950 font-bold hover:bg-zinc-200 shadow-md cursor-pointer'
                : 'text-zinc-400 bg-transparent cursor-not-allowed'
            }`}
          >
            <Send size={13} className="transform translate-x-px -translate-y-px" />
          </button>
        </form>

        {/* Chân Trang: trạng thái thật thay vì chấm xám giả "Phản hồi tức thì" */}
        <div className="space-y-1 mt-2 px-1">
          <div className="flex items-center justify-between text-[10.5px] font-mono text-zinc-500">
            <span className="flex items-center gap-1">
              {isOwner ? 'Founder · ∞' : <>1 <Zap size={10} className="stroke-[1.5] text-zinc-500" /> / lượt</>}
            </span>
            <span className="flex items-center gap-1.5 text-zinc-400 font-sans text-[10.5px]">
              {!isOnline
                ? 'Ngoại tuyến'
                : isLoading || isStreaming
                ? `${getThinkingLabel()} · ${formatElapsed(elapsedSeconds)}`
                : 'Sẵn sàng'}
            </span>
          </div>
          <p className="text-[9.5px] text-zinc-500 text-center font-sans">
            AI có thể sai sót, hãy đối chiếu tài liệu gốc.
          </p>
        </div>
      </div>
    </div>
    </>
  );
};

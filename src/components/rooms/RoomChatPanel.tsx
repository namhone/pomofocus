import React from 'react';
import { X, Send } from 'lucide-react';
import { UiSymbol } from '../common/UiSymbol';

export interface RoomChatMessage {
  id?: string;
  clientMessageId?: string;
  senderId?: string;
  sender: string;
  time: string;
  text: string;
}

export interface RoomChatPanelProps {
  isHidden: boolean;
  isChatOpen: boolean;
  messages: RoomChatMessage[];
  participantId: string;
  participantName: string;
  userDisplayName?: string | null;
  inputMsg: string;
  setInputMsg: (val: string) => void;
  chatMessagesContainerRef: React.RefObject<HTMLDivElement>;
  onChatScroll: () => void;
  onTriggerReaction: (emoji: string) => void;
  onCloseChat: () => void;
  onSendMessage: (e: React.FormEvent) => void;
}

export const RoomChatPanel: React.FC<RoomChatPanelProps> = ({
  isHidden,
  isChatOpen,
  messages,
  participantId,
  participantName,
  userDisplayName,
  inputMsg,
  setInputMsg,
  chatMessagesContainerRef,
  onChatScroll,
  onTriggerReaction,
  onCloseChat,
  onSendMessage
}) => {
  if (isHidden) return null;

  return (
    <aside
      data-testid="mobile-chat-bottom-sheet"
      className={`w-full md:w-[296px] lg:w-[312px] xl:w-[340px] border-l border-white/[0.08] bg-zinc-950 flex-col fixed md:relative right-0 top-0 bottom-0 z-50 md:z-20 h-full overflow-hidden shadow-2xl transition-all duration-300 shrink-0 ${
        isChatOpen ? 'flex' : 'hidden'
      }`}
      style={{
        paddingTop: 'max(0px, env(safe-area-inset-top, 0px))',
      }}
    >
      {/* 1. Header cố định — gọn thoáng, chỉ giữ tiêu đề, số tin và nút đóng */}
      <div className="h-12 shrink-0 border-b border-white/[0.08] px-3.5 flex items-center justify-between bg-zinc-900/40">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-xs text-zinc-100 tracking-wide truncate">Trò chuyện nhóm</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.08] text-zinc-300 font-mono shrink-0">
            {messages.length}
          </span>
        </div>
        <button
          type="button"
          data-testid="btn-close-mobile-chat"
          onClick={onCloseChat}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition cursor-pointer shrink-0"
          title="Đóng trò chuyện"
          aria-label="Đóng trò chuyện"
        >
          <X size={15} />
        </button>
      </div>

      {/* 2. Danh sách tin nhắn */}
      <div
        ref={chatMessagesContainerRef}
        onScroll={onChatScroll}
        className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-xs overscroll-contain"
      >
        {messages.map((m, i) => {
          const isMe = m.senderId
            ? m.senderId === participantId
            : m.sender === participantName || m.sender === userDisplayName || m.sender === 'Bạn';
          return (
            <div key={m.id || m.clientMessageId || `${m.sender}_${i}`} className={`flex flex-col gap-0.5 ${isMe ? 'items-end' : 'items-start'}`}>
              <div className="flex items-center gap-2 text-[10px] text-zinc-400 px-1">
                <span className={`font-medium ${isMe ? 'text-zinc-400' : 'text-zinc-300'}`}>{m.sender}</span>
                <span>{m.time}</span>
              </div>
              <div
                className={`max-w-[85%] p-2.5 break-words text-xs leading-relaxed ${
                  isMe
                    ? 'bg-zinc-800 text-white rounded-2xl rounded-tr-sm border border-zinc-700/60'
                    : 'bg-zinc-900 border border-zinc-800 text-zinc-200 rounded-2xl rounded-tl-sm'
                }`}
              >
                {m.text}
              </div>
            </div>
          );
        })}
      </div>

      {/* 3. Thanh phản ứng nhanh gọn & Footer ô nhập cố định ở đáy */}
      <div
        className="shrink-0 border-t border-white/[0.08] bg-zinc-950"
        style={{
          paddingBottom: 'calc(12px + max(env(safe-area-inset-bottom, 0px), var(--sab-native, 0px)))',
        }}
      >
        <div className="px-3 pt-2 pb-1 flex items-center justify-between gap-1">
          {['🔥', '☕', '📚', '👏', '❤️'].map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onTriggerReaction(emoji)}
              className="flex-1 py-1 rounded-lg hover:bg-white/[0.06] text-xs transition active:scale-110 cursor-pointer flex items-center justify-center"
              title="Thả cảm xúc nhanh"
            >
              <UiSymbol name={emoji} />
            </button>
          ))}
        </div>
        <form onSubmit={onSendMessage} className="px-3 pt-1 flex gap-2">
          <input
            type="text"
            value={inputMsg}
            onChange={(e) => setInputMsg(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && Boolean(e.nativeEvent?.isComposing || (e as any).isComposing)) {
                e.preventDefault();
              }
            }}
            enterKeyHint="send"
            placeholder="Nhắn tin trong phòng..."
            className="flex-1 min-w-0 rounded-xl bg-zinc-900 border border-white/[0.08] px-3 py-2 text-xs text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-zinc-500 transition"
          />
          <button
            type="submit"
            className="p-2 rounded-xl bg-white hover:bg-zinc-200 text-black font-semibold transition cursor-pointer shrink-0 flex items-center justify-center min-w-[36px]"
            title="Gửi tin nhắn"
          >
            <Send size={14} />
          </button>
        </form>
      </div>
    </aside>
  );
};

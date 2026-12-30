import React from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Monitor,
  MonitorOff,
  Hand,
  Smile,
  MessageSquare,
  Sparkles,
  Zap,
  Settings,
  Music,
  X,
  Disc,
  Square
} from 'lucide-react';
import { UiSymbol } from '../common/UiSymbol';

export interface RoomControlBarProps {
  activeTab: 'grid' | 'whiteboard';
  isWhiteboardFullscreen: boolean;
  canManage: boolean;
  allowMic: boolean;
  allowScreenShare: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
  isScreenSharing: boolean;
  isHandRaised: boolean;
  isReactionsMenuOpen: boolean;
  isChatOpen: boolean;
  hasUnreadChat: boolean;
  messagesCount: number;
  isYouTubeWidgetOpen: boolean;
  isRecording?: boolean;
  recordingDurationLabel?: string;
  onToggleRecord?: () => void;
  onMicClick: () => void;
  onCameraClick: () => void;
  onScreenShareClick: () => void;
  onHandRaiseClick: () => void;
  onToggleReactionsMenu: () => void;
  onTriggerReaction: (emoji: string) => void;
  onToggleChat: () => void;
  onToggleAi: () => void;
  onOpenSettings: () => void;
  onToggleYouTube: () => void;
  onLeaveRoom: () => void;
}

export const RoomControlBar: React.FC<RoomControlBarProps> = ({
  activeTab,
  isWhiteboardFullscreen,
  canManage,
  allowMic,
  allowScreenShare,
  micEnabled,
  cameraEnabled,
  isScreenSharing,
  isHandRaised,
  isReactionsMenuOpen,
  isChatOpen,
  hasUnreadChat,
  messagesCount,
  isYouTubeWidgetOpen,
  isRecording = false,
  recordingDurationLabel,
  onToggleRecord,
  onMicClick,
  onCameraClick,
  onScreenShareClick,
  onHandRaiseClick,
  onToggleReactionsMenu,
  onTriggerReaction,
  onToggleChat,
  onToggleAi,
  onOpenSettings,
  onToggleYouTube,
  onLeaveRoom
}) => {
  if (activeTab === 'whiteboard' && isWhiteboardFullscreen) {
    return null;
  }

  return (
    <div
      id="room-compact"
      data-testid="room-compact"
      className={
        activeTab === 'whiteboard'
          ? 'fixed bottom-3 left-1/2 -translate-x-1/2 md:absolute md:bottom-4 z-40 pointer-events-auto w-auto max-w-[calc(100%-24px)] flex items-center justify-center'
          : 'fixed bottom-0 inset-x-0 z-40 bg-neutral-950/95 backdrop-blur-xl border-t border-white/10 px-2 py-1.5 landscape:py-0.5 pl-safe pr-safe md:relative md:inset-auto md:bg-transparent md:border-none md:px-4 md:py-3 md:shrink-0 flex items-center justify-center box-border'
      }
      style={
        activeTab === 'whiteboard'
          ? undefined
          : {
              boxSizing: 'border-box',
              paddingBottom: 'calc(12px + max(env(safe-area-inset-bottom, 0px), var(--sab-native, 0px)))',
            }
      }
    >
      <div className="flex items-center justify-around sm:justify-between gap-1 sm:gap-1.5 p-1.5 sm:p-2 landscape:p-1 rounded-2xl bg-zinc-950/90 border border-white/[0.10] backdrop-blur-xl shadow-[0_12px_36px_rgba(0,0,0,0.55)] w-full max-w-lg md:w-auto relative">
        {/* Micro */}
        <button
          type="button"
          data-testid="btn-room-mic"
          disabled={!canManage && !allowMic}
          onClick={onMicClick}
          className={`min-w-[44px] min-h-[44px] h-11 md:w-11 md:h-11 rounded-xl transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] active:opacity-90 cursor-pointer flex items-center justify-center shrink-0 ${
            !canManage && !allowMic
              ? 'bg-neutral-800 text-zinc-400 cursor-not-allowed opacity-60'
              : micEnabled
              ? 'bg-white/10 hover:bg-white/20 text-white'
              : 'bg-rose-500 text-white'
          }`}
          title={
            !canManage && !allowMic
              ? 'Chủ phòng đã tắt tính năng này'
              : micEnabled
              ? 'Tắt Micro'
              : 'Bật Micro'
          }
        >
          {micEnabled ? <Mic size={18} /> : <MicOff size={18} />}
        </button>

        {/* Camera */}
        <button
          type="button"
          data-testid="btn-room-camera"
          onClick={onCameraClick}
          className={`min-w-[44px] min-h-[44px] h-11 md:w-11 md:h-11 rounded-xl transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] active:opacity-90 cursor-pointer flex items-center justify-center shrink-0 ${
            cameraEnabled ? 'bg-white/10 hover:bg-white/20 text-white' : 'bg-rose-500 text-white'
          }`}
          title={cameraEnabled ? 'Tắt Camera' : 'Bật Camera'}
        >
          {cameraEnabled ? <Video size={18} /> : <VideoOff size={18} />}
        </button>

        {/* Chia sẻ màn hình */}
        <button
          type="button"
          data-testid="btn-room-screen"
          disabled={!canManage && !allowScreenShare}
          onClick={onScreenShareClick}
          className={`hidden sm:flex min-w-[44px] min-h-[44px] h-11 md:w-11 md:h-11 rounded-xl transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] active:opacity-90 cursor-pointer items-center justify-center shrink-0 ${
            !canManage && !allowScreenShare
              ? 'bg-neutral-800 text-zinc-400 cursor-not-allowed opacity-60'
              : isScreenSharing
              ? 'bg-zinc-700 text-white font-bold'
              : 'bg-white/10 hover:bg-white/20 text-white'
          }`}
          title={
            !canManage && !allowScreenShare
              ? 'Chủ phòng đã tắt tính năng này'
              : isScreenSharing
              ? 'Dừng chia sẻ màn hình'
              : 'Chia sẻ màn hình'
          }
        >
          {isScreenSharing ? <MonitorOff size={18} /> : <Monitor size={18} />}
        </button>

        {/* Giơ tay phát biểu */}
        <button
          type="button"
          data-testid="btn-room-hand"
          onClick={onHandRaiseClick}
          className={`min-w-[44px] min-h-[44px] h-11 md:w-11 md:h-11 rounded-xl transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] active:opacity-90 cursor-pointer flex items-center justify-center shrink-0 ${
            isHandRaised ? 'bg-zinc-700 text-white font-bold shadow-lg' : 'bg-white/10 hover:bg-white/20 text-white'
          }`}
          title={isHandRaised ? 'Hạ tay xuống' : 'Giơ tay phát biểu'}
          aria-label="Giơ tay phát biểu"
        >
          <Hand size={18} />
        </button>

        {/* Reactions */}
        <div className="relative hidden sm:flex min-w-[44px] min-h-[44px] h-11 md:w-11 md:h-11 items-center justify-center shrink-0">
          <button
            type="button"
            data-testid="btn-room-reactions"
            onClick={onToggleReactionsMenu}
            className="w-full h-full rounded-xl bg-white/10 hover:bg-white/20 text-white transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] active:opacity-90 cursor-pointer flex items-center justify-center"
            title="Thả cảm xúc"
          >
            <Smile size={18} />
          </button>
          {isReactionsMenuOpen && (
            <div className="absolute bottom-full mb-3 left-1/2 -translate-x-1/2 p-2 rounded-2xl bg-neutral-900 border border-white/15 shadow-2xl flex items-center gap-1.5 z-50">
              {['🔥', '☕', '📚', '👏', '❤️'].map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onTriggerReaction(emoji)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-lg transition active:scale-125 cursor-pointer"
                >
                  <UiSymbol name={emoji} />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Chat Button Toggle (Hoạt động trên cả Mobile lẫn Desktop) */}
        <button
          type="button"
          data-testid="btn-room-chat"
          onClick={onToggleChat}
          className={`min-w-[44px] min-h-[44px] h-11 md:w-11 md:h-11 rounded-xl transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] active:opacity-90 cursor-pointer relative flex items-center justify-center shrink-0 ${
            isChatOpen ? 'bg-white text-zinc-950 font-bold shadow-lg' : 'bg-white/10 hover:bg-white/20 text-white'
          }`}
          title={isChatOpen ? 'Ẩn trò chuyện phòng học' : 'Mở trò chuyện phòng học'}
          aria-label="Trò chuyện phòng học"
        >
          <MessageSquare size={18} />
          {hasUnreadChat && !isChatOpen && (
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-zinc-950 animate-pulse" />
          )}
          {messagesCount > 0 && !hasUnreadChat && !isChatOpen && (
            <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-zinc-700 text-zinc-200 text-[9px] font-mono flex items-center justify-center">
              {messagesCount > 99 ? '99+' : messagesCount}
            </span>
          )}
        </button>

        {/* Nút Ghi âm phiên học (MediaRecorder cục bộ, minh bạch trạng thái cho cả phòng) */}
        {onToggleRecord && (
          <button
            type="button"
            data-testid="btn-room-record"
            onClick={onToggleRecord}
            className={`min-w-[44px] min-h-[44px] h-11 ${isRecording ? 'px-2.5 gap-1.5 w-auto' : 'md:w-11 md:h-11'} rounded-xl transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] cursor-pointer flex items-center justify-center shrink-0 ${
              isRecording
                ? 'bg-rose-500/20 border border-rose-400/50 text-rose-200 hover:bg-rose-500/30 font-semibold'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title={isRecording ? 'Dừng ghi âm và lưu về máy' : 'Ghi âm buổi học (lưu trực tiếp về máy)'}
            aria-label={isRecording ? 'Dừng ghi âm' : 'Bắt đầu ghi âm'}
          >
            {isRecording ? (
              <>
                <Square size={13} className="fill-rose-400 text-rose-400 shrink-0" />
                {recordingDurationLabel && (
                  <span className="hidden sm:inline font-mono text-[11px] tabular-nums">{recordingDurationLabel}</span>
                )}
              </>
            ) : (
              <Disc size={18} />
            )}
          </button>
        )}

        {/* AI Study Companion Trigger */}
        <button
          type="button"
          data-testid="btn-room-ai"
          onClick={onToggleAi}
          className="hidden md:flex flex-1 min-w-0 max-w-[48px] h-11 md:w-11 md:h-11 md:flex-initial rounded-xl bg-zinc-700/20 hover:bg-zinc-700/30 text-zinc-300 border border-zinc-500/40 transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] cursor-pointer items-center justify-center shrink-0 relative"
          title="Mở trợ lý AI companion"
          aria-label="Mở trợ lý AI companion"
        >
          <Sparkles size={18} />
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 px-0.5 items-center justify-center rounded-full bg-white text-zinc-950 ring-2 ring-zinc-950 shadow-xs">
            <Zap size={9} strokeWidth={2.5} className="text-zinc-950 fill-zinc-950" />
          </span>
        </button>

        {/* Settings Modal Button */}
        <button
          type="button"
          data-testid="btn-room-settings"
          onClick={onOpenSettings}
          className="min-w-[44px] min-h-[44px] h-11 md:w-11 md:h-11 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] active:opacity-90 cursor-pointer flex items-center justify-center shrink-0"
          title="Cài đặt camera & micro"
        >
          <Settings size={18} />
        </button>

        {/* YouTube Study Beats Button */}
        <button
          type="button"
          data-testid="btn-room-youtube"
          onClick={onToggleYouTube}
          className={`hidden md:flex flex-1 min-w-0 max-w-[48px] h-11 md:w-11 md:h-11 md:flex-initial rounded-xl transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.97] active:opacity-90 cursor-pointer items-center justify-center shrink-0 ${
            isYouTubeWidgetOpen ? 'bg-rose-500/30 border border-rose-400 text-rose-300' : 'bg-white/10 hover:bg-white/20 text-white'
          }`}
          title="YouTube Lofi beats (phát cùng nhau)"
        >
          <Music size={18} />
        </button>

        {/* Mobile Quick Leave Button */}
        <button
          type="button"
          data-testid="btn-room-leave-mobile"
          onClick={onLeaveRoom}
          className="min-w-[44px] min-h-[44px] h-11 rounded-xl bg-rose-500/20 border border-rose-500/30 text-rose-300 hover:bg-rose-500 hover:text-white transition cursor-pointer md:hidden flex items-center justify-center shrink-0"
          title="Rời phòng học"
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );
};

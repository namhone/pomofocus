import React from 'react';
import { GripHorizontal, Video, ChevronRight, ChevronLeft, Mic, MicOff } from 'lucide-react';
import { WhiteboardView } from '../WhiteboardView';
import { WhiteboardStroke } from '../../types/whiteboard';
import { RoomStreamMedia } from '../common/RoomStreamMedia';

export interface RoomWhiteboardPanelProps {
  roomId: string;
  activeTab: 'grid' | 'whiteboard';
  isWhiteboardFullscreen: boolean;
  wbCameraCoords: { x: number; y: number } | null;
  isDraggingWbCamera: boolean;
  isWhiteboardVideoExpanded: boolean;
  setIsWhiteboardVideoExpanded: (val: boolean) => void;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  participantId: string;
  participantName: string;
  cameraEnabled: boolean;
  micEnabled: boolean;
  speakingMap: Record<string, boolean>;
  attachMainVideo: (node: HTMLVideoElement | null) => void;
  sortedOtherParticipants: Array<{ id: string; name: string; isMicOn?: boolean }>;
  remoteStreams: Record<string, MediaStream>;
  channel: any;
  userRole: 'host' | 'member' | 'guest';
  onDrawerActivity: (isDrawing: boolean, drawerName?: string) => void;
  onToggleFullscreen: () => void;
  canvasStrokes: WhiteboardStroke[];
  onStrokesChange: (strokes: WhiteboardStroke[]) => void;
}

export const RoomWhiteboardPanel: React.FC<RoomWhiteboardPanelProps> = ({
  roomId,
  activeTab,
  isWhiteboardFullscreen,
  wbCameraCoords,
  isDraggingWbCamera,
  isWhiteboardVideoExpanded,
  setIsWhiteboardVideoExpanded,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  participantId,
  participantName,
  cameraEnabled,
  micEnabled,
  speakingMap,
  attachMainVideo,
  sortedOtherParticipants,
  remoteStreams,
  channel,
  userRole,
  onDrawerActivity,
  onToggleFullscreen,
  canvasStrokes,
  onStrokesChange
}) => {
  const isLocalSpeaking = Boolean(speakingMap[participantId] && micEnabled);

  return (
    <div
      className={`w-full h-full overflow-hidden bg-zinc-950 ${
        isWhiteboardFullscreen ? 'fixed inset-0 z-50' : 'absolute inset-0'
      } ${activeTab === 'whiteboard' ? 'block' : 'hidden'}`}
    >
      {/* Floating Mini Video Strip (Đặt dưới thanh toolbar bảng vẽ top-16 để không bao giờ đè nhau) */}
      <div
        data-testid="whiteboard-floating-video-strip"
        style={
          wbCameraCoords
            ? {
                position: 'fixed',
                left: `${wbCameraCoords.x}px`,
                top: `${wbCameraCoords.y}px`,
                zIndex: 35
              }
            : {
                position: 'absolute',
                top: '68px',
                right: '12px',
                zIndex: 25
              }
        }
        className={`flex items-center gap-2 select-none pointer-events-auto p-1.5 rounded-2xl bg-zinc-950/90 backdrop-blur-md border border-zinc-800 shadow-[0_16px_40px_rgba(0,0,0,0.7)] transition-shadow max-w-[calc(100vw-24px)] ${
          isDraggingWbCamera ? 'cursor-grabbing ring-2 ring-zinc-400' : 'cursor-grab'
        }`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <button
          type="button"
          data-testid="btn-toggle-wb-video-strip"
          onClick={() => setIsWhiteboardVideoExpanded(!isWhiteboardVideoExpanded)}
          className="px-2.5 py-1.5 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700/60 text-white text-[11px] font-semibold backdrop-blur-md shadow-lg flex items-center gap-1.5 transition cursor-pointer shrink-0"
          title={isWhiteboardVideoExpanded ? 'Thu nhỏ Camera' : 'Hiện Camera thành viên (Kéo thả để di chuyển)'}
        >
          <GripHorizontal size={13} className="text-zinc-400 shrink-0" />
          <Video size={13} className="text-zinc-300 shrink-0" />
          <span className="font-mono">{sortedOtherParticipants.length + 1}</span>
          {isWhiteboardVideoExpanded ? <ChevronRight size={13} /> : <ChevronLeft size={13} />}
        </button>

        {isWhiteboardVideoExpanded && (
          <div className="flex items-center gap-2 overflow-x-auto max-w-[calc(100vw-110px)] md:max-w-[calc(100vw-460px)] scrollbar-none p-0.5">
            {/* CURRENT USER COMPACT TILE */}
            <div
              className={`relative w-32 h-[76px] sm:w-40 sm:h-24 rounded-xl bg-black/95 overflow-hidden flex flex-col items-center justify-center shrink-0 shadow-2xl transition-all duration-200 ${
                isLocalSpeaking
                  ? 'border-2 border-zinc-400 ring-2 ring-zinc-400 shadow-[0_0_16px_rgba(255,255,255,0.45)]'
                  : 'border border-zinc-500/50'
              }`}
            >
              {cameraEnabled ? (
                <video
                  ref={attachMainVideo}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover transform scale-x-[-1]"
                />
              ) : (
                <div className="flex items-center gap-1 text-neutral-400">
                  <div className="w-8 h-8 rounded-full bg-zinc-700/20 border border-zinc-400 flex items-center justify-center text-xs font-bold text-zinc-300">
                    {participantName.charAt(0).toUpperCase()}
                  </div>
                </div>
              )}
              <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between px-2 py-0.5 rounded-lg bg-black/85 backdrop-blur-xs text-[10px] text-white border border-white/5">
                <span className="truncate max-w-[90px] sm:max-w-[105px] font-semibold" title={`${participantName} (Bạn)`}>
                  {participantName} (Bạn)
                </span>
                <span
                  className={`p-0.5 rounded ${
                    micEnabled
                      ? isLocalSpeaking
                        ? 'text-zinc-300 animate-pulse'
                        : 'text-zinc-300'
                      : 'text-rose-400'
                  }`}
                >
                  {micEnabled ? <Mic size={10} /> : <MicOff size={10} />}
                </span>
              </div>
            </div>

            {/* REMOTE PARTICIPANTS COMPACT TILES */}
            {sortedOtherParticipants.map((peer) => {
              const stream = remoteStreams[peer.id];
              const hasVideoTrack = Boolean(
                stream &&
                stream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live')
              );
              const isPeerSpeaking = Boolean(speakingMap[peer.id] && peer.isMicOn !== false);

              return (
                <div
                  key={`strip-${peer.id}`}
                  className={`relative w-32 h-[76px] sm:w-40 sm:h-24 rounded-xl bg-black/95 overflow-hidden flex flex-col items-center justify-center shrink-0 shadow-2xl transition-all duration-200 ${
                    isPeerSpeaking
                      ? 'border-2 border-zinc-400 ring-2 ring-zinc-400 shadow-[0_0_16px_rgba(255,255,255,0.45)]'
                      : 'border border-zinc-700/60'
                  }`}
                >
                  {hasVideoTrack ? (
                    <RoomStreamMedia kind="video" stream={stream} className="w-full h-full object-cover" />
                  ) : (
                    <div className="flex items-center gap-1 text-neutral-400">
                      <div className="w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-xs font-bold text-zinc-200">
                        {(peer.name || 'K').charAt(0).toUpperCase()}
                      </div>
                    </div>
                  )}

                  {stream && <RoomStreamMedia kind="audio" stream={stream} />}

                  <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between px-2 py-0.5 rounded-lg bg-black/85 backdrop-blur-xs text-[10px] text-white border border-white/5">
                    <span className="truncate max-w-[90px] sm:max-w-[105px] font-semibold" title={peer.name}>
                      {peer.name}
                    </span>
                    <span
                      className={`p-0.5 rounded ${
                        peer.isMicOn !== false
                          ? isPeerSpeaking
                            ? 'text-zinc-300 animate-pulse'
                            : 'text-zinc-300'
                          : 'text-rose-400'
                      }`}
                    >
                      {peer.isMicOn !== false ? <Mic size={10} /> : <MicOff size={10} />}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Whiteboard Canvas */}
      <div className="w-full h-full overflow-hidden relative">
        <WhiteboardView
          roomId={roomId}
          currentUserId={participantId}
          currentUserName={participantName}
          channel={channel}
          isHost={userRole === 'host'}
          onDrawerActivity={onDrawerActivity}
          isFullscreen={isWhiteboardFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          initialStrokes={canvasStrokes}
          onStrokesChange={onStrokesChange}
          isVisible={activeTab === 'whiteboard'}
        />
      </div>
    </div>
  );
};

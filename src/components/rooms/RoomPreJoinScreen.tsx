import React from 'react';
import {
  ArrowLeft,
  Crown,
  Sparkles,
  UserCheck,
  Radio,
  Check,
  Copy,
  VideoOff,
  Mic,
  MicOff,
  Video,
  Settings,
  Sliders,
  X
} from 'lucide-react';
import { UiSymbol } from '../common/UiSymbol';
import { UserAvatar } from '../common/UserAvatar';
import { isLadyBoss } from '../../config/roles';
import {
  VIDEO_QUALITY_PROFILES,
  VideoQualityLevel
} from '../../services/WebRTCConnectionManager';

export interface RoomPreJoinScreenProps {
  roomId: string;
  user: any;
  userRole: 'host' | 'member' | 'guest';
  copiedCode: boolean;
  cameraEnabled: boolean;
  micEnabled: boolean;
  micLevel: number;
  mediaError: string | null;
  participantName: string;
  setParticipantName: (val: string) => void;
  attachPreJoinVideo: (node: HTMLVideoElement | null) => void;
  onNavigateLobby: () => void;
  onCopyRoomId: () => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onOpenSettings: () => void;
  onJoinConfirm: () => void;
  isDeviceModalOpen: boolean;
  setIsDeviceModalOpen: (open: boolean) => void;
  audioDevices: MediaDeviceInfo[];
  videoDevices: MediaDeviceInfo[];
  selectedAudioDevice: string;
  setSelectedAudioDevice: (id: string) => void;
  selectedVideoDevice: string;
  setSelectedVideoDevice: (id: string) => void;
  videoQuality: VideoQualityLevel;
  setVideoQuality: (lvl: VideoQualityLevel) => void;
  onApplyBitrate: (bitrateKbps: number) => void;
  noiseSuppression: boolean;
  setNoiseSuppression: (val: boolean) => void;
  echoCancellation: boolean;
  setEchoCancellation: (val: boolean) => void;
}

export const RoomPreJoinScreen: React.FC<RoomPreJoinScreenProps> = ({
  roomId,
  user,
  userRole,
  copiedCode,
  cameraEnabled,
  micEnabled,
  micLevel,
  mediaError,
  participantName,
  setParticipantName,
  attachPreJoinVideo,
  onNavigateLobby,
  onCopyRoomId,
  onToggleMic,
  onToggleCamera,
  onOpenSettings,
  onJoinConfirm,
  isDeviceModalOpen,
  setIsDeviceModalOpen,
  audioDevices,
  videoDevices,
  selectedAudioDevice,
  setSelectedAudioDevice,
  selectedVideoDevice,
  setSelectedVideoDevice,
  videoQuality,
  setVideoQuality,
  onApplyBitrate,
  noiseSuppression,
  setNoiseSuppression,
  echoCancellation,
  setEchoCancellation
}) => {
  return (
    <div className="min-h-screen w-full flex items-center justify-center p-3 sm:p-4 bg-zinc-950 text-white select-none overflow-y-auto">
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-3xl border border-zinc-800 bg-zinc-900/90 p-5 sm:p-8 shadow-2xl backdrop-blur-2xl">
        {/* Header Prejoin */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <button
            type="button"
            data-testid="btn-prejoin-back"
            onClick={onNavigateLobby}
            className="flex items-center gap-1.5 text-xs text-neutral-400 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft size={14} className="shrink-0" />
            <span className="hidden sm:inline">Sảnh phòng</span>
            <span className="sm:hidden">Sảnh</span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Badge vai trò */}
            {isLadyBoss(user?.email) ? (
              <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-bold shadow-sm whitespace-nowrap shrink-0">
                <UiSymbol name="👑" /> Nóc nhà Pro
              </span>
            ) : userRole === 'host' ? (
              <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-bold whitespace-nowrap shrink-0">
                <Crown size={11} className="text-zinc-400 shrink-0" />
                Chủ phòng
              </span>
            ) : userRole === 'member' ? (
              <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] font-bold whitespace-nowrap shrink-0">
                <Sparkles size={11} className="text-zinc-400 shrink-0" />
                Pro
              </span>
            ) : (
              <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-400 text-[10px] font-bold whitespace-nowrap shrink-0">
                <UserCheck size={11} className="text-zinc-400 shrink-0" />
                <span className="hidden sm:inline">Khách mời Free</span>
                <span className="sm:hidden">Free</span>
              </span>
            )}

            {/* Mã phòng kèm copy */}
            <button
              type="button"
              data-testid="btn-copy-room-id-prejoin"
              onClick={onCopyRoomId}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-white/10 border border-white/15 text-zinc-200 text-[11px] sm:text-xs font-semibold hover:bg-white/15 transition cursor-pointer whitespace-nowrap shrink-0"
              title="Sao chép mã phòng"
            >
              <Radio size={12} className="animate-pulse shrink-0" />
              <span>#{roomId}</span>
              {copiedCode ? <Check size={12} className="text-emerald-400 shrink-0" /> : <Copy size={12} className="shrink-0" />}
            </button>
          </div>
        </div>

        <div className="text-center mb-5">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight mb-1">Chuẩn bị vào phòng học</h1>
          <p className="text-xs text-neutral-400">
            Kiểm tra camera, micro và đặt tên hiển thị trước khi tham gia học nhóm cùng mọi người
          </p>
        </div>

        {/* AV Preview Box */}
        <div className="relative aspect-video rounded-2xl bg-black/70 border border-white/10 overflow-hidden mb-5 flex flex-col items-center justify-center">
          {cameraEnabled ? (
            <video
              ref={attachPreJoinVideo}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover transform scale-x-[-1]"
            />
          ) : (
            <div className="flex flex-col items-center gap-3 text-zinc-400 select-none">
              <UserAvatar
                user={user}
                name={participantName}
                size="xl"
                ring="border-2 border-zinc-700 shadow-xl"
                alt={participantName || 'Học viên'}
                testId="prejoin-preview-avatar"
              />
              <div className="flex items-center gap-1.5 text-xs text-zinc-400 font-medium">
                <VideoOff size={14} className="text-zinc-400" />
                <span>Camera đang tắt</span>
              </div>
            </div>
          )}

          {mediaError && (
            <div className="absolute top-3 left-3 right-3 p-2.5 bg-zinc-900/90 border border-zinc-700/80 backdrop-blur-md rounded-xl text-[11px] text-zinc-300 text-center shadow-lg leading-relaxed">
              {mediaError}
            </div>
          )}

          {/* Floating AV controls */}
          <div className="absolute bottom-4 flex items-center gap-3">
            <button
              type="button"
              data-testid="btn-prejoin-mic"
              onClick={onToggleMic}
              className={`p-3 rounded-full transition cursor-pointer shadow-lg ${
                micEnabled ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-rose-500 text-white'
              }`}
              title={micEnabled ? 'Tắt Micro' : 'Bật Micro'}
            >
              {micEnabled ? <Mic size={18} /> : <MicOff size={18} />}
            </button>
            <button
              type="button"
              data-testid="btn-prejoin-camera"
              onClick={onToggleCamera}
              className={`p-3 rounded-full transition cursor-pointer shadow-lg ${
                cameraEnabled ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-rose-500 text-white'
              }`}
              title={cameraEnabled ? 'Tắt Camera' : 'Bật Camera'}
            >
              {cameraEnabled ? <Video size={18} /> : <VideoOff size={18} />}
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="p-3 rounded-full bg-white/20 hover:bg-white/30 text-white transition cursor-pointer shadow-lg"
              title="Cài đặt thiết bị"
            >
              <Settings size={18} />
            </button>
          </div>
        </div>

        {/* Mic level meter */}
        <div className="mb-4 flex items-center gap-3 bg-white/5 p-2.5 rounded-xl border border-white/5">
          <Mic size={15} className={micEnabled ? 'text-zinc-200' : 'text-zinc-400'} />
          <div className="flex-1">
            <div className="h-1.5 w-full bg-neutral-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-white transition-all duration-150"
                style={{ width: `${micLevel}%` }}
              />
            </div>
          </div>
          <span className="text-[10px] text-neutral-400 font-mono">
            {micEnabled ? 'Âm lượng mic OK' : 'Đã tắt mic'}
          </span>
        </div>

        {/* Name Input */}
        <div className="mb-5">
          <label className="block text-xs font-medium text-neutral-300 mb-1.5">
            Tên hiển thị của bạn {!user && <span className="text-zinc-300 font-normal">(Chưa đăng nhập)</span>}
          </label>
          <input
            type="text"
            required
            value={participantName}
            onChange={(e) => setParticipantName(e.target.value)}
            placeholder="Nhập tên hiển thị..."
            className="w-full rounded-xl bg-white/5 border border-white/10 px-4 py-2.5 text-xs text-white focus:outline-none focus:border-white"
          />
        </div>

        <button
          type="button"
          data-testid="btn-join-room-confirm"
          onClick={onJoinConfirm}
          className="w-full py-3 rounded-xl bg-white hover:bg-zinc-200 text-black font-semibold text-xs tracking-wide transition shadow-md active:scale-98 cursor-pointer"
        >
          Tham gia phòng học ngay
        </button>
      </div>

      {/* Modal Cài Đặt Thiết Bị & Chất Lượng Video/Audio Trước Khi Vào Phòng */}
      {isDeviceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-neutral-900 border border-white/10 p-5 sm:p-6 text-white shadow-2xl max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Sliders size={18} className="text-zinc-300" />
                <h3 className="font-bold text-sm">Cài đặt camera, micro & chất lượng</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDeviceModalOpen(false)}
                className="p-1 rounded text-neutral-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block text-neutral-400 mb-1">Microphone</label>
                <select
                  value={selectedAudioDevice}
                  onChange={(e) => setSelectedAudioDevice(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-zinc-400"
                >
                  {audioDevices.length > 0 ? (
                    audioDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId} className="bg-neutral-900">
                        {d.label || `Microphone (${d.deviceId.slice(0, 5)})`}
                      </option>
                    ))
                  ) : (
                    <option className="bg-neutral-900">Mặc định của hệ thống</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-neutral-400 mb-1">Camera</label>
                <select
                  value={selectedVideoDevice}
                  onChange={(e) => setSelectedVideoDevice(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-zinc-400"
                >
                  {videoDevices.length > 0 ? (
                    videoDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId} className="bg-neutral-900">
                        {d.label || `Camera (${d.deviceId.slice(0, 5)})`}
                      </option>
                    ))
                  ) : (
                    <option className="bg-neutral-900">Mặc định của hệ thống</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-neutral-400 mb-1.5 flex items-center justify-between">
                  <span>Chất lượng video</span>
                  <span className="text-[10px] text-zinc-300 font-mono font-bold">
                    {VIDEO_QUALITY_PROFILES[videoQuality].bitrateKbps} kbps
                  </span>
                </label>
                <div className="grid grid-cols-1 gap-1.5">
                  {(Object.keys(VIDEO_QUALITY_PROFILES) as VideoQualityLevel[]).map((lvl) => {
                    const prof = VIDEO_QUALITY_PROFILES[lvl];
                    const isSelected = videoQuality === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => {
                          setVideoQuality(lvl);
                          onApplyBitrate(prof.bitrateKbps);
                        }}
                        className={`p-2.5 rounded-xl border text-left transition flex flex-col cursor-pointer ${
                          isSelected
                            ? 'bg-zinc-700/15 border-zinc-400/80 text-white shadow-sm'
                            : 'bg-white/5 border-white/10 text-neutral-300 hover:bg-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-xs">{prof.label}</span>
                          {isSelected && <Check size={13} className="text-zinc-300" />}
                        </div>
                        <span className="text-[10px] text-neutral-400 mt-0.5">{prof.sublabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-white/10 space-y-2">
                <span className="block text-neutral-400 text-[11px] font-semibold">Tối ưu âm thanh học nhóm</span>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer hover:bg-white/10 transition">
                  <div>
                    <div className="font-medium text-white">Khử tiếng ồn xung quanh</div>
                    <div className="text-[10px] text-neutral-400">Lọc tạp âm quạt gió, tiếng gõ phím</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={noiseSuppression}
                    onChange={(e) => setNoiseSuppression(e.target.checked)}
                    className="w-4 h-4 rounded text-zinc-300 accent-zinc-500 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer hover:bg-white/10 transition">
                  <div>
                    <div className="font-medium text-white">Chống tiếng vang (echo cancellation)</div>
                    <div className="text-[10px] text-neutral-400">Tránh bị lặp tiếng khi bạn học mở loa ngoài</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={echoCancellation}
                    onChange={(e) => setEchoCancellation(e.target.checked)}
                    className="w-4 h-4 rounded text-zinc-300 accent-zinc-500 cursor-pointer"
                  />
                </label>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsDeviceModalOpen(false)}
              className="mt-6 w-full py-2.5 rounded-xl bg-zinc-700 hover:bg-zinc-600 text-white font-bold text-xs transition cursor-pointer"
            >
              Lưu cài đặt
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

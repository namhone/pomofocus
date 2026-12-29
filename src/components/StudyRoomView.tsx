import { UiSymbol } from './common/UiSymbol';
import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useRouter } from '../services/router';
import { showAppToast } from '../utils/appToast';
import { useAuthStore } from '../stores/useAuthStore';
import { isOwnerEmail, isLadyBoss, isVipFriend, isDebugTester, authService, hasVipAccess } from '../services/authService';
import { roomService, isMasterAdmin, RoomSettings } from '../services/roomService';
import { extractYouTubeEmbedUrl } from '../utils/media';
import { supabase } from '../lib/supabase';
import {
  WebRTCConnectionManager,
  VIDEO_QUALITY_PROFILES,
  VideoQualityLevel
} from '../services/WebRTCConnectionManager';
import {
  studyRoomService,
  StudyRoom,
  RoomParticipant,
  SubscriptionEligibilityResult,
  ROOM_CATEGORIES
} from '../services/studyRoomService';
import { WhiteboardStroke } from '../types/whiteboard';
import { safeStorage } from '../utils/safeStorage';
import { RoomTimerSyncPayload, RoomTimerPhase } from '../types/timer';
export type { RoomTimerSyncPayload, RoomTimerPhase };
import { generateUUID } from '../utils/uuid';
import { getServerTime } from '../utils/clockSync';
import { copyToClipboard } from '../utils/clipboard';
import { AiCompanionWidget } from './AiCompanionWidget';
import { UserAvatar } from './common/UserAvatar';
import { RoomStreamMedia } from './common/RoomStreamMedia';
import { RoomPreJoinScreen } from './rooms/RoomPreJoinScreen';
import { RoomControlBar } from './rooms/RoomControlBar';
import { RoomChatPanel } from './rooms/RoomChatPanel';
import { RoomWhiteboardPanel } from './rooms/RoomWhiteboardPanel';
import { RoomAdminModal } from './rooms/RoomAdminModal';
import { useAiStore } from '../stores/useAiStore';
import { useAudioStore } from '../stores/useAudioStore';
import { useRoomAudioRecorder, formatRecordingDuration } from '../hooks/useRoomAudioRecorder';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  Users,
  Copy,
  Check,
  ArrowLeft,
  Sparkles,
  Play,
  Pause,
  RotateCcw,
  Radio,
  Monitor,
  MonitorOff,
  Hand,
  Settings,
  Palette,
  X,
  Info,
  ShieldCheck,
  Lock,
  AlertCircle,
  AlertTriangle,
  Clock,
  RefreshCw,
  Heart,
  Sliders,
  Music,
  Trash2,
  Pencil,
  Plus,
  LogOut
} from 'lucide-react';

interface FloatingReaction {
  id: string;
  emoji: string;
  x: number;
  size?: number;
  duration?: number;
  delay?: number;
}

// Cache nét vẽ Whiteboard theo roomId phòng học
export const roomCanvasStrokesMap = new Map<string, any[]>();
const EMPTY_WHITEBOARD_STROKES: WhiteboardStroke[] = [];

export const getStoredWhiteboardStrokes = (roomId: string): WhiteboardStroke[] => {
  if (!roomId) return EMPTY_WHITEBOARD_STROKES;
  const cached = roomCanvasStrokesMap.get(roomId);
  if (cached && cached.length > 0) return cached;
  if (typeof window !== 'undefined') {
    try {
      const raw = safeStorage.getItem(`pomofocus_whiteboard_strokes_${roomId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          roomCanvasStrokesMap.set(roomId, parsed);
          return parsed;
        }
      }
    } catch {}
  }
  return EMPTY_WHITEBOARD_STROKES;
};

export const persistWhiteboardStrokes = (roomId: string, strokes: WhiteboardStroke[]): void => {
  if (!roomId) return;
  roomCanvasStrokesMap.set(roomId, strokes);
  if (typeof window !== 'undefined') {
    try {
      if (strokes.length > 0) {
        safeStorage.setItem(`pomofocus_whiteboard_strokes_${roomId}`, JSON.stringify(strokes));
      } else {
        safeStorage.removeItem(`pomofocus_whiteboard_strokes_${roomId}`);
      }
    } catch {}
  }
};

export const getRoomPhaseDuration = (phase: RoomTimerPhase): number => {
  switch (phase) {
    case 'work':
      return 25 * 60;
    case 'shortBreak':
      return 5 * 60;
    case 'longBreak':
      return 15 * 60;
    default:
      return 25 * 60;
  }
};

interface RemotePeerTileProps {
  peer: {
    id: string;
    name: string;
    isMicOn?: boolean;
    role?: string;
    userId?: string;
    avatar?: string;
    deviceType?: string;
    deviceLabel?: string;
  };
  stream?: MediaStream;
  isPeerSpeaking: boolean;
  canAdmin: boolean;
  onAdminClick: (peer: any) => void;
}

const RemotePeerTile: React.FC<RemotePeerTileProps> = React.memo(({
  peer,
  stream,
  isPeerSpeaking,
  canAdmin,
  onAdminClick
}) => {
  const hasVideoTrack = Boolean(
    stream && stream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live')
  );

  return (
    <div
      data-testid={`peer-tile-${peer.id}`}
      onClick={() => {
        if (canAdmin) {
          onAdminClick(peer);
        }
      }}
      className={`relative aspect-video rounded-2xl bg-zinc-900/90 overflow-hidden flex flex-col items-center justify-center shadow-lg group transition-all duration-200 ${
        isPeerSpeaking
          ? 'border-2 border-zinc-400 ring-2 ring-zinc-400 shadow-[0_0_20px_rgba(255,255,255,0.45)]'
          : 'border border-zinc-800 ring-1 ring-white/5'
      } ${canAdmin ? 'cursor-pointer hover:border-zinc-600 transition' : ''}`}
      title={canAdmin ? 'Bấm để quản trị thành viên (Tặng PRO, Tắt mic, Mời ra)' : undefined}
    >
      {hasVideoTrack ? (
        <RoomStreamMedia kind="video" stream={stream} className="w-full h-full object-cover" />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 bg-gradient-to-b from-zinc-800/40 via-zinc-900/60 to-zinc-950/80 backdrop-blur-xl border border-white/5 text-zinc-400 select-none">
          <UserAvatar
            name={peer.name}
            avatarUrl={peer.avatar || (peer as any).avatarUrl}
            size="xl"
            ring="border-2 border-zinc-700 shadow-md"
            alt={peer.name || 'Bạn học'}
            testId="peer-tile-avatar"
          />
          <div className="text-center px-3">
            <div className="text-xs font-semibold text-white truncate max-w-[150px]">
              {peer.name || 'Bạn học'}
            </div>
            <div className="text-[10px] text-zinc-400 flex items-center justify-center gap-1 mt-0.5">
              <VideoOff size={11} className="text-zinc-400" />
              <span>Camera tắt</span>
            </div>
          </div>
        </div>
      )}

      {stream && (
        <RoomStreamMedia kind="audio" stream={stream} />
      )}

      {/* In-Card Status Bar */}
      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-black/75 backdrop-blur-md text-[11px] border border-white/5">
        <div className="flex items-center gap-1.5 truncate">
          <span className="font-semibold text-white truncate">{peer.name}</span>
          {isLadyBoss(peer.userId) || isLadyBoss(peer.name) ? (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-zinc-800 text-zinc-200 font-bold border border-zinc-700 flex items-center gap-0.5 shadow-sm">
              <UiSymbol name="👑" /> Nóc nhà PRO
            </span>
          ) : (
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-medium border border-zinc-700">
              {peer.role === 'host' ? 'Host' : peer.role === 'guest' ? 'Free' : 'Pro'}
            </span>
          )}
          {peer.deviceLabel && (
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800/90 text-zinc-300 font-medium border border-zinc-700/60">
              <UiSymbol name={peer.deviceType === 'mobile' || peer.deviceLabel.includes('Điện thoại') ? '📱' : '💻'} /> {peer.deviceLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span
            className={`p-1 rounded transition-colors ${
              peer.isMicOn !== false
                ? isPeerSpeaking
                  ? 'bg-zinc-700 text-white animate-pulse'
                  : 'bg-zinc-800 text-white'
                : 'bg-rose-500/80 text-white'
            }`}
            title={peer.isMicOn !== false ? (isPeerSpeaking ? 'Đang nói' : 'Micro bật') : 'Micro tắt'}
          >
            {peer.isMicOn !== false ? <Mic size={11} /> : <MicOff size={11} />}
          </span>
        </div>
      </div>
    </div>
  );
});

export interface StudyRoomViewProps {
  roomId?: string;
  initialJoined?: boolean;
}

export const StudyRoomView: React.FC<StudyRoomViewProps> = ({
  roomId: propRoomId,
  initialJoined = false
}) => {
  const router = useRouter();
  const rawRoomId = propRoomId || router.currentRoute.params?.roomId;

  useEffect(() => {
    if (!rawRoomId || rawRoomId === 'rooms' || rawRoomId === 'room' || rawRoomId === 'room-alpha-1') {
      router.navigate('/rooms', { replace: true });
    }
  }, [rawRoomId, router]);

  const { user: storeUser } = useAuthStore();
  const sessionUser = useMemo(() => authService.getCurrentSession(), []);

  const user = storeUser || sessionUser;
  const userId = user?.id;
  const userEmail = user?.email;
  const userPlan = user?.plan;

  const roomId = (rawRoomId || '').trim().toLowerCase();
  const tokenFromUrl = router.currentRoute.searchParams.get('token');
  const passcodeFromUrl = router.currentRoute.searchParams.get('passcode') || router.currentRoute.searchParams.get('pin');
  const [passcodeAttempt, setPasscodeAttempt] = useState<string | null>(passcodeFromUrl);
  const [passcodeInputValue, setPasscodeInputValue] = useState('');
  const [passcodeError, setPasscodeError] = useState<string | null>(null);

  // 2. Xác minh quyền truy cập phòng (Backend Access Verification)
  const [accessResult, setAccessResult] = useState(() =>
    studyRoomService.verifyRoomAccess(roomId, user, tokenFromUrl, passcodeAttempt)
  );

  // Lấy dữ liệu phòng hiện tại
  const [room, setRoom] = useState<StudyRoom | null>(() =>
    studyRoomService.getRoom(roomId)
  );

  // Trạng thái tra cứu phòng từ Cloud nếu thiết bị chưa lưu vào localStorage (kịch bản đa thiết bị)
  const [isResolvingRoom, setIsResolvingRoom] = useState(() => !studyRoomService.getRoom(roomId));

  // Cập nhật kết quả xác minh khi user hoặc url thay đổi & tự động tra cứu Cloud khi cần
  useEffect(() => {
    let active = true;
    const local = studyRoomService.getRoom(roomId);
    if (!local) {
      setIsResolvingRoom(true);
      studyRoomService.resolveCanonicalRoom(roomId).then((cloudRoom) => {
        if (!active) return;
        setIsResolvingRoom(false);
        if (cloudRoom) {
          setRoom((prev) => (prev?.roomId === cloudRoom.roomId && prev?.title === cloudRoom.title && prev?.status === cloudRoom.status ? prev : cloudRoom));
          setAccessResult(studyRoomService.verifyRoomAccess(roomId, user, tokenFromUrl, passcodeAttempt));
        } else {
          setAccessResult(studyRoomService.verifyRoomAccess(roomId, user, tokenFromUrl, passcodeAttempt));
        }
      }).catch(() => {
        if (active) {
          setIsResolvingRoom(false);
          setAccessResult(studyRoomService.verifyRoomAccess(roomId, user, tokenFromUrl, passcodeAttempt));
        }
      });
    } else {
      setIsResolvingRoom(false);
      setRoom((prev) => {
        if (!prev) return local;
        if (prev.roomId === local.roomId && prev.title === local.title && prev.status === local.status) {
          return prev;
        }
        return local;
      });
      setAccessResult((prev) => {
        const next = studyRoomService.verifyRoomAccess(roomId, user, tokenFromUrl, passcodeAttempt);
        if (
          prev.allowed === next.allowed &&
          (prev.allowed && next.allowed
            ? prev.role === next.role
            : !prev.allowed && !next.allowed
              ? prev.code === next.code
              : false)
        ) {
          return prev;
        }
        return next;
      });
    }
    return () => {
      active = false;
    };
  }, [roomId, userId, userEmail, tokenFromUrl, passcodeAttempt]);

  // AV pre-join state
  const [hasJoined, setHasJoined] = useState(initialJoined);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [participantName, setParticipantName] = useState(
    user?.displayName || (user?.email ? user.email.split('@')[0] : 'Học viên')
  );
  const [micLevel, setMicLevel] = useState(42);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  // Local media stream refs
  const localStreamRef = useRef<MediaStream | null>(null);
  const preJoinVideoRef = useRef<HTMLVideoElement | null>(null);
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);

  // Screen sharing
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const mediaRequestRef = useRef(0);
  const hasInitializedMediaRef = useRef(false);
  const roomMountedRef = useRef(false);
  const attachPreJoinVideo = useCallback((node: HTMLVideoElement | null) => {
    if (preJoinVideoRef.current && preJoinVideoRef.current !== node) preJoinVideoRef.current.srcObject = null;
    preJoinVideoRef.current = node;
  }, []);
  const localVideoNodesRef = useRef<Set<HTMLVideoElement>>(new Set());
  const attachMainVideo = useCallback((node: HTMLVideoElement | null) => {
    if (node) {
      localVideoNodesRef.current.add(node);
      mainVideoRef.current = node;
      if (localStreamRef.current && node.srcObject !== localStreamRef.current) {
        node.srcObject = localStreamRef.current;
        node.play?.()?.catch(() => {});
      }
    } else if (mainVideoRef.current) {
      localVideoNodesRef.current.delete(mainVideoRef.current);
      mainVideoRef.current = localVideoNodesRef.current.values().next().value || null;
    }
  }, []);
  const attachScreenVideo = useCallback((node: HTMLVideoElement | null) => {
    if (screenVideoRef.current && screenVideoRef.current !== node) screenVideoRef.current.srcObject = null;
    screenVideoRef.current = node;
  }, []);

  // Hand raise & Reactions
  const [isHandRaised, setIsHandRaised] = useState(false);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);

  // Synchronized Room Timer
  const [roomPhase, setRoomPhase] = useState<RoomTimerPhase>('work');
  const [roomRemainingSeconds, setRoomRemainingSeconds] = useState(25 * 60);
  const [isRoomRunning, setIsRoomRunning] = useState(false);
  const isRoomRunningRef = useRef(isRoomRunning);
  isRoomRunningRef.current = isRoomRunning;
  const roomRemainingSecondsRef = useRef(roomRemainingSeconds);
  roomRemainingSecondsRef.current = roomRemainingSeconds;
  const roomPhaseRef = useRef(roomPhase);
  roomPhaseRef.current = roomPhase;

  // Whiteboard View Switcher & Fullscreen Mode (mặc định thu gọn strip video trên mobile khi mở bảng vẽ)
  const [activeTab, setActiveTab] = useState<'grid' | 'whiteboard'>('grid');
  const [isWhiteboardVideoExpanded, setIsWhiteboardVideoExpanded] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false
  );
  const [isWhiteboardFullscreen, setIsWhiteboardFullscreen] = useState(false);

  // Lưu bền vững nét vẽ Whiteboard khi chuyển giữa Lưới Video và Bảng Vẽ Chung
  const [canvasStrokes, setCanvasStrokes] = useState<WhiteboardStroke[]>(() => {
    return getStoredWhiteboardStrokes(roomId);
  });

  const handleStrokesChange = useCallback((updatedStrokes: WhiteboardStroke[]) => {
    setCanvasStrokes((prev) => {
      if (prev === updatedStrokes) return prev;
      if (prev.length === 0 && updatedStrokes.length === 0) return prev;
      return updatedStrokes;
    });
    persistWhiteboardStrokes(roomId, updatedStrokes);
  }, [roomId]);

  useEffect(() => {
    if (roomId) {
      const stored = getStoredWhiteboardStrokes(roomId);
      setCanvasStrokes((prev) => {
        if (prev === stored) return prev;
        if (prev.length === 0 && stored.length === 0) return prev;
        return stored;
      });
    }
  }, [roomId]);
  const [wbCameraCoords, setWbCameraCoords] = useState<{ x: number; y: number } | null>(null);
  const [isDraggingWbCamera, setIsDraggingWbCamera] = useState(false);
  const wbCameraDragRef = useRef<{ startX: number; startY: number; initX: number; initY: number }>({
    startX: 0,
    startY: 0,
    initX: 0,
    initY: 0
  });

  const handleWbCameraPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a, input, [data-no-drag="true"]')) return;
    const elem = e.currentTarget;
    const rect = elem.getBoundingClientRect();
    const curX = wbCameraCoords?.x ?? rect.left;
    const curY = wbCameraCoords?.y ?? rect.top;

    setIsDraggingWbCamera(true);
    wbCameraDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initX: curX,
      initY: curY
    };
    try {
      elem.setPointerCapture(e.pointerId);
    } catch {
      // Ignored
    }
  }, [wbCameraCoords]);

  const handleWbCameraPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingWbCamera) return;
    const deltaX = e.clientX - wbCameraDragRef.current.startX;
    const deltaY = e.clientY - wbCameraDragRef.current.startY;
    const nextX = Math.max(8, Math.min(window.innerWidth - 180, wbCameraDragRef.current.initX + deltaX));
    const nextY = Math.max(8, Math.min(window.innerHeight - 100, wbCameraDragRef.current.initY + deltaY));
    setWbCameraCoords({ x: nextX, y: nextY });
  }, [isDraggingWbCamera]);

  const handleWbCameraPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingWbCamera) {
      setIsDraggingWbCamera(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignored
      }
    }
  }, [isDraggingWbCamera]);
  const [whiteboardDrawerInfo, setWhiteboardDrawerInfo] = useState<{
    isDrawing: boolean;
    name?: string;
  }>({ isDrawing: false });

  const toggleWhiteboardFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
        setIsWhiteboardFullscreen(true);
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        }
        setIsWhiteboardFullscreen(false);
      }
    } catch {
      // Fallback: Nếu trình duyệt chặn Fullscreen API, chuyển sang chế độ Zen Mode CSS
      setIsWhiteboardFullscreen((prev) => !prev);
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsWhiteboardFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isWhiteboardFullscreen) {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        setIsWhiteboardFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isWhiteboardFullscreen]);

  // Active Speaker & Voice Activity Detection (VAD)
  const [speakingMap, setSpeakingMap] = useState<Record<string, boolean>>({});
  const lastSpokeMapRef = useRef<Record<string, number>>({});
  const audioContextRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<Map<string, { analyser: AnalyserNode; source: MediaStreamAudioSourceNode }>>(new Map());

  // Settings Modal State (AV + Admin tabs)
  const [isDeviceModalOpen, setIsDeviceModalOpen] = useState(false);
  const [activeSettingsTab, setActiveSettingsTab] = useState<'av' | 'room_admin'>('av');
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioDevice, setSelectedAudioDevice] = useState<string>('');
  const [selectedVideoDevice, setSelectedVideoDevice] = useState<string>('');
  const [regeneratingToken, setRegeneratingToken] = useState(false);
  const [adminNotice, setAdminNotice] = useState<string | null>(null);

  // Tùy biến tên phòng & cài đặt chuyên sâu
  const [editingTitle, setEditingTitle] = useState(room?.title || '');
  const [editingPasscode, setEditingPasscode] = useState(room?.passcode || '');
  const [editingGoal, setEditingGoal] = useState(room?.roomGoal || '');
  const [editingCategory, setEditingCategory] = useState(room?.roomCategory || 'tech');
  const [editingSilentMode, setEditingSilentMode] = useState(Boolean(room?.silentMode));
  const [editingRequireCam, setEditingRequireCam] = useState(Boolean(room?.requireCam));
  const [editingHostOnlyTimer, setEditingHostOnlyTimer] = useState(Boolean(room?.hostOnlyTimer));
  const [editingMaxParticipants, setEditingMaxParticipants] = useState(room?.maxParticipants || 10);
  const [isConfirmDeleteModalOpen, setIsConfirmDeleteModalOpen] = useState(false);

  useEffect(() => {
    if (room) {
      setEditingTitle(room.title);
      setEditingPasscode(room.passcode || '');
      setEditingGoal(room.roomGoal || '');
      setEditingCategory(room.roomCategory || 'tech');
      setEditingSilentMode(Boolean(room.silentMode));
      setEditingRequireCam(Boolean(room.requireCam));
      setEditingHostOnlyTimer(Boolean(room.hostOnlyTimer));
      setEditingMaxParticipants(room.maxParticipants || 10);
    }
  }, [room?.title, room?.passcode, room?.roomGoal, room?.roomCategory, room?.silentMode, room?.requireCam, room?.hostOnlyTimer, room?.maxParticipants]);

  // Cài đặt chất lượng Video (mặc định 360p trên điện thoại để tiết kiệm RAM/4G/pin) & Xử lý Âm thanh chống ồn
  const [videoQuality, setVideoQuality] = useState<VideoQualityLevel>(() => {
    if (typeof window === 'undefined') return 'standard';
    const mobile =
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
      window.innerWidth < 768;
    return mobile ? 'low' : 'standard';
  });
  const [noiseSuppression, setNoiseSuppression] = useState<boolean>(true);
  const [echoCancellation, setEchoCancellation] = useState<boolean>(true);

  // Trạng thái kết nối từng peer, Wake Lock giữ sáng màn hình & chế độ chẩn đoán ?debug=1
  const [peerConnStates, setPeerConnStates] = useState<Record<string, RTCPeerConnectionState>>({});
  const [isManualReconnecting, setIsManualReconnecting] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [debugSnapshots, setDebugSnapshots] = useState<Array<{
    peerId: string;
    connectionState: string;
    iceConnectionState: string;
    signalingState: string;
    candidateType: string;
  }>>([]);
  const isDebugMode =
    router.currentRoute.searchParams.get('debug') === '1' ||
    isDebugTester(user?.email);
  const lastTrackSignatureRef = useRef<string>('');

  // Đặc quyền VIP Nóc Nhà & Hiệu ứng Thả Tim Ngập Màn Hình
  const [showLadyBossToast, setShowLadyBossToast] = useState(false);
  const [heartRainSender, setHeartRainSender] = useState<string | null>(null);

  // Chat & Realtime State (Desktop mặc định mở, cho phép đóng/mở bằng nút Chat; Mobile mặc định đóng)
  const [isChatOpen, setIsChatOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false
  );
  const [remoteRecorders, setRemoteRecorders] = useState<Record<string, { peerId: string; peerName: string }>>({});
  const isChatOpenRef = useRef(false);
  isChatOpenRef.current = isChatOpen;
  const [hasUnreadChat, setHasUnreadChat] = useState(false);
  const [peerJoinToast, setPeerJoinToast] = useState<string | null>(null);
  const peerJoinToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifiedPeersRef = useRef<Set<string>>(new Set());
  const presenceLeaveTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const micEnabledRef = useRef(micEnabled);
  micEnabledRef.current = micEnabled;
  const cameraEnabledRef = useRef(cameraEnabled);
  cameraEnabledRef.current = cameraEnabled;
  const participantNameRef = useRef(participantName);
  participantNameRef.current = participantName;
  const userRef = useRef(user);
  userRef.current = user;
  const userRoleRef = useRef<'host' | 'member' | 'guest'>('guest');

  const [isReactionsMenuOpen, setIsReactionsMenuOpen] = useState(false);
  const [messages, setMessages] = useState<Array<{ id?: string; clientMessageId?: string; sender: string; senderId?: string; text: string; time: string }>>([
    { id: 'welcome', clientMessageId: 'welcome', sender: 'Hệ thống', text: `Chào mừng bạn vào phòng học #${roomId}!`, time: '' }
  ]);
  const [inputMsg, setInputMsg] = useState('');

  // Chat scroll lock prevention: chỉ tự động cuộn xuống khi đang ở đáy hoặc do chính mình gửi
  const chatMessagesContainerRef = useRef<HTMLDivElement | null>(null);
  const isChatAtBottomRef = useRef(true);

  const handleChatScroll = useCallback(() => {
    const el = chatMessagesContainerRef.current;
    if (!el) return;
    const isBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    isChatAtBottomRef.current = isBottom;
  }, []);

  useEffect(() => {
    const el = chatMessagesContainerRef.current;
    if (!el || messages.length === 0) return;
    const lastMsg = messages[messages.length - 1];
    const isMe = lastMsg && (lastMsg.sender === participantName || lastMsg.sender === user?.displayName || lastMsg.sender === 'Bạn');
    if (isChatAtBottomRef.current || isMe) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, participantName, user?.displayName]);

  useEffect(() => {
    if (isChatOpen) {
      requestAnimationFrame(() => {
        const el = chatMessagesContainerRef.current;
        if (el) {
          el.scrollTop = el.scrollHeight;
          isChatAtBottomRef.current = true;
        }
      });
    }
  }, [isChatOpen]);

  // Hàm thêm tin nhắn an toàn khử trùng lặp 100% (Deduplication)
  const appendMessageSafe = useCallback((newMsg: { id?: string; clientMessageId?: string; sender: string; senderId?: string; text: string; time: string }) => {
    if (!newMsg || !newMsg.text) return;
    setMessages((prev) => {
      const isDuplicate = prev.some((m) => {
        if (newMsg.clientMessageId && m.clientMessageId && m.clientMessageId === newMsg.clientMessageId) {
          return true;
        }
        if (newMsg.id && m.id && m.id === newMsg.id) {
          return true;
        }
        if (m.sender === newMsg.sender && m.text === newMsg.text && m.time === newMsg.time) {
          return true;
        }
        return false;
      });
      if (isDuplicate) return prev;
      return [
        ...prev,
        {
          id: newMsg.id || generateUUID(),
          clientMessageId: newMsg.clientMessageId || generateUUID(),
          sender: newMsg.sender,
          senderId: newMsg.senderId,
          text: newMsg.text,
          time: newMsg.time
        }
      ];
    });
  }, []);

  // Âm thanh 'ding' nhẹ êm tai khi có bạn học mới vào phòng (Web Audio API)
  const playGentleDing = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(659.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.6);
    } catch {
      // Bỏ qua lỗi audio context bị chặn trước cử chỉ
    }
  }, []);

  // Lời chào ngọt ngào độc quyền khi mở app/phòng học cho VIP Nóc Nhà
  useEffect(() => {
    if (user && isLadyBoss(user.email)) {
      setShowLadyBossToast(true);
      const timer = setTimeout(() => setShowLadyBossToast(false), 9000);
      return () => clearTimeout(timer);
    }
  }, [userEmail]);

  // Tạo clientSessionId chuẩn RFC4122 cho từng tab/thiết bị (lưu vào sessionStorage để reload không tạo peer ma)
  const [clientSessionId] = useState(() => {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const key = `pomofocus_meet_tab_session_${rawRoomId || 'default'}`;
      const existing = sessionStorage.getItem(key);
      if (existing) return existing;
      const newId = generateUUID();
      sessionStorage.setItem(key, newId);
      return newId;
    }
    return generateUUID();
  });
  const [participantId] = useState(() => `${user?.id || 'guest'}_${clientSessionId.slice(0, 8)}`);

  const isMobileDevice = typeof window !== 'undefined' && (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
    window.innerWidth < 768
  );
  const deviceType: 'mobile' | 'desktop' = isMobileDevice ? 'mobile' : 'desktop';
  const deviceLabel = isMobileDevice ? 'Điện thoại' : 'Máy tính';
  const initialSyncSuppressionUntilRef = useRef(Date.now() + 2500);

  // WebRTC Real Remote Streams
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const remoteStreamsRef = useRef(remoteStreams);
  remoteStreamsRef.current = remoteStreams;
  useEffect(() => {
    roomMountedRef.current = true;
    return () => {
      roomMountedRef.current = false;
      screenStreamRef.current?.getTracks().forEach(track => track.stop());
      screenStreamRef.current = null;
      Object.values(remoteStreamsRef.current).forEach(stream => stream.getTracks().forEach(track => track.stop()));
      remoteStreamsRef.current = {};
      analysersRef.current.forEach(({ source, analyser }) => { source.disconnect(); analyser.disconnect(); });
      analysersRef.current.clear();
      const context = audioContextRef.current;
      audioContextRef.current = null;
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    };
  }, []);
  const [presenceUsers, setPresenceUsers] = useState<
    Record<string, { id: string; name: string; role: string; isMicOn?: boolean; isVideoOn?: boolean }>
  >({});
  const presenceUsersRef = useRef(presenceUsers);
  presenceUsersRef.current = presenceUsers;
  const rtcManagerRef = useRef<WebRTCConnectionManager | null>(null);
  const channelRef = useRef<any>(null);
  const lastHeartbeatMapRef = useRef<Map<string, number>>(new Map());

  // Ghi âm buổi học cục bộ (MediaRecorder — miễn phí 100%, phát tín hiệu minh bạch cho cả phòng)
  const roomRecorder = useRoomAudioRecorder({
    roomId,
    getLocalStream: () => localStreamRef.current,
    getRemoteStreams: () => remoteStreamsRef.current,
    onRecordingStateChange: (recording, startedAt) => {
      try {
        channelRef.current?.send({
          type: 'broadcast',
          event: 'recording-state',
          payload: {
            peerId: participantId,
            peerName: participantNameRef.current,
            isRecording: recording,
            startedAt
          }
        });
      } catch {}
    }
  });

  // Group Synced Pomodoro Broadcast & Actions
  const broadcastRoomTimer = useCallback((payload: RoomTimerSyncPayload) => {
    try {
      if (channelRef.current) {
        channelRef.current.send({
          type: 'broadcast',
          event: 'room-timer-sync',
          payload
        });
      }
      if (studyRoomService.broadcastChannel) {
        studyRoomService.broadcastChannel.postMessage({
          roomId,
          event: 'room-timer-sync',
          payload
        });
      }
    } catch (err) {
      console.warn('Broadcast room timer sync failed:', err);
    }
  }, [roomId]);

  const handleToggleRoomTimer = useCallback(() => {
    if (roomRef.current?.hostOnlyTimer && !isMaster && userRoleRef.current !== 'host') {
      setAdminNotice('Chế độ phòng này chỉ cho phép chủ phòng điều khiển đồng hồ Pomodoro.');
      setTimeout(() => setAdminNotice(null), 3000);
      return;
    }
    const nextRunning = !isRoomRunning;
    setIsRoomRunning(nextRunning);
    broadcastRoomTimer({
      action: nextRunning ? 'START' : 'PAUSE',
      remainingSeconds: roomRemainingSeconds,
      isRunning: nextRunning,
      phase: roomPhase,
      senderId: user?.id || participantId,
      timestamp: Date.now(),
      serverSentAt: getServerTime()
    });
  }, [isRoomRunning, roomRemainingSeconds, roomPhase, user?.id, participantId, broadcastRoomTimer]);

  const handleResetRoomTimer = useCallback(() => {
    if (roomRef.current?.hostOnlyTimer && !isMaster && userRoleRef.current !== 'host') {
      setAdminNotice('Chế độ phòng này chỉ cho phép chủ phòng đặt lại đồng hồ.');
      setTimeout(() => setAdminNotice(null), 3000);
      return;
    }
    const resetSeconds = getRoomPhaseDuration(roomPhase);
    setIsRoomRunning(false);
    setRoomRemainingSeconds(resetSeconds);
    broadcastRoomTimer({
      action: 'RESET',
      remainingSeconds: resetSeconds,
      isRunning: false,
      phase: roomPhase,
      senderId: user?.id || participantId,
      timestamp: Date.now(),
      serverSentAt: getServerTime()
    });
  }, [roomPhase, user?.id, participantId, broadcastRoomTimer]);

  const handlePhaseChange = useCallback((newPhase: RoomTimerPhase) => {
    if (roomRef.current?.hostOnlyTimer && !isMaster && userRoleRef.current !== 'host') {
      setAdminNotice('Chế độ phòng này chỉ cho phép chủ phòng đổi chế độ đồng hồ.');
      setTimeout(() => setAdminNotice(null), 3000);
      return;
    }
    const newSeconds = getRoomPhaseDuration(newPhase);
    setRoomPhase(newPhase);
    setIsRoomRunning(false);
    setRoomRemainingSeconds(newSeconds);
    broadcastRoomTimer({
      action: 'PHASE_CHANGE',
      remainingSeconds: newSeconds,
      isRunning: false,
      phase: newPhase,
      senderId: user?.id || participantId,
      timestamp: Date.now(),
      serverSentAt: getServerTime()
    });
  }, [user?.id, participantId, broadcastRoomTimer]);

  // Voice Activity Detection (VAD) via AudioContext & AnalyserNode
  useEffect(() => {
    if (!hasJoined) return;

    let animId: number;
    let isRunning = true;

    const getAudioContext = () => {
      if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          audioContextRef.current = new AudioCtx();
        }
      }
      if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
        audioContextRef.current.resume().catch(() => {});
      }
      return audioContextRef.current;
    };

    const attachStreamAnalyser = (id: string, stream: MediaStream) => {
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0 || !audioTracks.some((t) => t.enabled)) {
        return;
      }
      const ctx = getAudioContext();
      if (!ctx) return;

      if (!analysersRef.current.has(id)) {
        try {
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.3;
          source.connect(analyser);
          analysersRef.current.set(id, { analyser, source });
        } catch {
          // Stream might be closed or not yet active
        }
      }
    };

    if (localStreamRef.current && micEnabled) {
      attachStreamAnalyser(participantId, localStreamRef.current);
    } else {
      const localEntry = analysersRef.current.get(participantId);
      if (localEntry) {
        localEntry.source.disconnect();
        analysersRef.current.delete(participantId);
      }
    }

    Object.entries(remoteStreams).forEach(([peerId, stream]) => {
      attachStreamAnalyser(peerId, stream);
    });

    Array.from(analysersRef.current.keys()).forEach((id) => {
      if (id !== participantId && !remoteStreams[id]) {
        const entry = analysersRef.current.get(id);
        if (entry) {
          entry.source.disconnect();
          analysersRef.current.delete(id);
        }
      }
    });

    const dataArray = new Uint8Array(128);
    const VAD_THRESHOLD = 0.045;
    const HANGOVER_MS = 400; // Hangover timer ~400ms

    const checkAudioLevels = () => {
      if (!isRunning) return;
      if (typeof document !== 'undefined' && document.hidden) {
        animId = requestAnimationFrame(checkAudioLevels);
        return;
      }
      const now = Date.now();
      const nextSpeakingMap: Record<string, boolean> = {};

      analysersRef.current.forEach(({ analyser }, id) => {
        try {
          analyser.getByteTimeDomainData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const normalized = (dataArray[i] - 128) / 128;
            sum += normalized * normalized;
          }
          const rms = Math.sqrt(sum / dataArray.length);
          if (rms > VAD_THRESHOLD) {
            lastSpokeMapRef.current[id] = now;
          }
        } catch {
          // Ignore analysis errors
        }
      });

      const allIds = [participantId, ...Object.keys(remoteStreams)];
      allIds.forEach((id) => {
        const lastSpoke = lastSpokeMapRef.current[id] || 0;
        nextSpeakingMap[id] = now - lastSpoke < HANGOVER_MS;
      });

      setSpeakingMap((prev) => {
        const keys = Object.keys(nextSpeakingMap);
        const changed = keys.some((k) => prev[k] !== nextSpeakingMap[k]);
        return changed ? nextSpeakingMap : prev;
      });

      animId = requestAnimationFrame(checkAudioLevels);
    };

    animId = requestAnimationFrame(checkAudioLevels);

    return () => {
      isRunning = false;
      cancelAnimationFrame(animId);
    };
  }, [hasJoined, micEnabled, participantId, remoteStreams]);

  // Broadcast local speaking status across realtime channel
  useEffect(() => {
    if (!channelRef.current || !hasJoined) return;
    const isSpeaking = Boolean(speakingMap[participantId] && micEnabled);
    try {
      channelRef.current.send({
        type: 'broadcast',
        event: 'user-speaking',
        payload: {
          peerId: participantId,
          isSpeaking
        }
      });
    } catch {
      // Ignore broadcast errors
    }
  }, [speakingMap[participantId], micEnabled, hasJoined, participantId]);

  // Phân quyền 3 cấp bậc: Master Admin > Room Host > Participant
  const roomRef = useRef<StudyRoom | null>(room);
  roomRef.current = room;
  const isMaster = Boolean(user && (isMasterAdmin(user.email) || isOwnerEmail(user.email) || isLadyBoss(user.email)));
  const isHostUser = Boolean(user && (
    (room?.owner_id && room.owner_id === user.id) ||
    (room?.hostUserId && room.hostUserId === user.id) ||
    (room?.hostEmail && room.hostEmail.toLowerCase() === user.email?.toLowerCase())
  ));
  const canManage = isMaster || isHostUser;

  const userRole = useMemo<'host' | 'member' | 'guest'>(() => {
    if (isMaster || isHostUser) return 'host';
    if (user && (user.plan === 'pro' || user.plan === 'pro_beta' || user.plan === 'pro_lifetime' || isLadyBoss(user.email))) {
      return 'member';
    }
    return 'guest';
  }, [isMaster, isHostUser, userPlan, userEmail]);
  userRoleRef.current = userRole;

  // Kiểm tra điều kiện thuê bao trả phí của Host
  const eligibility: SubscriptionEligibilityResult = useMemo(() => {
    return studyRoomService.verifyPaidSubscriptionEligibility(user);
  }, [userId, userPlan, userEmail]);

  const isProUser = Boolean(
    user && (
      hasVipAccess(user) || isOwnerEmail(user.email) ||
      isLadyBoss(user.email) ||
      isVipFriend(user.email) ||
      user.plan === 'pro' ||
      user.plan === 'pro_beta' ||
      user.plan === 'pro_lifetime' ||
      (user as { isPro?: boolean }).isPro ||
      (user as { isLifetime?: boolean }).isLifetime
    )
  );

  const isPublicPod = useMemo(() => Boolean(roomId && roomId.startsWith('pod-free-')), [roomId]);

  // Kiểm tra phòng Free RIÊNG TƯ và giới hạn 45 phút/phiên (Public Pod dùng quota riêng 90 phút/ngày, không tính từ createdAt cũ trong localStorage)
  const isFreeRoom = useMemo(() => {
    if (isPublicPod) return false;
    if (!room) return false;
    if (room.hostEmail && (isOwnerEmail(room.hostEmail) || isLadyBoss(room.hostEmail) || isVipFriend(room.hostEmail))) return false;
    if (isProUser) return false;
    return Boolean(room.isFreeRoom);
  }, [room, isProUser, isPublicPod]);

  const FREE_ROOM_MAX_SECONDS = 45 * 60; // 45 phút = 2700 giây
  const freeSessionStartRef = useRef<number>(Date.now());
  const [remainingFreeSeconds, setRemainingFreeSeconds] = useState(FREE_ROOM_MAX_SECONDS);
  const [isFreeExpiredModalOpen, setIsFreeExpiredModalOpen] = useState(false);
  const [graceCountdown, setGraceCountdown] = useState(10);
  const [expiredReason, setExpiredReason] = useState<string>('Phiên học 45 phút của phòng Free đã kết thúc.');

  useEffect(() => {
    setIsFreeExpiredModalOpen(false);
    setRemainingFreeSeconds(FREE_ROOM_MAX_SECONDS);
    if (hasJoined) {
      freeSessionStartRef.current = isFreeRoom
        ? studyRoomService.getOrInitFreeRoomSessionStart(roomId)
        : Date.now();
    }
  }, [hasJoined, roomId, isProUser, isFreeRoom]);

  // Quản trị thành viên trong phòng (Context menu & modal)
  // Bảng Quản Trị Phòng (Host Controls) State
  const [isHostControlsModalOpen, setIsHostControlsModalOpen] = useState(false);
  const [editRoomTitle, setEditRoomTitle] = useState('');
  const [editRoomPasscode, setEditRoomPasscode] = useState('');
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);

  const [selectedMemberForAdmin, setSelectedMemberForAdmin] = useState<{
    id: string;
    userId?: string;
    name: string;
    role: string;
  } | null>(null);

  // Floating YouTube Widget state
  const [isYouTubeWidgetOpen, setIsYouTubeWidgetOpen] = useState(false);
  const [youtubeVideoId, setYoutubeVideoId] = useState('rFZHOHl-L8A');
  const [youtubeInputUrl, setYoutubeInputUrl] = useState('');
  const [youtubeWidgetPos, setYoutubeWidgetPos] = useState({ x: 24, y: 72 });
  const isDraggingYouTube = useRef(false);
  const dragOffset = useRef({ x: 0, y: 0 });

  const handleYouTubeDragStart = (e: React.MouseEvent) => {
    isDraggingYouTube.current = true;
    dragOffset.current = {
      x: e.clientX - youtubeWidgetPos.x,
      y: e.clientY - youtubeWidgetPos.y
    };
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingYouTube.current) return;
      setYoutubeWidgetPos({
        x: Math.max(10, Math.min(window.innerWidth - 380, e.clientX - dragOffset.current.x)),
        y: Math.max(10, Math.min(window.innerHeight - 240, e.clientY - dragOffset.current.y))
      });
    };
    const handleMouseUp = () => {
      isDraggingYouTube.current = false;
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const switchYouTubeVideo = useCallback((videoId: string) => {
    setYoutubeVideoId(videoId);
    setIsYouTubeWidgetOpen(true);
    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'youtube-sync',
        payload: { videoId }
      });
    }
    if (studyRoomService.broadcastChannel) {
      studyRoomService.broadcastChannel.postMessage({
        roomId,
        type: 'YOUTUBE_SYNC',
        videoId
      });
    }
  }, [roomId]);

  const handleApplyYouTubeUrl = () => {
    const trimmed = youtubeInputUrl.trim();
    if (!trimmed) return;
    const embedUrl = extractYouTubeEmbedUrl(trimmed);
    let extractedId = trimmed;
    if (embedUrl) {
      const match = embedUrl.match(/embed\/([a-zA-Z0-9_-]{11})/);
      if (match && match[1]) {
        extractedId = match[1];
      }
    } else if (trimmed.length === 11) {
      extractedId = trimmed;
    }
    switchYouTubeVideo(extractedId);
    setYoutubeInputUrl('');
  };

  // Quản lý thời gian học phòng Free & Public Pod
  useEffect(() => {
    if (!hasJoined) return;
    if (!isFreeRoom && !isPublicPod) return;

    const computeLimits = () => {
      // 1. Kiểm tra giới hạn 90 phút/ngày của Public Pod (kèm trần mềm theo trình duyệt cho tài khoản Free)
      if (isPublicPod && !isProUser) {
        const userKey = user?.id || 'guest';
        const added = studyRoomService.addDailyPublicStudyTime(userKey, 1);
        if (added >= 90 * 60) {
          const accountSec = studyRoomService.getDailyPublicStudyAccountTime(userKey);
          setExpiredReason(
            accountSec < 90 * 60
              ? 'Trình duyệt này đã đạt giới hạn 90 phút học tập công cộng miễn phí hôm nay (reset lúc 00:00).'
              : 'Bạn đã đạt giới hạn 90 phút học tập công cộng hôm nay (reset lúc 00:00).'
          );
          setIsFreeExpiredModalOpen(true);
          return;
        }
      }

      // 2. Kiểm tra giới hạn 45 phút/phiên của Private Free Room (đếm theo phiên tham gia hiện tại, không lấy createdAt cũ lưu vĩnh viễn)
      if (isFreeRoom) {
        const start = freeSessionStartRef.current;
        const elapsed = Math.floor((Date.now() - start) / 1000);
        const remaining = Math.max(0, FREE_ROOM_MAX_SECONDS - elapsed);
        setRemainingFreeSeconds(remaining);
        if (remaining <= 0) {
          setExpiredReason('Phiên học 45 phút của phòng Free đã kết thúc.');
          setIsFreeExpiredModalOpen(true);
        }
      }
    };

    computeLimits();
    const interval = setInterval(computeLimits, 1000);
    return () => clearInterval(interval);
  }, [hasJoined, isFreeRoom, isPublicPod, isProUser, user?.id]);

  // Bộ đếm lùi 10s grace period khi hết thời gian
  useEffect(() => {
    if (!isFreeExpiredModalOpen) return;
    setGraceCountdown(10);
    const interval = setInterval(() => {
      setGraceCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          router.navigate('/rooms');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [isFreeExpiredModalOpen]);

  const formatCountdown = (totalSec: number) => {
    const m = Math.floor(totalSec / 60).toString().padStart(2, '0');
    const s = (totalSec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  // Danh sách các thành viên khác trong phòng học (hợp nhất từ Storage, Broadcast & Supabase Presence)
  // Tuyệt đối lọc bỏ chính bản thân người dùng và chỉ cho phép mỗi người xuất hiện DUY NHẤT 1 lần
  const otherParticipants = useMemo(() => {
    const map = new Map<
      string,
      { id: string; userId?: string; name: string; role: 'host' | 'member' | 'guest'; isMicOn?: boolean; isVideoOn?: boolean; avatar?: string; deviceType?: string; deviceLabel?: string }
    >();

    const isSelf = (p: { id?: string; userId?: string; role?: string; name?: string }) => {
      if (!p) return true;
      // Chỉ coi là Self khi trùng chính xác participantId của phiên/thiết bị này
      // (Cho phép cùng 1 tài khoản đăng nhập trên Laptop và Điện thoại đồng thời mà không bị ẩn hay đá nhau)
      return p.id === participantId;
    };

    // Tìm xem thành viên này đã tồn tại trong danh sách chưa (đối chiếu theo userId hoặc session prefix)
    const findExistingKey = (candidate: { id: string; userId?: string; name?: string }) => {
      for (const [k, v] of map.entries()) {
        // Trùng ID thiết bị chính xác
        if (candidate.id === v.id || candidate.id === k) return k;
      }
      return null;
    };

    const upsertPeer = (peer: {
      id: string;
      userId?: string;
      name: string;
      role: 'host' | 'member' | 'guest';
      isMicOn?: boolean;
      isVideoOn?: boolean;
      avatar?: string;
      deviceType?: string;
      deviceLabel?: string;
    }) => {
      if (!peer) return;
      const matchKey = findExistingKey(peer);
      // Dùng peer.id làm khóa phân giải duy nhất, KHÔNG dùng peer.userId để tránh thiết bị 2 hoặc 2 khách Free đè nhau
      const targetKey = matchKey || peer.id;
      const existing = map.get(targetKey);
      let displayName = peer.name || existing?.name || `Bạn học #${peer.id.slice(0, 5)}`;
      const isSameUserOtherDevice = Boolean(peer.userId) && Array.from(map.values()).some(
        (existingPeer) => existingPeer.id !== peer.id && existingPeer.userId && existingPeer.userId === peer.userId
      );
      if (isSameUserOtherDevice && !/(Máy \d|Điện thoại|Máy tính)/.test(displayName)) {
        displayName = `${displayName} (Thiết bị khác)`;
      }
      map.set(targetKey, {
        id: peer.id || existing?.id || targetKey,
        userId: peer.userId || existing?.userId,
        name: displayName,
        role: peer.role || existing?.role || 'member',
        isMicOn: peer.isMicOn !== undefined ? peer.isMicOn : existing?.isMicOn,
        isVideoOn: peer.isVideoOn !== undefined ? peer.isVideoOn : existing?.isVideoOn,
        avatar: peer.avatar || existing?.avatar,
        deviceType: peer.deviceType || existing?.deviceType,
        deviceLabel: peer.deviceLabel || existing?.deviceLabel
      });
    };

    // 1. Thành viên từ room.participants (lưu trong state/storage)
    if (room?.participants) {
      Object.values(room.participants).forEach((p) => {
        if (p && !isSelf(p)) {
          upsertPeer({
            id: p.id,
            userId: p.userId,
            name: p.name || `Bạn học #${p.id.slice(0, 5)}`,
            role: p.role || 'member',
            isMicOn: p.isMicOn,
            isVideoOn: p.isVideoOn,
            avatar: p.avatar,
            deviceType: (p as any).deviceType,
            deviceLabel: (p as any).deviceLabel
          });
        }
      });
    }

    // 2. Thành viên từ Supabase Presence
    Object.entries(presenceUsers).forEach(([id, p]) => {
      const pUserId = (p as any).userId || (p as any).user_id;
      if (!isSelf({ id, userId: pUserId, role: p.role, name: p.name })) {
        upsertPeer({
          id,
          userId: pUserId,
          name: p.name || `Bạn học #${id.slice(0, 5)}`,
          role: (p.role as any) || 'member',
          isMicOn: p.isMicOn,
          isVideoOn: p.isVideoOn,
          deviceType: (p as any).deviceType,
          deviceLabel: (p as any).deviceLabel
        });
      }
    });

    // 3. Bổ sung nếu có stream WebRTC nhận được mà chưa có trong danh sách
    Object.keys(remoteStreams).forEach((peerId) => {
      if (!isSelf({ id: peerId })) {
        const match = findExistingKey({ id: peerId });
        if (match) {
          const curr = map.get(match)!;
          curr.isVideoOn = true;
        } else {
          upsertPeer({
            id: peerId,
            name: `Bạn học #${peerId.slice(0, 5)}`,
            role: 'member',
            isVideoOn: true,
          });
        }
      }
    });

    return Array.from(map.values());
  }, [room?.participants, room?.hostUserId, presenceUsers, remoteStreams, participantId, user?.id, userRole, participantName]);

  // Dynamic Sorting: Ưu tiên Active Speaker (người đang nói) lên vị trí đầu tiên
  const sortedOtherParticipants = useMemo(() => {
    return [...otherParticipants].sort((a, b) => {
      const aSpeaking = Boolean(speakingMap[a.id]);
      const bSpeaking = Boolean(speakingMap[b.id]);
      if (aSpeaking && !bSpeaking) return -1;
      if (!aSpeaking && bSpeaking) return 1;
      return 0;
    });
  }, [otherParticipants, speakingMap]);

  // Responsive Video Grid: Tự động tính toán số cột và giới hạn độ rộng dựa trên tổng sĩ số 1 đến 10 học viên
  const gridLayoutClass = useMemo(() => {
    const count = sortedOtherParticipants.length + 1;
    if (count <= 1) {
      // 1 thành viên + 1 thẻ chờ mời bạn học = 2 ô ngang cân đối trên tablet/desktop
      return 'grid grid-cols-1 md:grid-cols-2 max-w-5xl mx-auto w-full';
    }
    if (count === 2) {
      return 'grid grid-cols-1 landscape:grid-cols-2 md:grid-cols-2 max-w-5xl mx-auto w-full';
    }
    if (count === 3) {
      return 'grid grid-cols-1 landscape:grid-cols-3 md:grid-cols-3 max-w-6xl mx-auto w-full';
    }
    if (count <= 4) {
      return 'grid grid-cols-1 landscape:grid-cols-2 sm:grid-cols-2 max-w-6xl mx-auto w-full';
    }
    if (count <= 6) {
      return 'grid grid-cols-2 md:grid-cols-3 max-w-7xl mx-auto w-full';
    }
    return 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 w-full';
  }, [sortedOtherParticipants.length]);

  // Hiển thị bóng phản ứng cảm xúc nổi
  const showReactionBubble = useCallback((emoji: string) => {
    const rx: FloatingReaction = {
      id: Math.random().toString(36).substring(2, 9),
      emoji,
      x: 25 + Math.floor(Math.random() * 50),
      duration: 2.2,
      delay: 0,
      size: 2.0
    };
    setFloatingReactions((prev) => [...prev, rx]);
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => r.id !== rx.id));
    }, 2200);
  }, []);

  // Hiệu ứng Cơn Mưa Thả Tim ngập màn hình (Heart Rain Effect độc quyền)
  const triggerHeartRain = useCallback((sender: string = participantName) => {
    setHeartRainSender(sender);
    const count = 48;
    const burst: FloatingReaction[] = [];
    const heartEmojis = ['💖', '❤️', '💕', '✨', '🌸', '🥰', '💗', '💞'];
    for (let i = 0; i < count; i++) {
      burst.push({
        id: `heart_${Date.now()}_${i}_${Math.random()}`,
        emoji: heartEmojis[Math.floor(Math.random() * heartEmojis.length)],
        x: 4 + Math.floor(Math.random() * 92),
        size: 1.3 + Math.random() * 1.5,
        duration: 2.5 + Math.random() * 2,
        delay: Math.random() * 1.2
      });
    }
    setFloatingReactions((prev) => [...prev, ...burst]);
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => !burst.some((b) => b.id === r.id)));
    }, 5500);
    setTimeout(() => {
      setHeartRainSender(null);
    }, 4500);
  }, [participantName]);

  const triggerHeartRainRef = useRef(triggerHeartRain);
  triggerHeartRainRef.current = triggerHeartRain;
  const showReactionBubbleRef = useRef(showReactionBubble);
  showReactionBubbleRef.current = showReactionBubble;

  const handleAdminActionReceived = useCallback((data: any) => {
    if (!data) return;
    // Xác minh người gửi là Host / Master Admin hợp lệ (chặn khách thường giả mạo gói Broadcast kick/mute/tặng PRO!)
    const issuerPeer = data.issuerPeerId ? presenceUsersRef.current[data.issuerPeerId] : null;
    const isIssuerMaster = Boolean(
      data.issuerEmail && (isMasterAdmin(data.issuerEmail) || isOwnerEmail(data.issuerEmail) || isLadyBoss(data.issuerEmail))
    );
    const isIssuerHost = Boolean(
      (data.issuerId && roomRef.current?.hostUserId && data.issuerId === roomRef.current.hostUserId) ||
      (data.issuerId && roomRef.current?.owner_id && data.issuerId === roomRef.current.owner_id) ||
      (data.issuerEmail && roomRef.current?.hostEmail && data.issuerEmail.toLowerCase() === roomRef.current.hostEmail.toLowerCase()) ||
      (issuerPeer && issuerPeer.role === 'host')
    );
    if (!isIssuerMaster && !isIssuerHost) {
      console.warn('[StudyRoom Security] Bỏ qua lệnh room-admin-action không có quyền hợp lệ:', data.action);
      return;
    }

    const isTargetMe =
      data.targetId === 'all' ||
      data.targetId === participantId ||
      (!data.targetId && user?.id && data.targetUserId === user.id);

    // Cập nhật cài đặt phòng realtime
    if (data.action === 'SETTINGS_UPDATED' && data.settings) {
      setRoom((prev) => prev ? { ...prev, settings: { ...prev.settings, ...data.settings } } : null);
      if (data.settings.allow_mic === false && !canManage) {
        setMicEnabled(false);
        if (localStreamRef.current) {
          localStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = false));
        }
      }
      if (data.settings.allow_screen_share === false && !canManage) {
        if (screenStreamRef.current) {
          screenStreamRef.current.getTracks().forEach((t) => t.stop());
          screenStreamRef.current = null;
        }
        setIsScreenSharing(false);
        if (localStreamRef.current && rtcManagerRef.current) {
          rtcManagerRef.current.setLocalStream(localStreamRef.current);
        }
      }
      setAdminNotice('Chủ phòng đã cập nhật quy tắc phòng học.');
      setTimeout(() => setAdminNotice(null), 4000);
      return;
    }

    if (!isTargetMe) return;

    if (data.action === 'FORCE_MUTE') {
      if (data.targetId === 'all' && canManage) return;
      setMicEnabled(false);
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = false));
      }
      setAdminNotice('Bạn đã bị Quản trị viên tắt Micro.');
      setTimeout(() => setAdminNotice(null), 5000);
    } else if (data.action === 'FORCE_STOP_SCREEN_SHARE') {
      if (data.targetId === 'all' && canManage) return;
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      setIsScreenSharing(false);
      if (localStreamRef.current && rtcManagerRef.current) {
        rtcManagerRef.current.setLocalStream(localStreamRef.current);
      }
      setAdminNotice('Chủ phòng đã tắt quyền chia sẻ màn hình.');
      setTimeout(() => setAdminNotice(null), 5000);
    } else if (data.action === 'KICK') {
      if (canManage) return;
      showAppToast('Bạn đã bị mời ra khỏi phòng học bởi Quản trị viên.', 'warning', 5000);
      router.navigate('/rooms');
    } else if (data.action === 'GIVEAWAY_PRO') {
      if (!isIssuerMaster) {
        console.warn('[StudyRoom Security] Từ chối GIVEAWAY_PRO không đến từ Master Admin.');
        return;
      }
      const months = data.durationMonths || 1;
      authService.upgradeToPro(months);
      setAdminNotice(`🎉 Bạn vừa được Chủ phòng tặng gói PRO ${months === 999 ? 'Trọn Đời' : months + ' Tháng'}!`);
      setTimeout(() => setAdminNotice(null), 8000);
    }
  }, [participantId, user?.id, canManage, router]);

  const handleAdminActionReceivedRef = useRef(handleAdminActionReceived);
  handleAdminActionReceivedRef.current = handleAdminActionReceived;

  const handleGiveawayPro = (target: { id: string; userId?: string; name: string }, durationMonths: number) => {
    const eventPayload = {
      action: 'GIVEAWAY_PRO',
      targetId: target.id,
      targetUserId: target.userId,
      durationMonths,
      issuerId: user?.id,
      issuerPeerId: participantId,
      issuerEmail: user?.email
    };
    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'room-admin-action',
        payload: eventPayload
      });
    }
    if (studyRoomService.broadcastChannel) {
      studyRoomService.broadcastChannel.postMessage({
        roomId,
        type: 'ADMIN_ACTION',
        ...eventPayload
      });
    }
    setSelectedMemberForAdmin(null);
    setAdminNotice(`Đã gửi tặng gói PRO (${durationMonths === 999 ? 'Trọn Đời' : durationMonths + ' Tháng'}) cho ${target.name}! 🎁`);
    setTimeout(() => setAdminNotice(null), 5000);
  };

  // Các thao tác Quản Trị Phòng (Host Controls)
  const handleToggleRoomSetting = async (key: keyof RoomSettings, val: boolean) => {
    if (!room || !user || !canManage) return;
    const newSettings: Partial<RoomSettings> = { [key]: val };
    const res = await roomService.updateRoomSettings(roomId, user, newSettings, channelRef.current);
    if (res.success && res.settings) {
      setRoom({ ...room, settings: res.settings });
      setAdminNotice(`Đã cập nhật cài đặt: ${key === 'allow_mic' ? 'Micro' : key === 'allow_screen_share' ? 'Chia sẻ màn hình' : 'Khóa phòng'}`);
      setTimeout(() => setAdminNotice(null), 3000);
    }
  };

  const handleSaveRoomDetails = () => {
    if (!room || !user || !canManage) return;
    const updates: any = {};
    if (editRoomTitle.trim()) updates.title = editRoomTitle.trim();
    updates.passcode = editRoomPasscode.trim() || null;
    const res = studyRoomService.updateRoom(roomId, user, updates);
    if (res.success && res.room) {
      setRoom(res.room);
      setAdminNotice('Đã cập nhật thông tin phòng thành công! ✨');
      setTimeout(() => setAdminNotice(null), 3000);
    }
  };

  const handleDeleteRoomPermanently = async () => {
    if (!room || !user || !canManage) return;
    const res = await studyRoomService.deleteRoom(roomId, user, channelRef.current);
    if (res.success) {
      await studyRoomService.teardownRoomSession({
        stream: localStreamRef.current,
        screenStream: screenStreamRef.current,
        rtcManager: rtcManagerRef.current,
        channel: channelRef.current
      });
      showAppToast('Đã xóa vĩnh viễn phòng học!', 'success');
      router.navigate('/rooms');
    } else {
      showAppToast(res.error || 'Lỗi khi xóa phòng.', 'error');
    }
  };

  const handleForceMute = (target: { id: string; userId?: string; name: string }) => {
    const eventPayload = {
      action: 'FORCE_MUTE',
      targetId: target.id,
      targetUserId: target.userId,
      issuerId: user?.id,
      issuerPeerId: participantId,
      issuerEmail: user?.email
    };
    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'room-admin-action',
        payload: eventPayload
      });
    }
    if (studyRoomService.broadcastChannel) {
      studyRoomService.broadcastChannel.postMessage({
        roomId,
        type: 'ADMIN_ACTION',
        ...eventPayload
      });
    }
    setSelectedMemberForAdmin(null);
    setAdminNotice(`Đã yêu cầu tắt Micro của ${target.name}. 🔇`);
    setTimeout(() => setAdminNotice(null), 5000);
  };

  const handleKickMember = (target: { id: string; userId?: string; name: string }) => {
    const eventPayload = {
      action: 'KICK',
      targetId: target.id,
      targetUserId: target.userId,
      issuerId: user?.id,
      issuerPeerId: participantId,
      issuerEmail: user?.email
    };
    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'room-admin-action',
        payload: eventPayload
      });
    }
    if (studyRoomService.broadcastChannel) {
      studyRoomService.broadcastChannel.postMessage({
        roomId,
        type: 'ADMIN_ACTION',
        ...eventPayload
      });
    }
    setSelectedMemberForAdmin(null);
    setAdminNotice(`Đã mời ${target.name} rời khỏi phòng học. 🚫`);
    setTimeout(() => setAdminNotice(null), 5000);
  };

  // Chỉ dọn session rác trùng chính xác participantId của tab này (KHÔNG xóa phiên cùng tài khoản ở thiết bị khác)
  useEffect(() => {
    if (!roomId || !participantId) return;
    const currentRoom = studyRoomService.getRoom(roomId);
    if (currentRoom && currentRoom.participants && currentRoom.participants[participantId]) {
      delete currentRoom.participants[participantId];
      studyRoomService.saveRoom(currentRoom);
      setRoom(currentRoom);
    }
  }, [roomId, participantId]);

  // Tự động dọn dẹp và gửi tín hiệu rời phòng khi unmount hoặc tắt tab (chống gửi peer-left trùng lặp)
  const hasLeftRef = useRef(false);
  useEffect(() => {
    const handleLeave = () => {
      if (hasJoined && roomId && participantId && !hasLeftRef.current) {
        hasLeftRef.current = true;
        try {
          channelRef.current?.send({
            type: 'broadcast',
            event: 'peer-left',
            payload: {
              peerId: participantId,
              userId: userRef.current?.id
            }
          });
        } catch {}
        studyRoomService.leaveParticipant(roomId, participantId);
      }
    };

    window.addEventListener('beforeunload', handleLeave);
    return () => {
      window.removeEventListener('beforeunload', handleLeave);
      handleLeave();
    };
  }, [hasJoined, roomId, participantId]);

  // Lắng nghe sự kiện đồng bộ thời gian thực qua BroadcastChannel và StorageEvent
  useEffect(() => {
    const handleBroadcast = (e: MessageEvent) => {
      const data = e.data;
      if (!data || data.roomId !== roomId) return;

      if (data.event === 'heart-rain') {
        triggerHeartRainRef.current(data.payload?.senderName || 'Nóc Nhà');
      } else if (data.event === 'room-timer-sync' && data.payload) {
        const syncData: RoomTimerSyncPayload = data.payload;
        const currentUserId = user?.id || participantId;
        if (syncData.senderId && syncData.senderId !== currentUserId && syncData.senderId !== participantId) {
          if (typeof syncData.remainingSeconds === 'number') {
            const now = getServerTime();
            const rawSentAt = syncData.serverSentAt || syncData.timestamp || now;
            const isPlausibleRecentTimestamp = rawSentAt > 1600000000000 && Math.abs(now - rawSentAt) < 86400000;
            const elapsed = syncData.isRunning && isPlausibleRecentTimestamp
              ? Math.max(0, Math.floor((now - rawSentAt) / 1000))
              : 0;
            const adjustedRemaining = Math.max(0, syncData.remainingSeconds - elapsed);
            setRoomRemainingSeconds(adjustedRemaining);
          }
          if (typeof syncData.isRunning === 'boolean') {
            setIsRoomRunning(syncData.isRunning);
          }
          if (syncData.phase && (syncData.phase === 'work' || syncData.phase === 'shortBreak' || syncData.phase === 'longBreak')) {
            setRoomPhase(syncData.phase);
          }
        }
      } else if (data.event === 'chat-message' && data.payload?.text) {
        appendMessageSafe(data.payload);
        if (!isChatOpenRef.current) {
          setHasUnreadChat(true);
        }
      } else if (data.event === 'room-reaction' && data.payload?.emoji) {
        showReactionBubbleRef.current(data.payload.emoji);
      } else if (data.type === 'ADMIN_ACTION') {
        handleAdminActionReceived(data);
      } else if (data.type === 'YOUTUBE_SYNC' && data.videoId) {
        setYoutubeVideoId(data.videoId);
        setIsYouTubeWidgetOpen(true);
      } else if (data.type === 'ROOM_CLOSED') {
        showAppToast('Phòng học đã được đóng bởi chủ phòng.', 'info', 5000);
        router.navigate('/rooms');
      } else if (data.type === 'ROOM_DELETED') {
        showAppToast('Phòng học này đã bị xóa bởi chủ phòng.', 'warning', 5000);
        router.navigate('/rooms');
      } else if (data.type === 'ROOM_STATE_UPDATED' || data.type === 'ROOM_UPDATED') {
        if (data.room) setRoom(data.room);
      } else if (data.type === 'INVITE_TOKEN_REVOKED') {
        const refreshed = studyRoomService.getRoom(roomId);
        if (refreshed) setRoom(refreshed);
      } else if (data.type === 'PARTICIPANT_JOINED' || data.type === 'PARTICIPANT_LEFT') {
        const refreshed = studyRoomService.getRoom(roomId);
        if (refreshed) setRoom(refreshed);
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'pomodoro_study_rooms_store') {
        const refreshed = studyRoomService.getRoom(roomId);
        if (refreshed) setRoom(refreshed);
      }
    };

    studyRoomService.broadcastChannel?.addEventListener('message', handleBroadcast);
    window.addEventListener('storage', handleStorage);
    return () => {
      studyRoomService.broadcastChannel?.removeEventListener('message', handleBroadcast);
      window.removeEventListener('storage', handleStorage);
    };
  }, [roomId, router]);

  // =========================================================================
  // SILENT DISCONNECTION & BACKGROUND HEARTBEAT RESILIENCE (V8.1)
  // Bắt sự kiện visibilitychange & online để tự động khôi phục kênh Realtime & WebRTC
  // và khởi tạo Web Worker heartbeat để không bị browser throttle khi chạy nền
  // =========================================================================
  const handleBackgroundRecovery = useCallback(async () => {
    if (!hasJoined || !roomId || !channelRef.current) return;
    if (import.meta.env.DEV) console.log('[Meet Background Recovery] Kiểm tra trạng thái kênh Realtime:', channelRef.current.state);

    if (channelRef.current.state === 'closed' || channelRef.current.state === 'errored') {
      try {
        if (import.meta.env.DEV) console.log('[Meet Background Recovery] Kênh bị ngắt khi chạy nền -> Reconnecting...');
        if (typeof channelRef.current.forceReconnect === 'function') {
          channelRef.current.forceReconnect();
        } else {
          await channelRef.current.subscribe();
        }
        await channelRef.current.track({
          userId: userRef.current?.id || 'guest',
          clientSessionId,
          displayName: participantNameRef.current,
          avatar: userRef.current?.avatarUrl || '',
          role: userRoleRef.current,
          isMicOn: micEnabledRef.current,
          isVideoOn: cameraEnabledRef.current,
          deviceType,
          deviceLabel,
          joinedAt: Date.now()
        });
      } catch (err) {
        console.warn('[Meet Background Recovery] Lỗi re-subscribe:', err);
      }
    } else if (channelRef.current.state === 'joined') {
      try {
        await channelRef.current.track({
          userId: user?.id || 'guest',
          clientSessionId,
          displayName: participantName,
          avatar: user?.avatarUrl || '',
          role: userRole,
          isMicOn: micEnabled,
          isVideoOn: cameraEnabled,
          deviceType,
          deviceLabel,
          joinedAt: Date.now()
        });
      } catch {}
    }

    try {
      channelRef.current.send({
        type: 'broadcast',
        event: 'room-timer-sync-request',
        payload: { fromPeerId: participantId, timestamp: Date.now() }
      });
    } catch {}

    if (rtcManagerRef.current) {
      rtcManagerRef.current.checkAndRecoverStalePeers();
    }
  }, [hasJoined, roomId, user?.id, clientSessionId, participantName, userRole, micEnabled, cameraEnabled, participantId]);

  useEffect(() => {
    if (!hasJoined) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleBackgroundRecovery();
      }
    };

    const handleOnline = () => {
      if (import.meta.env.DEV) console.log('[Meet Network] Thiết bị đã online trở lại, khôi phục phòng học...');
      handleBackgroundRecovery();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    let worker: Worker | null = null;
    let workerUrl: string | null = null;
    try {
      if (typeof window !== 'undefined' && typeof Blob !== 'undefined' && typeof Worker !== 'undefined') {
        const workerBlob = new Blob([
          'let timer = null; self.onmessage = function(e) { if (e.data === "start") { if (timer) clearInterval(timer); timer = setInterval(function() { self.postMessage("tick"); }, 15000); } else if (e.data === "stop") { if (timer) clearInterval(timer); timer = null; } };'
        ], { type: 'application/javascript' });
        workerUrl = URL.createObjectURL(workerBlob);
        worker = new Worker(workerUrl);
        worker.onmessage = () => {
          if (channelRef.current && channelRef.current.state === 'joined') {
            try {
              channelRef.current.send({
                type: 'broadcast',
                event: 'p2p-keepalive',
                payload: { fromPeerId: participantId, timestamp: Date.now() }
              });
            } catch {}
          }
        };
        worker.postMessage('start');
      }
    } catch (err) {
      console.debug('[Meet] Web Worker heartbeat fallback:', err);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      if (worker) {
        worker.postMessage('stop');
        worker.terminate();
      }
      if (workerUrl) URL.revokeObjectURL(workerUrl);
    };
  }, [hasJoined, handleBackgroundRecovery, participantId]);

  // V8.1 (Feature 16): Tự động ducking mixer / custom music khi trong phòng học có luồng đàm thoại thoại (VOICE_COMMUNICATION)
  useEffect(() => {
    if (!hasJoined) return;
    const isVoiceActive =
      micEnabled ||
      Object.values(remoteStreams).some(
        (s) => s && typeof s.getAudioTracks === 'function' && s.getAudioTracks().some((t) => t.enabled)
      );
    useAudioStore.getState().duckForVoice(isVoiceActive);
    return () => {
      useAudioStore.getState().duckForVoice(false);
    };
  }, [hasJoined, micEnabled, remoteStreams]);

  // Khởi tạo WebRTC Connection Manager & Supabase Realtime Channel sau khi đã tham gia phòng
  useEffect(() => {
    if (!hasJoined || !roomId || !participantId) return;

    const channel = supabase.channel(`room:${roomId}`, {
      config: {
        presence: { key: participantId }
      }
    });
    channelRef.current = channel;

    const manager = new WebRTCConnectionManager(channel, participantId, {
      onRemoteStream: (peerId, stream) => {
        setRemoteStreams((prev) => ({ ...prev, [peerId]: stream }));
      },
      onConnectionStateChange: (peerId, state) => {
        setPeerConnStates((prev) => (prev[peerId] === state ? prev : { ...prev, [peerId]: state }));
      },
      onPeerLeave: (peerId) => {
        setPeerConnStates((prev) => {
          if (!prev[peerId]) return prev;
          const next = { ...prev };
          delete next[peerId];
          return next;
        });
        setRemoteStreams((prev) => {
          if (!prev[peerId]) return prev;
          const next = { ...prev };
          delete next[peerId];
          return next;
        });
        setPresenceUsers((prev) => {
          if (!prev[peerId]) return prev;
          const next = { ...prev };
          delete next[peerId];
          return next;
        });
        setRoom((prevRoom) => {
          if (!prevRoom?.participants || !prevRoom.participants[peerId]) return prevRoom;
          const nextParts = { ...prevRoom.participants };
          delete nextParts[peerId];
          return { ...prevRoom, participants: nextParts };
        });
        setSpeakingMap((prev) => {
          if (!prev[peerId]) return prev;
          const next = { ...prev };
          delete next[peerId];
          return next;
        });
        const entry = analysersRef.current.get(peerId);
        if (entry) {
          try {
            entry.source.disconnect();
          } catch {
            // Ignored
          }
          analysersRef.current.delete(peerId);
        }
      }
    });

    rtcManagerRef.current = manager;

    if (localStreamRef.current) {
      manager.setLocalStream(localStreamRef.current);
    }

    const cancelPendingLeave = (peerId: string) => {
      const existing = presenceLeaveTimersRef.current.get(peerId);
      if (existing) {
        clearTimeout(existing);
        presenceLeaveTimersRef.current.delete(peerId);
      }
    };

    const removeDepartedPeer = (peerId: string) => {
      lastHeartbeatMapRef.current.delete(peerId);
      notifiedPeersRef.current.delete(peerId);
      cancelPendingLeave(peerId);
      setRemoteRecorders((prev) => {
        if (!prev[peerId]) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
      manager.closeConnection(peerId);
      if (presenceUsersRef.current[peerId]) {
        const nextRef = { ...presenceUsersRef.current };
        delete nextRef[peerId];
        presenceUsersRef.current = nextRef;
      }
      setPresenceUsers((prev) => {
        if (!prev[peerId]) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
      setRemoteStreams((prev) => {
        if (!prev[peerId]) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
      setRoom((prevRoom) => {
        if (!prevRoom?.participants || !prevRoom.participants[peerId]) return prevRoom;
        const nextParts = { ...prevRoom.participants };
        delete nextParts[peerId];
        return { ...prevRoom, participants: nextParts };
      });
      setSpeakingMap((prev) => {
        if (!prev[peerId]) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
    };

    const showJoinToastOnce = (peerId: string, peerName: string) => {
      if (!peerId || peerId === participantId) return;
      if (Date.now() < initialSyncSuppressionUntilRef.current) {
        notifiedPeersRef.current.add(peerId);
        return;
      }
      if (notifiedPeersRef.current.has(peerId)) return;
      notifiedPeersRef.current.add(peerId);
      if (peerJoinToastTimerRef.current) {
        clearTimeout(peerJoinToastTimerRef.current);
      }
      setPeerJoinToast(`${peerName} vừa vào phòng học`);
      playGentleDing();
      peerJoinToastTimerRef.current = setTimeout(() => {
        setPeerJoinToast(null);
        peerJoinToastTimerRef.current = null;
      }, 4000);
    };

    // Đồng bộ danh sách presence và chủ động kết nối WebRTC Full-Mesh với các peer
    const syncPeers = () => {
      const state = channel.presenceState();
      const now = Date.now();
      const isInitialSync = now < initialSyncSuppressionUntilRef.current;
      const prev = presenceUsersRef.current;
      const updated: Record<string, any> = {};
      const activePeerIds: string[] = [];

      Object.entries(state).forEach(([key, presences]) => {
        if (presences && presences.length > 0) {
          const p = presences[0] as any;
          const prevEntry = prev[key] as any;
          updated[key] = {
            id: key,
            userId: p.userId || p.user_id || prevEntry?.userId,
            name: p.displayName || prevEntry?.name || `Bạn học #${key.slice(0, 5)}`,
            avatar: p.avatar || prevEntry?.avatar,
            role: p.role || prevEntry?.role || 'member',
            isMicOn: p.isMicOn !== undefined ? p.isMicOn : prevEntry?.isMicOn,
            isVideoOn: p.isVideoOn !== undefined ? p.isVideoOn : prevEntry?.isVideoOn,
            deviceType: p.deviceType || prevEntry?.deviceType,
            deviceLabel: p.deviceLabel || prevEntry?.deviceLabel
          };
          if (key !== participantId) {
            cancelPendingLeave(key);
            activePeerIds.push(key);
            if (isInitialSync) {
              notifiedPeersRef.current.add(key);
            }
            if (!lastHeartbeatMapRef.current.has(key)) {
              lastHeartbeatMapRef.current.set(key, now);
            }
          }
        }
      });

      // Giữ lại peer vừa chào qua peer-announce/heartbeat trong 10s nếu Presence chưa đồng bộ kịp
      Object.entries(prev).forEach(([key, val]) => {
        if (key === participantId || updated[key]) return;
        const lastSeen = lastHeartbeatMapRef.current.get(key) || 0;
        if (now - lastSeen < 10000) {
          updated[key] = val;
          activePeerIds.push(key);
        }
      });

      presenceUsersRef.current = updated;
      setPresenceUsers(updated);
      manager.syncMeshPeers(activePeerIds);
    };

    channel.on('presence', { event: 'sync' }, syncPeers);

    // Lắng nghe người mới vào phòng qua Presence (khử trùng lặp toast + hủy timer leave nếu quay lại)
    channel.on('presence', { event: 'join' }, (payload: any) => {
      syncPeers();
      const newPresences = payload?.newPresences || [];
      newPresences.forEach((presence: { key?: string; user_id?: string; userId?: string; displayName?: string; name?: string }) => {
        const peerId = presence.key || payload?.key;
        if (peerId && peerId !== participantId) {
          cancelPendingLeave(peerId);
          lastHeartbeatMapRef.current.set(peerId, Date.now());
          const peerName = presence.displayName || presence.name || `Bạn học #${peerId.slice(0, 5)}`;
          showJoinToastOnce(peerId, peerName);
        }
      });
    });

    // Dọn dẹp kết nối sau 4 giây ân hạn để tránh rớt P2P / nhấp nháy khi presence chập chờn hoặc cập nhật metadata
    channel.on('presence', { event: 'leave' }, (payload: any) => {
      const leftPresences = payload?.leftPresences || [];
      leftPresences.forEach((presence: { key?: string; user_id?: string; userId?: string }) => {
        const peerId = presence.key || payload?.key;
        if (peerId && peerId !== participantId) {
          cancelPendingLeave(peerId);
          const timer = setTimeout(() => {
            presenceLeaveTimersRef.current.delete(peerId);
            const currentState = channel.presenceState();
            if (currentState && currentState[peerId]?.length > 0) {
              return;
            }
            removeDepartedPeer(peerId);
          }, 4000);
          presenceLeaveTimersRef.current.set(peerId, timer);
        }
      });
    });

    // Lắng nghe gói tin Heartbeat từ các bạn học khác (chu kỳ 15s)
    channel.on('broadcast', { event: 'peer-heartbeat' }, (payload: any) => {
      const data = payload?.payload || payload;
      if (data?.peerId && data.peerId !== participantId) {
        cancelPendingLeave(data.peerId);
        lastHeartbeatMapRef.current.set(data.peerId, Date.now());
      }
    });

    // Lắng nghe gói tin NAT Keep-Alive P2P
    channel.on('broadcast', { event: 'p2p-keepalive' }, (payload: any) => {
      const data = payload?.payload || payload;
      const fromId = data?.fromPeerId || data?.peerId;
      if (fromId && fromId !== participantId) {
        cancelPendingLeave(fromId);
        lastHeartbeatMapRef.current.set(fromId, Date.now());
      }
    });

    // Lắng nghe tín hiệu chào phòng và đồng bộ danh sách thành viên hai chiều tức thì
    channel.on('broadcast', { event: 'peer-announce' }, (payload: any) => {
      const data = payload?.payload || payload;
      if (data?.peerId && data.peerId !== participantId) {
        cancelPendingLeave(data.peerId);
        lastHeartbeatMapRef.current.set(data.peerId, Date.now());
        const peerName = data.displayName || `Bạn học #${data.peerId.slice(0, 5)}`;
        const updatedPresence = {
          ...presenceUsersRef.current,
          [data.peerId]: {
            id: data.peerId,
            userId: data.userId,
            name: peerName,
            avatar: data.avatar,
            role: data.role || 'member',
            isMicOn: data.isMicOn,
            isVideoOn: data.isVideoOn,
            deviceType: data.deviceType,
            deviceLabel: data.deviceLabel
          }
        };
        presenceUsersRef.current = updatedPresence;
        setPresenceUsers(updatedPresence);
        manager.syncMeshPeers(Object.keys(updatedPresence).filter((k) => k !== participantId));

        if (data.isGreeting) {
          showJoinToastOnce(data.peerId, peerName);
          channel.send({
            type: 'broadcast',
            event: 'peer-announce',
            payload: {
              peerId: participantId,
              userId: userRef.current?.id,
              displayName: participantNameRef.current,
              avatar: userRef.current?.avatarUrl || '',
              role: userRoleRef.current,
              isMicOn: micEnabledRef.current,
              isVideoOn: cameraEnabledRef.current,
              deviceType,
              deviceLabel,
              isGreeting: false
            }
          });
        }
      }
    });

    // Lắng nghe tín hiệu chủ động rời phòng từ thành viên khác (chỉ xóa đúng peerId, KHÔNG xóa thiết bị khác cùng userId!)
    channel.on('broadcast', { event: 'peer-left' }, (payload: any) => {
      const data = payload?.payload || payload;
      const peerId = data?.peerId;
      if (peerId && peerId !== participantId) {
        removeDepartedPeer(peerId);
      }
    });

    // Lắng nghe tin nhắn phòng học thời gian thực (Broadcast + Postgres Changes fallback)
    channel.on('broadcast', { event: 'chat-message' }, (payload: any) => {
      const msg = payload?.payload || payload;
      if (msg?.text) {
        appendMessageSafe(msg);
        if (!isChatOpenRef.current) {
          setHasUnreadChat(true);
        }
      }
    });

    const isUuidRoom = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roomId);
    if (isUuidRoom) {
      channel.on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'room_messages',
          filter: `room_id=eq.${roomId}`
        },
        (payload: any) => {
          const row = payload?.new;
          if (!row?.content) return;
          const senderProfile = Object.values(presenceUsersRef.current).find((u: any) => u?.userId === row.sender_user_id);
          const currentUserId = userRef.current?.id;
          const time = row.created_at
            ? new Date(row.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
            : new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
          appendMessageSafe({
            id: row.id,
            clientMessageId: row.client_message_id,
            sender: (senderProfile as any)?.name || (row.sender_user_id === currentUserId ? participantNameRef.current : 'Bạn học'),
            senderId: (senderProfile as any)?.id || row.sender_user_id,
            text: row.content,
            time
          });
          if (!isChatOpenRef.current && row.sender_user_id !== currentUserId) {
            setHasUnreadChat(true);
          }
        }
      );
    }

    // Lắng nghe trạng thái Mic / Camera / Giơ tay của peer (<50ms tức thì)
    channel.on('broadcast', { event: 'peer-media-state' }, (payload: any) => {
      const data = payload?.payload || payload;
      if (data?.peerId && data.peerId !== participantId) {
        setPresenceUsers((prev) => {
          if (!prev[data.peerId]) return prev;
          return {
            ...prev,
            [data.peerId]: {
              ...prev[data.peerId],
              ...(typeof data.avatar === 'string' ? { avatar: data.avatar } : {}),
              isMicOn: data.isMicOn,
              isVideoOn: data.isVideoOn
            }
          };
        });
      }
    });

    // Lắng nghe trạng thái ghi âm từ các thành viên khác (minh bạch quyền riêng tư)
    channel.on('broadcast', { event: 'recording-state' }, (payload: any) => {
      const data = payload?.payload || payload;
      if (!data?.peerId || data.peerId === participantId) return;
      setRemoteRecorders((prev) => {
        const next = { ...prev };
        if (data.isRecording) {
          next[data.peerId] = { peerId: data.peerId, peerName: data.peerName || 'Bạn học' };
        } else {
          delete next[data.peerId];
        }
        return next;
      });
    });

    // Lắng nghe trạng thái nói (Active Speaker VAD) của peer
    channel.on('broadcast', { event: 'user-speaking' }, (payload: any) => {
      const data = payload?.payload || payload;
      if (data?.peerId && data.peerId !== participantId) {
        if (data.isSpeaking) {
          lastSpokeMapRef.current[data.peerId] = Date.now();
        }
        setSpeakingMap((prev) => ({
          ...prev,
          [data.peerId]: Boolean(data.isSpeaking)
        }));
      }
    });

    // Lắng nghe hiệu ứng Thả Tim ngập màn hình & Cảm xúc từ các bạn học khác
    channel.on('broadcast', { event: 'heart-rain' }, (payload: any) => {
      const sender = payload?.payload?.senderName || payload?.senderName || 'Nóc Nhà';
      triggerHeartRainRef.current?.(sender);
    });

    channel.on('broadcast', { event: 'room-reaction' }, (payload: any) => {
      const data = payload?.payload || payload;
      if (data?.emoji) {
        showReactionBubbleRef.current?.(data.emoji);
      }
    });

    channel.on('broadcast', { event: 'youtube-sync' }, (payload: any) => {
      const data = payload?.payload || payload;
      if (data?.videoId) {
        setYoutubeVideoId(data.videoId);
        setIsYouTubeWidgetOpen(true);
      }
    });

    channel.on('broadcast', { event: 'room-admin-action' }, (payload: any) => {
      const data = payload?.payload || payload;
      handleAdminActionReceivedRef.current(data);
    });

    // Lắng nghe yêu cầu đồng bộ lại đồng hồ phòng học khi có bạn học quay lại từ background
    channel.on('broadcast', { event: 'room-timer-sync-request' }, () => {
      if (userRoleRef.current === 'host' || isRoomRunningRef.current) {
        broadcastRoomTimer({
          action: 'SYNC',
          senderId: participantId,
          remainingSeconds: roomRemainingSecondsRef.current,
          isRunning: isRoomRunningRef.current,
          phase: roomPhaseRef.current,
          timestamp: Date.now(),
          serverSentAt: getServerTime()
        });
      }
    });

    // Lắng nghe sự kiện đồng bộ Pomodoro thời gian thực từ Host / bạn học
    channel.on('broadcast', { event: 'room-timer-sync' }, (payload: any) => {
      const data: RoomTimerSyncPayload = payload?.payload || payload;
      if (!data) return;
      const currentUserId = userRef.current?.id || participantId;
      if (data.senderId && data.senderId !== currentUserId && data.senderId !== participantId) {
        if (roomRef.current?.hostOnlyTimer) {
          const senderPeer = Object.values(presenceUsersRef.current).find((p: any) => p?.id === data.senderId || p?.userId === data.senderId);
          const isAuth =
            studyRoomService.isTimerActionAuthorized(roomRef.current, { id: data.senderId, userId: (senderPeer as any)?.userId || data.senderId }) ||
            (senderPeer as any)?.role === 'host';
          if (!isAuth) return;
        }
        if (typeof data.remainingSeconds === 'number') {
          const now = getServerTime();
          const rawSentAt = data.serverSentAt || data.timestamp || now;
          const isPlausibleRecentTimestamp = rawSentAt > 1600000000000 && Math.abs(now - rawSentAt) < 86400000;
          const elapsed = data.isRunning && isPlausibleRecentTimestamp
            ? Math.max(0, Math.floor((now - rawSentAt) / 1000))
            : 0;
          const adjustedRemaining = Math.max(0, data.remainingSeconds - elapsed);
          setRoomRemainingSeconds(adjustedRemaining);
        }
        if (typeof data.isRunning === 'boolean') {
          setIsRoomRunning(data.isRunning);
        }
        if (data.phase && (data.phase === 'work' || data.phase === 'shortBreak' || data.phase === 'longBreak')) {
          setRoomPhase(data.phase);
        }
      }
    });

    // Lắng nghe sự kiện vòng đời phòng học (Host đóng phòng hoặc xóa vĩnh viễn) — xác minh hostUserId hợp lệ!
    channel.on('broadcast', { event: 'room-lifecycle-action' }, async (payload: any) => {
      const data = payload?.payload || payload;
      if (data?.action === 'ROOM_CLOSED' || data?.action === 'ROOM_DELETED') {
        const expectedHost = roomRef.current?.hostUserId;
        if (expectedHost && data.hostUserId && data.hostUserId !== expectedHost) {
          console.warn('[StudyRoom Security] Bỏ qua room-lifecycle-action sai hostUserId.');
          return;
        }
        await studyRoomService.teardownRoomSession({
          stream: localStreamRef.current,
          screenStream: screenStreamRef.current,
          rtcManager: rtcManagerRef.current,
          channel: channelRef.current
        });
        showAppToast(data.action === 'ROOM_CLOSED' ? 'Phòng học đã được đóng bởi chủ phòng.' : 'Phòng học này đã bị xóa bởi chủ phòng.', 'info', 5000);
        router.navigate('/rooms');
      }
    });

    channel.on('broadcast', { event: 'ROOM_CLOSED' }, async () => {
      await studyRoomService.teardownRoomSession({
        stream: localStreamRef.current,
        screenStream: screenStreamRef.current,
        rtcManager: rtcManagerRef.current,
        channel: channelRef.current
      });
      showAppToast('Phòng học đã được đóng bởi chủ phòng.', 'info', 5000);
      router.navigate('/rooms');
    });

    channel.on('broadcast', { event: 'ROOM_DELETED' }, async () => {
      await studyRoomService.teardownRoomSession({
        stream: localStreamRef.current,
        screenStream: screenStreamRef.current,
        rtcManager: rtcManagerRef.current,
        channel: channelRef.current
      });
      showAppToast('Phòng học này đã bị xóa bởi chủ phòng.', 'warning', 5000);
      router.navigate('/rooms');
    });

    // Đồng bộ sĩ số lên kênh lobby duy nhất cho 10 phòng công khai (/rooms)
    const lobbyChannel = roomId.startsWith('pod-free-')
      ? supabase.channel('lobby:public-pods', { config: { presence: { key: `${roomId}:${participantId}` } } })
      : null;

    if (lobbyChannel) {
      lobbyChannel.subscribe(async (st) => {
        if (st === 'SUBSCRIBED') {
          try {
            await lobbyChannel.track({ roomId, participantId });
          } catch {}
        }
      });
    }

    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        try {
          const initialPayload = {
            userId: userRef.current?.id,
            displayName: participantNameRef.current,
            avatar: userRef.current?.avatarUrl || '',
            role: userRoleRef.current,
            isMicOn: micEnabledRef.current,
            isVideoOn: cameraEnabledRef.current,
            deviceType,
            deviceLabel
          };
          lastTrackSignatureRef.current = JSON.stringify(initialPayload);
          await channel.track(initialPayload);
        } catch {
          // ignore track error
        }

        channel.send({
          type: 'broadcast',
          event: 'peer-announce',
          payload: {
            peerId: participantId,
            userId: userRef.current?.id,
            displayName: participantNameRef.current,
            avatar: userRef.current?.avatarUrl || '',
            role: userRoleRef.current,
            isMicOn: micEnabledRef.current,
            isVideoOn: cameraEnabledRef.current,
            deviceType,
            deviceLabel,
            isGreeting: true
          }
        });
      }
    });

    // Dự phòng bắt tay WebRTC với các thành viên trong room.participants
    if (room?.participants) {
      Object.keys(room.participants).forEach((peerId) => {
        if (peerId !== participantId && participantId > peerId) {
          manager.callPeer(peerId);
        }
      });
    }

    // Lắng nghe sự kiện khôi phục mạng Online để tự động thực hiện ICE Restart
    const handleOnline = () => {
      if (import.meta.env.DEV) console.log('[StudyRoom] Khôi phục mạng Online, tự động khởi động lại WebRTC ICE cho toàn bộ peers...');
      rtcManagerRef.current?.restartAllPeers();
    };
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('online', handleOnline);
      if (peerJoinToastTimerRef.current) {
        clearTimeout(peerJoinToastTimerRef.current);
        peerJoinToastTimerRef.current = null;
      }
      presenceLeaveTimersRef.current.forEach((timer) => clearTimeout(timer));
      presenceLeaveTimersRef.current.clear();
      studyRoomService.teardownRoomSession({
        stream: null,
        screenStream: screenStreamRef.current,
        rtcManager: manager,
        channel
      }).catch(() => {});
      if (manager && typeof manager.destroy === 'function') {
        manager.destroy();
      }
      rtcManagerRef.current = null;
      channelRef.current = null;
      if (channel && supabase && typeof supabase.removeChannel === 'function') {
        void supabase.removeChannel(channel);
      }
      if (lobbyChannel && supabase && typeof supabase.removeChannel === 'function') {
        void supabase.removeChannel(lobbyChannel);
      }
    };
  }, [hasJoined, roomId, participantId]);

  // Đồng bộ trạng thái Media / Danh tính lên Supabase Presence & Broadcast tức thì (bỏ qua nếu payload không đổi)
  useEffect(() => {
    if (!hasJoined || !channelRef.current) return;

    const trackPayload = {
      userId: user?.id,
      displayName: participantName,
      avatar: user?.avatarUrl || '',
      role: userRole,
      isMicOn: micEnabled,
      isVideoOn: cameraEnabled,
      deviceType,
      deviceLabel
    };
    const nextSignature = JSON.stringify(trackPayload);
    if (lastTrackSignatureRef.current !== nextSignature) {
      lastTrackSignatureRef.current = nextSignature;
      channelRef.current.track(trackPayload);
    }

    try {
      channelRef.current.send({
        type: 'broadcast',
        event: 'peer-media-state',
        payload: {
          avatar: user?.avatarUrl || '',
          peerId: participantId,
          isMicOn: micEnabled,
          isVideoOn: cameraEnabled,
          isHandRaised,
          deviceType,
          deviceLabel
        }
      });
    } catch {
      // Ignored
    }
  }, [hasJoined, participantId, user?.id, user?.avatarUrl, participantName, userRole, micEnabled, cameraEnabled, isHandRaised, deviceType, deviceLabel]);

  // Giữ sáng màn hình trên điện thoại khi đang trong phòng học (Screen Wake Lock API)
  useEffect(() => {
    if (!hasJoined || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let sentinel: any = null;
    let cancelled = false;

    const requestLock = async () => {
      try {
        if (cancelled || document.hidden) return;
        sentinel = await (navigator as any).wakeLock.request('screen');
        if (!cancelled) setWakeLockActive(true);
        sentinel?.addEventListener?.('release', () => {
          if (!cancelled) setWakeLockActive(false);
        });
      } catch {
        if (!cancelled) setWakeLockActive(false);
      }
    };

    void requestLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') void requestLock();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      setWakeLockActive(false);
      try {
        void sentinel?.release?.();
      } catch {}
    };
  }, [hasJoined]);

  // Thu thập telemetry chẩn đoán khi mở phòng với ?debug=1
  useEffect(() => {
    if (!hasJoined || !isDebugMode) return;
    const poll = async () => {
      const snaps = await rtcManagerRef.current?.getDiagnostics();
      if (snaps) setDebugSnapshots(snaps);
    };
    void poll();
    const t = setInterval(() => { void poll(); }, 2500);
    return () => clearInterval(t);
  }, [hasJoined, isDebugMode]);

  const handleManualReconnect = useCallback(() => {
    if (isManualReconnecting) return;
    setIsManualReconnecting(true);
    void handleBackgroundRecovery();
    rtcManagerRef.current?.restartAllPeers();
    setTimeout(() => setIsManualReconnecting(false), 3000);
  }, [isManualReconnecting, handleBackgroundRecovery]);

  const overallConnHealth = useMemo<'idle' | 'connected' | 'connecting' | 'degraded'>(() => {
    if (otherParticipants.length === 0) return 'idle';
    const states = otherParticipants.map((p) => peerConnStates[p.id]).filter(Boolean);
    if (states.some((s) => s === 'failed' || s === 'disconnected')) return 'degraded';
    if (states.length === 0 || states.some((s) => s === 'new' || s === 'connecting')) return 'connecting';
    return 'connected';
  }, [otherParticipants, peerConnStates]);

  // Chu kỳ Heartbeat (15s) và Quét dọn Zombie Sessions (> 90s) bảo vệ mạng Mobile/4G/Wi-Fi
  useEffect(() => {
    if (!hasJoined) return;

    // Heartbeat khởi động ban đầu
    studyRoomService.heartbeatParticipant(roomId, participantId);

    const heartbeatInterval = setInterval(() => {
      // 1. Cập nhật heartbeat cục bộ trong studyRoomService
      studyRoomService.heartbeatParticipant(roomId, participantId);

      // 2. Phát sóng Heartbeat tới tất cả các bạn học qua Realtime Broadcast
      // (KHÔNG gọi channel.track lặp mỗi 15s để tránh presence_diff leave/join gây giật & toast ảo)
      if (channelRef.current) {
        channelRef.current.send({
          type: 'broadcast',
          event: 'peer-heartbeat',
          payload: {
            peerId: participantId,
            userId: user?.id,
            timestamp: Date.now()
          }
        });
      }
    }, 15000); // 15 giây gửi 1 lần theo yêu cầu

    // Quét dọn Zombie timeout (tối thiểu 90 giây) định kỳ mỗi 10 giây
    const zombieSweepInterval = setInterval(() => {
      const now = Date.now();
      const ZOMBIE_TIMEOUT_MS = 90000; // Ngưỡng 90 giây tuyệt đối

      // Dọn dẹp trong studyRoomService
      studyRoomService.cleanupZombieParticipants(roomId, ZOMBIE_TIMEOUT_MS);

      // Dọn dẹp trong state nếu một peer thực sự bặt vô âm tín quá 90s
      setPresenceUsers((prev) => {
        let changed = false;
        const next = { ...prev };
        Object.keys(next).forEach((pid) => {
          if (pid === participantId) return;
          const lastSeen = lastHeartbeatMapRef.current.get(pid);
          if (lastSeen && now - lastSeen > ZOMBIE_TIMEOUT_MS) {
            console.warn(`[StudyRoom] Peer ${pid} không có heartbeat quá 90s -> Dọn dẹp khỏi phòng.`);
            delete next[pid];
            changed = true;
            rtcManagerRef.current?.closeConnection(pid);
          }
        });
        return changed ? next : prev;
      });

      setRemoteStreams((prev) => {
        let changed = false;
        const next = { ...prev };
        Object.keys(next).forEach((pid) => {
          if (pid === participantId) return;
          const lastSeen = lastHeartbeatMapRef.current.get(pid);
          if (lastSeen && now - lastSeen > ZOMBIE_TIMEOUT_MS) {
            delete next[pid];
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }, 10000);

    return () => {
      clearInterval(heartbeatInterval);
      clearInterval(zombieSweepInterval);
    };
  }, [hasJoined, roomId, participantId, user?.id, participantName, userRole, micEnabled, cameraEnabled]);

  // Request & manage local media stream (chỉ re-acquire khi đổi thiết bị/chất lượng/xử lý âm thanh; bật/tắt mic/cam chỉ đổi track.enabled!)
  const initLocalStream = useCallback(async () => {
    const request = ++mediaRequestRef.current;
    const wantVideo = cameraEnabledRef.current;
    const wantAudio = micEnabledRef.current;
    const profile = VIDEO_QUALITY_PROFILES[videoQuality] || VIDEO_QUALITY_PROFILES.standard;

    const videoConstraints: MediaTrackConstraints | boolean = wantVideo
      ? {
          ...(selectedVideoDevice ? { deviceId: { exact: selectedVideoDevice } } : {}),
          width: profile.width,
          height: profile.height,
          frameRate: profile.frameRate,
        }
      : false;

    const audioConstraints: MediaTrackConstraints | boolean = wantAudio
      ? {
          ...(selectedAudioDevice ? { deviceId: { exact: selectedAudioDevice } } : {}),
          echoCancellation,
          noiseSuppression,
          autoGainControl: true,
        }
      : false;

    if (!videoConstraints && !audioConstraints) {
      return;
    }

    const applyAcquiredStream = (stream: MediaStream, videoFallbackFailed = false) => {
      if (request !== mediaRequestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      if (localStreamRef.current && localStreamRef.current !== stream) {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      stream.getAudioTracks().forEach((t) => { t.enabled = micEnabledRef.current; });
      stream.getVideoTracks().forEach((t) => { t.enabled = cameraEnabledRef.current; });
      localStreamRef.current = stream;

      if (videoFallbackFailed) {
        setCameraEnabled(false);
        setMediaError('Không tìm thấy camera hoặc camera đang bận. Đã tự động kết nối bằng Micro.');
      } else {
        setMediaError(null);
      }

      if (rtcManagerRef.current) {
        rtcManagerRef.current.setLocalStream(stream);
        rtcManagerRef.current.setVideoBitrate(profile.bitrateKbps);
      }

      if (preJoinVideoRef.current && cameraEnabledRef.current && !videoFallbackFailed) {
        preJoinVideoRef.current.srcObject = stream;
      }
      if (cameraEnabledRef.current && !videoFallbackFailed) {
        localVideoNodesRef.current.forEach((el) => {
          el.srcObject = stream;
          el.play?.()?.catch(() => {});
        });
      }
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: audioConstraints,
      });
      applyAcquiredStream(stream, false);
    } catch (err: any) {
      if (request !== mediaRequestRef.current) return;
      // Fallback thông minh: máy bàn không có webcam hoặc cam bận -> vẫn giữ Micro hoạt động!
      if (videoConstraints && audioConstraints && err?.name !== 'NotAllowedError' && err?.name !== 'PermissionDeniedError') {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({ video: false, audio: audioConstraints });
          applyAcquiredStream(audioOnly, true);
          return;
        } catch {}
      }
      console.warn('Không thể truy cập camera hoặc micro cục bộ:', err);
      setCameraEnabled(false);
      setMicEnabled(false);
      const isDenied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      setMediaError(
        isDenied
          ? 'Bạn đã tắt quyền Micro/Camera. Bạn vẫn có thể xem và nghe bạn học bình thường.'
          : 'Chưa cấp quyền truy cập thiết bị hoặc trình duyệt không tìm thấy camera.'
      );
    } finally {
      if (request === mediaRequestRef.current) {
        hasInitializedMediaRef.current = true;
      }
    }
  }, [selectedAudioDevice, selectedVideoDevice, videoQuality, echoCancellation, noiseSuppression]);

  // Bật/tắt Micro bằng track.enabled tức thì (không giật hardware / không làm đứt WebRTC!)
  useEffect(() => {
    const stream = localStreamRef.current;
    const liveAudioTracks = stream?.getAudioTracks().filter((t) => t.readyState === 'live') ?? [];
    if (liveAudioTracks.length > 0) {
      liveAudioTracks.forEach((t) => { t.enabled = micEnabled; });
      return;
    }
    if (!hasInitializedMediaRef.current || !micEnabled || !navigator.mediaDevices?.getUserMedia) return;
    let cancelled = false;
    navigator.mediaDevices.getUserMedia({
      audio: {
        ...(selectedAudioDevice ? { deviceId: { exact: selectedAudioDevice } } : {}),
        echoCancellation,
        noiseSuppression,
        autoGainControl: true,
      },
      video: false,
    }).then((audioStream) => {
      if (cancelled || !roomMountedRef.current) {
        audioStream.getTracks().forEach((t) => t.stop());
        return;
      }
      const nextTrack = audioStream.getAudioTracks()[0];
      if (!nextTrack) return;
      nextTrack.enabled = micEnabledRef.current;
      const base = localStreamRef.current || new MediaStream();
      if (typeof base.addTrack === 'function') base.addTrack(nextTrack);
      localStreamRef.current = base;
      setMediaError(null);
      rtcManagerRef.current?.setLocalStream(base);
    }).catch((err: any) => {
      if (cancelled) return;
      setMicEnabled(false);
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setMediaError('Bạn đã tắt quyền Micro. Vui lòng cấp lại quyền trong cài đặt trình duyệt.');
      }
    });
    return () => { cancelled = true; };
  }, [micEnabled, selectedAudioDevice, echoCancellation, noiseSuppression]);

  // Bật/tắt Camera bằng track.enabled tức thì (không tắt mic / không re-acquire khi đã có track!)
  useEffect(() => {
    const stream = localStreamRef.current;
    const liveVideoTracks = stream?.getVideoTracks().filter((t) => t.readyState === 'live') ?? [];
    if (liveVideoTracks.length > 0) {
      liveVideoTracks.forEach((t) => { t.enabled = cameraEnabled; });
      if (cameraEnabled && stream) {
        if (preJoinVideoRef.current) preJoinVideoRef.current.srcObject = stream;
        localVideoNodesRef.current.forEach((el) => {
          el.srcObject = stream;
          el.play?.()?.catch(() => {});
        });
      }
      return;
    }
    if (!hasInitializedMediaRef.current || !cameraEnabled || !navigator.mediaDevices?.getUserMedia) return;
    let cancelled = false;
    const profile = VIDEO_QUALITY_PROFILES[videoQuality] || VIDEO_QUALITY_PROFILES.standard;
    navigator.mediaDevices.getUserMedia({
      video: {
        ...(selectedVideoDevice ? { deviceId: { exact: selectedVideoDevice } } : {}),
        width: profile.width,
        height: profile.height,
        frameRate: profile.frameRate,
      },
      audio: false,
    }).then((videoStream) => {
      if (cancelled || !roomMountedRef.current) {
        videoStream.getTracks().forEach((t) => t.stop());
        return;
      }
      const nextTrack = videoStream.getVideoTracks()[0];
      if (!nextTrack) return;
      nextTrack.enabled = cameraEnabledRef.current;
      const base = localStreamRef.current || new MediaStream();
      if (typeof base.addTrack === 'function') base.addTrack(nextTrack);
      localStreamRef.current = base;
      setMediaError(null);
      if (preJoinVideoRef.current) preJoinVideoRef.current.srcObject = base;
      localVideoNodesRef.current.forEach((el) => {
        el.srcObject = base;
        el.play?.()?.catch(() => {});
      });
      if (!screenStreamRef.current) {
        rtcManagerRef.current?.setLocalStream(base);
        rtcManagerRef.current?.setVideoBitrate(profile.bitrateKbps);
      }
    }).catch((err: any) => {
      if (cancelled) return;
      setCameraEnabled(false);
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setMediaError('Bạn đã tắt quyền Camera. Vui lòng cấp lại quyền trong cài đặt trình duyệt.');
      }
    });
    return () => { cancelled = true; };
  }, [cameraEnabled, selectedVideoDevice, videoQuality]);

  // Load device list once on mount + on hardware devicechange (không tự ép deviceId để tránh gọi getUserMedia 6 lần lúc mở phòng!)
  useEffect(() => {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') return;
    const loadDevices = () => {
      try {
        const promise = navigator.mediaDevices.enumerateDevices();
        if (promise && typeof promise.then === 'function') {
          promise
            .then((devices) => {
              if (!Array.isArray(devices)) return;
              setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
              setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
            })
            .catch(() => {});
        }
      } catch {
        // Defensive for test/node environments
      }
    };
    loadDevices();
    navigator.mediaDevices.addEventListener?.('devicechange', loadDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', loadDevices);
    };
  }, []);

  // Initialize stream on mount or change
  useEffect(() => {
    initLocalStream();
    return () => {
      mediaRequestRef.current += 1;
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
        localStreamRef.current = null;
      }
    };
  }, [initLocalStream]);

  // Connect local stream to video refs when view changes
  useEffect(() => {
    if (hasJoined && localStreamRef.current && cameraEnabled) {
      localVideoNodesRef.current.forEach((el) => {
        if (el.srcObject !== localStreamRef.current) {
          el.srcObject = localStreamRef.current;
          el.play?.()?.catch(() => {});
        }
      });
    } else if (!hasJoined && preJoinVideoRef.current && localStreamRef.current && cameraEnabled) {
      preJoinVideoRef.current.srcObject = localStreamRef.current;
    }
  }, [hasJoined, cameraEnabled]);

  // Timer interval
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isRoomRunning) {
      interval = setInterval(() => {
        setRoomRemainingSeconds((prev) => {
          if (prev <= 1) {
            setIsRoomRunning(false);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isRoomRunning]);

  // Mic level animation
  useEffect(() => {
    if (!micEnabled) {
      setMicLevel(0);
      return;
    }
    const interval = setInterval(() => {
      setMicLevel(Math.floor(20 + Math.random() * 60));
    }, 200);
    return () => clearInterval(interval);
  }, [micEnabled]);

  // Handle Screen Sharing (chỉ thay thế video sender track để không làm rớt mic, và luôn khôi phục camera khi dừng!)
  const restoreCameraVideoTrack = () => {
    const camTrack = localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live') || null;
    if (rtcManagerRef.current) {
      if (typeof rtcManagerRef.current.replaceVideoTrack === 'function') {
        rtcManagerRef.current.replaceVideoTrack(camTrack);
      } else if (localStreamRef.current) {
        rtcManagerRef.current.setLocalStream(localStreamRef.current);
      }
    }
  };

  const handleToggleScreenShare = async () => {
    if (isScreenSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      setIsScreenSharing(false);
      restoreCameraVideoTrack();
      return;
    }

    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        showAppToast('Trình duyệt của bạn không hỗ trợ chia sẻ màn hình qua getDisplayMedia.', 'warning');
        return;
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      if (!roomMountedRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      screenStreamRef.current = stream;
      setIsScreenSharing(true);

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack && rtcManagerRef.current) {
        if (typeof rtcManagerRef.current.replaceVideoTrack === 'function') {
          rtcManagerRef.current.replaceVideoTrack(videoTrack);
        } else {
          rtcManagerRef.current.setLocalStream(stream);
        }
      }

      if (screenVideoRef.current) {
        screenVideoRef.current.srcObject = stream;
      }

      if (videoTrack) {
        videoTrack.onended = () => {
          setIsScreenSharing(false);
          screenStreamRef.current = null;
          restoreCameraVideoTrack();
        };
      }
    } catch (err) {
      console.warn('Hủy hoặc lỗi chia sẻ màn hình:', err);
      setIsScreenSharing(false);
    }
  };

  useEffect(() => {
    if (isScreenSharing && screenVideoRef.current && screenStreamRef.current) {
      screenVideoRef.current.srcObject = screenStreamRef.current;
    }
  }, [isScreenSharing]);

  // Floating reactions trigger & Heart Rain synchronization
  const handleTriggerReaction = (emoji: string) => {
    if (emoji === '❤️' || isLadyBoss(user?.email)) {
      triggerHeartRain(participantName);
      if (channelRef.current) {
        channelRef.current.send({
          type: 'broadcast',
          event: 'heart-rain',
          payload: { senderName: participantName }
        });
      }
      if (studyRoomService.broadcastChannel) {
        studyRoomService.broadcastChannel.postMessage({
          roomId,
          event: 'heart-rain',
          payload: { senderName: participantName }
        });
      }
      return;
    }

    showReactionBubble(emoji);
    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'room-reaction',
        payload: { emoji, senderName: participantName }
      });
    }
    if (studyRoomService.broadcastChannel) {
      studyRoomService.broadcastChannel.postMessage({
        roomId,
        event: 'room-reaction',
        payload: { emoji, senderName: participantName }
      });
    }
  };

  // Sao chép Mã phòng (Room ID)
  const handleCopyRoomId = () => {
    copyToClipboard(roomId);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  // Sao chép Link mời tham gia (Chuẩn Google Meet: /rooms/xxxx-xxxx-xxxx)
  const handleCopyInviteLink = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const url = `${origin}/rooms/${roomId}`;
    copyToClipboard(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputMsg.trim();
    if (!text) return;

    const msgId = generateUUID();
    const clientMessageId = generateUUID();
    const sender = participantName || user?.displayName || 'Bạn';
    const time = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

    const newMsg = {
      id: msgId,
      clientMessageId,
      sender,
      senderId: participantId,
      text,
      time
    };

    appendMessageSafe(newMsg);
    setInputMsg('');

    // Phát sóng tin nhắn thời gian thực qua Supabase và BroadcastChannel
    try {
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'chat-message',
        payload: newMsg
      });
      studyRoomService.broadcastChannel?.postMessage({
        roomId,
        event: 'chat-message',
        payload: newMsg
      });
    } catch {
      // Ignored
    }

    // Lưu tin nhắn lên Supabase Cloud nếu phòng dùng UUID và đã đăng nhập
    if (
      user?.id &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roomId)
    ) {
      void Promise.resolve(
        supabase.rpc('send_room_message', {
          p_room_id: roomId,
          p_client_message_id: clientMessageId,
          p_content: text
        })
      ).catch(() => {
        // Bỏ qua nếu khách chưa có membership DB; broadcast vẫn đã gửi
      });
    }
  };

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Bật/tắt Cho phép khách Free tham gia qua link mời (Chỉ Host)
  const handleToggleAllowFree = (allow: boolean) => {
    if (!user || userRole !== 'host') return;
    setAdminNotice(null);
    const res = studyRoomService.setAllowFreeGuests(roomId, user, allow);
    if (res.success && res.room) {
      setRoom(res.room);
      setAdminNotice(allow ? 'Đã kích hoạt chế độ mời khách Free.' : 'Đã tắt quyền mời khách Free (chỉ còn PRO).');
    } else {
      setAdminNotice(res.error || 'Không thể thay đổi cài đặt.');
    }
  };

  // Thu hồi & Tạo link mời mới
  const handleRevokeToken = () => {
    if (!user || userRole !== 'host') return;
    setRegeneratingToken(true);
    setAdminNotice(null);
    setTimeout(() => {
      const res = studyRoomService.revokeAndRegenerateInviteToken(roomId, user);
      setRegeneratingToken(false);
      if (res.success) {
        const refreshed = studyRoomService.getRoom(roomId);
        if (refreshed) setRoom(refreshed);
        setAdminNotice('Đã thu hồi link cũ. Link mời mới với token bảo mật đã được tạo!');
      } else {
        setAdminNotice(res.error || 'Lỗi thu hồi token.');
      }
    }, 400);
  };

  // Đóng phòng học
  const handleCloseRoom = async () => {
    if (!user || userRole !== 'host') return;
    const confirmClose = window.confirm('Bạn có chắc chắn muốn đóng phòng học này? Mọi thành viên sẽ bị ngắt kết nối.');
    if (!confirmClose) return;

    await studyRoomService.closeRoom(roomId, user, channelRef.current);
    await studyRoomService.teardownRoomSession({
      stream: localStreamRef.current,
      screenStream: screenStreamRef.current,
      rtcManager: rtcManagerRef.current,
      channel: channelRef.current
    });
    router.navigate('/rooms');
  };

  // Lưu tùy biến tên phòng & cài đặt chuyên sâu
  const handleSaveRoomCustomization = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user || userRole !== 'host') return;
    const res = studyRoomService.updateRoom(roomId, user, {
      title: editingTitle,
      passcode: editingPasscode,
      roomGoal: editingGoal,
      roomCategory: editingCategory,
      silentMode: editingSilentMode,
      requireCam: editingRequireCam,
      hostOnlyTimer: editingHostOnlyTimer,
      maxParticipants: editingMaxParticipants
    });
    if (res.success && res.room) {
      setRoom(res.room);
      setAdminNotice('Đã cập nhật cài đặt & thông tin phòng thành công!');
      setTimeout(() => setAdminNotice(null), 3000);
    } else {
      showAppToast(res.error || 'Cập nhật thất bại.', 'error');
    }
  };

  // Xóa bỏ phòng học vĩnh viễn
  const handleConfirmDeleteRoomInView = async () => {
    if (!user || userRole !== 'host') return;
    const res = await studyRoomService.deleteRoom(roomId, user, channelRef.current);
    if (!res.success) {
      showAppToast(res.error || 'Lỗi khi xóa phòng.', 'error');
      return;
    }
    await studyRoomService.teardownRoomSession({
      stream: localStreamRef.current,
      screenStream: screenStreamRef.current,
      rtcManager: rtcManagerRef.current,
      channel: channelRef.current
    });
    setIsConfirmDeleteModalOpen(false);
    setIsDeviceModalOpen(false);
    router.navigate('/rooms');
  };

  // Tham gia phòng
  const handleJoinConfirm = () => {
    if (import.meta.env.DEV) console.log('[StudyRoomView] handleJoinConfirm called, participantName:', participantName, 'participantId:', participantId);
    if (!participantName.trim()) {
      showAppToast('Vui lòng nhập tên hiển thị của bạn.', 'warning');
      return;
    }

    const participant: RoomParticipant = {
      id: participantId,
      userId: user?.id,
      name: participantName.trim(),
      avatar: user?.avatarUrl,
      role: userRole,
      isMicOn: micEnabled,
      isVideoOn: cameraEnabled,
      joinedAt: Date.now()
    };

    const res = studyRoomService.joinParticipant(roomId, participant);
    if (import.meta.env.DEV) console.log('[StudyRoomView] joinParticipant result:', res.success, res.room ? 'room found' : 'no room');
    if (res.room) {
      setRoom(res.room);
    }
    hasLeftRef.current = false;
    setHasJoined(true);
  };

  // Rời phòng chủ động
  const handleLeaveRoom = async () => {
    if (hasLeftRef.current) {
      router.navigate('/rooms');
      return;
    }
    hasLeftRef.current = true;
    if (channelRef.current) {
      try {
        await channelRef.current.send({
          type: 'broadcast',
          event: 'peer-left',
          payload: {
            peerId: participantId,
            userId: user?.id
          }
        });
        await channelRef.current.untrack();
      } catch {
        // ignore
      }
    }
    studyRoomService.leaveParticipant(roomId, participantId);
    await studyRoomService.teardownRoomSession({
      stream: localStreamRef.current,
      screenStream: screenStreamRef.current,
      rtcManager: rtcManagerRef.current,
      channel: channelRef.current
    });
    setTimeout(() => {
      router.navigate('/rooms');
    }, 150);
  };

  // =========================================================================
  // XỬ LÝ LỖI TRUY CẬP (ACCESS REJECTION / ERROR STATES)
  // =========================================================================
  if (isResolvingRoom) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center p-4 bg-gradient-to-br from-neutral-950 via-[#0e121a] to-neutral-950 text-white select-none">
        <div className="w-10 h-10 rounded-full border-2 border-zinc-400 border-t-transparent animate-spin mb-4" />
        <div className="text-xs font-semibold text-neutral-300">Đang đồng bộ dữ liệu phòng học từ cloud...</div>
      </div>
    );
  }

  if (!accessResult.allowed) {
    if (accessResult.code === 'PASSCODE_REQUIRED') {
      return (
        <div className="min-h-screen w-full flex items-center justify-center p-4 bg-gradient-to-br from-neutral-950 via-[#0e121a] to-neutral-950 text-white select-none">
          <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-neutral-900/90 p-8 shadow-2xl backdrop-blur-2xl text-center">
            <div className="w-16 h-16 rounded-2xl bg-zinc-700/15 border border-zinc-500/30 flex items-center justify-center text-zinc-300 mx-auto mb-4">
              <Lock size={32} />
            </div>
            <h2 className="text-xl font-extrabold text-white mb-2">
              Phòng học có mật khẩu (pin)
            </h2>
            <p className="text-xs text-neutral-300 leading-relaxed mb-5">
              Phòng <strong>{accessResult.room?.title || `#${roomId}`}</strong> yêu cầu mật khẩu pin do chủ phòng cấp để tham gia.
            </p>

            {passcodeError && (
              <div className="mb-4 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                {passcodeError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const pin = passcodeInputValue.trim();
                const check = studyRoomService.verifyRoomAccess(roomId, user, tokenFromUrl, pin);
                if (!check.allowed && check.code === 'PASSCODE_REQUIRED') {
                  setPasscodeError('Mật khẩu PIN không chính xác. Vui lòng thử lại!');
                  return;
                }
                setPasscodeAttempt(pin);
                setPasscodeError(null);
              }}
              className="space-y-3"
            >
              <input
                type="text"
                autoFocus
                data-testid="input-passcode-view"
                value={passcodeInputValue}
                onChange={(e) => {
                  setPasscodeInputValue(e.target.value);
                  setPasscodeError(null);
                }}
                placeholder="Nhập mã pin..."
                className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/15 text-sm font-mono text-center tracking-widest text-white placeholder-zinc-400 focus:outline-none focus:border-zinc-400"
              />

              <button
                type="submit"
                data-testid="btn-submit-passcode-view"
                className="w-full py-2.5 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold text-xs transition cursor-pointer"
              >
                Xác nhận pin &amp; vào phòng
              </button>

              <button
                type="button"
                onClick={() => router.navigate('/rooms')}
                className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs transition cursor-pointer"
              >
                Về sảnh phòng học
              </button>
            </form>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen w-full flex items-center justify-center p-4 bg-gradient-to-br from-neutral-950 via-[#0e121a] to-neutral-950 text-white select-none">
        <div className="w-full max-w-md rounded-3xl border border-white/10 bg-neutral-900/90 p-8 shadow-2xl backdrop-blur-2xl text-center">
          <div className="w-16 h-16 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto mb-4">
            <AlertCircle size={32} />
          </div>

          <div className="inline-block px-3 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] font-mono text-neutral-400 mb-3">
            Mã lỗi: {accessResult.code}
          </div>

          <h2 className="text-xl font-extrabold text-white mb-2">
            {accessResult.code === 'ROOM_NOT_FOUND' && 'Phòng Học Không Tồn Tại'}
            {accessResult.code === 'ROOM_CLOSED' && 'Phòng Học Đã Đóng'}
            {accessResult.code === 'INVALID_CODE' && 'Mã Phòng Không Hợp Lệ'}
            {accessResult.code === 'TOKEN_EXPIRED_OR_REVOKED' && 'Liên Kết Mời Đã Hết Hiệu Lực'}
            {accessResult.code === 'INSUFFICIENT_PERMISSIONS' && 'Phòng Chỉ Dành Cho Thành Viên PRO'}
            {accessResult.code === 'ROOM_FULL' && 'Phòng Học Đã Đầy'}
            {accessResult.code === 'ROOM_LOCKED' && 'Phòng Học Đang Bị Khóa'}
          </h2>

          <p className="text-xs text-neutral-300 leading-relaxed mb-6">
            {(accessResult.code === 'ROOM_NOT_FOUND' || accessResult.code === 'ROOM_CLOSED' || accessResult.code === 'INVALID_CODE')
              ? 'Phòng học này không tồn tại hoặc chủ phòng đã đóng phiên học. Hãy hít một hơi thật sâu và tiếp tục cùng các lựa chọn dưới đây nhé.'
              : accessResult.message}
          </p>

          <div className="space-y-2.5">
            {!user ? (
              <button
                type="button"
                onClick={() => router.navigate('/login')}
                className="w-full py-2.5 rounded-full bg-zinc-700 hover:bg-zinc-600 text-white font-bold text-xs transition cursor-pointer active:scale-95 flex items-center justify-center gap-1.5"
              >
                <span>Đăng nhập tài khoản</span>
              </button>
            ) : accessResult.code === 'INSUFFICIENT_PERMISSIONS' ? (
              <button
                type="button"
                onClick={() => router.navigate('/billing')}
                className="w-full py-2.5 rounded-full bg-zinc-700/20 border border-zinc-500/30 text-zinc-300 hover:bg-zinc-700 hover:text-white font-bold text-xs transition cursor-pointer active:scale-95 flex items-center justify-center gap-1.5"
              >
                <span>Nâng cấp gói PRO (mở khóa toàn bộ)</span>
              </button>
            ) : null}

            <button
              type="button"
              data-testid="room-not-found-create-btn"
              onClick={() => router.navigate('/rooms')}
              className="w-full py-2.5 px-4 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold text-xs transition cursor-pointer shadow-lg shadow-[#60A5FA]/20 active:scale-95 flex items-center justify-center gap-1.5"
            >
              <Plus size={15} />
              <span>Tạo phòng mới</span>
            </button>

            <button
              type="button"
              data-testid="room-not-found-back-btn"
              onClick={() => router.navigate('/app')}
              className="w-full py-2.5 px-4 rounded-full bg-white/5 border border-white/10 hover:bg-white/10 text-white font-medium text-xs transition cursor-pointer active:scale-95 flex items-center justify-center gap-1.5 backdrop-blur-sm"
            >
              <LogOut size={15} />
              <span><UiSymbol name="🚪" /> Về không gian cá nhân</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // MÀN HÌNH CHUẨN BỊ VÀO PHÒNG (PRE-JOIN SCREEN)
  // =========================================================================
  if (!hasJoined) {
    return (
      <RoomPreJoinScreen
        roomId={roomId}
        user={user}
        userRole={userRole}
        copiedCode={copiedCode}
        cameraEnabled={cameraEnabled}
        micEnabled={micEnabled}
        micLevel={micLevel}
        mediaError={mediaError}
        participantName={participantName}
        setParticipantName={setParticipantName}
        attachPreJoinVideo={attachPreJoinVideo}
        onNavigateLobby={() => router.navigate('/rooms')}
        onCopyRoomId={handleCopyRoomId}
        onToggleMic={() => {
          setMicEnabled(!micEnabled);
        }}
        onToggleCamera={() => {
          setCameraEnabled(!cameraEnabled);
        }}
        onOpenSettings={() => {
          setActiveSettingsTab('av');
          setIsDeviceModalOpen(true);
        }}
        onJoinConfirm={handleJoinConfirm}
        isDeviceModalOpen={isDeviceModalOpen}
        setIsDeviceModalOpen={setIsDeviceModalOpen}
        audioDevices={audioDevices}
        videoDevices={videoDevices}
        selectedAudioDevice={selectedAudioDevice}
        setSelectedAudioDevice={setSelectedAudioDevice}
        selectedVideoDevice={selectedVideoDevice}
        setSelectedVideoDevice={setSelectedVideoDevice}
        videoQuality={videoQuality}
        setVideoQuality={setVideoQuality}
        onApplyBitrate={(bitrateKbps) => {
          if (rtcManagerRef.current) {
            rtcManagerRef.current.setVideoBitrate(bitrateKbps);
          }
        }}
        noiseSuppression={noiseSuppression}
        setNoiseSuppression={setNoiseSuppression}
        echoCancellation={echoCancellation}
        setEchoCancellation={setEchoCancellation}
      />
    );
  }

  // =========================================================================
  // MÀN HÌNH PHÒNG HỌC ĐANG HOẠT ĐỘNG (ACTIVE ROOM SCREEN)
  // =========================================================================
  return (
    <div className="h-[100dvh] w-screen bg-[#0a0d13] text-white flex flex-col select-none overflow-hidden relative">
      {/* Floating Reaction Bubbles Animation */}
      <div className="absolute inset-0 pointer-events-none z-50 overflow-hidden">
        {floatingReactions.map((r) => (
          <div
            key={r.id}
            className="absolute bottom-20 select-none animate-bounce transition-all ease-out pointer-events-none"
            style={{
              left: `${r.x}%`,
              fontSize: r.size ? `${r.size}rem` : '1.875rem',
              animation: `floatUp ${r.duration || 2.2}s cubic-bezier(0.2, 0.8, 0.2, 1) ${r.delay || 0}s forwards`
            }}
          >
            <UiSymbol name={r.emoji} />
          </div>
        ))}
      </div>

      <style>{`
        @keyframes floatUp {
          0% { transform: translateY(0) scale(0.8); opacity: 1; }
          50% { transform: translateY(-140px) scale(1.2); opacity: 0.95; }
          100% { transform: translateY(-320px) scale(1); opacity: 0; }
        }
      `}</style>

      {/* Heart Rain Notification Banner */}
      {heartRainSender && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-2xl bg-gradient-to-r from-rose-600/95 via-pink-500/95 to-rose-600/95 text-white font-bold text-xs sm:text-sm shadow-2xl flex items-center gap-2 border border-zinc-300/40 animate-bounce backdrop-blur-md">
          <Heart size={16} className="text-white fill-white animate-pulse" />
          <span>{heartRainSender} vừa thả cơn mưa tim ngập tràn yêu thương!</span>
          <Sparkles size={16} className="text-zinc-200" />
        </div>
      )}

      {/* Lời chào ngọt ngào độc quyền khi mở app/phòng cho Nóc Nhà */}
      {showLadyBossToast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-md w-[92%] sm:w-auto p-4 rounded-2xl bg-gradient-to-r from-zinc-900/95 via-zinc-900/95 to-rose-900/95 text-white shadow-2xl border border-zinc-400/40 backdrop-blur-xl flex items-start gap-3">
          <div className="w-9 h-9 rounded-full bg-zinc-700/30 border border-zinc-300/50 flex items-center justify-center text-lg shrink-0">
            <UiSymbol name="👑" />
          </div>
          <div className="flex-1">
            <h5 className="font-bold text-zinc-200 text-xs sm:text-sm flex items-center gap-1.5">
              <span>Chào mừng nóc nhà của sếp vào bàn học!</span>
              <Sparkles size={13} className="text-zinc-300" />
            </h5>
            <p className="text-[11px] sm:text-xs text-zinc-100/90 leading-relaxed mt-0.5">
              Chúc chị một ngày học tập và làm việc thật rạng rỡ, ngập tràn niềm vui và năng lượng nha! <UiSymbol name="🌸" /><UiSymbol name="💖" /><UiSymbol name="✨" />
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowLadyBossToast(false)}
            className="p-1 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Cảnh báo trên nóc phòng học 10 phút cuối cho phòng Free */}
      {isFreeRoom && remainingFreeSeconds <= 600 && remainingFreeSeconds > 0 && (
        <aside
          aria-label="Cảnh báo hết hạn phòng"
          data-testid="free-room-warning-banner"
          className="sticky top-0 z-50 w-full bg-amber-950/90 text-amber-50 shadow-lg border-b border-amber-400/30 px-3 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm backdrop-blur-md"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle size={18} className="text-amber-300 shrink-0" />
            <span className="font-semibold truncate">
              Phòng học Free sẽ đóng sau{' '}
              <span className="font-mono font-bold tabular-nums bg-black/[0.35] px-2 py-0.5 rounded text-amber-200">
                {formatCountdown(remainingFreeSeconds)}
              </span>
              . Nâng cấp PRO để học không giới hạn!
            </span>
          </div>
          <button
            type="button"
            data-testid="btn-upgrade-pro-banner"
            onClick={() => router.navigate('/billing')}
            className="shrink-0 px-3.5 py-1.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 font-bold text-xs shadow-md transition cursor-pointer active:scale-95 flex items-center gap-1.5"
          >
            <Sparkles size={14} className="text-zinc-700" />
            <span>Nâng cấp PRO</span>
          </button>
        </aside>
      )}

      {/* Toast thông báo bạn học mới vào phòng */}
      {peerJoinToast && (
        <div
          data-testid="peer-join-toast"
          className="fixed top-16 right-4 z-50 px-4 py-2.5 rounded-xl bg-zinc-900/95 border border-zinc-800 shadow-2xl text-xs text-zinc-200 flex items-center gap-2.5 animate-in slide-in-from-top duration-300 backdrop-blur-md pointer-events-none"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
          <span className="font-medium">{peerJoinToast}</span>
        </div>
      )}

      {/* Bảng chẩn đoán kết nối WebRTC/WS (?debug=1) */}
      {isDebugMode && (
        <div
          data-testid="meet-debug-panel"
          className="fixed bottom-20 left-3 sm:bottom-auto sm:top-16 z-40 max-w-xs rounded-xl bg-black/[0.85] border border-white/15 p-3 text-[10px] font-mono text-zinc-200 shadow-xl backdrop-blur-md space-y-1"
        >
          <div className="font-bold text-white flex items-center justify-between gap-2">
            <span>Meet Debug · {roomId}</span>
            <span className={wakeLockActive ? 'text-emerald-400' : 'text-zinc-500'}>
              WL:{wakeLockActive ? 'ON' : 'OFF'}
            </span>
          </div>
          <div>me: {participantId} · {videoQuality}</div>
          <div>ws: {channelRef.current?.state || 'none'} · peers: {otherParticipants.length}</div>
          {debugSnapshots.length === 0 ? (
            <div className="text-zinc-500">Không có PeerConnection</div>
          ) : (
            debugSnapshots.map((s) => (
              <div key={s.peerId} className="truncate text-zinc-300">
                {s.peerId.slice(0, 12)}: {s.connectionState}/{s.iceConnectionState}/{s.signalingState} ({s.candidateType})
              </div>
            ))
          )}
        </div>
      )}

      {/* Banner trạng thái ghi âm minh bạch (local hoặc remote) & mini player xem lại */}
      {(roomRecorder.isRecording || Object.keys(remoteRecorders).length > 0) && (
        <div
          data-testid="room-recording-banner"
          className="shrink-0 z-30 w-full bg-rose-950/[0.85] border-b border-rose-500/30 px-3 sm:px-6 py-1.5 flex items-center justify-between gap-2 text-xs text-rose-100 backdrop-blur-md"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse shrink-0" />
            <span className="truncate font-medium">
              {roomRecorder.isRecording
                ? `Bạn đang ghi âm buổi học (${formatRecordingDuration(roomRecorder.durationSeconds)})`
                : `${Object.values(remoteRecorders).map((r) => r.peerName).join(', ')} đang ghi âm buổi học`}
            </span>
          </div>
          {roomRecorder.isRecording && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="btn-recording-pause"
                onClick={roomRecorder.togglePauseRecording}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-medium transition cursor-pointer"
              >
                {roomRecorder.isPaused ? 'Tiếp tục' : 'Tạm dừng'}
              </button>
              <button
                type="button"
                data-testid="btn-recording-stop"
                onClick={roomRecorder.stopRecording}
                className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-semibold transition cursor-pointer"
              >
                Dừng &amp; lưu
              </button>
            </div>
          )}
        </div>
      )}

      {roomRecorder.savedRecording && !roomRecorder.isRecording && (
        <div
          data-testid="room-recording-saved-bar"
          className="shrink-0 z-30 w-full bg-zinc-900/95 border-b border-zinc-700/60 px-3 sm:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-100"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-zinc-200 truncate">
              Đã ghi âm ({formatRecordingDuration(roomRecorder.savedRecording.durationSeconds)})
            </span>
            <audio
              controls
              src={roomRecorder.savedRecording.url}
              className="h-7 max-w-[200px] sm:max-w-[240px]"
            />
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="btn-recording-download"
              onClick={roomRecorder.downloadSavedRecording}
              className="px-2.5 py-1 rounded-lg bg-white text-black hover:bg-zinc-200 text-[11px] font-semibold transition cursor-pointer"
            >
              Tải lại
            </button>
            <button
              type="button"
              onClick={roomRecorder.clearSavedRecording}
              className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
              aria-label="Đóng thanh bản ghi âm"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Room Header - Responsive: Rich for Desktop (md:), Clean & Compact for Mobile (<md:) */}
      {!(activeTab === 'whiteboard' && isWhiteboardFullscreen) && (
        <header className="border-b border-white/10 bg-neutral-900/80 backdrop-blur-md shrink-0 z-20">
          {/* Top Bar tối đa 3 cụm 1 dòng whitespace-nowrap */}
          <div className="meet-header-flow min-h-14 px-3 py-2 sm:px-4 xl:px-6 flex flex-wrap items-center justify-between gap-2">
            {/* Cụm 1 (Trái): [ ← Tên phòng ] */}
            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              <button
                type="button"
                data-testid="btn-room-leave"
                onClick={handleLeaveRoom}
                className="hidden md:flex items-center gap-1.5 text-xs text-neutral-400 hover:text-white transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft size={15} className="shrink-0" />
                <span>Rời phòng</span>
              </button>
              <button
                type="button"
                data-testid="btn-room-header-leave-mobile"
                onClick={handleLeaveRoom}
                className="md:hidden p-2 -ml-1 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-300 active:scale-95 transition cursor-pointer shrink-0"
                title="Rời phòng học"
                aria-label="Rời phòng học"
              >
                <ArrowLeft size={17} />
              </button>

              {/* Mobile Info Cluster (matches header .md:hidden for Playwright tests) */}
              <div className="flex md:hidden items-center gap-1.5 shrink-0">
                <Radio size={13} className="text-zinc-300 animate-pulse shrink-0" />
                <button
                  type="button"
                  onClick={handleCopyRoomId}
                  className="font-bold text-xs truncate max-w-[95px] text-white hover:text-zinc-300 flex items-center gap-1"
                  title="Bấm để sao chép mã"
                >
                  <span>#{roomId}</span>
                  {copiedCode && <Check size={11} className="text-zinc-300 shrink-0" />}
                </button>
                <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-zinc-700/20 text-zinc-300 shrink-0 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Trực tiếp</span>
                </span>
              </div>

              {/* Desktop Info Cluster */}
              <div className="hidden md:flex items-center gap-2 min-w-0">
                <Radio size={15} className="text-zinc-300 animate-pulse shrink-0" />
                <span className="text-sm font-bold whitespace-nowrap truncate max-w-[140px] xl:max-w-[220px] shrink-0" title={room?.title || `#${roomId}`}>
                  {room?.title || `#${roomId}`}
                </span>
                {userRole === 'host' && (
                  <button
                    type="button"
                    data-testid="btn-header-edit-room"
                    onClick={() => {
                      setActiveSettingsTab('room_admin');
                      setIsDeviceModalOpen(true);
                    }}
                    className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-white transition cursor-pointer"
                    title="Đổi tên & tùy chỉnh phòng"
                  >
                    <Pencil size={12} />
                  </button>
                )}
                <span className="px-1.5 py-0.5 rounded bg-zinc-700/20 border border-zinc-500/30 text-[9px] text-zinc-300 font-bold normal-case tracking-wider shrink-0">
                  Beta
                </span>

                {/* Badge Vai trò */}
                {isDebugTester(user?.email) ? (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-[10px] text-amber-200 font-mono font-bold whitespace-nowrap shrink-0">
                    Debug
                  </span>
                ) : isMasterAdmin(user?.email) ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-zinc-700/20 border border-zinc-500/40 text-[10px] text-zinc-300 font-extrabold flex items-center gap-1 shadow-sm">
                    <UiSymbol name="👑" /> Quản trị viên
                  </span>
                ) : isLadyBoss(user?.email) ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-[10px] text-zinc-200 font-bold flex items-center gap-1 shadow-sm">
                    <UiSymbol name="👑" /> Thành viên đặc biệt
                  </span>
                ) : userRole === 'host' ? (
                  <span className="px-2 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-[10px] text-zinc-200 font-bold">
                    Chủ phòng
                  </span>
                ) : userRole === 'member' ? (
                  <span className="px-2 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-[10px] text-zinc-300 font-bold">
                    Thành viên Pro
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-[10px] text-zinc-400 font-bold whitespace-nowrap shrink-0">
                    Khách
                  </span>
                )}

                <button
                  type="button"
                  data-testid="btn-copy-room-id"
                  onClick={handleCopyRoomId}
                  className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 transition cursor-pointer border border-white/5 whitespace-nowrap shrink-0"
                  title="Sao chép mã phòng"
                >
                  {copiedCode ? <Check size={12} className="text-zinc-300 shrink-0" /> : <Copy size={12} className="shrink-0" />}
                  <span className="hidden 2xl:inline">{copiedCode ? 'Đã sao chép mã' : 'Sao chép mã'}</span>
                  <span className="2xl:hidden">{copiedCode ? 'Đã chép' : 'Mã'}</span>
                </button>
              </div>
            </div>

            {/* Cụm 2 (Giữa): [ Video | Bảng vẽ ] + Group Timer Pill */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              {/* Tab Switcher: Video Grid vs Whiteboard */}
              <div className="flex items-center p-0.5 rounded-lg bg-white/5 border border-white/10 text-xs">
                <button
                  type="button"
                  data-testid="btn-switch-grid"
                  onClick={() => {
                    if (isWhiteboardFullscreen) {
                      if (document.fullscreenElement) {
                        document.exitFullscreen().catch(() => {});
                      }
                      setIsWhiteboardFullscreen(false);
                    }
                    setActiveTab('grid');
                  }}
                  className={`px-2 sm:px-3 py-1 rounded-md transition cursor-pointer ${
                    activeTab === 'grid' ? 'bg-white/15 text-white font-semibold' : 'text-neutral-400 hover:text-white'
                  }`}
                  title="Lưới video"
                >
                  <span className="hidden sm:inline">Lưới video</span>
                  <Video size={13} className="sm:hidden" />
                </button>
                <button
                  type="button"
                  data-testid="btn-switch-whiteboard"
                  onClick={() => setActiveTab('whiteboard')}
                  className={`px-2 sm:px-3 py-1 rounded-md flex items-center gap-1.5 transition cursor-pointer ${
                    activeTab === 'whiteboard'
                      ? 'bg-white/15 text-white font-semibold'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                  title="Bảng vẽ chung"
                >
                  <Palette size={13} />
                  <span className="hidden xl:inline">Bảng vẽ chung</span>
                  <span className="hidden sm:inline xl:hidden">Bảng vẽ</span>
                  {whiteboardDrawerInfo.isDrawing && activeTab !== 'whiteboard' && (
                    <span className="flex items-center gap-1 text-[10px] text-zinc-300 font-normal">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                      <span className="hidden lg:inline">{whiteboardDrawerInfo.name || 'Bạn học'} đang vẽ</span>
                    </span>
                  )}
                </button>
                {/* Mobile alias */}
                <button
                  type="button"
                  data-testid="btn-switch-whiteboard-mobile"
                  onClick={() => setActiveTab('whiteboard')}
                  className="sr-only"
                  aria-hidden="true"
                >
                  Bảng vẽ
                </button>
              </div>

              {/* Group Pomodoro Timer Pill - ĐỒNG NHẤT TOP BAR CẢ GRID LẪN WHITEBOARD */}
              <div
                data-testid="whiteboard-mini-timer-pill"
                className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 rounded-xl bg-neutral-900 border border-zinc-500/30 text-white shadow-md select-none shrink-0"
              >
                <div className="flex items-center gap-1 font-mono text-xs sm:text-sm font-bold tabular-nums">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isRoomRunning ? 'bg-emerald-400 animate-pulse' : 'bg-neutral-500'
                    }`}
                  />
                  <span>{formatTimer(roomRemainingSeconds)}</span>
                </div>
                <div
                  data-testid="room-timer-sync-badge"
                  className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-white/[0.06] text-zinc-300 border border-white/10 select-none"
                  title="Đồng bộ nhóm"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="hidden xl:inline">Đồng bộ nhóm <UiSymbol name="⏱️" /></span>
                  <span className="xl:hidden">Nhóm</span>
                </div>
                {/* Mini badge alias for whiteboard tests */}
                <div data-testid="room-timer-mini-sync-badge" className="hidden">Đồng bộ nhóm <UiSymbol name="⏱️" /></div>

                {/* Phase Selectors on Desktop (>=1280px to keep 1024px header single-line) */}
                <div className="hidden xl:flex items-center gap-0.5 bg-black/40 p-0.5 rounded-lg border border-white/5 text-[10px]">
                  <button
                    type="button"
                    data-testid="room-timer-phase-work"
                    disabled={Boolean(room?.hostOnlyTimer && !canManage)}
                    onClick={() => handlePhaseChange('work')}
                    className={`px-1.5 py-0.5 rounded transition ${
                      room?.hostOnlyTimer && !canManage ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      roomPhase === 'work' ? 'bg-white/15 text-white font-bold' : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Học
                  </button>
                  <button
                    type="button"
                    data-testid="room-timer-phase-shortBreak"
                    disabled={Boolean(room?.hostOnlyTimer && !canManage)}
                    onClick={() => handlePhaseChange('shortBreak')}
                    className={`px-1.5 py-0.5 rounded transition ${
                      room?.hostOnlyTimer && !canManage ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      roomPhase === 'shortBreak' ? 'bg-white/15 text-white font-bold' : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Nghỉ ngắn
                  </button>
                  <button
                    type="button"
                    data-testid="room-timer-phase-longBreak"
                    disabled={Boolean(room?.hostOnlyTimer && !canManage)}
                    onClick={() => handlePhaseChange('longBreak')}
                    className={`px-1.5 py-0.5 rounded transition ${
                      room?.hostOnlyTimer && !canManage ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      roomPhase === 'longBreak' ? 'bg-white/15 text-white font-bold' : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Nghỉ dài
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="btn-room-timer-toggle"
                  disabled={Boolean(room?.hostOnlyTimer && !canManage)}
                  onClick={handleToggleRoomTimer}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition flex items-center gap-1 ${
                    room?.hostOnlyTimer && !canManage
                      ? 'bg-white/5 text-zinc-500 border border-white/5 cursor-not-allowed opacity-60'
                      : isRoomRunning
                      ? 'bg-white/15 hover:bg-white/25 text-white border border-white/15 cursor-pointer'
                      : 'bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] cursor-pointer'
                  }`}
                  title={
                    room?.hostOnlyTimer && !canManage
                      ? 'Chỉ chủ phòng được điều khiển đồng hồ Pomodoro'
                      : isRoomRunning
                      ? 'Tạm dừng đồng hồ'
                      : 'Bắt đầu đếm giờ'
                  }
                >
                  {isRoomRunning ? <Pause size={10} /> : <Play size={10} />}
                  <span className="hidden sm:inline">{isRoomRunning ? 'Tạm dừng' : 'Bắt đầu'}</span>
                </button>
                <button
                  type="button"
                  data-testid="btn-room-mini-timer-toggle"
                  onClick={handleToggleRoomTimer}
                  className="sr-only"
                  aria-hidden="true"
                >
                  {isRoomRunning ? 'Tạm dừng' : 'Bắt đầu'}
                </button>

                <button
                  type="button"
                  data-testid="btn-room-timer-reset"
                  disabled={Boolean(room?.hostOnlyTimer && !canManage)}
                  onClick={handleResetRoomTimer}
                  className={`p-1 rounded-md text-neutral-400 transition ${
                    room?.hostOnlyTimer && !canManage
                      ? 'opacity-40 cursor-not-allowed'
                      : 'hover:text-white hover:bg-white/10 cursor-pointer'
                  }`}
                  title={
                    room?.hostOnlyTimer && !canManage
                      ? 'Chỉ chủ phòng được đặt lại đồng hồ'
                      : 'Đặt lại đồng hồ phòng'
                  }
                >
                  <RotateCcw size={11} />
                </button>
                <button
                  type="button"
                  data-testid="btn-room-mini-timer-reset"
                  onClick={handleResetRoomTimer}
                  className="sr-only"
                  aria-hidden="true"
                >
                  Reset
                </button>
              </div>
            </div>

            {/* Cụm 3 (Phải): [ 👥 3 · Mời · ⋯ ] */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                data-testid="btn-copy-invite-link"
                onClick={handleCopyInviteLink}
                className="hidden sm:flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-zinc-700/15 hover:bg-zinc-700/25 border border-zinc-500/30 text-xs text-zinc-300 transition cursor-pointer font-medium"
                title="Sao chép link mời bạn học"
              >
                {copiedLink ? <Check size={14} className="text-zinc-300" /> : <Copy size={14} />}
                <span className="hidden xl:inline">{copiedLink ? 'Đã chép link!' : 'Mời'}</span>
              </button>
              <button
                type="button"
                data-testid="btn-copy-invite-link-mobile"
                onClick={handleCopyInviteLink}
                className="sm:hidden p-2 rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 transition cursor-pointer shrink-0"
                title="Sao chép link mời bạn"
              >
                {copiedLink ? <Check size={14} className="text-zinc-300" /> : <Copy size={14} />}
              </button>

              {/* Nút Quản Trị Phòng (Host Controls) */}
              {canManage && (
                <button
                  type="button"
                  data-testid="btn-open-host-controls"
                  onClick={() => {
                    setEditRoomTitle(room?.title || '');
                    setEditRoomPasscode(room?.passcode || '');
                    setIsHostControlsModalOpen(true);
                  }}
                  className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-700/20 hover:bg-zinc-700/30 border border-zinc-500/40 text-xs text-zinc-300 font-semibold transition cursor-pointer shadow-sm active:scale-95"
                  title="Bảng quản trị phòng (host controls)"
                >
                  <ShieldCheck size={14} className="text-zinc-300" />
                  <span className="hidden xl:inline">Quản trị</span>
                </button>
              )}

              {/* Nút Cài đặt phòng */}
              <button
                type="button"
                data-testid="btn-room-settings-header"
                onClick={() => {
                  setActiveSettingsTab('room_admin');
                  setIsDeviceModalOpen(true);
                }}
                className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 transition cursor-pointer"
                title="Cài đặt phòng & quyền mời"
              >
                <Settings size={15} />
              </button>

              {overallConnHealth !== 'idle' && (
                overallConnHealth === 'degraded' ? (
                  <button
                    type="button"
                    data-testid="btn-room-reconnect"
                    onClick={handleManualReconnect}
                    disabled={isManualReconnecting}
                    className="flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-200 transition cursor-pointer disabled:opacity-60 shrink-0"
                    title="Kết nối đang yếu hoặc bị gián đoạn — bấm để nối lại"
                  >
                    <RefreshCw size={12} className={isManualReconnecting ? 'animate-spin' : ''} />
                    <span className="hidden sm:inline">{isManualReconnecting ? 'Đang nối lại...' : 'Kết nối lại'}</span>
                  </button>
                ) : (
                  <span
                    data-testid="room-conn-status"
                    className="hidden sm:inline-flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-zinc-300 shrink-0"
                    title={overallConnHealth === 'connected' ? 'Kết nối P2P ổn định' : 'Đang thiết lập kết nối P2P'}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        overallConnHealth === 'connected' ? 'bg-emerald-400' : 'bg-zinc-400 animate-pulse'
                      }`}
                    />
                    <span>{overallConnHealth === 'connected' ? <span className="hidden 2xl:inline">Ổn định</span> : <span className="hidden 2xl:inline">Đang nối…</span>}</span>
                  </span>
                )
              )}

              <button
                type="button"
                data-testid="btn-room-participants-list"
                onClick={() => {
                  setActiveSettingsTab('room_admin');
                  setIsDeviceModalOpen(true);
                }}
                className="flex items-center gap-1 text-xs text-neutral-300 hover:text-white px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 transition-colors cursor-pointer"
                title="Xem danh sách thành viên trong phòng"
              >
                <Users size={13} className="text-zinc-300" />
                <span>{otherParticipants.length + 1}</span>
              </button>
            </div>
          </div>

        {/* Banner Mục tiêu buổi học & Thể loại */}
        {room?.roomGoal && (
          <div className="bg-zinc-950/90 border-t border-white/5 px-4 py-1.5 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 overflow-hidden">
              {room.roomCategory && (
                <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700 text-[10px] font-semibold normal-case shrink-0">
                  <UiSymbol name={ROOM_CATEGORIES.find((c) => c.id === room.roomCategory)?.icon || '📚'} />{' '}
                  {ROOM_CATEGORIES.find((c) => c.id === room.roomCategory)?.label || room.roomCategory}
                </span>
              )}
              <span className="text-zinc-200 truncate font-medium text-[11px] sm:text-xs">
                <UiSymbol name="🎯" /> {room.roomGoal}
              </span>
            </div>
            {room.passcode && (
              <span className="text-[10px] text-zinc-300 flex items-center gap-1 shrink-0 font-mono ml-2">
                <Lock size={10} /> PIN
              </span>
            )}
          </div>
        )}
      </header>
      )}

      {/* Main Workspace: Left stage (grid/whiteboard + scoped control bar), Right study chat on desktop */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Left Stage Column: Control bar is always scoped & centered inside this column */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col relative overflow-hidden">
          {/* Scrollable Grid Stage / Full-bleed Whiteboard Stage */}
          <div
            className={`flex-1 flex flex-col min-h-0 ${
              activeTab === 'whiteboard'
                ? 'p-0 pb-0 overflow-hidden relative w-full h-full'
                : `p-3 sm:p-5 overflow-y-auto pb-28 sm:pb-24 md:pb-4 ${
                    !isScreenSharing && sortedOtherParticipants.length <= 3 ? 'md:justify-center' : ''
                  }`
            }`}
          >


          {/* Screen Share Stage (if active) */}
          {isScreenSharing && (
            <div className="mb-4 relative rounded-2xl bg-black border border-zinc-500/40 overflow-hidden shadow-2xl aspect-video max-h-[50vh] landscape:max-h-[75vh] flex flex-col items-center justify-center">
              <video
                ref={attachScreenVideo}
                autoPlay
                playsInline
                className="w-full h-full object-contain"
              />
              <div className="absolute top-3 left-3 px-3 py-1 rounded-full bg-zinc-700/90 text-neutral-950 text-xs font-bold flex items-center gap-1.5 shadow-md">
                <Monitor size={14} />
                <span>Màn hình đang chia sẻ trực tiếp</span>
              </div>
              <button
                type="button"
                onClick={handleToggleScreenShare}
                className="absolute top-3 right-3 px-3 py-1 rounded-full bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer shadow-md"
              >
                <MonitorOff size={14} />
                <span>Dừng chia sẻ</span>
              </button>
            </div>
          )}

          {/* Stage View: Participant Video Grid (Giữ nguyên DOM, chuyển display để tránh huỷ kết nối) */}
          <div
            data-testid="video-grid-container"
            className={`${gridLayoutClass} gap-3 sm:gap-4 transition-all duration-300 ${
              activeTab === 'grid' ? 'grid' : 'hidden'
            }`}
          >
              {/* CURRENT USER TILE */}
              {(() => {
                const isLocalSpeaking = Boolean(speakingMap[participantId] && micEnabled);
                return (
                  <div
                    data-testid="local-video-tile"
                    className={`relative aspect-video rounded-2xl bg-neutral-900/90 overflow-hidden flex flex-col items-center justify-center shadow-lg group transition-all duration-200 ${
                      isLocalSpeaking
                        ? 'border-2 border-zinc-400 ring-2 ring-zinc-400 shadow-[0_0_20px_rgba(255,255,255,0.45)]'
                        : 'border border-zinc-500/40 ring-1 ring-zinc-500/20'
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
                      <div className="flex flex-col items-center gap-2 text-neutral-400">
                        <UserAvatar
                          user={user}
                          name={participantName}
                          size="xl"
                          ring="border-2 border-zinc-400 shadow-md"
                          alt={`${participantName} (Bạn)`}
                          testId="local-preview-avatar"
                        />
                        <span className="text-xs font-medium">{participantName} (Bạn)</span>
                      </div>
                    )}

                    {/* Status Bar */}
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-black/60 backdrop-blur-md text-[11px]">
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="font-semibold text-white truncate">{participantName} (Bạn)</span>
                        {isDebugTester(user?.email) ? (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200 font-mono font-bold border border-amber-400/40">
                            Debug
                          </span>
                        ) : isLadyBoss(user?.email) ? (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-zinc-700/30 text-zinc-300 font-bold border border-zinc-500/40 flex items-center gap-0.5 shadow-sm">
                            <UiSymbol name="👑" /> Nóc nhà PRO
                          </span>
                        ) : (
                          <span className="text-[9px] px-1 rounded bg-zinc-700/30 text-zinc-300">
                            {userRole === 'host' ? 'Host' : userRole === 'guest' ? 'Free' : 'Pro'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isHandRaised && (
                          <span className="p-1 rounded bg-zinc-700 text-white">
                            <Hand size={11} />
                          </span>
                        )}
                        <span
                          className={`p-1 rounded transition-colors ${
                            micEnabled
                              ? isLocalSpeaking
                                ? 'bg-zinc-700 text-white animate-pulse'
                                : 'bg-white/10 text-white'
                              : 'bg-rose-500/80 text-white'
                          }`}
                          title={micEnabled ? (isLocalSpeaking ? 'Đang nói' : 'Micro bật') : 'Micro tắt'}
                        >
                          {micEnabled ? <Mic size={11} /> : <MicOff size={11} />}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* REMOTE PARTICIPANTS — Render qua RemotePeerTile (Memoized, chống re-render khi đếm giờ) */}
              {sortedOtherParticipants.length > 0 ? (
                <>
                  {(isMobileDevice ? sortedOtherParticipants.slice(0, 3) : sortedOtherParticipants).map((peer) => (
                    <RemotePeerTile
                      key={peer.id}
                      peer={peer}
                      stream={remoteStreams[peer.id]}
                      isPeerSpeaking={Boolean(speakingMap[peer.id] && peer.isMicOn !== false)}
                      canAdmin={Boolean(isOwnerEmail(user?.email) || userRole === 'host')}
                      onAdminClick={setSelectedMemberForAdmin}
                    />
                  ))}
                  {isMobileDevice && sortedOtherParticipants.length > 3 && (
                    <div
                      data-testid="mobile-peers-overflow-pill"
                      className="relative aspect-video rounded-2xl bg-zinc-900/90 border border-zinc-800 flex flex-col items-center justify-center p-3 text-center shadow-lg"
                    >
                      <div className="w-10 h-10 rounded-full bg-zinc-700/20 text-zinc-300 font-bold flex items-center justify-center text-sm mb-1 border border-zinc-500/30">
                        +{sortedOtherParticipants.length - 3}
                      </div>
                      <span className="text-[11px] text-zinc-300 font-medium">bạn học khác</span>
                    </div>
                  )}
                </>
              ) : (
                /* Trạng thái phòng trống — Chờ bạn học tham gia */
                <div className="relative aspect-video rounded-2xl bg-neutral-900/40 border border-dashed border-white/15 overflow-hidden flex flex-col items-center justify-center p-6 text-center select-none">
                  <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-neutral-400 mb-3">
                    <Users size={22} />
                  </div>
                  <h4 className="text-xs font-semibold text-white mb-1">Đang chờ bạn học tham gia...</h4>
                  <p className="text-[11px] text-neutral-400 max-w-xs leading-relaxed mb-3">
                    Sao chép mã phòng <code className="text-zinc-300 font-mono">#{roomId}</code> hoặc gửi liên kết mời để cùng học nhóm trực tuyến.
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium transition cursor-pointer flex items-center gap-1.5"
                  >
                    {copiedLink ? <Check size={12} className="text-zinc-300" /> : <Copy size={12} />}
                    <span>{copiedLink ? 'Đã sao chép link' : 'Sao chép link mời'}</span>
                  </button>
                </div>
              )}
            </div>

          {/* Shared Collaborative Whiteboard View - FULL WORKSPACE 100% */}
          <RoomWhiteboardPanel
            roomId={roomId}
            activeTab={activeTab}
            isWhiteboardFullscreen={isWhiteboardFullscreen}
            wbCameraCoords={wbCameraCoords}
            isDraggingWbCamera={isDraggingWbCamera}
            isWhiteboardVideoExpanded={isWhiteboardVideoExpanded}
            setIsWhiteboardVideoExpanded={setIsWhiteboardVideoExpanded}
            onPointerDown={handleWbCameraPointerDown}
            onPointerMove={handleWbCameraPointerMove}
            onPointerUp={handleWbCameraPointerUp}
            participantId={participantId}
            participantName={participantName}
            cameraEnabled={cameraEnabled}
            micEnabled={micEnabled}
            speakingMap={speakingMap}
            attachMainVideo={attachMainVideo}
            sortedOtherParticipants={sortedOtherParticipants}
            remoteStreams={remoteStreams}
            channel={channelRef.current}
            userRole={userRole}
            onDrawerActivity={(isDrawing, drawerName) => {
              setWhiteboardDrawerInfo({ isDrawing, name: drawerName || '' });
            }}
            onToggleFullscreen={toggleWhiteboardFullscreen}
            canvasStrokes={canvasStrokes}
            onStrokesChange={handleStrokesChange}
          />
          </div>

          {/* Floating Bottom Action Toolbar (#room-compact) — scoped inside left stage so it never overlaps Chat */}
          <RoomControlBar
            activeTab={activeTab}
            isWhiteboardFullscreen={isWhiteboardFullscreen}
            canManage={canManage}
            allowMic={room?.settings?.allow_mic !== false}
            allowScreenShare={room?.settings?.allow_screen_share !== false}
            micEnabled={micEnabled}
            cameraEnabled={cameraEnabled}
            isScreenSharing={isScreenSharing}
            isHandRaised={isHandRaised}
            isReactionsMenuOpen={isReactionsMenuOpen}
            isChatOpen={isChatOpen}
            hasUnreadChat={hasUnreadChat}
            messagesCount={messages.length}
            isYouTubeWidgetOpen={isYouTubeWidgetOpen}
            isRecording={roomRecorder.isRecording}
            recordingDurationLabel={formatRecordingDuration(roomRecorder.durationSeconds)}
            onToggleRecord={() => {
              if (roomRecorder.isRecording) {
                roomRecorder.stopRecording();
              } else {
                void roomRecorder.startRecording();
              }
            }}
            onMicClick={() => {
              if (!canManage && room?.settings?.allow_mic === false) {
                setAdminNotice('Chủ phòng đã tắt tính năng này.');
                setTimeout(() => setAdminNotice(null), 3000);
                return;
              }
              setMicEnabled(!micEnabled);
            }}
            onCameraClick={() => {
              setCameraEnabled(!cameraEnabled);
            }}
            onScreenShareClick={() => {
              if (!canManage && room?.settings?.allow_screen_share === false) {
                setAdminNotice('Chủ phòng đã tắt tính năng này.');
                setTimeout(() => setAdminNotice(null), 3000);
                return;
              }
              handleToggleScreenShare();
            }}
            onHandRaiseClick={() => setIsHandRaised(!isHandRaised)}
            onToggleReactionsMenu={() => setIsReactionsMenuOpen(!isReactionsMenuOpen)}
            onTriggerReaction={(emoji) => {
              handleTriggerReaction(emoji);
              setIsReactionsMenuOpen(false);
            }}
            onToggleChat={() => {
              setIsChatOpen(!isChatOpen);
              setHasUnreadChat(false);
            }}
            onToggleAi={() => useAiStore.getState().toggleOpen()}
            onOpenSettings={() => {
              setActiveSettingsTab('av');
              setIsDeviceModalOpen(true);
            }}
            onToggleYouTube={() => setIsYouTubeWidgetOpen((prev) => !prev)}
            onLeaveRoom={handleLeaveRoom}
          />
        </div>

        {/* Study Room Chat Sidebar (Desktop & Mobile) */}
        <RoomChatPanel
          isHidden={activeTab === 'whiteboard' && isWhiteboardFullscreen}
          isChatOpen={isChatOpen}
          messages={messages}
          participantId={participantId}
          participantName={participantName}
          userDisplayName={user?.displayName}
          inputMsg={inputMsg}
          setInputMsg={setInputMsg}
          chatMessagesContainerRef={chatMessagesContainerRef}
          onChatScroll={handleChatScroll}
          onTriggerReaction={handleTriggerReaction}
          onCloseChat={() => setIsChatOpen(false)}
          onSendMessage={handleSendMessage}
        />
      </div>

      {/* Device & Room Administrative Settings Modal */}
      {isDeviceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-neutral-900 border border-white/15 p-5 sm:p-6 text-white shadow-2xl max-h-[88vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Settings size={18} className="text-zinc-300" />
                <h3 className="font-bold text-sm">Cài đặt camera, micro & phòng học</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsDeviceModalOpen(false);
                  setAdminNotice(null);
                }}
                className="p-1 rounded text-neutral-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="flex items-center gap-2 mb-5 p-1 rounded-xl bg-white/5 border border-white/10 text-xs">
              <button
                type="button"
                onClick={() => setActiveSettingsTab('av')}
                className={`flex-1 py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  activeSettingsTab === 'av' ? 'bg-white/20 text-white font-bold' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Camera và micro
              </button>
              <button
                type="button"
                data-testid="tab-room-admin"
                onClick={() => setActiveSettingsTab('room_admin')}
                className={`flex-1 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center justify-center gap-1.5 ${
                  activeSettingsTab === 'room_admin' ? 'bg-white/20 text-white font-bold' : 'text-neutral-400 hover:text-white'
                }`}
              >
                <Lock size={12} />
                <span>Quản trị & mời khách Free</span>
              </button>
            </div>

            {/* Tab 1: Thiết Bị AV */}
            {activeSettingsTab === 'av' && (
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

                {/* Chất lượng Video & Khóa Bitrate WebRTC */}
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
                            if (rtcManagerRef.current) {
                              rtcManagerRef.current.setVideoBitrate(prof.bitrateKbps);
                            }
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

                {/* Tùy chọn lọc âm thanh học nhóm */}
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

                <button
                  type="button"
                  onClick={() => setIsDeviceModalOpen(false)}
                  className="mt-6 w-full py-2.5 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold text-xs transition cursor-pointer"
                >
                  Lưu cài đặt
                </button>
              </div>
            )}

            {/* Tab 2: Quản Trị Phòng & Link Mời Free */}
            {activeSettingsTab === 'room_admin' && (
              <div className="space-y-4 text-xs">
                {/* Thông báo thao tác quản trị */}
                {adminNotice && (
                  <div className="p-2.5 rounded-xl bg-zinc-700/15 border border-zinc-500/30 text-zinc-300 text-[11px] flex items-center gap-1.5">
                    <Check size={14} className="shrink-0" />
                    <span>{adminNotice}</span>
                  </div>
                )}

                {/* Nếu là Chủ phòng (Host) */}
                {userRole === 'host' ? (
                  <>
                    {/* Hộp Trạng thái Quyền hạn Thuê bao Backend */}
                    <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-neutral-300 text-xs">Điều kiện thuê bao trả phí:</span>
                        {eligibility.eligible ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-700/20 text-zinc-300 border border-zinc-500/30 flex items-center gap-1">
                            <ShieldCheck size={12} />
                            Đủ điều kiện (từ 3 tháng)
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-700/20 text-zinc-300 border border-zinc-500/30 flex items-center gap-1">
                            <Lock size={12} />
                            Chưa đủ điều kiện
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-neutral-400 leading-relaxed">
                        {eligibility.reason}
                      </p>
                    </div>

                    {/* Công tắc Bật/Tắt Cho phép khách Free tham gia */}
                    <div className="p-3.5 rounded-xl bg-neutral-800/60 border border-white/10 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-bold text-xs text-white">
                          Cho phép người dùng Free tham gia qua link mời
                        </div>
                        <div className="text-[11px] text-neutral-400">
                          Khách Free có thể vào phòng bằng link mời, học tập và chat cùng nhóm.
                        </div>
                      </div>

                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          data-testid="toggle-allow-free-guests"
                          disabled={!eligibility.eligible}
                          checked={Boolean(room?.allowFreeGuests)}
                          onChange={(e) => handleToggleAllowFree(e.target.checked)}
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-neutral-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-zinc-700 peer-disabled:opacity-40 peer-disabled:cursor-not-allowed" />
                      </label>
                    </div>

                    {/* Quản lý Link Mời có Token */}
                    {room?.allowFreeGuests && (
                      <div className="p-3.5 rounded-xl bg-zinc-700/10 border border-zinc-500/25 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs text-zinc-300 flex items-center gap-1.5">
                            <Sparkles size={14} />
                            Liên kết mời phòng học (đang mở)
                          </span>
                          <span className="text-[10px] font-mono text-zinc-300/80">Code #{roomId}</span>
                        </div>

                        <div className="p-2 rounded-lg bg-black/40 border border-white/10 font-mono text-[10px] text-neutral-300 break-all select-all">
                          {typeof window !== 'undefined' ? window.location.origin : ''}/rooms/{roomId}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            data-testid="btn-copy-free-invite-link"
                            onClick={handleCopyInviteLink}
                            className="flex-1 py-2 rounded-xl bg-zinc-700 hover:bg-zinc-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                          >
                            {copiedLink ? <Check size={14} /> : <Copy size={14} />}
                            <span>{copiedLink ? 'Đã Sao Chép Link' : 'Sao Chép Link Mời'}</span>
                          </button>

                          <button
                            type="button"
                            data-testid="btn-revoke-invite-token"
                            disabled={regeneratingToken}
                            onClick={handleRevokeToken}
                            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-neutral-300 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                            title="Tạo mới phiên mã token"
                          >
                            <RefreshCw size={13} className={regeneratingToken ? 'animate-spin' : ''} />
                            <span>Làm mới link</span>
                          </button>
                        </div>
                        <div className="text-[10px] text-neutral-400">
                          Khách Free có thể truy cập vào học và trò chuyện cùng nhóm qua liên kết này.
                        </div>
                      </div>
                    )}

                    {/* Tùy Chỉnh Thông Tin & Tên Phòng Học */}
                    <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-3">
                      <div className="font-bold text-xs text-white flex items-center gap-1.5">
                        <Sliders size={14} className="text-zinc-300" />
                        <span>Tùy chỉnh &amp; đổi tên phòng học</span>
                      </div>

                      {/* 1. Tên phòng */}
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-300 mb-1">
                          Tên phòng học <span className="text-rose-400">*</span>
                        </label>
                        <input
                          type="text"
                          data-testid="input-update-room-title"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          placeholder="Nhập tên phòng học..."
                          className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-white/10 text-xs text-white placeholder-zinc-400 focus:outline-none focus:border-zinc-500"
                        />
                      </div>

                      {/* 2. Mục tiêu buổi học */}
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-300 mb-1">
                          Mục tiêu buổi học (hiển thị ghim đầu phòng)
                        </label>
                        <input
                          type="text"
                          data-testid="input-update-room-goal"
                          value={editingGoal}
                          onChange={(e) => setEditingGoal(e.target.value)}
                          placeholder="vd: cùng giải đề jlpt n2, 25m học / 5m nghỉ..."
                          className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-white/10 text-xs text-white placeholder-zinc-400 focus:outline-none focus:border-zinc-500"
                        />
                      </div>

                      {/* 3. Thể loại không gian */}
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-300 mb-1">Thể loại không gian</label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {ROOM_CATEGORIES.map((cat) => (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => setEditingCategory(cat.id)}
                              className={`px-2 py-1.5 rounded-lg text-left text-[11px] flex items-center gap-1.5 border transition cursor-pointer ${
                                editingCategory === cat.id
                                  ? 'bg-zinc-700/20 text-zinc-300 border-zinc-500/40 font-semibold'
                                  : 'bg-white/5 text-neutral-400 border-white/5 hover:text-white'
                              }`}
                            >
                              <span>{cat.icon}</span>
                              <span className="truncate">{cat.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 4. Mật khẩu PIN & Sức chứa */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-medium text-neutral-300">Mật khẩu pin</label>
                            <span className="text-[9px] text-neutral-400">Trống = mở</span>
                          </div>
                          <input
                            type="text"
                            data-testid="input-update-room-passcode"
                            value={editingPasscode}
                            onChange={(e) => setEditingPasscode(e.target.value)}
                            placeholder="vd: 1234"
                            className="w-full px-2.5 py-1.5 rounded-lg bg-neutral-950 border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-zinc-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-neutral-300 mb-1">Sức chứa tối đa</label>
                          <select
                            value={editingMaxParticipants}
                            onChange={(e) => setEditingMaxParticipants(parseInt(e.target.value, 10))}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-neutral-950 border border-white/10 text-xs text-white focus:outline-none focus:border-zinc-500 cursor-pointer"
                          >
                            <option value={2}>2 người</option>
                            <option value={4}>4 người</option>
                            <option value={6}>6 người</option>
                            <option value={10}>10 người</option>
                            <option value={25}>25 người</option>
                            <option value={50}>50 người</option>
                          </select>
                        </div>
                      </div>

                      {/* 5. Quy định chuyên sâu */}
                      <div className="space-y-1.5 pt-1.5 border-t border-white/10 text-[11px]">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingSilentMode}
                            onChange={(e) => setEditingSilentMode(e.target.checked)}
                            className="rounded bg-neutral-950 border-white/20 text-zinc-300 focus:ring-0"
                          />
                          <span className="text-neutral-300">Siêu tập trung (tự động tắt micro khi tham gia)</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingRequireCam}
                            onChange={(e) => setEditingRequireCam(e.target.checked)}
                            className="rounded bg-neutral-950 border-white/20 text-zinc-300 focus:ring-0"
                          />
                          <span className="text-neutral-300">Yêu cầu bật camera (study with me)</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingHostOnlyTimer}
                            onChange={(e) => setEditingHostOnlyTimer(e.target.checked)}
                            className="rounded bg-neutral-950 border-white/20 text-zinc-300 focus:ring-0"
                          />
                          <span className="text-neutral-300">Chỉ chủ phòng điều khiển Pomodoro</span>
                        </label>
                      </div>

                      <button
                        type="button"
                        data-testid="btn-save-room-customization"
                        onClick={handleSaveRoomCustomization}
                        className="w-full py-2 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold text-xs transition cursor-pointer"
                      >
                        Lưu thay đổi phòng học
                      </button>
                    </div>

                    {/* Vùng Nguy Hiểm: Đóng phòng & Xóa phòng */}
                    <div className="pt-3 border-t border-white/10 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-bold text-xs text-rose-400">Đóng phòng học</div>
                          <div className="text-[10px] text-neutral-400">Tạm dừng phiên học và ngắt kết nối mọi thành viên.</div>
                        </div>
                        <button
                          type="button"
                          data-testid="btn-close-room"
                          onClick={handleCloseRoom}
                          className="px-3.5 py-1.5 rounded-xl bg-rose-500/20 border border-rose-500/30 text-rose-300 hover:bg-rose-500 hover:text-white font-bold text-xs transition cursor-pointer"
                        >
                          Đóng phòng
                        </button>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-white/5">
                        <div>
                          <div className="font-bold text-xs text-rose-500 flex items-center gap-1">
                            <Trash2 size={13} />
                            <span>Xóa phòng vĩnh viễn</span>
                          </div>
                          <div className="text-[10px] text-neutral-400">Xóa sạch phòng khỏi hệ thống và hủy bỏ liên kết.</div>
                        </div>
                        <button
                          type="button"
                          data-testid="btn-delete-room"
                          onClick={() => setIsConfirmDeleteModalOpen(true)}
                          className="px-3.5 py-1.5 rounded-xl bg-rose-600/30 border border-rose-600/50 text-rose-200 hover:bg-rose-600 hover:text-white font-bold text-xs transition cursor-pointer"
                        >
                          Xóa vĩnh viễn
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  /* Giao diện xem của Thành viên hoặc Khách */
                  <div className="space-y-3">
                    <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-neutral-400">Mã phòng:</span>
                        <span className="font-mono font-bold text-white">#{roomId}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-neutral-400">Chủ phòng:</span>
                        <span className="text-neutral-200">{room?.hostEmail}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-neutral-400">Vai trò của bạn:</span>
                        <span className="font-bold text-zinc-300">
                          {userRole === 'member' ? 'Thành viên PRO' : 'Khách mời Free'}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-neutral-800/50 border border-white/5 text-[11px] text-neutral-400 flex items-start gap-2">
                      <Info size={14} className="text-neutral-400 shrink-0 mt-0.5" />
                      <span>
                        Chỉ chủ phòng mới có quyền quản trị cài đặt phòng, bật/tắt quyền mời khách Free và đóng phòng học.
                      </span>
                    </div>

                    {userRole === 'guest' && (
                      <div className="p-3 rounded-xl bg-zinc-700/10 border border-zinc-500/20 text-[11px] text-zinc-300 flex items-center justify-between">
                        <span>Bạn muốn tự tạo phòng và lưu trữ lịch sử học tập?</span>
                        <button
                          type="button"
                          onClick={() => router.navigate('/billing')}
                          className="px-2.5 py-1 rounded-lg bg-zinc-700 text-white font-bold text-[10px] shrink-0 ml-2"
                        >
                          Nâng cấp PRO
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating Synchronized YouTube Widget */}
      {isYouTubeWidgetOpen && (
        <div
          data-testid="floating-youtube-widget"
          className="fixed z-40 rounded-2xl bg-neutral-900/95 border border-white/15 shadow-2xl backdrop-blur-xl overflow-hidden flex flex-col w-[360px] sm:w-[420px] max-w-[90vw]"
          style={{
            left: `${youtubeWidgetPos.x}px`,
            top: `${youtubeWidgetPos.y}px`
          }}
        >
          {/* Header bar / Drag handle */}
          <div
            className="px-3.5 py-2.5 bg-neutral-800/80 border-b border-white/10 flex items-center justify-between cursor-move select-none"
            onMouseDown={handleYouTubeDragStart}
          >
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Music size={14} className="text-rose-400" />
              <span>YouTube Lofi beats (đồng bộ nhóm)</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsYouTubeWidgetOpen(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-neutral-400 hover:text-white transition cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Quick Stream Preset Selectors & Custom Link Input */}
          <div className="p-2.5 bg-neutral-950/60 border-b border-white/5 space-y-2 text-xs">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={youtubeInputUrl}
                onChange={(e) => setYoutubeInputUrl(e.target.value)}
                placeholder="Dán link hoặc video id YouTube..."
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-white focus:outline-none focus:border-rose-400"
              />
              <button
                type="button"
                onClick={handleApplyYouTubeUrl}
                className="px-2.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold text-[11px] transition cursor-pointer"
              >
                Phát
              </button>
            </div>
            <div className="flex items-center gap-1 flex-wrap text-[10px]">
              <span className="text-neutral-400">Gợi ý:</span>
              <button
                type="button"
                onClick={() => switchYouTubeVideo('rFZHOHl-L8A')}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-neutral-200 cursor-pointer"
              >
                <UiSymbol name="☕" /> Lofi Girl
              </button>
              <button
                type="button"
                onClick={() => switchYouTubeVideo('4xDzrJKXOOY')}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-neutral-200 cursor-pointer"
              >
                <UiSymbol name="🌆" /> Synthwave
              </button>
              <button
                type="button"
                onClick={() => switchYouTubeVideo('h2zkV-l_TbY')}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-neutral-200 cursor-pointer"
              >
                <UiSymbol name="🌧️" /> Cafe mưa
              </button>
            </div>
          </div>

          {/* Embedded 16:9 Iframe Player */}
          <div className="relative aspect-video w-full bg-black">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${youtubeVideoId}?autoplay=1&enablejsapi=1&origin=${encodeURIComponent(typeof window !== 'undefined' ? window.location.origin : 'https://pomofocus-workspace.vercel.app')}`}
              referrerPolicy="strict-origin-when-cross-origin"
              title="YouTube Study Room Sync"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0"
            />
          </div>
        </div>
      )}

      {/* Modal Quản Trị Thành Viên & Bảng Quản Trị Phòng Học */}
      <RoomAdminModal
        selectedMemberForAdmin={selectedMemberForAdmin}
        onCloseMemberModal={() => setSelectedMemberForAdmin(null)}
        onGiveawayPro={handleGiveawayPro}
        onForceMute={handleForceMute}
        onKickMember={handleKickMember}
        isHostControlsModalOpen={isHostControlsModalOpen}
        onCloseHostControls={() => setIsHostControlsModalOpen(false)}
        isMaster={isMaster}
        room={room}
        otherParticipants={otherParticipants}
        onToggleRoomSetting={handleToggleRoomSetting}
        editRoomTitle={editRoomTitle}
        setEditRoomTitle={setEditRoomTitle}
        editRoomPasscode={editRoomPasscode}
        setEditRoomPasscode={setEditRoomPasscode}
        onSaveRoomDetails={handleSaveRoomDetails}
        onOpenConfirmDelete={() => setIsConfirmDeleteOpen(true)}
      />

      {/* MODAL XÁC NHẬN XÓA PHÒNG VĨNH VIỄN */}
      {isConfirmDeleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md select-none"
        >
          <div className="w-full max-w-sm rounded-3xl border border-rose-500/30 bg-neutral-900 p-6 shadow-2xl text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-400 flex items-center justify-center mx-auto border border-rose-500/30">
              <AlertTriangle size={24} />
            </div>
            <div>
              <h4 className="text-base font-bold text-white">Xác nhận xóa phòng vĩnh viễn?</h4>
              <p className="text-xs text-neutral-400 mt-1">
                Hành động này sẽ giải phóng liên kết phòng và xóa toàn bộ dữ liệu phiên học. Không thể hoàn tác.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsConfirmDeleteOpen(false)}
                className="flex-1 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs transition cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                data-testid="btn-confirm-delete-permanent"
                onClick={() => {
                  setIsConfirmDeleteOpen(false);
                  setIsHostControlsModalOpen(false);
                  handleDeleteRoomPermanently();
                }}
                className="flex-1 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs transition cursor-pointer shadow-lg active:scale-95"
              >
                Xóa vĩnh viễn
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Hết Hạn 45 Phút Cho Phòng Free / 90 Phút Cho Public Pod (Có 10s Grace Period Auto-Kick) */}
      {isFreeExpiredModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="free-room-expired-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/[0.85] backdrop-blur-md"
        >
          <div className="w-full max-w-md rounded-2xl bg-neutral-900 border border-zinc-500/30 p-6 shadow-2xl text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-full bg-zinc-700/20 border border-zinc-500/40 flex items-center justify-center text-zinc-300">
              <Clock size={28} />
            </div>
            <div>
              <h3 id="free-room-expired-title" className="text-lg font-bold text-white mb-1">
                Đã hết thời gian học tập!
              </h3>
              <p className="text-xs text-neutral-300 leading-relaxed">
                {expiredReason}{' '}
                Bạn sẽ được tự động đưa ra sảnh sau{' '}
                <span className="text-zinc-200 font-semibold font-mono tabular-nums">{graceCountdown} giây</span>
              </p>
            </div>
            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                data-testid="btn-modal-upgrade-pro"
                onClick={() => router.navigate('/billing')}
                className="w-full py-2.5 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 shadow-lg shadow-[#60A5FA]/20"
              >
                <Sparkles size={15} />
                <span>Nâng cấp PRO để học không giới hạn</span>
              </button>
              <button
                type="button"
                data-testid="btn-modal-return-lobby"
                onClick={() => router.navigate('/rooms')}
                className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs transition cursor-pointer"
              >
                Rời phòng ngay ({graceCountdown}s)
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal xác nhận xóa phòng vĩnh viễn */}
      {isConfirmDeleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-2xl bg-zinc-900 border border-rose-500/30 p-6 text-white shadow-2xl">
            <div className="w-12 h-12 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mb-4">
              <Trash2 size={24} />
            </div>
            <h3 className="text-base font-bold text-white mb-2">Xác nhận xóa phòng vĩnh viễn</h3>
            <p className="text-xs text-zinc-300 mb-5 leading-relaxed">
              Bạn có chắc chắn muốn xóa vĩnh viễn phòng <strong>{room?.title || `#${roomId}`}</strong>? Mọi người trong phòng sẽ bị ngắt kết nối và phòng sẽ bị gỡ bỏ hoàn toàn khỏi hệ thống.
            </p>
            <div className="flex items-center gap-3 justify-end">
              <button
                type="button"
                onClick={() => setIsConfirmDeleteModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-300 transition cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                data-testid="confirm-delete-room-in-view-btn"
                onClick={handleConfirmDeleteRoomInView}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white transition cursor-pointer shadow-lg shadow-rose-950/50"
              >
                Xóa vĩnh viễn
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI Study Companion Drawer */}
      <AiCompanionWidget />
    </div>
  );
};

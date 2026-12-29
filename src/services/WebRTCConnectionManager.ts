/**
 * POMOFOCUS WEBRTC CONNECTION MANAGER (FULL-MESH MATRIX)
 * ==============================================================================
 * Quản lý kết nối P2P Full-Mesh thời gian thực giữa 3 đến 10 học viên trong phòng học
 * qua Targeted Signaling Matrix trên Supabase Realtime & BroadcastChannel,
 * hỗ trợ điều chỉnh băng thông thích ứng (Adaptive Bandwidth Throttling)
 * và Perfect Negotiation (Deterministic Polite Peer Pattern).
 */

import type { RealtimeChannel } from '@/lib/supabase';

export type VideoQualityLevel = 'low' | 'standard' | 'high';

export interface VideoQualityProfile {
  label: string;
  sublabel: string;
  width: { ideal: number; max: number };
  height: { ideal: number; max: number };
  frameRate: { ideal: number; max: number };
  bitrateKbps: number;
}

export const VIDEO_QUALITY_PROFILES: Record<VideoQualityLevel, VideoQualityProfile> = {
  low: {
    label: 'Tiết kiệm pin / 4G (360p)',
    sublabel: '360p @ 15fps, ~180-250 kbps - Siêu nhẹ, mạng yếu vẫn mượt',
    width: { ideal: 480, max: 640 },
    height: { ideal: 360, max: 480 },
    frameRate: { ideal: 15, max: 15 },
    bitrateKbps: 250,
  },
  standard: {
    label: 'Tiêu chuẩn học tập (480p - Khuyên dùng)',
    sublabel: '480p @ 24fps, ~450 kbps - Cân bằng mượt mà, không nóng máy',
    width: { ideal: 640, max: 854 },
    height: { ideal: 480, max: 480 },
    frameRate: { ideal: 24, max: 24 },
    bitrateKbps: 450,
  },
  high: {
    label: 'Độ nét cao (720p)',
    sublabel: '720p @ 24fps, ~900 kbps - Rõ nét bảng viết, yêu cầu Wi-Fi tốt',
    width: { ideal: 1280, max: 1280 },
    height: { ideal: 720, max: 720 },
    frameRate: { ideal: 24, max: 30 },
    bitrateKbps: 900,
  },
};

export interface P2PSignalPayload {
  signalId?: string;
  fromPeerId: string;
  targetPeerId: string; // ID của máy đích cần bắt tay
  signalType: 'OFFER' | 'ANSWER' | 'ICE_CANDIDATE' | 'RECONNECT_REQUEST';
  data: any;
}

export interface WebRTCCallbacks {
  onRemoteStream: (peerId: string, stream: MediaStream) => void;
  onPeerLeave: (peerId: string) => void;
  onConnectionStateChange?: (peerId: string, state: RTCPeerConnectionState) => void;
}

const buildIceServers = (): RTCIceServer[] => {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'turn:openrelay.metered.ca:80', username: 'openrelay', credential: 'openrelay' },
    { urls: 'turn:openrelay.metered.ca:443', username: 'openrelay', credential: 'openrelay' },
    { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelay', credential: 'openrelay' },
    { urls: 'turns:openrelay.metered.ca:443?transport=tcp', username: 'openrelay', credential: 'openrelay' },
  ];
  try {
    const env = (import.meta as any)?.env;
    const customUrls = typeof env?.VITE_TURN_URLS === 'string'
      ? env.VITE_TURN_URLS.split(',').map((s: string) => s.trim()).filter(Boolean)
      : [];
    if (customUrls.length > 0 && env?.VITE_TURN_USERNAME && env?.VITE_TURN_CREDENTIAL) {
      servers.push({
        urls: customUrls,
        username: String(env.VITE_TURN_USERNAME),
        credential: String(env.VITE_TURN_CREDENTIAL),
      });
    }
  } catch {}
  return servers;
};

export const DEFAULT_RTC_CONFIG: RTCConfiguration = {
  iceServers: buildIceServers(),
  iceCandidatePoolSize: 10,
};

export const ICE_SERVERS = DEFAULT_RTC_CONFIG;

export class WebRTCConnectionManager {
  private localStream: MediaStream | null = null;
  private remoteStreams = new Map<string, MediaStream>();
  private destroyed = false;
  private signalingCleanup: Array<() => void> = [];
  private peerConnections: Map<string, RTCPeerConnection> = new Map();
  private pendingCandidates: Map<string, RTCIceCandidateInit[]> = new Map();
  private channel: RealtimeChannel;
  private myUserId: string;
  private callbacks: WebRTCCallbacks;
  private broadcastChannel: BroadcastChannel | null = null;
  private currentBitrateKbps: number = 450;
  private makingOfferMap: Map<string, boolean> = new Map();
  private disconnectTimers: Map<string, any> = new Map();
  private presenceLeaveTimers: Map<string, any> = new Map();
  private dataChannels: Map<string, RTCDataChannel> = new Map();
  private natKeepAliveInterval: any = null;
  private seenSignalIds: Set<string> = new Set();
  private peerSignalChains: Map<string, Promise<void>> = new Map();
  private signalSeq = 0;

  private enqueuePeerTask(peerId: string, task: () => Promise<void>) {
    const prev = this.peerSignalChains.get(peerId) || Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(async () => {
        if (this.destroyed) return;
        await task();
      })
      .catch((err) => {
        console.warn(`[WebRTC] Lỗi hàng đợi tín hiệu cho ${peerId}:`, err);
      });
    this.peerSignalChains.set(peerId, next);
    return next;
  }

  constructor(channel: RealtimeChannel, myUserId: string, callbacks: WebRTCCallbacks) {
    this.channel = channel;
    this.myUserId = myUserId;
    this.callbacks = callbacks;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.broadcastChannel = new BroadcastChannel(`pomofocus_webrtc_bus_${channel.topic}`);
      } catch (err) {
        console.warn('Lỗi khởi tạo BroadcastChannel:', err);
      }
    }
    this.setupSignalingListeners();
    this.startKeepAlive();
  }

  /**
   * Tự động điều chỉnh băng thông theo sĩ số phòng (Mesh Bandwidth Control)
   * - 2 người: 480p @ 450 kbps
   * - 3 đến 5 người: 360p @ 250 kbps
   * - 6 đến 10 người: 360p @ 180 kbps
   */
  public updateMeshBandwidth(totalParticipants: number) {
    let targetBitrate = 450;
    if (totalParticipants <= 2) {
      targetBitrate = 450;
    } else if (totalParticipants <= 5) {
      targetBitrate = 250;
    } else {
      targetBitrate = 180;
    }
    this.setVideoBitrate(targetBitrate);
  }

  /** Giới hạn bitrate và tối ưu độ ổn định khung hình cho từng peer connection */
  public applyBitrateLimit(pc: RTCPeerConnection, bitrateKbps: number = this.currentBitrateKbps) {
    try {
      const senders = pc.getSenders();
      const videoSender = senders.find((s) => s.track && s.track.kind === 'video');
      if (videoSender && typeof videoSender.getParameters === 'function') {
        const params = videoSender.getParameters();
        if (params && params.encodings && params.encodings.length > 0) {
          params.encodings[0].maxBitrate = bitrateKbps * 1000;
          (params.encodings[0] as any).degradationPreference = 'maintain-framerate';
          videoSender.setParameters(params).catch((err) => {
            console.debug('[WebRTC] setParameters bitrate warning:', err);
          });
        }
      }
    } catch (err) {
      console.debug('[WebRTC] applyBitrateLimit warning:', err);
    }
  }

  /** Đặt bitrate và cập nhật ngay lập tức cho tất cả peer connections trong Mesh */
  public setVideoBitrate(bitrateKbps: number) {
    this.currentBitrateKbps = bitrateKbps;
    this.peerConnections.forEach((pc) => {
      this.applyBitrateLimit(pc, bitrateKbps);
    });
  }

  /** Thay thế riêng track video (dùng cho bật/tắt chia sẻ màn hình mà không làm mất mic audio) */
  public replaceVideoTrack(track: MediaStreamTrack | null) {
    this.peerConnections.forEach((pc, peerId) => {
      if (pc.signalingState === 'closed') return;
      const senders = pc.getSenders();
      const videoSender = senders.find((s) => s.track?.kind === 'video');
      if (videoSender) {
        videoSender.replaceTrack(track).catch((err) => {
          console.warn('[WebRTC] Lỗi replaceVideoTrack:', err);
        });
        this.applyBitrateLimit(pc);
      } else if (track && this.localStream) {
        try {
          pc.addTrack(track, this.localStream);
          if (pc.signalingState === 'stable') {
            void this.callPeer(peerId, true);
          }
        } catch (err) {
          console.warn('[WebRTC] Lỗi addTrack video:', err);
        }
      }
    });
  }

  /** Cập nhật luồng hình ảnh/âm thanh của máy mình cho toàn bộ ma trận P2P */
  public setLocalStream(stream: MediaStream) {
    this.localStream = stream;
    this.peerConnections.forEach((pc, peerId) => {
      if (pc.signalingState === 'closed') return;
      const senders = pc.getSenders();
      let needsRenegotiation = false;
      stream.getTracks().forEach((track) => {
        const sender = senders.find((s) => s.track?.kind === track.kind);
        if (sender) {
          sender.replaceTrack(track).catch((err) => {
            console.warn('Lỗi replaceTrack:', err);
          });
        } else {
          try {
            pc.addTrack(track, stream);
            needsRenegotiation = true;
          } catch (err) {
            console.warn('Lỗi thêm track vào peer:', err);
          }
        }
      });
      this.applyBitrateLimit(pc);
      if (needsRenegotiation && pc.signalingState === 'stable') {
        void this.callPeer(peerId, true);
      }
    });
  }

  /**
   * Targeted Signaling Matrix:
   * Gửi bản tin P2P có chỉ định rõ `fromPeerId` và `targetPeerId`.
   * Hỗ trợ đồng thời cả format mới `p2p-signal` và legacy events để tương thích tối đa.
   */
  private sendTargetedSignal(
    signalType: 'OFFER' | 'ANSWER' | 'ICE_CANDIDATE' | 'RECONNECT_REQUEST',
    targetPeerId: string,
    data: any
  ) {
    if (this.destroyed) return;
    let cleanData = data;
    if (signalType === 'ICE_CANDIDATE' && data) {
      cleanData = typeof data.toJSON === 'function' ? data.toJSON() : {
        candidate: data.candidate,
        sdpMid: data.sdpMid,
        sdpMLineIndex: data.sdpMLineIndex,
        usernameFragment: data.usernameFragment
      };
    } else if ((signalType === 'OFFER' || signalType === 'ANSWER') && data) {
      cleanData = typeof data.toJSON === 'function' ? data.toJSON() : {
        type: data.type,
        sdp: data.sdp
      };
    }

    const signalId = `${this.myUserId}_${Date.now()}_${++this.signalSeq}`;
    const payload: P2PSignalPayload & { senderId: string; targetId: string; sdp?: any; candidate?: any } = {
      signalId,
      fromPeerId: this.myUserId,
      targetPeerId,
      senderId: this.myUserId,
      targetId: targetPeerId,
      signalType,
      data: cleanData,
      ...(signalType === 'OFFER' || signalType === 'ANSWER' ? { sdp: cleanData } : { candidate: cleanData })
    };

    // 1. Kênh p2p-signal thống nhất trên Supabase Realtime
    this.channel.send({
      type: 'broadcast',
      event: 'p2p-signal',
      payload,
    });

    // 2. Local BroadcastChannel liên lạc giữa các tab cùng trình duyệt (dùng cùng signalId để khử trùng lặp)
    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage({
          event: 'p2p-signal',
          payload,
        });
      } catch (err) {
        console.warn('[WebRTC] Lỗi BroadcastChannel postMessage:', err);
      }
    }
  }

  /** Lắng nghe các bản tin Signaling từ Supabase Broadcast & BroadcastChannel */
  private setupSignalingListeners() {
    const handleIncomingSignal = async (event: string, payload: any) => {
      if (!payload || this.destroyed) return;

      const from = payload.fromPeerId || payload.senderId;
      const target = payload.targetPeerId || payload.targetId;
      const type =
        payload.signalType ||
        (event === 'webrtc-offer'
          ? 'OFFER'
          : event === 'webrtc-answer'
          ? 'ANSWER'
          : event === 'webrtc-candidate'
          ? 'ICE_CANDIDATE'
          : payload.sdp?.type === 'offer'
          ? 'OFFER'
          : payload.sdp?.type === 'answer'
          ? 'ANSWER'
          : 'ICE_CANDIDATE');
      const data = payload.data !== undefined ? payload.data : (payload.sdp || payload.candidate);

      // Nếu không gửi cho mình hoặc tin do chính mình phát -> Bỏ qua ngay lập tức
      if (!from || from === this.myUserId) return;
      if (target !== this.myUserId) return;

      // Khử trùng lặp signalId (khi nhận đồng thời qua Supabase Realtime + BroadcastChannel hoặc legacy event)
      if (payload.signalId) {
        if (this.seenSignalIds.has(payload.signalId)) return;
        this.seenSignalIds.add(payload.signalId);
        if (this.seenSignalIds.size > 500) {
          const oldest = this.seenSignalIds.values().next().value;
          if (oldest) this.seenSignalIds.delete(oldest);
        }
      }

      // Đưa toàn bộ tín hiệu cùng 1 peer vào hàng đợi tuần tự để triệt tiêu race condition SDP / InvalidStateError
      await this.enqueuePeerTask(from, async () => {
        if (type === 'OFFER') {
          await this.handleOffer(from, data);
        } else if (type === 'ANSWER') {
          await this.handleAnswer(from, data);
        } else if (type === 'ICE_CANDIDATE') {
          await this.handleCandidate(from, data);
        } else if (type === 'RECONNECT_REQUEST') {
          await this.performCallPeer(from, true);
        }
      });
    };

    // Supabase Channel listeners
    for (const event of ['p2p-signal', 'webrtc-offer', 'webrtc-answer', 'webrtc-candidate']) {
      const listener = (payload: any) => handleIncomingSignal(event, payload?.payload || payload);
      this.channel.on('broadcast', { event }, listener);
      this.signalingCleanup.push(() => this.channel.off?.('broadcast', { event }, listener));
    }
    const handlePresenceLeave = (payload: any) => {
      for (const presence of payload?.leftPresences || []) {
        const peerId = presence.key || presence.user_id || presence.userId;
        if (!peerId || peerId === this.myUserId) continue;
        // Chờ 4 giây ân hạn để tránh rớt P2P khi Supabase Presence cập nhật metadata hoặc rung mạng ngắn
        const existingTimer = this.presenceLeaveTimers.get(peerId);
        if (existingTimer) clearTimeout(existingTimer);
        const timer = setTimeout(() => {
          this.presenceLeaveTimers.delete(peerId);
          if (this.destroyed) return;
          const presenceState = typeof (this.channel as any).presenceState === 'function'
            ? (this.channel as any).presenceState()
            : null;
          if (presenceState && presenceState[peerId]?.length > 0) {
            return;
          }
          const pc = this.peerConnections.get(peerId);
          if (pc && pc.connectionState === 'connected') {
            return;
          }
          this.closeConnection(peerId);
        }, 4000);
        this.presenceLeaveTimers.set(peerId, timer);
      }
    };
    const handlePresenceJoin = (payload: any) => {
      for (const presence of payload?.newPresences || []) {
        const peerId = presence.key || presence.user_id || presence.userId;
        if (!peerId) continue;
        const timer = this.presenceLeaveTimers.get(peerId);
        if (timer) {
          clearTimeout(timer);
          this.presenceLeaveTimers.delete(peerId);
        }
      }
    };
    this.channel.on('presence', { event: 'leave' }, handlePresenceLeave);
    this.channel.on('presence', { event: 'join' }, handlePresenceJoin);
    this.signalingCleanup.push(() => this.channel.off?.('presence', { event: 'leave' }, handlePresenceLeave));
    this.signalingCleanup.push(() => this.channel.off?.('presence', { event: 'join' }, handlePresenceJoin));

    // Local BroadcastChannel listener
    if (this.broadcastChannel) {
      this.broadcastChannel.onmessage = (e: MessageEvent) => {
        const msg = e.data;
        if (msg && msg.event && msg.payload) {
          handleIncomingSignal(msg.event, msg.payload);
        }
      };
    }
  }

  /**
   * Bắt đầu gửi ping giữ kết nối NAT qua DataChannel và WebSocket (Keep-Alive)
   * Giúp các cổng NAT trên mạng 4G/Wi-Fi của điện thoại không bị timeout/đóng cổng
   */
  private startKeepAlive() {
    if (this.natKeepAliveInterval) clearInterval(this.natKeepAliveInterval);
    this.natKeepAliveInterval = setInterval(() => {
      // 1. Gói tin ping giữ đục lỗ NAT UDP/SCTP qua DataChannel
      this.dataChannels.forEach((dc) => {
        if (dc && dc.readyState === 'open') {
          try {
            dc.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }));
          } catch {
            // Bỏ qua lỗi gửi socket
          }
        }
      });

      // 2. Gói tin ping giữ cổng NAT WebSocket trên 4G/Wifi qua Supabase Realtime Channel
      try {
        this.channel.send({
          type: 'broadcast',
          event: 'p2p-keepalive',
          payload: {
            fromPeerId: this.myUserId,
            timestamp: Date.now(),
          },
        });
      } catch {
        // Bỏ qua lỗi gửi socket
      }
    }, 20000); // 20 giây một lần theo yêu cầu
  }

  /**
   * Kích hoạt ICE Restart để tự động đục lỗ lại mạng khi bị ngắt kết nối (4G/Wi-Fi jitter)
   */
  public async restartIceForPeer(peerId: string) {
    return this.enqueuePeerTask(peerId, async () => {
      const pc = this.peerConnections.get(peerId);
      if (!pc || pc.signalingState === 'closed' || this.makingOfferMap.get(peerId)) return;
      if (pc.signalingState !== 'stable') {
        // Nếu kết nối đang kẹt ở trạng thái signaling lỗi và failed -> tái tạo sạch
        if (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed') {
          this.recreatePeerConnection(peerId);
        }
        return;
      }
      try {
        if (import.meta.env.DEV) console.log(`[WebRTC] Kích hoạt ICE Restart cho peer ${peerId}`);
        this.makingOfferMap.set(peerId, true);
        const offer = await pc.createOffer({ iceRestart: true });
        await pc.setLocalDescription(offer);
        if (!this.destroyed && this.peerConnections.get(peerId) === pc) this.sendTargetedSignal('OFFER', peerId, offer);
      } catch (err) {
        console.warn(`[WebRTC] Lỗi createOffer với iceRestart cho ${peerId}:`, err);
      } finally {
        this.makingOfferMap.set(peerId, false);
      }
    });
  }

  /**
   * Kích hoạt ICE Restart đồng loạt trên tất cả các kết nối P2P đang mở khi thiết bị nhận sự kiện online
   */
  public restartAllPeers(): void {
    if (import.meta.env.DEV) console.log('[WebRTC] Kích hoạt restartAllPeers cho toàn bộ ma trận P2P');
    this.peerConnections.forEach((pc, peerId) => {
      if (pc && pc.signalingState !== 'closed') {
        this.restartIceForPeer(peerId);
      }
    });
  }
  /**
   * Tự động kiểm tra và phục hồi các kết nối peer bị đứt đoạn (Background / Network Change)
   */
  public checkAndRecoverStalePeers() {
    this.peerConnections.forEach((pc, peerId) => {
      const isFailedOrDisconnected =
        pc.connectionState === 'disconnected' ||
        pc.connectionState === 'failed' ||
        pc.iceConnectionState === 'disconnected' ||
        pc.iceConnectionState === 'failed';

      if (isFailedOrDisconnected) {
        if (import.meta.env.DEV) console.log(`[WebRTC Self-Healing] Phục hồi peer ${peerId} (state: ${pc.connectionState}/${pc.iceConnectionState})`);
        this.restartIceForPeer(peerId);
      }
    });
  }

  /**
   * Tái tạo lại PeerConnection hoàn toàn sạch mới nếu ICE Restart bị kẹt
   */
  public recreatePeerConnection(peerId: string) {
    if (this.destroyed) return;
    if (import.meta.env.DEV) console.log(`[WebRTC] Tái tạo PeerConnection sạch mới cho ${peerId}`);
    this.releasePeerResources(peerId);
    if (this.myUserId > peerId) {
      void this.callPeer(peerId, true);
    } else {
      this.peerConnections.set(peerId, this.createPeerConnection(peerId));
      // Báo cho peer có ID lớn hơn biết để chủ động gửi Offer mới thay vì treo im lặng
      this.sendTargetedSignal('RECONNECT_REQUEST', peerId, { reason: 'recreate' });
    }
  }

  /**
   * Đồng bộ toàn diện danh sách thành viên trong phòng (Mesh Topology Sync)
   * Tự động bắt tay theo Deterministic Polite Peer Pattern (Chuỗi ID lớn hơn sẽ gọi offer)
   * LƯU Ý: Tuyệt đối KHÔNG tự ý đóng kết nối peer khi presence chập chờn 1-2s
   */
  public syncMeshPeers(activePeerIds: string[]) {
    // 1. Kết nối với các peer mới & hủy hẹn giờ presence leave nếu peer đã quay lại
    activePeerIds.forEach((peerId) => {
      if (!peerId || peerId === this.myUserId) return;
      const leaveTimer = this.presenceLeaveTimers.get(peerId);
      if (leaveTimer) {
        clearTimeout(leaveTimer);
        this.presenceLeaveTimers.delete(peerId);
      }
      const existing = this.peerConnections.get(peerId);
      if (!existing || existing.signalingState === 'closed') {
        // Quy ước: Máy có ID chuỗi lớn hơn sẽ chủ động tạo Offer
        if (this.myUserId > peerId) {
          this.callPeer(peerId);
        }
      }
    });

    // 2. Tự động cân đối băng thông theo sĩ số phòng
    this.updateMeshBandwidth(activePeerIds.length + 1);
  }

  private async performCallPeer(peerId: string, forceRenegotiate: boolean = false) {
    if (this.destroyed || !peerId || peerId === this.myUserId) return;
    const existing = this.peerConnections.get(peerId);
    if (existing && existing.signalingState !== 'closed') {
      if (existing.signalingState === 'stable' && !forceRenegotiate) {
        return;
      }
      if (existing.signalingState !== 'stable') {
        return;
      }
    }

    try {
      this.makingOfferMap.set(peerId, true);
      const pc = existing && existing.signalingState !== 'closed'
        ? existing
        : this.createPeerConnection(peerId);
      this.peerConnections.set(peerId, pc);

      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await pc.setLocalDescription(offer);

      if (!this.destroyed && this.peerConnections.get(peerId) === pc) {
        this.sendTargetedSignal('OFFER', peerId, offer);
      }
    } catch (err) {
      console.warn(`[WebRTC] Lỗi tạo offer tới ${peerId}:`, err);
    } finally {
      this.makingOfferMap.set(peerId, false);
    }
  }

  /** Khởi tạo kết nối tới một peer cụ thể (Tạo SDP Offer tuần tự qua hàng đợi để triệt tiêu glare/InvalidStateError) */
  public async callPeer(peerId: string, forceRenegotiate: boolean = false) {
    if (this.destroyed || !peerId || peerId === this.myUserId) return;
    return this.enqueuePeerTask(peerId, () => this.performCallPeer(peerId, forceRenegotiate));
  }

  private createPeerConnection(peerId: string): RTCPeerConnection {
    const pc = new RTCPeerConnection(ICE_SERVERS);

    // Tạo DataChannel keepalive để giữ NAT bindings và trao đổi ping/pong P2P
    try {
      if (typeof pc.createDataChannel === 'function') {
        const dc = pc.createDataChannel('keepalive', { negotiated: true, id: 0 });
        dc.onmessage = (event) => {
          try {
            const parsed = JSON.parse(event.data);
            if (parsed?.type === 'ping' && dc.readyState === 'open') {
              dc.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
            }
          } catch {
            // Ignored
          }
        };
        this.dataChannels.set(peerId, dc);
      }
    } catch (err) {
      console.debug('[WebRTC] DataChannel keepalive init info:', err);
    }

    // Thêm các track local (mic + cam) vào kết nối
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => {
        try {
          pc.addTrack(track, this.localStream!);
        } catch (err) {
          console.warn('Lỗi addTrack:', err);
        }
      });
      this.applyBitrateLimit(pc);
    }

    // Khi phát hiện ICE Candidate mới -> gửi có địa chỉ đích cho đối phương
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.sendTargetedSignal('ICE_CANDIDATE', peerId, event.candidate);
      }
    };

    // Khi nhận được Media Stream từ phía bên kia (gộp audio + video track an toàn, không stop nhầm track khác kind)
    pc.ontrack = (event) => {
      if (this.destroyed) return;
      const incomingTracks = event.streams?.[0]?.getTracks?.() ?? (event.track ? [event.track] : []);
      if (incomingTracks.length === 0) return;

      const previous = this.remoteStreams.get(peerId);
      const mergedTracks: MediaStreamTrack[] = [];

      if (previous) {
        previous.getTracks().forEach((existingTrack) => {
          const isReplaced = incomingTracks.some(
            (nextTrack) => nextTrack.id === existingTrack.id || nextTrack.kind === existingTrack.kind
          );
          if (!isReplaced && existingTrack.readyState !== 'ended') {
            mergedTracks.push(existingTrack);
          }
        });
      }

      incomingTracks.forEach((track) => {
        if (!mergedTracks.some((t) => t.id === track.id)) {
          mergedTracks.push(track);
        }
      });

      const mergedStream =
        typeof MediaStream !== 'undefined'
          ? new MediaStream(mergedTracks)
          : ({ getTracks: () => mergedTracks } as unknown as MediaStream);
      this.remoteStreams.set(peerId, mergedStream);
      this.callbacks.onRemoteStream(peerId, mergedStream);
    };

    const clearDisconnectTimer = () => {
      const t = this.disconnectTimers.get(peerId);
      if (t) {
        clearTimeout(t);
        this.disconnectTimers.delete(peerId);
      }
    };

    const scheduleRecoveryAfterDisconnected = () => {
      if (this.disconnectTimers.has(peerId)) return;
      const timer = setTimeout(() => {
        this.disconnectTimers.delete(peerId);
        if (this.destroyed || this.peerConnections.get(peerId) !== pc) return;
        if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
          if (import.meta.env.DEV) console.log(`[P2P] Kích hoạt ICE Restart cho ${peerId} sau 10s disconnected`);
          this.restartIceForPeer(peerId);
        }
      }, 10000);
      this.disconnectTimers.set(peerId, timer);
    };

    const scheduleRecreateAfterFailed = () => {
      if (this.disconnectTimers.has(peerId)) return;
      const timer = setTimeout(() => {
        this.disconnectTimers.delete(peerId);
        if (this.destroyed || this.peerConnections.get(peerId) !== pc) return;
        if (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed') {
          console.warn(`[P2P] Peer ${peerId} kết nối failed sau 10s -> Tự động tái tạo kết nối sạch mới (không kick khỏi phòng)`);
          this.recreatePeerConnection(peerId);
        }
      }, 10000);
      this.disconnectTimers.set(peerId, timer);
    };

    // Theo dõi trạng thái kết nối và xử lý ngắt mạng thông minh (ICE Restart + 10s Grace Period)
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      this.callbacks.onConnectionStateChange?.(peerId, state);

      if (state === 'connected') {
        clearDisconnectTimer();
        if (import.meta.env.DEV) console.log(`[P2P] Peer ${peerId} kết nối P2P thành công / phục hồi`);
      } else if (state === 'disconnected') {
        console.warn(`[P2P] Peer ${peerId} disconnected, chờ 10 giây để mạng tự phục hồi...`);
        clearDisconnectTimer();
        scheduleRecoveryAfterDisconnected();
      } else if (state === 'failed') {
        console.warn(`[P2P] Peer ${peerId} kết nối failed -> Kích hoạt ICE Restart ngay`);
        this.restartIceForPeer(peerId);
        clearDisconnectTimer();
        scheduleRecreateAfterFailed();
      }
    };

    // Theo dõi trạng thái ICE Connection (Không closeConnection đá peer khỏi UI khi mạng chập chờn!)
    pc.oniceconnectionstatechange = () => {
      const iceState = pc.iceConnectionState;
      if (iceState === 'connected' || iceState === 'completed') {
        clearDisconnectTimer();
        if (import.meta.env.DEV) console.log(`[WebRTC ICE] Peer ${peerId} iceConnectionState: ${iceState} (ổn định)`);
      } else if (iceState === 'disconnected') {
        console.warn(`[WebRTC ICE] Peer ${peerId} disconnected -> chờ 10s ân hạn trước khi ICE restart...`);
        scheduleRecoveryAfterDisconnected();
      } else if (iceState === 'failed') {
        console.warn(`[WebRTC ICE] Peer ${peerId} iceConnectionState: failed -> Gọi restartIceForPeer`);
        this.restartIceForPeer(peerId);
        clearDisconnectTimer();
        scheduleRecreateAfterFailed();
      }
    };

    return pc;
  }

  private async processPendingCandidates(peerId: string, pc: RTCPeerConnection) {
    const queue = this.pendingCandidates.get(peerId);
    if (!queue || queue.length === 0) return;
    this.pendingCandidates.delete(peerId);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn(`[WebRTC] Lỗi addIceCandidate cho ${peerId}:`, err);
      }
    }
  }

  /**
   * Xử lý Offer từ đối tác (Hỗ trợ Glare Resolution theo chuẩn W3C Perfect Negotiation)
   */
  private async handleOffer(peerId: string, sdp: RTCSessionDescriptionInit) {
    try {
      let pc = this.peerConnections.get(peerId);
      const isPolite = this.myUserId < peerId;
      const offerCollision = Boolean(
        pc && (this.makingOfferMap.get(peerId) || pc.signalingState !== 'stable')
      );

      // Nếu gặp Glare (cả hai bên cùng gửi Offer cùng lúc):
      if (offerCollision) {
        if (!isPolite) {
          // Impolite peer: Bỏ qua offer từ đối phương, giữ offer của chính mình
          console.debug(`[WebRTC] Glare collision với ${peerId} (Impolite -> Bỏ qua offer đối phương)`);
          return;
        }
        // Polite peer: Nhún nhường, rollback offer cục bộ để nhận offer của đối phương
        console.debug(`[WebRTC] Glare collision với ${peerId} (Polite -> Rollback offer cục bộ)`);
        if (pc && typeof (pc as any).setLocalDescription === 'function') {
          try {
            await pc.setLocalDescription({ type: 'rollback' });
          } catch {
            // Không hỗ trợ rollback hoặc kẹt state -> tái tạo kết nối sạch
            try { pc.close(); } catch {}
            pc = this.createPeerConnection(peerId);
            this.peerConnections.set(peerId, pc);
          }
        }
      }

      if (!pc || pc.signalingState === 'closed') {
        pc = this.createPeerConnection(peerId);
        this.peerConnections.set(peerId, pc);
      }

      // Bỏ qua offer trùng SDP đã áp dụng (tránh reset kết nối đang hoạt động)
      if (sdp?.sdp && pc.remoteDescription?.type === 'offer' && pc.remoteDescription?.sdp === sdp.sdp && pc.signalingState !== 'have-remote-offer') {
        return;
      }

      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      await this.processPendingCandidates(peerId, pc);

      if (this.destroyed || pc.signalingState === 'closed' || pc.signalingState === 'have-local-offer') {
        return;
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      this.sendTargetedSignal('ANSWER', peerId, answer);
    } catch (err) {
      console.warn(`[WebRTC] Lỗi xử lý offer từ ${peerId}:`, err);
    }
  }

  private async handleAnswer(peerId: string, sdp: RTCSessionDescriptionInit) {
    try {
      const pc = this.peerConnections.get(peerId);
      if (pc && pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await this.processPendingCandidates(peerId, pc);
      }
    } catch (err) {
      console.warn(`[WebRTC] Lỗi xử lý answer từ ${peerId}:`, err);
    }
  }

  private async handleCandidate(peerId: string, candidate: RTCIceCandidateInit) {
    if (!candidate) return;
    const pc = this.peerConnections.get(peerId);
    if (pc && pc.remoteDescription && pc.remoteDescription.type) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn(`[WebRTC] Lỗi addIceCandidate:`, err);
      }
    } else {
      // Hàng đợi candidate cho đến khi setRemoteDescription hoàn tất
      const queue = this.pendingCandidates.get(peerId) || [];
      queue.push(candidate);
      this.pendingCandidates.set(peerId, queue);
    }
  }

  /**
   * Dọn dẹp kết nối khi có người rời phòng (Peer Teardown sạch sẽ)
   */
  private releasePeerResources(peerId: string) {
    const timer = this.disconnectTimers.get(peerId);
    if (timer) clearTimeout(timer);
    this.disconnectTimers.delete(peerId);
    const leaveTimer = this.presenceLeaveTimers.get(peerId);
    if (leaveTimer) clearTimeout(leaveTimer);
    this.presenceLeaveTimers.delete(peerId);
    const dc = this.dataChannels.get(peerId);
    if (dc) {
      dc.onmessage = null;
      try { dc.close(); } catch { /* Already closed. */ }
      this.dataChannels.delete(peerId);
    }
    const pc = this.peerConnections.get(peerId);
    if (pc) {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      try { pc.close(); } catch { /* Already closed. */ }
      this.peerConnections.delete(peerId);
    }
    this.remoteStreams.get(peerId)?.getTracks().forEach(track => track.stop());
    this.remoteStreams.delete(peerId);
    this.pendingCandidates.delete(peerId);
    this.makingOfferMap.delete(peerId);
    this.peerSignalChains.delete(peerId);
  }

  public closeConnection(peerId: string) {
    const existed = this.peerConnections.has(peerId);
    this.releasePeerResources(peerId);
    if (existed) this.callbacks.onPeerLeave(peerId);
  }

  /** Lấy danh sách ID các peer hiện đang có kết nối trong Mesh */
  public getConnectedPeerIds(): string[] {
    return Array.from(this.peerConnections.keys());
  }

  /** Chẩn đoán chi tiết từng PeerConnection (dùng cho chế độ ?debug=1 trên thiết bị thật) */
  public async getDiagnostics(): Promise<Array<{
    peerId: string;
    connectionState: string;
    iceConnectionState: string;
    signalingState: string;
    candidateType: string;
  }>> {
    const entries = Array.from(this.peerConnections.entries());
    return Promise.all(
      entries.map(async ([peerId, pc]) => {
        let candidateType = 'unknown';
        try {
          if (typeof pc.getStats === 'function') {
            const stats = await pc.getStats();
            const candidates = new Map<string, string>();
            let localCandidateId: string | null = null;
            stats.forEach((report: any) => {
              if (report.type === 'local-candidate' && report.id) {
                candidates.set(report.id, report.candidateType || 'unknown');
              } else if (report.type === 'candidate-pair' && (report.nominated || report.state === 'succeeded')) {
                localCandidateId = report.localCandidateId || localCandidateId;
              }
            });
            if (localCandidateId && candidates.has(localCandidateId)) {
              candidateType = candidates.get(localCandidateId) || 'unknown';
            }
          }
        } catch {}
        return {
          peerId,
          connectionState: pc.connectionState || 'unknown',
          iceConnectionState: pc.iceConnectionState || 'unknown',
          signalingState: pc.signalingState || 'unknown',
          candidateType,
        };
      })
    );
  }

  /** Giải phóng toàn bộ ma trận P2P khi bản thân rời phòng */
  public destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.natKeepAliveInterval) clearInterval(this.natKeepAliveInterval);
    this.natKeepAliveInterval = null;
    this.signalingCleanup.splice(0).forEach(cleanup => cleanup());
    for (const peerId of [...this.peerConnections.keys()]) this.closeConnection(peerId);
    this.remoteStreams.forEach(stream => stream.getTracks().forEach(track => track.stop()));
    this.remoteStreams.clear();
    this.localStream?.getTracks().forEach(track => track.stop());
    this.localStream = null;
    this.disconnectTimers.forEach(timer => clearTimeout(timer));
    this.disconnectTimers.clear();
    this.presenceLeaveTimers.forEach(timer => clearTimeout(timer));
    this.presenceLeaveTimers.clear();
    this.dataChannels.clear();
    this.pendingCandidates.clear();
    this.makingOfferMap.clear();
    this.seenSignalIds.clear();
    this.peerSignalChains.clear();
    if (this.broadcastChannel) {
      this.broadcastChannel.onmessage = null;
      this.broadcastChannel.close();
      this.broadcastChannel = null;
    }
  }
}


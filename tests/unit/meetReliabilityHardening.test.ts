import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RealtimeChannel } from '@/lib/supabase';
import {
  WebRTCConnectionManager,
  DEFAULT_RTC_CONFIG,
} from '@/services/WebRTCConnectionManager';
import { studyRoomService } from '@/services/studyRoomService';

describe('Meet Reliability Hardening Regression Tests', () => {
  describe('1. RealtimeChannel reconnect, backoff & queue hygiene', () => {
    const OriginalWebSocket = (global as any).WebSocket;
    let createdSockets: any[] = [];

    beforeEach(() => {
      createdSockets = [];
      (global as any).WebSocket = class MockWS {
        static OPEN = 1;
        static CONNECTING = 0;
        static CLOSING = 2;
        static CLOSED = 3;
        readyState = 0;
        onopen: any = null;
        onmessage: any = null;
        onerror: any = null;
        onclose: any = null;
        sent: string[] = [];
        constructor(public url: string) {
          createdSockets.push(this);
        }
        send(data: string) {
          this.sent.push(data);
        }
        close() {
          this.readyState = 3;
          this.onclose?.();
        }
      };
    });

    afterEach(() => {
      (global as any).WebSocket = OriginalWebSocket;
      vi.useRealTimers();
    });

    it('subscribe() reconnects immediately when already subscribed but state is closed/errored', () => {
      const ch = new RealtimeChannel('room:reconnect-test', {
        config: { presence: { key: 'peer-1' } },
      });
      ch.subscribe();
      expect(createdSockets).toHaveLength(1);

      // Simulate socket drop (e.g. mobile 4G -> background -> Wi-Fi)
      ch.state = 'closed';
      (ch as any).socket = null;
      (ch as any).isJoined = false;
      (ch as any).reconnectDelayMs = 30000;

      // Calling subscribe() again must trigger immediate reconnect & reset backoff
      ch.subscribe();
      expect(createdSockets).toHaveLength(2);
      expect((ch as any).reconnectDelayMs).toBe(2000);

      ch.unsubscribe();
    });

    it('send() drops ephemeral events offline and caps outboundQueue at 40 frames', async () => {
      const ch = new RealtimeChannel('room:queue-test');
      await ch.send({ type: 'broadcast', event: 'p2p-keepalive', payload: { ts: 1 } });
      await ch.send({ type: 'broadcast', event: 'peer-heartbeat', payload: { ts: 2 } });
      await ch.send({ type: 'broadcast', event: 'user-speaking', payload: { isSpeaking: true } });
      expect((ch as any).outboundQueue).toHaveLength(0);

      for (let i = 0; i < 60; i++) {
        await ch.send({ type: 'broadcast', event: 'chat-message', payload: { text: `m${i}` } });
      }
      expect((ch as any).outboundQueue).toHaveLength(40);
      expect((ch as any).outboundQueue[0].payload.text).toBe('m20');
      expect((ch as any).outboundQueue[39].payload.text).toBe('m59');

      ch.unsubscribe();
    });

    it('track() debounce sends latest state instead of stale closure state', async () => {
      vi.useFakeTimers();
      const ch = new RealtimeChannel('room:track-latest', {
        config: { presence: { key: 'p1' } },
      });
      ch.subscribe();
      const ws = createdSockets[0];
      ws.readyState = 1;
      (ch as any).isJoined = true;

      await ch.track({ isMicOn: true, seq: 1 });
      await ch.track({ isMicOn: false, seq: 2 });

      vi.advanceTimersByTime(250);
      const trackFrames = ws.sent
        .map((s: string) => JSON.parse(s))
        .filter((f: any) => f.event === 'presence');
      expect(trackFrames).toHaveLength(1);
      expect(trackFrames[0].payload.payload).toEqual({ isMicOn: false, seq: 2 });

      ch.unsubscribe();
    });
  });

  describe('2. WebRTCConnectionManager TURN TCP/TLS, RECONNECT_REQUEST & replaceVideoTrack', () => {
    let mockChannel: any;
    let broadcastHandlers: Record<string, Function>;
    let replaceVideoSpy: any;
    let replaceAudioSpy: any;
    let rollbackShouldThrow: boolean;

    beforeEach(() => {
      broadcastHandlers = {};
      replaceVideoSpy = vi.fn().mockResolvedValue(undefined);
      replaceAudioSpy = vi.fn().mockResolvedValue(undefined);
      rollbackShouldThrow = false;

      mockChannel = {
        topic: 'room:webrtc-hardening',
        send: vi.fn(),
        on: vi.fn((type: string, filter: any, callback: Function) => {
          if (type === 'broadcast') {
            broadcastHandlers[filter.event] = callback;
          }
          return mockChannel;
        }),
        off: vi.fn(),
      };

      (global as any).RTCPeerConnection = class {
        connectionState: RTCPeerConnectionState = 'new';
        iceConnectionState: RTCIceConnectionState = 'new';
        signalingState: RTCSignalingState = 'stable';
        remoteDescription: any = null;
        onicecandidate: any = null;
        ontrack: any = null;
        onconnectionstatechange: any = null;
        oniceconnectionstatechange: any = null;
        addTrack = vi.fn();
        getSenders = vi.fn(() => [
          {
            track: { kind: 'video' },
            getParameters: vi.fn(() => ({ encodings: [{ maxBitrate: 450000 }] })),
            setParameters: vi.fn().mockResolvedValue(undefined),
            replaceTrack: replaceVideoSpy,
          },
          {
            track: { kind: 'audio' },
            getParameters: vi.fn(() => ({ encodings: [{}] })),
            setParameters: vi.fn().mockResolvedValue(undefined),
            replaceTrack: replaceAudioSpy,
          },
        ]);
        createOffer = vi.fn().mockResolvedValue({ type: 'offer', sdp: 'fresh-offer-sdp' });
        createAnswer = vi.fn().mockResolvedValue({ type: 'answer', sdp: 'fresh-answer-sdp' });
        setLocalDescription = vi.fn(async (desc: any) => {
          if (desc?.type === 'rollback' && rollbackShouldThrow) {
            throw new Error('rollback unsupported');
          }
          if (desc?.type === 'offer') this.signalingState = 'have-local-offer';
          if (desc?.type === 'answer') this.signalingState = 'stable';
          if (desc?.type === 'rollback') this.signalingState = 'stable';
        });
        setRemoteDescription = vi.fn(async (desc: any) => {
          this.remoteDescription = desc;
          if (desc?.type === 'offer') this.signalingState = 'have-remote-offer';
          if (desc?.type === 'answer') this.signalingState = 'stable';
        });
        addIceCandidate = vi.fn().mockResolvedValue(undefined);
        close = vi.fn(() => {
          this.connectionState = 'closed';
          this.signalingState = 'closed';
        });
      };

      (global as any).RTCSessionDescription = class {
        constructor(public init: any) {
          Object.assign(this, init);
        }
      };
      (global as any).RTCIceCandidate = class {
        constructor(public init: any) {
          Object.assign(this, init);
        }
      };
    });

    it('includes TURN TCP and TURNS TLS servers for symmetric NAT (4G <-> Wi-Fi)', () => {
      const urls = (DEFAULT_RTC_CONFIG.iceServers || []).flatMap((s) =>
        Array.isArray(s.urls) ? s.urls : [s.urls]
      );
      expect(urls).toContain('turn:openrelay.metered.ca:443?transport=tcp');
      expect(urls).toContain('turns:openrelay.metered.ca:443?transport=tcp');
    });

    it('recreatePeerConnection sends RECONNECT_REQUEST when local peerId <= remote peerId', async () => {
      const manager = new WebRTCConnectionManager(mockChannel, 'peer_aaa', {
        onRemoteStream: vi.fn(),
        onPeerLeave: vi.fn(),
      });
      manager.recreatePeerConnection('peer_zzz');
      expect(mockChannel.send).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'p2p-signal',
          payload: expect.objectContaining({
            fromPeerId: 'peer_aaa',
            targetPeerId: 'peer_zzz',
            signalType: 'RECONNECT_REQUEST',
          }),
        })
      );
      manager.destroy();
    });

    it('receiving RECONNECT_REQUEST causes remote peer to send a fresh OFFER', async () => {
      const manager = new WebRTCConnectionManager(mockChannel, 'peer_zzz', {
        onRemoteStream: vi.fn(),
        onPeerLeave: vi.fn(),
      });
      broadcastHandlers['p2p-signal']({
        payload: {
          signalId: 'sig_reconn_1',
          fromPeerId: 'peer_aaa',
          targetPeerId: 'peer_zzz',
          signalType: 'RECONNECT_REQUEST',
          data: { reason: 'recreate' },
        },
      });
      await new Promise((r) => setTimeout(r, 25));
      expect(mockChannel.send).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'p2p-signal',
          payload: expect.objectContaining({
            fromPeerId: 'peer_zzz',
            targetPeerId: 'peer_aaa',
            signalType: 'OFFER',
          }),
        })
      );
      manager.destroy();
    });

    it('replaceVideoTrack swaps only the video sender without touching audio senders', () => {
      const manager = new WebRTCConnectionManager(mockChannel, 'host_01', {
        onRemoteStream: vi.fn(),
        onPeerLeave: vi.fn(),
      });
      const pc = (manager as any).createPeerConnection('peer_02');
      (manager as any).peerConnections.set('peer_02', pc);

      const screenTrack = { kind: 'video', id: 'screen_1' } as any;
      manager.replaceVideoTrack(screenTrack);

      expect(replaceVideoSpy).toHaveBeenCalledWith(screenTrack);
      expect(replaceAudioSpy).not.toHaveBeenCalled();
      manager.destroy();
    });

    it('polite peer recreates PC and answers if glare rollback throws', async () => {
      rollbackShouldThrow = true;
      const manager = new WebRTCConnectionManager(mockChannel, 'peer_aaa', {
        onRemoteStream: vi.fn(),
        onPeerLeave: vi.fn(),
      });
      const pc = (manager as any).createPeerConnection('peer_zzz');
      pc.signalingState = 'have-local-offer';
      (manager as any).peerConnections.set('peer_zzz', pc);

      broadcastHandlers['p2p-signal']({
        payload: {
          signalId: 'sig_glare_1',
          fromPeerId: 'peer_zzz',
          targetPeerId: 'peer_aaa',
          signalType: 'OFFER',
          data: { type: 'offer', sdp: 'remote-offer-sdp' },
        },
      });
      await new Promise((r) => setTimeout(r, 25));

      expect(pc.close).toHaveBeenCalled();
      expect(mockChannel.send).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'p2p-signal',
          payload: expect.objectContaining({
            signalType: 'ANSWER',
            targetPeerId: 'peer_zzz',
          }),
        })
      );
      manager.destroy();
    });
  });

  describe('3. studyRoomService.joinParticipant host capacity check', () => {
    beforeEach(() => localStorage.clear());

    it('allows room host (by hostUserId) to join full room, blocks non-host', () => {
      const roomId = 'full-room-check';
      studyRoomService.saveRoom({
        roomId,
        slug: roomId,
        title: 'Full Room',
        hostUserId: 'host-uuid-123',
        hostEmail: 'host@example.com',
        createdAt: Date.now(),
        status: 'active',
        allowFreeGuests: true,
        maxParticipants: 2,
        activeInviteToken: null,
        inviteTokens: {},
        participants: {
          p1: { id: 'p1', userId: 'u1', name: 'U1', role: 'member', isMicOn: true, isVideoOn: true, joinedAt: Date.now() },
          p2: { id: 'p2', userId: 'u2', name: 'U2', role: 'member', isMicOn: true, isVideoOn: true, joinedAt: Date.now() },
        },
        guestPermissions: { canChat: true, canMic: true, canCam: true, canShareScreen: false },
      });

      const outsiderRes = studyRoomService.joinParticipant(roomId, {
        id: 'p3',
        userId: 'outsider-uuid',
        name: 'Outsider',
        role: 'member',
        isMicOn: true,
        isVideoOn: true,
        joinedAt: Date.now(),
      });
      expect(outsiderRes.success).toBe(false);

      const hostRes = studyRoomService.joinParticipant(roomId, {
        id: 'p_host',
        userId: 'host-uuid-123',
        name: 'Host',
        role: 'host',
        isMicOn: true,
        isVideoOn: true,
        joinedAt: Date.now(),
      });
      expect(hostRes.success).toBe(true);
    });
  });
});

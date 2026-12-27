import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { studyRoomService } from '@/services/studyRoomService';
import { WebRTCConnectionManager } from '@/services/WebRTCConnectionManager';
import { RealtimeChannel } from '@/lib/supabase';

describe('Meet Stability, Cross-Device Same-Account & Presence Diff Regression Tests', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. studyRoomService.joinParticipant keeps two devices logged into the SAME userId', () => {
    const pod = studyRoomService.getRoom('pod-free-01');
    expect(pod).toBeDefined();
    if (pod) {
      pod.participants = {};
      studyRoomService.saveRoom(pod);
    }

    const laptop = {
      id: 'usr_same_aaa11111',
      userId: 'usr_same',
      name: 'Nam',
      role: 'host' as const,
      isMicOn: true,
      isVideoOn: true,
      joinedAt: Date.now()
    };
    const phone = {
      id: 'usr_same_bbb22222',
      userId: 'usr_same',
      name: 'Nam',
      role: 'host' as const,
      isMicOn: false,
      isVideoOn: true,
      joinedAt: Date.now()
    };

    expect(studyRoomService.joinParticipant('pod-free-01', laptop).success).toBe(true);
    expect(studyRoomService.joinParticipant('pod-free-01', phone).success).toBe(true);

    const updated = studyRoomService.getRoom('pod-free-01');
    expect(Object.keys(updated?.participants || {})).toEqual(
      expect.arrayContaining([laptop.id, phone.id])
    );

    // Closing one device must NOT remove the other device
    studyRoomService.leaveParticipant('pod-free-01', laptop.id);
    const afterLeave = studyRoomService.getRoom('pod-free-01');
    expect(afterLeave?.participants?.[laptop.id]).toBeUndefined();
    expect(afterLeave?.participants?.[phone.id]).toBeDefined();
  });

  it('2. RealtimeChannel presence_diff ignores metadata updates (same key in leaves & joins) and preserves key on real join', () => {
    const ch = new RealtimeChannel('room:pod-free-01', {
      config: { presence: { key: 'self_001' } }
    });
    const onJoin = vi.fn();
    const onLeave = vi.fn();
    const onSync = vi.fn();
    ch.on('presence', { event: 'join' }, onJoin);
    ch.on('presence', { event: 'leave' }, onLeave);
    ch.on('presence', { event: 'sync' }, onSync);

    const fakeSocket = {
      readyState: 1,
      send: vi.fn(),
      close: vi.fn(),
      onopen: null as any,
      onmessage: null as any,
      onerror: null as any,
      onclose: null as any
    };

    const OriginalWS = global.WebSocket;
    (global as any).WebSocket = vi.fn(() => fakeSocket);
    (global as any).WebSocket.OPEN = 1;

    try {
      ch.subscribe();

      // 2a. Real join without key inside meta -> must attach key: 'peer_002'
      fakeSocket.onmessage({
        data: JSON.stringify({
          event: 'presence_diff',
          payload: {
            joins: {
              peer_002: { metas: [{ userId: 'usr_shared', displayName: 'Nam 2', isMicOn: true }] }
            },
            leaves: {}
          }
        })
      });
      expect(onJoin).toHaveBeenCalledTimes(1);
      expect(onJoin.mock.calls[0][0].newPresences[0].key).toBe('peer_002');
      expect(onLeave).not.toHaveBeenCalled();

      // 2b. Metadata update (mic/cam toggle) puts same key in BOTH leaves & joins -> must NOT emit leave or join!
      fakeSocket.onmessage({
        data: JSON.stringify({
          event: 'presence_diff',
          payload: {
            joins: {
              peer_002: { metas: [{ userId: 'usr_shared', displayName: 'Nam 2', isMicOn: false }] }
            },
            leaves: {
              peer_002: { metas: [{ userId: 'usr_shared', displayName: 'Nam 2', isMicOn: true }] }
            }
          }
        })
      });
      expect(onJoin).toHaveBeenCalledTimes(1);
      expect(onLeave).not.toHaveBeenCalled();
      expect(ch.presenceState().peer_002[0].isMicOn).toBe(false);

      // 2c. Self key must NOT emit join or leave notifications
      fakeSocket.onmessage({
        data: JSON.stringify({
          event: 'presence_diff',
          payload: {
            joins: {
              self_001: { metas: [{ userId: 'usr_shared', displayName: 'Me' }] }
            },
            leaves: {}
          }
        })
      });
      expect(onJoin).toHaveBeenCalledTimes(1);
      expect(onLeave).not.toHaveBeenCalled();

      // 2d. Real leave (only in leaves) emits leave with key: 'peer_002'
      fakeSocket.onmessage({
        data: JSON.stringify({
          event: 'presence_diff',
          payload: {
            joins: {},
            leaves: {
              peer_002: { metas: [{ userId: 'usr_shared', displayName: 'Nam 2' }] }
            }
          }
        })
      });
      expect(onLeave).toHaveBeenCalledTimes(1);
      expect(onLeave.mock.calls[0][0].leftPresences[0].key).toBe('peer_002');
    } finally {
      ch.unsubscribe();
      (global as any).WebSocket = OriginalWS;
    }
  });

  it('3. WebRTCConnectionManager does NOT tear down connected peer on transient presence leave & recreates instead of kicking on ice failed', () => {
    vi.useFakeTimers();

    const listeners: Record<string, Record<string, Function[]>> = { broadcast: {}, presence: {} };
    let currentPresence: Record<string, any[]> = { peer_b: [{ displayName: 'B' }] };
    const mockChannel: any = {
      topic: 'room:pod-free-01',
      send: vi.fn(),
      presenceState: () => currentPresence,
      on: vi.fn((type: string, filter: any, cb: Function) => {
        if (!listeners[type][filter.event]) listeners[type][filter.event] = [];
        listeners[type][filter.event].push(cb);
        return mockChannel;
      }),
      off: vi.fn()
    };

    const onPeerLeave = vi.fn();
    (global as any).RTCPeerConnection = class {
      connectionState: RTCPeerConnectionState = 'connected';
      iceConnectionState: RTCIceConnectionState = 'connected';
      signalingState: RTCSignalingState = 'stable';
      onicecandidate: any = null;
      ontrack: any = null;
      onconnectionstatechange: any = null;
      oniceconnectionstatechange: any = null;
      addTrack = vi.fn();
      getSenders = vi.fn(() => []);
      createOffer = vi.fn().mockResolvedValue({ type: 'offer', sdp: 'sdp' });
      createAnswer = vi.fn().mockResolvedValue({ type: 'answer', sdp: 'sdp' });
      setLocalDescription = vi.fn().mockResolvedValue(undefined);
      setRemoteDescription = vi.fn().mockResolvedValue(undefined);
      addIceCandidate = vi.fn().mockResolvedValue(undefined);
      close = vi.fn();
    };

    const manager = new WebRTCConnectionManager(mockChannel, 'peer_z', {
      onRemoteStream: vi.fn(),
      onPeerLeave
    });

    const pc = (manager as any).createPeerConnection('peer_b');
    (manager as any).peerConnections.set('peer_b', pc);

    // Presence flap: leave fires, then peer comes back inside 4s grace period
    listeners.presence.leave[0]({ leftPresences: [{ key: 'peer_b' }] });
    vi.advanceTimersByTime(1500);
    expect(onPeerLeave).not.toHaveBeenCalled();

    listeners.presence.join[0]({ newPresences: [{ key: 'peer_b' }] });
    vi.advanceTimersByTime(5000);
    expect(onPeerLeave).not.toHaveBeenCalled();

    // Even if presence disappears transiently while pc.connectionState === 'connected', keep peer alive
    currentPresence = {};
    listeners.presence.leave[0]({ leftPresences: [{ key: 'peer_b' }] });
    vi.advanceTimersByTime(5000);
    expect(onPeerLeave).not.toHaveBeenCalled();

    // ICE failed triggers recreatePeerConnection, NOT closeConnection (no kick from room UI)
    const recreateSpy = vi.spyOn(manager, 'recreatePeerConnection').mockImplementation(() => {});
    const restartSpy = vi.spyOn(manager, 'restartIceForPeer').mockResolvedValue(undefined);
    pc.iceConnectionState = 'failed';
    pc.oniceconnectionstatechange();
    expect(restartSpy).toHaveBeenCalledWith('peer_b');
    expect(onPeerLeave).not.toHaveBeenCalled();

    vi.advanceTimersByTime(10000);
    expect(recreateSpy).toHaveBeenCalledWith('peer_b');
    expect(onPeerLeave).not.toHaveBeenCalled();

    manager.destroy();
  });
});

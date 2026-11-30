import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WebRTCConnectionManager } from '../../src/services/WebRTCConnectionManager';
import { AiChatService } from '../../src/services/aiChatService';
import { useAudioStore } from '../../src/stores/useAudioStore';
import { AudioContextManager } from '../../src/services/audioContextManager';
import { AmbientSynthesizer } from '../../src/services/ambientSynthesizer';

describe('Wave A Regression Fixes: WebRTC, AI Attachment & Audio Resume', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. WebRTC track merging, ICE buffering & renegotiation', () => {
    it('buffers ICE candidates before remoteDescription and flushes after handleAnswer', async () => {
      const listeners: Record<string, Function[]> = {};
      const mockChannel: any = {
        topic: 'room:test-1',
        send: vi.fn(),
        on: vi.fn((_type: string, filter: { event: string }, cb: Function) => {
          listeners[filter.event] = listeners[filter.event] || [];
          listeners[filter.event].push(cb);
        }),
        off: vi.fn(),
      };

      const addIceCandidate = vi.fn().mockResolvedValue(undefined);
      const setRemoteDescription = vi.fn().mockImplementation(function (this: any, desc: any) {
        this.remoteDescription = desc;
        return Promise.resolve();
      });

      const OriginalRTC = globalThis.RTCPeerConnection;
      (globalThis as any).RTCPeerConnection = vi.fn().mockImplementation(() => ({
        signalingState: 'have-local-offer',
        connectionState: 'new',
        remoteDescription: null,
        getSenders: () => [],
        addTrack: vi.fn(),
        createOffer: vi.fn().mockResolvedValue({ type: 'offer', sdp: 'v=0' }),
        setLocalDescription: vi.fn().mockResolvedValue(undefined),
        setRemoteDescription,
        addIceCandidate,
        close: vi.fn(),
      }));
      const OriginalIce = globalThis.RTCIceCandidate;
      (globalThis as any).RTCIceCandidate = vi.fn((c) => c);
      const OriginalDesc = globalThis.RTCSessionDescription;
      (globalThis as any).RTCSessionDescription = vi.fn((d) => d);

      try {
        const onRemoteStream = vi.fn();
        const mgr = new WebRTCConnectionManager(mockChannel, 'peer-b', {
          onRemoteStream,
          onPeerLeave: vi.fn(),
        });

        await mgr.callPeer('peer-a');
        // Send ICE candidate before ANSWER arrives
        const signalListeners = listeners['p2p-signal'] || [];
        for (const cb of signalListeners) {
          await cb({
            payload: {
              fromPeerId: 'peer-a',
              targetPeerId: 'peer-b',
              signalType: 'ICE_CANDIDATE',
              data: { candidate: 'candidate:1 1 UDP 2122252543 127.0.0.1 5000 typ host' },
            },
          });
        }
        expect(addIceCandidate).not.toHaveBeenCalled();

        // Now ANSWER arrives -> remoteDescription set -> buffered ICE flushed
        for (const cb of signalListeners) {
          await cb({
            payload: {
              fromPeerId: 'peer-a',
              targetPeerId: 'peer-b',
              signalType: 'ANSWER',
              data: { type: 'answer', sdp: 'v=0' },
            },
          });
        }
        expect(setRemoteDescription).toHaveBeenCalledTimes(1);
        expect(addIceCandidate).toHaveBeenCalledTimes(1);

        mgr.destroy();
      } finally {
        (globalThis as any).RTCPeerConnection = OriginalRTC;
        (globalThis as any).RTCIceCandidate = OriginalIce;
        (globalThis as any).RTCSessionDescription = OriginalDesc;
      }
    });

    it('merges separate audio and video ontrack events without stopping the existing track', async () => {
      const mockChannel: any = {
        topic: 'room:test-2',
        send: vi.fn(),
        on: vi.fn(),
        off: vi.fn(),
      };

      let capturedPc: any;
      const OriginalRTC = globalThis.RTCPeerConnection;
      (globalThis as any).RTCPeerConnection = vi.fn().mockImplementation(() => {
        capturedPc = {
          signalingState: 'stable',
          connectionState: 'connected',
          remoteDescription: { type: 'offer' },
          getSenders: () => [],
          addTrack: vi.fn(),
          createOffer: vi.fn().mockResolvedValue({ type: 'offer', sdp: 'v=0' }),
          setLocalDescription: vi.fn().mockResolvedValue(undefined),
          close: vi.fn(),
        };
        return capturedPc;
      });

      const OriginalMediaStream = globalThis.MediaStream;
      (globalThis as any).MediaStream = vi.fn().mockImplementation((tracks: any[] = []) => ({
        getTracks: () => tracks,
      }));

      try {
        const emitted: any[] = [];
        const mgr = new WebRTCConnectionManager(mockChannel, 'peer-z', {
          onRemoteStream: (_id, s) => emitted.push(s),
          onPeerLeave: vi.fn(),
        });
        await mgr.callPeer('peer-a');

        const audioTrack = { id: 'a1', kind: 'audio', readyState: 'live', stop: vi.fn() };
        const videoTrack = { id: 'v1', kind: 'video', readyState: 'live', stop: vi.fn() };

        capturedPc.ontrack({ track: audioTrack, streams: [] });
        capturedPc.ontrack({ track: videoTrack, streams: [] });

        expect(audioTrack.stop).not.toHaveBeenCalled();
        expect(emitted).toHaveLength(2);
        expect(emitted[1].getTracks()).toHaveLength(2);
        mgr.destroy();
      } finally {
        (globalThis as any).RTCPeerConnection = OriginalRTC;
        (globalThis as any).MediaStream = OriginalMediaStream;
      }
    });
  });

  describe('2. AI Attachment size & MIME validation', () => {
    it('rejects unsupported file types with clear Vietnamese message', async () => {
      const exeFile = new File(['abc'], 'malware.exe', { type: 'application/x-msdownload' });
      await expect(AiChatService.processAttachment(exeFile, 'user-1')).rejects.toThrow(/chưa được AI hỗ trợ/i);
    });

    it('rejects oversized PDF (> 3.8MB base64) before hitting Vercel 4.5MB 413 limit', async () => {
      const bigBytes = new Uint8Array(3 * 1024 * 1024); // 3MB binary -> ~4MB base64
      const bigPdf = new File([bigBytes], 'big-doc.pdf', { type: 'application/pdf' });
      await expect(AiChatService.processAttachment(bigPdf, 'user-1')).rejects.toThrow(/vượt quá giới hạn truyền tải/i);
    });
  });

  describe('3. AudioContext resume & HTMLAudio fallback to synth', () => {
    it('resumes AudioContext and falls back to ambientSynth when HTMLAudioElement fails', async () => {
      const audioMgr = AudioContextManager.getInstance();
      const ambientSynth = AmbientSynthesizer.getInstance();
      const ensureSpy = vi.spyOn(audioMgr, 'ensureResumed').mockResolvedValue(true);
      const synthSpy = vi.spyOn(ambientSynth, 'playTrack').mockResolvedValue(undefined);

      const OriginalAudio = globalThis.Audio;
      (globalThis as any).Audio = vi.fn().mockImplementation(() => ({
        loop: true,
        volume: 0,
        onerror: null,
        pause: vi.fn(),
        load: vi.fn(),
        removeAttribute: vi.fn(),
        play: vi.fn().mockRejectedValue(new Error('NotAllowedError / Codec error')),
      }));

      try {
        const store = useAudioStore.getState();
        // Reset stream track state if playing
        const streamTrack = store.tracks.find((t) => t.id === 'stream');
        if (streamTrack?.isPlaying) {
          await store.toggleTrack('stream');
        }
        await store.toggleTrack('stream');

        expect(ensureSpy).toHaveBeenCalled();
        expect(synthSpy).toHaveBeenCalledWith('stream', expect.any(Number));
        expect(useAudioStore.getState().isAudioBlocked).toBe(false);

        // Clean stop
        await store.toggleTrack('stream');
      } finally {
        (globalThis as any).Audio = OriginalAudio;
      }
    });
  });
});

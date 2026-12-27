import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useRoomAudioRecorder, formatRecordingDuration } from '@/hooks/useRoomAudioRecorder';
import fs from 'node:fs';
import path from 'node:path';

describe('Meet Audio Recorder & Whiteboard Fixes', () => {
  const origMediaRecorder = (globalThis as any).MediaRecorder;
  const origAudioContext = (globalThis as any).AudioContext;
  const origCreateObjUrl = URL.createObjectURL;
  const origRevokeObjUrl = URL.revokeObjectURL;

  beforeEach(() => {
    vi.useFakeTimers();
    URL.createObjectURL = vi.fn(() => 'blob:mock-recording-url');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    (globalThis as any).MediaRecorder = origMediaRecorder;
    (globalThis as any).AudioContext = origAudioContext;
    URL.createObjectURL = origCreateObjUrl;
    URL.revokeObjectURL = origRevokeObjUrl;
    vi.restoreAllMocks();
  });

  it('formatRecordingDuration formats mm:ss and h:mm:ss cleanly', () => {
    expect(formatRecordingDuration(0)).toBe('00:00');
    expect(formatRecordingDuration(65)).toBe('01:05');
    expect(formatRecordingDuration(3661)).toBe('1:01:01');
  });

  it('useRoomAudioRecorder starts, pauses, resumes, stops, broadcasts state, and cleans up', async () => {
    let instance: any = null;
    class FakeMediaRecorder {
      state: 'inactive' | 'recording' | 'paused' = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((e: any) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      static isTypeSupported = (m: string) => m.includes('webm');
      constructor() { instance = this; }
      start() { this.state = 'recording'; }
      pause() { this.state = 'paused'; }
      resume() { this.state = 'recording'; }
      stop() {
        this.ondataavailable?.({ data: new Blob(['audio-data'], { type: 'audio/webm' }) });
        this.state = 'inactive';
        this.onstop?.();
      }
    }

    (globalThis as any).MediaRecorder = FakeMediaRecorder;
    (globalThis as any).AudioContext = undefined;

    const fakeStream: any = {
      getAudioTracks: () => [{ kind: 'audio', readyState: 'live', enabled: true }],
    };
    const onState = vi.fn();

    const { result, unmount } = renderHook(() =>
      useRoomAudioRecorder({
        roomId: 'pod-free-01',
        getLocalStream: () => fakeStream,
        getRemoteStreams: () => ({}),
        onRecordingStateChange: onState,
      })
    );

    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    await act(async () => {
      await result.current.startRecording();
    });
    expect(result.current.isRecording).toBe(true);
    expect(onState).toHaveBeenCalledWith(true, expect.any(Number));

    act(() => { vi.advanceTimersByTime(3000); });
    expect(result.current.durationSeconds).toBe(3);

    act(() => { result.current.togglePauseRecording(); });
    expect(result.current.isPaused).toBe(true);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(result.current.durationSeconds).toBe(3);

    act(() => { result.current.togglePauseRecording(); });
    expect(result.current.isPaused).toBe(false);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(result.current.durationSeconds).toBe(5);

    act(() => { result.current.stopRecording(); });
    expect(result.current.isRecording).toBe(false);
    expect(result.current.savedRecording?.url).toBe('blob:mock-recording-url');
    expect(result.current.savedRecording?.filename).toContain('pod-free-01');
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(onState).toHaveBeenCalledWith(false, null);
    expect(instance).not.toBeNull();

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-recording-url');
  });

  it('WhiteboardView removes 460px toolbar clamp, uses destination-out eraser, live in-flight erase, and circle-only hover cursor', () => {
    const wbSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/WhiteboardView.tsx'), 'utf-8');
    expect(wbSrc).not.toContain('max-w-[460px]');
    expect(wbSrc).toContain("ctx.globalCompositeOperation = 'destination-out'");
    expect(wbSrc).not.toContain(' z-25 ');
    expect(wbSrc).toContain('inkCanvasRef');
    expect(wbSrc).toContain('cursor-none');
    expect(wbSrc).toContain('hoverEraserPointRef');
    expect(wbSrc).toContain("id: 'draft-eraser'");
    expect(wbSrc).toContain('onPointerLeave={handlePointerLeave}');
  });
});

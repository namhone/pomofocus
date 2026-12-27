import { useCallback, useEffect, useRef, useState } from 'react';
import { showAppToast } from '../utils/appToast';

export interface SavedRecording {
  url: string;
  filename: string;
  durationSeconds: number;
  mimeType: string;
  sizeBytes: number;
}

export interface UseRoomAudioRecorderOptions {
  roomId: string;
  getLocalStream: () => MediaStream | null;
  getRemoteStreams: () => Record<string, MediaStream>;
  onRecordingStateChange?: (isRecording: boolean, startedAt: number | null) => void;
}

const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  for (const candidate of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(candidate)) return candidate;
    } catch {
      // Ignore unsupported candidate
    }
  }
  return '';
}

function extensionForMime(mimeType: string): string {
  if (mimeType.includes('mp4')) return 'm4a';
  if (mimeType.includes('ogg')) return 'ogg';
  return 'webm';
}

export function formatRecordingDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const mm = m.toString().padStart(2, '0');
  const ss = s.toString().padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Client-side Meet audio recorder (100% free, zero server upload).
 * Mixes live local mic + remote peer audio tracks through Web Audio API so the
 * downloaded file captures both sides of the study session cleanly.
 */
export function useRoomAudioRecorder({
  roomId,
  getLocalStream,
  getRemoteStreams,
  onRecordingStateChange,
}: UseRoomAudioRecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [savedRecording, setSavedRecording] = useState<SavedRecording | null>(null);
  const [recorderError, setRecorderError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mixerCtxRef = useRef<AudioContext | null>(null);
  const sourceNodesRef = useRef<MediaStreamAudioSourceNode[]>([]);
  const ownFallbackStreamRef = useRef<MediaStream | null>(null);
  const durationRef = useRef(0);
  const savedUrlRef = useRef<string | null>(null);
  const onChangeRef = useRef(onRecordingStateChange);
  onChangeRef.current = onRecordingStateChange;

  const clearTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const cleanupAudioGraph = useCallback(() => {
    sourceNodesRef.current.forEach((node) => {
      try { node.disconnect(); } catch {}
    });
    sourceNodesRef.current = [];
    if (ownFallbackStreamRef.current) {
      ownFallbackStreamRef.current.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      ownFallbackStreamRef.current = null;
    }
    const ctx = mixerCtxRef.current;
    mixerCtxRef.current = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
  }, []);

  const clearSavedRecording = useCallback(() => {
    if (savedUrlRef.current) {
      try { URL.revokeObjectURL(savedUrlRef.current); } catch {}
      savedUrlRef.current = null;
    }
    setSavedRecording(null);
  }, []);

  const triggerDownload = useCallback((rec: SavedRecording) => {
    if (typeof document === 'undefined') return;
    const a = document.createElement('a');
    a.href = rec.url;
    a.download = rec.filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, []);

  const startRecording = useCallback(async () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') return;
    setRecorderError(null);

    if (typeof MediaRecorder === 'undefined') {
      const msg = 'Trình duyệt này không hỗ trợ ghi âm (MediaRecorder).';
      setRecorderError(msg);
      showAppToast(msg, 'warning');
      return;
    }

    // Collect live audio streams (local + remote peers)
    const audioStreams: MediaStream[] = [];
    const localStream = getLocalStream();
    if (localStream && localStream.getAudioTracks().some((t) => t.readyState === 'live')) {
      audioStreams.push(localStream);
    }
    const remotes = getRemoteStreams();
    Object.values(remotes).forEach((s) => {
      if (s && typeof s.getAudioTracks === 'function' && s.getAudioTracks().some((t) => t.readyState === 'live')) {
        audioStreams.push(s);
      }
    });

    // If room mic wasn't acquired yet, ask for audio-only mic stream
    if (audioStreams.length === 0) {
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          const micOnly = await navigator.mediaDevices.getUserMedia({ audio: true });
          ownFallbackStreamRef.current = micOnly;
          audioStreams.push(micOnly);
        } catch {
          const msg = 'Chưa có quyền micro hoặc âm thanh trong phòng để ghi âm.';
          setRecorderError(msg);
          showAppToast(msg, 'warning');
          return;
        }
      } else {
        const msg = 'Không tìm thấy nguồn âm thanh nào để ghi âm.';
        setRecorderError(msg);
        showAppToast(msg, 'warning');
        return;
      }
    }

    let recordStream: MediaStream;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx && audioStreams.length > 0) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        const dest = ctx.createMediaStreamDestination();
        audioStreams.forEach((stream) => {
          try {
            const src = ctx.createMediaStreamSource(stream);
            src.connect(dest);
            sourceNodesRef.current.push(src);
          } catch {
            // Skip stream if browser rejects it
          }
        });
        mixerCtxRef.current = ctx;
        recordStream = dest.stream.getAudioTracks().length > 0 ? dest.stream : audioStreams[0];
      } else {
        recordStream = audioStreams[0];
      }
    } catch {
      recordStream = audioStreams[0];
    }

    const mimeType = pickSupportedMimeType();
    try {
      const recorder = mimeType
        ? new MediaRecorder(recordStream, { mimeType })
        : new MediaRecorder(recordStream);

      chunksRef.current = [];
      durationRef.current = 0;
      setDurationSeconds(0);
      setIsPaused(false);
      clearSavedRecording();

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        setRecorderError('Đã xảy ra lỗi khi ghi âm.');
        clearTimer();
        cleanupAudioGraph();
        recorderRef.current = null;
        setIsRecording(false);
        setIsPaused(false);
        onChangeRef.current?.(false, null);
      };

      recorder.onstop = () => {
        clearTimer();
        cleanupAudioGraph();
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        chunksRef.current = [];
        recorderRef.current = null;
        setIsRecording(false);
        setIsPaused(false);
        onChangeRef.current?.(false, null);

        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          savedUrlRef.current = url;
          const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          const ext = extensionForMime(finalMime);
          const rec: SavedRecording = {
            url,
            filename: `pomofocus-meet-${roomId || 'room'}-${stamp}.${ext}`,
            durationSeconds: durationRef.current,
            mimeType: finalMime,
            sizeBytes: blob.size,
          };
          setSavedRecording(rec);
          triggerDownload(rec);
          showAppToast('Đã lưu bản ghi âm về máy.', 'success');
        }
      };

      recorder.start(1000);
      recorderRef.current = recorder;
      setIsRecording(true);
      onChangeRef.current?.(true, Date.now());

      clearTimer();
      timerRef.current = setInterval(() => {
        durationRef.current += 1;
        setDurationSeconds(durationRef.current);
      }, 1000);
    } catch (err: any) {
      cleanupAudioGraph();
      const msg = err?.message || 'Không thể bắt đầu ghi âm.';
      setRecorderError(msg);
      showAppToast(msg, 'error');
    }
  }, [roomId, getLocalStream, getRemoteStreams, cleanupAudioGraph, clearSavedRecording, triggerDownload]);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    clearTimer();
    try {
      recorder.stop();
    } catch {
      cleanupAudioGraph();
      recorderRef.current = null;
      setIsRecording(false);
      setIsPaused(false);
      onChangeRef.current?.(false, null);
    }
  }, [cleanupAudioGraph]);

  const togglePauseRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    try {
      if (recorder.state === 'recording') {
        recorder.pause();
        setIsPaused(true);
        clearTimer();
      } else if (recorder.state === 'paused') {
        recorder.resume();
        setIsPaused(false);
        clearTimer();
        timerRef.current = setInterval(() => {
          durationRef.current += 1;
          setDurationSeconds(durationRef.current);
        }, 1000);
      }
    } catch {
      // Browser may not support pause/resume for certain mime types
    }
  }, []);

  const downloadSavedRecording = useCallback(() => {
    if (savedRecording) triggerDownload(savedRecording);
  }, [savedRecording, triggerDownload]);

  useEffect(() => {
    return () => {
      clearTimer();
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.ondataavailable = null;
          recorder.onstop = null;
          recorder.stop();
        } catch {}
      }
      recorderRef.current = null;
      cleanupAudioGraph();
      if (savedUrlRef.current) {
        try { URL.revokeObjectURL(savedUrlRef.current); } catch {}
        savedUrlRef.current = null;
      }
      onChangeRef.current?.(false, null);
    };
  }, [cleanupAudioGraph]);

  return {
    isRecording,
    isPaused,
    durationSeconds,
    savedRecording,
    recorderError,
    startRecording,
    stopRecording,
    togglePauseRecording,
    downloadSavedRecording,
    clearSavedRecording,
  };
}

import React, { useEffect, useRef, useState } from 'react';
import { useBackgroundStore } from '../stores/useBackgroundStore';
import { FALLBACK_GRADIENTS } from '../data/backgroundPresets';
import { PRO_SPACES_COLLECTION } from '../data/proSpaces';
import { useLayoutStore } from '../stores/useLayoutStore';
import { backgroundScrimOpacity, imageLuminance } from '../utils/backgroundContrast';
import { VideoQualityMode } from '../types/background';

function shouldUseSaverStream(mode: VideoQualityMode): boolean {
  if (mode === 'saver') return true;
  if (mode === 'hd') return false;
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (!conn) return false;
  return Boolean(conn.saveData || conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g' || conn.effectiveType === '3g');
}

export const BackgroundCanvas: React.FC = () => {
  const isEcoMode = useLayoutStore((s) => s.isEcoMode);
  const {
    activePresetId,
    customUrl,
    customType,
    presets,
    catalogItems,
    blurLevel,
    brightnessLevel,
    overlayOpacity,
    videoQuality,
    useStaticFallback,
    hasError,
    setLoading,
    setError,
    setStaticFallback
  } = useBackgroundStore();

  const preset =
    activePresetId === 'custom' && customUrl
      ? {
          id: 'custom',
          title: 'Nền tùy chỉnh',
          category: (customType || 'image') as 'image' | 'video',
          url: customUrl,
          fallbackUrl: 'deep-space',
          thumbnailUrl: '',
          author: 'Người dùng',
          license: 'Custom',
          description: '',
          tags: ['custom']
        }
      : presets.find((p) => p.id === activePresetId) ||
        PRO_SPACES_COLLECTION.find((p) => p.id === activePresetId) ||
        catalogItems.find((p) => p.id === activePresetId) ||
        presets[0];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [sample, setSample] = useState<{ url: string; luminance: number } | null>(null);
  const sampleUrl = preset?.category === 'video' ? preset.fallbackUrl : preset?.url;
  const resolvedVideoUrl =
    preset?.category === 'video'
      ? (shouldUseSaverStream(videoQuality) && (preset as { urlSaver?: string }).urlSaver
          ? (preset as { urlSaver?: string }).urlSaver!
          : preset.url)
      : '';

  useEffect(() => {
    setVideoReady(false);
  }, [resolvedVideoUrl]);

  useEffect(() => {
    if (!sampleUrl || (!sampleUrl.startsWith('http') && !sampleUrl.startsWith('/'))) return;
    let active = true;
    const image = new Image();
    // A separate CORS sample preserves display of custom images without CORS support.
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      if (!active) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24; canvas.height = 24;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return;
        context.drawImage(image, 0, 0, 24, 24);
        setSample({ url: sampleUrl, luminance: imageLuminance(context.getImageData(0, 0, 24, 24).data) });
      } catch { /* Unknown image: keep the conservative scrim and local text surfaces. */ }
    };
    image.src = sampleUrl;
    return () => { active = false; image.onload = null; };
  }, [sampleUrl]);

  // Lắng nghe chính sách prefers-reduced-motion của hệ điều hành
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const handleMotion = (e: MediaQueryListEvent | MediaQueryList) => {
      if (e.matches) {
        setStaticFallback(true);
        if (videoRef.current) {
          videoRef.current.pause();
        }
      }
    };

    handleMotion(mediaQuery);
    mediaQuery.addEventListener?.('change', handleMotion);
    return () => {
      mediaQuery.removeEventListener?.('change', handleMotion);
    };
  }, [setStaticFallback]);

  useEffect(() => {
    const syncVideoPlayback = () => {
      const video = videoRef.current;
      if (!video) return;
      if (document.hidden || useStaticFallback) {
        video.pause();
      } else {
        try {
          const playPromise = video.play?.();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
              // Giữ nguyên ảnh poster tĩnh mượt mà nếu trình duyệt tạm chặn autoplay (không khóa cứng lỗi video)
              setVideoReady(false);
            });
          }
        } catch {
          // Ignore sync play errors in environments without media playback
        }
      }
    };

    document.addEventListener('visibilitychange', syncVideoPlayback);
    syncVideoPlayback();
    return () => document.removeEventListener('visibilitychange', syncVideoPlayback);
  }, [setError, useStaticFallback, activePresetId, customUrl, isEcoMode]);

  if (!preset) return null;

  const effectiveBlurLevel = isEcoMode ? 0 : blurLevel;
  const filterStyle: React.CSSProperties = {
    filter: effectiveBlurLevel === 0 && brightnessLevel === 100 ? 'none' : `blur(${effectiveBlurLevel}px) brightness(${brightnessLevel}%)`,
    transform: effectiveBlurLevel > 0 ? 'scale(1.04)' : 'none',
    transition: 'filter 0.3s ease, transform 0.3s ease'
  };

  const isPureBlack = activePresetId === 'pure-black';
  const isSolid = isPureBlack || preset.category === 'solid' || preset.url?.startsWith('#') || preset.id?.startsWith('zen-');
  const isVideo = !isPureBlack && !isSolid && preset.category === 'video' && !useStaticFallback && !hasError && !isEcoMode;

  // Xác định nguồn ảnh tĩnh:
  // 1. Nếu preset là ảnh: nạp preset.url (nếu có lỗi nạp fallbackUrl nếu là ảnh)
  // 2. Nếu preset là video: luôn cung cấp fallbackUrl làm ảnh nền móng và poster trước khi video sẵn sàng
  let imageSrc: string | null = null;
  if (isPureBlack || isSolid) {
    imageSrc = null;
  } else if (preset.category === 'image') {
    if (!hasError) {
      imageSrc = preset.url;
    } else if (
      preset.fallbackUrl?.startsWith('http') ||
      preset.fallbackUrl?.startsWith('data:') ||
      preset.fallbackUrl?.startsWith('blob:')
    ) {
      imageSrc = preset.fallbackUrl;
    }
  } else if (preset.category === 'video') {
    if (
      preset.fallbackUrl?.startsWith('http') ||
      preset.fallbackUrl?.startsWith('data:') ||
      preset.fallbackUrl?.startsWith('blob:')
    ) {
      imageSrc = preset.fallbackUrl;
    }
  } else if (
    preset.url?.startsWith('http') ||
    preset.url?.startsWith('data:') ||
    preset.url?.startsWith('blob:')
  ) {
    if (!hasError) imageSrc = preset.url;
  }

  // Luôn đảm bảo gradient/solid CSS hợp lệ (tránh gán URL ảnh vào background shorthand)
  const validGradient =
    isPureBlack || hasError
      ? '#09090b'
      : isSolid
      ? preset.url
      : preset.fallbackUrl?.startsWith('linear-gradient') || preset.fallbackUrl?.startsWith('radial-gradient')
      ? preset.fallbackUrl
      : FALLBACK_GRADIENTS[preset.id as keyof typeof FALLBACK_GRADIENTS] || FALLBACK_GRADIENTS.deepSpace;

  return (
    <div
      data-testid="background-canvas"
      aria-hidden="true"
      className="fixed inset-0 w-full h-full z-0 overflow-hidden pointer-events-none select-none"
    >
      {/* 1. Base Gradient Layer (Luôn hiện diện làm nền móng vững chắc và fallback tức thì) */}
      <div
        data-testid="background-gradient-element"
        className="absolute inset-0 w-full h-full transition-all duration-700"
        style={{
          background: validGradient,
          ...filterStyle
        }}
      />

      {/* 2. Nền động Video (chất lượng thích ứng HD / Tiết kiệm + crossfade mượt trên poster) */}
      {isVideo && resolvedVideoUrl && (
        <video
          ref={videoRef}
          key={`video-${resolvedVideoUrl}`}
          poster={preset.fallbackUrl?.startsWith('http') ? preset.fallbackUrl : undefined}
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
          data-testid="background-video-element"
          onLoadedData={() => {
            setLoading(false);
            setVideoReady(true);
          }}
          onError={() => {
            setVideoReady(false);
            setError(true, 'Video nền lỗi, tự động chuyển sang nền tĩnh dự phòng');
          }}
          className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
          style={filterStyle}
        >
          <source src={resolvedVideoUrl} type="video/mp4" />
        </video>
      )}

      {/* 3. Nền tĩnh Image: Ảnh thật chất lượng cao responsive */}
      {imageSrc && (
        <img
          key={`img-${imageSrc}`}
          src={imageSrc}
          alt=""
          referrerPolicy="no-referrer"
          data-testid="background-image-element"
          onLoad={() => setLoading(false)}
          onError={() => {
            setError(true, 'Ảnh nền lỗi, tự động chuyển sang nền tĩnh dự phòng');
          }}
          className="absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700"
          style={filterStyle}
        />
      )}

      {/* 4. Lớp phủ tối (Overlay) điều chỉnh tương phản */}
      <div
        data-testid="background-overlay"
        className="absolute inset-0 bg-[#09090b] transition-opacity duration-300"
        style={{ opacity: isSolid || isPureBlack || hasError ? 0 : backgroundScrimOpacity(
          sample?.url === sampleUrl ? sample.luminance : activePresetId === 'deep-space' ? .04 : .5,
          brightnessLevel, overlayOpacity
        ) }}
      />
    </div>
  );
};

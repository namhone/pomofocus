export type BackgroundCategory = 'all' | 'gradient' | 'image' | 'video' | 'solid';

export type AmbientEffectType = 'none' | 'rain' | 'snow' | 'sakura' | 'fireflies';

export type VideoQualityMode = 'auto' | 'hd' | 'saver';

export type CatalogCategory =
  | 'all'
  | 'anime'
  | 'nature'
  | 'cyberpunk'
  | 'lofi'
  | 'cafe'
  | 'aesthetic'
  | 'minimalist'
  | 'scifi'
  | 'library'
  | 'rain';

export interface CatalogItem {
  id: string;
  title: string;
  category: CatalogCategory;
  orientation: 'desktop' | 'mobile';
  url: string;
  thumbnailUrl: string;
  author: string;
  tags: string[];
}

export interface BackgroundPreset {
  id: string;
  title: string;
  category: 'gradient' | 'image' | 'video' | 'solid';
  url: string;
  urlSaver?: string;
  sizeMB?: number;
  fallbackUrl: string; // URL ảnh tĩnh hoặc CSS gradient dùng khi lỗi hoặc prefers-reduced-motion
  thumbnailUrl: string;
  author: string;
  license: string;
  description: string;
  tags: string[];
}

export interface BackgroundStorageData {
  version: number;
  activePresetId: string;
  blurLevel: number;
  brightnessLevel: number;
  overlayOpacity: number;
  customUrl: string | null;
  customType: 'image' | 'video' | null;
  ambientEffect?: AmbientEffectType;
  videoQuality?: VideoQualityMode;
}

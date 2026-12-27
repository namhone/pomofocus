import { BACKGROUND_PRESETS } from '../data/backgroundPresets';
import { PRO_SPACES_COLLECTION } from '../data/proSpaces';

export interface SpaceCatalogItem {
  id: string;
  title: string;
  author: string;
  license: string;
  category: 'image' | 'video' | 'solid' | 'gradient';
  thumbnailUrl: string;
  url: string;
  urlSaver?: string;
  sizeMB?: number;
  fallbackUrl: string;
  tags: string[];
  isPro: boolean;
}

export const SPACE_FILTER_TAGS: Array<{ id: string; label: string }> = [
  { id: 'sakura', label: 'Sakura' },
  { id: 'cafe', label: 'Cafe' },
  { id: 'train', label: 'Train' },
  { id: 'rain', label: 'Rain' },
  { id: 'window', label: 'Window' },
  { id: 'library', label: 'Library' },
  { id: 'nature', label: 'Thiên nhiên' },
  { id: 'city', label: 'City' },
  { id: 'beach', label: 'Beach' },
  { id: 'lofi', label: 'Lofi' },
  { id: 'space', label: 'Space' },
  { id: 'anime', label: 'Anime' },
  { id: 'cyberpunk', label: 'Cyberpunk' },
  { id: 'minimal', label: 'Tối giản' },
  { id: 'video', label: 'Video' },
];

function getFallbackCatalog(): SpaceCatalogItem[] {
  const pro = PRO_SPACES_COLLECTION.map((p) => ({
    id: p.id,
    title: p.title,
    author: p.author,
    license: p.license,
    category: p.category,
    thumbnailUrl: p.thumbnailUrl,
    url: p.url,
    fallbackUrl: p.fallbackUrl,
    tags: p.tags,
    isPro: true,
  }));
  const free = BACKGROUND_PRESETS.filter((p) => p.id !== 'pure-black').map((p) => ({
    id: p.id,
    title: p.title,
    author: p.author,
    license: p.license,
    category: p.category,
    thumbnailUrl: p.thumbnailUrl,
    url: p.url,
    fallbackUrl: p.fallbackUrl,
    tags: p.tags,
    isPro: false,
  }));
  return [...pro, ...free];
}

let cachedCatalogPromise: Promise<SpaceCatalogItem[]> | null = null;

export async function loadSpacesCatalog(): Promise<SpaceCatalogItem[]> {
  if (cachedCatalogPromise) return cachedCatalogPromise;

  cachedCatalogPromise = (async () => {
    if (typeof fetch !== 'function' || typeof window === 'undefined') {
      return getFallbackCatalog();
    }
    try {
      const res = await fetch('/data/spaces-catalog.json');
      if (!res.ok) return getFallbackCatalog();
      const data = await res.json();
      if (Array.isArray(data?.items) && data.items.length > 0) {
        // Merge in fallback presets that might not be in JSON (e.g. solid/gradient offline presets)
        const jsonItems = data.items as SpaceCatalogItem[];
        const seen = new Set(jsonItems.map((i) => i.id));
        const extra = getFallbackCatalog().filter((i) => !seen.has(i.id));
        return [...jsonItems, ...extra];
      }
      return getFallbackCatalog();
    } catch {
      return getFallbackCatalog();
    }
  })();

  return cachedCatalogPromise;
}

export function computeSpaceTagCounts(items: SpaceCatalogItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    for (const rawTag of item.tags || []) {
      const tag = rawTag.toLowerCase();
      counts[tag] = (counts[tag] || 0) + 1;
    }
  }
  return counts;
}

export function filterSpacesCatalog(
  items: SpaceCatalogItem[],
  options: {
    selectedTags?: string[];
    tier?: 'all' | 'free' | 'pro';
    query?: string;
  }
): SpaceCatalogItem[] {
  const { selectedTags = [], tier = 'all', query = '' } = options;
  const q = query.trim().toLowerCase();
  const normalizedTags = selectedTags.map((t) => t.toLowerCase()).filter(Boolean);

  return items.filter((item) => {
    if (tier === 'free' && item.isPro) return false;
    if (tier === 'pro' && !item.isPro) return false;

    if (normalizedTags.length > 0) {
      const itemTags = (item.tags || []).map((t) => t.toLowerCase());
      const matchesAll = normalizedTags.every(
        (t) => itemTags.includes(t) || (t === 'video' && item.category === 'video')
      );
      if (!matchesAll) return false;
    }

    if (q) {
      const haystack = `${item.title} ${item.author} ${(item.tags || []).join(' ')}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

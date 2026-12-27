import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeSpaceTagCounts,
  filterSpacesCatalog,
  SpaceCatalogItem,
} from '../../src/services/spacesCatalogService';

const CATALOG_PATH = path.resolve(process.cwd(), 'public/data/spaces-catalog.json');

describe('Spaces Catalog Schema & Multi-Tag Filtering', () => {
  const raw = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const items: SpaceCatalogItem[] = raw.items;

  it('contains only permanent live-host assets with zero expiring pixabay.com/get URLs and zero duplicate IDs', () => {
    expect(items.length).toBe(raw.totalCount);
    expect(items.length).toBeGreaterThanOrEqual(200);

    const ids = new Set(items.map((i) => i.id));
    expect(ids.size).toBe(items.length);

    const freeItems = items.filter((i) => !i.isPro);
    const proItems = items.filter((i) => i.isPro);
    expect(freeItems.length).toBeGreaterThanOrEqual(25);
    expect(proItems.length).toBeGreaterThanOrEqual(100);

    for (const item of items) {
      expect(item.url, `Expiring Pixabay temp URL found in ${item.id}`).not.toContain('pixabay.com/get/');
      expect(item.thumbnailUrl, `Expiring Pixabay temp thumb found in ${item.id}`).not.toContain('pixabay.com/get/');
      if (item.category === 'video') {
        expect(item.url).not.toContain('_large.mp4');
        expect(item.thumbnailUrl.length).toBeGreaterThan(0);
      }
    }

    const coreThemes = [
      'sakura',
      'cafe',
      'train',
      'rain',
      'window',
      'library',
      'nature',
      'city',
      'beach',
      'lofi',
      'space',
      'anime',
    ];
    const coveredThemes = coreThemes.filter((theme) =>
      items.some((item) => item.tags.includes(theme) || item.title.toLowerCase().includes(theme))
    );
    expect(coveredThemes.length).toBeGreaterThanOrEqual(11);
  });

  it('enforces tags: string[] (2-4 tags) and w=400 thumbnails for Unsplash assets', () => {
    for (const item of items) {
      expect(Array.isArray(item.tags)).toBe(true);
      expect(item.tags.length).toBeGreaterThanOrEqual(2);
      expect(item.tags.length).toBeLessThanOrEqual(4);
      if (item.thumbnailUrl.includes('images.unsplash.com/')) {
        expect(item.thumbnailUrl).toContain('w=400');
      }
      if (item.url.includes('images.unsplash.com/')) {
        expect(item.url).toContain('w=1920');
      }
    }
  });

  it('supports single-tag, multi-tag, tier, and search filtering accurately', () => {
    const counts = computeSpaceTagCounts(items);
    expect(counts.nature).toBeGreaterThan(0);
    expect(counts.lofi).toBeGreaterThan(0);

    const sakuraOnly = filterSpacesCatalog(items, { selectedTags: ['sakura'] });
    expect(sakuraOnly.length).toBeGreaterThan(0);
    expect(sakuraOnly.every((i) => i.tags.includes('sakura'))).toBe(true);

    const multiTag = filterSpacesCatalog(items, { selectedTags: ['sakura', 'nature'] });
    expect(multiTag.every((i) => i.tags.includes('sakura') && i.tags.includes('nature'))).toBe(true);

    const proOnly = filterSpacesCatalog(items, { tier: 'pro' });
    expect(proOnly.every((i) => i.isPro)).toBe(true);

    const freeOnly = filterSpacesCatalog(items, { tier: 'free' });
    expect(freeOnly.every((i) => !i.isPro)).toBe(true);
  });

  it('excludes macro/close-up tokens across all titles and tags to favor wide establishing scenes', () => {
    const bannedMacroTokens = [
      'macro',
      'bokeh',
      'twig',
      'petals',
      'latte art',
      'espresso',
      'coffee beans',
      'open book',
      'book pages',
      'raindrop',
      'droplet',
      'droplets',
      'flower background',
      'flower wallpaper',
      'old books',
      'stack of books',
      'hạt cà phê',
      'tách cà phê',
      'cuốn sách mở',
    ];
    for (const item of items) {
      const haystack = ` ${item.tags.join(' ').toLowerCase()} ${item.title.toLowerCase()} `;
      for (const token of bannedMacroTokens) {
        const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const hit = new RegExp(`(?:^|[,\\s/_-])${escaped}(?:$|[,\\s/_-])`, 'i').test(haystack);
        expect(hit, `Unexpected macro token "${token}" in ${item.id} (${item.title})`).toBe(false);
      }
    }
  });
});

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_PATH = path.join(ROOT, 'public', 'data', 'spaces-catalog.json');

function loadEnvKeys() {
  const keys = {};
  for (const file of ['.env', '.env.local']) {
    const p = path.join(ROOT, file);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(PEXELS_API_KEY|UNSPLASH_ACCESS_KEY|PIXABAY_API_KEY)\s*=\s*(.+?)\s*$/);
      if (m) keys[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return {
    PEXELS_API_KEY: process.env.PEXELS_API_KEY || keys.PEXELS_API_KEY || '',
    UNSPLASH_ACCESS_KEY: process.env.UNSPLASH_ACCESS_KEY || keys.UNSPLASH_ACCESS_KEY || '',
    PIXABAY_API_KEY: process.env.PIXABAY_API_KEY || keys.PIXABAY_API_KEY || '',
  };
}

const CORE_THEMES = [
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
];

function extractCuratedUnsplashIds() {
  const files = [
    'src/data/backgroundCatalog.ts',
    'src/data/wallpapers.ts',
    'src/data/proSpaces.ts',
    'src/data/backgroundPresets.ts',
  ];
  const seen = new Map();
  const re = /['"](photo-[a-zA-Z0-9-]+)['"][^}]*?title:\s*['"]([^'"]+)['"][^}]*?author:\s*['"]([^'"]+)['"][^}]*?tags:\s*\[([^\]]+)\]/gs;
  for (const rel of files) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    let m;
    while ((m = re.exec(text)) !== null) {
      const [, id, title, author, rawTags] = m;
      if (seen.has(id)) continue;
      const tags = rawTags
        .split(',')
        .map((t) => t.replace(/['"\s]/g, '').toLowerCase())
        .filter(Boolean)
        .slice(0, 4);
      seen.set(id, {
        id: `unsplash-${id}`,
        title,
        author,
        license: 'Unsplash',
        category: 'image',
        thumbnailUrl: `https://images.unsplash.com/${id}?auto=format&fit=crop&w=400&q=70`,
        url: `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1920&q=80`,
        fallbackUrl: 'linear-gradient(135deg, #090d16 0%, #18181b 100%)',
        tags: tags.length >= 2 ? tags : [...tags, 'study'],
      });
    }
  }
  return Array.from(seen.values());
}

async function fetchJson(url, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function fetchText(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'PomoFocusCatalogSync/1.0' },
      signal: ctrl.signal,
    });
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  } finally {
    clearTimeout(t);
  }
}

async function fetchNasaImages(query, tags, limit = 30) {
  const data = await fetchJson(
    `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=image&page_size=${limit}`
  );
  const items = data?.collection?.items || [];
  const out = [];
  for (const it of items) {
    const meta = it.data?.[0];
    const thumb = it.links?.find((l) => l.rel === 'preview')?.href;
    if (!meta?.nasa_id || !thumb) continue;
    out.push({
      id: `nasa-${meta.nasa_id}`,
      title: String(meta.title || 'Không gian vũ trụ NASA').slice(0, 60),
      author: meta.center ? `NASA ${meta.center}` : 'NASA',
      license: 'Public Domain (NASA)',
      category: 'image',
      thumbnailUrl: thumb,
      url: thumb.replace('~thumb.jpg', '~medium.jpg'),
      fallbackUrl: 'linear-gradient(135deg, #090d16 0%, #1e1b4b 100%)',
      tags: tags.slice(0, 4),
    });
  }
  return out;
}

const BLACKLIST_TOKENS = [
  'portrait',
  'face',
  'selfie',
  'woman',
  'man',
  'girl',
  'boy',
  'person',
  'people',
  'couple',
  'business',
  'office',
  'meeting',
  'handshake',
  'crowd',
  'wedding',
  'close-up',
  'closeup',
  'food',
  'coffee cup',
  'text',
  'sign',
  'logo',
  'banner',
  'mockup',
  'cartoon',
  'medical',
];

function isBlacklistedBackground(rawTags = '', title = '') {
  const haystack = ` ${String(rawTags).toLowerCase()} ${String(title).toLowerCase()} `;
  return BLACKLIST_TOKENS.some((token) => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Match whole word or comma/space-delimited phrase (avoid blocking e.g. 'romance' by 'man')
    return new RegExp(`(?:^|[,\\s/_-])${escaped}(?:$|[,\\s/_-])`, 'i').test(haystack);
  });
}

function hasValidLandscapeRatio(width, height, minWidth = 1600) {
  if (!width || !height || width < minWidth) return false;
  return width / height >= 1.4;
}

const WIKI_QUERIES = [
  { q: 'cherry blossom park japan', tags: ['sakura', 'nature', 'anime'] },
  { q: 'cozy coffee shop interior', tags: ['cafe', 'lofi', 'window'] },
  { q: 'scenic train landscape', tags: ['train', 'nature', 'lofi'] },
  { q: 'rain on window night', tags: ['rain', 'window', 'lofi'] },
  { q: 'quiet library architecture', tags: ['library', 'lofi', 'minimal'] },
  { q: 'misty pine forest', tags: ['nature', 'minimal', 'zen'] },
  { q: 'tokyo night street', tags: ['city', 'cyberpunk', 'night'] },
  { q: 'ocean sunset horizon', tags: ['beach', 'nature', 'zen'] },
  { q: 'galaxy milky way night', tags: ['space', 'nature', 'night'] },
  { q: 'minimalist architecture concrete', tags: ['minimal', 'city', 'study'] },
  { q: 'aurora borealis northern lights', tags: ['space', 'nature', 'night'] },
  { q: 'japanese garden waterfall', tags: ['nature', 'anime', 'zen'] },
];

async function fetchWikimediaImages(query, tags, limit = 35) {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: '6',
    gsrlimit: String(limit),
    prop: 'imageinfo',
    iiprop: 'url|size|extmetadata',
    iiurlwidth: '400',
    iiextmetadatafilter: 'LicenseShortName|Artist',
    format: 'json',
  });
  const data = await fetchJson(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
    'User-Agent': 'PomoFocusCatalogSync/1.0 (https://pomofocus-workspace.vercel.app)',
  });
  const pages = Object.values(data?.query?.pages || {});
  const out = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info?.url || !info?.thumburl) continue;
    if (!hasValidLandscapeRatio(info.width, info.height, 1600)) continue;
    const lic = String(info.extmetadata?.LicenseShortName?.value || '');
    if (!/^(CC0|Public domain|CC BY)/i.test(lic)) continue;
    if (/NC|ND|SA/i.test(lic)) continue;
    const rawTitle = String(page.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    if (isBlacklistedBackground(rawTitle, rawTitle)) continue;
    const artist = String(info.extmetadata?.Artist?.value || 'Wikimedia Commons')
      .replace(/<[^>]+>/g, '')
      .trim()
      .slice(0, 40) || 'Wikimedia Commons';
    out.push({
      id: `wiki-${page.pageid}`,
      title: rawTitle.slice(0, 56),
      author: artist,
      license: lic,
      category: 'image',
      thumbnailUrl: info.thumburl,
      url: info.url,
      fallbackUrl: 'linear-gradient(135deg, #090d16 0%, #18181b 100%)',
      tags: tags.slice(0, 4),
    });
  }
  return out;
}

async function fetchPixabayImages(
  apiKey,
  query,
  baseTags,
  { perPage = 100, page = 1, editorsChoice = false } = {}
) {
  if (!apiKey) return [];
  const params = new URLSearchParams({
    key: apiKey,
    q: query,
    image_type: 'photo',
    orientation: 'horizontal',
    order: 'popular',
    min_width: '1920',
    safesearch: 'true',
    per_page: String(perPage),
    page: String(page),
    ...(editorsChoice ? { editors_choice: 'true' } : {}),
  });
  const data = await fetchJson(`https://pixabay.com/api/?${params.toString()}`);
  const hits = data?.hits || [];
  const out = [];
  for (const hit of hits) {
    if (!hit?.id || !hit?.largeImageURL || !hit?.webformatURL) continue;
    if (!hasValidLandscapeRatio(hit.imageWidth, hit.imageHeight, 1600)) continue;
    const meetsEngagement = Boolean(editorsChoice || (hit.likes ?? 0) >= 40 || (hit.downloads ?? 0) >= 500);
    if (!meetsEngagement) continue;

    const rawTagsStr = String(hit.tags || '');
    const title = rawTagsStr
      .split(',')
      .slice(0, 2)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' · ')
      .slice(0, 56) || query;
    if (isBlacklistedBackground(rawTagsStr, title)) continue;

    const hitTags = rawTagsStr
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t && /^[a-z0-9-]+$/.test(t));
    const mergedTags = [...new Set([...baseTags, ...hitTags])].slice(0, 4);
    const thumb = String(hit.webformatURL).replace(/_640(\.[a-z]+)$/i, '_340$1');
    out.push({
      id: `pixabay-img-${hit.id}`,
      title,
      author: hit.user ? `${hit.user} (Pixabay)` : 'Pixabay',
      license: 'Pixabay License',
      category: 'image',
      thumbnailUrl: thumb,
      url: hit.largeImageURL,
      fallbackUrl: 'linear-gradient(135deg, #090d16 0%, #18181b 100%)',
      tags: mergedTags.length >= 2 ? mergedTags : [...mergedTags, 'study'].slice(0, 4),
      _score: (editorsChoice ? 100000 : 0) + (hit.likes || 0) * 10 + (hit.downloads || 0),
    });
  }
  return out;
}

async function fetchPixabayVideos(apiKey, query, baseTags, perPage = 40) {
  if (!apiKey) return [];
  const params = new URLSearchParams({
    key: apiKey,
    q: query,
    order: 'popular',
    min_width: '1280',
    safesearch: 'true',
    per_page: String(perPage),
  });
  const data = await fetchJson(`https://pixabay.com/api/videos/?${params.toString()}`);
  const hits = data?.hits || [];
  const out = [];
  for (const hit of hits) {
    const vid = hit?.videos?.medium?.url ? hit.videos.medium : hit?.videos?.small;
    const large = hit?.videos?.large?.url ? hit.videos.large : vid;
    const thumb = vid?.thumbnail || hit?.videos?.tiny?.thumbnail;
    if (!hit?.id || !large?.url || !thumb) continue;
    const vW = large.width || vid?.width || 0;
    const vH = large.height || vid?.height || 0;
    if (vW > 0 && vH > 0 && (vW / vH < 1.4 || vW < 1280)) continue;
    const meetsEngagement = Boolean((hit.likes ?? 0) >= 20 || (hit.downloads ?? 0) >= 300);
    if (!meetsEngagement) continue;

    const rawTagsStr = String(hit.tags || '');
    const title = rawTagsStr
      .split(',')
      .slice(0, 2)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' · ')
      .slice(0, 52) || `${query} (Video)`;
    if (isBlacklistedBackground(rawTagsStr, title)) continue;

    const hitTags = rawTagsStr
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t && /^[a-z0-9-]+$/.test(t));
    const mergedTags = [...new Set(['video', ...baseTags, ...hitTags])].slice(0, 4);
    out.push({
      id: `pixabay-vid-${hit.id}`,
      title,
      author: hit.user ? `${hit.user} (Pixabay)` : 'Pixabay',
      license: 'Pixabay License',
      category: 'video',
      thumbnailUrl: thumb,
      url: large.url,
      fallbackUrl: thumb,
      tags: mergedTags.length >= 2 ? mergedTags : ['video', ...baseTags].slice(0, 4),
      _score: (hit.likes || 0) * 10 + (hit.downloads || 0),
    });
  }
  return out;
}

async function fetchUnsplashApiImages(apiKey, query, baseTags, perPage = 30, pages = 2) {
  if (!apiKey) return [];
  const out = [];
  for (let page = 1; page <= pages; page++) {
    const params = new URLSearchParams({
      query,
      orientation: 'landscape',
      per_page: String(perPage),
      page: String(page),
      order_by: 'relevant',
    });
    const data = await fetchJson(`https://api.unsplash.com/search/photos?${params.toString()}`, {
      Authorization: `Client-ID ${apiKey}`,
    });
    const results = data?.results || [];
    for (const r of results) {
      if (!r?.id || !r?.urls?.raw) continue;
      if (!hasValidLandscapeRatio(r.width, r.height, 1600)) continue;
      const desc = String(r.alt_description || r.description || query);
      if (isBlacklistedBackground(desc, desc)) continue;
      out.push({
        id: `unsplash-api-${r.id}`,
        title: desc.slice(0, 56),
        author: r.user?.name || 'Unsplash',
        license: 'Unsplash',
        category: 'image',
        thumbnailUrl: `${r.urls.raw}&auto=format&fit=crop&w=400&q=70`,
        url: `${r.urls.raw}&auto=format&fit=crop&w=1920&q=80`,
        fallbackUrl: 'linear-gradient(135deg, #090d16 0%, #18181b 100%)',
        tags: baseTags.slice(0, 4),
        _score: 50000 + (r.likes || 0) * 20,
      });
    }
  }
  return out;
}

async function fetchKeylessVideos() {
  const out = [];
  // Verified Pexels free clips already tested + Coverr keyless clips (excluding premium / user-ai)
  const verifiedPexels = [
    {
      id: 'video-pexels-ocean',
      title: 'Sóng biển êm ả (Video)',
      url: 'https://videos.pexels.com/video-files/1893746/1893746-sd_640_360_25fps.mp4',
      thumb: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=400&q=70',
      tags: ['video', 'beach', 'nature'],
    },
    {
      id: 'video-pexels-forest',
      title: 'Rừng thông sương sớm (Video)',
      url: 'https://videos.pexels.com/video-files/3571264/3571264-sd_640_360_30fps.mp4',
      thumb: 'https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=400&q=70',
      tags: ['video', 'nature', 'lofi'],
    },
    {
      id: 'video-pexels-stars',
      title: 'Dải ngân hà đêm (Video)',
      url: 'https://videos.pexels.com/video-files/857195/857195-sd_640_360_25fps.mp4',
      thumb: 'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=400&q=70',
      tags: ['video', 'space', 'nature'],
    },
    {
      id: 'video-pexels-waves-2',
      title: 'Bờ biển xanh (Video)',
      url: 'https://videos.pexels.com/video-files/856973/856973-sd_640_360_25fps.mp4',
      thumb: 'https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=400&q=70',
      tags: ['video', 'beach', 'nature'],
    },
  ];
  for (const v of verifiedPexels) {
    out.push({
      id: v.id,
      title: v.title,
      author: 'Pexels Free License',
      license: 'Pexels Free License',
      category: 'video',
      thumbnailUrl: v.thumb,
      url: v.url,
      fallbackUrl: v.thumb,
      tags: v.tags,
    });
  }

  for (const topic of ['rain', 'coffee', 'nature']) {
    const html = await fetchText(`https://coverr.co/s?q=${topic}`);
    const matches = html.match(/https:\/\/cdn\.coverr\.co\/videos\/coverr-[a-z0-9-]+\/720p\.mp4/g) || [];
    for (const url of [...new Set(matches)].slice(0, 4)) {
      if (url.includes('premium') || url.includes('user-ai-')) continue;
      const slug = url.split('/videos/')[1]?.split('/')[0] || topic;
      out.push({
        id: `coverr-${slug}`,
        title: `Video ${topic} (${slug.replace('coverr-', '').slice(0, 24)})`,
        author: 'Coverr Free License',
        license: 'Coverr Free',
        category: 'video',
        thumbnailUrl: verifiedPexels[0].thumb,
        url,
        fallbackUrl: verifiedPexels[0].thumb,
        tags: ['video', topic === 'coffee' ? 'cafe' : topic, 'lofi'],
      });
    }
  }
  return out;
}

async function verifyUrl(url) {
  if (url.startsWith('/') || url.startsWith('#') || url.startsWith('linear-gradient')) return true;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    let res = await fetch(url, { method: 'HEAD', signal: ctrl.signal });
    if (res.status === 405 || res.status === 403) {
      res = await fetch(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-64' },
        signal: ctrl.signal,
      });
    }
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

async function verifyPool(items, concurrency = 20) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      const item = items[i];
      const thumbOk = await verifyUrl(item.thumbnailUrl);
      const urlOk = item.url === item.thumbnailUrl ? thumbOk : await verifyUrl(item.url);
      results[i] = thumbOk && urlOk ? item : null;
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results.filter(Boolean);
}

async function main() {
  const env = loadEnvKeys();
  console.log('[syncSpacesCatalog] API keys:', {
    unsplash: Boolean(env.UNSPLASH_ACCESS_KEY),
    pexels: Boolean(env.PEXELS_API_KEY),
    pixabay: Boolean(env.PIXABAY_API_KEY),
  });

  const candidates = [];

  // 1. Offline local core (12 anime scenes)
  for (let i = 1; i <= 12; i++) {
    const num = String(i).padStart(2, '0');
    candidates.push({
      id: `offline-anime-${num}`,
      title: `Tranh nền Anime #${num}`,
      author: 'PomoFocus Offline',
      license: 'Built-in',
      category: 'image',
      thumbnailUrl: `/backgrounds/anime/anime-${num}.webp`,
      url: `/backgrounds/anime/anime-${num}.webp`,
      fallbackUrl: '#09090b',
      tags: ['anime', 'lofi', 'offline'],
    });
  }

  // 2. Curated Unsplash catalog already in repo (ưu tiên cao nhất vì tuyển chọn thủ công)
  candidates.push(
    ...extractCuratedUnsplashIds().filter((i) => !isBlacklistedBackground(i.tags.join(','), i.title)).map((i) => ({ ...i, _score: 80000 }))
  );

  // 3. Unsplash API (ưu tiên nếu có UNSPLASH_ACCESS_KEY)
  if (env.UNSPLASH_ACCESS_KEY) {
    const unsplashQueries = [
      { q: 'cherry blossom park', tags: ['sakura', 'nature'] },
      { q: 'cozy coffee shop interior', tags: ['cafe', 'lofi'] },
      { q: 'scenic train landscape', tags: ['train', 'nature'] },
      { q: 'rain on window night', tags: ['rain', 'window'] },
      { q: 'quiet library architecture', tags: ['library', 'lofi'] },
      { q: 'tokyo night street', tags: ['cyberpunk', 'city'] },
      { q: 'minimalist dark desk', tags: ['minimal', 'lofi'] },
      { q: 'misty pine forest', tags: ['nature', 'minimal'] },
      { q: 'ocean sunset horizon', tags: ['beach', 'nature'] },
      { q: 'galaxy milky way night', tags: ['space', 'nature'] },
    ];
    const uBatches = await Promise.all(
      unsplashQueries.map((u) => fetchUnsplashApiImages(env.UNSPLASH_ACCESS_KEY, u.q, u.tags, 30, 2))
    );
    candidates.push(...uBatches.flat());
  }

  // 4. Pixabay Images & Videos (image_type=photo, orientation=horizontal, order=popular, min_width=1920, ưu tiên editors_choice + likes>=40/downloads>=500)
  if (env.PIXABAY_API_KEY) {
    const pixabayQueries = [
      { q: 'cherry blossom park', tags: ['sakura', 'nature'] },
      { q: 'cozy coffee shop interior', tags: ['cafe', 'lofi'] },
      { q: 'scenic train landscape', tags: ['train', 'nature'] },
      { q: 'rain on window night', tags: ['rain', 'window'] },
      { q: 'wooden desk window view', tags: ['window', 'lofi'] },
      { q: 'quiet library architecture', tags: ['library', 'lofi'] },
      { q: 'misty pine forest', tags: ['nature', 'minimal'] },
      { q: 'tokyo night street', tags: ['city', 'cyberpunk'] },
      { q: 'ocean sunset horizon', tags: ['beach', 'nature'] },
      { q: 'minimalist dark desk', tags: ['lofi', 'minimal'] },
      { q: 'galaxy milky way night', tags: ['space', 'nature'] },
      { q: 'cyberpunk neon street', tags: ['cyberpunk', 'city'] },
      { q: 'minimalist concrete architecture', tags: ['minimal', 'city'] },
      { q: 'autumn forest mist', tags: ['nature', 'anime'] },
      { q: 'northern lights aurora sky', tags: ['space', 'nature'] },
      { q: 'snowy mountain landscape', tags: ['nature', 'minimal'] },
      { q: 'japanese temple autumn', tags: ['anime', 'nature'] },
      { q: 'mountain lake reflection', tags: ['nature', 'minimal'] },
      { q: 'cozy cabin forest', tags: ['lofi', 'nature'] },
      { q: 'city skyline night', tags: ['city', 'cyberpunk'] },
      { q: 'library bookshelves study', tags: ['library', 'lofi'] },
      { q: 'coastal waves sunset', tags: ['beach', 'nature'] },
    ];
    for (let i = 0; i < pixabayQueries.length; i += 4) {
      const batch = pixabayQueries.slice(i, i + 4);
      const res = await Promise.all([
        ...batch.map((b) => fetchPixabayImages(env.PIXABAY_API_KEY, b.q, b.tags, { perPage: 100, page: 1, editorsChoice: true })),
        ...batch.map((b) => fetchPixabayImages(env.PIXABAY_API_KEY, b.q, b.tags, { perPage: 100, page: 1, editorsChoice: false })),
        ...batch.map((b) => fetchPixabayVideos(env.PIXABAY_API_KEY, b.q, b.tags, 25)),
      ]);
      candidates.push(...res.flat());
    }
  }

  // 5. Keyless NASA, Wikimedia Commons & Video fallback
  const [nasaSpace, nasaEarth, ...wikiBatches] = await Promise.all([
    fetchNasaImages('nebula galaxy stars', ['space', 'nature', 'night'], 25),
    fetchNasaImages('earth aurora from space', ['space', 'nature', 'aurora'], 20),
    ...WIKI_QUERIES.slice(0, 6).map((w) => fetchWikimediaImages(w.q, w.tags, 25)),
  ]);
  candidates.push(...nasaSpace, ...nasaEarth, ...wikiBatches.flat());
  candidates.push(...(await fetchKeylessVideos()));

  // Sort high quality / curated / editors_choice first before deduplicating & verifying
  candidates.sort((a, b) => (b._score || 0) - (a._score || 0));

  // Deduplicate by id & url
  const deduped = [];
  const seenIds = new Set();
  const seenUrls = new Set();
  for (const item of candidates) {
    if (!item?.id || !item?.url || seenIds.has(item.id) || seenUrls.has(item.url)) continue;
    seenIds.add(item.id);
    seenUrls.add(item.url);
    deduped.push(item);
  }

  console.log(`[syncSpacesCatalog] Verifying ${deduped.length} candidate URLs for HTTP 200...`);
  const verified = await verifyPool(deduped, 20);

  // Assign Free vs PRO: ensure >= 100 Free across >= 10 CORE_THEMES (about 10 per theme), rest PRO
  const freeIds = new Set();
  for (const theme of CORE_THEMES) {
    let picked = 0;
    for (const item of verified) {
      if (freeIds.has(item.id)) continue;
      if (item.tags.includes(theme) || item.title.toLowerCase().includes(theme)) {
        freeIds.add(item.id);
        picked++;
        if (picked >= 10) break;
      }
    }
  }
  for (const item of verified) {
    if (freeIds.size >= 110) break;
    freeIds.add(item.id);
  }

  const finalItems = verified.map(({ _score, ...item }) => ({
    ...item,
    isPro: !freeIds.has(item.id),
  }));

  const tagCounts = {};
  for (const item of finalItems) {
    for (const t of item.tags) {
      tagCounts[t] = (tagCounts[t] || 0) + 1;
    }
  }

  const freeCount = finalItems.filter((i) => !i.isPro).length;
  const proCount = finalItems.filter((i) => i.isPro).length;

  const payload = {
    generatedAt: new Date().toISOString(),
    freeCount,
    proCount,
    totalCount: finalItems.length,
    tagCounts,
    items: finalItems,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(
    `[syncSpacesCatalog] Saved ${finalItems.length} verified items (Free=${freeCount}, PRO=${proCount}) to public/data/spaces-catalog.json`
  );
}

main().catch((err) => {
  console.error('[syncSpacesCatalog] Fatal:', err);
  process.exit(1);
});

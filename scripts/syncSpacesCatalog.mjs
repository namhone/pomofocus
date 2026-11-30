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

const WIKI_QUERIES = [
  { q: 'cherry blossom sakura japan', tags: ['sakura', 'nature', 'anime'] },
  { q: 'coffee shop cafe interior', tags: ['cafe', 'lofi', 'window'] },
  { q: 'train station railway scenic', tags: ['train', 'city', 'lofi'] },
  { q: 'rain drops window street', tags: ['rain', 'window', 'lofi'] },
  { q: 'window desk study room', tags: ['window', 'lofi', 'minimal'] },
  { q: 'library books reading room', tags: ['library', 'lofi', 'study'] },
  { q: 'forest mountain lake mist', tags: ['nature', 'minimal', 'zen'] },
  { q: 'tokyo night neon street', tags: ['city', 'cyberpunk', 'night'] },
  { q: 'ocean beach sunset waves', tags: ['beach', 'nature', 'zen'] },
  { q: 'night sky milky way stars', tags: ['space', 'nature', 'night'] },
  { q: 'minimalist architecture concrete', tags: ['minimal', 'city', 'study'] },
  { q: 'kyoto temple autumn maple', tags: ['anime', 'nature', 'zen'] },
  { q: 'snowy mountain alps winter', tags: ['nature', 'minimal', 'zen'] },
  { q: 'aurora borealis northern lights', tags: ['space', 'nature', 'night'] },
  { q: 'vintage bookshop wooden shelves', tags: ['library', 'lofi', 'cafe'] },
  { q: 'tokyo shibuya night lights', tags: ['city', 'cyberpunk', 'night'] },
  { q: 'japanese garden waterfall', tags: ['nature', 'anime', 'zen'] },
  { q: 'espresso latte cup table', tags: ['cafe', 'lofi', 'study'] },
  { q: 'coastal cliff ocean sunrise', tags: ['beach', 'nature', 'zen'] },
  { q: 'modern minimalist interior', tags: ['minimal', 'window', 'study'] },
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
    if ((info.width || 0) < 800 || (info.height || 0) < 500) continue;
    const lic = String(info.extmetadata?.LicenseShortName?.value || '');
    if (!/^(CC0|Public domain|CC BY)/i.test(lic)) continue;
    if (/NC|ND|SA/i.test(lic)) continue;
    const rawTitle = String(page.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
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

async function fetchPixabayImages(apiKey, query, baseTags, perPage = 100, page = 1) {
  if (!apiKey) return [];
  const params = new URLSearchParams({
    key: apiKey,
    q: query,
    image_type: 'photo',
    orientation: 'horizontal',
    safesearch: 'true',
    per_page: String(perPage),
    page: String(page),
  });
  const data = await fetchJson(`https://pixabay.com/api/?${params.toString()}`);
  const hits = data?.hits || [];
  const out = [];
  for (const hit of hits) {
    if (!hit?.id || !hit?.largeImageURL || !hit?.webformatURL) continue;
    const hitTags = String(hit.tags || '')
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t && /^[a-z0-9-]+$/.test(t));
    const mergedTags = [...new Set([...baseTags, ...hitTags])].slice(0, 4);
    const thumb = String(hit.webformatURL).replace(/_640(\.[a-z]+)$/i, '_340$1');
    out.push({
      id: `pixabay-img-${hit.id}`,
      title: String(hit.tags || query)
        .split(',')
        .slice(0, 2)
        .map((s) => s.trim())
        .filter(Boolean)
        .join(' · ')
        .slice(0, 56) || query,
      author: hit.user ? `${hit.user} (Pixabay)` : 'Pixabay',
      license: 'Pixabay License',
      category: 'image',
      thumbnailUrl: thumb,
      url: hit.largeImageURL,
      fallbackUrl: 'linear-gradient(135deg, #090d16 0%, #18181b 100%)',
      tags: mergedTags.length >= 2 ? mergedTags : [...mergedTags, 'study'].slice(0, 4),
    });
  }
  return out;
}

async function fetchPixabayVideos(apiKey, query, baseTags, perPage = 40) {
  if (!apiKey) return [];
  const params = new URLSearchParams({
    key: apiKey,
    q: query,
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
    const hitTags = String(hit.tags || '')
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t && /^[a-z0-9-]+$/.test(t));
    const mergedTags = [...new Set(['video', ...baseTags, ...hitTags])].slice(0, 4);
    out.push({
      id: `pixabay-vid-${hit.id}`,
      title: String(hit.tags || query)
        .split(',')
        .slice(0, 2)
        .map((s) => s.trim())
        .filter(Boolean)
        .join(' · ')
        .slice(0, 52) || `${query} (Video)`,
      author: hit.user ? `${hit.user} (Pixabay)` : 'Pixabay',
      license: 'Pixabay License',
      category: 'video',
      thumbnailUrl: thumb,
      url: large.url,
      fallbackUrl: thumb,
      tags: mergedTags.length >= 2 ? mergedTags : ['video', ...baseTags].slice(0, 4),
    });
  }
  return out;
}

async function fetchUnsplashApiImages(apiKey, query, baseTags, perPage = 30) {
  if (!apiKey) return [];
  const params = new URLSearchParams({
    query,
    orientation: 'landscape',
    per_page: String(perPage),
  });
  const data = await fetchJson(`https://api.unsplash.com/search/photos?${params.toString()}`, {
    Authorization: `Client-ID ${apiKey}`,
  });
  const results = data?.results || [];
  return results
    .filter((r) => r?.id && r?.urls?.raw)
    .map((r) => ({
      id: `unsplash-api-${r.id}`,
      title: String(r.alt_description || r.description || query).slice(0, 56),
      author: r.user?.name || 'Unsplash',
      license: 'Unsplash',
      category: 'image',
      thumbnailUrl: `${r.urls.raw}&auto=format&fit=crop&w=400&q=70`,
      url: `${r.urls.raw}&auto=format&fit=crop&w=1920&q=80`,
      fallbackUrl: 'linear-gradient(135deg, #090d16 0%, #18181b 100%)',
      tags: baseTags.slice(0, 4),
    }));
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

  // 2. Curated Unsplash catalog already in repo
  candidates.push(...extractCuratedUnsplashIds());

  // 3. Pixabay Images & Videos (nếu có PIXABAY_API_KEY)
  if (env.PIXABAY_API_KEY) {
    const pixabayQueries = [
      { q: 'cherry blossom sakura', tags: ['sakura', 'nature'] },
      { q: 'coffee shop cafe', tags: ['cafe', 'lofi'] },
      { q: 'train railway scenic', tags: ['train', 'city'] },
      { q: 'raindrops window rain', tags: ['rain', 'window'] },
      { q: 'window desk study', tags: ['window', 'lofi'] },
      { q: 'library books study', tags: ['library', 'lofi'] },
      { q: 'forest mountain mist', tags: ['nature', 'minimal'] },
      { q: 'night city neon', tags: ['city', 'cyberpunk'] },
      { q: 'ocean beach sunset', tags: ['beach', 'nature'] },
      { q: 'cozy room desk', tags: ['lofi', 'window'] },
      { q: 'galaxy nebula stars', tags: ['space', 'nature'] },
      { q: 'cyberpunk neon street', tags: ['cyberpunk', 'city'] },
      { q: 'minimalist architecture', tags: ['minimal', 'city'] },
      { q: 'autumn maple forest', tags: ['nature', 'anime'] },
      { q: 'northern lights aurora', tags: ['space', 'nature'] },
      { q: 'tokyo night street', tags: ['city', 'cyberpunk'] },
      { q: 'winter cabin snow', tags: ['nature', 'lofi'] },
      { q: 'japanese garden temple', tags: ['anime', 'nature'] },
    ];
    for (let i = 0; i < pixabayQueries.length; i += 4) {
      const batch = pixabayQueries.slice(i, i + 4);
      const res = await Promise.all([
        ...batch.map((b) => fetchPixabayImages(env.PIXABAY_API_KEY, b.q, b.tags, 90, 1)),
        ...batch.map((b) => fetchPixabayVideos(env.PIXABAY_API_KEY, b.q, b.tags, 25)),
      ]);
      candidates.push(...res.flat());
    }
  }

  // 4. Unsplash API (nếu có UNSPLASH_ACCESS_KEY)
  if (env.UNSPLASH_ACCESS_KEY) {
    const unsplashQueries = [
      { q: 'cherry blossom japan', tags: ['sakura', 'nature'] },
      { q: 'cozy coffee shop', tags: ['cafe', 'lofi'] },
      { q: 'scenic train window', tags: ['train', 'window'] },
      { q: 'rain window night', tags: ['rain', 'window'] },
      { q: 'study library desk', tags: ['library', 'lofi'] },
      { q: 'cyberpunk neon city', tags: ['cyberpunk', 'city'] },
      { q: 'minimalist desk setup', tags: ['minimal', 'lofi'] },
    ];
    const uBatches = await Promise.all(
      unsplashQueries.map((u) => fetchUnsplashApiImages(env.UNSPLASH_ACCESS_KEY, u.q, u.tags, 30))
    );
    candidates.push(...uBatches.flat());
  }

  // 5. Keyless NASA, Wikimedia Commons & Video fallback
  const [nasaSpace, nasaEarth, ...wikiBatches] = await Promise.all([
    fetchNasaImages('nebula galaxy stars', ['space', 'nature', 'night'], 35),
    fetchNasaImages('earth aurora from space', ['space', 'nature', 'aurora'], 25),
    ...WIKI_QUERIES.slice(0, 8).map((w) => fetchWikimediaImages(w.q, w.tags, 30)),
  ]);
  candidates.push(...nasaSpace, ...nasaEarth, ...wikiBatches.flat());
  candidates.push(...(await fetchKeylessVideos()));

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

  const finalItems = verified.map((item) => ({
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

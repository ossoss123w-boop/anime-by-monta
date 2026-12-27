export interface ApiConfig {
  apiUrl: string;
  fallbackApiUrl: string;
  proxyUrl: string;
  apiKey: string;
}

export interface LatestEpisodeRef {
  title?: string;
  number?: number;
  slug?: string;
  url?: string;
}

export interface SubtitleItem {
  id?: string;
  url: string;
  lang: string;
  subtitleFileName?: string;
  movieReleaseName?: string;
}

export interface FilterInput {
  types?: string[];
  genres?: string[];
  statuses?: string[];
  order?: string;
  page?: number;
}

/**
 * Extracts the canonical anime slug from either a latest-episodes item
 * (whose `slug` includes `-{number}` and `url` has `/media/{slug}/{number}`)
 * or a catalog/search item (whose `slug` is already the anime slug).
 */
export function extractAnimeSlug(item: LatestEpisodeRef | null | undefined): string {
  if (!item) return '';
  if (typeof item.url === 'string' && item.url.trim()) {
    const match = item.url.match(/\/media\/([^/?#]+)/);
    if (match && match[1]) {
      return match[1];
    }
  }
  if (typeof item.slug === 'string' && item.slug.trim()) {
    if (typeof item.number === 'number' && Number.isFinite(item.number)) {
      const suffix = `-${item.number}`;
      if (item.slug.endsWith(suffix) && item.slug.length > suffix.length) {
        return item.slug.slice(0, -suffix.length);
      }
    }
    return item.slug;
  }
  return '';
}

/**
 * Builds request headers without blocking when apiKey is empty.
 * Only attaches API key headers if CONFIG.apiKey is non-empty.
 */
export function buildApiHeaders(
  apiKey: string,
  extra: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...extra,
  };
  const trimmed = (apiKey || '').trim();
  if (trimmed) {
    headers['x-api-key'] = trimmed;
    headers['Authorization'] = `Bearer ${trimmed}`;
  }
  return headers;
}

/**
 * Wraps a target URL with the CORS worker proxy if configured.
 */
export function buildProxyUrl(proxyBaseUrl: string, targetUrl: string): string {
  const cleanBase = (proxyBaseUrl || '').replace(/\/+$/, '');
  if (!cleanBase) return targetUrl;
  return `${cleanBase}/?url=${encodeURIComponent(targetUrl)}`;
}

/**
 * Checks whether a stream or download URL points directly to a browser-playable
 * HTML5 video file or HLS manifest (.mp4, .m3u8, .webm, .ogg, blob:).
 */
export function isDirectVideoUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:')) return true;
  return /\.(mp4|m3u8|webm|ogg)(\?|#|$)/i.test(trimmed);
}

export function isHlsUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  return /\.m3u8(\?|#|$)/i.test(url.trim());
}

/**
 * Converts SubRip (.srt) subtitle text into valid WEBVTT format.
 * If already WEBVTT, normalizes line endings and returns cleanly.
 */
export function srtToVtt(rawText: string): string {
  const normalized = (rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!normalized) {
    return 'WEBVTT\n\n';
  }

  if (/^WEBVTT/i.test(normalized)) {
    return `${normalized}\n`;
  }

  const lines = normalized.split('\n');
  const out: string[] = ['WEBVTT', ''];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Convert SRT timestamp arrow line: 00:01:02,345 --> 00:01:05,678
    if (/^\d{1,2}:\d{2}:\d{2},\d{3}\s*-->\s*\d{1,2}:\d{2}:\d{2},\d{3}/.test(line)) {
      out.push(line.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2'));
    } else if (/^\d{1,2}:\d{2},\d{3}\s*-->\s*\d{1,2}:\d{2},\d{3}/.test(line)) {
      out.push(line.replace(/(\d{1,2}:\d{2}),(\d{3})/g, '$1.$2'));
    } else {
      out.push(line);
    }
  }

  return `${out.join('\n')}\n`;
}

/**
 * Filters OpenSubtitles v3 results strictly for Spanish ('spa') and Arabic ('ara').
 */
export function filterSubtitlesEsAr(subtitles: SubtitleItem[] | null | undefined): {
  spa: SubtitleItem[];
  ara: SubtitleItem[];
  all: SubtitleItem[];
} {
  const list = Array.isArray(subtitles) ? subtitles : [];
  const spa = list.filter((s) => s && s.lang === 'spa' && Boolean(s.url));
  const ara = list.filter((s) => s && s.lang === 'ara' && Boolean(s.url));
  return {
    spa,
    ara,
    all: [...spa.slice(0, 6), ...ara.slice(0, 6)],
  };
}

/**
 * Builds the exact query + body for POST /api/search/by-filter.
 */
export function buildFilterRequest(input: FilterInput): {
  queryString: string;
  body: { types: string[]; genres: string[]; statuses: string[] };
} {
  const order = input.order || 'default';
  const page = Math.max(1, Number(input.page) || 1);
  const params = new URLSearchParams({ order, page: String(page) });
  return {
    queryString: params.toString(),
    body: {
      types: Array.isArray(input.types) ? [...input.types] : [],
      genres: Array.isArray(input.genres) ? [...input.genres] : [],
      statuses: Array.isArray(input.statuses) ? [...input.statuses] : [],
    },
  };
}

export function buildCatalogByUrlEndpoint(input: FilterInput): string {
  const params = new URLSearchParams();
  (input.types || []).forEach((t) => params.append('category', t));
  (input.genres || []).forEach((g) => params.append('genre', g));
  (input.statuses || []).forEach((s) => params.append('status', s));
  params.set('order', input.order || 'default');
  params.set('page', String(Math.max(1, Number(input.page) || 1)));
  const targetUrl = `https://animeav1.com/catalogo?${params.toString()}`;
  return `/api/search/by-url?url=${encodeURIComponent(targetUrl)}`;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SwrEnvelope<T> {
  ts: number;
  data: T;
}

export function readSwrCache<T>(
  storage: StorageLike | null | undefined,
  key: string,
  maxAgeMs: number,
  nowMs = Date.now()
): T | null {
  if (!storage || !key) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SwrEnvelope<T>>;
    if (!parsed || typeof parsed.ts !== 'number' || !('data' in parsed)) return null;
    if (maxAgeMs > 0 && nowMs - parsed.ts > maxAgeMs) return null;
    return parsed.data as T;
  } catch {
    return null;
  }
}

export function writeSwrCache<T>(
  storage: StorageLike | null | undefined,
  key: string,
  data: T,
  nowMs = Date.now()
): boolean {
  if (!storage || !key) return false;
  try {
    const envelope: SwrEnvelope<T> = { ts: nowMs, data };
    storage.setItem(key, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

export function upsertBoundedCacheMap<T>(
  storage: StorageLike | null | undefined,
  key: string,
  entryKey: string,
  value: T,
  maxEntries = 15,
  nowMs = Date.now()
): boolean {
  if (!storage || !key || !entryKey) return false;
  try {
    const raw = storage.getItem(key);
    const map: Record<string, SwrEnvelope<T>> = raw ? JSON.parse(raw) || {} : {};
    map[entryKey] = { ts: nowMs, data: value };
    const sorted = Object.entries(map)
      .sort((a, b) => (b[1]?.ts || 0) - (a[1]?.ts || 0))
      .slice(0, Math.max(1, maxEntries));
    storage.setItem(key, JSON.stringify(Object.fromEntries(sorted)));
    return true;
  } catch {
    return false;
  }
}
export const DEFAULT_ARABIC_WORKER_URL =
  'https://scaraperdewitanime.ossoss123w.workers.dev';

export interface ArabicWorkerItem {
  title?: string;
  url: string;
  poster?: string;
}

export interface ArabicWorkerResult {
  ok: boolean;
  items: ArabicWorkerItem[];
  count: number;
  emptyFromSource: boolean;
  error?: string;
}

export interface ArabicServerSource {
  label: string;
  url: string;
  mode: 'video' | 'iframe';
  isDirect: boolean;
}

export function normalizeArabicServerList(data: any): ArabicServerSource[] {
  const candidates = [
    ...(Array.isArray(data?.servers) ? data.servers : []),
    ...(Array.isArray(data?.embeds) ? data.embeds : []),
    ...(Array.isArray(data?.streams) ? data.streams : []),
    ...(Array.isArray(data?.items) ? data.items : []),
  ];
  const out: ArabicServerSource[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < candidates.length; i++) {
    const row = candidates[i];
    const url = typeof row === 'string' ? row.trim() : typeof row?.url === 'string' ? row.url.trim() : '';
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const direct = isDirectVideoUrl(url);
    const rawName = (typeof row === 'object' && (row.name || row.server || row.title || row.label)) || `AR Servidor #${out.length + 1}`;
    out.push({
      label: `${String(rawName).trim()} (AR)`,
      url,
      mode: direct ? 'video' : 'iframe',
      isDirect: direct,
    });
  }
  return out;
}

/**
 * Fetches latest or search results from the Arabic Cloudflare Worker
 * without blocking or throwing on empty [] responses.
 */
export async function fetchArabicWorker(
  workerBaseUrl: string,
  options: { query?: string; timeoutMs?: number } = {}
): Promise<ArabicWorkerResult> {
  const base = (workerBaseUrl || DEFAULT_ARABIC_WORKER_URL).replace(/\/+$/, '');
  const q = (options.query || '').trim();
  const timeoutMs = options.timeoutMs || 5000;
  const endpoint = q
    ? `${base}/search?q=${encodeURIComponent(q)}`
    : `${base}/latest`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(endpoint, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      return {
        ok: false,
        items: [],
        count: 0,
        emptyFromSource: true,
        error: `HTTP ${res.status}`,
      };
    }

    const data = await res.json();
    const rawItems = Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data)
        ? data
        : [];

    const items: ArabicWorkerItem[] = rawItems
      .filter((it: any) => it && typeof it.url === 'string' && it.url.trim())
      .map((it: any) => ({
        title: typeof it.title === 'string' && it.title.trim() ? it.title.trim() : 'Sin título',
        url: it.url.trim(),
        poster: typeof it.poster === 'string' ? it.poster.trim() : '',
      }));

    return {
      ok: true,
      items,
      count: items.length,
      emptyFromSource: items.length === 0,
    };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      items: [],
      count: 0,
      emptyFromSource: true,
      error: isAbort ? 'Tiempo de espera agotado' : err?.message || 'Error de red',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function preferCoverOverThumbnail(url: string | null | undefined): string {
  if (!url || typeof url !== 'string') return '';
  return url.replace('/thumbnails/', '/covers/');
}

export type AppTab = 'home' | 'latest' | 'schedule' | 'explore' | 'w2g' | 'social' | 'search';

export function resolveRouteTab(hash: string | null | undefined): AppTab {
  const clean = (hash || '').trim().toLowerCase().replace(/^#/, '');
  if (clean === 'ultimos' || clean === 'latest') return 'latest';
  if (clean === 'calendario' || clean === 'horario' || clean === 'schedule') return 'schedule';
  if (clean === 'explorar' || clean === 'explore') return 'explore';
  if (clean === 'watch2together' || clean === 'w2g') return 'w2g';
  if (clean === 'amigos' || clean === 'perfil' || clean === 'social') return 'social';
  if (clean === 'buscar' || clean === 'search') return 'search';
  return 'home';
}

export function sanitizeHttpUrl(rawUrl: unknown, allowBlob = false): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return '';
  if (allowBlob && trimmed.startsWith('blob:')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function formatTimeMMSS(totalSeconds: number | null | undefined): string {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function computeSyncedRoomSeconds(
  room: {
    playbackState?: string;
    positionSeconds?: number;
    playbackUpdatedAtMs?: number;
  } | null | undefined,
  nowMs = Date.now()
): number {
  const base = Math.max(0, Math.floor(Number(room?.positionSeconds) || 0));
  if (!room || room.playbackState !== 'playing') {
    return Math.min(86400, base);
  }
  const updatedAt = Number(room.playbackUpdatedAtMs) || 0;
  if (updatedAt <= 0 || nowMs <= updatedAt) {
    return Math.min(86400, base);
  }
  const elapsedSec = Math.floor((nowMs - updatedAt) / 1000);
  return Math.max(0, Math.min(86400, base + elapsedSec));
}

export interface AiringScheduleEntry {
  airingAt: number;
  episode: number;
  media: {
    id: number;
    idMal?: number | null;
    isAdult?: boolean | null;
    popularity?: number | null;
    averageScore?: number | null;
    format?: string | null;
    episodes?: number | null;
    title?: { romaji?: string | null; english?: string | null } | null;
    coverImage?: { extraLarge?: string | null; large?: string | null } | null;
    genres?: string[] | null;
  } | null;
}

export interface RankedScheduleItem {
  id: number;
  malId: number | null;
  title: string;
  romaji: string;
  episode: number;
  airingAt: number;
  score: number | null;
  popularity: number;
  format: string;
  cover: string;
  genres: string[];
  rankScore: number;
}

export const WEEKDAYS_ES = [
  { dayIndex: 1, key: 'lunes', label: 'Lunes' },
  { dayIndex: 2, key: 'martes', label: 'Martes' },
  { dayIndex: 3, key: 'miercoles', label: 'Miércoles' },
  { dayIndex: 4, key: 'jueves', label: 'Jueves' },
  { dayIndex: 5, key: 'viernes', label: 'Viernes' },
  { dayIndex: 6, key: 'sabado', label: 'Sábado' },
  { dayIndex: 0, key: 'domingo', label: 'Domingo' },
] as const;

export function groupAndRankWeeklySchedule(
  entries: AiringScheduleEntry[] | null | undefined,
  getDayFn: (airingAtSec: number) => number = (sec) => new Date(sec * 1000).getDay(),
  maxPerDay = 18
): Record<number, RankedScheduleItem[]> {
  const buckets: Record<number, RankedScheduleItem[]> = {
    0: [],
    1: [],
    2: [],
    3: [],
    4: [],
    5: [],
    6: [],
  };
  const seen = new Set<string>();

  for (const row of Array.isArray(entries) ? entries : []) {
    const m = row?.media;
    if (!m || m.isAdult || !row.airingAt) continue;
    const pop = Number(m.popularity) || 0;
    if (pop < 400) continue;

    const dayIdx = getDayFn(row.airingAt);
    if (!(dayIdx in buckets)) continue;

    const dedupeKey = `${dayIdx}:${m.id}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const score = typeof m.averageScore === 'number' && m.averageScore > 0 ? m.averageScore : null;
    const romaji = (m.title?.romaji || '').trim();
    const english = (m.title?.english || '').trim();
    const title = english || romaji || 'Anime';
    const rankScore = (score ?? 58) * 900 + pop;

    buckets[dayIdx].push({
      id: m.id,
      malId: m.idMal ?? null,
      title,
      romaji: romaji || title,
      episode: Number(row.episode) || 1,
      airingAt: row.airingAt,
      score,
      popularity: pop,
      format: m.format || 'TV',
      cover: m.coverImage?.extraLarge || m.coverImage?.large || '',
      genres: Array.isArray(m.genres) ? m.genres.slice(0, 3) : [],
      rankScore,
    });
  }

  for (const d of [0, 1, 2, 3, 4, 5, 6]) {
    buckets[d].sort((a, b) => b.rankScore - a.rankScore);
    if (maxPerDay > 0 && buckets[d].length > maxPerDay) {
      buckets[d] = buckets[d].slice(0, maxPerDay);
    }
  }

  return buckets;
}

export function extractRoomInvite(input: string | null | undefined): {
  roomId: string;
  slug: string;
  ep: number;
} {
  const raw = (input || '').trim();
  if (!raw) return { roomId: '', slug: '', ep: 1 };
  try {
    if (/^https?:\/\//i.test(raw)) {
      const u = new URL(raw);
      const roomId = (u.searchParams.get('room') || '').trim();
      const slug = (u.searchParams.get('slug') || '').trim();
      const epNum = parseInt(u.searchParams.get('ep') || '1', 10);
      return { roomId, slug, ep: Number.isFinite(epNum) && epNum > 0 ? epNum : 1 };
    }
  } catch {
    // Fall through to raw room ID check
  }
  const cleanId = raw.replace(/[^a-zA-Z0-9_-]/g, '');
  return { roomId: cleanId, slug: '', ep: 1 };
}

export interface ArabicCatalogEntry {
  provider: 'OkAnime' | 'AnimeBlkom';
  slug: string;
  title: string;
  url: string;
  cover: string;
  episode?: number;
}

function decodeBasicEntities(s: string | null | undefined): string {
  return String(s || '')
    .replace(/\\u0026/g, '&')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

export function parseOkAnimeSearch(html: string): ArabicCatalogEntry[] {
  const out: ArabicCatalogEntry[] = [];
  const seen = new Set<string>();
  const blocks = String(html || '').split(/data-track-card="anime"/i).slice(1);
  for (const blk of blocks) {
    const chunk = blk.slice(0, 2400);
    const urlM = chunk.match(/href="(https:\/\/ww3\.okanime\.xyz\/anime\/[^"#?]+)"/i);
    if (!urlM) continue;
    const url = urlM[1];
    if (seen.has(url)) continue;
    seen.add(url);
    const slug = url.split('/anime/')[1] || '';
    const imgM = chunk.match(/<img[^>]+src="([^"]+)"/i);
    const titleM = chunk.match(/<h[34][^>]*>\s*(?:<a[^>]*>)?([^<]+)(?:<\/a>)?\s*<\/h[34]>/i);
    const title = decodeBasicEntities(titleM?.[1] || slug.replace(/-/g, ' '));
    out.push({ provider: 'OkAnime', slug, title, url, cover: imgM?.[1] || '' });
  }
  return out;
}

export function parseBlkomSearch(html: string): ArabicCatalogEntry[] {
  const out: ArabicCatalogEntry[] = [];
  const seen = new Set<string>();
  const blocks = String(html || '').split(/class="content-inner"/i).slice(1);
  for (const blk of blocks) {
    const chunk = blk.slice(0, 2200);
    const urlM = chunk.match(/href="(https:\/\/animeblkom\.net\/(?:anime|movie|ova|special|series)\/[^"#?]+)"/i);
    if (!urlM) continue;
    const url = urlM[1];
    if (seen.has(url)) continue;
    seen.add(url);
    const slug = url.replace(/^https:\/\/animeblkom\.net\/(?:anime|movie|ova|special|series)\//i, '');
    const imgM = chunk.match(/data-original="([^"]+)"/i) || chunk.match(/<img[^>]+src="([^"]+)"/i);
    let cover = imgM?.[1] || '';
    if (cover.startsWith('/')) cover = `https://animeblkom.net${cover}`;
    const titleM = chunk.match(/class="name"[\s\S]{0,160}<a[^>]*>([^<]+)<\/a>/i);
    const title = decodeBasicEntities(titleM?.[1] || slug.replace(/-/g, ' '));
    out.push({ provider: 'AnimeBlkom', slug, title, url, cover });
  }
  return out;
}

export function parseOkAnimeSearchJson(rawJsonOrData: unknown): ArabicCatalogEntry[] {
  try {
    const arr = typeof rawJsonOrData === 'string' ? JSON.parse(rawJsonOrData) : rawJsonOrData;
    if (!Array.isArray(arr)) return [];
    const out: ArabicCatalogEntry[] = [];
    const seen = new Set<string>();
    for (const item of arr) {
      const slug = String(item?.slug || '').trim();
      const name = decodeBasicEntities(item?.name || slug.replace(/-/g, ' '));
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      out.push({
        provider: 'OkAnime',
        slug,
        title: name,
        url: `https://ww3.okanime.xyz/anime/${slug}`,
        cover: String(item?.poster || '').trim(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function normalizeForStrictMatch(raw: string | null | undefined): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\(?(sub\s*español|latino|castellano|español|arabic|مترجم|اون لاين)\)?/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SEQUEL_OR_SPINOFF_TOKENS = new Set([
  'boruto',
  'shippuden',
  'shippuuden',
  'movie',
  'ova',
  'special',
  'recap',
  'alternative',
  'alicization',
  'underworld',
  'progressive',
  'extra',
  'ii',
  'iii',
  'iv',
  '2',
  '3',
  '4',
  '2nd',
  '3rd',
  '4th',
  'season',
  'part',
  'final',
  'last',
]);

export function pickStrictTitleMatch<T extends { title?: string; slug?: string }>(
  entries: T[] | null | undefined,
  cleanTitle: string
): T | null {
  if (!Array.isArray(entries) || !entries.length) return null;
  const target = normalizeForStrictMatch(cleanTitle);
  if (!target) return null;

  const targetTokens = target.split(' ').filter(Boolean);
  const targetTokenSet = new Set(targetTokens);

  let bestEntry: T | null = null;
  let bestScore = -1;

  for (const entry of entries) {
    const candTitle = normalizeForStrictMatch(entry?.title || '');
    const candSlug = normalizeForStrictMatch((entry?.slug || '').replace(/-/g, ' '));
    const cand = candTitle || candSlug;
    if (!cand) continue;

    if (candTitle === target || candSlug === target) {
      return entry;
    }

    const candTokens = cand.split(' ').filter(Boolean);
    const candTokenSet = new Set(candTokens);

    let overlap = 0;
    for (const t of targetTokenSet) {
      if (candTokenSet.has(t)) overlap++;
    }
    if (overlap === 0) continue;

    const union = new Set([...targetTokenSet, ...candTokenSet]).size;
    let score = (overlap / Math.max(1, targetTokenSet.size)) * 0.65 + (overlap / Math.max(1, union)) * 0.35;

    // Penalize sequel/spinoff/movie tokens present in candidate but absent in query (e.g. "Naruto" must not match "Boruto: Naruto Next Generations" or "Naruto Movie 1")
    let mismatchQualifier = false;
    for (const ct of candTokenSet) {
      if (SEQUEL_OR_SPINOFF_TOKENS.has(ct) && !targetTokenSet.has(ct)) {
        mismatchQualifier = true;
        break;
      }
    }
    for (const tt of targetTokenSet) {
      if (SEQUEL_OR_SPINOFF_TOKENS.has(tt) && !candTokenSet.has(tt)) {
        mismatchQualifier = true;
        break;
      }
    }

    if (mismatchQualifier) {
      score -= 0.48;
    }

    // Require high confidence so unrelated titles are never returned
    if (score > bestScore && score >= 0.55) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  return bestEntry;
}

export function parseShahiidSeasonUrls(html: string): string[] {
  const links = [...String(html || '').matchAll(/href="(https:\/\/shahiid-anime\.net\/seasons\/[^"#?]+)"/gi)]
    .map((m) => m[1])
    .filter((u) => !/\/seasons\/(?:page\/\d+\/|feed\/)?$/i.test(u));
  return [...new Set(links)];
}

export function parseMonosChinosEpisodeServers(
  html: string,
  decodeBase64: (b64: string) => string = (b64) => Buffer.from(b64, 'base64').toString('utf8')
): ArabicServerSource[] {
  const out: ArabicServerSource[] = [];
  const seen = new Set<string>();
  const re = /data-player="([^"]+)"[^>]*>([^<]+)</gi;
  let m: RegExpExecArray | null;
  const priority = (name: string) => {
    const n = name.toLowerCase();
    if (n.includes('voe')) return 95;
    if (n.includes('filemoon')) return 90;
    if (n.includes('mp4upload')) return 85;
    if (n.includes('ok')) return 80;
    if (n.includes('uqload')) return 75;
    if (n.includes('goodstream')) return 70;
    if (n.includes('dood')) return 55;
    return 60;
  };
  const rawList: Array<{ name: string; url: string }> = [];
  while ((m = re.exec(String(html || ''))) !== null) {
    const b64 = m[1].trim();
    const name = decodeBasicEntities(m[2]);
    try {
      let decoded = decodeBase64(b64).trim();
      if (decoded.startsWith('http://ok.ru/')) decoded = decoded.replace(/^http:\/\//i, 'https://');
      if (!/^https?:\/\//i.test(decoded) || seen.has(decoded)) continue;
      seen.add(decoded);
      rawList.push({ name: name || `Servidor #${rawList.length + 1}`, url: decoded });
    } catch {
      // ignore invalid base64
    }
  }
  rawList.sort((a, b) => priority(b.name) - priority(a.name));
  for (const row of rawList) {
    const direct = isDirectVideoUrl(row.url);
    out.push({
      label: `MonosChinos · ${row.name.toUpperCase()} (ES HD)`,
      url: row.url,
      mode: direct ? 'video' : 'iframe',
      isDirect: direct,
    });
  }
  return out;
}


export function parseOkAnimeLatest(html: string): ArabicCatalogEntry[] {
  const out: ArabicCatalogEntry[] = [];
  const seen = new Set<string>();
  const blocks = String(html || '').split(/class="anime-card episode-card"/i).slice(1);
  for (const blk of blocks) {
    const chunk = blk.slice(0, 1600);
    const urlM = chunk.match(/href="(https:\/\/ww3\.okanime\.xyz\/episode\/[^"#?]+)"/i);
    if (!urlM) continue;
    const url = urlM[1];
    if (seen.has(url)) continue;
    seen.add(url);
    const imgM = chunk.match(/<img[^>]+src="([^"]+)"[^>]*alt="([^"]*)"/i);
    const epM = chunk.match(/class="ep-number-badge"[^>]*>(\d+)/i);
    const rawAlt = decodeBasicEntities(imgM?.[2] || '');
    const title = rawAlt.replace(/\s*الحلقة\s*\d+.*$/i, '').trim() || url.split('/episode/')[1] || 'Anime AR';
    const slug = (url.split('/episode/')[1] || '').replace(/-episode-\d+.*$/i, '');
    out.push({
      provider: 'OkAnime',
      slug,
      title,
      episode: Number(epM?.[1] || 1),
      url,
      cover: imgM?.[1] || '',
    });
  }
  return out;
}

export function parseOkAnimeEpisodeServers(html: string): ArabicServerSource[] {
  const out: ArabicServerSource[] = [];
  const seen = new Set<string>();
  const re = /<a\b([^>]*@click="setServer\(([^)]+)\)"[^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(html || ''))) !== null) {
    const attrs = m[1];
    const url = decodeBasicEntities(m[2].replace(/^['"]|['"]$/g, ''));
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const serverName = (attrs.match(/data-server="([^"]+)"/i) || [])[1] || '';
    const quality = (attrs.match(/data-umami-event-quality="([^"]+)"/i) || [])[1] || '';
    const rawText = m[3].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const labelBase = rawText || serverName || `OkAnime #${out.length + 1}`;
    const qSuffix = quality && !labelBase.includes(quality) ? ` ${quality}` : '';
    const direct = isDirectVideoUrl(url);
    out.push({
      label: `OkAnime · ${labelBase}${qSuffix} (AR)`,
      url,
      mode: direct ? 'video' : 'iframe',
      isDirect: direct,
    });
  }
  return out;
}

export function parseBlkomEpisodeServers(html: string): ArabicServerSource[] {
  const out: ArabicServerSource[] = [];
  const seen = new Set<string>();
  const re = /<span class="server[^"]*">\s*<a[^>]*data-src="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(html || ''))) !== null) {
    const url = decodeBasicEntities(m[1]);
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const name = m[2].replace(/<[^>]+>/g, '').trim() || `Blkom #${out.length + 1}`;
    const direct = isDirectVideoUrl(url);
    out.push({
      label: `Blkom · ${name} (AR)`,
      url,
      mode: direct ? 'video' : 'iframe',
      isDirect: direct,
    });
  }
  return out;
}

export function parseBkVideoMp4Sources(html: string): ArabicServerSource[] {
  const out: ArabicServerSource[] = [];
  const seen = new Set<string>();
  const re = /<source[^>]+src="([^"]+\.mp4[^"]*)"[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(html || ''))) !== null) {
    const url = decodeBasicEntities(m[1]);
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    const resMatch = m[0].match(/label="(\d+p)"/i) || url.match(/\/(1080p|720p|480p|360p)\.mp4/i);
    const q = (resMatch?.[1] || '').toLowerCase();
    // Skip low resolutions when seeking best quality
    if (q === '360p' || q === '480p') continue;
    seen.add(url);
    out.push({
      label: `Blkom Directo ${q ? q.toUpperCase() : 'HD'} (AR · HTML5)`,
      url,
      mode: 'video',
      isDirect: true,
    });
  }
  out.sort((a, b) => {
    const score = (lbl: string) => (lbl.includes('1080P') ? 3 : lbl.includes('720P') ? 2 : 1);
    return score(b.label) - score(a.label);
  });
  return out;
}

export function parseSendvidMp4Source(html: string): ArabicServerSource[] {
  const srcMatch =
    String(html || '').match(/video_source\s*=\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i) ||
    String(html || '').match(/<source[^>]+src="(https?:\/\/[^"]+\.mp4[^"]*)"/i);
  if (!srcMatch?.[1]) return [];
  const url = decodeBasicEntities(srcMatch[1]);
  return [
    {
      label: 'Sendvid Directo HD (AR · HTML5)',
      url,
      mode: 'video',
      isDirect: true,
    },
  ];
}

export function parseTioAnimeSearch(html: string): Array<{ slug: string; title: string; url: string }> {
  const out: Array<{ slug: string; title: string; url: string }> = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="(\/anime\/([^"#?]+))"[^>]*>([\s\S]{0,600}?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(html || ''))) !== null) {
    const slug = m[2];
    const url = `https://tioanime.com${m[1]}`;
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const titleM = m[3].match(/<h3[^>]*>([^<]+)<\/h3>/i);
    const title = decodeBasicEntities(titleM?.[1] || slug.replace(/-/g, ' '));
    out.push({ slug, title, url });
  }
  return out;
}

export function parseTioAnimeEpisodeVideos(html: string): ArabicServerSource[] {
  const m = String(html || '').match(/var\s+videos\s*=\s*(\[\[[\s\S]*?\]\])\s*;/i);
  if (!m?.[1]) return [];
  try {
    const rows = JSON.parse(m[1]) as Array<[string, string, number?, number?]>;
    if (!Array.isArray(rows)) return [];
    const out: ArabicServerSource[] = [];
    const seen = new Set<string>();
    const priority = (name: string) => {
      const n = name.toLowerCase();
      if (n.includes('voe')) return 90;
      if (n.includes('mega')) return 85;
      if (n.includes('amus') || n.includes('streamwish') || n.includes('filemoon')) return 80;
      if (n.includes('yourupload')) return 70;
      if (n.includes('streamsb')) return 55;
      if (n.includes('netu')) return 20;
      return 60;
    };
    rows.sort((a, b) => priority(String(b?.[0] || '')) - priority(String(a?.[0] || '')));
    for (const row of rows) {
      const name = String(row?.[0] || '').trim();
      const rawUrl = decodeBasicEntities(String(row?.[1] || '').trim());
      if (!name || !rawUrl || !/^https?:\/\//i.test(rawUrl) || seen.has(rawUrl)) continue;
      if (/hqq\.tv/i.test(rawUrl)) continue;
      seen.add(rawUrl);
      const direct = isDirectVideoUrl(rawUrl);
      out.push({
        label: `TioAnime · ${name} (ES HD)`,
        url: rawUrl,
        mode: direct ? 'video' : 'iframe',
        isDirect: direct,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function parseShahiidSearch(html: string): Array<{ slug: string; title: string; url: string }> {
  const out: Array<{ slug: string; title: string; url: string }> = [];
  const seen = new Set<string>();
  const re = /href="(https:\/\/shahiid-anime\.net\/(?:seasons|series)\/([^"\/?#]+)\/?)"[^>]*title="([^"]*)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(html || ''))) !== null) {
    const url = m[1];
    const slug = decodeURIComponent(m[2]);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ slug, title: decodeBasicEntities(m[3] || slug.replace(/-/g, ' ')), url });
  }
  if (!out.length) {
    const fallbackRe = /href="(https:\/\/shahiid-anime\.net\/(?:seasons|series)\/([^"\/?#]+)\/?)"/gi;
    while ((m = fallbackRe.exec(String(html || ''))) !== null) {
      const url = m[1];
      const slug = decodeURIComponent(m[2]);
      if (!url || seen.has(url) || slug === 'seasons' || slug === 'series') continue;
      seen.add(url);
      out.push({ slug, title: slug.replace(/-/g, ' '), url });
    }
  }
  return out;
}

export function parseShahiidEpisodeUrl(html: string, epNum: number): string {
  const links = [...String(html || '').matchAll(/href="(https:\/\/shahiid-anime\.net\/episodes\/[^"]+)"/gi)]
    .map((m) => m[1]);
  const unique = [...new Set(links)];
  if (!unique.length) return '';
  const padded = String(epNum).padStart(2, '0');
  const exact = unique.find((u) => {
    const decoded = decodeURIComponent(u);
    return (
      new RegExp(`(?:-|ep-|الحلقة-)(?:0*${epNum})(?:-|/|\\.|$)`, 'i').test(decoded) ||
      decoded.includes(`-${padded}-`)
    );
  });
  return exact || unique[0];
}

export function parseShahiidEpisodeServers(html: string): ArabicServerSource[] {
  const out: ArabicServerSource[] = [];
  const seen = new Set<string>();
  const iframeRe = /<iframe[^>]+src="(https?:\/\/[^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = iframeRe.exec(String(html || ''))) !== null) {
    const url = decodeBasicEntities(m[1]);
    if (!url || seen.has(url) || /google|facebook|twitter|ads/i.test(url)) continue;
    seen.add(url);
    const isMegamax = /share4max|megamax/i.test(url);
    out.push({
      label: isMegamax ? 'Shahiid · Megamax 1080p BDrip (AR)' : `Shahiid · FHD #${out.length + 1} (AR)`,
      url,
      mode: 'iframe',
      isDirect: false,
    });
  }
  return out;
}

function escapeRegexChars(str: string): string {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseOkAnimeEpisodeNumbers(html: string, animeSlug: string): number[] {
  const cleanSlug = String(animeSlug || '').trim().replace(/^\/+|\/+$/g, '');
  if (!cleanSlug) return [];
  const escaped = escapeRegexChars(cleanSlug);
  const re = new RegExp(`/episode/${escaped}-episode-(\\d+)(?:["'/?#\\s]|$)`, 'gi');
  const set = new Set<number>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(html || ''))) !== null) {
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > 0 && n < 5000) set.add(n);
  }
  return [...set].sort((a, b) => a - b);
}

export function parseBlkomEpisodeNumbers(html: string, animeSlug: string): number[] {
  const cleanSlug = String(animeSlug || '').trim().replace(/^\/+|\/+$/g, '');
  if (!cleanSlug) return [];
  const escaped = escapeRegexChars(cleanSlug);
  const re = new RegExp(`/watch/${escaped}/(\\d+)(?:["'/?#\\s]|$)`, 'gi');
  const set = new Set<number>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(html || ''))) !== null) {
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > 0 && n < 5000) set.add(n);
  }
  return [...set].sort((a, b) => a - b);
}

export function mergeAnimeEpisodeLists<T extends { number: number }>(
  existing: T[] | null | undefined,
  extraNumbers: number[] | null | undefined
): Array<T | { number: number; externalOnly: true }> {
  const byNum = new Map<number, T | { number: number; externalOnly: true }>();
  for (const ep of Array.isArray(existing) ? existing : []) {
    const n = Number(ep?.number);
    if (Number.isFinite(n) && n > 0 && !byNum.has(n)) {
      byNum.set(n, ep);
    }
  }
  for (const raw of Array.isArray(extraNumbers) ? extraNumbers : []) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0 && !byNum.has(n)) {
      byNum.set(n, { number: n, externalOnly: true });
    }
  }
  return [...byNum.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, val]) => val);
}export interface ParsedSubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
  isRtl: boolean;
}

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

export function containsArabicText(text: string | null | undefined): boolean {
  return ARABIC_CHAR_RE.test(String(text || ''));
}

export function shouldAutoActivateSubtitles(selectedAudio: string | null | undefined): boolean {
  const a = String(selectedAudio || 'auto').trim().toLowerCase();
  return a === 'jp-sub' || a === 'auto' || a === '';
}

export function isHevcOrIncompatibleCodec(hint: string | null | undefined): boolean {
  return /(?:^|[^a-z0-9])(hevc|h\.?265|x265|hvc1|hev1|10-?bit|hi10p?)(?:[^a-z0-9]|$)/i.test(String(hint || ''));
}

function parseVttTimestampToSec(raw: string): number {
  const clean = String(raw || '').trim().replace(',', '.').split(/\s+/)[0];
  const parts = clean.split(':');
  if (parts.length === 3) {
    return (
      (parseInt(parts[0], 10) || 0) * 3600 +
      (parseInt(parts[1], 10) || 0) * 60 +
      (parseFloat(parts[2]) || 0)
    );
  }
  if (parts.length === 2) {
    return (parseInt(parts[0], 10) || 0) * 60 + (parseFloat(parts[1]) || 0);
  }
  return parseFloat(clean) || 0;
}

export function parseWebVttCues(rawVttOrSrt: string, offsetSec = 0): ParsedSubtitleCue[] {
  const vtt = srtToVtt(rawVttOrSrt);
  const blocks = vtt.replace(/\r\n/g, '\n').split(/\n{2,}/);
  const cues: ParsedSubtitleCue[] = [];
  const delta = Number(offsetSec) || 0;

  for (const blk of blocks) {
    const lines = blk
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim() !== '');
    if (!lines.length) continue;
    if (/^WEBVTT/i.test(lines[0]) || /^NOTE/i.test(lines[0]) || /^STYLE/i.test(lines[0])) continue;

    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx === -1) continue;
    const arrowLine = lines[arrowIdx];
    const [startRaw, endRest] = arrowLine.split('-->');
    if (!startRaw || !endRest) continue;

    const startSec = Math.max(0, parseVttTimestampToSec(startRaw) + delta);
    const endSec = Math.max(0, parseVttTimestampToSec(endRest) + delta);
    if (endSec <= startSec) continue;

    const bodyLines = lines
      .slice(arrowIdx + 1)
      .map((l) =>
        l
          .replace(/\{\\[^}]*\}/g, '') // strip ASS/SSA inline style tags {\an8}
          .replace(/<\/?(?:b|i|u|c|v|font|ruby|rt|span)[^>]*>/gi, '')
          .trim()
      )
      .filter(Boolean);
    if (!bodyLines.length) continue;

    const text = bodyLines.join('\n');
    cues.push({
      startSec,
      endSec,
      text,
      isRtl: containsArabicText(text),
    });
  }
  return cues;
}


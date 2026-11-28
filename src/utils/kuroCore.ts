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
  const timeoutMs = options.timeoutMs || 7000;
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

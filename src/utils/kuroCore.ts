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

/**
 * Unified Web-Standard Streaming, Extractor, Subtitle & Proxy Engine.
 * Zero Node-only dependencies — runs identically on Cloudflare Workers (`worker.ts`)
 * and Node.js / Express (`server.ts`).
 */

export const UPSTREAM = {
  api: 'https://animeav1.ahmedrangel.com',
  catSite: 'https://animeav1.com',
  proxy: 'https://kuro-proxy.ossoss123w.workers.dev',
  ar1: 'https://ww3.okanime.xyz',
  ar2: 'https://animeblkom.net',
  arWorker: 'https://scaraperdewitanime.ossoss123w.workers.dev',
  a4u: 'https://animee4up.com',
  a4uS2: 'https://4x.xnvnex4.shop',
  hd1: 'https://monoschinos2.com',
  hd1Alt: 'https://monoschinos.st',
  hd2: 'https://tioanime.com',
  hd3: 'https://shahiid-anime.net',
  hd4: 'https://jkanime.net',
  hd5: 'https://www3.animeflv.net',
  meta: 'https://graphql.anilist.co',
  jikan: 'https://api.jikan.moe/v4',
  arm: 'https://arm.haglund.dev',
  subs: 'https://opensubtitles-v3.strem.io',
} as const;

export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

export type AudioLangId = 'jp-sub' | 'es-lat' | 'es-cast' | 'ar';

export interface EmbeddedSubtitleTrack {
  lang: string;
  srclang: string;
  label: string;
  url: string;
}

export interface ResolvedTrack {
  id: string;
  audio: AudioLangId;
  provider: string;
  quality: '1080p' | '720p' | '480p' | 'Auto';
  kind: 'mp4' | 'hls';
  codecHint: 'h264' | 'av1' | 'hevc' | 'unknown';
  streamUrl: string;
  rawUrl: string;
  referer: string;
  isDirect: true;
  cleanRaw?: boolean;
  embeddedSubtitles?: EmbeddedSubtitleTrack[];
  intro?: { start: number; end: number };
  outro?: { start: number; end: number };
}

export interface ProviderDiagnostic {
  provider: string;
  audio: AudioLangId;
  status: 'ok' | 'http_error' | 'timeout' | 'no_match' | 'blocked' | 'codec_rejected' | 'empty';
  httpCode?: number;
  latencyMs: number;
  candidateCount: number;
  directCount: number;
  detail: string;
}

export interface SearchMatchEntry {
  slug: string;
  title: string;
  url: string;
  cover?: string;
}

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const memCache = new Map<string, CacheEntry<unknown>>();

export function getCached<T>(key: string): T | null {
  const hit = memCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    memCache.delete(key);
    return null;
  }
  return hit.data as T;
}

export function setCached<T>(key: string, data: T, ttlMs: number): T {
  if (memCache.size > 450) {
    const firstKey = memCache.keys().next().value;
    if (firstKey) memCache.delete(firstKey);
  }
  memCache.set(key, { expiresAt: Date.now() + ttlMs, data });
  return data;
}

export function jsonResponse(body: unknown, status = 200, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'Access-Control-Allow-Origin': '*',
    },
  });
}

export function isSafeExternalUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function decodeHtmlEntities(str: string): string {
  return String(str || '')
    .replace(/\\u0026/g, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

export function escapeRegex(str: string): string {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function toBase64Url(str: string): string {
  try {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return 'id';
  }
}

export function decodeBase64Utf8(b64: string): string {
  const clean = b64.trim().replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

export function stripVariantSuffix(slug: string): string {
  return String(slug || '')
    .trim()
    .replace(/-(latino|audio-latino|espanol-latino|castellano|sub-espanol|sub)$/i, '');
}

export function normalizeMatchTitle(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(?(sub\s*español|sub\s*espanol|latino|castellano|español|espanol|arabic|مترجم|اون لاين|hd|bd|tv)\)?/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugifyTitle(raw: string): string {
  return normalizeMatchTitle(raw).replace(/\s+/g, '-');
}

export function buildMediaProxyPath(targetUrl: string, referer = ''): string {
  const params = new URLSearchParams();
  params.set('url', targetUrl);
  if (referer) params.set('ref', referer);
  return `/api/proxy/media?${params.toString()}`;
}

const SEQUEL_TOKENS = new Set([
  'boruto', 'shippuden', 'shippuuden', 'movie', 'ova', 'special', 'recap',
  'alternative', 'alicization', 'underworld', 'progressive', 'extra',
  'ii', 'iii', 'iv', 'v', '2', '3', '4', '5', '2nd', '3rd', '4th',
  'season', 'part', 'final', 'last', 'brotherhood', 'memorial', 'edition',
]);

export function pickBestTitleMatch(
  entries: SearchMatchEntry[],
  candidateTitles: string | string[]
): SearchMatchEntry | null {
  if (!entries.length) return null;
  const queries = Array.isArray(candidateTitles) ? candidateTitles : [candidateTitles];
  let globalBest: SearchMatchEntry | null = null;
  let globalScore = -1;

  for (const rawTarget of queries) {
    const target = normalizeMatchTitle(rawTarget);
    if (!target) continue;
    const targetTokens = target.split(' ').filter(Boolean);
    const targetSet = new Set(targetTokens);

    for (const entry of entries) {
      const cTitle = normalizeMatchTitle(entry.title || '');
      const cSlug = normalizeMatchTitle((entry.slug || '').replace(/-/g, ' '));
      const cand = cTitle || cSlug;
      if (!cand) continue;
      if (cTitle === target || cSlug === target) return entry;

      const cSet = new Set(cand.split(' ').filter(Boolean));
      let overlap = 0;
      for (const t of targetSet) if (cSet.has(t)) overlap++;
      if (overlap === 0) continue;

      const union = new Set([...targetSet, ...cSet]).size;
      let score =
        (overlap / Math.max(1, targetSet.size)) * 0.65 +
        (overlap / Math.max(1, union)) * 0.35;

      let mismatch = false;
      for (const ct of cSet) {
        if (SEQUEL_TOKENS.has(ct) && !targetSet.has(ct)) {
          mismatch = true;
          break;
        }
      }
      if (!mismatch) {
        for (const tt of targetSet) {
          if (SEQUEL_TOKENS.has(tt) && !cSet.has(tt)) {
            mismatch = true;
            break;
          }
        }
      }
      if (mismatch) score -= 0.45;

      if (score > globalScore && score >= 0.52) {
        globalScore = score;
        globalBest = entry;
      }
    }
  }
  return globalBest;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 7500
): Promise<Response> {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: 'follow' });
  } finally {
    clearTimeout(tid);
  }
}

async function fetchTextWithMeta(
  targetUrl: string,
  extraHeaders: Record<string, string> = {},
  timeoutMs = 6500
): Promise<{ ok: boolean; status: number; text: string; finalUrl: string; error?: string }> {
  const safe = isSafeExternalUrl(targetUrl);
  if (!safe) return { ok: false, status: 400, text: '', finalUrl: '', error: 'URL no permitida' };

  const reqHeaders = {
    'User-Agent': BROWSER_UA,
    Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
    ...extraHeaders,
  };

  let lastStatus = 0;
  let lastErr = '';
  let skipProxyRetry = false;

  try {
    const res = await fetchWithTimeout(safe, { headers: reqHeaders }, timeoutMs);
    lastStatus = res.status;
    if (res.ok) {
      const text = await res.text();
      const head = text.slice(0, 1600);
      if (text && !/Just a moment\.\.\.|cf-browser-verification|Attention Required! \| Cloudflare|title>DDoS-Guard<\/title>/i.test(head)) {
        return { ok: true, status: res.status, text, finalUrl: res.url || safe };
      }
      lastErr = /DDoS-Guard/i.test(head) ? 'DDoS-Guard anti-bot' : 'Cloudflare anti-bot';
      skipProxyRetry = true;
    } else {
      lastErr = `HTTP ${res.status}`;
      // Never burn extra timeout retrying dead origins, SSL errors, or 404s through kuro-proxy
      if (res.status === 404 || res.status === 410 || res.status === 522 || res.status === 525 || res.status === 526) {
        skipProxyRetry = true;
      } else if (res.status === 403) {
        const body = await res.text().catch(() => '');
        const head = body.slice(0, 1400);
        if (/DDoS-Guard/i.test(head)) {
          lastErr = 'HTTP 403 DDoS-Guard';
          skipProxyRetry = true;
        } else if (/Just a moment\.\.\.|cf-browser-verification|Attention Required!/i.test(head)) {
          lastErr = 'HTTP 403 Cloudflare';
          skipProxyRetry = true;
        }
      }
    }
  } catch (err) {
    lastErr = (err as Error)?.name === 'AbortError' ? 'timeout' : (err as Error)?.message || 'network';
    if (lastErr === 'timeout') skipProxyRetry = true;
  }

  if (skipProxyRetry) {
    return { ok: false, status: lastStatus, text: '', finalUrl: safe, error: lastErr };
  }

  // Fallback via kuro-proxy only for transient/CORS/403 non-challenge errors
  try {
    const proxyRes = await fetchWithTimeout(
      `${UPSTREAM.proxy}/?url=${encodeURIComponent(safe)}`,
      { headers: { 'User-Agent': BROWSER_UA, Accept: '*/*' } },
      Math.min(timeoutMs, 4500)
    );
    const proxyTxt = await proxyRes.text();
    if (proxyRes.ok && proxyTxt && !/Just a moment\.\.\.|cf-browser-verification|title>DDoS-Guard<\/title>/i.test(proxyTxt.slice(0, 1400))) {
      return { ok: true, status: proxyRes.status, text: proxyTxt, finalUrl: safe };
    }
    return { ok: false, status: proxyRes.status || lastStatus, text: '', finalUrl: safe, error: lastErr || `HTTP ${proxyRes.status}` };
  } catch (err) {
    return {
      ok: false,
      status: lastStatus,
      text: '',
      finalUrl: safe,
      error: lastErr || ((err as Error)?.name === 'AbortError' ? 'timeout' : 'proxy_error'),
    };
  }
}

export async function fetchTextUpstream(
  targetUrl: string,
  extraHeaders: Record<string, string> = {},
  timeoutMs = 7000
): Promise<string> {
  const res = await fetchTextWithMeta(targetUrl, extraHeaders, timeoutMs);
  if (!res.ok) throw new Error(res.error || `HTTP ${res.status || 502}`);
  return res.text;
}

export async function fetchJsonUpstream<T = unknown>(
  targetUrl: string,
  init: RequestInit = {},
  timeoutMs = 6500
): Promise<T> {
  const safe = isSafeExternalUrl(targetUrl);
  if (!safe) throw new Error('URL de API no válida');

  const method = (init.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'User-Agent': BROWSER_UA,
    Accept: 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };

  const tryParse = async (url: string, opts: RequestInit): Promise<T> => {
    const res = await fetchWithTimeout(url, opts, timeoutMs);
    const ct = res.headers.get('content-type') || '';
    const txt = await res.text();
    if (!res.ok) {
      if (ct.includes('application/json')) {
        try {
          const j = JSON.parse(txt) as { message?: string };
          const err = new Error(j.message || `HTTP ${res.status}`) as Error & {
            status?: number;
            isApiJson?: boolean;
          };
          err.status = res.status;
          err.isApiJson = true;
          throw err;
        } catch (e) {
          throw e;
        }
      }
      throw new Error(`HTTP ${res.status}`);
    }
    return JSON.parse(txt) as T;
  };

  try {
    return await tryParse(safe, { ...init, headers });
  } catch (directErr) {
    const e = directErr as { status?: number; isApiJson?: boolean };
    if (e?.isApiJson && e.status === 404) throw directErr;
    if (method === 'GET') {
      return await tryParse(`${UPSTREAM.proxy}/?url=${encodeURIComponent(safe)}`, {
        method: 'GET',
        headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      });
    }
    throw directErr;
  }
}

/* ============================================================================
   METADATOS GLOBALES, ALIAS E IDs (ANILIST + JIKAN) PARA SERIES, PELÍCULAS Y OVAS
   ============================================================================ */

export interface GlobalAnimeContext {
  cleanSlug: string;
  cleanTitle: string;
  format: 'TV' | 'MOVIE' | 'OVA' | 'SPECIAL' | 'ONA' | 'UNKNOWN';
  malId: number | null;
  anilistId: number | null;
  aliases: string[];
  slugAliases: string[];
}

export function buildAliasVariants(titles: string[], baseSlug: string): { aliases: string[]; slugAliases: string[] } {
  const aliasSet = new Set<string>();
  const slugSet = new Set<string>();

  const pushTitle = (raw: string | null | undefined) => {
    const t = String(raw || '')
      .replace(/\(?(sub\s*español|sub\s*espanol|latino|castellano|español|arabic|tv)\)?/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!t || t.length < 2) return;
    aliasSet.add(t);
    // Add stripped subtitle after ":" or " - " for cleaner cross-site matching
    const colonCut = t.split(':')[0]?.trim();
    if (colonCut && colonCut.length >= 3) aliasSet.add(colonCut);
    const dashCut = t.split(' - ')[0]?.trim();
    if (dashCut && dashCut.length >= 3) aliasSet.add(dashCut);
    const s = slugifyTitle(t);
    if (s) slugSet.add(s);
  };

  if (baseSlug) {
    const clean = stripVariantSuffix(baseSlug);
    slugSet.add(clean);
    pushTitle(clean.replace(/-/g, ' '));
  }
  for (const t of titles) pushTitle(t);

  return {
    aliases: [...aliasSet].slice(0, 10),
    slugAliases: [...slugSet].slice(0, 10),
  };
}

export function buildMetaSearchFallbacks(rawTitle: string): string[] {
  const base = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!base) return [];
  const out: string[] = [];
  const push = (q: string) => {
    const clean = q.replace(/[:–—]+/g, ' ').replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean.length >= 3 && clean.toLowerCase() !== base.toLowerCase() && !out.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      out.push(clean);
    }
  };
  const normShippuden = base.replace(/\bshippuuden\b/gi, 'Shippuden');
  const withoutMovieNum = normShippuden.replace(/\b(?:movie|film|pel[ií]cula)\s*\d+\b/gi, '');
  push(withoutMovieNum);
  push(normShippuden);
  const subParts = normShippuden.split(/\s*(?:-|–|—|:)\s*/).map((s) => s.trim()).filter(Boolean);
  if (subParts.length > 1) {
    const tail = subParts[subParts.length - 1];
    if (tail.length >= 4 && !/^\d+$/.test(tail)) push(tail);
  }
  return out.slice(0, 3);
}

let anilistCooldownUntil = 0;

async function resolveGlobalAnimeContext(
  slug: string,
  titleHint: string,
  malIdHint?: number | null
): Promise<GlobalAnimeContext> {
  const cleanSlug = stripVariantSuffix(slug);
  const cleanTitle = String(titleHint || cleanSlug.replace(/-/g, ' '))
    .replace(/\(?(sub\s*español|latino|castellano|español)\)?/gi, '')
    .trim();

  const validHintMal = Number.isFinite(Number(malIdHint)) && Number(malIdHint) > 0 ? Math.floor(Number(malIdHint)) : null;
  const cacheKey = `global-ctx:v3:${cleanSlug}:${cleanTitle.toLowerCase()}:${validHintMal || 0}`;
  const cached = getCached<GlobalAnimeContext>(cacheKey);
  if (cached && (cached.malId || !validHintMal)) return cached;

  const collectedTitles: string[] = [cleanTitle];
  let format: GlobalAnimeContext['format'] = 'UNKNOWN';
  let malId: number | null = validHintMal;
  let anilistId: number | null = null;

  const shortTitle = cleanTitle.split(/[:–—]| - /)[0]?.trim() || cleanTitle;
  type AniListMediaShape = {
    id?: number;
    idMal?: number;
    format?: string;
    title?: { romaji?: string; english?: string; native?: string };
    synonyms?: string[];
  };
  let alRateLimited = Date.now() < anilistCooldownUntil;
  const queryAniList = async (search: string): Promise<AniListMediaShape | null> => {
    if (Date.now() < anilistCooldownUntil) {
      alRateLimited = true;
      return null;
    }
    try {
      const r = await fetchWithTimeout(
        UPSTREAM.meta,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': BROWSER_UA },
          body: JSON.stringify({
            query:
              'query($s:String){Media(search:$s,type:ANIME){id idMal format title{romaji english native} synonyms}}',
            variables: { s: search },
          }),
        },
        3200
      );
      if (r.status === 429) {
        anilistCooldownUntil = Date.now() + 25_000;
        alRateLimited = true;
        return null;
      }
      if (!r.ok) return null;
      const json = (await r.json()) as { data?: { Media?: AniListMediaShape } };
      return json?.data?.Media || null;
    } catch {
      return null;
    }
  };

  let alMedia = await queryAniList(cleanTitle || cleanSlug.replace(/-/g, ' '));
  const fallbackQueries = buildMetaSearchFallbacks(cleanTitle);
  if (!alMedia && !alRateLimited && fallbackQueries.length) {
    for (const fq of fallbackQueries.slice(0, 2)) {
      alMedia = await queryAniList(fq);
      if (alMedia || alRateLimited) break;
    }
  }

  // Fast Kitsu + Mappings fallback when AniList fails or hits 429 rate-limit
  const resolveViaKitsu = async (queries: string[]): Promise<boolean> => {
    for (const q of queries) {
      if (!q) continue;
      try {
        const res = await fetchWithTimeout(
          `https://kitsu.io/api/edge/anime?filter[text]=${encodeURIComponent(q)}&include=mappings&page[limit]=3`,
          { headers: { Accept: 'application/vnd.api+json', 'User-Agent': BROWSER_UA } },
          3200
        );
        if (!res.ok) continue;
        const json = (await res.json()) as {
          data?: Array<{
            id?: string;
            attributes?: {
              canonicalTitle?: string;
              subtype?: string;
              titles?: Record<string, string>;
              abbreviatedTitles?: string[];
            };
          }>;
          included?: Array<{
            type?: string;
            attributes?: { externalSite?: string; externalId?: string };
          }>;
        };
        const first = json?.data?.[0];
        if (!first) continue;
        const attr = first.attributes;
        if (attr?.canonicalTitle) collectedTitles.push(attr.canonicalTitle);
        if (attr?.titles?.en) collectedTitles.push(attr.titles.en);
        if (attr?.titles?.en_jp) collectedTitles.push(attr.titles.en_jp);
        for (const ab of attr?.abbreviatedTitles || []) collectedTitles.push(ab);
        const sub = String(attr?.subtype || '').toUpperCase();
        if (format === 'UNKNOWN' && (sub === 'TV' || sub === 'MOVIE' || sub === 'OVA' || sub === 'SPECIAL' || sub === 'ONA')) {
          format = sub;
        }
        for (const inc of json.included || []) {
          if (inc?.type !== 'mappings') continue;
          const site = inc.attributes?.externalSite || '';
          const extId = parseInt(String(inc.attributes?.externalId || ''), 10);
          if (!Number.isFinite(extId) || extId <= 0) continue;
          if (!malId && site === 'myanimelist/anime') malId = extId;
          if (!anilistId && site === 'anilist/anime') anilistId = extId;
        }
        if ((!malId || !anilistId) && first.id) {
          const arm = await fetchJsonUpstream<{ myanimelist?: number; anilist?: number }>(
            `https://arm.haglund.dev/api/v2/ids?source=kitsu&id=${encodeURIComponent(first.id)}`,
            {},
            2200
          ).catch(() => null);
          if (!malId && arm?.myanimelist) malId = arm.myanimelist;
          if (!anilistId && arm?.anilist) anilistId = arm.anilist;
        }
        if (malId || anilistId) return true;
      } catch {
        continue;
      }
    }
    return false;
  };

  if (alMedia) {
    if (alMedia.id) anilistId = alMedia.id;
    if (alMedia.idMal) malId = alMedia.idMal;
    if (alMedia.format === 'TV' || alMedia.format === 'MOVIE' || alMedia.format === 'OVA' || alMedia.format === 'SPECIAL' || alMedia.format === 'ONA') {
      format = alMedia.format;
    }
    if (alMedia.title?.english) collectedTitles.push(alMedia.title.english);
    if (alMedia.title?.romaji) collectedTitles.push(alMedia.title.romaji);
    for (const syn of alMedia.synonyms || []) {
      if (syn && !/[\u3040-\u30ff\u4e00-\u9faf\u0600-\u06ff]/.test(syn)) collectedTitles.push(syn);
    }
  } else {
    const kitsuQueries = [...new Set([fallbackQueries[0] || '', cleanTitle, shortTitle].filter(Boolean))];
    const kitsuMatched = await resolveViaKitsu(kitsuQueries);
    if (!kitsuMatched) {
      const jikanQuery = fallbackQueries[0] || shortTitle;
      const jikanResult = await fetchJsonUpstream<{
        data?: Array<{
          mal_id?: number;
          type?: string;
          title?: string;
          title_english?: string;
          title_synonyms?: string[];
        }>;
      }>(`${UPSTREAM.jikan}/anime?q=${encodeURIComponent(jikanQuery)}&limit=2`, {}, 1800).catch(() => null);
      const jFirst = jikanResult?.data?.[0];
      if (jFirst) {
        if (!malId && jFirst.mal_id) malId = jFirst.mal_id;
        if (format === 'UNKNOWN' && jFirst.type) {
          const jt = jFirst.type.toUpperCase();
          if (jt === 'MOVIE' || jt === 'OVA' || jt === 'SPECIAL' || jt === 'ONA' || jt === 'TV') {
            format = jt;
          }
        }
        if (jFirst.title) collectedTitles.push(jFirst.title);
        if (jFirst.title_english) collectedTitles.push(jFirst.title_english);
        for (const syn of jFirst.title_synonyms || []) collectedTitles.push(syn);
      }
    }
  }

  const { aliases, slugAliases } = buildAliasVariants(collectedTitles, cleanSlug);
  const ctx: GlobalAnimeContext = {
    cleanSlug,
    cleanTitle,
    format,
    malId,
    anilistId,
    aliases,
    slugAliases,
  };
  // Never long-cache null malId (AniList/Kitsu can transiently rate-limit Cloudflare Workers IPs)
  const ttlMs = malId ? 20 * 60 * 1000 : 30 * 1000;
  return setCached(cacheKey, ctx, ttlMs);
}

/* ============================================================================
   CODECS, FILTRO H.264/AAC, UNPACKERS Y EXTRACTORES DE STREAM DIRECTO
   ============================================================================ */

export function isHevcOrUnsupportedCodecHint(text: string): boolean {
  const s = String(text || '').toLowerCase();
  return /(?:^|[^a-z0-9])(hevc|h\.?265|x265|hvc1|hev1|10-?bit|hi10p?)(?:[^a-z0-9]|$)/i.test(s);
}

export function inferCodecHint(text: string): 'h264' | 'av1' | 'hevc' | 'unknown' {
  const s = String(text || '').toLowerCase();
  if (isHevcOrUnsupportedCodecHint(s)) return 'hevc';
  if (/(?:^|[^a-z0-9])(av01|av1c|av1)(?:[^a-z0-9]|$)/i.test(s)) return 'av1';
  if (/(?:^|[^a-z0-9])(avc1|avc3|avcc|h\.?264|x264|h264)(?:[^a-z0-9]|$)/i.test(s)) return 'h264';
  return 'unknown';
}

export function detectCodecFromBinaryBytes(bytes: Uint8Array): 'h264' | 'av1' | 'hevc' | 'unknown' {
  if (!bytes || bytes.length < 16) return 'unknown';
  const ascii = new TextDecoder('latin1').decode(bytes);
  if (ascii.includes('hvc1') || ascii.includes('hev1') || ascii.includes('hvcC')) return 'hevc';
  if (ascii.includes('avc1') || ascii.includes('avc3') || ascii.includes('avcC')) return 'h264';
  if (ascii.includes('av01') || ascii.includes('av1C')) return 'av1';
  return 'unknown';
}

async function probeStreamCodec(track: ResolvedTrack): Promise<'h264' | 'av1' | 'hevc' | 'unknown' | 'dead'> {
  if (track.codecHint === 'hevc') return 'hevc';
  const reqHeaders: Record<string, string> = {
    'User-Agent': BROWSER_UA,
    Referer: track.referer || new URL(track.rawUrl).origin + '/',
    Accept: '*/*',
  };

  try {
    if (track.kind === 'mp4') {
      const rangeEnd = track.codecHint === 'h264' ? 1023 : 65535;
      const res = await fetchWithTimeout(track.rawUrl, { headers: { ...reqHeaders, Range: `bytes=0-${rangeEnd}` } }, 2800);
      if (!res.ok && res.status !== 206) {
        res.body?.cancel?.().catch(() => {});
        if (res.status === 400 || res.status === 403 || res.status === 404 || res.status === 410 || res.status === 416 || res.status >= 500) {
          return 'dead';
        }
        return track.codecHint;
      }
      if (track.codecHint === 'h264') {
        res.body?.cancel?.().catch(() => {});
        return 'h264';
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      const detected = detectCodecFromBinaryBytes(buf);
      return detected !== 'unknown' ? detected : track.codecHint;
    }

    // HLS: inspect playlist CODECS="..." or #EXT-X-MAP init segment AND confirm first segment is reachable
    const res = await fetchWithTimeout(track.rawUrl, { headers: reqHeaders }, 2800);
    if (!res.ok) {
      res.body?.cancel?.().catch(() => {});
      if (res.status === 400 || res.status === 403 || res.status === 404 || res.status === 410 || res.status >= 500) {
        return 'dead';
      }
      return track.codecHint;
    }
    const baseUrl = res.url || track.rawUrl;
    const text = await res.text();
    if (!text.includes('#EXTM3U')) return 'dead';

    let detected: 'h264' | 'av1' | 'hevc' | 'unknown' = track.codecHint;
    const codecMatches = [...text.matchAll(/CODECS=["']([^"']+)["']/gi)].map((m) => m[1]);
    if (codecMatches.length) {
      if (codecMatches.some((c) => /avc1|avc3/i.test(c))) detected = 'h264';
      else if (codecMatches.some((c) => /av01/i.test(c))) detected = 'av1';
      else if (codecMatches.every((c) => /hvc1|hev1/i.test(c))) return 'hevc';
    }

    const mapM = text.match(/#EXT-X-MAP:URI=["']([^"']+)["']/i);
    if (mapM?.[1]) {
      const initUrl = new URL(mapM[1], baseUrl).toString();
      const ir = await fetchWithTimeout(initUrl, { headers: reqHeaders }, 2500);
      if (!ir.ok) return 'dead';
      if (detected === 'unknown' || detected === 'av1') {
        const ib = new Uint8Array(await ir.arrayBuffer());
        const binCodec = detectCodecFromBinaryBytes(ib);
        if (binCodec !== 'unknown') detected = binCodec;
      }
      return detected;
    }

    // Master playlist without #EXT-X-MAP: follow first non-HEVC sub-playlist and verify its first segment!
    const firstUri = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#'));
    if (firstUri) {
      const nextUrl = new URL(firstUri, baseUrl).toString();
      const nextRes = await fetchWithTimeout(nextUrl, { headers: { ...reqHeaders, Range: 'bytes=0-1023' } }, 2400).catch(() => null);
      if (!nextRes) return 'dead';
      if (!nextRes.ok && nextRes.status !== 206) {
        if (nextRes.status >= 500 || nextRes.status === 404) return 'dead';
      } else if (/\.m3u8(\?|#|$)/i.test(nextUrl) || /mpegurl/i.test(nextRes.headers.get('content-type') || '')) {
        const subTxt = await fetchWithTimeout(nextUrl, { headers: reqHeaders }, 2400)
          .then((r) => (r.ok ? r.text() : ''))
          .catch(() => '');
        const firstSeg = subTxt
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find((l) => l && !l.startsWith('#'));
        if (firstSeg) {
          const segUrl = new URL(firstSeg, nextUrl).toString();
          const segOk = await fetchWithTimeout(segUrl, { headers: { ...reqHeaders, Range: 'bytes=0-255' } }, 2400)
            .then((r) => r.ok || r.status === 206)
            .catch(() => false);
          if (!segOk) return 'dead';
        }
      }
    }
    return detected;
  } catch {
    return track.codecHint;
  }
}

export function isDecoyVideoUrl(url: string): boolean {
  return /test-videos\.co\.uk|Big_Buck_Bunny|commondatastorage\.googleapis\.com\/gtv-videos|sample-videos\.com|blank\.mp4|novideo\.mp4/i.test(
    String(url || '')
  );
}

export function isDirectMediaUrl(rawUrl: string): boolean {
  const safe = isSafeExternalUrl(rawUrl);
  if (!safe || isDecoyVideoUrl(safe)) return false;
  try {
    const parsed = new URL(safe);
    const pathname = parsed.pathname.toLowerCase();
    if (/\.(mp4|m3u8|webm|ogg)(\?|#|$)/i.test(pathname)) return true;
    if (/\.m3u8(\?|$)/i.test(parsed.pathname + parsed.search)) return true;
    if (parsed.hostname.includes('zilla-networks.com') && pathname.startsWith('/m3u8/')) return true;
    return false;
  } catch {
    return false;
  }
}

export function inferQuality(labelOrUrl: string): '1080p' | '720p' | '480p' | 'Auto' {
  const s = labelOrUrl.toLowerCase();
  if (s.includes('1080') || s.includes('fhd') || s.includes('full')) return '1080p';
  if (s.includes('480') || /\bsd\b/i.test(s) || s.includes('360')) return '480p';
  if (s.includes('720') || /\bhd\b/i.test(s)) return '720p';
  if (s.includes('.m3u8') || s.includes('/m3u8/')) return 'Auto';
  return '720p';
}

export function isBlockedEmbedHost(url: string): boolean {
  // NOTE: zilla-networks.com is NO LONGER blocked — we resolve /play/<id> -> /m3u8/<id> cleanly!
  return /hqq\.tv|waaw\.|netu\.|embedgram|doubleclick|googlesyndication|adsterra|mega\.nz|1fichier\.com|mediafire\.com|rapidgator|mixdrop\.|streamtape\.|upstream\.to|pixeldrain\.com\/u\/|buzzheavier/i.test(
    url
  );
}

export function isNonPlayableFileHost(url: string): boolean {
  return /mega\.nz|1fichier\.com|mediafire\.com|pixeldrain\.com\/u\/|buzzheavier|embed-undef|\/undef$/i.test(url);
}

function unpackDeanEdwards(packedHtml: string): string {
  const m = packedHtml.match(
    /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([\s\S]*?)',\s*(\d+),\s*(\d+),\s*'([^']*)'\.split\('\|'\)/
  );
  if (!m) return '';
  try {
    let p = m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
    const a = parseInt(m[2], 10);
    let c = parseInt(m[3], 10);
    const k = m[4].split('|');
    const encodeBase = (num: number): string => {
      const first = num < a ? '' : encodeBase(Math.floor(num / a));
      const rem = num % a;
      return first + (rem > 35 ? String.fromCharCode(rem + 29) : rem.toString(36));
    };
    while (c--) {
      if (k[c]) {
        p = p.replace(new RegExp(`\\b${encodeBase(c)}\\b`, 'g'), k[c]);
      }
    }
    return p;
  } catch {
    return '';
  }
}

function decodeVoeJsonPayload(html: string): Array<{ url: string; quality: string }> {
  const out: Array<{ url: string; quality: string }> = [];
  const matches = [...String(html || '').matchAll(/<script\b[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const m of matches) {
    try {
      const arr = JSON.parse(m[1].trim());
      if (!Array.isArray(arr) || typeof arr[0] !== 'string' || arr[0].length < 40) continue;
      const rot13 = (s: string) =>
        s.replace(/[a-zA-Z]/g, (c) => {
          const base = c <= 'Z' ? 90 : 122;
          const next = c.charCodeAt(0) + 13;
          return String.fromCharCode(base >= next ? next : next - 26);
        });
      let s = rot13(arr[0]);
      for (const pat of ['@$', '^^', '~@', '%?', '*~', '!!', '#&']) {
        s = s.split(pat).join('_');
      }
      s = s.replace(/_/g, '');
      const b1 = decodeBase64Utf8(s);
      const shifted = [...b1].map((ch) => String.fromCharCode(ch.charCodeAt(0) - 3)).join('');
      const rev = [...shifted].reverse().join('');
      const b2 = decodeBase64Utf8(rev);
      const obj = JSON.parse(b2) as {
        source?: string;
        direct_access_url?: string;
        fallback?: Array<{ file?: string; url?: string; label?: string }>;
      };
      if (obj.source && isSafeExternalUrl(obj.source)) {
        out.push({ url: obj.source, quality: 'Auto' });
      }
      if (obj.direct_access_url && isSafeExternalUrl(obj.direct_access_url)) {
        out.push({ url: obj.direct_access_url, quality: '720p' });
      }
      for (const fb of obj.fallback || []) {
        const u = fb?.file || fb?.url || '';
        if (u && isSafeExternalUrl(u)) out.push({ url: u, quality: fb?.label || '720p' });
      }
      if (out.length) break;
    } catch {
      // ignore non-cipher json tags
    }
  }
  return out;
}

export async function extractDirectStreamsFromEmbed(
  embedUrl: string,
  providerLabel: string,
  audio: AudioLangId
): Promise<ResolvedTrack[]> {
  const safeUrl = isSafeExternalUrl(embedUrl);
  if (!safeUrl || isNonPlayableFileHost(safeUrl) || isBlockedEmbedHost(safeUrl)) return [];

  // 0) Direct .mp4 / .m3u8 URL
  if (isDirectMediaUrl(safeUrl)) {
    if (isHevcOrUnsupportedCodecHint(safeUrl)) return [];
    const kind = /\.m3u8(\?|#|$)/i.test(safeUrl) || /\/m3u8\//i.test(safeUrl) ? 'hls' : 'mp4';
    const ref = new URL(safeUrl).origin + '/';
    return [
      {
        id: `direct-${toBase64Url(safeUrl).slice(0, 14)}`,
        audio,
        provider: providerLabel,
        quality: inferQuality(`${providerLabel} ${safeUrl}`),
        kind,
        codecHint: inferCodecHint(safeUrl),
        streamUrl: buildMediaProxyPath(safeUrl, ref),
        rawUrl: safeUrl,
        referer: ref,
        isDirect: true,
      },
    ];
  }

  // 1) player.zilla-networks.com/play/<id> -> https://player.zilla-networks.com/m3u8/<id>
  const zillaMatch = safeUrl.match(/^https?:\/\/player\.zilla-networks\.com\/(?:play|e|embed)\/([a-zA-Z0-9_-]+)/i);
  if (zillaMatch?.[1]) {
    const m3u8Url = `https://player.zilla-networks.com/m3u8/${zillaMatch[1]}`;
    const playRef = `https://player.zilla-networks.com/play/${zillaMatch[1]}`;
    try {
      const checkRes = await fetchWithTimeout(
        m3u8Url,
        {
          headers: {
            'User-Agent': BROWSER_UA,
            Referer: playRef,
            Origin: 'https://player.zilla-networks.com',
            Accept: '*/*',
          },
        },
        5500
      );
      if (checkRes.ok) {
        const txt = await checkRes.text();
        if (txt.includes('#EXTM3U')) {
          return [
            {
              id: `zilla-${zillaMatch[1].slice(0, 12)}`,
              audio,
              provider: providerLabel || 'HLS',
              quality: '1080p',
              kind: 'hls',
              codecHint: 'av1',
              streamUrl: buildMediaProxyPath(m3u8Url, playRef),
              rawUrl: m3u8Url,
              referer: playRef,
              isDirect: true,
            },
          ];
        }
      }
    } catch {
      // fall through
    }
    return [];
  }

  let targetPageUrl = safeUrl;
  const origin = new URL(targetPageUrl).origin + '/';
  let htmlRes = await fetchTextWithMeta(targetPageUrl, { Referer: origin }, 6500);
  if (!htmlRes.ok || !htmlRes.text) return [];
  let html = htmlRes.text;

  // Follow VOE / embed 1-hop JS redirect (`window.location.href = '...'`)
  if (/voe\.|redirecting\.\.\./i.test(`${targetPageUrl} ${html.slice(0, 600)}`)) {
    const redirM = html.match(/window\.location\.href\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
    if (redirM?.[1]) {
      const safeRedir = isSafeExternalUrl(redirM[1]);
      if (safeRedir) {
        targetPageUrl = safeRedir;
        const r2 = await fetchTextWithMeta(safeRedir, { Referer: targetPageUrl }, 6500);
        if (r2.ok && r2.text) html = r2.text;
      }
    }
  }

  const unpacked = unpackDeanEdwards(html);
  const searchCorpus = unpacked ? `${html}\n${unpacked}` : html;
  const results: ResolvedTrack[] = [];
  const seen = new Set<string>();

  const detectDubAudioFromTitle = (rawTitle: string): AudioLangId | null => {
    const t = decodeHtmlEntities(rawTitle || '').toLowerCase();
    if (!t) return null;
    if (/(?:^|[_\-\s(\[])(?:cast|castellano|esp_cast|es-cast)(?:$|[_\-\s.)\]])|espa[ñn]ol\s*(?:de\s*)?espa[ñn]a/i.test(t)) {
      return 'es-cast';
    }
    if (/(?:^|[_\-\s(\[])(?:lat|latino|esp_lat|es-lat|dub|doblado)(?:$|[_\-\s.)\]])|espa[ñn]ol\s*latino/i.test(t)) {
      return 'es-lat';
    }
    return null;
  };
  const pageTitleText = [
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '',
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] || '',
  ].join(' ');
  const detectedEmbedAudio = audio === 'jp-sub' ? detectDubAudioFromTitle(pageTitleText) : null;
  const effectiveAudio: AudioLangId = detectedEmbedAudio || audio;

  const pushStream = (
    rawCandidate: string,
    qHint = '',
    refOverride = '',
    codecOverride?: ResolvedTrack['codecHint'],
    audioOverride?: AudioLangId
  ) => {
    let clean = decodeHtmlEntities(rawCandidate).replace(/^["']|["']$/g, '').trim();
    if (!clean) return;
    if (clean.startsWith('//')) {
      clean = `https:${clean}`;
    } else if (clean.startsWith('/') && !clean.startsWith('//')) {
      // Resolve relative embed HLS paths (e.g. VidHide hls4: "/stream/.../master.m3u8")
      try {
        clean = new URL(clean, targetPageUrl).toString();
      } catch {
        return;
      }
    }
    const valid = isSafeExternalUrl(clean);
    if (!valid || seen.has(valid) || isDecoyVideoUrl(valid)) return;
    if (/\.jpg|\.jpeg|\.png|\.gif|\.webp|\.svg|\.vtt|\.srt|\.html|\.js|\.css|favicon/i.test(valid)) return;
    if (isHevcOrUnsupportedCodecHint(`${qHint} ${valid}`)) return;
    if (!isDirectMediaUrl(valid)) return;
    seen.add(valid);
    const u = new URL(valid);
    const kind = /\.m3u8(\?|#|$)/i.test(u.pathname + u.search) || /\/m3u8\//i.test(u.pathname) ? 'hls' : 'mp4';
    const ref = refOverride || targetPageUrl;
    results.push({
      id: `ext-${results.length}-${toBase64Url(valid).slice(0, 12)}`,
      audio: audioOverride || effectiveAudio,
      provider: providerLabel,
      quality: inferQuality(`${qHint} ${providerLabel} ${valid}`),
      kind,
      codecHint: codecOverride || inferCodecHint(`${qHint} ${valid}`),
      streamUrl: buildMediaProxyPath(valid, ref),
      rawUrl: valid,
      referer: ref,
      isDirect: true,
    });
  };

  // A) VOE modern JSON cipher
  if (/voe\.|latencywriter|json/i.test(`${targetPageUrl} ${html.slice(0, 1500)}`)) {
    for (const vItem of decodeVoeJsonPayload(html)) {
      pushStream(vItem.url, vItem.quality, new URL(targetPageUrl).origin + '/', 'h264');
    }
  }

  // B) OK.ru data-options metadata JSON
  if (/ok\.ru/i.test(targetPageUrl)) {
    const optMatch = html.match(/data-options="([^"]+)"/i);
    if (optMatch?.[1]) {
      try {
        const attrDecoded = optMatch[1]
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/&#39;/g, "'")
          .replace(/&#x27;/gi, "'")
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>');
        const outer = JSON.parse(attrDecoded) as { flashvars?: { metadata?: string | Record<string, unknown> } };
        const rawMeta = outer?.flashvars?.metadata;
        const meta = (typeof rawMeta === 'string' ? JSON.parse(rawMeta) : rawMeta) as {
          movie?: { title?: string };
          hlsManifestUrl?: string;
          videos?: Array<{ name?: string; url?: string }>;
        } | undefined;
        const okAudioOverride =
          audio === 'jp-sub' && meta?.movie?.title ? detectDubAudioFromTitle(meta.movie.title) || undefined : undefined;
        if (meta?.hlsManifestUrl) pushStream(meta.hlsManifestUrl, 'Auto', 'https://ok.ru/', 'h264', okAudioOverride);
        for (const v of meta?.videos || []) {
          if (!v?.url) continue;
          const mapQ = v.name === 'full' ? '1080p' : v.name === 'hd' ? '720p' : v.name === 'sd' ? '480p' : v.name || '';
          pushStream(v.url, mapQ, 'https://ok.ru/', 'h264', okAudioOverride);
        }
        if (results.length > 0) return results;
      } catch {
        // ignore ok.ru parse failure
      }
    }
  }

  // C) HTML5 <video src="..."> (new MP4Upload vjs10 player!)
  const videoTagRe = /<video\b([^>]+)>/gi;
  let vm: RegExpExecArray | null;
  while ((vm = videoTagRe.exec(searchCorpus)) !== null) {
    const srcM = vm[1].match(/\bsrc=["']([^"']+)["']/i);
    if (srcM?.[1]) pushStream(srcM[1], '720p', new URL(targetPageUrl).origin + '/');
  }

  // D) HTML5 <source src="...mp4" label="1080p">
  const sourceTagRe = /<source\b([^>]+)>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = sourceTagRe.exec(searchCorpus)) !== null) {
    const attrs = sm[1];
    const srcM = attrs.match(/\bsrc=["']([^"']+)["']/i);
    if (!srcM?.[1]) continue;
    const lblM = attrs.match(/\b(?:label|size|res)=["']([^"']+)["']/i);
    pushStream(srcM[1], lblM?.[1] || '', targetPageUrl);
  }

  // D2) VidHide / StreamWish `links = {"hls4":"/stream/.../master.m3u8", ...}` (prioritize hls4 — crisp H.264!)
  const linksObjM = searchCorpus.match(/\blinks\s*=\s*(\{[\s\S]{10,1600}?\})/);
  if (linksObjM?.[1]) {
    try {
      const linksObj = JSON.parse(linksObjM[1]) as Record<string, string>;
      for (const key of ['hls4', 'hls3', 'hls', 'hls2']) {
        const val = linksObj[key];
        if (val && typeof val === 'string') {
          pushStream(val, '720p', new URL(targetPageUrl).origin + '/');
        }
      }
    } catch {
      // fall through to regex patterns
    }
  }

  // E) Sendvid / YourUpload / JWPlayer / VidHide / Filemoon / Voe JS variables (supports relative /stream/... paths)
  const explicitPatterns: RegExp[] = [
    /video_source\s*=\s*["'](https?:\/\/[^"']+)["']/gi,
    /player\.src\(\s*["']((?:https?:\/\/|\/)[^"']+\/[^"']*\.(?:mp4|m3u8)[^"']*)["']\s*\)/gi,
    /player\.src\(\s*\{\s*[^}]*?\bsrc\s*:\s*["']((?:https?:\/\/|\/)[^"']+\/[^"']*\.(?:mp4|m3u8)[^"']*)["']/gi,
    /\b(?:file|src)\s*:\s*["']((?:https?:\/\/|\/)[^"']+\/[^"']*\.(?:mp4|m3u8)[^"']*)["']/gi,
    /["']?(?:hls4|hls3|hls|hls2|file|mp4|url|source)["']?\s*:\s*["']((?:https?:)?\/\/[^"']+\/[^"']*\.(?:m3u8|mp4)[^"']*|\/[^"']+\.(?:m3u8|mp4)[^"']*)["']/gi,
    /sources\s*\[\s*['"]hls['"]\s*\]\s*=\s*["'](https?:\/\/[^"']+)["']/gi,
    /<meta[^>]+property=["']og:video(?::url)?["'][^>]+content=["'](https?:\/\/[^"']+)["']/gi,
  ];
  for (const re of explicitPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(searchCorpus)) !== null) {
      if (m[1]) pushStream(m[1], '', targetPageUrl);
    }
  }

  // F) Voe base64 encoded HLS fallback
  if (/voe\./i.test(targetPageUrl)) {
    const b64M = searchCorpus.match(/['"]hls['"]\s*:\s*['"]([A-Za-z0-9+/=]{24,})['"]/i);
    if (b64M?.[1]) {
      try {
        const decoded = decodeBase64Utf8(b64M[1]);
        if (decoded.startsWith('http')) pushStream(decoded, '1080p', targetPageUrl, 'h264');
      } catch {
        // ignore
      }
    }
  }

  // G) Generic .m3u8/.mp4 sweep requiring slash path
  if (!results.length) {
    const genericRe = /(https?:\/\/[^/\s"'<>\\]+\/[^\s"'<>\\]*?\.(?:m3u8|mp4)(?:\?[^\s"'<>\\]*)?)/gi;
    let gm: RegExpExecArray | null;
    while ((gm = genericRe.exec(searchCorpus)) !== null) {
      pushStream(gm[1], '', targetPageUrl);
    }
  }

  return results;
}

/* ============================================================================
   PARSERS DE PROVEEDORES (TIOANIME, MONOSCHINOS, JKANIME, ANIMEFLV, OKANIME, BLKOM, SHAHIID)
   ============================================================================ */

function parseTioAnimeSearch(html: string): SearchMatchEntry[] {
  const out: SearchMatchEntry[] = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="(\/anime\/([^"#?]+))"[^>]*>([\s\S]{0,600}?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const slug = m[2];
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const titleM = m[3].match(/<h3[^>]*>([^<]+)<\/h3>/i);
    out.push({
      slug,
      title: decodeHtmlEntities(titleM?.[1] || slug.replace(/-/g, ' ')),
      url: `${UPSTREAM.hd2}${m[1]}`,
    });
  }
  return out;
}

function parseTioAnimeVideos(html: string): Array<{ name: string; url: string }> {
  const m = html.match(/var\s+videos\s*=\s*(\[\[[\s\S]*?\]\])\s*;/i);
  if (!m?.[1]) return [];
  try {
    const rows = JSON.parse(m[1]) as unknown[][];
    const out: Array<{ name: string; url: string }> = [];
    for (const row of rows) {
      const name = String(row?.[0] || '').trim();
      const url = isSafeExternalUrl(decodeHtmlEntities(String(row?.[1] || '')));
      if (name && url && !isBlockedEmbedHost(url)) out.push({ name, url });
    }
    return out;
  } catch {
    return [];
  }
}

function parseMonosChinosSearch(html: string): SearchMatchEntry[] {
  const out: SearchMatchEntry[] = [];
  const seen = new Set<string>();
  const re = /href="(https?:\/\/(?:www\.)?monoschinos[^"/]+\/anime\/([^"#?]+))"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const url = m[1];
    const slug = m[2];
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    out.push({
      slug,
      title: decodeHtmlEntities(slug.replace(/-(sub-espanol|latino|castellano)$/i, '').replace(/-/g, ' ')),
      url,
    });
  }
  return out;
}

function parseMonosChinosVideos(html: string): Array<{ name: string; url: string }> {
  const out: Array<{ name: string; url: string }> = [];
  const seen = new Set<string>();
  const re = /data-player="([^"]+)"[^>]*>([^<]+)</gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      let decoded = decodeBase64Utf8(m[1]).trim();
      if (decoded.startsWith('http://ok.ru/')) decoded = decoded.replace(/^http:\/\//i, 'https://');
      const safe = isSafeExternalUrl(decoded);
      if (!safe || seen.has(safe) || isBlockedEmbedHost(safe)) continue;
      seen.add(safe);
      out.push({ name: decodeHtmlEntities(m[2]) || 'MonosChinos', url: safe });
    } catch {
      // ignore invalid base64
    }
  }
  return out;
}

function parseAnimeFlvVideos(html: string): Array<{ name: string; url: string; audio: AudioLangId }> {
  const m = html.match(/var\s+videos\s*=\s*(\{[\s\S]*?\})\s*;/i);
  if (!m?.[1]) return [];
  try {
    const obj = JSON.parse(m[1]) as {
      SUB?: Array<{ title?: string; server?: string; code?: string; url?: string }>;
      LAT?: Array<{ title?: string; server?: string; code?: string; url?: string }>;
    };
    const out: Array<{ name: string; url: string; audio: AudioLangId }> = [];
    for (const row of obj.SUB || []) {
      const u = isSafeExternalUrl(decodeHtmlEntities(row.code || row.url || ''));
      if (u && !isBlockedEmbedHost(u)) out.push({ name: row.title || row.server || 'AnimeFLV', url: u, audio: 'jp-sub' });
    }
    for (const row of obj.LAT || []) {
      const u = isSafeExternalUrl(decodeHtmlEntities(row.code || row.url || ''));
      if (u && !isBlockedEmbedHost(u)) out.push({ name: `${row.title || row.server || 'AnimeFLV'} Latino`, url: u, audio: 'es-lat' });
    }
    return out;
  } catch {
    return [];
  }
}

function parseAnimeFlvSearch(html: string): SearchMatchEntry[] {
  const out: SearchMatchEntry[] = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="(\/anime\/([^"#?]+))"[^>]*>[\s\S]{0,600}?<h3[^>]*>([^<]+)<\/h3>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const slug = m[2];
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    out.push({ slug, title: decodeHtmlEntities(m[3]), url: `${UPSTREAM.hd5}${m[1]}` });
  }
  return out;
}

function parseJkAnimeServers(html: string): Array<{ name: string; url: string }> {
  const out: Array<{ name: string; url: string }> = [];
  const seen = new Set<string>();
  const varRe = /var\s+servers\s*=\s*(\[[\s\S]*?\])\s*;/i;
  const vm = html.match(varRe);
  if (vm?.[1]) {
    try {
      const rows = JSON.parse(vm[1]) as Array<{ server?: string; remote?: string }>;
      for (const r of rows) {
        if (!r?.remote) continue;
        try {
          const decoded = decodeBase64Utf8(r.remote);
          const safe = isSafeExternalUrl(decoded);
          if (safe && !seen.has(safe) && !isBlockedEmbedHost(safe)) {
            seen.add(safe);
            out.push({ name: r.server || 'JKAnime', url: safe });
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }
  return out;
}

function parseOkAnimeSearchJson(raw: string): SearchMatchEntry[] {
  try {
    const arr = JSON.parse(raw) as Array<{ slug?: string; name?: string; poster?: string }>;
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x) => x?.slug)
      .map((x) => ({
        slug: String(x.slug).trim(),
        title: decodeHtmlEntities(x.name || String(x.slug).replace(/-/g, ' ')),
        url: `${UPSTREAM.ar1}/anime/${String(x.slug).trim()}`,
        cover: String(x.poster || ''),
      }));
  } catch {
    return [];
  }
}

function parseOkAnimeServers(html: string): Array<{ name: string; url: string }> {
  const out: Array<{ name: string; url: string }> = [];
  const seen = new Set<string>();
  const re = /<a\b([^>]*@click="setServer\(([^)]+)\)"[^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    const url = isSafeExternalUrl(decodeHtmlEntities(m[2].replace(/^['"]|['"]$/g, '')));
    if (!url || seen.has(url) || isBlockedEmbedHost(url)) continue;
    seen.add(url);
    const serverName = (attrs.match(/data-server="([^"]+)"/i) || [])[1] || '';
    const quality = (attrs.match(/data-umami-event-quality="([^"]+)"/i) || [])[1] || '';
    const text = m[3].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    out.push({ name: [text || serverName || 'OkAnime', quality].filter(Boolean).join(' '), url });
  }
  return out;
}

function parseBlkomSearch(html: string): SearchMatchEntry[] {
  const out: SearchMatchEntry[] = [];
  const seen = new Set<string>();
  const blocks = html.split(/class="content-inner"/i).slice(1);
  for (const blk of blocks) {
    const chunk = blk.slice(0, 2200);
    const urlM = chunk.match(/href="(https:\/\/animeblkom\.net\/(?:anime|movie|ova|special|series)\/[^"#?]+)"/i);
    if (!urlM?.[1]) continue;
    const url = urlM[1];
    if (seen.has(url)) continue;
    seen.add(url);
    const slug = url.replace(/^https:\/\/animeblkom\.net\/(?:anime|movie|ova|special|series)\//i, '');
    const titleM = chunk.match(/class="name"[\s\S]{0,160}<a[^>]*>([^<]+)<\/a>/i);
    out.push({ slug, title: decodeHtmlEntities(titleM?.[1] || slug.replace(/-/g, ' ')), url });
  }
  return out;
}

function parseBlkomServers(html: string): Array<{ name: string; url: string }> {
  const out: Array<{ name: string; url: string }> = [];
  const seen = new Set<string>();
  const re = /<span class="server[^"]*">\s*<a[^>]*data-src="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const url = isSafeExternalUrl(decodeHtmlEntities(m[1]));
    if (!url || seen.has(url) || isBlockedEmbedHost(url)) continue;
    seen.add(url);
    out.push({ name: m[2].replace(/<[^>]+>/g, '').trim() || 'Blkom', url });
  }
  return out;
}

function classifyAudioFromType(typeStr: string, fallback: AudioLangId = 'jp-sub'): AudioLangId {
  const t = String(typeStr || '').toLowerCase();
  if (t.includes('castellano')) return 'es-cast';
  if (t.includes('dub') || t.includes('latino')) return 'es-lat';
  if (t.includes('ara') || t.includes('ar')) return 'ar';
  return fallback;
}

/* ============================================================================
   RESOLUCIÓN MULTI-PROVEEDOR GLOBAL (SERIES, PELÍCULAS, OVAS, ESPECIALES)
   ============================================================================ */

export async function resolveEpisodeForAllTracks(params: {
  slug: string;
  ep: number;
  title: string;
  requestedAudio: AudioLangId | 'auto';
  malIdHint?: number | null;
  forceRefresh?: boolean;
}) {
  const epNum = Math.max(1, Math.floor(params.ep || 1));
  const ctx = await resolveGlobalAnimeContext(params.slug, params.title, params.malIdHint);
  const { cleanSlug, cleanTitle, aliases, slugAliases, format } = ctx;

  const cacheKey = `resolve-v8:${cleanSlug}:${ctx.malId || 0}:${epNum}:${params.requestedAudio === 'ar' ? 'ar' : 'base'}`;
  const cached = !params.forceRefresh
    ? getCached<{ tracks: ResolvedTrack[]; diagnostics: ProviderDiagnostic[] }>(cacheKey)
    : null;

  let allTracks: ResolvedTrack[];
  let diagnostics: ProviderDiagnostic[];

  if (cached) {
    allTracks = cached.tracks;
    diagnostics = cached.diagnostics;
  } else {
    interface RawCandidate {
      name: string;
      url: string;
      audio: AudioLangId;
    }
    const candidates: RawCandidate[] = [];
    diagnostics = [];

    const addCand = (name: string, url: string, audio: AudioLangId): boolean => {
      const safe = isSafeExternalUrl(url);
      if (!safe || isBlockedEmbedHost(safe) || isNonPlayableFileHost(safe)) return false;
      if (candidates.some((c) => c.url === safe && c.audio === audio)) return false;
      candidates.push({ name, url: safe, audio });
      return true;
    };

    const recordDiag = (d: ProviderDiagnostic) => diagnostics.push(d);

    // 1) AnimeAV1 (SUB / DUB + slug variants -latino / -castellano)
    const av1MainTask = (async () => {
      const t0 = Date.now();
      let count = 0;
      let lastErr = '';
      const slugsToTry = [...new Set([params.slug, cleanSlug, ...slugAliases.slice(0, 2)])];
      for (const s of slugsToTry) {
        try {
          const res = await fetchJsonUpstream<{
            success?: boolean;
            data?: {
              embeds?: Array<{ name?: string; url?: string; type?: string }>;
              downloads?: Array<{ name?: string; url?: string; type?: string }>;
            };
          }>(`${UPSTREAM.api}/api/anime/${encodeURIComponent(s)}/${epNum}`, {}, 6000);
          for (const emb of res?.data?.embeds || []) {
            if (emb?.url && addCand(emb.name || 'AnimeAV1', emb.url, classifyAudioFromType(emb.type || 'SUB', 'jp-sub'))) count++;
          }
          for (const dl of res?.data?.downloads || []) {
            if (dl?.url && addCand(dl.name || 'AnimeAV1', dl.url, classifyAudioFromType(dl.type || 'SUB', 'jp-sub'))) count++;
          }
          if (count > 0) break;
        } catch (e) {
          lastErr = (e as Error)?.message || 'error';
        }
      }
      recordDiag({
        provider: 'AnimeAV1',
        audio: 'jp-sub',
        status: count > 0 ? 'ok' : lastErr.includes('404') ? 'no_match' : lastErr.includes('abort') ? 'timeout' : 'http_error',
        latencyMs: Date.now() - t0,
        candidateCount: count,
        directCount: 0,
        detail: count > 0 ? `${count} embeds detectados` : lastErr || 'Sin coincidencias',
      });
    })();

    const av1DubTask = (suffixList: string[], audio: AudioLangId, label: string) =>
      (async () => {
        const t0 = Date.now();
        let count = 0;
        let lastErr = '';
        await Promise.all(
          suffixList.map(async (suf) => {
            try {
              const res = await fetchJsonUpstream<{
                data?: {
                  embeds?: Array<{ name?: string; url?: string }>;
                  downloads?: Array<{ name?: string; url?: string }>;
                };
              }>(`${UPSTREAM.api}/api/anime/${encodeURIComponent(`${cleanSlug}${suf}`)}/${epNum}`, {}, 2600);
              for (const emb of res?.data?.embeds || []) {
                if (emb?.url && addCand(emb.name || label, emb.url, audio)) count++;
              }
              for (const dl of res?.data?.downloads || []) {
                if (dl?.url && addCand(dl.name || label, dl.url, audio)) count++;
              }
            } catch (e) {
              lastErr = (e as Error)?.message || '';
            }
          })
        );
        recordDiag({
          provider: label,
          audio,
          status: count > 0 ? 'ok' : 'no_match',
          latencyMs: Date.now() - t0,
          candidateCount: count,
          directCount: 0,
          detail: count > 0 ? `${count} embeds ${audio}` : lastErr || 'Sin doblaje en proveedor',
        });
      })();

    // 2) TioAnime (series + movies + OVA slug probing + alias search)
    const tioTask = (async () => {
      const t0 = Date.now();
      let count = 0;
      const slugGuesses = new Set<string>([cleanSlug, ...slugAliases.slice(0, 3)]);
      if (format === 'MOVIE' || format === 'OVA') {
        slugGuesses.add(`${cleanSlug}-pelicula`);
        slugGuesses.add(`${cleanSlug}-movie`);
        slugGuesses.add(`${cleanSlug}-ova`);
      }
      for (const s of slugGuesses) {
        const html = await fetchTextUpstream(`${UPSTREAM.hd2}/ver/${encodeURIComponent(s)}-${epNum}`, {}, 5000).catch(() => '');
        const vids = parseTioAnimeVideos(html);
        if (vids.length) {
          for (const v of vids) if (addCand(`TioAnime · ${v.name}`, v.url, 'jp-sub')) count++;
          break;
        }
      }
      if (count === 0) {
        for (const q of aliases.slice(0, 3)) {
          const sHtml = await fetchTextUpstream(`${UPSTREAM.hd2}/directorio?q=${encodeURIComponent(q)}`, {}, 5000).catch(() => '');
          const best = pickBestTitleMatch(parseTioAnimeSearch(sHtml), aliases);
          if (best?.slug) {
            const epHtml = await fetchTextUpstream(`${UPSTREAM.hd2}/ver/${encodeURIComponent(best.slug)}-${epNum}`, {}, 5000).catch(() => '');
            for (const v of parseTioAnimeVideos(epHtml)) {
              if (addCand(`TioAnime · ${v.name}`, v.url, 'jp-sub')) count++;
            }
            if (count > 0) break;
          }
        }
      }
      recordDiag({
        provider: 'TioAnime',
        audio: 'jp-sub',
        status: count > 0 ? 'ok' : 'no_match',
        latencyMs: Date.now() - t0,
        candidateCount: count,
        directCount: 0,
        detail: count > 0 ? `${count} embeds` : 'Sin coincidencia directa',
      });
    })();

    // 3) MonosChinos (supports /ver/<slug>-episodio-<ep> AND search fallback to monoschinos.st/anime/<slug>-sub-espanol)
    const monosTask = (async () => {
      const t0 = Date.now();
      let count = 0;
      const attempts = [
        { s: cleanSlug, a: 'jp-sub' as AudioLangId },
        { s: `${cleanSlug}-sub-espanol`, a: 'jp-sub' as AudioLangId },
        { s: `${cleanSlug}-latino`, a: 'es-lat' as AudioLangId },
        { s: `${cleanSlug}-castellano`, a: 'es-cast' as AudioLangId },
      ];
      await Promise.all(
        attempts.map(async ({ s, a }) => {
          for (const host of [UPSTREAM.hd1, UPSTREAM.hd1Alt]) {
            const html = await fetchTextUpstream(`${host}/ver/${encodeURIComponent(s)}-episodio-${epNum}`, {}, 2800).catch(() => '');
            const vids = parseMonosChinosVideos(html);
            if (vids.length) {
              for (const v of vids) if (addCand(`MonosChinos · ${v.name}`, v.url, a)) count++;
              return;
            }
          }
        })
      );
      if (count === 0 && aliases.length) {
        for (const q of aliases.slice(0, 2)) {
          const sHtml = await fetchTextUpstream(`${UPSTREAM.hd1}/buscar?q=${encodeURIComponent(q)}`, {}, 5000).catch(() => '');
          const best = pickBestTitleMatch(parseMonosChinosSearch(sHtml), aliases);
          if (best?.url) {
            const base = best.url.replace(/\/anime\//, '/ver/');
            const epHtml = await fetchTextUpstream(`${base}-episodio-${epNum}`, {}, 5000).catch(() => '');
            for (const v of parseMonosChinosVideos(epHtml)) {
              const a: AudioLangId = /latino/i.test(best.slug) ? 'es-lat' : /castellano/i.test(best.slug) ? 'es-cast' : 'jp-sub';
              if (addCand(`MonosChinos · ${v.name}`, v.url, a)) count++;
            }
            if (count > 0) break;
          }
        }
      }
      recordDiag({
        provider: 'MonosChinos',
        audio: 'jp-sub',
        status: count > 0 ? 'ok' : 'no_match',
        latencyMs: Date.now() - t0,
        candidateCount: count,
        directCount: 0,
        detail: count > 0 ? `${count} embeds` : 'Sin coincidencia',
      });
    })();

    // 4) AnimeFLV & JKAnime (fast-fail backup for SUB + LAT; avoids 18s HTTP 522/Cloudflare stalls)
    const flvJkTask = (async () => {
      const t0 = Date.now();
      let count = 0;
      const flvRes = await fetchTextWithMeta(`${UPSTREAM.hd5}/ver/${encodeURIComponent(cleanSlug)}-${epNum}`, {}, 1500);
      if (flvRes.ok) {
        for (const v of parseAnimeFlvVideos(flvRes.text)) {
          if (addCand(v.name, v.url, v.audio)) count++;
        }
        if (count === 0 && aliases[0]) {
          const sRes = await fetchTextWithMeta(`${UPSTREAM.hd5}/browse?q=${encodeURIComponent(aliases[0])}`, {}, 1500);
          if (sRes.ok) {
            const best = pickBestTitleMatch(parseAnimeFlvSearch(sRes.text), aliases);
            if (best?.slug) {
              const epRes = await fetchTextWithMeta(`${UPSTREAM.hd5}/ver/${encodeURIComponent(best.slug)}-${epNum}`, {}, 1500);
              if (epRes.ok) {
                for (const v of parseAnimeFlvVideos(epRes.text)) {
                  if (addCand(v.name, v.url, v.audio)) count++;
                }
              }
            }
          }
        }
      }
      let jkStatus = 0;
      let jkErr = '';
      if (count === 0) {
        const jkRes = await fetchTextWithMeta(`${UPSTREAM.hd4}/${encodeURIComponent(cleanSlug)}/${epNum}/`, {}, 1500);
        jkStatus = jkRes.status;
        jkErr = jkRes.error || '';
        if (jkRes.ok) {
          for (const v of parseJkAnimeServers(jkRes.text)) {
            if (addCand(v.name, v.url, 'jp-sub')) count++;
          }
        }
      }
      const blocked = flvRes.status === 403 || flvRes.status === 522 || jkStatus === 403;
      const detail = count > 0
        ? `${count} embeds`
        : [flvRes.error ? `FLV: ${flvRes.error}` : '', jkErr ? `JK: ${jkErr}` : ''].filter(Boolean).join(' · ') || 'Sin coincidencia';
      recordDiag({
        provider: 'AnimeFLV/JKAnime',
        audio: 'jp-sub',
        status: count > 0 ? 'ok' : blocked ? 'http_error' : 'no_match',
        httpCode: flvRes.status || jkStatus || undefined,
        latencyMs: Date.now() - t0,
        candidateCount: count,
        directCount: 0,
        detail,
      });
    })();

    // 5) Arabic Providers (Anime4Up FHD + Shahiid-Anime + fast-fail OkAnime/AnimeBlkom)
    const arTask = (async () => {
      const t0 = Date.now();
      let count = 0;
      let errMsg = '';
      try {
        // Fast parallel probe: Anime4Up (live 200 OK!) + fast-fail OkAnime (525) & Blkom (403 CF)
        const [a4uServers, okHtml, blkHtml] = await Promise.all([
          resolveAnime4UpHardsubServers(cleanSlug, aliases, epNum).catch(() => []),
          fetchTextUpstream(`${UPSTREAM.ar1}/episode/${encodeURIComponent(cleanSlug)}-episode-${epNum}`, {}, 2200).catch(() => ''),
          fetchTextUpstream(`${UPSTREAM.ar2}/watch/${encodeURIComponent(cleanSlug)}/${epNum}`, {}, 2200).catch(() => ''),
        ]);
        let okSrvs = parseOkAnimeServers(okHtml);
        let blkSrvs = parseBlkomServers(blkHtml);

        for (const s of [...a4uServers, ...okSrvs, ...blkSrvs]) {
          if (addCand(s.name, s.url, 'ar')) count++;
        }

        // Shahiid fallback if Anime4Up/OkAnime/Blkom returned 0 embeds
        if (count === 0 && aliases[0]) {
          const shHtml = await fetchTextUpstream(`${UPSTREAM.hd3}/?s=${encodeURIComponent(aliases[0])}`, {}, 4000).catch(() => '');
          const shMatches: SearchMatchEntry[] = [];
          const cardRe = /<a[^>]+href="(https:\/\/shahiid-anime\.net\/(?:series|seasons|episodes)\/[^"#?]+)"[^>]*title="([^"]+)"/gi;
          let cm: RegExpExecArray | null;
          while ((cm = cardRe.exec(shHtml)) !== null) {
            shMatches.push({ slug: cm[1].split('/').filter(Boolean).pop() || '', title: decodeHtmlEntities(cm[2]), url: cm[1] });
          }
          const bestSh = pickBestTitleMatch(shMatches, aliases);
          if (bestSh?.url) {
            const sHtml = await fetchTextUpstream(bestSh.url, {}, 3800).catch(() => '');
            const epLinkRe = new RegExp(`href="(https:\\/\\/shahiid-anime\\.net\\/episodes\\/[^"#?]*?-${epNum}(?:\\/|["'#?]))`, 'i');
            const epLink = sHtml.match(epLinkRe)?.[1]?.replace(/["'#?]$/, '') || '';
            if (epLink) {
              const epHtml = await fetchTextUpstream(epLink, {}, 3800).catch(() => '');
              for (const m of epHtml.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi)) {
                if (addCand('Shahiid', m[1], 'ar')) count++;
              }
            }
          }
        }
      } catch (e) {
        errMsg = (e as Error)?.message || 'error';
      }
      recordDiag({
        provider: 'Anime4Up/Shahiid/OkAnime/Blkom',
        audio: 'ar',
        status: count > 0 ? 'ok' : errMsg ? 'http_error' : 'no_match',
        latencyMs: Date.now() - t0,
        candidateCount: count,
        directCount: 0,
        detail: count > 0 ? `${count} embeds AR` : errMsg || 'Sin coincidencia AR o protegido por Cloudflare',
      });
    })();

    // 0A) Clean 1080p H.264/AAC Original Streams (Anime4Up-S2 & Anime4Up-S4 — zero hardsubs, zero watermark, native synced AR VTT!)
    const a4uS2Tracks: ResolvedTrack[] = [];
    let a4uS2Subs: EmbeddedSubtitleTrack[] = [];
    let a4uS2Intro: ResolvedTrack['intro'] = undefined;
    let a4uS2Outro: ResolvedTrack['outro'] = undefined;
    const a4uS2Task = (async () => {
      const t0 = Date.now();
      const s2 = await resolveAnime4UpS2Data(ctx.malId, epNum, Boolean(params.forceRefresh));
      const variants = s2?.variants?.length
        ? s2.variants
        : s2?.hlsUrl
          ? [{ serverKey: 'S2' as const, hlsUrl: s2.hlsUrl, referer: s2.referer, quality: s2.quality }]
          : [];
      if (variants.length > 0 && s2) {
        a4uS2Subs = s2.subtitles;
        a4uS2Intro = s2.intro;
        a4uS2Outro = s2.outro;
        for (const v of variants) {
          a4uS2Tracks.push({
            id: `a4u-${v.serverKey.toLowerCase()}-1080p-${ctx.malId}-${epNum}`,
            audio: 'jp-sub',
            provider: `Original JP 1080p (Clean ${v.serverKey})`,
            quality: v.quality || '1080p',
            kind: 'hls',
            codecHint: 'h264',
            streamUrl: buildMediaProxyPath(v.hlsUrl, v.referer),
            rawUrl: v.hlsUrl,
            referer: v.referer,
            isDirect: true,
            cleanRaw: true,
            embeddedSubtitles: s2.subtitles,
            ...(s2.intro ? { intro: s2.intro } : {}),
            ...(s2.outro ? { outro: s2.outro } : {}),
          });
        }
        recordDiag({
          provider: 'Original JP 1080p (Clean)',
          audio: 'jp-sub',
          status: 'ok',
          latencyMs: Date.now() - t0,
          candidateCount: variants.length,
          directCount: a4uS2Tracks.length,
          detail: `HLS 1080p H.264/AAC limpio (${variants.map((v) => v.serverKey).join('+')}) · Subs AR nativos: ${s2.subtitles.length > 0 ? 'AR✓' : 'AR—'}`,
        });
      } else {
        recordDiag({
          provider: 'Original JP 1080p (Clean)',
          audio: 'jp-sub',
          status: 'no_match',
          latencyMs: Date.now() - t0,
          candidateCount: 0,
          directCount: 0,
          detail: 'Sin stream S2/S4 1080p para este ID/episodio',
        });
      }
    })();

    // 0B) Clean Japanese Original Stream (MegaPlay — zero burned-in hardsubs + exact frame-synced ES/LA/EN/PT/AR VTT!)
    let megaPlayTrack: ResolvedTrack | null = null;
    let megaPlaySubs: EmbeddedSubtitleTrack[] = [];
    let megaPlayIntro: ResolvedTrack['intro'] = undefined;
    let megaPlayOutro: ResolvedTrack['outro'] = undefined;
    const megaPlayTask = (async () => {
      const t0 = Date.now();
      const mp = await resolveMegaPlayData(ctx.malId, ctx.anilistId, epNum, Boolean(params.forceRefresh));
      if (mp?.signedM3u8Url) {
        megaPlaySubs = mp.subtitles || [];
        megaPlayIntro = mp.intro ?? undefined;
        megaPlayOutro = mp.outro ?? undefined;
        let mpPlayable = true;
        try {
          const chk = await fetchWithTimeout(
            mp.signedM3u8Url,
            { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://megaplay.buzz/' } },
            2200
          );
          mpPlayable = chk.ok;
          chk.body?.cancel?.().catch(() => {});
        } catch {
          mpPlayable = false;
        }
        if (mpPlayable) {
          megaPlayTrack = {
            id: `megaplay-jp-${ctx.malId || ctx.anilistId}-${epNum}`,
            audio: 'jp-sub',
            provider: 'Original JP (Clean)',
            quality: '1080p',
            kind: 'hls',
            codecHint: 'h264',
            streamUrl: mp.signedM3u8Url,
            rawUrl: mp.signedM3u8Url,
            referer: 'https://megaplay.buzz/',
            isDirect: true,
            cleanRaw: true,
            embeddedSubtitles: mp.subtitles,
            intro: mp.intro,
            outro: mp.outro,
          };
        }
        const hasEs = mp.subtitles.some((s) => s.srclang === 'es' || s.srclang === 'es-419');
        const hasAr = mp.subtitles.some((s) => s.srclang === 'ar');
        recordDiag({
          provider: 'Original JP (Clean)',
          audio: 'jp-sub',
          status: mpPlayable ? 'ok' : 'http_error',
          ...(mpPlayable ? {} : { httpCode: 403 }),
          latencyMs: Date.now() - t0,
          candidateCount: 1,
          directCount: mpPlayable ? 1 : 0,
          detail: mpPlayable
            ? `HLS limpio sin subtítulos incrustados · Subs: ${hasEs ? 'ES✓' : 'ES—'} ${hasAr ? 'AR✓' : 'AR—'} (${mp.subtitles.length} pistas)`
            : `CDN no disponible (403); subs conservados (${mp.subtitles.length} pistas)`,
        });
      } else {
        recordDiag({
          provider: 'Original JP (Clean)',
          audio: 'jp-sub',
          status: 'no_match',
          latencyMs: Date.now() - t0,
          candidateCount: 0,
          directCount: 0,
          detail: 'Sin stream limpio para este ID/episodio',
        });
      }
    })();

    // 0C) Clean Japanese Original Stream (VidTube — 1080p H.264/AAC clean RAW sin subtítulos pegados!)
    let vidTubeTrack: ResolvedTrack | null = null;
    let vidTubeSubs: EmbeddedSubtitleTrack[] = [];
    let vidTubeIntro: ResolvedTrack['intro'] = undefined;
    let vidTubeOutro: ResolvedTrack['outro'] = undefined;
    const vidTubeTask = (async () => {
      const t0 = Date.now();
      const vt = await resolveVidTubeData(ctx.malId, ctx.anilistId, epNum, Boolean(params.forceRefresh));
      if (vt?.signedM3u8Url) {
        vidTubeSubs = vt.subtitles || [];
        vidTubeIntro = vt.intro ?? undefined;
        vidTubeOutro = vt.outro ?? undefined;
        vidTubeTrack = {
          id: `vidtube-jp-${ctx.malId || ctx.anilistId}-${epNum}`,
          audio: 'jp-sub',
          provider: 'Original JP 1080p (Clean)',
          quality: vt.quality || '1080p',
          kind: 'hls',
          codecHint: 'h264',
          streamUrl: buildMediaProxyPath(vt.signedM3u8Url, vt.referer),
          rawUrl: vt.signedM3u8Url,
          referer: vt.referer,
          isDirect: true,
          cleanRaw: true,
          embeddedSubtitles: vt.subtitles,
          intro: vt.intro,
          outro: vt.outro,
        };
        recordDiag({
          provider: 'VidTube Clean JP',
          audio: 'jp-sub',
          status: 'ok',
          latencyMs: Date.now() - t0,
          candidateCount: 1,
          directCount: 1,
          detail: `HLS ${vt.quality} H.264/AAC limpio sin subtítulos pegados (${vt.subtitles.length} pistas)`,
        });
      } else {
        recordDiag({
          provider: 'VidTube Clean JP',
          audio: 'jp-sub',
          status: 'no_match',
          latencyMs: Date.now() - t0,
          candidateCount: 0,
          directCount: 0,
          detail: 'Sin stream VidTube para este ID/episodio',
        });
      }
    })();

    // Fast-fail backup tasks so slow/blocked hosts never stall playback.
    // Run Anime4Up/AR task in parallel when AR is requested OR only skip when not requested to keep initial Spanish load instant.
    const skipSlowAr = params.requestedAudio !== 'ar';
    const fastArTask = skipSlowAr ? Promise.resolve() : arTask;

    await Promise.all([
      a4uS2Task,
      vidTubeTask,
      megaPlayTask,
      av1MainTask,
      av1DubTask(['-latino', '-audio-latino'], 'es-lat', 'AnimeAV1 Latino'),
      av1DubTask(['-castellano'], 'es-cast', 'AnimeAV1 Castellano'),
      tioTask,
      monosTask,
      flvJkTask,
      fastArTask,
    ]);

    // Prioritize universal H.264/AAC hosts first (YourUpload serves reliable avc1 MP4;
    // VidHide hls4 serves avc1 HLS when its CDN is alive; MP4Upload & zilla-networks often serve AV1).
    const isYourUploadLike = (s: string) => /yourupload|vidcache\.net/i.test(s);
    const extractScore = (u: string, name: string): number => {
      const s = `${u} ${name}`.toLowerCase();
      if (isYourUploadLike(s)) return 130;
      if (/\.(mp4|m3u8)(\?|#|$)/i.test(s)) return 126;
      if (s.includes('vidmoly')) return 124;
      if (s.includes('vidhide') || s.includes('ryderjet') || s.includes('streamwish') || s.includes('wish')) return 120;
      if (s.includes('ok.ru')) return 118;
      if (s.includes('bkvideo') || s.includes('sendvid')) return 116;
      if (s.includes('mp4upload') && /fhd|1080/i.test(s)) return 122;
      if (s.includes('mp4upload')) return 114;
      if (s.includes('voe.')) return 110;
      if (s.includes('zilla-networks.com')) return 104;
      if (s.includes('filemoon') || s.includes('byselapuix')) return 92;
      if (s.includes('uqload') || s.includes('goodstream')) return 78;
      return 45;
    };

    const priorityAudio: AudioLangId =
      params.requestedAudio === 'auto' ? 'jp-sub' : params.requestedAudio;
    const scoreCand = (a: RawCandidate) => extractScore(a.url, a.name);
    const primaryCands = candidates.filter((c) => c.audio === priorityAudio).sort((a, b) => scoreCand(b) - scoreCand(a));
    const otherCands = candidates.filter((c) => c.audio !== priorityAudio).sort((a, b) => scoreCand(b) - scoreCand(a));

    const topCandidates: RawCandidate[] = [];
    const dubReserve = priorityAudio === 'jp-sub' ? Math.min(2, otherCands.length) : 0;
    const primaryLimit = Math.min(primaryCands.length, 8 - dubReserve);
    topCandidates.push(...primaryCands.slice(0, primaryLimit));
    const remSlots = Math.max(0, 8 - topCandidates.length);
    if (remSlots > 0) topCandidates.push(...otherCands.slice(0, remSlots));
    const extractedArrays = await Promise.all(
      topCandidates.map(async (c) => {
        const direct = await extractDirectStreamsFromEmbed(c.url, c.name, c.audio);
        return direct.filter((d) => d.isDirect && d.codecHint !== 'hevc');
      })
    );

    const flat = extractedArrays.flat();
    const dedup = new Map<string, ResolvedTrack>();
    for (const t of flat) {
      const k = `${t.audio}:${t.rawUrl}`;
      if (!dedup.has(k)) dedup.set(k, t);
    }

    // Order candidates before probing so the top 4 probed tracks are the highest-value ones
    // (keeps total subrequests comfortably within Cloudflare Workers' 50-subrequest budget).
    const qRank: Record<string, number> = { '1080p': 4, '720p': 3, Auto: 2, '480p': 1 };
    const codecRank: Record<ResolvedTrack['codecHint'], number> = { h264: 4, unknown: 2, av1: 1, hevc: 0 };
    const preSort = (a: ResolvedTrack, b: ResolvedTrack): number => {
      const ca = codecRank[a.codecHint];
      const cb = codecRank[b.codecHint];
      if (ca !== cb) return cb - ca;
      const ya = isYourUploadLike(`${a.provider} ${a.rawUrl}`) ? 1 : 0;
      const yb = isYourUploadLike(`${b.provider} ${b.rawUrl}`) ? 1 : 0;
      if (ya !== yb) return yb - ya;
      const qa = qRank[a.quality] || 0;
      const qb = qRank[b.quality] || 0;
      if (qa !== qb) return qb - qa;
      if (a.kind !== b.kind) return a.kind === 'mp4' ? -1 : 1;
      return 0;
    };

    const dedupList = [...dedup.values()].sort(preSort);
    const probeLimit = 4;
    const probed = await Promise.all(
      dedupList.slice(0, probeLimit).map(async (t) => {
        const res = await probeStreamCodec(t);
        if (res === 'dead') return { track: t, dead: true };
        return { track: { ...t, codecHint: res }, dead: false };
      })
    );
    const deadDropped = probed.filter((p) => p.dead).length;
    const probedAll: ResolvedTrack[] = [
      ...probed.filter((p) => !p.dead).map((p) => p.track),
      ...dedupList.slice(probeLimit),
    ];
    const browserCompat = probedAll.filter((t) => t.codecHint !== 'hevc');

    const sortedBackups = browserCompat.sort(preSort);
    // Merge MegaPlay + Anime4Up-S2 embedded subtitles so clean 1080p stream has BOTH native ES and native AR!
    const cleanSubsMerged: EmbeddedSubtitleTrack[] = [];
    const seenSubKey = new Set<string>();
    const pushMergedSub = (s: EmbeddedSubtitleTrack) => {
      const k = `${s.srclang}:${s.url}`;
      if (!s?.url || seenSubKey.has(k)) return;
      seenSubKey.add(k);
      cleanSubsMerged.push(s);
    };
    const mpTrackTyped = megaPlayTrack as ResolvedTrack | null;
    const vtTrackTyped = vidTubeTrack as ResolvedTrack | null;
    for (const s of a4uS2Subs) pushMergedSub(s);
    for (const s of megaPlaySubs) pushMergedSub(s);
    for (const s of vidTubeSubs) pushMergedSub(s);
    const mergedIntro = megaPlayIntro || vidTubeIntro || a4uS2Intro;
    const mergedOutro = megaPlayOutro || vidTubeOutro || a4uS2Outro;
    for (const s2Track of a4uS2Tracks) {
      if (cleanSubsMerged.length) s2Track.embeddedSubtitles = cleanSubsMerged;
      if (mergedIntro && !s2Track.intro) s2Track.intro = mergedIntro;
      if (mergedOutro && !s2Track.outro) s2Track.outro = mergedOutro;
    }
    if (vtTrackTyped) {
      if (cleanSubsMerged.length) vtTrackTyped.embeddedSubtitles = cleanSubsMerged;
      if (mergedIntro && !vtTrackTyped.intro) vtTrackTyped.intro = mergedIntro;
      if (mergedOutro && !vtTrackTyped.outro) vtTrackTyped.outro = mergedOutro;
    }
    if (mpTrackTyped && cleanSubsMerged.length) {
      mpTrackTyped.embeddedSubtitles = cleanSubsMerged;
    }
    const cleanHeads: ResolvedTrack[] = [];
    if (a4uS2Tracks.length) cleanHeads.push(...a4uS2Tracks);
    if (vtTrackTyped) cleanHeads.push(vtTrackTyped);
    if (mpTrackTyped) cleanHeads.push(mpTrackTyped);

    // If AR probe ran after base probe and cleanHeads failed transiently, reuse cleanRaw tracks from base cache
    if (cleanHeads.length === 0 && params.requestedAudio === 'ar' && !params.forceRefresh) {
      const baseCached = getCached<{ tracks: ResolvedTrack[]; diagnostics: ProviderDiagnostic[] }>(
        `resolve-v8:${cleanSlug}:${ctx.malId || 0}:${epNum}:base`
      );
      if (baseCached?.tracks?.length) {
        for (const t of baseCached.tracks) {
          if (t.cleanRaw && t.isDirect) cleanHeads.push(t);
        }
      }
    }

    // When clean RAW Japanese streams exist, exclude burned-in Spanish jp-sub tracks so subtitles OFF never show Spanish hardsubs
    const filteredBackups = cleanHeads.length > 0
      ? sortedBackups.filter((t) => t.audio !== 'jp-sub')
      : sortedBackups;
    allTracks = [...cleanHeads, ...filteredBackups];

    // Update direct counts per audio in diagnostics + append codec breakdown for Owner
    for (const diag of diagnostics) {
      diag.directCount = allTracks.filter((t) => t.audio === diag.audio).length;
    }
    const h264Count = allTracks.filter((t) => t.codecHint === 'h264').length;
    const av1Count = allTracks.filter((t) => t.codecHint === 'av1').length;
    const hevcDropped = probedAll.length - browserCompat.length;
    if (allTracks.length || hevcDropped > 0 || deadDropped > 0) {
      diagnostics.push({
        provider: 'Codec Probe',
        audio: 'jp-sub',
        status: h264Count > 0 ? 'ok' : av1Count > 0 ? 'codec_rejected' : 'ok',
        latencyMs: 0,
        candidateCount: probedAll.length + deadDropped,
        directCount: allTracks.length,
        detail: `H.264: ${h264Count} · AV1: ${av1Count} · HEVC descartados: ${hevcDropped} · Caídos descartados: ${deadDropped}${h264Count === 0 && av1Count > 0 ? ' (Aviso: solo AV1 disponible en fuentes actuales)' : ''}`,
      });
    }

    if (allTracks.length) {
      const hasShortTokenTrack = allTracks.some((t) => /cdn\d*\.[a-z0-9.-]+\/\?token=/i.test(t.rawUrl));
      setCached(cacheKey, { tracks: allTracks, diagnostics }, hasShortTokenTrack ? 90 * 1000 : 10 * 60 * 1000);
    }
  }

  const audioLabels: Record<AudioLangId, string> = {
    'jp-sub': 'Japonés (Original)',
    'es-lat': 'Español Latino',
    'es-cast': 'Castellano',
    ar: 'Árabe',
  };
  const audioOrder: AudioLangId[] = ['jp-sub', 'es-lat', 'es-cast', 'ar'];
  // Keep track cache separated for AR-direct probes while still exposing cleanRaw Arabic support!
  const hasCleanArTrack = allTracks.some((t) => Boolean(t.cleanRaw) && t.isDirect);
  const availableAudios = audioOrder.map((id) => {
    const matching = allTracks.filter((t) => t.audio === id && t.isDirect);
    const effectiveCount =
      id === 'ar' && matching.length === 0 && hasCleanArTrack
        ? allTracks.filter((t) => t.cleanRaw).length
        : matching.length;
    return {
      id,
      label: audioLabels[id],
      count: effectiveCount,
      directCount: effectiveCount,
      available: effectiveCount > 0,
    };
  });

  let activeAudio: AudioLangId =
    params.requestedAudio !== 'auto' ? params.requestedAudio : 'jp-sub';
  let usedGlobalFallback = false;

  if (params.requestedAudio === 'auto') {
    const preferred =
      availableAudios.find((a) => a.id === 'jp-sub' && a.directCount > 0) ||
      availableAudios.find((a) => a.directCount > 0);
    if (preferred) activeAudio = preferred.id;
  }

  let tracksForAudio = allTracks.filter((t) => t.audio === activeAudio && t.isDirect);

  // When AR is requested and no native hardsubbed AR stream worked, prioritize clean 1080p RAW (zero Spanish subs!) + native AR VTT
  if (activeAudio === 'ar' && !tracksForAudio.length && allTracks.length > 0) {
    const cleanRawTracks = allTracks.filter((t) => t.cleanRaw && t.isDirect);
    if (cleanRawTracks.length > 0) {
      tracksForAudio = cleanRawTracks;
    }
  }

  // Per user specification: if dub/AR providers yield 0 direct streams for this title (e.g. Movie/OVA),
  // seamlessly fall back to global direct streams (`jp-sub`) + auto ES/AR subtitles.
  if (!tracksForAudio.length && allTracks.length > 0) {
    const fallbackAudio =
      availableAudios.find((a) => a.id === 'jp-sub' && a.directCount > 0) ||
      availableAudios.find((a) => a.directCount > 0);
    if (fallbackAudio) {
      activeAudio = fallbackAudio.id;
      tracksForAudio = allTracks.filter((t) => t.audio === activeAudio && t.isDirect);
      usedGlobalFallback = true;
    }
  }

  const hardsubArTracks = allTracks.filter((t) => t.audio === 'ar' && t.isDirect && !t.cleanRaw);

  return {
    slug: cleanSlug,
    ep: epNum,
    title: cleanTitle,
    format,
    malId: ctx.malId,
    anilistId: ctx.anilistId,
    activeAudio,
    usedGlobalFallback,
    availableAudios,
    tracks: tracksForAudio,
    hasHardsubAr: hardsubArTracks.length > 0,
    hardsubArCount: hardsubArTracks.length,
    hasCleanRaw: allTracks.some((t) => Boolean(t.cleanRaw)),
    cleanTracks: allTracks.filter((t) => Boolean(t.cleanRaw) && t.isDirect),
    allTracksCount: allTracks.length,
    diagnostics,
  };
}

/* ============================================================================
   EXTRACTOR 1080P LIMPIO + SUBTÍTULO ÁRABE NATIVO (ANIME4UP-S2)
   ============================================================================ */

export interface Anime4UpS2Variant {
  serverKey: 'S2' | 'S4';
  hlsUrl: string;
  referer: string;
  quality: '1080p' | '720p' | 'Auto';
}

export interface Anime4UpS2Result {
  hlsUrl: string;
  referer: string;
  quality: '1080p' | '720p' | 'Auto';
  subtitles: EmbeddedSubtitleTrack[];
  variants?: Anime4UpS2Variant[];
  intro?: { start: number; end: number };
  outro?: { start: number; end: number };
}

export function parseAnime4UpS2Stream(html: string): string {
  const src = String(html || '');
  const m = src.match(/https:\/\/cdn\d*\.[a-z0-9.-]+\/\?token=[A-Za-z0-9._~-]+/i);
  if (m?.[0] && isSafeExternalUrl(m[0])) return m[0];
  const m3u8 = src.match(/https:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i);
  if (m3u8?.[0] && isSafeExternalUrl(m3u8[0]) && !isDecoyVideoUrl(m3u8[0])) return m3u8[0];
  return '';
}

export function parseAnime4UpS2ArabicVtts(html: string): EmbeddedSubtitleTrack[] {
  const src = String(html || '');
  const found = [
    ...new Set([
      ...Array.from(
        src.matchAll(/https:\/\/animee4up\.com\/[^\s"'<>\\]+\.vtt(?:\?[^\s"'<>\\]*)?/gi),
        (m) => decodeHtmlEntities(m[0])
      ),
    ]),
  ];
  // Prefer explicitly uploaded "arabic-synced" VTT first
  found.sort((a, b) => {
    const score = (u: string) => (/arabic-synced/i.test(u) ? 3 : /arabic|ar/i.test(u) ? 2 : /vnx-subtitle/i.test(u) ? 1 : 0);
    return score(b) - score(a);
  });
  return found.slice(0, 2).map((url, idx) => ({
    lang: 'ara',
    srclang: 'ar',
    label: idx === 0 ? 'Árabe' : `Árabe #${idx + 1}`,
    url,
  }));
}

function parseAnime4UpSkipSegments(html: string): {
  intro?: { start: number; end: number };
  outro?: { start: number; end: number };
} {
  const m = String(html || '').match(/skipSegments\s*=\s*(\{[\s\S]{10,400}?\});/i);
  if (!m?.[1]) return {};
  try {
    const parsed = JSON.parse(m[1]) as {
      intro?: { start?: number; end?: number };
      outro?: { start?: number; end?: number };
    };
    const out: { intro?: { start: number; end: number }; outro?: { start: number; end: number } } = {};
    if (
      parsed.intro &&
      typeof parsed.intro.start === 'number' &&
      typeof parsed.intro.end === 'number' &&
      parsed.intro.end > parsed.intro.start
    ) {
      out.intro = { start: parsed.intro.start, end: parsed.intro.end };
    }
    if (
      parsed.outro &&
      typeof parsed.outro.start === 'number' &&
      typeof parsed.outro.end === 'number' &&
      parsed.outro.end > parsed.outro.start
    ) {
      out.outro = { start: parsed.outro.start, end: parsed.outro.end };
    }
    return out;
  } catch {
    return {};
  }
}

async function resolveAnime4UpS2Data(
  malId: number | null | undefined,
  epNum: number,
  forceRefresh = false
): Promise<Anime4UpS2Result | null> {
  if (!malId) return null;
  const cacheKey = `a4u-s2:v4:${malId}:${epNum}`;
  const cached = !forceRefresh ? getCached<Anime4UpS2Result | 'none'>(cacheKey) : null;
  if (cached) return cached === 'none' ? null : cached;

  const probeEndpoint = async (
    pageUrl: string,
    serverKey: 'S2' | 'S4'
  ): Promise<Anime4UpS2Result | null> => {
    try {
      const res = await fetchWithTimeout(
        pageUrl,
        {
          headers: {
            'User-Agent': BROWSER_UA,
            Referer: `${UPSTREAM.a4u}/`,
          },
        },
        4200
      );
      if (!res.ok) return null;
      const html = await res.text();
      const hlsUrl = parseAnime4UpS2Stream(html);
      if (!hlsUrl) return null;

      let quality: Anime4UpS2Result['quality'] = '1080p';
      const mRes = await fetchWithTimeout(
        hlsUrl,
        { headers: { 'User-Agent': BROWSER_UA, Referer: `${UPSTREAM.a4uS2}/` } },
        3500
      );
      if (!mRes.ok) return null;
      const mTxt = await mRes.text();
      if (!mTxt.includes('#EXTM3U')) return null;
      if (/1920x1080|1080p/i.test(mTxt)) quality = '1080p';
      else if (/1280x720|720p/i.test(mTxt)) quality = '720p';
      else quality = 'Auto';

      const skip = parseAnime4UpSkipSegments(html);
      return {
        hlsUrl,
        referer: `${UPSTREAM.a4uS2}/`,
        quality,
        subtitles: parseAnime4UpS2ArabicVtts(html),
        variants: [{ serverKey, hlsUrl, referer: `${UPSTREAM.a4uS2}/`, quality }],
        ...skip,
      };
    } catch {
      return null;
    }
  };

  const [s2Res, s4Res] = await Promise.all([
    probeEndpoint(`${UPSTREAM.a4uS2}/Anime4up-S2/mal/${malId}/${epNum}/sub/`, 'S2'),
    probeEndpoint(`${UPSTREAM.a4uS2}/Anime4up-S4/mal/${malId}/${epNum}/sub/`, 'S4'),
  ]);
  const available = [s2Res, s4Res].filter((x): x is Anime4UpS2Result => Boolean(x));
  if (available.length > 0) {
    const primary = available[0];
    const seenSub = new Set<string>();
    const mergedSubs: EmbeddedSubtitleTrack[] = [];
    for (const item of available) {
      for (const s of item.subtitles || []) {
        const k = `${s.srclang}:${s.url}`;
        if (!s?.url || seenSub.has(k)) continue;
        seenSub.add(k);
        mergedSubs.push(s);
      }
    }
    const mergedVariants: Anime4UpS2Variant[] = available.flatMap((item) => item.variants || []);
    const combined: Anime4UpS2Result = {
      hlsUrl: primary.hlsUrl,
      referer: primary.referer,
      quality: primary.quality,
      subtitles: mergedSubs,
      variants: mergedVariants,
      intro: available.find((x) => x.intro)?.intro,
      outro: available.find((x) => x.outro)?.outro,
    };
    setCached(cacheKey, combined, 45 * 1000);
    return combined;
  }

  setCached(cacheKey, 'none', 2 * 60 * 1000);
  return null;
}

export function matchAnime4UpEpisodeLink(epLinks: string[], epNum: number): string {
  const n = Math.max(1, Math.floor(Number(epNum) || 1));
  const padded = String(n).padStart(2, '0');
  const arRe = new RegExp(`(?:الحلقة|episode|ep)[-_]?0*${n}(?:[-_/?#]|$)`, 'i');
  const numRe = new RegExp(`(?:^|[-_/])(?:${n}|${padded})(?:-(?:والاخيرة|الأخيرة|مترجمة|مدبلجة|final))?(?:[-_/?#]|$)`, 'i');
  for (const raw of epLinks) {
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      // keep raw
    }
    if (arRe.test(decoded)) return raw;
  }
  for (const raw of epLinks) {
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      // keep raw
    }
    if (numRe.test(decoded)) return raw;
  }
  return '';
}

function normalizeAnime4UpQuality(rawQ: string): string {
  const q = String(rawQ || '').trim();
  if (/fhd|1080/i.test(q)) return 'FHD 1080p';
  if (/\bhd\b|720/i.test(q)) return 'HD 720p';
  if (/\bsd\b|480/i.test(q)) return 'SD 480p';
  if (/متعدد/i.test(q)) return 'HD';
  return q || 'HD';
}

function scoreAnime4UpServerRow(name: string, rawQ: string): number {
  const n = String(name || '').toLowerCase();
  const q = String(rawQ || '').toLowerCase();
  let score = 0;
  if (n.includes('vidmoly')) score = 200;
  else if (n.includes('mp4upload')) score = 185;
  else if (n.includes('sendvid') || n.includes('bkvideo') || n.includes('ok.ru')) score = 150;
  else if (n.includes('voe')) score = 110;
  else score = 40;
  if (/fhd|1080/i.test(q)) score += 40;
  else if (/متعدد|\bhd\b|720/i.test(q)) score += 20;
  else if (/\bsd\b|480/i.test(q)) score += 5;
  return score;
}

async function resolveAnime4UpHardsubServers(
  cleanSlug: string,
  aliases: string[],
  epNum: number
): Promise<Array<{ name: string; url: string }>> {
  const tryLoadEp = async (epUrl: string): Promise<Array<{ name: string; url: string }>> => {
    try {
      const res = await fetchWithTimeout(epUrl, { headers: { 'User-Agent': BROWSER_UA } }, 3800);
      if (!res.ok) return [];
      const finalUrl = res.url || epUrl;
      const cookie = ((res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() || [])
        .map((c) => c.split(';')[0])
        .join('; ');
      const html = await res.text();
      const epId = html.match(/episodeId\s*=\s*(\d+)/)?.[1];
      if (!epId) return [];
      const rows = [
        ...html.matchAll(
          /<li[^>]*data-watch="([^"]+)"[\s\S]{0,260}?<bdi class="watch-server-name">([^<]+)<\/bdi>[\s\S]{0,120}?class="quality"[^>]*>([^<]+)<\/span>/gi
        ),
      ]
        .map((m) => ({
          id: m[1],
          name: m[2].trim(),
          q: m[3].trim(),
          score: scoreAnime4UpServerRow(m[2].trim(), m[3].trim()),
        }))
        // Exclude iframe-only / unextractable / slow hosts; keep Mp4upload FHD/HD/SD, Vidmoly, Sendvid, OK, VOE
        .filter((r) => !/megamax|dood|anime4up-s5|anime4up2|^mega$|mega\.nz|vik1ngfile|vikingfile|^vk$/i.test(r.name))
        // Sort BEFORE slicing so FHD Mp4upload & Vidmoly never get pushed out by low-priority rows!
        .sort((a, b) => b.score - a.score)
        .slice(0, 6);
      if (!rows.length) return [];
      const origin = new URL(finalUrl).origin;
      const resolved = await Promise.all(
        rows.map(async (row) => {
          try {
            const pr = await fetchWithTimeout(
              `${finalUrl}?a4sl_media=1`,
              {
                method: 'POST',
                headers: {
                  'User-Agent': BROWSER_UA,
                  Referer: finalUrl,
                  Origin: origin,
                  Accept: 'application/json',
                  'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                  ...(cookie ? { Cookie: cookie } : {}),
                },
                body: new URLSearchParams({ ep: String(epId), kind: 'watch', id: row.id }).toString(),
              },
              3200
            );
            if (!pr.ok) return null;
            const j = (await pr.json()) as { play?: string };
            const safe = isSafeExternalUrl(j?.play || '');
            if (!safe) return null;
            return {
              name: `Anime4Up · ${row.name} (${normalizeAnime4UpQuality(row.q)})`,
              url: safe,
            };
          } catch {
            return null;
          }
        })
      );
      return resolved.filter((x): x is { name: string; url: string } => Boolean(x));
    } catch {
      return [];
    }
  };

  const tryLoadAnimePage = async (animeUrl: string): Promise<Array<{ name: string; url: string }>> => {
    try {
      const aHtml = await fetchTextUpstream(animeUrl, {}, 3800);
      const epLinks = [
        ...new Set([...aHtml.matchAll(/href="(https:\/\/animee4up\.com\/episode\/[^"]+)"/gi)].map((m) => m[1])),
      ];
      const matchEp = matchAnime4UpEpisodeLink(epLinks, epNum);
      if (!matchEp) return [];
      return await tryLoadEp(matchEp);
    } catch {
      return [];
    }
  };

  // 1) Parallel direct hits: `/anime/<cleanSlug>/` + common Arabic episode URL patterns
  const slugDirectEp1 = `${UPSTREAM.a4u}/episode/${encodeURIComponent(`انمي-${cleanSlug}-الحلقة-${epNum}-مترجمة`)}/`;
  const slugDirectEp2 = `${UPSTREAM.a4u}/episode/${encodeURIComponent(`${cleanSlug}-الحلقة-${epNum}`)}/`;
  const slugDirectAnime = `${UPSTREAM.a4u}/anime/${encodeURIComponent(cleanSlug)}/`;

  const stage1 = await Promise.all([
    tryLoadAnimePage(slugDirectAnime).catch(() => []),
    tryLoadEp(slugDirectEp1).catch(() => []),
    tryLoadEp(slugDirectEp2).catch(() => []),
  ]);
  for (const hits of stage1) {
    if (hits.length) return hits;
  }

  // 2) Progressive search fallback (exact alias first, then broader franchise prefix before colon/season)
  const queries: string[] = [];
  const pushQ = (q: string) => {
    const clean = String(q || '').replace(/\s+/g, ' ').trim();
    if (clean && !queries.some((x) => x.toLowerCase() === clean.toLowerCase())) queries.push(clean);
  };
  if (aliases[0]) pushQ(aliases[0]);
  const primary = aliases[0] || cleanSlug.replace(/-/g, ' ');
  const broad = primary
    .split(/[:\-–—]/)[0]
    .replace(/\b(?:season|part|cour|s\d+)\b.*$/i, '')
    .trim();
  if (broad && broad.length >= 3) pushQ(broad);
  if (queries.length < 2) pushQ(cleanSlug.replace(/-/g, ' '));

  const matchTargets = [cleanSlug.replace(/-/g, ' '), ...aliases];
  for (const q of queries.slice(0, 2)) {
    try {
      const sHtml = await fetchTextUpstream(
        `${UPSTREAM.a4u}/?search_param=animes&s=${encodeURIComponent(q)}`,
        {},
        3600
      );
      const candidates: SearchMatchEntry[] = [];
      const seen = new Set<string>();
      for (const m of sHtml.matchAll(/href="(https:\/\/animee4up\.com\/anime\/([^"\/?#]+)\/?)"/gi)) {
        const u = m[1];
        if (seen.has(u)) continue;
        seen.add(u);
        let decodedSlug = m[2];
        try {
          decodedSlug = decodeURIComponent(m[2]);
        } catch {
          // keep encoded
        }
        candidates.push({
          slug: decodedSlug.replace(/-\d+$/, ''),
          title: decodedSlug.replace(/-/g, ' '),
          url: u,
        });
      }
      if (!candidates.length) continue;
      let best = pickBestTitleMatch(candidates, matchTargets);
      if (!best) {
        // Fallback for combined EN+Romaji Anime4Up slugs (e.g. "solo-leveling-ore-dake-level-up-na-ken-ftyy")
        const qTokens = q.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
        const wantsSeason = /\b(season|s2|s3|s4|2nd|3rd|4th|part|ii|iii|movie|ova|special)\b/i.test(primary);
        best =
          candidates.find((c) => {
            const slugL = c.slug.toLowerCase();
            if (!wantsSeason && /\b(season-?\d|2nd|3rd|4th|movie|ova|special|مدبلج)\b/i.test(slugL)) return false;
            return qTokens.length > 0 && qTokens.every((tok) => slugL.includes(tok));
          }) || null;
      }
      if (best?.url) {
        const hits = await tryLoadAnimePage(best.url);
        if (hits.length) return hits;
      }
    } catch {
      // try next query
    }
  }
  return [];
}

/* ============================================================================
   EXTRACTOR LIMPIO ORIGINAL JAPÓN (MEGAPLAY — WEB CRYPTO AES-256-CBC + HMAC)
   ============================================================================ */

const MEGAPLAY_ENC_KEY = 'i?LMTAx0Q6,:}50U';
const MEGAPLAY_ENC_IV = "W0;27ToaUpl_P%'c";
const MEGAPLAY_CDN_SECRET = 'MpCdnT0k3n!9f2K#xQ7vL5mR8wN1pY4s';

function mpB64UrlEncode(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function mpB64UrlDecode(str: string): Uint8Array {
  let b64 = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const rem = b64.length % 4;
  if (rem) b64 += '===='.slice(rem);
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function decryptMegaPlayEnc(encPayload: string): Promise<{ file?: string } | null> {
  if (!encPayload || !globalThis.crypto?.subtle) return null;
  try {
    const encoder = new TextEncoder();
    const rawKey = new Uint8Array(32);
    rawKey.set(encoder.encode(MEGAPLAY_ENC_KEY).subarray(0, 32));
    const iv = encoder.encode(MEGAPLAY_ENC_IV).subarray(0, 16);
    const key = await globalThis.crypto.subtle.importKey('raw', rawKey, { name: 'AES-CBC' }, false, ['decrypt']);
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-CBC', iv },
      key,
      mpB64UrlDecode(encPayload) as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as { file?: string };
    return parsed && typeof parsed.file === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export async function signMegaPlayCdnUrl(rawM3u8Url: string, audioType: 'sub' | 'dub' = 'sub', nowSec?: number): Promise<string> {
  if (!rawM3u8Url) return '';
  let signed = rawM3u8Url;
  if (/\/master\.m3u8(?:\?|$)/i.test(signed) && !/[?&]t=/.test(signed)) {
    signed += (signed.includes('?') ? '&' : '?') + `t=${audioType}`;
  }
  if (/[?&]token=/.test(signed) || !globalThis.crypto?.subtle) return signed;
  const m = signed.match(/\/([a-f0-9]{32})\/([a-f0-9]{32})\//i);
  if (!m) return signed;
  try {
    const exp = (nowSec ?? Math.floor(Date.now() / 1000)) + 90;
    const payload = `${exp}|${m[1].toLowerCase()}/${m[2].toLowerCase()}`;
    const encoder = new TextEncoder();
    const key = await globalThis.crypto.subtle.importKey(
      'raw',
      encoder.encode(MEGAPLAY_CDN_SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sig = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(payload));
    const token = `${mpB64UrlEncode(encoder.encode(payload))}.${mpB64UrlEncode(sig)}`;
    return `${signed}${signed.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
  } catch {
    return signed;
  }
}

function classifyMegaPlaySubtitle(label: string, fileUrl: string): { lang: string; srclang: string; name: string } | null {
  const hay = `${label} ${fileUrl}`.toLowerCase();
  if (/arabic|_ara\b|\/ara-/.test(hay)) return { lang: 'ara', srclang: 'ar', name: 'Árabe' };
  if (/spanish.*latin|latin.*spa|_lat\b/.test(hay)) return { lang: 'lat', srclang: 'es-419', name: 'Español Latino' };
  if (/spanish.*castil|spanish.*europe|espanol\(espana\)/.test(hay)) return { lang: 'spa', srclang: 'es', name: 'Español (España)' };
  if (/spanish|_spa\b|\/spa-/.test(hay)) return { lang: 'spa', srclang: 'es', name: 'Español' };
  if (/english|_eng\b|\/eng-/.test(hay)) return { lang: 'eng', srclang: 'en', name: 'Inglés' };
  if (/french|_fre\b|\/fre-|\/fra-/.test(hay)) return { lang: 'fra', srclang: 'fr', name: 'Francés' };
  if (/portuguese.*braz|brazilian.*por/.test(hay)) return { lang: 'pob', srclang: 'pt-BR', name: 'Portugués (Brasil)' };
  if (/portuguese|_por\b|\/por-/.test(hay)) return { lang: 'por', srclang: 'pt', name: 'Portugués' };
  if (/italian|_ita\b|\/ita-/.test(hay)) return { lang: 'ita', srclang: 'it', name: 'Italiano' };
  if (/german|_ger\b|\/ger-|\/deu-/.test(hay)) return { lang: 'deu', srclang: 'de', name: 'Alemán' };
  return null;
}

interface MegaPlayResult {
  rawM3u8Url: string;
  signedM3u8Url: string;
  subtitles: EmbeddedSubtitleTrack[];
  intro?: { start: number; end: number };
  outro?: { start: number; end: number };
}

async function resolveMegaPlayData(
  malId: number | null | undefined,
  anilistId: number | null | undefined,
  epNum: number,
  forceRefresh = false
): Promise<MegaPlayResult | null> {
  const idKey = malId ? `mal:${malId}` : anilistId ? `ani:${anilistId}` : '';
  if (!idKey) return null;

  const cacheKey = `mp-v1:${idKey}:${epNum}`;
  const cached = !forceRefresh ? getCached<MegaPlayResult | 'none'>(cacheKey) : null;
  if (cached) {
    if (cached === 'none') return null;
    // Re-sign fresh 90s HMAC token on every cache hit!
    const signedM3u8Url = await signMegaPlayCdnUrl(cached.rawM3u8Url, 'sub');
    return { ...cached, signedM3u8Url };
  }

  const pageCandidates: string[] = [];
  if (malId) pageCandidates.push(`https://megaplay.buzz/stream/mal/${malId}/${epNum}/sub`);
  if (anilistId) pageCandidates.push(`https://megaplay.buzz/stream/ani/${anilistId}/${epNum}/sub`);

  for (const pageUrl of pageCandidates) {
    try {
      const pageRes = await fetchWithTimeout(
        pageUrl,
        { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://hianime.to/' } },
        2800
      );
      if (!pageRes.ok) continue;
      const html = await pageRes.text();
      const dataId = html.match(/data-id="([^"]+)"/)?.[1];
      if (!dataId) continue;

      const srcRes = await fetchWithTimeout(
        `https://megaplay.buzz/stream/getSources?id=${encodeURIComponent(dataId)}&platform=OTHER&st=other`,
        {
          headers: {
            'User-Agent': BROWSER_UA,
            Referer: pageUrl,
            'X-Requested-With': 'XMLHttpRequest',
            Accept: 'application/json',
          },
        },
        3000
      );
      if (!srcRes.ok) continue;
      const json = (await srcRes.json()) as {
        enc?: string;
        sources?: { file?: string };
        tracks?: Array<{ file?: string; label?: string; kind?: string }>;
        intro?: { start: number; end: number };
        outro?: { start: number; end: number };
      };

      const decrypted = json.enc ? await decryptMegaPlayEnc(json.enc) : json.sources || null;
      const rawM3u8Url = isSafeExternalUrl(decrypted?.file || '');
      if (!rawM3u8Url) continue;

      const subtitles: EmbeddedSubtitleTrack[] = [];
      const seenUrl = new Set<string>();
      const seenLangLabel = new Set<string>();
      // Prefer .vtt files exclusively over .ass files (cleaner WebVTT rendering + avoids duplicates)
      const rawTracks = (json.tracks || []).filter((tr) => tr?.file && tr.kind !== 'thumbnails');
      rawTracks.sort((a, b) => (/\.vtt(\?|$)/i.test(a.file || '') ? 0 : 1) - (/\.vtt(\?|$)/i.test(b.file || '') ? 0 : 1));
      for (const tr of rawTracks) {
        const safeSub = isSafeExternalUrl(tr.file || '');
        if (!safeSub || seenUrl.has(safeSub)) continue;
        if (/\.ass(\?|$)/i.test(safeSub)) continue;
        const cls = classifyMegaPlaySubtitle(tr.label || '', safeSub);
        if (!cls) continue;
        const dedupKey = `${cls.srclang}:${cls.name}`;
        if (seenLangLabel.has(dedupKey)) continue;
        seenUrl.add(safeSub);
        seenLangLabel.add(dedupKey);
        subtitles.push({
          lang: cls.lang,
          srclang: cls.srclang,
          label: cls.name,
          url: safeSub,
        });
      }

      const signedM3u8Url = await signMegaPlayCdnUrl(rawM3u8Url, 'sub');
      const result: MegaPlayResult = {
        rawM3u8Url,
        signedM3u8Url,
        subtitles,
        intro: json.intro && json.intro.end > json.intro.start ? json.intro : undefined,
        outro: json.outro && json.outro.end > json.outro.start ? json.outro : undefined,
      };
      setCached(cacheKey, result, 15 * 60 * 1000);
      return result;
    } catch {
      continue;
    }
  }

  setCached(cacheKey, 'none', 5 * 60 * 1000);
  return null;
}

interface VidTubeResult {
  rawM3u8Url: string;
  signedM3u8Url: string;
  referer: string;
  quality: '1080p' | '720p' | 'Auto';
  subtitles: EmbeddedSubtitleTrack[];
  intro?: { start: number; end: number };
  outro?: { start: number; end: number };
}

async function resolveVidTubeData(
  malId: number | null | undefined,
  anilistId: number | null | undefined,
  epNum: number,
  forceRefresh = false
): Promise<VidTubeResult | null> {
  const idKey = malId ? `mal:${malId}` : anilistId ? `ani:${anilistId}` : '';
  if (!idKey) return null;

  const cacheKey = `vidtube-v1:${idKey}:${epNum}`;
  const cached = !forceRefresh ? getCached<VidTubeResult | 'none'>(cacheKey) : null;
  if (cached) {
    if (cached === 'none') return null;
    const signedM3u8Url = await signMegaPlayCdnUrl(cached.rawM3u8Url, 'sub');
    return { ...cached, signedM3u8Url };
  }

  const pageCandidates: string[] = [];
  if (malId) pageCandidates.push(`https://vidtube.site/stream/mal/${malId}/${epNum}/sub`);
  if (anilistId && anilistId !== malId) {
    pageCandidates.push(`https://vidtube.site/stream/ani/${anilistId}/${epNum}/sub`);
  } else if (anilistId && !malId) {
    pageCandidates.push(`https://vidtube.site/stream/ani/${anilistId}/${epNum}/sub`);
  } else if (malId) {
    // Some older series (e.g. FMAB 5114) respond on /ani/ even when /mal/ lacks data-id
    pageCandidates.push(`https://vidtube.site/stream/ani/${malId}/${epNum}/sub`);
  }

  let sawDataId = false;
  let sawTransientFail = false;
  let sawHttpMiss = false;
  for (const pageUrl of pageCandidates) {
    try {
      const pageRes = await fetchWithTimeout(
        pageUrl,
        { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://hianimez.org/' } },
        5000
      );
      if (!pageRes.ok) {
        if (pageRes.status === 404) sawHttpMiss = true;
        else sawTransientFail = true;
        continue;
      }
      const html = await pageRes.text();
      const dataId = html.match(/data-id="([^"]+)"/)?.[1];
      if (!dataId) {
        sawHttpMiss = true;
        continue;
      }
      sawDataId = true;

      const srcRes = await fetchWithTimeout(
        `https://vidtube.site/stream/getSources?id=${encodeURIComponent(dataId)}`,
        {
          headers: {
            'User-Agent': BROWSER_UA,
            Referer: pageUrl,
            'X-Requested-With': 'XMLHttpRequest',
            Accept: 'application/json',
          },
        },
        4500
      );
      if (!srcRes.ok) {
        sawTransientFail = true;
        continue;
      }
      const json = (await srcRes.json()) as {
        enc?: string;
        sources?: { file?: string };
        tracks?: Array<{ file?: string; label?: string; kind?: string }>;
        intro?: { start: number; end: number };
        outro?: { start: number; end: number };
      };

      const decrypted = json.enc ? await decryptMegaPlayEnc(json.enc) : json.sources || null;
      const rawM3u8Url = isSafeExternalUrl(decrypted?.file || '');
      if (!rawM3u8Url) {
        sawTransientFail = true;
        continue;
      }

      const signedM3u8Url = await signMegaPlayCdnUrl(rawM3u8Url, 'sub');
      const chk = await fetchWithTimeout(
        signedM3u8Url,
        { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://vidtube.site/' } },
        5000
      ).catch(() => null);
      if (!chk || !chk.ok) {
        chk?.body?.cancel?.().catch(() => {});
        sawTransientFail = true;
        continue;
      }
      const m3u8Text = await chk.text().catch(() => '');
      if (!m3u8Text.includes('#EXTM3U')) {
        sawTransientFail = true;
        continue;
      }

      let quality: VidTubeResult['quality'] = '1080p';
      if (/1920x1080|1080p/i.test(m3u8Text)) quality = '1080p';
      else if (/1280x720|720p/i.test(m3u8Text)) quality = '720p';
      else quality = 'Auto';

      const subtitles: EmbeddedSubtitleTrack[] = [];
      const seenUrl = new Set<string>();
      for (const tr of (json.tracks || []).filter((t) => t?.file && t.kind !== 'thumbnails')) {
        const safeSub = isSafeExternalUrl(tr.file || '');
        if (!safeSub || seenUrl.has(safeSub) || /\.ass(\?|$)/i.test(safeSub)) continue;
        const cls = classifyMegaPlaySubtitle(tr.label || '', safeSub);
        if (!cls) continue;
        seenUrl.add(safeSub);
        subtitles.push({ lang: cls.lang, srclang: cls.srclang, label: cls.name, url: safeSub });
      }

      const result: VidTubeResult = {
        rawM3u8Url,
        signedM3u8Url,
        referer: 'https://vidtube.site/',
        quality,
        subtitles,
        intro: json.intro && json.intro.end > json.intro.start ? json.intro : undefined,
        outro: json.outro && json.outro.end > json.outro.start ? json.outro : undefined,
      };
      setCached(cacheKey, result, 8 * 60 * 1000);
      return result;
    } catch {
      sawTransientFail = true;
      continue;
    }
  }

  // Only negative-cache when NO candidate had a data-id and there were no transient errors
  if (!sawDataId && !sawTransientFail && sawHttpMiss) {
    setCached(cacheKey, 'none', 30 * 1000);
  }
  return null;
}

/* ============================================================================
   SUBTÍTULOS GLOBALES (MEGAPLAY EXACTO + ANILIST/ARM/OPENSUBTITLES RESPLADO)
   ============================================================================ */

export const SUB_LANG_CATALOG: Record<string, { srclang: string; name: string; priority: number }> = {
  spa: { srclang: 'es', name: 'Español', priority: 1 },
  lat: { srclang: 'es-419', name: 'Español Latino', priority: 2 },
  ara: { srclang: 'ar', name: 'Árabe', priority: 3 },
  eng: { srclang: 'en', name: 'Inglés', priority: 4 },
  cat: { srclang: 'ca', name: 'Catalán', priority: 5 },
  por: { srclang: 'pt', name: 'Portugués', priority: 6 },
  pob: { srclang: 'pt-BR', name: 'Portugués (Brasil)', priority: 7 },
  fre: { srclang: 'fr', name: 'Francés', priority: 8 },
  fra: { srclang: 'fr', name: 'Francés', priority: 8 },
  ita: { srclang: 'it', name: 'Italiano', priority: 9 },
  ger: { srclang: 'de', name: 'Alemán', priority: 10 },
  deu: { srclang: 'de', name: 'Alemán', priority: 10 },
  jpn: { srclang: 'ja', name: 'Japonés', priority: 11 },
  rus: { srclang: 'ru', name: 'Ruso', priority: 12 },
  pol: { srclang: 'pl', name: 'Polaco', priority: 13 },
  zho: { srclang: 'zh', name: 'Chino', priority: 14 },
  chi: { srclang: 'zh', name: 'Chino', priority: 14 },
  kor: { srclang: 'ko', name: 'Coreano', priority: 15 },
  tur: { srclang: 'tr', name: 'Turco', priority: 16 },
  ind: { srclang: 'id', name: 'Indonesio', priority: 17 },
  vie: { srclang: 'vi', name: 'Vietnamita', priority: 18 },
  nld: { srclang: 'nl', name: 'Neerlandés', priority: 19 },
  dut: { srclang: 'nl', name: 'Neerlandés', priority: 19 },
  swe: { srclang: 'sv', name: 'Sueco', priority: 20 },
  srp: { srclang: 'sr', name: 'Serbio', priority: 21 },
  est: { srclang: 'et', name: 'Estonio', priority: 22 },
  hrv: { srclang: 'hr', name: 'Croata', priority: 23 },
  bul: { srclang: 'bg', name: 'Búlgaro', priority: 24 },
  fas: { srclang: 'fa', name: 'Persa', priority: 25 },
  msa: { srclang: 'ms', name: 'Malayo', priority: 26 },
  ben: { srclang: 'bn', name: 'Bengalí', priority: 27 },
};

export function srtToCleanVtt(rawText: string): string {
  const normalized = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!normalized) return 'WEBVTT\n\n';

  const cleanLine = (line: string) =>
    /opensubtitles\.org|opensubtitles\.com|advertise your product|subtitulado por.*www\.|subdivx\.com/i.test(line)
      ? ''
      : line.replace(/\{\\[^}]*\}/g, '');

  if (/^WEBVTT/i.test(normalized)) {
    return `${normalized.split('\n').map(cleanLine).join('\n')}\n`;
  }

  const out: string[] = ['WEBVTT', ''];
  for (const rawLine of normalized.split('\n')) {
    const line = cleanLine(rawLine);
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

export function parseSubtitleCueStarts(rawText: string): number[] {
  const out: number[] = [];
  const re = /(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{3})\s*-->/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(rawText || ''))) !== null) {
    const h = m[1] ? parseInt(m[1], 10) : 0;
    const min = parseInt(m[2], 10);
    const sec = parseInt(m[3], 10);
    const ms = parseInt(m[4], 10);
    const total = h * 3600 + min * 60 + sec + ms / 1000;
    if (Number.isFinite(total)) out.push(total);
  }
  return out;
}

export function computeSubtitleSyncMatch(
  targetStarts: number[],
  refStarts: number[]
): { offsetSec: number; score: number; coverageRatio: number } {
  if (targetStarts.length < 12 || refStarts.length < 12) {
    return { offsetSec: 0, score: 0, coverageRatio: 0 };
  }
  const coverageRatio =
    Math.min(targetStarts.length, refStarts.length) /
    Math.max(1, Math.max(targetStarts.length, refStarts.length));

  // Stage 1: Coarse 1-second integer histogram cross-correlation across [-120s, +120s]
  const refBins = new Set<number>();
  for (let i = 0; i < refStarts.length; i++) refBins.add(Math.round(refStarts[i]));

  let bestCoarseOffset = 0;
  let bestCoarseHits = -1;
  for (let off = -120; off <= 120; off++) {
    let hits = 0;
    for (let i = 0; i < targetStarts.length; i++) {
      const b = Math.round(targetStarts[i] + off);
      if (refBins.has(b) || refBins.has(b - 1) || refBins.has(b + 1)) hits++;
    }
    // Slight preference for smaller offset on exact ties
    if (hits > bestCoarseHits || (hits === bestCoarseHits && Math.abs(off) < Math.abs(bestCoarseOffset))) {
      bestCoarseHits = hits;
      bestCoarseOffset = off;
    }
  }

  // Stage 2: Fine 0.1-second refinement around coarse winner using sorted two-pointer match (<= 0.55s tolerance)
  const sortedRef = [...refStarts].sort((a, b) => a - b);
  const sortedTarget = [...targetStarts].sort((a, b) => a - b);
  let bestFineOffset = bestCoarseOffset;
  let bestFineScore = 0;
  let bestFineAvgErr = Infinity;

  for (let step = -15; step <= 15; step++) {
    const off = Math.round((bestCoarseOffset + step * 0.1) * 10) / 10;
    let j = 0;
    let matched = 0;
    let totalErr = 0;
    for (let i = 0; i < sortedTarget.length; i++) {
      const shifted = sortedTarget[i] + off;
      while (j < sortedRef.length && sortedRef[j] < shifted - 0.55) j++;
      if (j < sortedRef.length) {
        const err = Math.abs(sortedRef[j] - shifted);
        if (err <= 0.55) {
          matched++;
          totalErr += err;
        }
      }
    }
    const sc = matched / sortedTarget.length;
    const avgErr = matched > 0 ? totalErr / matched : Infinity;
    if (
      sc > bestFineScore ||
      (sc === bestFineScore && avgErr < bestFineAvgErr - 1e-6) ||
      (sc === bestFineScore && Math.abs(avgErr - bestFineAvgErr) <= 1e-6 && Math.abs(off) < Math.abs(bestFineOffset))
    ) {
      bestFineScore = sc;
      bestFineAvgErr = avgErr;
      bestFineOffset = off;
    }
  }

  return {
    offsetSec: Math.round(bestFineOffset * 10) / 10,
    score: Math.round(bestFineScore * 1000) / 1000,
    coverageRatio: Math.round(coverageRatio * 1000) / 1000,
  };
}

export function shiftVttContent(vttText: string, offsetSec: number): string {
  const deltaMs = Math.round((Number(offsetSec) || 0) * 1000);
  if (!deltaMs || !vttText) return vttText || 'WEBVTT\n\n';
  const parseTs = (ts: string) => {
    const parts = ts.replace(',', '.').split(':');
    if (parts.length === 3) {
      return (parseInt(parts[0], 10) * 3600 + parseInt(parts[1], 10) * 60 + parseFloat(parts[2])) * 1000;
    }
    return (parseInt(parts[0], 10) * 60 + parseFloat(parts[1])) * 1000;
  };
  const fmtTs = (ms: number) => {
    const safe = Math.max(0, Math.round(ms));
    const h = Math.floor(safe / 3600000);
    const m = Math.floor((safe % 3600000) / 60000);
    const s = Math.floor((safe % 60000) / 1000);
    const rem = safe % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(rem).padStart(3, '0')}`;
  };
  return String(vttText).replace(
    /((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})/g,
    (_full, a: string, b: string) => `${fmtTs(parseTs(a) + deltaMs)} --> ${fmtTs(parseTs(b) + deltaMs)}`
  );
}

export function rewriteHlsPlaylist(
  playlistText: string,
  baseUrl: string,
  referer: string
): { ok: true; body: string } | { ok: false; reason: string } {
  const lines = String(playlistText || '').split(/\r?\n/);

  // Filter out HEVC-only (#EXT-X-STREAM-INF ... CODECS="...hvc1/hev1...") variants in master playlists
  const hasStreamInf = lines.some((l) => /^#EXT-X-STREAM-INF:/i.test(l.trim()));
  let workingLines = lines;

  if (hasStreamInf) {
    const kept: string[] = [];
    let compatVariants = 0;
    let totalVariants = 0;
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (/^#EXT-X-STREAM-INF:/i.test(trimmed)) {
        totalVariants++;
        const nextLine = i + 1 < lines.length ? lines[i + 1] : '';
        if (isHevcOrUnsupportedCodecHint(trimmed) || isHevcOrUnsupportedCodecHint(nextLine)) {
          i++; // skip both #EXT-X-STREAM-INF and its URI line
          continue;
        }
        compatVariants++;
        kept.push(lines[i]);
        if (i + 1 < lines.length) {
          kept.push(lines[i + 1]);
          i++;
        }
      } else {
        kept.push(lines[i]);
      }
    }
    if (totalVariants > 0 && compatVariants === 0) {
      return { ok: false, reason: 'hevc_only_master_playlist' };
    }
    workingLines = kept;
  }

  const rewritten = workingLines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI=(["'])([^"']+)\1/gi, (_full, q: string, uriVal: string) => {
          try {
            const abs = new URL(uriVal, baseUrl).toString();
            return `URI=${q}${buildMediaProxyPath(abs, referer)}${q}`;
          } catch {
            return _full;
          }
        });
      }
      try {
        const abs = new URL(trimmed, baseUrl).toString();
        return buildMediaProxyPath(abs, referer);
      } catch {
        return line;
      }
    })
    .join('\n');

  return { ok: true, body: rewritten };
}

/* ============================================================================
   HANDLER UNIFICADO PARA /api/* (CLOUDFLARE WORKER & EXPRESS)
   ============================================================================ */

function detectBinaryVideoMimeFromBytes(bytes: Uint8Array, targetUrl: string): string | null {
  if (bytes.length < 8) return null;
  // MPEG-TS sync byte 0x47 at 0 and 188 (or 0)
  if (bytes[0] === 0x47 && (bytes.length < 189 || bytes[188] === 0x47)) {
    return 'video/mp2t';
  }
  // ISO BMFF (fMP4 init/media segments): bytes 4..7 == ftyp|moof|styp|moov|sidx|mdat|free
  const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  if (['ftyp', 'moof', 'styp', 'moov', 'sidx', 'mdat', 'free'].includes(box)) {
    return 'video/mp4';
  }
  if (/\.mp4(\?|#|$)/i.test(targetUrl)) return 'video/mp4';
  if (/\.webm(\?|#|$)/i.test(targetUrl)) return 'video/webm';
  if (/\.m4s(\?|#|$)/i.test(targetUrl)) return 'video/mp4';
  if (/\.ts(\?|#|$)/i.test(targetUrl)) return 'video/mp2t';
  return null;
}

function isProbablyHtmlError(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 128)).trim().toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<?xml');
}

async function fetchJikanFallbackAnime(slug: string) {
  const cleanQuery = stripVariantSuffix(slug).replace(/-/g, ' ').trim();
  const res = await fetchJsonUpstream<{
    data?: Array<{
      mal_id: number;
      title: string;
      title_japanese?: string;
      synopsis?: string;
      type?: string;
      year?: number;
      status?: string;
      score?: number;
      episodes?: number;
      genres?: Array<{ name: string }>;
      images?: { jpg?: { large_image_url?: string; image_url?: string } };
    }>;
  }>(`${UPSTREAM.jikan}/anime?q=${encodeURIComponent(cleanQuery)}&limit=1`);
  const item = res?.data?.[0];
  if (!item) return null;
  const totalEps = Math.min(200, Math.max(1, Number(item.episodes) || 12));
  return {
    slug,
    title: item.title,
    alternative_titles: item.title_japanese ? [item.title_japanese] : [],
    cover: item.images?.jpg?.large_image_url || item.images?.jpg?.image_url || '',
    synopsis: item.synopsis || 'Información obtenida desde MyAnimeList.',
    type: item.type || 'TV Anime',
    year: item.year || undefined,
    status: item.status || '',
    rating: item.score ? String(item.score) : undefined,
    malId: item.mal_id,
    genres: (item.genres || []).map((g) => g.name),
    episodes: Array.from({ length: totalEps }, (_, i) => ({ number: i + 1 })),
    related: [],
  };
}

async function parseAnimeAv1HtmlDetail(slug: string) {
  const html = await fetchTextUpstream(`${UPSTREAM.catSite}/media/${encodeURIComponent(slug)}`, {}, 6500);
  const titleM =
    html.match(/<h1[^>]*>([^<]+)<\/h1>/i) ||
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const rawTitle = decodeHtmlEntities(titleM?.[1] || slug.replace(/-/g, ' ')).replace(/\s*\|\s*AnimeAV1.*$/i, '');
  const descM = html.match(/<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']+)["']/i);
  const imgM = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);

  const epSet = new Set<number>();
  const epRe = new RegExp(`/media/${escapeRegex(slug)}/(\\d+)`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = epRe.exec(html)) !== null) {
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > 0 && n < 5000) epSet.add(n);
  }
  const episodes = [...epSet].sort((a, b) => a - b).map((number) => ({ number }));

  return {
    slug,
    title: rawTitle || slug.replace(/-/g, ' '),
    alternative_titles: [],
    cover: imgM?.[1] || '',
    synopsis: decodeHtmlEntities(descM?.[1] || 'Ver todos los episodios en español en BY_MONTA.'),
    type: 'TV Anime',
    genres: [],
    episodes: episodes.length ? episodes : [{ number: 1 }],
    related: [],
  };
}

export async function handleApiRequest(request: Request, url: URL): Promise<Response> {
  const pathname = url.pathname;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key, Range, Accept',
      },
    });
  }

  if (pathname === '/api/health') {
    return jsonResponse({ ok: true, service: 'bymonta-api', ts: Date.now() });
  }

  /* -------------------------------------------------------------------------
     PROXY DE IMÁGENES
     ------------------------------------------------------------------------- */
  if (pathname === '/api/proxy/image') {
    const targetUrl = isSafeExternalUrl(url.searchParams.get('url') || '');
    if (!targetUrl) return new Response('Invalid image URL', { status: 400 });
    try {
      const upstream = await fetchWithTimeout(
        targetUrl,
        {
          headers: {
            'User-Agent': BROWSER_UA,
            Referer: new URL(targetUrl).origin + '/',
            Accept: 'image/*,*/*;q=0.8',
          },
        },
        9000
      );
      if (!upstream.ok) return new Response(`Upstream ${upstream.status}`, { status: upstream.status });
      return new Response(upstream.body, {
        status: 200,
        headers: {
          'Content-Type': upstream.headers.get('content-type') || 'image/jpeg',
          'Cache-Control': 'public, max-age=86400',
          'Access-Control-Allow-Origin': '*',
        },
      });
    } catch (err) {
      return new Response((err as Error)?.message || 'Image error', { status: 502 });
    }
  }

  /* -------------------------------------------------------------------------
     PROXY DE MEDIA (RANGE 206 + REESCRITURA M3U8 + FILTRO HEVC + ANTI-HTML)
     ------------------------------------------------------------------------- */
  if (pathname === '/api/proxy/media') {
    const targetUrl = isSafeExternalUrl(url.searchParams.get('url') || '');
    const rawRef = url.searchParams.get('ref') || '';
    if (!targetUrl) return new Response('Invalid media URL', { status: 400 });

    const referer = isSafeExternalUrl(rawRef) || new URL(targetUrl).origin + '/';
    const headers: Record<string, string> = {
      'User-Agent': BROWSER_UA,
      Referer: referer,
      Origin: new URL(referer).origin,
      Accept: '*/*',
      'Sec-Fetch-Dest': 'empty',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Site': new URL(referer).origin === new URL(targetUrl).origin ? 'same-origin' : 'cross-site',
    };
    const rangeHdr = request.headers.get('range');
    if (rangeHdr) headers.Range = rangeHdr;

    try {
      let upstream = await fetchWithTimeout(targetUrl, { headers }, 20000);
      // Some video CDNs reject requests when Origin is present; retry once without Origin
      if (upstream.status === 403 && headers.Origin) {
        const retryHeaders = { ...headers };
        delete retryHeaders.Origin;
        delete retryHeaders['Sec-Fetch-Site'];
        delete retryHeaders['Sec-Fetch-Mode'];
        upstream = await fetchWithTimeout(targetUrl, { headers: retryHeaders }, 15000);
      }
      if (!upstream.ok && upstream.status !== 206) {
        return new Response(`Upstream returned ${upstream.status}`, {
          status: upstream.status,
          headers: { 'Access-Control-Allow-Origin': '*' },
        });
      }

      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      const targetPathname = new URL(targetUrl).pathname.toLowerCase();
      const looksLikePlaylistUrl =
        /mpegurl/i.test(ct) ||
        /\.m3u8(\?|#|$)/i.test(targetUrl) ||
        targetPathname.startsWith('/m3u8/');

      if (looksLikePlaylistUrl) {
        const text = await upstream.text();
        if (!text.includes('#EXTM3U')) {
          return new Response('Upstream returned non-M3U8 content', {
            status: 502,
            headers: { 'Access-Control-Allow-Origin': '*' },
          });
        }
        const baseUrl = upstream.url || targetUrl;
        const rw = rewriteHlsPlaylist(text, baseUrl, referer);
        if (!rw.ok) {
          return new Response('Incompatible codec (HEVC-only stream)', {
            status: 415,
            headers: { 'Access-Control-Allow-Origin': '*' },
          });
        }
        return new Response(rw.body, {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Cache-Control': 'no-store',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
          },
        });
      }

      // Inspect non-playlist responses that claim to be text/html (or disguised segments like zilla init.html / 000.html)
      const isHtmlContentType = ct.includes('text/html') || ct.includes('application/xhtml');
      if (isHtmlContentType) {
        const buf = new Uint8Array(await upstream.arrayBuffer());
        if (!buf.byteLength || isProbablyHtmlError(buf)) {
          return new Response('Upstream returned HTML error page instead of media', {
            status: 502,
            headers: { 'Access-Control-Allow-Origin': '*' },
          });
        }
        const detectedMime = detectBinaryVideoMimeFromBytes(buf, targetUrl) || 'video/mp4';
        const outHeaders = new Headers();
        outHeaders.set('Content-Type', detectedMime);
        outHeaders.set('Content-Length', String(buf.byteLength));
        outHeaders.set('Accept-Ranges', 'bytes');
        outHeaders.set('Access-Control-Allow-Origin', '*');
        outHeaders.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
        outHeaders.set('Cache-Control', 'public, max-age=600');
        return new Response(buf, { status: upstream.status, headers: outHeaders });
      }

      const outHeaders = new Headers();
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const v = upstream.headers.get(h);
        if (v) outHeaders.set(h, v);
      }
      // Some HLS CDNs disguise MPEG-TS segments as `text/vnd.trolltech.linguist`, `octet-stream`, `image/*`, `text/css`, or `javascript`.
      const isDisguisedSegment =
        /\/seg-\d+[^/]*\.(jpg|jpeg|png|webp|gif|html|htm|js|mjs|css|txt|ico)(\?|#|$)/i.test(targetUrl) ||
        ct.includes('image/') ||
        ct.includes('text/css') ||
        ct.includes('javascript') ||
        ct.includes('ecmascript');
      if (!ct || ct.includes('octet-stream') || ct === 'binary/octet-stream' || ct.includes('trolltech.linguist') || isDisguisedSegment) {
        if (ct.includes('trolltech.linguist') || isDisguisedSegment || /\.ts(\?|#|$)/i.test(targetUrl)) {
          outHeaders.set('Content-Type', 'video/mp2t');
        } else if (/\.mp4(\?|#|$)/i.test(targetUrl) || /\.m4s(\?|#|$)/i.test(targetUrl)) {
          outHeaders.set('Content-Type', 'video/mp4');
        } else if (/\.webm(\?|#|$)/i.test(targetUrl)) {
          outHeaders.set('Content-Type', 'video/webm');
        } else {
          outHeaders.set('Content-Type', 'video/mp4');
        }
      }
      if (!outHeaders.has('accept-ranges')) outHeaders.set('Accept-Ranges', 'bytes');
      outHeaders.set('Access-Control-Allow-Origin', '*');
      outHeaders.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
      outHeaders.set('Cache-Control', 'public, max-age=600');

      return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
    } catch (err) {
      return new Response((err as Error)?.message || 'Media proxy error', {
        status: 502,
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    }
  }

  /* -------------------------------------------------------------------------
     EXTRACTOR DE EPISODIOS + DIAGNÓSTICOS DE PROVEEDORES
     ------------------------------------------------------------------------- */
  if (pathname === '/api/episode/resolve') {
    const slug = (url.searchParams.get('slug') || '').trim();
    const ep = Math.max(1, parseInt(url.searchParams.get('ep') || '1', 10) || 1);
    const title = (url.searchParams.get('title') || '').trim();
    const rawAudio = (url.searchParams.get('audio') || 'auto').trim();
    const reqAudio: AudioLangId | 'auto' =
      rawAudio === 'jp-sub' || rawAudio === 'es-lat' || rawAudio === 'es-cast' || rawAudio === 'ar'
        ? rawAudio
        : 'auto';
    const rawMalId = parseInt(url.searchParams.get('malId') || '', 10);
    const malIdHint = Number.isFinite(rawMalId) && rawMalId > 0 ? rawMalId : null;
    const forceRefresh =
      url.searchParams.get('fresh') === '1' ||
      url.searchParams.get('refresh') === '1' ||
      url.searchParams.get('force') === '1';

    if (!slug) return jsonResponse({ success: false, message: 'Slug requerido' }, 400);
    try {
      const data = await resolveEpisodeForAllTracks({
        slug,
        ep,
        title,
        requestedAudio: reqAudio,
        malIdHint,
        forceRefresh,
      });
      const res = jsonResponse({ success: true, data });
      res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res;
    } catch (err) {
      return jsonResponse(
        { success: false, message: (err as Error)?.message || 'Error resolviendo stream del episodio' },
        500
      );
    }
  }

  /* -------------------------------------------------------------------------
     SUBTÍTULOS AUTOMÁTICOS (SERIES, PELÍCULAS Y OVAS -> WEBVTT + ES/AR SIEMPRE)
     ------------------------------------------------------------------------- */
  if (pathname === '/api/subtitles') {
    let malId = (url.searchParams.get('malId') || '').trim();
    const title = (url.searchParams.get('title') || '').trim();
    const formatHint = (url.searchParams.get('format') || '').trim().toUpperCase();
    const rawSeasonParam = parseInt(url.searchParams.get('season') || '1', 10) || 1;
    const ep = Math.max(1, parseInt(url.searchParams.get('ep') || '1', 10) || 1);

    // Auto-detect season number from titles like "Black Clover 2nd Season", "Season 3", "Temporada 2", "S2"
    const detectSeasonFromTitle = (t: string): number => {
      const m =
        t.match(/\b(\d+)(?:st|nd|rd|th)\s+season\b/i) ||
        t.match(/\b(?:season|temporada)\s*(\d+)\b/i) ||
        t.match(/\bs(\d+)\b/i);
      if (m?.[1]) {
        const n = parseInt(m[1], 10);
        if (n >= 1 && n <= 20) return n;
      }
      if (/\b(?:iv)\b/i.test(t)) return 4;
      if (/\b(?:iii)\b/i.test(t)) return 3;
      if (/\b(?:ii)\b/i.test(t)) return 2;
      return 1;
    };
    const season = rawSeasonParam > 1 ? rawSeasonParam : detectSeasonFromTitle(title);

    const cacheKey = `subs-v5:${malId}:${title.toLowerCase()}:${formatHint}:${season}:${ep}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return jsonResponse(cached);

    try {
      let detectedFormat = formatHint;
      let anilistId: number | null = null;
      // Only resolve AniList/Jikan when malId is missing (keeps /api/subtitles at ~30ms when malId is known!)
      if (!malId && title) {
        const ctx = await resolveGlobalAnimeContext('', title);
        if (!malId && ctx.malId) malId = String(ctx.malId);
        if (ctx.anilistId) anilistId = ctx.anilistId;
        if (!detectedFormat && ctx.format !== 'UNKNOWN') detectedFormat = ctx.format;
      }

      if (!malId && !anilistId) {
        return jsonResponse({ success: true, tracks: [], reason: 'no_mal_id', likelyHardsub: true });
      }

      // 1) Fast exact-sync subtitles in parallel: MegaPlay (ES/LA/EN/PT/AR) + Anime4Up-S2 (native synced AR!)
      const [mp, a4uS2] = await Promise.all([
        resolveMegaPlayData(malId ? Number(malId) : null, anilistId, ep),
        resolveAnime4UpS2Data(malId ? Number(malId) : null, ep),
      ]);
      const combinedNativeSubs: EmbeddedSubtitleTrack[] = [];
      const seenNativeSub = new Set<string>();
      for (const s of [...(a4uS2?.subtitles || []), ...(mp?.subtitles || [])]) {
        const k = `${s.srclang}:${s.url}`;
        if (!s?.url || seenNativeSub.has(k)) continue;
        seenNativeSub.add(k);
        combinedNativeSubs.push(s);
      }
      if (combinedNativeSubs.length > 0) {
        const mpTracks: Array<{
          id: string;
          lang: string;
          srclang: string;
          label: string;
          baseLabel: string;
          priority: number;
          rawUrl: string;
          vttUrl: string;
          autoTranslated?: boolean;
          syncScore: number;
          autoOffsetSec: number;
          coverageRatio: number;
          recommended: boolean;
        }> = [];
        const langCount = new Map<string, number>();
        for (let i = 0; i < combinedNativeSubs.length; i++) {
          const s = combinedNativeSubs[i];
          const n = (langCount.get(s.srclang) || 0) + 1;
          langCount.set(s.srclang, n);
          const pr = s.srclang === 'es' ? 1 : s.srclang === 'es-419' ? 2 : s.srclang === 'ar' ? 3 : s.srclang === 'en' ? 4 : 10;
          const cleanLabel = n > 1 ? `${s.label.replace(/\s*#\d+$/, '')} #${n}` : s.label;
          mpTracks.push({
            id: `mp-${s.srclang}-${n}-${i}`,
            lang: s.lang,
            srclang: s.srclang,
            label: cleanLabel,
            baseLabel: cleanLabel,
            priority: pr,
            rawUrl: s.url,
            vttUrl: `/api/subtitles/vtt?url=${encodeURIComponent(s.url)}`,
            syncScore: 1,
            autoOffsetSec: 0,
            coverageRatio: 1,
            recommended: false,
          });
        }
        const natEs = mpTracks.find((t) => t.srclang === 'es-419') || mpTracks.find((t) => t.srclang === 'es');
        const natAr = mpTracks.find((t) => t.srclang === 'ar');
        const natEn = mpTracks.find((t) => t.srclang === 'en');
        let recEsId = natEs?.id || '';
        let recArId = natAr?.id || '';
        if (natEs) {
          natEs.recommended = true;
          natEs.label = `${natEs.baseLabel} ✓ Sync`;
        } else {
          const src = natEn || natAr || mpTracks[0];
          if (src) {
            const tr = {
              id: `mp-auto-es-${src.id}`,
              lang: 'spa',
              srclang: 'es',
              label: `Español (Sync ${src.baseLabel})`,
              baseLabel: 'Español',
              priority: 1,
              rawUrl: src.rawUrl,
              vttUrl: `/api/subtitles/vtt?url=${encodeURIComponent(src.rawUrl)}&tl=es`,
              autoTranslated: true,
              syncScore: 1,
              autoOffsetSec: 0,
              coverageRatio: 1,
              recommended: true,
            };
            mpTracks.push(tr);
            recEsId = tr.id;
          }
        }
        if (natAr) {
          natAr.recommended = true;
          natAr.label = `${natAr.baseLabel} ✓ Sync`;
        } else {
          const src = natEs || natEn || mpTracks[0];
          if (src) {
            const tr = {
              id: `mp-auto-ar-${src.id}`,
              lang: 'ara',
              srclang: 'ar',
              label: `Árabe (Sync ${src.baseLabel})`,
              baseLabel: 'Árabe',
              priority: 3,
              rawUrl: src.rawUrl,
              vttUrl: `/api/subtitles/vtt?url=${encodeURIComponent(src.rawUrl)}&tl=ar`,
              autoTranslated: true,
              syncScore: 1,
              autoOffsetSec: 0,
              coverageRatio: 1,
              recommended: true,
            };
            mpTracks.push(tr);
            recArId = tr.id;
          }
        }
        mpTracks.sort((a, b) => {
          if (a.id === recEsId) return -1;
          if (b.id === recEsId) return 1;
          if (a.id === recArId) return -1;
          if (b.id === recArId) return 1;
          return a.priority - b.priority;
        });
        const mpPayload = {
          success: true,
          source: a4uS2?.subtitles?.length ? 'a4u-megaplay-exact' : 'megaplay-exact',
          malId,
          season,
          format: detectedFormat || 'UNKNOWN',
          likelyHardsub: false,
          hasNativeArabic: Boolean(natAr),
          recommendedArId: recArId,
          recommendedEsId: recEsId,
          tracks: mpTracks.map(({ baseLabel: _b, ...rest }) => rest),
        };
        setCached(cacheKey, mpPayload, 20 * 60 * 1000);
        return jsonResponse(mpPayload);
      }

      if (!malId) {
        return jsonResponse({ success: true, tracks: [], reason: 'no_mal_id', likelyHardsub: true });
      }

      const armData = await fetchJsonUpstream<{ imdb?: string }>(
        `${UPSTREAM.arm}/api/v2/ids?source=myanimelist&id=${encodeURIComponent(malId)}`,
        {},
        4500
      ).catch(() => null);
      const imdb = armData?.imdb || '';
      if (!imdb) {
        return jsonResponse({ success: true, tracks: [], malId, reason: 'no_imdb_id', likelyHardsub: true });
      }

      type StremioSubResp = { subtitles?: Array<{ id?: string; url?: string; lang?: string; subtitleFileName?: string }> };
      const querySubEndpoint = (path: string) =>
        fetchJsonUpstream<StremioSubResp>(`${UPSTREAM.subs}${path}`, {}, 5500).catch(() => null);

      const isMovie = detectedFormat === 'MOVIE' || /movie|pelicula|película/i.test(detectedFormat);
      const isExplicitSequelTitle = /\b(?:\d+(?:st|nd|rd|th)\s+season|(?:season|temporada)\s*[2-9]\d*|s[2-9]\d*|ii|iii|iv)\b/i.test(title);
      const collectedSubs: Array<{ id?: string; url?: string; lang?: string; subtitleFileName?: string }> = [];
      const seenSubUrls = new Set<string>();
      const mergeSubs = (resp: StremioSubResp | null) => {
        for (const s of resp?.subtitles || []) {
          const u = isSafeExternalUrl(s?.url || '');
          if (!u || seenSubUrls.has(u)) continue;
          seenSubUrls.add(u);
          collectedSubs.push(s);
        }
      };

      if (isMovie) {
        mergeSubs(await querySubEndpoint(`/subtitles/movie/${encodeURIComponent(imdb)}.json`));
        if (!collectedSubs.length) {
          mergeSubs(await querySubEndpoint(`/subtitles/series/${encodeURIComponent(imdb)}:1:${ep}.json`));
        }
      } else {
        mergeSubs(await querySubEndpoint(`/subtitles/series/${encodeURIComponent(imdb)}:${season}:${ep}.json`));
        const hasEs = collectedSubs.some((s) => /^(spa|lat|es)$/i.test(String(s.lang || '')));
        const hasAr = collectedSubs.some((s) => /^(ara|ar)$/i.test(String(s.lang || '')));
        // NEVER pull Season 1 (e.g. 2017 Black Clover) subtitles into an explicit sequel season (e.g. 2026 2nd Season)!
        if ((!collectedSubs.length || (!hasEs && !hasAr)) && season !== 1 && !isExplicitSequelTitle) {
          mergeSubs(await querySubEndpoint(`/subtitles/series/${encodeURIComponent(imdb)}:1:${ep}.json`));
        }
        if (!collectedSubs.length && ep === 1) {
          mergeSubs(await querySubEndpoint(`/subtitles/movie/${encodeURIComponent(imdb)}.json`));
        }
      }

      const tracks: Array<{
        id: string;
        lang: string;
        srclang: string;
        label: string;
        priority: number;
        rawUrl: string;
        vttUrl: string;
        autoTranslated?: boolean;
        syncScore?: number;
        autoOffsetSec?: number;
        coverageRatio?: number;
        recommended?: boolean;
      }> = [];
      const countByLang = new Map<string, number>();

      for (const s of collectedSubs) {
        const code = String(s?.lang || '').toLowerCase().trim();
        const rawUrl = isSafeExternalUrl(s?.url || '');
        if (!rawUrl || !code) continue;
        const meta = SUB_LANG_CATALOG[code] || { srclang: code.slice(0, 2), name: code.toUpperCase(), priority: 50 };
        const isPriorityLang = meta.srclang === 'ar' || meta.srclang === 'es' || meta.srclang === 'es-419';
        const cap = isPriorityLang ? 8 : meta.srclang === 'en' ? 3 : 2;
        const n = (countByLang.get(meta.srclang) || 0) + 1;
        if (n > cap) continue;
        countByLang.set(meta.srclang, n);
        tracks.push({
          id: `${code}-${n}-${s?.id || tracks.length}`,
          lang: code,
          srclang: meta.srclang,
          label: n > 1 || isPriorityLang ? `${meta.name} #${n}` : meta.name,
          priority: meta.priority,
          rawUrl,
          vttUrl: `/api/subtitles/vtt?url=${encodeURIComponent(rawUrl)}`,
        });
      }

      // Automatic Reference Cross-Correlation Engine:
      // Compares native Arabic tracks against the WebDL/Crunchyroll reference track (ES -> EN -> JA)
      // to detect & auto-correct constant timing offsets OR automatically reject broken/wrong-episode uploads!
      const refTrack =
        tracks.find((t) => (t.srclang === 'es' || t.srclang === 'es-419') && !t.autoTranslated) ||
        tracks.find((t) => t.srclang === 'en' && !t.autoTranslated) ||
        tracks.find((t) => t.srclang === 'ja' && !t.autoTranslated) ||
        null;

      const nativeArabicTracks = tracks.filter((t) => t.srclang === 'ar' && !t.autoTranslated);
      let refStarts: number[] = [];
      if (refTrack && nativeArabicTracks.length > 0) {
        const toProbe = [refTrack, ...nativeArabicTracks.slice(0, 3)];
        const fetched = await Promise.all(
          toProbe.map(async (tr) => {
            try {
              const tCacheKey = `rawsub:${tr.rawUrl}`;
              let raw = getCached<string>(tCacheKey);
              if (!raw) {
                raw = await fetchTextUpstream(tr.rawUrl, {}, 4500);
                setCached(tCacheKey, raw, 30 * 60 * 1000);
              }
              return { id: tr.id, starts: parseSubtitleCueStarts(raw) };
            } catch {
              return { id: tr.id, starts: [] as number[] };
            }
          })
        );
        const refHit = fetched.find((f) => f.id === refTrack.id);
        refStarts = refHit?.starts || [];
        if (refStarts.length >= 12) {
          for (const tr of nativeArabicTracks.slice(0, 3)) {
            const hit = fetched.find((f) => f.id === tr.id);
            if (!hit || hit.starts.length < 12) continue;
            const match = computeSubtitleSyncMatch(hit.starts, refStarts);
            tr.syncScore = match.score;
            tr.autoOffsetSec = match.offsetSec;
            tr.coverageRatio = match.coverageRatio;
            // Apply automatic server-side timing shift when the release is reliably matched but offset
            if (match.score >= 0.72 && match.coverageRatio >= 0.72 && Math.abs(match.offsetSec) >= 0.4 && Math.abs(match.offsetSec) <= 30) {
              tr.vttUrl = `/api/subtitles/vtt?url=${encodeURIComponent(tr.rawUrl)}&off=${match.offsetSec}`;
            }
          }
        }
      }

      // Guarantee multiple Español (es) AND Árabe (ar) versions + pick the single BEST auto-synced winner
      let recommendedArId = '';
      let recommendedEsId = '';

      if (tracks.length > 0) {
        const nativeSpanish = tracks.filter((t) => (t.srclang === 'es' || t.srclang === 'es-419') && !t.autoTranslated);
        const nativeArabic = tracks.filter((t) => t.srclang === 'ar' && !t.autoTranslated);
        const nativeEnglish = tracks.filter((t) => t.srclang === 'en' && !t.autoTranslated);
        const otherSources = tracks.filter((t) => !t.autoTranslated && (t.srclang === 'fr' || t.srclang === 'it' || t.srclang === 'pt-BR' || t.srclang === 'pt' || t.srclang === 'ja'));

        const addAutoVersion = (target: 'es' | 'ar', src: (typeof tracks)[number], note: string) => {
          const exists = tracks.find((t) => t.srclang === target && t.autoTranslated && t.rawUrl === src.rawUrl);
          if (exists) return exists;
          const nextNum = tracks.filter((t) => t.srclang === target).length + 1;
          const baseName = target === 'ar' ? 'Árabe' : 'Español';
          const created = {
            id: `auto-${target}-${src.id}`,
            lang: target === 'ar' ? 'ara' : 'spa',
            srclang: target,
            label: `${baseName} #${nextNum} (${note})`,
            priority: target === 'es' ? 2 : 5,
            rawUrl: src.rawUrl,
            vttUrl: `/api/subtitles/vtt?url=${encodeURIComponent(src.rawUrl)}&tl=${target}`,
            autoTranslated: true,
            syncScore: 1,
            autoOffsetSec: 0,
            coverageRatio: 1,
            recommended: false,
          };
          tracks.push(created);
          return created;
        };

        if (nativeSpanish.length === 0) {
          const bestSrc = nativeEnglish[0] || nativeArabic[0] || otherSources[0] || tracks[0];
          if (bestSrc) {
            const c = addAutoVersion('es', bestSrc, `Sync ${bestSrc.label}`);
            c.recommended = true;
            recommendedEsId = c.id;
          }
        } else {
          nativeSpanish[0].recommended = true;
          recommendedEsId = nativeSpanish[0].id;
          if (nativeSpanish.length < 2 && nativeEnglish[0]) {
            addAutoVersion('es', nativeEnglish[0], 'Sync EN');
          }
        }

        // Rank native Arabic tracks by sync accuracy + coverage; auto-reject shifted/truncated ones in favor of Sync ES/EN!
        const goldNativeAr = nativeArabic
          .filter((t) => (t.syncScore ?? 0) >= 0.72 && (t.coverageRatio ?? 0) >= 0.72 && Math.abs(t.autoOffsetSec ?? 0) <= 30)
          .sort((a, b) => (b.syncScore ?? 0) - (a.syncScore ?? 0) || Math.abs(a.autoOffsetSec ?? 0) - Math.abs(b.autoOffsetSec ?? 0));

        if (goldNativeAr.length > 0) {
          goldNativeAr[0].recommended = true;
          goldNativeAr[0].label = `${goldNativeAr[0].label} ✓ Sync`;
          recommendedArId = goldNativeAr[0].id;
          // Also keep ES-synced fallback available if desired
          if (nativeArabic.length < 2 && nativeSpanish[0]) addAutoVersion('ar', nativeSpanish[0], 'Sync ES');
        } else {
          // No native Arabic track passed strict sync validation -> auto-promote exact 1:1 Sync ES (or Sync EN) Arabic track!
          const syncEsAr = nativeSpanish[0] ? addAutoVersion('ar', nativeSpanish[0], 'Sync ES ✓') : null;
          const syncEnAr = nativeEnglish[0] ? addAutoVersion('ar', nativeEnglish[0], 'Sync EN ✓') : null;
          const fallbackAr = !syncEsAr && !syncEnAr ? addAutoVersion('ar', otherSources[0] || tracks[0], 'Sync Auto ✓') : null;
          const winner = syncEsAr || syncEnAr || fallbackAr;
          if (winner) {
            winner.recommended = true;
            recommendedArId = winner.id;
          }
        }
      }

      const priorityOverride = (t: (typeof tracks)[number]) => {
        if (t.id === recommendedEsId) return 0;
        if (t.id === recommendedArId) return 1;
        if (t.srclang === 'es') return t.autoTranslated ? 3 : 2;
        if (t.srclang === 'es-419') return 4;
        if (t.srclang === 'ar') return t.autoTranslated ? 6 : 5;
        return t.priority + 10;
      };
      tracks.sort((a, b) => priorityOverride(a) - priorityOverride(b) || (b.syncScore ?? 0) - (a.syncScore ?? 0) || a.label.localeCompare(b.label));

      const payload = {
        success: true,
        malId,
        imdb,
        season,
        format: detectedFormat || 'UNKNOWN',
        likelyHardsub: tracks.length === 0,
        recommendedArId,
        recommendedEsId,
        tracks,
      };
      setCached(cacheKey, payload, 20 * 60 * 1000);
      return jsonResponse(payload);
    } catch {
      return jsonResponse({ success: true, tracks: [], likelyHardsub: true });
    }
  }

  if (pathname === '/api/subtitles/vtt') {
    const rawUrl = isSafeExternalUrl(url.searchParams.get('url') || '');
    const tlRaw = (url.searchParams.get('tl') || '').trim().toLowerCase();
    const targetLang = tlRaw === 'ar' || tlRaw === 'es' ? tlRaw : '';
    const rawOff = parseFloat(url.searchParams.get('off') || '0');
    const offsetSec = Number.isFinite(rawOff) ? Math.max(-120, Math.min(120, Math.round(rawOff * 10) / 10)) : 0;
    if (!rawUrl) return new Response('WEBVTT\n\n', { status: 400 });
    const cacheKey = `vtt-v5:${rawUrl}:${targetLang || 'orig'}:${offsetSec}`;
    const cached = getCached<string>(cacheKey);
    if (cached) {
      return new Response(cached, {
        status: 200,
        headers: {
          'Content-Type': 'text/vtt; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
    try {
      const subHeaders: Record<string, string> = /mysubsplay|megaplay/i.test(rawUrl)
        ? { Referer: 'https://megaplay.buzz/', Origin: 'https://megaplay.buzz' }
        : /animee4up|anime4up|xnvnex/i.test(rawUrl)
          ? { Referer: `${UPSTREAM.a4uS2}/` }
          : {};
      const text = await fetchTextUpstream(rawUrl, subHeaders, 9000);
      let vtt = srtToCleanVtt(text);
      if (!vtt.includes('-->')) {
        return new Response('WEBVTT\n\n', {
          status: 502,
          headers: { 'Content-Type': 'text/vtt; charset=utf-8', 'Access-Control-Allow-Origin': '*' },
        });
      }
      if (Math.abs(offsetSec) >= 0.1) {
        vtt = shiftVttContent(vtt, offsetSec);
      }

      let translatedChunks = 0;
      if (targetLang) {
        const blocks = vtt.replace(/^WEBVTT[^\n]*\n+/, '').split(/\n{2,}/);
        const parsedCues: Array<{ timing: string; text: string }> = [];
        const passthrough: string[] = [];
        for (const blk of blocks) {
          const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
          if (!lines.length) continue;
          const timeIdx = lines.findIndex((l) => l.includes('-->'));
          if (timeIdx === -1) {
            passthrough.push(lines.join('\n'));
            continue;
          }
          const timing = lines[timeIdx];
          const cueText = lines.slice(timeIdx + 1).join('\n').replace(/<[^>]+>/g, '').trim();
          if (cueText) parsedCues.push({ timing, text: cueText });
        }

        if (parsedCues.length > 0) {
          const SEP = '\n\u2063\u2063\u2063\n';
          const SEP_RE = /\n?\s*\u2063{2,}\s*\n?/;
          const MAX_CHARS = 3500;
          const chunks: Array<Array<{ idx: number; text: string }>> = [];
          let curChunk: Array<{ idx: number; text: string }> = [];
          let curLen = 0;

          parsedCues.forEach((cue, idx) => {
            const cleanText = cue.text.replace(/\n/g, ' ');
            if (curChunk.length && curLen + cleanText.length + 6 > MAX_CHARS) {
              chunks.push(curChunk);
              curChunk = [];
              curLen = 0;
            }
            curChunk.push({ idx, text: cleanText });
            curLen += cleanText.length + 6;
          });
          if (curChunk.length) chunks.push(curChunk);

          const translatedTexts = parsedCues.map((c) => c.text);
          const workChunks = chunks.slice(0, 35);
          const translateChunkText = async (joined: string): Promise<string> => {
            try {
              const trRes = await fetchWithTimeout(
                `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t`,
                {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    'User-Agent': BROWSER_UA,
                  },
                  body: new URLSearchParams({ q: joined }).toString(),
                },
                8000
              );
              if (trRes.ok) {
                const data = (await trRes.json()) as unknown[][];
                const full = Array.isArray(data?.[0])
                  ? data[0].map((seg) => (Array.isArray(seg) ? String(seg[0] || '') : '')).join('')
                  : '';
                if (full) return full;
              }
            } catch {
              // fallback below
            }
            try {
              const altRes = await fetchWithTimeout(
                `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${targetLang}`,
                {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    'User-Agent': BROWSER_UA,
                  },
                  body: new URLSearchParams({ q: joined }).toString(),
                },
                8000
              );
              if (altRes.ok) {
                const altData = (await altRes.json()) as unknown;
                if (Array.isArray(altData)) {
                  const first = altData[0];
                  if (typeof first === 'string') return first;
                  if (Array.isArray(first)) return String(first[0] || '');
                }
              }
            } catch {
              // keep original cue text on transient failure
            }
            return '';
          };

          const CONCURRENCY = 3;
          for (let i = 0; i < workChunks.length; i += CONCURRENCY) {
            const batch = workChunks.slice(i, i + CONCURRENCY);
            await Promise.all(
              batch.map(async (chunk) => {
                const joined = chunk.map((c) => c.text).join(SEP);
                const full = await translateChunkText(joined);
                if (!full) return;
                const parts = full.split(SEP_RE);
                if (parts.length === chunk.length) {
                  let chunkChanged = false;
                  chunk.forEach((c, idxInChunk) => {
                    const clean = parts[idxInChunk].trim();
                    if (clean) {
                      translatedTexts[c.idx] = clean;
                      chunkChanged = true;
                    }
                  });
                  if (chunkChanged) translatedChunks += 1;
                }
              })
            );
            if (i + CONCURRENCY < workChunks.length) {
              await new Promise((r) => setTimeout(r, 50));
            }
          }

          const rebuilt = ['WEBVTT', ''];
          parsedCues.forEach((cue, idx) => {
            rebuilt.push(cue.timing);
            rebuilt.push(translatedTexts[idx]);
            rebuilt.push('');
          });
          vtt = rebuilt.join('\n');
        }
      }

      const shouldCache = !targetLang || translatedChunks > 0;
      if (shouldCache) {
        setCached(cacheKey, vtt, 30 * 60 * 1000);
      }
      return new Response(vtt, {
        status: 200,
        headers: {
          'Content-Type': 'text/vtt; charset=utf-8',
          'Cache-Control': shouldCache ? 'public, max-age=3600' : 'no-store',
          'Access-Control-Allow-Origin': '*',
        },
      });
    } catch {
      return new Response('WEBVTT\n\n', {
        status: 200,
        headers: { 'Content-Type': 'text/vtt; charset=utf-8', 'Access-Control-Allow-Origin': '*' },
      });
    }
  }

  /* -------------------------------------------------------------------------
     ANILIST PROXY GRAPHQL
     ------------------------------------------------------------------------- */
  if (pathname === '/api/anilist' && request.method === 'POST') {
    try {
      const body = (await request.json()) as { query?: string; variables?: unknown };
      const query = String(body?.query || '');
      const variables = body?.variables || {};
      if (!query) return jsonResponse({ error: 'Missing query' }, 400);
      const cacheKey = `anilist:${query}:${JSON.stringify(variables)}`;
      const cached = getCached<unknown>(cacheKey);
      if (cached) return jsonResponse(cached);

      const upstream = await fetchWithTimeout(
        UPSTREAM.meta,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': BROWSER_UA },
          body: JSON.stringify({ query, variables }),
        },
        8000
      );
      if (upstream.status === 429) {
        anilistCooldownUntil = Date.now() + 25_000;
        return jsonResponse({ error: `AniList ${upstream.status}` }, upstream.status);
      }
      if (!upstream.ok) return jsonResponse({ error: `AniList ${upstream.status}` }, upstream.status);
      const json = await upstream.json();
      return jsonResponse(setCached(cacheKey, json, 30 * 60 * 1000));
    } catch (err) {
      return jsonResponse({ error: (err as Error)?.message || 'AniList unavailable' }, 502);
    }
  }

  /* -------------------------------------------------------------------------
     CATÁLOGO, BÚSQUEDA Y DETALLE CON RESPALDO JIKAN / HTML
     ------------------------------------------------------------------------- */
  if (pathname === '/api/list/latest-episodes') {
    const cacheKey = 'latest-episodes';
    const cached = getCached<unknown>(cacheKey);
    if (cached) return jsonResponse(cached);

    try {
      const json = await fetchJsonUpstream<{ success?: boolean; data?: unknown[] }>(
        `${UPSTREAM.api}/api/list/latest-episodes`
      );
      if (json?.success !== false && Array.isArray(json?.data) && json.data.length) {
        return jsonResponse(setCached(cacheKey, json, 3 * 60 * 1000));
      }
    } catch {
      // fall through to Jikan fallback
    }

    try {
      const jikan = await fetchJsonUpstream<{
        data?: Array<{ mal_id: number; title: string; episodes?: number; images?: { jpg?: { large_image_url?: string } } }>;
      }>(`${UPSTREAM.jikan}/seasons/now?limit=18`);
      const items = (jikan?.data || []).map((a) => ({
        title: a.title,
        slug: slugifyTitle(a.title),
        number: a.episodes || 1,
        cover: a.images?.jpg?.large_image_url || '',
        malId: a.mal_id,
      }));
      return jsonResponse(setCached(cacheKey, { success: true, data: items }, 3 * 60 * 1000));
    } catch (err) {
      return jsonResponse({ success: false, message: (err as Error)?.message || 'No se pudieron obtener los últimos episodios' }, 502);
    }
  }

  if (pathname === '/api/search') {
    const query = String(url.searchParams.get('query') || '').trim();
    const page = Math.max(1, parseInt(String(url.searchParams.get('page') || '1'), 10) || 1);
    const cacheKey = `search:${query.toLowerCase()}:${page}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return jsonResponse(cached);

    try {
      const json = await fetchJsonUpstream(`${UPSTREAM.api}/api/search?query=${encodeURIComponent(query)}&page=${page}`);
      return jsonResponse(setCached(cacheKey, json, 5 * 60 * 1000));
    } catch {
      try {
        const jikan = await fetchJsonUpstream<{
          data?: Array<{ mal_id: number; title: string; type?: string; score?: number; synopsis?: string; images?: { jpg?: { large_image_url?: string } } }>;
        }>(`${UPSTREAM.jikan}/anime?q=${encodeURIComponent(query)}&page=${page}&limit=20`);
        const media = (jikan?.data || []).map((a) => ({
          title: a.title,
          slug: slugifyTitle(a.title),
          cover: a.images?.jpg?.large_image_url || '',
          type: a.type || 'TV Anime',
          rating: a.score ? String(a.score) : undefined,
          synopsis: a.synopsis || '',
          malId: a.mal_id,
        }));
        return jsonResponse(
          setCached(cacheKey, { success: true, data: { media, currentPage: page, foundPages: 1, hasNextPage: false } }, 5 * 60 * 1000)
        );
      } catch (err) {
        return jsonResponse({ success: false, message: (err as Error)?.message || 'Error en búsqueda' }, 502);
      }
    }
  }

  if (pathname === '/api/search/by-filter' && request.method === 'POST') {
    const order = String(url.searchParams.get('order') || 'popular');
    const page = Math.max(1, parseInt(String(url.searchParams.get('page') || '1'), 10) || 1);
    const body = (await request.json().catch(() => ({}))) as { types?: unknown[]; genres?: unknown[]; statuses?: unknown[] };
    const cacheKey = `filter:${order}:${page}:${JSON.stringify(body)}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return jsonResponse(cached);

    try {
      const json = await fetchJsonUpstream(
        `${UPSTREAM.api}/api/search/by-filter?order=${encodeURIComponent(order)}&page=${page}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      );
      return jsonResponse(setCached(cacheKey, json, 5 * 60 * 1000));
    } catch {
      const byUrl = new URLSearchParams();
      for (const t of Array.isArray(body.types) ? body.types : []) byUrl.append('category', String(t));
      for (const g of Array.isArray(body.genres) ? body.genres : []) byUrl.append('genre', String(g));
      for (const s of Array.isArray(body.statuses) ? body.statuses : []) byUrl.append('status', String(s));
      byUrl.set('order', order);
      byUrl.set('page', String(page));
      try {
        const target = `${UPSTREAM.catSite}/catalogo?${byUrl.toString()}`;
        const json = await fetchJsonUpstream(`${UPSTREAM.api}/api/search/by-url?url=${encodeURIComponent(target)}`);
        return jsonResponse(setCached(cacheKey, json, 5 * 60 * 1000));
      } catch (err) {
        return jsonResponse({ success: false, message: (err as Error)?.message || 'Error cargando catálogo' }, 502);
      }
    }
  }

  if (pathname === '/api/search/by-url') {
    const safe = isSafeExternalUrl(url.searchParams.get('url') || '');
    if (!safe) return jsonResponse({ success: false, message: 'URL inválida' }, 400);
    const cacheKey = `byurl:${safe}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return jsonResponse(cached);

    try {
      const json = await fetchJsonUpstream(`${UPSTREAM.api}/api/search/by-url?url=${encodeURIComponent(safe)}`);
      return jsonResponse(setCached(cacheKey, json, 5 * 60 * 1000));
    } catch {
      try {
        const parsed = new URL(safe);
        const order = parsed.searchParams.get('order') || 'popular';
        const page = Math.max(1, parseInt(parsed.searchParams.get('page') || '1', 10) || 1);
        const endpoint =
          order === 'latest_released'
            ? `${UPSTREAM.jikan}/seasons/now?page=${page}&limit=20`
            : `${UPSTREAM.jikan}/top/anime?page=${page}&limit=20`;
        const jikan = await fetchJsonUpstream<{
          pagination?: { has_next_page?: boolean; last_visible_page?: number };
          data?: Array<{ mal_id: number; title: string; type?: string; score?: number; synopsis?: string; images?: { jpg?: { large_image_url?: string } } }>;
        }>(endpoint);
        const media = (jikan?.data || []).map((a) => ({
          title: a.title,
          slug: slugifyTitle(a.title),
          cover: a.images?.jpg?.large_image_url || '',
          type: a.type || 'TV Anime',
          rating: a.score ? String(a.score) : undefined,
          synopsis: a.synopsis || '',
          malId: a.mal_id,
        }));
        return jsonResponse(
          setCached(
            cacheKey,
            {
              success: true,
              data: {
                media,
                currentPage: page,
                foundPages: jikan?.pagination?.last_visible_page || 1,
                hasNextPage: Boolean(jikan?.pagination?.has_next_page),
              },
            },
            5 * 60 * 1000
          )
        );
      } catch (err) {
        return jsonResponse({ success: false, message: (err as Error)?.message || 'Error consultando catálogo' }, 502);
      }
    }
  }

  // `/api/anime/:slug/:ep` and `/api/anime/:slug`
  if (pathname.startsWith('/api/anime/')) {
    const rest = pathname.slice('/api/anime/'.length).split('/').filter(Boolean);
    const slug = decodeURIComponent(rest[0] || '').trim();
    if (!slug) return jsonResponse({ success: false, message: 'Slug requerido' }, 400);

    if (rest.length >= 2) {
      const ep = Math.max(1, parseInt(rest[1] || '1', 10) || 1);
      try {
        const json = await fetchJsonUpstream(`${UPSTREAM.api}/api/anime/${encodeURIComponent(slug)}/${ep}`);
        return jsonResponse(json);
      } catch (err) {
        return jsonResponse({ success: false, message: (err as Error)?.message || 'No se pudo cargar el episodio' }, 502);
      }
    }

    const cacheKey = `anime:${slug}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return jsonResponse(cached);

    try {
      const json = await fetchJsonUpstream<{ success?: boolean; data?: unknown }>(`${UPSTREAM.api}/api/anime/${encodeURIComponent(slug)}`);
      if (json?.data) return jsonResponse(setCached(cacheKey, json, 10 * 60 * 1000));
    } catch {
      // fall through
    }
    try {
      const scraped = await parseAnimeAv1HtmlDetail(slug);
      return jsonResponse(setCached(cacheKey, { success: true, data: scraped }, 8 * 60 * 1000));
    } catch {
      // fall through
    }
    try {
      const jikanDetail = await fetchJikanFallbackAnime(slug);
      if (jikanDetail) return jsonResponse(setCached(cacheKey, { success: true, data: jikanDetail }, 8 * 60 * 1000));
    } catch {
      // ignore
    }
    return jsonResponse({ success: false, message: 'No se encontró información para este anime' }, 404);
  }

  return jsonResponse({ success: false, message: 'Not found' }, 404);
}

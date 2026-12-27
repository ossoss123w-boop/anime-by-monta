import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const UPSTREAM = {
  api: 'https://animeav1.ahmedrangel.com',
  catSite: 'https://animeav1.com',
  proxy: 'https://kuro-proxy.ossoss123w.workers.dev',
  ar1: 'https://ww3.okanime.xyz',
  ar2: 'https://animeblkom.net',
  hd1: 'https://monoschinos2.com',
  hd2: 'https://tioanime.com',
  hd3: 'https://shahiid-anime.net',
  meta: 'https://graphql.anilist.co',
  jikan: 'https://api.jikan.moe/v4',
  arm: 'https://arm.haglund.dev',
  subs: 'https://opensubtitles-v3.strem.io',
} as const;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const memCache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const hit = memCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    memCache.delete(key);
    return null;
  }
  return hit.data as T;
}

function setCached<T>(key: string, data: T, ttlMs: number): T {
  if (memCache.size > 500) {
    const firstKey = memCache.keys().next().value;
    if (firstKey) memCache.delete(firstKey);
  }
  memCache.set(key, { expiresAt: Date.now() + ttlMs, data });
  return data;
}

function isSafeExternalUrl(raw: unknown): string {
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

function decodeHtmlEntities(str: string): string {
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

function escapeRegex(str: string): string {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeMatchTitle(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\(?(sub\s*español|latino|castellano|español|arabic|مترجم|اون لاين)\)?/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripVariantSuffix(slug: string): string {
  return String(slug || '')
    .trim()
    .replace(/-(latino|audio-latino|espanol-latino|castellano|sub-espanol|sub)$/i, '');
}

const SEQUEL_TOKENS = new Set([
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

interface SearchMatchEntry {
  slug: string;
  title: string;
  url: string;
  cover?: string;
}

function pickBestTitleMatch(entries: SearchMatchEntry[], cleanTitle: string): SearchMatchEntry | null {
  if (!entries.length) return null;
  const target = normalizeMatchTitle(cleanTitle);
  if (!target) return null;
  const targetTokens = target.split(' ').filter(Boolean);
  const targetSet = new Set(targetTokens);

  let best: SearchMatchEntry | null = null;
  let bestScore = -1;

  for (const entry of entries) {
    const cTitle = normalizeMatchTitle(entry.title || '');
    const cSlug = normalizeMatchTitle((entry.slug || '').replace(/-/g, ' '));
    const cand = cTitle || cSlug;
    if (!cand) continue;
    if (cTitle === target || cSlug === target) return entry;

    const cTokens = cand.split(' ').filter(Boolean);
    const cSet = new Set(cTokens);
    let overlap = 0;
    for (const t of targetSet) {
      if (cSet.has(t)) overlap++;
    }
    if (overlap === 0) continue;

    const union = new Set([...targetSet, ...cSet]).size;
    let score = (overlap / Math.max(1, targetSet.size)) * 0.65 + (overlap / Math.max(1, union)) * 0.35;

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
    if (mismatch) score -= 0.48;

    if (score > bestScore && score >= 0.55) {
      bestScore = score;
      best = entry;
    }
  }
  return best;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 7000
): Promise<globalThis.Response> {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: ctrl.signal,
      redirect: 'follow',
    });
  } finally {
    clearTimeout(tid);
  }
}

async function fetchTextUpstream(
  targetUrl: string,
  extraHeaders: Record<string, string> = {},
  timeoutMs = 7000
): Promise<string> {
  const safe = isSafeExternalUrl(targetUrl);
  if (!safe) throw new Error('URL externa no permitida');

  const reqHeaders = {
    'User-Agent': BROWSER_UA,
    Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
    ...extraHeaders,
  };

  try {
    const res = await fetchWithTimeout(safe, { headers: reqHeaders }, timeoutMs);
    if (res.ok) {
      const text = await res.text();
      if (text && !/Just a moment\.\.\.|cf-browser-verification/i.test(text.slice(0, 1200))) {
        return text;
      }
    }
  } catch {
    // fallback to proxy worker below
  }

  const proxyRes = await fetchWithTimeout(
    `${UPSTREAM.proxy}/?url=${encodeURIComponent(safe)}`,
    { headers: { 'User-Agent': BROWSER_UA, Accept: '*/*' } },
    timeoutMs
  );
  if (!proxyRes.ok) {
    throw new Error(`HTTP ${proxyRes.status}`);
  }
  return await proxyRes.text();
}

async function fetchJsonUpstream<T = unknown>(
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
   DEAN EDWARDS PACKER UNPACKER + EXTRACTORES DE STREAM DIRECTO (MP4 / HLS)
   ============================================================================ */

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
        const token = encodeBase(c);
        p = p.replace(new RegExp(`\\b${token}\\b`, 'g'), k[c]);
      }
    }
    return p;
  } catch {
    return '';
  }
}

export type AudioLangId = 'jp-sub' | 'es-lat' | 'es-cast' | 'ar';

export interface ResolvedTrack {
  id: string;
  audio: AudioLangId;
  provider: string;
  quality: '1080p' | '720p' | '480p' | 'Auto';
  kind: 'mp4' | 'hls' | 'iframe';
  streamUrl: string;
  rawUrl: string;
  referer: string;
  isDirect: boolean;
}

function buildMediaProxyPath(targetUrl: string, referer = ''): string {
  const params = new URLSearchParams();
  params.set('url', targetUrl);
  if (referer) params.set('ref', referer);
  return `/api/proxy/media?${params.toString()}`;
}

function isDirectMediaUrl(rawUrl: string): boolean {
  const safe = isSafeExternalUrl(rawUrl);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    const pathname = parsed.pathname.toLowerCase();
    if (/\.(mp4|m3u8|webm|mkv)$/i.test(pathname)) return true;
    if (/\.m3u8(\?|$)/i.test(parsed.pathname + parsed.search)) return true;
    return false;
  } catch {
    return false;
  }
}

function inferQuality(labelOrUrl: string): '1080p' | '720p' | '480p' | 'Auto' {
  const s = labelOrUrl.toLowerCase();
  if (s.includes('1080') || s.includes('fhd') || s.includes('full')) return '1080p';
  if (s.includes('720') || s.includes('hd')) return '720p';
  if (s.includes('480') || s.includes('sd') || s.includes('360')) return '480p';
  if (s.includes('.m3u8')) return 'Auto';
  return '720p';
}

function isBlockedEmbedHost(url: string): boolean {
  return /zilla-networks\.com|hqq\.tv|waaw\.|netu\.|embedgram|doubleclick|googlesyndication|adsterra|mega\.nz|1fichier\.com|mediafire\.com|rapidgator|mixdrop\.|streamtape\.|upstream\.to/i.test(
    url
  );
}

function isNonPlayableFileHost(url: string): boolean {
  return /mega\.nz|1fichier\.com|mediafire\.com|pixeldrain\.com\/u\/|buzzheavier/i.test(url);
}

async function extractDirectStreamsFromEmbed(
  embedUrl: string,
  providerLabel: string,
  audio: AudioLangId
): Promise<ResolvedTrack[]> {
  const safeUrl = isSafeExternalUrl(embedUrl);
  if (!safeUrl) return [];

  if (isDirectMediaUrl(safeUrl)) {
    const kind = /\.m3u8(\?|#|$)/i.test(safeUrl) ? 'hls' : 'mp4';
    return [
      {
        id: `direct-${Buffer.from(safeUrl).toString('base64url').slice(0, 14)}`,
        audio,
        provider: providerLabel,
        quality: inferQuality(`${providerLabel} ${safeUrl}`),
        kind,
        streamUrl: buildMediaProxyPath(safeUrl, new URL(safeUrl).origin + '/'),
        rawUrl: safeUrl,
        referer: new URL(safeUrl).origin + '/',
        isDirect: true,
      },
    ];
  }

  if (isBlockedEmbedHost(safeUrl) || isNonPlayableFileHost(safeUrl)) {
    return [];
  }

  const origin = new URL(safeUrl).origin + '/';
  let html = '';
  try {
    html = await fetchTextUpstream(safeUrl, { Referer: origin }, 6500);
  } catch {
    return [];
  }
  if (!html) return [];

  const unpacked = unpackDeanEdwards(html);
  const searchCorpus = unpacked ? `${html}\n${unpacked}` : html;
  const results: ResolvedTrack[] = [];
  const seen = new Set<string>();

  const pushStream = (rawCandidate: string, qHint = '', refOverride = '') => {
    let clean = decodeHtmlEntities(rawCandidate).replace(/^["']|["']$/g, '').trim();
    if (clean.startsWith('//')) clean = `https:${clean}`;
    const valid = isSafeExternalUrl(clean);
    if (!valid || seen.has(valid)) return;
    if (/\.jpg|\.jpeg|\.png|\.gif|\.webp|\.svg|\.vtt|\.srt|\.html|\.js|\.css|favicon|blank\.mp4/i.test(valid)) return;
    if (!isDirectMediaUrl(valid)) return;
    seen.add(valid);
    const kind = /\.m3u8(\?|#|$)/i.test(new URL(valid).pathname + new URL(valid).search) ? 'hls' : 'mp4';
    const ref = refOverride || safeUrl;
    results.push({
      id: `ext-${results.length}-${Buffer.from(valid).toString('base64url').slice(0, 12)}`,
      audio,
      provider: providerLabel,
      quality: inferQuality(`${qHint} ${providerLabel} ${valid}`),
      kind,
      streamUrl: buildMediaProxyPath(valid, ref),
      rawUrl: valid,
      referer: ref,
      isDirect: true,
    });
  };

  // 1) OK.ru data-options metadata JSON
  if (/ok\.ru/i.test(safeUrl)) {
    const optMatch = html.match(/data-options="([^"]+)"/i);
    if (optMatch?.[1]) {
      try {
        const outer = JSON.parse(decodeHtmlEntities(optMatch[1])) as {
          flashvars?: { metadata?: string };
        };
        const metaStr = outer?.flashvars?.metadata;
        if (metaStr) {
          const meta = JSON.parse(metaStr) as {
            hlsManifestUrl?: string;
            videos?: Array<{ name?: string; url?: string }>;
          };
          if (meta.hlsManifestUrl) pushStream(meta.hlsManifestUrl, 'Auto', 'https://ok.ru/');
          for (const v of meta.videos || []) {
            if (!v?.url) continue;
            const mapQ =
              v.name === 'full' ? '1080p' : v.name === 'hd' ? '720p' : v.name === 'sd' ? '480p' : v.name || '';
            pushStream(v.url, mapQ, 'https://ok.ru/');
          }
        }
      } catch {
        // ignore ok.ru parse failure
      }
    }
  }

  // 2) BKVideo / HTML5 <source src="...mp4" label="1080p">
  const sourceTagRe = /<source\b([^>]+)>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = sourceTagRe.exec(searchCorpus)) !== null) {
    const attrs = sm[1];
    const srcM = attrs.match(/\bsrc=["']([^"']+)["']/i);
    if (!srcM?.[1]) continue;
    const lblM = attrs.match(/\b(?:label|size|res)=["']([^"']+)["']/i);
    pushStream(srcM[1], lblM?.[1] || '', safeUrl);
  }

  // 3) Sendvid / MP4Upload / YourUpload / JWPlayer / Voe direct variables (strict path match)
  const explicitPatterns: RegExp[] = [
    /video_source\s*=\s*["'](https?:\/\/[^"']+)["']/gi,
    /player\.src\(\s*["'](https?:\/\/[^"']+\/[^"']*\.(?:mp4|m3u8)[^"']*)["']\s*\)/gi,
    /player\.src\(\s*\{\s*[^}]*?\bsrc\s*:\s*["'](https?:\/\/[^"']+\/[^"']*\.(?:mp4|m3u8)[^"']*)["']/gi,
    /\bsrc\s*:\s*["'](https?:\/\/[^"']+\/[^"']*\.(?:mp4|m3u8)[^"']*)["']/gi,
    /["']?(?:file|hls|mp4|url|source)["']?\s*:\s*["'](https?:\/\/[^"']+\/[^"']*\.(?:m3u8|mp4)[^"']*)["']/gi,
    /sources\s*\[\s*['"]hls['"]\s*\]\s*=\s*["'](https?:\/\/[^"']+)["']/gi,
    /<meta[^>]+property=["']og:video(?::url)?["'][^>]+content=["'](https?:\/\/[^"']+)["']/gi,
  ];
  for (const re of explicitPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(searchCorpus)) !== null) {
      if (m[1]) pushStream(m[1], '', safeUrl);
    }
  }

  // 4) Voe base64 encoded HLS/MP4
  if (/voe\./i.test(safeUrl)) {
    const b64M = searchCorpus.match(/['"]hls['"]\s*:\s*['"]([A-Za-z0-9+/=]{24,})['"]/i);
    if (b64M?.[1]) {
      try {
        const decoded = Buffer.from(b64M[1], 'base64').toString('utf8');
        if (decoded.startsWith('http')) pushStream(decoded, '1080p', safeUrl);
      } catch {
        // ignore
      }
    }
  }

  // 5) Fallback generic direct .m3u8 / .mp4 sweep requiring slash path so hostnames like mp4upload.com never match
  if (!results.length) {
    const genericRe = /(https?:\/\/[^/\s"'<>\\]+\/[^\s"'<>\\]*?\.(?:m3u8|mp4)(?:\?[^\s"'<>\\]*)?)/gi;
    let gm: RegExpExecArray | null;
    while ((gm = genericRe.exec(searchCorpus)) !== null) {
      pushStream(gm[1], '', safeUrl);
    }
  }

  return results;
}

/* ============================================================================
   SCRAPERS & PROVIDERS (ANIMEAV1 + TIOANIME + MONOSCHINOS + OKANIME + BLKOM + SHAHIID)
   ============================================================================ */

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

function parseTioAnimeSearch(html: string): SearchMatchEntry[] {
  const out: SearchMatchEntry[] = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="(\/anime\/([^"#?]+))"[^>]*>([\s\S]{0,600}?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const slug = m[2];
    const url = `${UPSTREAM.hd2}${m[1]}`;
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const titleM = m[3].match(/<h3[^>]*>([^<]+)<\/h3>/i);
    const imgM = m[3].match(/<img[^>]+src="([^"]+)"/i);
    let cover = imgM?.[1] || '';
    if (cover.startsWith('/')) cover = `${UPSTREAM.hd2}${cover}`;
    out.push({
      slug,
      title: decodeHtmlEntities(titleM?.[1] || slug.replace(/-/g, ' ')),
      url,
      cover,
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
      if (name && url && !isBlockedEmbedHost(url)) {
        out.push({ name, url });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function parseMonosChinosVideos(html: string): Array<{ name: string; url: string }> {
  const out: Array<{ name: string; url: string }> = [];
  const seen = new Set<string>();
  const re = /data-player="([^"]+)"[^>]*>([^<]+)</gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      let decoded = Buffer.from(m[1].trim(), 'base64').toString('utf8').trim();
      if (decoded.startsWith('http://ok.ru/')) decoded = decoded.replace(/^http:\/\//i, 'https://');
      const safe = isSafeExternalUrl(decoded);
      if (!safe || seen.has(safe) || isBlockedEmbedHost(safe)) continue;
      seen.add(safe);
      out.push({ name: decodeHtmlEntities(m[2]) || 'MonosChinos', url: safe });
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
    const label = [text || serverName || 'AR', quality].filter(Boolean).join(' ');
    out.push({ name: label, url });
  }
  return out;
}

function parseBlkomSearch(html: string): SearchMatchEntry[] {
  const out: SearchMatchEntry[] = [];
  const seen = new Set<string>();
  const blocks = html.split(/class="content-inner"/i).slice(1);
  for (const blk of blocks) {
    const chunk = blk.slice(0, 2200);
    const urlM = chunk.match(
      new RegExp(`href="(https:\\/\\/${escapeRegex('animeblkom.net')}\\/(?:anime|movie|ova|special|series)\\/[^"#?]+)"`, 'i')
    );
    if (!urlM?.[1]) continue;
    const url = urlM[1];
    if (seen.has(url)) continue;
    seen.add(url);
    const slug = url.replace(/^https:\/\/animeblkom\.net\/(?:anime|movie|ova|special|series)\//i, '');
    const titleM = chunk.match(/class="name"[\s\S]{0,160}<a[^>]*>([^<]+)<\/a>/i);
    out.push({
      slug,
      title: decodeHtmlEntities(titleM?.[1] || slug.replace(/-/g, ' ')),
      url,
    });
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
    const name = m[2].replace(/<[^>]+>/g, '').trim() || 'Blkom';
    out.push({ name, url });
  }
  return out;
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

function classifyAudioFromType(typeStr: string, fallback: AudioLangId = 'jp-sub'): AudioLangId {
  const t = String(typeStr || '').toLowerCase();
  if (t.includes('castellano')) return 'es-cast';
  if (t.includes('dub') || t.includes('latino')) return 'es-lat';
  if (t.includes('ara') || t.includes('ar')) return 'ar';
  return fallback;
}

async function resolveEpisodeForAllTracks(params: {
  slug: string;
  ep: number;
  title: string;
  requestedAudio: AudioLangId | 'auto';
  forceRefresh?: boolean;
}) {
  const epNum = Math.max(1, Math.floor(params.ep || 1));
  const cleanSlug = stripVariantSuffix(params.slug);
  const cleanTitle = (params.title || cleanSlug.replace(/-/g, ' '))
    .replace(/\(?(sub\s*español|latino|castellano|español)\)?/gi, '')
    .trim();

  const cacheKey = `resolve:${cleanSlug}:${epNum}`;
  let allTracks = !params.forceRefresh ? getCached<ResolvedTrack[]>(cacheKey) : null;

  if (!allTracks) {
    interface RawCandidate {
      name: string;
      url: string;
      audio: AudioLangId;
    }
    const candidates: RawCandidate[] = [];

    const addCand = (name: string, url: string, audio: AudioLangId) => {
      const safe = isSafeExternalUrl(url);
      if (!safe || isBlockedEmbedHost(safe)) return;
      if (candidates.some((c) => c.url === safe && c.audio === audio)) return;
      candidates.push({ name, url: safe, audio });
    };

    // Query Spanish (SUB + DUB), Latino, Castellano, TioAnime, MonosChinos, OkAnime, Blkom in parallel
    const av1Task = fetchJsonUpstream<{
      success?: boolean;
      data?: {
        embeds?: Array<{ name?: string; url?: string; type?: string }>;
        downloads?: Array<{ name?: string; url?: string; type?: string }>;
      };
    }>(`${UPSTREAM.api}/api/anime/${encodeURIComponent(params.slug)}/${epNum}`)
      .then((res) => {
        for (const emb of res?.data?.embeds || []) {
          if (emb?.url) {
            addCand(emb.name || 'Stream', emb.url, classifyAudioFromType(emb.type || 'SUB', 'jp-sub'));
          }
        }
        for (const dl of res?.data?.downloads || []) {
          if (dl?.url) {
            addCand(dl.name || 'Directo', dl.url, classifyAudioFromType(dl.type || 'SUB', 'jp-sub'));
          }
        }
      })
      .catch(() => {});

    const av1LatinoTask = fetchJsonUpstream<{
      data?: {
        embeds?: Array<{ name?: string; url?: string; type?: string }>;
        downloads?: Array<{ name?: string; url?: string; type?: string }>;
      };
    }>(`${UPSTREAM.api}/api/anime/${encodeURIComponent(`${cleanSlug}-latino`)}/${epNum}`)
      .then((res) => {
        for (const emb of res?.data?.embeds || []) {
          if (emb?.url) addCand(`${emb.name || 'Latino'}`, emb.url, 'es-lat');
        }
        for (const dl of res?.data?.downloads || []) {
          if (dl?.url) addCand(`${dl.name || 'Latino'}`, dl.url, 'es-lat');
        }
      })
      .catch(() => {});

    const av1CastTask = fetchJsonUpstream<{
      data?: {
        embeds?: Array<{ name?: string; url?: string; type?: string }>;
        downloads?: Array<{ name?: string; url?: string; type?: string }>;
      };
    }>(`${UPSTREAM.api}/api/anime/${encodeURIComponent(`${cleanSlug}-castellano`)}/${epNum}`)
      .then((res) => {
        for (const emb of res?.data?.embeds || []) {
          if (emb?.url) addCand(`${emb.name || 'Castellano'}`, emb.url, 'es-cast');
        }
        for (const dl of res?.data?.downloads || []) {
          if (dl?.url) addCand(`${dl.name || 'Castellano'}`, dl.url, 'es-cast');
        }
      })
      .catch(() => {});

    const tioTask = (async () => {
      try {
        let html = await fetchTextUpstream(`${UPSTREAM.hd2}/ver/${encodeURIComponent(cleanSlug)}-${epNum}`, {}, 5500).catch(
          () => ''
        );
        let vids = parseTioAnimeVideos(html);
        if (!vids.length && cleanTitle) {
          const sHtml = await fetchTextUpstream(
            `${UPSTREAM.hd2}/directorio?q=${encodeURIComponent(cleanTitle)}`,
            {},
            5500
          ).catch(() => '');
          const best = pickBestTitleMatch(parseTioAnimeSearch(sHtml), cleanTitle);
          if (best?.slug) {
            html = await fetchTextUpstream(`${UPSTREAM.hd2}/ver/${encodeURIComponent(best.slug)}-${epNum}`, {}, 5500).catch(
              () => ''
            );
            vids = parseTioAnimeVideos(html);
          }
        }
        for (const v of vids) addCand(v.name, v.url, 'jp-sub');
      } catch {
        // ignore
      }
    })();

    const monosTask = (async () => {
      try {
        const slugOpts = [
          { s: cleanSlug, a: 'jp-sub' as AudioLangId },
          { s: `${cleanSlug}-latino`, a: 'es-lat' as AudioLangId },
          { s: `${cleanSlug}-castellano`, a: 'es-cast' as AudioLangId },
        ];
        await Promise.all(
          slugOpts.map(async ({ s, a }) => {
            const html = await fetchTextUpstream(`${UPSTREAM.hd1}/ver/${encodeURIComponent(s)}-episodio-${epNum}`, {}, 5000).catch(
              () => ''
            );
            for (const v of parseMonosChinosVideos(html)) {
              addCand(v.name, v.url, a);
            }
          })
        );
      } catch {
        // ignore
      }
    })();

    const arTask = (async () => {
      try {
        const okDirect = fetchTextUpstream(
          `${UPSTREAM.ar1}/episode/${encodeURIComponent(cleanSlug)}-episode-${epNum}`,
          {},
          5500
        ).catch(() => '');
        const blkDirect = fetchTextUpstream(`${UPSTREAM.ar2}/watch/${encodeURIComponent(cleanSlug)}/${epNum}`, {}, 5500).catch(
          () => ''
        );
        const [okHtml, blkHtml] = await Promise.all([okDirect, blkDirect]);
        let okSrvs = parseOkAnimeServers(okHtml);
        let blkSrvs = parseBlkomServers(blkHtml);

        if (!okSrvs.length && cleanTitle) {
          const okSearchRaw = await fetchTextUpstream(
            `${UPSTREAM.ar1}/api/search?q=${encodeURIComponent(cleanTitle)}`,
            {},
            5000
          ).catch(() => '');
          const bestOk = pickBestTitleMatch(parseOkAnimeSearchJson(okSearchRaw), cleanTitle);
          if (bestOk?.slug) {
            const h = await fetchTextUpstream(
              `${UPSTREAM.ar1}/episode/${encodeURIComponent(bestOk.slug)}-episode-${epNum}`,
              {},
              5000
            ).catch(() => '');
            okSrvs = parseOkAnimeServers(h);
          }
        }
        if (!blkSrvs.length && cleanTitle) {
          const blkSearch = await fetchTextUpstream(
            `${UPSTREAM.ar2}/search?query=${encodeURIComponent(cleanTitle)}`,
            {},
            5000
          ).catch(() => '');
          const bestBlk = pickBestTitleMatch(parseBlkomSearch(blkSearch), cleanTitle);
          if (bestBlk?.slug) {
            const h = await fetchTextUpstream(
              `${UPSTREAM.ar2}/watch/${encodeURIComponent(bestBlk.slug)}/${epNum}`,
              {},
              5000
            ).catch(() => '');
            blkSrvs = parseBlkomServers(h);
          }
        }

        // Shahiid-Anime backup for Arabic tracks when OkAnime/Blkom are blocked
        if (!okSrvs.length && !blkSrvs.length && cleanTitle) {
          try {
            const shHtml = await fetchTextUpstream(
              `${UPSTREAM.hd3}/?s=${encodeURIComponent(cleanTitle)}`,
              {},
              5000
            ).catch(() => '');
            const shMatches: SearchMatchEntry[] = [];
            const cardRe = /<a[^>]+href="(https:\/\/shahiid-anime\.net\/(?:series|seasons|episodes)\/[^"#?]+)"[^>]*title="([^"]+)"/gi;
            let cm: RegExpExecArray | null;
            while ((cm = cardRe.exec(shHtml)) !== null) {
              shMatches.push({ slug: cm[1].split('/').filter(Boolean).pop() || '', title: decodeHtmlEntities(cm[2]), url: cm[1] });
            }
            const bestSh = pickBestTitleMatch(shMatches, cleanTitle);
            if (bestSh?.url) {
              const sHtml = await fetchTextUpstream(bestSh.url, {}, 5000).catch(() => '');
              const epLinkRe = new RegExp(`href="(https:\\/\\/shahiid-anime\\.net\\/episodes\\/[^"#?]*?-${epNum}(?:\\/|["'#?]))`, 'i');
              const epLink = sHtml.match(epLinkRe)?.[1]?.replace(/["'#?]$/, '') || '';
              if (epLink) {
                const epHtml = await fetchTextUpstream(epLink, {}, 5000).catch(() => '');
                const shId = (epHtml.match(/data-post=["'](\d+)["']/i) || [])[1];
                const iframes = [...epHtml.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi)].map(x => x[1]);
                for (const u of iframes) addCand('Shahiid', u, 'ar');
                if (!iframes.length && shId) {
                  // check embedded server URLs in scripts
                  const urlRe = /(https?:\/\/(?:www\.)?(?:ok\.ru|sendvid\.com|mp4upload\.com|vidhide|streamwish|bkvideo)[^\s"'<>]+)/gi;
                  let um: RegExpExecArray | null;
                  while ((um = urlRe.exec(epHtml)) !== null) addCand('Shahiid', um[1], 'ar');
                }
              }
            }
          } catch {
            // ignore
          }
        }

        for (const s of [...okSrvs, ...blkSrvs]) addCand(s.name, s.url, 'ar');
      } catch {
        // ignore
      }
    })();

    await Promise.all([av1Task, av1LatinoTask, av1CastTask, tioTask, monosTask, arTask]);

    // Prioritize hosts known to yield crisp direct MP4/HLS streams first
    const extractScore = (u: string, name: string): number => {
      const s = `${u} ${name}`.toLowerCase();
      if (/\.(mp4|m3u8)(\?|#|$)/i.test(s)) return 120;
      if (s.includes('bkvideo')) return 110;
      if (s.includes('sendvid')) return 108;
      if (s.includes('mp4upload')) return 105;
      if (s.includes('yourupload')) return 102;
      if (s.includes('ok.ru')) return 100;
      if (s.includes('vidhide') || s.includes('streamwish') || s.includes('filemoon')) return 92;
      if (s.includes('uqload') || s.includes('goodstream')) return 75;
      return 40;
    };

    candidates.sort((a, b) => extractScore(b.url, b.name) - extractScore(a.url, a.name));

    // Extract direct streams concurrently (cap top 20 candidates so resolution stays fast)
    const topCandidates = candidates.slice(0, 20);
    const extractedArrays = await Promise.all(
      topCandidates.map(async (c) => {
        const direct = await extractDirectStreamsFromEmbed(c.url, c.name, c.audio);
        if (direct.length) return direct;
        if (isNonPlayableFileHost(c.url) || isBlockedEmbedHost(c.url)) return [];
        // Last resort fallback entry (flagged isDirect: false) only if nothing direct extracted for that audio
        return [
          {
            id: `emb-${Buffer.from(c.url).toString('base64url').slice(0, 12)}`,
            audio: c.audio,
            provider: c.name,
            quality: 'Auto' as const,
            kind: 'iframe' as const,
            streamUrl: c.url,
            rawUrl: c.url,
            referer: c.url,
            isDirect: false,
          },
        ];
      })
    );

    const flat = extractedArrays.flat();
    const dedup = new Map<string, ResolvedTrack>();
    for (const t of flat) {
      const k = `${t.audio}:${t.rawUrl}`;
      if (!dedup.has(k)) dedup.set(k, t);
    }

    const qRank: Record<string, number> = { '1080p': 4, '720p': 3, Auto: 2, '480p': 1 };
    allTracks = [...dedup.values()].sort((a, b) => {
      if (a.isDirect !== b.isDirect) return a.isDirect ? -1 : 1;
      const qa = qRank[a.quality] || 0;
      const qb = qRank[b.quality] || 0;
      if (qa !== qb) return qb - qa;
      if (a.kind !== b.kind) return a.kind === 'hls' ? -1 : 1;
      return 0;
    });

    if (allTracks.length) {
      setCached(cacheKey, allTracks, 10 * 60 * 1000);
    }
  }

  const audioLabels: Record<AudioLangId, string> = {
    'jp-sub': 'Japonés (Original)',
    'es-lat': 'Español Latino',
    'es-cast': 'Castellano',
    ar: 'Árabe',
  };

  const audioOrder: AudioLangId[] = ['jp-sub', 'es-lat', 'es-cast', 'ar'];
  const availableAudios = audioOrder.map((id) => {
    const matching = allTracks.filter((t) => t.audio === id);
    const directCount = matching.filter((t) => t.isDirect).length;
    return {
      id,
      label: audioLabels[id],
      count: matching.length,
      directCount,
      available: matching.length > 0,
    };
  });

  let activeAudio: AudioLangId =
    params.requestedAudio !== 'auto' ? params.requestedAudio : 'jp-sub';

  if (params.requestedAudio === 'auto') {
    const preferred =
      availableAudios.find((a) => a.id === 'jp-sub' && a.directCount > 0) ||
      availableAudios.find((a) => a.directCount > 0) ||
      availableAudios.find((a) => a.available);
    if (preferred) activeAudio = preferred.id;
  }

  const filtered = allTracks.filter((t) => t.audio === activeAudio);
  const directForAudio = filtered.filter((t) => t.isDirect);
  const tracksForAudio = directForAudio.length ? directForAudio : filtered;

  return {
    slug: cleanSlug,
    ep: epNum,
    title: cleanTitle,
    activeAudio,
    availableAudios,
    tracks: tracksForAudio,
    allTracksCount: allTracks.length,
  };
}

function srtToCleanVtt(rawText: string): string {
  const normalized = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!normalized) return 'WEBVTT\n\n';

  // Strip common subtitle ad lines
  const cleanLine = (line: string) =>
    /opensubtitles\.org|opensubtitles\.com|advertise your product|subtitulado por.*www\.|subdivx\.com/i.test(
      line
    )
      ? ''
      : line;

  if (/^WEBVTT/i.test(normalized)) {
    return `${normalized
      .split('\n')
      .map(cleanLine)
      .join('\n')}\n`;
  }

  const lines = normalized.split('\n');
  const out: string[] = ['WEBVTT', ''];
  for (const line of lines) {
    if (/^\d{1,2}:\d{2}:\d{2},\d{3}\s*-->\s*\d{1,2}:\d{2}:\d{2},\d{3}/.test(line)) {
      out.push(line.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2'));
    } else if (/^\d{1,2}:\d{2},\d{3}\s*-->\s*\d{1,2}:\d{2},\d{3}/.test(line)) {
      out.push(line.replace(/(\d{1,2}:\d{2}),(\d{3})/g, '$1.$2'));
    } else {
      out.push(cleanLine(line));
    }
  }
  return `${out.join('\n')}\n`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'bymonta-api' });
  });

  /* -------------------------------------------------------------------------
     CATALOGO, BUSQUEDA Y DETALLES DE ANIME CON FALLBACKS RESILIENTES
     ------------------------------------------------------------------------- */
  app.get('/api/list/latest-episodes', async (_req: Request, res: Response) => {
    const cacheKey = 'latest-episodes';
    const cached = getCached<unknown>(cacheKey);
    if (cached) return res.json(cached);

    try {
      const json = await fetchJsonUpstream<{ success?: boolean; data?: unknown[] }>(
        `${UPSTREAM.api}/api/list/latest-episodes`
      );
      if (json?.success !== false && Array.isArray(json?.data) && json.data.length) {
        return res.json(setCached(cacheKey, json, 3 * 60 * 1000));
      }
    } catch {
      // fall through to Jikan fallback
    }

    try {
      const jikan = await fetchJsonUpstream<{
        data?: Array<{
          mal_id: number;
          title: string;
          episodes?: number;
          images?: { jpg?: { large_image_url?: string } };
        }>;
      }>(`${UPSTREAM.jikan}/seasons/now?limit=18`);
      const items = (jikan?.data || []).map((a) => ({
        title: a.title,
        slug: normalizeMatchTitle(a.title).replace(/\s+/g, '-'),
        number: a.episodes || 1,
        cover: a.images?.jpg?.large_image_url || '',
        malId: a.mal_id,
      }));
      return res.json(setCached(cacheKey, { success: true, data: items }, 3 * 60 * 1000));
    } catch (err) {
      return res.status(502).json({
        success: false,
        message: (err as Error)?.message || 'No se pudieron obtener los últimos episodios',
      });
    }
  });

  app.get('/api/search', async (req: Request, res: Response) => {
    const query = String(req.query.query || '').trim();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const cacheKey = `search:${query.toLowerCase()}:${page}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return res.json(cached);

    try {
      const json = await fetchJsonUpstream<{ success?: boolean }>(
        `${UPSTREAM.api}/api/search?query=${encodeURIComponent(query)}&page=${page}`
      );
      return res.json(setCached(cacheKey, json, 5 * 60 * 1000));
    } catch {
      try {
        const jikan = await fetchJsonUpstream<{
          data?: Array<{
            mal_id: number;
            title: string;
            type?: string;
            score?: number;
            synopsis?: string;
            images?: { jpg?: { large_image_url?: string } };
          }>;
        }>(`${UPSTREAM.jikan}/anime?q=${encodeURIComponent(query)}&page=${page}&limit=20`);
        const media = (jikan?.data || []).map((a) => ({
          title: a.title,
          slug: normalizeMatchTitle(a.title).replace(/\s+/g, '-'),
          cover: a.images?.jpg?.large_image_url || '',
          type: a.type || 'TV Anime',
          rating: a.score ? String(a.score) : undefined,
          synopsis: a.synopsis || '',
          malId: a.mal_id,
        }));
        return res.json(
          setCached(
            cacheKey,
            {
              success: true,
              data: { media, currentPage: page, foundPages: 1, hasNextPage: false },
            },
            5 * 60 * 1000
          )
        );
      } catch (err) {
        return res.status(502).json({
          success: false,
          message: (err as Error)?.message || 'Error en búsqueda',
        });
      }
    }
  });

  app.post('/api/search/by-filter', async (req: Request, res: Response) => {
    const order = String(req.query.order || 'popular');
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const body = req.body || {};
    const cacheKey = `filter:${order}:${page}:${JSON.stringify(body)}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return res.json(cached);

    try {
      const json = await fetchJsonUpstream(`${UPSTREAM.api}/api/search/by-filter?order=${encodeURIComponent(order)}&page=${page}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return res.json(setCached(cacheKey, json, 5 * 60 * 1000));
    } catch {
      const byUrl = new URLSearchParams();
      for (const t of Array.isArray(body.types) ? body.types : []) byUrl.append('category', String(t));
      for (const g of Array.isArray(body.genres) ? body.genres : []) byUrl.append('genre', String(g));
      for (const s of Array.isArray(body.statuses) ? body.statuses : []) byUrl.append('status', String(s));
      byUrl.set('order', order);
      byUrl.set('page', String(page));
      try {
        const target = `${UPSTREAM.catSite}/catalogo?${byUrl.toString()}`;
        const json = await fetchJsonUpstream(
          `${UPSTREAM.api}/api/search/by-url?url=${encodeURIComponent(target)}`
        );
        return res.json(setCached(cacheKey, json, 5 * 60 * 1000));
      } catch (err) {
        return res.status(502).json({
          success: false,
          message: (err as Error)?.message || 'Error cargando catálogo',
        });
      }
    }
  });

  app.get('/api/search/by-url', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '');
    const safe = isSafeExternalUrl(rawUrl);
    if (!safe) return res.status(400).json({ success: false, message: 'URL inválida' });
    const cacheKey = `byurl:${safe}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return res.json(cached);

    try {
      const json = await fetchJsonUpstream(`${UPSTREAM.api}/api/search/by-url?url=${encodeURIComponent(safe)}`);
      return res.json(setCached(cacheKey, json, 5 * 60 * 1000));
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
          data?: Array<{
            mal_id: number;
            title: string;
            type?: string;
            score?: number;
            synopsis?: string;
            images?: { jpg?: { large_image_url?: string } };
          }>;
        }>(endpoint);
        const media = (jikan?.data || []).map((a) => ({
          title: a.title,
          slug: normalizeMatchTitle(a.title).replace(/\s+/g, '-'),
          cover: a.images?.jpg?.large_image_url || '',
          type: a.type || 'TV Anime',
          rating: a.score ? String(a.score) : undefined,
          synopsis: a.synopsis || '',
          malId: a.mal_id,
        }));
        return res.json(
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
        return res.status(502).json({
          success: false,
          message: (err as Error)?.message || 'Error consultando catálogo',
        });
      }
    }
  });

  app.get('/api/anime/:slug', async (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim();
    if (!slug) return res.status(400).json({ success: false, message: 'Slug requerido' });

    const cacheKey = `anime:${slug}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return res.json(cached);

    try {
      const json = await fetchJsonUpstream<{ success?: boolean; data?: unknown }>(
        `${UPSTREAM.api}/api/anime/${encodeURIComponent(slug)}`
      );
      if (json?.data) {
        return res.json(setCached(cacheKey, json, 10 * 60 * 1000));
      }
    } catch {
      // Fall back to direct HTML scrape or Jikan metadata
    }

    try {
      const scraped = await parseAnimeAv1HtmlDetail(slug);
      return res.json(setCached(cacheKey, { success: true, data: scraped }, 8 * 60 * 1000));
    } catch {
      // Continue to Jikan fallback
    }

    try {
      const jikanDetail = await fetchJikanFallbackAnime(slug);
      if (jikanDetail) {
        return res.json(setCached(cacheKey, { success: true, data: jikanDetail }, 8 * 60 * 1000));
      }
    } catch {
      // ignore
    }

    return res.status(404).json({ success: false, message: 'No se encontró información para este anime' });
  });

  app.get('/api/anime/:slug/:ep', async (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim();
    const ep = Math.max(1, parseInt(String(req.params.ep || '1'), 10) || 1);
    try {
      const json = await fetchJsonUpstream(
        `${UPSTREAM.api}/api/anime/${encodeURIComponent(slug)}/${ep}`
      );
      return res.json(json);
    } catch (err) {
      return res.status(502).json({
        success: false,
        message: (err as Error)?.message || 'No se pudo cargar el episodio',
      });
    }
  });

  /* -------------------------------------------------------------------------
     EXTRACTOR UNIFICADO DE VIDEO (MP4 / HLS) Y DOBLAJES SIN ANUNCIOS
     ------------------------------------------------------------------------- */
  app.get('/api/episode/resolve', async (req: Request, res: Response) => {
    const slug = String(req.query.slug || '').trim();
    const ep = Math.max(1, parseInt(String(req.query.ep || '1'), 10) || 1);
    const title = String(req.query.title || '').trim();
    const rawAudio = String(req.query.audio || 'auto').trim();
    const requestedAudio: AudioLangId | 'auto' =
      rawAudio === 'jp-sub' || rawAudio === 'es-lat' || rawAudio === 'es-cast' || rawAudio === 'ar'
        ? rawAudio
        : 'auto';
    const forceRefresh = req.query.fresh === '1';

    if (!slug) {
      return res.status(400).json({ success: false, message: 'Slug requerido' });
    }

    try {
      const data = await resolveEpisodeForAllTracks({
        slug,
        ep,
        title,
        requestedAudio,
        forceRefresh,
      });
      return res.json({ success: true, data });
    } catch (err) {
      return res.status(500).json({
        success: false,
        message: (err as Error)?.message || 'No se pudo resolver el stream del episodio',
      });
    }
  });

  /* -------------------------------------------------------------------------
     PROXY DE MEDIA (HTTP RANGE PARA MP4 + REESCRITURA DE PLAYLIST HLS .M3U8)
     ------------------------------------------------------------------------- */
  app.get('/api/proxy/media', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '');
    const rawRef = String(req.query.ref || '');
    const targetUrl = isSafeExternalUrl(rawUrl);
    if (!targetUrl) {
      return res.status(400).send('Invalid media URL');
    }

    const referer = isSafeExternalUrl(rawRef) || new URL(targetUrl).origin + '/';
    const headers: Record<string, string> = {
      'User-Agent': BROWSER_UA,
      Referer: referer,
      Origin: new URL(referer).origin,
      Accept: '*/*',
    };
    if (typeof req.headers.range === 'string') {
      headers.Range = req.headers.range;
    }

    try {
      const upstream = await fetchWithTimeout(targetUrl, { headers }, 18000);
      if (!upstream.ok && upstream.status !== 206) {
        return res.status(upstream.status).send(`Upstream returned ${upstream.status}`);
      }

      const contentType = upstream.headers.get('content-type') || '';
      const isPlaylist =
        /mpegurl/i.test(contentType) || /\.m3u8(\?|#|$)/i.test(targetUrl);

      if (isPlaylist) {
        const text = await upstream.text();
        const baseUrl = upstream.url || targetUrl;
        const rewritten = text
          .split(/\r?\n/)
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

        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.status(200).send(rewritten);
      }

      res.status(upstream.status);
      const passHeaders = [
        'content-type',
        'content-length',
        'content-range',
        'accept-ranges',
      ];
      for (const h of passHeaders) {
        const v = upstream.headers.get(h);
        if (v) res.setHeader(h, v);
      }
      const rawCt = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!rawCt || rawCt.includes('octet-stream')) {
        if (/\.mp4(\?|#|$)/i.test(targetUrl)) {
          res.setHeader('Content-Type', 'video/mp4');
        } else if (/\.webm(\?|#|$)/i.test(targetUrl)) {
          res.setHeader('Content-Type', 'video/webm');
        } else if (/\.ts(\?|#|$)/i.test(targetUrl)) {
          res.setHeader('Content-Type', 'video/mp2t');
        }
      }
      if (!upstream.headers.get('accept-ranges')) {
        res.setHeader('Accept-Ranges', 'bytes');
      }
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=600');

      if (!upstream.body) {
        return res.end();
      }
      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as import('stream/web').ReadableStream
      );
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      nodeStream.pipe(res);
      return;
    } catch (err) {
      if (!res.headersSent) {
        res.status(502).send((err as Error)?.message || 'Media proxy error');
      }
      return;
    }
  });

  /* -------------------------------------------------------------------------
     SUBTITULOS AUTOMÁTICOS (ANILIST + ARM + OPENSUBTITLES V3 MULTI-IDIOMA)
     ------------------------------------------------------------------------- */
  const SUB_LANG_CATALOG: Record<string, { srclang: string; name: string; priority: number }> = {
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
  };

  app.get('/api/subtitles', async (req: Request, res: Response) => {
    let malId = String(req.query.malId || '').trim();
    const title = String(req.query.title || '').trim();
    const season = Math.max(1, parseInt(String(req.query.season || '1'), 10) || 1);
    const ep = Math.max(1, parseInt(String(req.query.ep || '1'), 10) || 1);

    const cacheKey = `subs-v2:${malId}:${title.toLowerCase()}:${season}:${ep}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return res.json(cached);

    try {
      if (!malId && title) {
        // 1) Fast AniList GraphQL lookup for MAL ID
        try {
          const alRes = await fetchWithTimeout(
            UPSTREAM.meta,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'User-Agent': BROWSER_UA,
              },
              body: JSON.stringify({
                query: 'query ($search: String) { Media(search: $search, type: ANIME) { idMal } }',
                variables: { search: title },
              }),
            },
            5000
          );
          if (alRes.ok) {
            const alJson = (await alRes.json()) as { data?: { Media?: { idMal?: number } } };
            if (alJson?.data?.Media?.idMal) {
              malId = String(alJson.data.Media.idMal);
            }
          }
        } catch {
          // ignore AniList error
        }

        // 2) Jikan fallback if AniList had no match
        if (!malId) {
          const jikan = await fetchJsonUpstream<{ data?: Array<{ mal_id?: number }> }>(
            `${UPSTREAM.jikan}/anime?q=${encodeURIComponent(title)}&limit=1`
          ).catch(() => null);
          if (jikan?.data?.[0]?.mal_id) {
            malId = String(jikan.data[0].mal_id);
          }
        }
      }

      if (!malId) {
        return res.json({ success: true, tracks: [], reason: 'no_mal_id' });
      }

      const arm = await fetchJsonUpstream<{ imdb?: string }>(
        `${UPSTREAM.arm}/api/v2/ids?source=myanimelist&id=${encodeURIComponent(malId)}`
      ).catch(() => null);

      if (!arm?.imdb) {
        return res.json({ success: true, tracks: [], reason: 'no_imdb' });
      }

      let stremio = await fetchJsonUpstream<{
        subtitles?: Array<{ lang?: string; url?: string; subtitleFileName?: string }>;
      }>(`${UPSTREAM.subs}/subtitles/series/${encodeURIComponent(arm.imdb)}:${season}:${ep}.json`).catch(() => null);

      if ((!stremio?.subtitles || !stremio.subtitles.length) && season !== 1) {
        stremio = await fetchJsonUpstream<{
          subtitles?: Array<{ lang?: string; url?: string; subtitleFileName?: string }>;
        }>(`${UPSTREAM.subs}/subtitles/series/${encodeURIComponent(arm.imdb)}:1:${ep}.json`).catch(() => null);
      }

      const countByLang = new Map<string, number>();
      const tracks: Array<{
        id: string;
        lang: string;
        srclang: string;
        label: string;
        vttUrl: string;
        rawUrl: string;
        priority: number;
      }> = [];

      for (const s of stremio?.subtitles || []) {
        if (!s?.url || !s.lang) continue;
        const langCode = String(s.lang).toLowerCase().trim();
        const usedCount = countByLang.get(langCode) || 0;
        if (usedCount >= 3) continue;
        countByLang.set(langCode, usedCount + 1);

        const info = SUB_LANG_CATALOG[langCode] || {
          srclang: langCode.slice(0, 2),
          name: langCode.toUpperCase(),
          priority: 50,
        };
        const idx = usedCount + 1;
        tracks.push({
          id: `${langCode}-${idx}`,
          lang: langCode,
          srclang: info.srclang,
          label: idx > 1 ? `${info.name} #${idx}` : info.name,
          rawUrl: s.url,
          vttUrl: `/api/subtitles/vtt?url=${encodeURIComponent(s.url)}`,
          priority: info.priority,
        });
      }

      tracks.sort((a, b) => a.priority - b.priority || a.label.localeCompare(b.label));

      return res.json(setCached(cacheKey, { success: true, malId, imdb: arm.imdb, tracks }, 15 * 60 * 1000));
    } catch (err) {
      return res.json({
        success: false,
        tracks: [],
        message: (err as Error)?.message || 'Error cargando subtítulos',
      });
    }
  });

  app.get('/api/subtitles/vtt', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '');
    const targetUrl = isSafeExternalUrl(rawUrl);
    if (!targetUrl) {
      return res.status(400).send('WEBVTT\n\n');
    }
    const cacheKey = `vtt:${targetUrl}`;
    const cached = getCached<string>(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      return res.send(cached);
    }

    try {
      const upstream = await fetchWithTimeout(
        targetUrl,
        { headers: { 'User-Agent': BROWSER_UA, Accept: 'text/plain,*/*' } },
        9000
      );
      let text = '';
      if (upstream.ok) {
        text = await upstream.text();
      } else {
        text = await fetchTextUpstream(targetUrl, {}, 9000);
      }
      const vtt = srtToCleanVtt(text);
      setCached(cacheKey, vtt, 30 * 60 * 1000);
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      return res.send(vtt);
    } catch {
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      return res.status(200).send('WEBVTT\n\n');
    }
  });

  /* -------------------------------------------------------------------------
     PROXY ANILIST GRAPHQL PARA ARTE HD Y HORARIO SIN BLOQUEOS CORS
     ------------------------------------------------------------------------- */
  app.post('/api/anilist', async (req: Request, res: Response) => {
    const query = String(req.body?.query || '');
    const variables = req.body?.variables || {};
    if (!query) return res.status(400).json({ error: 'Missing query' });

    const cacheKey = `anilist:${query}:${JSON.stringify(variables)}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return res.json(cached);

    try {
      const upstream = await fetchWithTimeout(
        UPSTREAM.meta,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'User-Agent': BROWSER_UA,
          },
          body: JSON.stringify({ query, variables }),
        },
        8000
      );
      if (!upstream.ok) {
        return res.status(upstream.status).json({ error: `AniList ${upstream.status}` });
      }
      const json = await upstream.json();
      return res.json(setCached(cacheKey, json, 30 * 60 * 1000));
    } catch (err) {
      return res.status(502).json({ error: (err as Error)?.message || 'AniList unavailable' });
    }
  });

  /* -------------------------------------------------------------------------
     VITE DEV MIDDLEWARE O ARCHIVOS ESTÁTICOS DE PRODUCCIÓN
     ------------------------------------------------------------------------- */
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BY_MONTA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BY_MONTA server:', err);
  process.exit(1);
});

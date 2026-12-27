export interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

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

type AudioLangId = 'jp-sub' | 'es-lat' | 'es-cast' | 'ar';

interface ResolvedTrack {
  id: string;
  audio: AudioLangId;
  provider: string;
  quality: '1080p' | '720p' | '480p' | 'Auto';
  kind: 'mp4' | 'hls';
  streamUrl: string;
  rawUrl: string;
  referer: string;
  isDirect: true;
}

interface SearchMatchEntry {
  slug: string;
  title: string;
  url: string;
  cover?: string;
}

const memCache = new Map<string, { expiresAt: number; data: unknown }>();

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
  if (memCache.size > 300) {
    const firstKey = memCache.keys().next().value;
    if (firstKey) memCache.delete(firstKey);
  }
  memCache.set(key, { expiresAt: Date.now() + ttlMs, data });
  return data;
}

function jsonResponse(body: unknown, status = 200, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'Access-Control-Allow-Origin': '*',
    },
  });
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

function toBase64Url(str: string): string {
  try {
    return btoa(unescape(encodeURIComponent(str)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  } catch {
    return 'id';
  }
}

function decodeBase64Utf8(b64: string): string {
  const clean = b64.trim().replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

const SEQUEL_TOKENS = new Set([
  'boruto', 'shippuden', 'shippuuden', 'movie', 'ova', 'special', 'recap',
  'alternative', 'alicization', 'underworld', 'progressive', 'extra',
  'ii', 'iii', 'iv', '2', '3', '4', '2nd', '3rd', '4th', 'season', 'part', 'final', 'last',
]);

function pickBestTitleMatch(entries: SearchMatchEntry[], cleanTitle: string): SearchMatchEntry | null {
  if (!entries.length) return null;
  const target = normalizeMatchTitle(cleanTitle);
  if (!target) return null;
  const targetSet = new Set(target.split(' ').filter(Boolean));
  let best: SearchMatchEntry | null = null;
  let bestScore = -1;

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
    let score = (overlap / Math.max(1, targetSet.size)) * 0.65 + (overlap / Math.max(1, union)) * 0.35;

    let mismatch = false;
    for (const ct of cSet) if (SEQUEL_TOKENS.has(ct) && !targetSet.has(ct)) { mismatch = true; break; }
    if (!mismatch) {
      for (const tt of targetSet) if (SEQUEL_TOKENS.has(tt) && !cSet.has(tt)) { mismatch = true; break; }
    }
    if (mismatch) score -= 0.48;
    if (score > bestScore && score >= 0.55) {
      bestScore = score;
      best = entry;
    }
  }
  return best;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: 'follow' });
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
    // fallback to kuro-proxy
  }

  const proxyRes = await fetchWithTimeout(
    `${UPSTREAM.proxy}/?url=${encodeURIComponent(safe)}`,
    { headers: { 'User-Agent': BROWSER_UA, Accept: '*/*' } },
    timeoutMs
  );
  if (!proxyRes.ok) throw new Error(`HTTP ${proxyRes.status}`);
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
        const j = JSON.parse(txt) as { message?: string };
        const err = new Error(j.message || `HTTP ${res.status}`) as Error & { status?: number; isApiJson?: boolean };
        err.status = res.status;
        err.isApiJson = true;
        throw err;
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
  return /zilla-networks\.com|hqq\.tv|waaw\.|netu\.|embedgram|doubleclick|googlesyndication|adsterra|mega\.nz|1fichier\.com|mediafire\.com|rapidgator|mixdrop\.|streamtape\.|upstream\.to/i.test(url);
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
    const ref = new URL(safeUrl).origin + '/';
    return [{
      id: `direct-${toBase64Url(safeUrl).slice(0, 14)}`,
      audio,
      provider: providerLabel,
      quality: inferQuality(`${providerLabel} ${safeUrl}`),
      kind,
      streamUrl: buildMediaProxyPath(safeUrl, ref),
      rawUrl: safeUrl,
      referer: ref,
      isDirect: true,
    }];
  }

  if (isBlockedEmbedHost(safeUrl) || isNonPlayableFileHost(safeUrl)) return [];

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
    const u = new URL(valid);
    const kind = /\.m3u8(\?|#|$)/i.test(u.pathname + u.search) ? 'hls' : 'mp4';
    const ref = refOverride || safeUrl;
    results.push({
      id: `ext-${results.length}-${toBase64Url(valid).slice(0, 12)}`,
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

  if (/ok\.ru/i.test(safeUrl)) {
    const optMatch = html.match(/data-options="([^"]+)"/i);
    if (optMatch?.[1]) {
      try {
        const outer = JSON.parse(decodeHtmlEntities(optMatch[1])) as { flashvars?: { metadata?: string } };
        const metaStr = outer?.flashvars?.metadata;
        if (metaStr) {
          const meta = JSON.parse(metaStr) as {
            hlsManifestUrl?: string;
            videos?: Array<{ name?: string; url?: string }>;
          };
          if (meta.hlsManifestUrl) pushStream(meta.hlsManifestUrl, 'Auto', 'https://ok.ru/');
          for (const v of meta.videos || []) {
            if (!v?.url) continue;
            const mapQ = v.name === 'full' ? '1080p' : v.name === 'hd' ? '720p' : v.name === 'sd' ? '480p' : v.name || '';
            pushStream(v.url, mapQ, 'https://ok.ru/');
          }
        }
      } catch { /* ignore */ }
    }
  }

  const sourceTagRe = /<source\b([^>]+)>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = sourceTagRe.exec(searchCorpus)) !== null) {
    const attrs = sm[1];
    const srcM = attrs.match(/\bsrc=["']([^"']+)["']/i);
    if (!srcM?.[1]) continue;
    const lblM = attrs.match(/\b(?:label|size|res)=["']([^"']+)["']/i);
    pushStream(srcM[1], lblM?.[1] || '', safeUrl);
  }

  const explicitPatterns: RegExp[] = [
    /video_source\s*=\s*["'](https?:\/\/[^"']+)["']/gi,
    /player\.src\(\s*["'](https?:\/\/[^"']+\/[^"']*\.(?:mp4|m3u8)[^"']*)["']\s*\)/gi,
    /player\.src\(\s*\{\s*[^}]*?\bsrc\s*:\s*["'](https?:\/\/[^"']+\/[^"']*\.(?:mp4|m3u8)[^"']*)["']/gi,
    /\bsrc\s*:\s*["'](https?:\/\/[^"']+\/[^"']*\.(?:mp4|m3u8)[^"']*)["']/gi,
    /["']?(?:file|hls|hls2|hls3|hls4|mp4|url|source)["']?\s*:\s*["']((?:https?:)?\/\/[^"']+\/[^"']*\.(?:m3u8|mp4)[^"']*)["']/gi,
    /sources\s*\[\s*['"]hls['"]\s*\]\s*=\s*["'](https?:\/\/[^"']+)["']/gi,
    /<meta[^>]+property=["']og:video(?::url)?["'][^>]+content=["'](https?:\/\/[^"']+)["']/gi,
  ];
  for (const re of explicitPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(searchCorpus)) !== null) {
      if (m[1]) pushStream(m[1], '', safeUrl);
    }
  }

  if (/voe\./i.test(safeUrl)) {
    const b64M = searchCorpus.match(/['"]hls['"]\s*:\s*['"]([A-Za-z0-9+/=]{24,})['"]/i);
    if (b64M?.[1]) {
      try {
        const decoded = decodeBase64Utf8(b64M[1]);
        if (decoded.startsWith('http')) pushStream(decoded, '1080p', safeUrl);
      } catch { /* ignore */ }
    }
  }

  if (!results.length) {
    const genericRe = /(https?:\/\/[^/\s"'<>\\]+\/[^\s"'<>\\]*?\.(?:m3u8|mp4)(?:\?[^\s"'<>\\]*)?)/gi;
    let gm: RegExpExecArray | null;
    while ((gm = genericRe.exec(searchCorpus)) !== null) {
      pushStream(gm[1], '', safeUrl);
    }
  }

  return results;
}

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
    out.push({ slug, title: decodeHtmlEntities(titleM?.[1] || slug.replace(/-/g, ' ')), url: `${UPSTREAM.hd2}${m[1]}` });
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
    } catch { /* ignore */ }
  }
  return out;
}

function parseOkAnimeSearchJson(raw: string): SearchMatchEntry[] {
  try {
    const arr = JSON.parse(raw) as Array<{ slug?: string; name?: string }>;
    if (!Array.isArray(arr)) return [];
    return arr.filter((x) => x?.slug).map((x) => ({
      slug: String(x.slug).trim(),
      title: decodeHtmlEntities(x.name || String(x.slug).replace(/-/g, ' ')),
      url: `${UPSTREAM.ar1}/anime/${String(x.slug).trim()}`,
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
    out.push({ name: [text || serverName || 'AR', quality].filter(Boolean).join(' '), url });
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

  const cacheKey = `w-resolve-v2:${cleanSlug}:${epNum}`;
  let allTracks = !params.forceRefresh ? getCached<ResolvedTrack[]>(cacheKey) : null;

  if (!allTracks) {
    const candidates: Array<{ name: string; url: string; audio: AudioLangId }> = [];
    const addCand = (name: string, url: string, audio: AudioLangId) => {
      const safe = isSafeExternalUrl(url);
      if (!safe || isBlockedEmbedHost(safe)) return;
      if (candidates.some((c) => c.url === safe && c.audio === audio)) return;
      candidates.push({ name, url: safe, audio });
    };

    const av1Task = fetchJsonUpstream<{
      data?: { embeds?: Array<{ name?: string; url?: string; type?: string }>; downloads?: Array<{ name?: string; url?: string; type?: string }> };
    }>(`${UPSTREAM.api}/api/anime/${encodeURIComponent(params.slug)}/${epNum}`)
      .then((res) => {
        for (const emb of res?.data?.embeds || []) {
          if (emb?.url) addCand(emb.name || 'Stream', emb.url, classifyAudioFromType(emb.type || 'SUB', 'jp-sub'));
        }
        for (const dl of res?.data?.downloads || []) {
          if (dl?.url) addCand(dl.name || 'Directo', dl.url, classifyAudioFromType(dl.type || 'SUB', 'jp-sub'));
        }
      })
      .catch(() => {});

    const av1LatTask = fetchJsonUpstream<{
      data?: { embeds?: Array<{ name?: string; url?: string }>; downloads?: Array<{ name?: string; url?: string }> };
    }>(`${UPSTREAM.api}/api/anime/${encodeURIComponent(`${cleanSlug}-latino`)}/${epNum}`)
      .then((res) => {
        for (const emb of res?.data?.embeds || []) if (emb?.url) addCand(emb.name || 'Latino', emb.url, 'es-lat');
        for (const dl of res?.data?.downloads || []) if (dl?.url) addCand(dl.name || 'Latino', dl.url, 'es-lat');
      })
      .catch(() => {});

    const av1CastTask = fetchJsonUpstream<{
      data?: { embeds?: Array<{ name?: string; url?: string }>; downloads?: Array<{ name?: string; url?: string }> };
    }>(`${UPSTREAM.api}/api/anime/${encodeURIComponent(`${cleanSlug}-castellano`)}/${epNum}`)
      .then((res) => {
        for (const emb of res?.data?.embeds || []) if (emb?.url) addCand(emb.name || 'Castellano', emb.url, 'es-cast');
        for (const dl of res?.data?.downloads || []) if (dl?.url) addCand(dl.name || 'Castellano', dl.url, 'es-cast');
      })
      .catch(() => {});

    const tioTask = (async () => {
      try {
        let html = await fetchTextUpstream(`${UPSTREAM.hd2}/ver/${encodeURIComponent(cleanSlug)}-${epNum}`, {}, 5500).catch(() => '');
        let vids = parseTioAnimeVideos(html);
        if (!vids.length && cleanTitle) {
          const sHtml = await fetchTextUpstream(`${UPSTREAM.hd2}/directorio?q=${encodeURIComponent(cleanTitle)}`, {}, 5500).catch(() => '');
          const best = pickBestTitleMatch(parseTioAnimeSearch(sHtml), cleanTitle);
          if (best?.slug) {
            html = await fetchTextUpstream(`${UPSTREAM.hd2}/ver/${encodeURIComponent(best.slug)}-${epNum}`, {}, 5500).catch(() => '');
            vids = parseTioAnimeVideos(html);
          }
        }
        for (const v of vids) addCand(v.name, v.url, 'jp-sub');
      } catch { /* ignore */ }
    })();

    const monosTask = (async () => {
      try {
        await Promise.all([
          { s: cleanSlug, a: 'jp-sub' as AudioLangId },
          { s: `${cleanSlug}-latino`, a: 'es-lat' as AudioLangId },
          { s: `${cleanSlug}-castellano`, a: 'es-cast' as AudioLangId },
        ].map(async ({ s, a }) => {
          const html = await fetchTextUpstream(`${UPSTREAM.hd1}/ver/${encodeURIComponent(s)}-episodio-${epNum}`, {}, 5000).catch(() => '');
          for (const v of parseMonosChinosVideos(html)) addCand(v.name, v.url, a);
        }));
      } catch { /* ignore */ }
    })();

    const arTask = (async () => {
      try {
        const [okHtml, blkHtml] = await Promise.all([
          fetchTextUpstream(`${UPSTREAM.ar1}/episode/${encodeURIComponent(cleanSlug)}-episode-${epNum}`, {}, 5000).catch(() => ''),
          fetchTextUpstream(`${UPSTREAM.ar2}/watch/${encodeURIComponent(cleanSlug)}/${epNum}`, {}, 5000).catch(() => ''),
        ]);
        let okSrvs = parseOkAnimeServers(okHtml);
        let blkSrvs = parseBlkomServers(blkHtml);

        if (!okSrvs.length && cleanTitle) {
          const okRaw = await fetchTextUpstream(`${UPSTREAM.ar1}/api/search?q=${encodeURIComponent(cleanTitle)}`, {}, 5000).catch(() => '');
          const bestOk = pickBestTitleMatch(parseOkAnimeSearchJson(okRaw), cleanTitle);
          if (bestOk?.slug) {
            const h = await fetchTextUpstream(`${UPSTREAM.ar1}/episode/${encodeURIComponent(bestOk.slug)}-episode-${epNum}`, {}, 5000).catch(() => '');
            okSrvs = parseOkAnimeServers(h);
          }
        }
        if (!blkSrvs.length && cleanTitle) {
          const blkSearch = await fetchTextUpstream(`${UPSTREAM.ar2}/search?query=${encodeURIComponent(cleanTitle)}`, {}, 5000).catch(() => '');
          const bestBlk = pickBestTitleMatch(parseBlkomSearch(blkSearch), cleanTitle);
          if (bestBlk?.slug) {
            const h = await fetchTextUpstream(`${UPSTREAM.ar2}/watch/${encodeURIComponent(bestBlk.slug)}/${epNum}`, {}, 5000).catch(() => '');
            blkSrvs = parseBlkomServers(h);
          }
        }
        for (const s of [...okSrvs, ...blkSrvs]) addCand(s.name, s.url, 'ar');
      } catch { /* ignore */ }
    })();

    await Promise.all([av1Task, av1LatTask, av1CastTask, tioTask, monosTask, arTask]);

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
    const topCandidates = candidates.slice(0, 24);
    const extractedArrays = await Promise.all(
      topCandidates.map(async (c) => {
        if (isNonPlayableFileHost(c.url) || isBlockedEmbedHost(c.url)) return [];
        return await extractDirectStreamsFromEmbed(c.url, c.name, c.audio);
      })
    );

    const dedup = new Map<string, ResolvedTrack>();
    for (const t of extractedArrays.flat()) {
      const k = `${t.audio}:${t.rawUrl}`;
      if (!dedup.has(k)) dedup.set(k, t);
    }

    const qRank: Record<string, number> = { '1080p': 4, '720p': 3, Auto: 2, '480p': 1 };
    allTracks = [...dedup.values()].sort((a, b) => {
      const qa = qRank[a.quality] || 0;
      const qb = qRank[b.quality] || 0;
      if (qa !== qb) return qb - qa;
      if (a.kind !== b.kind) return a.kind === 'hls' ? -1 : 1;
      return 0;
    });

    if (allTracks.length) setCached(cacheKey, allTracks, 10 * 60 * 1000);
  }

  const audioLabels: Record<AudioLangId, string> = {
    'jp-sub': 'Japonés (Original)',
    'es-lat': 'Español Latino',
    'es-cast': 'Castellano',
    ar: 'Árabe',
  };
  const audioOrder: AudioLangId[] = ['jp-sub', 'es-lat', 'es-cast', 'ar'];
  const availableAudios = audioOrder.map((id) => {
    const matching = allTracks.filter((t) => t.audio === id && t.isDirect);
    return {
      id,
      label: audioLabels[id],
      count: matching.length,
      directCount: matching.length,
      available: matching.length > 0,
    };
  });

  let activeAudio: AudioLangId = params.requestedAudio !== 'auto' ? params.requestedAudio : 'jp-sub';
  if (params.requestedAudio === 'auto') {
    const preferred =
      availableAudios.find((a) => a.id === 'jp-sub' && a.directCount > 0) ||
      availableAudios.find((a) => a.directCount > 0);
    if (preferred) activeAudio = preferred.id;
  }

  return {
    slug: cleanSlug,
    ep: epNum,
    title: cleanTitle,
    activeAudio,
    availableAudios,
    tracks: allTracks.filter((t) => t.audio === activeAudio && t.isDirect),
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
  const cleanLine = (line: string) =>
    /opensubtitles\.org|opensubtitles\.com|advertise your product|subtitulado por.*www\.|subdivx\.com/i.test(line)
      ? ''
      : line;

  if (/^WEBVTT/i.test(normalized)) {
    return `${normalized.split('\n').map(cleanLine).join('\n')}\n`;
  }

  const out = ['WEBVTT', ''];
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
};

async function handleApiRequest(request: Request, url: URL): Promise<Response> {
  const pathname = url.pathname;

  if (pathname === '/api/health') {
    return jsonResponse({ ok: true, runtime: 'cloudflare-worker', ts: Date.now() });
  }

  if (pathname === '/api/proxy/image') {
    const targetUrl = isSafeExternalUrl(url.searchParams.get('url') || '');
    if (!targetUrl) return new Response('Invalid image URL', { status: 400 });
    try {
      const upstream = await fetchWithTimeout(
        targetUrl,
        { headers: { 'User-Agent': BROWSER_UA, Referer: new URL(targetUrl).origin + '/', Accept: 'image/*,*/*;q=0.8' } },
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
    };
    const rangeHdr = request.headers.get('range');
    if (rangeHdr) headers.Range = rangeHdr;

    try {
      const upstream = await fetchWithTimeout(targetUrl, { headers }, 18000);
      if (!upstream.ok && upstream.status !== 206) {
        return new Response(`Upstream returned ${upstream.status}`, { status: upstream.status });
      }
      const ct = upstream.headers.get('content-type') || '';
      const isPlaylist = /mpegurl/i.test(ct) || /\.m3u8(\?|#|$)/i.test(targetUrl);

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
                  return `URI=${q}${buildMediaProxyPath(new URL(uriVal, baseUrl).toString(), referer)}${q}`;
                } catch {
                  return _full;
                }
              });
            }
            try {
              return buildMediaProxyPath(new URL(trimmed, baseUrl).toString(), referer);
            } catch {
              return line;
            }
          })
          .join('\n');

        return new Response(rewritten, {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Cache-Control': 'no-store',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }

      const outHeaders = new Headers();
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const v = upstream.headers.get(h);
        if (v) outHeaders.set(h, v);
      }
      const rawCt = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!rawCt || rawCt.includes('octet-stream')) {
        if (/\.mp4(\?|#|$)/i.test(targetUrl)) outHeaders.set('Content-Type', 'video/mp4');
        else if (/\.webm(\?|#|$)/i.test(targetUrl)) outHeaders.set('Content-Type', 'video/webm');
        else if (/\.ts(\?|#|$)/i.test(targetUrl)) outHeaders.set('Content-Type', 'video/mp2t');
      }
      if (!outHeaders.has('accept-ranges')) outHeaders.set('Accept-Ranges', 'bytes');
      outHeaders.set('Access-Control-Allow-Origin', '*');
      outHeaders.set('Cache-Control', 'public, max-age=600');

      return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
    } catch (err) {
      return new Response((err as Error)?.message || 'Media proxy error', { status: 502 });
    }
  }

  if (pathname === '/api/episode/resolve') {
    const slug = (url.searchParams.get('slug') || '').trim();
    const ep = parseInt(url.searchParams.get('ep') || '1', 10) || 1;
    const title = (url.searchParams.get('title') || '').trim();
    const reqAudio = (url.searchParams.get('audio') || 'auto').trim() as AudioLangId | 'auto';
    const forceRefresh = url.searchParams.get('refresh') === '1';
    if (!slug) return jsonResponse({ success: false, message: 'Missing slug' }, 400);
    try {
      const data = await resolveEpisodeForAllTracks({ slug, ep, title, requestedAudio: reqAudio, forceRefresh });
      return jsonResponse({ success: true, data });
    } catch (err) {
      return jsonResponse({ success: false, message: (err as Error)?.message || 'Error resolving episode' }, 500);
    }
  }

  if (pathname === '/api/subtitles') {
    let malId = (url.searchParams.get('malId') || '').trim();
    const title = (url.searchParams.get('title') || '').trim();
    const season = Math.max(1, parseInt(url.searchParams.get('season') || '1', 10) || 1);
    const ep = Math.max(1, parseInt(url.searchParams.get('ep') || '1', 10) || 1);

    const cacheKey = `w-subs:${malId}:${title.toLowerCase()}:${season}:${ep}`;
    const cached = getCached<unknown>(cacheKey);
    if (cached) return jsonResponse(cached);

    try {
      if (!malId && title) {
        const cleanSearch = title.replace(/\(?(sub\s*español|latino|castellano|español)\)?/gi, '').trim();
        try {
          const gql = await fetchJsonUpstream<{ data?: { Media?: { idMal?: number } } }>(
            UPSTREAM.meta,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                query: 'query($s:String){Media(search:$s,type:ANIME){idMal}}',
                variables: { s: cleanSearch },
              }),
            },
            5000
          );
          if (gql?.data?.Media?.idMal) malId = String(gql.data.Media.idMal);
        } catch { /* ignore */ }
      }
      if (!malId) return jsonResponse({ success: true, tracks: [], reason: 'no_mal_id' });

      const armData = await fetchJsonUpstream<{ imdb?: string }>(`${UPSTREAM.arm}/api/v2/ids?mal=${encodeURIComponent(malId)}`, {}, 5000).catch(() => null);
      const imdb = armData?.imdb || '';
      if (!imdb) return jsonResponse({ success: true, tracks: [], reason: 'no_imdb_id' });

      const subRes = await fetchJsonUpstream<{ subtitles?: Array<{ id?: string; url?: string; lang?: string }> }>(
        `${UPSTREAM.subs}/subtitles/series/${encodeURIComponent(`${imdb}:${season}:${ep}`)}.json`,
        {},
        7000
      ).catch(() => ({ subtitles: [] }));

      const tracks: Array<{ id: string; lang: string; srclang: string; label: string; priority: number; rawUrl: string; vttUrl: string }> = [];
      const langCount = new Map<string, number>();
      for (const s of subRes?.subtitles || []) {
        const code = String(s?.lang || '').toLowerCase().trim();
        const rawUrl = isSafeExternalUrl(s?.url || '');
        if (!rawUrl || !code) continue;
        const meta = SUB_LANG_CATALOG[code] || { srclang: code.slice(0, 2), name: code.toUpperCase(), priority: 50 };
        const n = (langCount.get(meta.srclang) || 0) + 1;
        langCount.set(meta.srclang, n);
        if (n > 2) continue;
        tracks.push({
          id: `${code}-${n}-${s?.id || tracks.length}`,
          lang: code,
          srclang: meta.srclang,
          label: `${meta.name} #${n}`,
          priority: meta.priority,
          rawUrl,
          vttUrl: `/api/subtitles/vtt?url=${encodeURIComponent(rawUrl)}`,
        });
      }
      tracks.sort((a, b) => a.priority - b.priority);
      const payload = { success: true, imdb, tracks };
      setCached(cacheKey, payload, 20 * 60 * 1000);
      return jsonResponse(payload);
    } catch {
      return jsonResponse({ success: true, tracks: [] });
    }
  }

  if (pathname === '/api/subtitles/vtt') {
    const rawUrl = isSafeExternalUrl(url.searchParams.get('url') || '');
    if (!rawUrl) return new Response('WEBVTT\n\n', { status: 400 });
    try {
      const text = await fetchTextUpstream(rawUrl, {}, 9000);
      return new Response(srtToCleanVtt(text), {
        status: 200,
        headers: {
          'Content-Type': 'text/vtt; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
          'Access-Control-Allow-Origin': '*',
        },
      });
    } catch {
      return new Response('WEBVTT\n\n', { status: 502 });
    }
  }

  if (pathname === '/api/anilist' && request.method === 'POST') {
    try {
      const body = await request.json() as { query?: string; variables?: unknown };
      const query = String(body?.query || '');
      const variables = body?.variables || {};
      if (!query) return jsonResponse({ error: 'Missing query' }, 400);
      const cacheKey = `w-anilist:${query}:${JSON.stringify(variables)}`;
      const cached = getCached<unknown>(cacheKey);
      if (cached) return jsonResponse(cached);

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
      if (!upstream.ok) return jsonResponse({ error: `AniList ${upstream.status}` }, upstream.status);
      const json = await upstream.json();
      return jsonResponse(setCached(cacheKey, json, 30 * 60 * 1000));
    } catch (err) {
      return jsonResponse({ error: (err as Error)?.message || 'AniList unavailable' }, 502);
    }
  }

  // Catalog & detail pass-through to AnimeAV1 upstream (with kuro-proxy fallback inside fetchJsonUpstream)
  if (
    pathname.startsWith('/api/list/') ||
    pathname === '/api/search' ||
    pathname === '/api/search/by-url' ||
    pathname === '/api/search/by-filter' ||
    pathname.startsWith('/api/anime/')
  ) {
    const upstreamUrl = `${UPSTREAM.api}${pathname}${url.search}`;
    try {
      if (request.method === 'POST') {
        const bodyTxt = await request.text();
        const data = await fetchJsonUpstream(upstreamUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bodyTxt,
        });
        return jsonResponse(data);
      }
      const data = await fetchJsonUpstream(upstreamUrl, { method: 'GET' });
      return jsonResponse(data);
    } catch (err) {
      const e = err as { status?: number; message?: string };
      return jsonResponse({ success: false, message: e?.message || 'Error consultando catálogo' }, e?.status || 502);
    }
  }

  return jsonResponse({ success: false, message: 'Not found' }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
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
    if (url.pathname.startsWith('/api/')) {
      return await handleApiRequest(request, url);
    }
    return await env.ASSETS.fetch(request);
  },
};

// Compiled network gateway & sanitizer — bundled and minified via Vite
// so upstream provider addresses are not exposed inline in index.html source.
import {
  extractDirectVideoCandidatesFromHtml,
  formatPlayerRemaining,
  inferAudioLangFromLabel,
  pickBestSourceForPreferences,
} from '../utils/streamExtractor';

const d = (codes: number[]): string =>
  codes.map((c) => String.fromCharCode(c ^ 73)).join('');

const escRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// XOR-encoded endpoint & host fragments (decoded only at runtime in compiled bundle)
const G = {
  api: d([33, 61, 61, 57, 58, 115, 102, 102, 40, 39, 32, 36, 44, 40, 63, 120, 103, 40, 33, 36, 44, 45, 59, 40, 39, 46, 44, 37, 103, 42, 38, 36]),
  proxy: d([33, 61, 61, 57, 58, 115, 102, 102, 34, 60, 59, 38, 100, 57, 59, 38, 49, 48, 103, 38, 58, 58, 38, 58, 58, 120, 123, 122, 62, 103, 62, 38, 59, 34, 44, 59, 58, 103, 45, 44, 63]),
  catSite: d([33, 61, 61, 57, 58, 115, 102, 102, 40, 39, 32, 36, 44, 40, 63, 120, 103, 42, 38, 36]),
  ar1: d([33, 61, 61, 57, 58, 115, 102, 102, 62, 62, 122, 103, 38, 34, 40, 39, 32, 36, 44, 103, 49, 48, 51]),
  ar2: d([33, 61, 61, 57, 58, 115, 102, 102, 40, 39, 32, 36, 44, 43, 37, 34, 38, 36, 103, 39, 44, 61]),
  hd1: d([33, 61, 61, 57, 58, 115, 102, 102, 36, 38, 39, 38, 58, 42, 33, 32, 39, 38, 58, 123, 103, 42, 38, 36]),
  hd2: d([33, 61, 61, 57, 58, 115, 102, 102, 61, 32, 38, 40, 39, 32, 36, 44, 103, 42, 38, 36]),
  hd3: d([33, 61, 61, 57, 58, 115, 102, 102, 58, 33, 40, 33, 32, 32, 45, 100, 40, 39, 32, 36, 44, 103, 39, 44, 61]),
  meta: d([33, 61, 61, 57, 58, 115, 102, 102, 46, 59, 40, 57, 33, 56, 37, 103, 40, 39, 32, 37, 32, 58, 61, 103, 42, 38]),
  arm: d([33, 61, 61, 57, 58, 115, 102, 102, 40, 59, 36, 103, 33, 40, 46, 37, 60, 39, 45, 103, 45, 44, 63]),
  subs: d([33, 61, 61, 57, 58, 115, 102, 102, 38, 57, 44, 39, 58, 60, 43, 61, 32, 61, 37, 44, 58, 100, 63, 122, 103, 58, 61, 59, 44, 36, 103, 32, 38]),
  ar1Host: d([62, 62, 122, 103, 38, 34, 40, 39, 32, 36, 44, 103, 49, 48, 51]),
  ar1Domain: d([38, 34, 40, 39, 32, 36, 44, 103, 49, 48, 51]),
  ar2Host: d([40, 39, 32, 36, 44, 43, 37, 34, 38, 36, 103, 39, 44, 61]),
  hd1Host: d([36, 38, 39, 38, 58, 42, 33, 32, 39, 38, 58, 123, 103, 42, 38, 36]),
  hd2Host: d([61, 32, 38, 40, 39, 32, 36, 44, 103, 42, 38, 36]),
  hd3Host: d([58, 33, 40, 33, 32, 32, 45, 100, 40, 39, 32, 36, 44, 103, 39, 44, 61]),
  catHost: d([40, 39, 32, 36, 44, 40, 63, 120, 103, 42, 38, 36]),
  bkHost: d([43, 34, 63, 32, 45, 44, 38, 103, 58, 32, 61, 44]),
  svHost: d([58, 44, 39, 45, 63, 32, 45, 103, 42, 38, 36]),
  mmax1: d([58, 33, 40, 59, 44, 125, 36, 40, 49]),
  mmax2: d([36, 44, 46, 40, 36, 40, 49]),
  blockedEmbed: d([51, 32, 37, 37, 40, 100, 39, 44, 61, 62, 38, 59, 34, 58, 103, 42, 38, 36]),
  skipEmbed: d([33, 56, 56, 103, 61, 63]),
} as const;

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

export function isProxyableHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === G.catHost ||
      host.endsWith(`.${G.catHost}`) ||
      host === G.ar1Domain ||
      host.endsWith(`.${G.ar1Domain}`) ||
      host === G.ar2Host ||
      host.endsWith(`.${G.ar2Host}`)
    );
  } catch {
    return false;
  }
}

const REGEX_PATTERNS = Object.freeze({
  ar1AnimeHref: new RegExp(`href="(https:\\/\\/${escRe(G.ar1Host)}\\/anime\\/[^"#?]+)"`, 'i'),
  ar1EpHref: new RegExp(`href="(https:\\/\\/${escRe(G.ar1Host)}\\/episode\\/[^"#?]+)"`, 'i'),
  ar1EpHrefAll: new RegExp(`href="(https:\\/\\/${escRe(G.ar1Host)}\\/episode\\/[^"]+)"`, 'gi'),
  ar1Match: new RegExp(escRe(G.ar1Domain), 'i'),
  ar2Href: new RegExp(`href="(https:\\/\\/${escRe(G.ar2Host)}\\/(?:anime|movie|ova|special|series)\\/[^"#?]+)"`, 'i'),
  ar2SlugStrip: new RegExp(`^https:\\/\\/${escRe(G.ar2Host)}\\/(?:anime|movie|ova|special|series)\\/`, 'i'),
  ar2Match: new RegExp(escRe(G.ar2Host), 'i'),
  hd3SeasonAll: new RegExp(`href="(https:\\/\\/${escRe(G.hd3Host)}\\/seasons\\/[^"#?]+)"`, 'gi'),
  hd3SearchTitled: new RegExp(`href="(https:\\/\\/${escRe(G.hd3Host)}\\/(?:seasons|series)\\/([^"\\/?#]+)\\/?)"[^>]*title="([^"]*)"`, 'gi'),
  hd3SearchFallback: new RegExp(`href="(https:\\/\\/${escRe(G.hd3Host)}\\/(?:seasons|series)\\/([^"\\/?#]+)\\/?)"`, 'gi'),
  hd3EpAll: new RegExp(`href="(https:\\/\\/${escRe(G.hd3Host)}\\/episodes\\/[^"]+)"`, 'gi'),
  bkEmbed: new RegExp(`${escRe(G.bkHost)}\\/embedvideo\\/`, 'i'),
  svEmbed: new RegExp(`${escRe(G.svHost)}\\/embed\\/`, 'i'),
  mmaxCheck: new RegExp(`${escRe(G.mmax1)}|${escRe(G.mmax2)}`, 'i'),
  blockedEmbed: new RegExp(escRe(G.blockedEmbed), 'i'),
  skipEmbed: new RegExp(escRe(G.skipEmbed), 'i'),
});

function fetchJsonFast(url: string, timeoutMs = 3800, noStore = false): Promise<unknown> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tid = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  const opts: RequestInit = {
    headers: { Accept: 'application/json' },
    signal: ctrl ? ctrl.signal : undefined,
  };
  if (noStore) opts.cache = 'no-store';
  return fetch(url, opts).then((r) => {
    if (tid) clearTimeout(tid);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  });
}

function hedgedGet(targetUrl: string, noStore = false): Promise<unknown> {
  const proxyUrl = `${G.proxy}/?url=${encodeURIComponent(targetUrl)}`;
  const pProxy = fetchJsonFast(proxyUrl, 3800, noStore);
  return new Promise((resolve, reject) => {
    let settled = false;
    let errs = 0;
    let pDirect: Promise<unknown> | null = null;
    const done = (data: unknown) => {
      if (!settled) {
        settled = true;
        clearTimeout(hedge);
        resolve(data);
      }
    };
    const fail = (err: unknown) => {
      errs++;
      if (!settled && errs >= 2) reject(err);
    };
    const hedge = setTimeout(() => {
      if (!settled && !pDirect) {
        pDirect = fetchJsonFast(targetUrl, 3800, noStore);
        pDirect.then(done).catch(fail);
      }
    }, 120);

    pProxy.then(done).catch((e) => {
      if (!pDirect) {
        clearTimeout(hedge);
        pDirect = fetchJsonFast(targetUrl, 3800, noStore);
        pDirect.then(done).catch(fail);
      } else {
        fail(e);
      }
    });
  });
}

export const PROVIDER_NET = Object.freeze({
  apiUrl: G.api,
  proxyUrl: G.proxy,
  catSite: G.catSite,
  ar1: G.ar1,
  ar2: G.ar2,
  hd1: G.hd1,
  hd2: G.hd2,
  hd3: G.hd3,
  meta: G.meta,
  arm: G.arm,
  subs: G.subs,
  re: REGEX_PATTERNS,
  sanitizeHttpUrl,
  isProxyableHost,
});

declare global {
  interface Window {
    __BYMONTA_NET__?: typeof PROVIDER_NET;
    __BYMONTA_EXTRACTOR__?: {
      extractDirectVideoCandidatesFromHtml: typeof extractDirectVideoCandidatesFromHtml;
      inferAudioLangFromLabel: typeof inferAudioLangFromLabel;
      pickBestSourceForPreferences: typeof pickBestSourceForPreferences;
      formatPlayerRemaining: typeof formatPlayerRemaining;
    };
    __BYMONTA_PREFETCH__?: {
      latest: Promise<unknown> | null;
      latestReleases: Promise<unknown> | null;
      popular: Promise<unknown> | null;
    };
  }
}

if (typeof window !== 'undefined') {
  window.__BYMONTA_NET__ = PROVIDER_NET;
  window.__BYMONTA_EXTRACTOR__ = {
    extractDirectVideoCandidatesFromHtml,
    inferAudioLangFromLabel,
    pickBestSourceForPreferences,
    formatPlayerRemaining,
  };
  if (!window.__BYMONTA_PREFETCH__) {
    window.__BYMONTA_PREFETCH__ = {
      latest: hedgedGet(`${G.api}/api/list/latest-episodes`, true).catch(() => null),
      latestReleases: hedgedGet(
        `${G.api}/api/search/by-url?url=${encodeURIComponent(`${G.catSite}/catalogo?order=latest_released&page=1`)}`,
        true
      ).catch(() => null),
      popular: hedgedGet(
        `${G.api}/api/search/by-url?url=${encodeURIComponent(`${G.catSite}/catalogo?order=popular&page=1`)}`,
        false
      ).catch(() => null),
    };
  }
  window.dispatchEvent(new Event('bymonta:net-ready'));
}

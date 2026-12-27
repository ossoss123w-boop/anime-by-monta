export type AudioDubLang = 'jp' | 'es' | 'ar';
export type SubtitleAutoLang = 'off' | 'es' | 'ar';
export type PreferredQuality = 'auto' | '1080p' | '720p' | '480p';

export interface ExtractableSource {
  id?: string;
  label: string;
  url: string;
  mode: 'video' | 'iframe';
  isDirect: boolean;
  audioLang?: AudioDubLang;
  quality?: PreferredQuality;
}

const AD_DOMAIN_PATTERN = /(doubleclick\.net|googlesyndication|adservice|popads|popcash|exoclick|juicyads|trafficjunky|propellerads|adsterra|onclickalgo|hilltopads|acint|bnserving)/i;
const BROKEN_DIRECT_DOMAIN_PATTERN = /(vidcache\.net)/i;

function decodeEscapes(raw: string): string {
  return String(raw || '')
    .replace(/\\u002F/gi, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .trim();
}

function inferQualityFromText(text: string): PreferredQuality {
  const s = String(text || '').toLowerCase();
  if (/1080p?|fhd|full\s*hd/.test(s)) return '1080p';
  if (/720p?|hd/.test(s)) return '720p';
  if (/480p?|360p?|sd/.test(s)) return '480p';
  return 'auto';
}

export function extractDirectVideoCandidatesFromHtml(
  html: string,
  embedUrl = ''
): Array<{ url: string; quality: PreferredQuality; isHls: boolean }> {
  const body = String(html || '');
  if (!body) return [];

  const found = new Map<string, { url: string; quality: PreferredQuality; isHls: boolean }>();

  const addCandidate = (rawUrl: string, hint = '') => {
    const clean = decodeEscapes(rawUrl);
    if (!/^https?:\/\//i.test(clean)) return;
    if (AD_DOMAIN_PATTERN.test(clean) || BROKEN_DIRECT_DOMAIN_PATTERN.test(clean)) return;
    if (!/\.(m3u8|mp4|webm|ogg)(\?|#|$)/i.test(clean) && !/\/hls\//i.test(clean)) return;
    const isHls = /\.m3u8(\?|#|$)/i.test(clean);
    const quality = inferQualityFromText(`${hint} ${clean} ${embedUrl}`);
    if (!found.has(clean)) {
      found.set(clean, { url: clean, quality, isHls });
    }
  };

  // 1. <source src="...mp4/m3u8"> and <video src="...mp4/m3u8">
  const mediaTagRe = /<(?:source|video)\b[^>]*src=["']([^"']+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = mediaTagRe.exec(body)) !== null) {
    addCandidate(m[1], m[0]);
  }

  // 2. Common JS embed keys: hls, file, video_source, sources, mp4, url
  const kvPatterns = [
    /(?:video_source|hls_url|stream_url|hls|file|src|url|mp4)\s*[:=]\s*["'](https?:[^"']+\.(?:m3u8|mp4|webm)[^"']*)["']/gi,
    /["'](https?:\\?\/\\?\/[^"'\s<>]+\.(?:m3u8|mp4)(?:\?[^"'\s<>]*)?)["']/gi,
  ];
  for (const re of kvPatterns) {
    while ((m = re.exec(body)) !== null) {
      const context = body.slice(Math.max(0, m.index - 60), m.index + m[0].length + 60);
      addCandidate(m[1], context);
    }
  }

  // 3. Base64-encoded HLS strings used by VOE/StreamWish embeds (`'hls': 'aHR0cHM6...'` or `atob('...')`)
  const b64HlsRe = /['"]?(?:hls|source|mp4)['"]?\s*:\s*['"]([A-Za-z0-9+/=]{24,})['"]/gi;
  while ((m = b64HlsRe.exec(body)) !== null) {
    try {
      const decoded =
        typeof Buffer !== 'undefined'
          ? Buffer.from(m[1], 'base64').toString('utf8')
          : typeof atob === 'function'
            ? atob(m[1])
            : '';
      if (/^https?:\/\//i.test(decoded)) {
        addCandidate(decoded, '1080p');
      }
    } catch {
      // ignore invalid base64
    }
  }

  const qualityWeight = (q: PreferredQuality, isHls: boolean) => {
    if (q === '1080p') return 40 + (isHls ? 2 : 0);
    if (q === '720p') return 30 + (isHls ? 2 : 0);
    if (isHls) return 25;
    if (q === '480p') return 10;
    return 20;
  };

  return [...found.values()].sort(
    (a, b) => qualityWeight(b.quality, b.isHls) - qualityWeight(a.quality, a.isHls)
  );
}

export function inferAudioLangFromLabel(label: string): AudioDubLang {
  const s = String(label || '').toLowerCase();
  if (/^ar\b|\bar\s*hd\b|\(ar\)|árabe|arabic|okanime|blkom|shahiid|share4max|megamax|anime4up/.test(s)) return 'ar';
  if (/\bdub\b|\blatino\b|\bcastellano\b|\bdoblaje\b|\bespañol dub\b/i.test(s)) return 'es';
  return 'jp';
}

export function pickBestSourceForPreferences(
  sources: ExtractableSource[],
  audioLang: AudioDubLang,
  preferredQuality: PreferredQuality = 'auto',
  blockedHostRe?: RegExp
): ExtractableSource | null {
  if (!Array.isArray(sources) || !sources.length) return null;

  const scoreSource = (src: ExtractableSource): number => {
    let score = 0;
    const url = String(src.url || '').toLowerCase();
    const label = String(src.label || '').toLowerCase();
    const srcAudio = src.audioLang || inferAudioLangFromLabel(src.label);

    if (blockedHostRe && blockedHostRe.test(url)) return -9999;

    // Audio match is highest priority
    if (srcAudio === audioLang) {
      score += 500;
    } else if (audioLang === 'jp' && srcAudio !== 'ar' && !/\bdub\b|\blatino\b|\bcastellano\b/.test(label)) {
      score += 420;
    } else if (audioLang === 'es' && (srcAudio === 'es' || /\bdub\b|\blatino\b|\bcastellano\b/.test(label))) {
      score += 500;
    }

    // Direct HTML5 video always strongly preferred (ad-free + subtitles + custom controls)
    if (src.isDirect || src.mode === 'video') {
      score += 300;
    }

    // Quality match
    const q = src.quality || inferQualityFromText(`${src.label} ${src.url}`);
    if (preferredQuality !== 'auto' && q === preferredQuality) {
      score += 120;
    } else if (q === '1080p') {
      score += 90;
    } else if (q === '720p') {
      score += 65;
    } else if (q === '480p') {
      score += 25;
    }

    // Host reliability bonus & Cloudflare white-screen iframe penalty
    if (url.includes('.m3u8')) score += 45;
    if (url.includes('mp4upload') || url.includes('sendvid') || url.includes('bkvideo')) score += 45;
    if (url.includes('share4max') || url.includes('megamax')) score += 40;
    if (url.includes('byse') || url.includes('upn')) score += 30;
    if (url.includes('filemoon') || url.includes('streamwish')) score += 25;
    if (!src.isDirect && src.mode !== 'video' && /(voe\.sx|zilla-networks\.com)/i.test(url)) {
      score -= 450;
    }
    if (!src.isDirect && src.mode !== 'video' && /mega\.nz\//i.test(url)) {
      score -= 400;
    }
    if (!src.isDirect && src.mode !== 'video' && /yourupload\.com/i.test(url)) {
      score -= 120;
    }

    return score;
  };

  const sorted = [...sources]
    .map((src) => ({ src, score: scoreSource(src) }))
    .filter((entry) => entry.score > -5000)
    .sort((a, b) => b.score - a.score);

  return sorted[0]?.src || sources[0] || null;
}

export function formatPlayerRemaining(currentSeconds: number, durationSeconds: number): string {
  const cur = Math.max(0, Math.floor(Number(currentSeconds) || 0));
  const dur = Math.max(0, Math.floor(Number(durationSeconds) || 0));
  const fmt = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  if (dur <= 0) return `${fmt(cur)} / 00:00`;
  const rem = Math.max(0, dur - cur);
  return `${fmt(cur)} / -${fmt(rem)}`;
}

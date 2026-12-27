export interface SvelteDataEnvelope {
  type?: string;
  nodes?: Array<{
    type?: string;
    data?: unknown[];
    status?: number;
  } | null>;
}

/**
 * Decodes SvelteKit `__data.json` devalue-serialized flat pointer arrays into nested JS objects.
 */
export function decodeSvelteKitDevalue(
  table: unknown[],
  index = 0,
  memo = new Map<number, unknown>()
): unknown {
  if (!Array.isArray(table) || typeof index !== 'number' || index < 0 || index >= table.length) {
    return index;
  }
  if (memo.has(index)) return memo.get(index);

  const raw = table[index];
  if (raw === null || typeof raw !== 'object') {
    return raw;
  }

  if (Array.isArray(raw)) {
    const out: unknown[] = [];
    memo.set(index, out);
    for (const item of raw) {
      out.push(typeof item === 'number' ? decodeSvelteKitDevalue(table, item, memo) : item);
    }
    return out;
  }

  const out: Record<string, unknown> = {};
  memo.set(index, out);
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    out[key] = typeof val === 'number' ? decodeSvelteKitDevalue(table, val, memo) : val;
  }
  return out;
}

export function extractLatestNodeData(envelope: SvelteDataEnvelope | null | undefined): Record<string, unknown> | null {
  if (!envelope || !Array.isArray(envelope.nodes)) return null;
  for (let i = envelope.nodes.length - 1; i >= 0; i--) {
    const node = envelope.nodes[i];
    if (node && node.type === 'data' && Array.isArray(node.data) && node.data.length > 0) {
      const decoded = decodeSvelteKitDevalue(node.data, 0);
      if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
        return decoded as Record<string, unknown>;
      }
    }
  }
  return null;
}

const STATUS_LABEL_MAP: Record<number, string> = {
  0: 'Finalizado',
  1: 'Próximamente',
  2: 'En emisión',
};

const RELATION_LABEL_MAP: Record<number, string> = {
  1: 'Precuela',
  2: 'Secuela',
  3: 'Historia paralela',
  4: 'Spin-off',
  5: 'Resumen',
  6: 'Versión alternativa',
  7: 'Escenario alternativo',
  8: 'Padre',
  9: 'Personaje',
  10: 'Relacionado',
};

function buildCdnAssetUrl(
  cdnBase: string,
  folder: 'covers' | 'thumbnails' | 'backdrops',
  id: unknown
): string {
  const cleanId = id !== undefined && id !== null ? String(id).trim() : '';
  if (!cleanId) return '';
  const base = cdnBase.replace(/\/+$/, '');
  return `${base}/${folder}/${encodeURIComponent(cleanId)}.jpg`;
}

function mapMediaCard(
  item: Record<string, unknown>,
  siteBase: string,
  cdnBase: string
): Record<string, unknown> {
  const slug = String(item.slug || '').trim();
  const cat = (item.category && typeof item.category === 'object' ? item.category : {}) as Record<string, unknown>;
  const id = item.id;
  return {
    id,
    title: String(item.title || '').trim(),
    slug,
    synopsis: String(item.synopsis || '').trim(),
    type: String(cat.name || 'TV Anime'),
    rating: item.score != null ? Number(item.score) : undefined,
    cover: buildCdnAssetUrl(cdnBase, 'covers', id),
    url: slug ? `${siteBase.replace(/\/+$/, '')}/media/${slug}` : '',
  };
}

export function resolveApiEndpointToSiteDataUrl(
  endpoint: string,
  siteBase: string,
  bodyJson?: string | null
): string | null {
  const cleanBase = siteBase.replace(/\/+$/, '');
  const cleanEndpoint = String(endpoint || '').trim();
  if (!cleanEndpoint) return null;

  const [pathOnly, rawQuery = ''] = cleanEndpoint.split('?');
  const qs = new URLSearchParams(rawQuery);

  if (pathOnly === '/api/list/latest-episodes') {
    return `${cleanBase}/__data.json`;
  }

  if (pathOnly === '/api/search') {
    const q = qs.get('query') || qs.get('q') || '';
    const page = qs.get('page') || '1';
    const next = new URLSearchParams();
    if (q) next.set('search', q);
    next.set('page', page);
    return `${cleanBase}/catalogo/__data.json?${next.toString()}`;
  }

  if (pathOnly === '/api/search/by-url') {
    const targetUrl = qs.get('url') || '';
    try {
      const parsed = new URL(targetUrl);
      const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/catalogo';
      return `${cleanBase}${cleanPath}/__data.json${parsed.search}`;
    } catch {
      return `${cleanBase}/catalogo/__data.json`;
    }
  }

  if (pathOnly === '/api/search/by-filter') {
    const next = new URLSearchParams();
    next.set('order', qs.get('order') || 'popular');
    next.set('page', qs.get('page') || '1');
    if (bodyJson) {
      try {
        const body = JSON.parse(bodyJson) as { types?: string[]; genres?: string[]; statuses?: string[] };
        (body.types || []).forEach((t) => next.append('category', t));
        (body.genres || []).forEach((g) => next.append('genre', g));
        (body.statuses || []).forEach((s) => next.append('status', s));
      } catch {
        // ignore invalid filter body
      }
    }
    return `${cleanBase}/catalogo/__data.json?${next.toString()}`;
  }

  const epMatch = pathOnly.match(/^\/api\/anime\/([^/?#]+)\/([^/?#]+)$/);
  if (epMatch) {
    return `${cleanBase}/media/${encodeURIComponent(decodeURIComponent(epMatch[1]))}/${encodeURIComponent(decodeURIComponent(epMatch[2]))}/__data.json`;
  }

  const detailMatch = pathOnly.match(/^\/api\/anime\/([^/?#]+)$/);
  if (detailMatch) {
    return `${cleanBase}/media/${encodeURIComponent(decodeURIComponent(detailMatch[1]))}/__data.json`;
  }

  return null;
}

export function normalizeSiteDataForApiEndpoint(
  endpoint: string,
  envelope: SvelteDataEnvelope | null | undefined,
  siteBase: string,
  cdnBase = 'https://cdn.animeav1.com'
): { success: boolean; data?: unknown; status?: number; message?: string } {
  const pathOnly = String(endpoint || '').split('?')[0];
  const nodeData = extractLatestNodeData(envelope);
  if (!nodeData) {
    return { success: false, status: 404, message: 'Contenido no encontrado' };
  }

  if (pathOnly === '/api/list/latest-episodes') {
    const rawEps = Array.isArray(nodeData.latestEpisodes) ? nodeData.latestEpisodes : [];
    const items = rawEps.map((entry) => {
      const ep = (entry || {}) as Record<string, unknown>;
      const media = (ep.media && typeof ep.media === 'object' ? ep.media : {}) as Record<string, unknown>;
      const slug = String(media.slug || '').trim();
      const num = Number(ep.number) || 1;
      return {
        title: String(media.title || '').trim(),
        slug,
        number: num,
        cover: buildCdnAssetUrl(cdnBase, 'thumbnails', media.id),
        url: slug ? `${siteBase.replace(/\/+$/, '')}/media/${slug}/${num}` : '',
      };
    });
    return { success: true, data: items };
  }

  if (
    pathOnly === '/api/search' ||
    pathOnly === '/api/search/by-url' ||
    pathOnly === '/api/search/by-filter'
  ) {
    const rawResults = Array.isArray(nodeData.results) ? nodeData.results : [];
    const pag = (nodeData.pagination && typeof nodeData.pagination === 'object'
      ? nodeData.pagination
      : {}) as Record<string, unknown>;
    const currentPage = Number(pag.currentPage) || 1;
    const foundPages = Number(pag.totalPages) || 1;
    return {
      success: true,
      data: {
        media: rawResults.map((r) => mapMediaCard((r || {}) as Record<string, unknown>, siteBase, cdnBase)),
        currentPage,
        foundPages,
        hasNextPage: currentPage < foundPages,
      },
    };
  }

  const epMatch = pathOnly.match(/^\/api\/anime\/([^/?#]+)\/([^/?#]+)$/);
  if (epMatch) {
    const rawEmbeds = (nodeData.embeds && typeof nodeData.embeds === 'object'
      ? nodeData.embeds
      : {}) as Record<string, unknown[]>;
    const rawDownloads = (nodeData.downloads && typeof nodeData.downloads === 'object'
      ? nodeData.downloads
      : {}) as Record<string, unknown[]>;

    const embeds: Array<{ name: string; type: string; url: string }> = [];
    for (const [variant, list] of Object.entries(rawEmbeds)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        const row = (item || {}) as Record<string, unknown>;
        const url = String(row.url || '').trim();
        if (!url) continue;
        embeds.push({
          name: String(row.server || 'Stream'),
          type: String(variant || 'SUB'),
          url,
        });
      }
    }

    const downloads: Array<{ name: string; type: string; url: string }> = [];
    for (const [variant, list] of Object.entries(rawDownloads)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        const row = (item || {}) as Record<string, unknown>;
        const url = String(row.url || '').trim();
        if (!url) continue;
        downloads.push({
          name: String(row.server || 'Descarga'),
          type: String(variant || 'SUB'),
          url,
        });
      }
    }

    if (!embeds.length && !downloads.length && !nodeData.episode) {
      return { success: false, status: 404, message: 'Episodio no encontrado' };
    }
    return {
      success: true,
      data: { embeds, downloads },
    };
  }

  const detailMatch = pathOnly.match(/^\/api\/anime\/([^/?#]+)$/);
  if (detailMatch) {
    const m = (nodeData.media && typeof nodeData.media === 'object'
      ? nodeData.media
      : null) as Record<string, unknown> | null;
    if (!m) {
      return { success: false, status: 404, message: 'Anime no encontrado' };
    }
    const akaObj = (m.aka && typeof m.aka === 'object' ? m.aka : {}) as Record<string, unknown>;
    const altTitles = Object.values(akaObj)
      .map((v) => String(v || '').trim())
      .filter(Boolean);
    const genres = Array.isArray(m.genres)
      ? m.genres.map((g) => String((g as Record<string, unknown>)?.name || '').trim()).filter(Boolean)
      : [];
    const episodes = Array.isArray(m.episodes)
      ? m.episodes.map((e) => ({
          id: (e as Record<string, unknown>)?.id,
          number: Number((e as Record<string, unknown>)?.number) || 1,
        }))
      : [];
    const relations = Array.isArray(m.relations)
      ? m.relations
          .map((rel) => {
            const rObj = (rel || {}) as Record<string, unknown>;
            const dest = (rObj.destination && typeof rObj.destination === 'object'
              ? rObj.destination
              : null) as Record<string, unknown> | null;
            if (!dest?.slug) return null;
            const start = String(dest.startDate || '');
            return {
              title: String(dest.title || '').trim(),
              slug: String(dest.slug || '').trim(),
              cover: buildCdnAssetUrl(cdnBase, 'covers', dest.id),
              relation: RELATION_LABEL_MAP[Number(rObj.type)] || 'Relacionado',
              year: start ? start.slice(0, 4) : '',
            };
          })
          .filter(Boolean)
      : [];

    const cat = (m.category && typeof m.category === 'object' ? m.category : {}) as Record<string, unknown>;
    const startDate = String(m.startDate || '');
    const statusNum = Number(m.status);

    return {
      success: true,
      data: {
        id: m.id,
        title: String(m.title || '').trim(),
        slug: String(m.slug || '').trim(),
        cover: buildCdnAssetUrl(cdnBase, 'covers', m.id),
        synopsis: String(m.synopsis || '').trim(),
        type: String(cat.name || 'TV Anime'),
        year: startDate ? startDate.slice(0, 4) : '',
        status: Number.isFinite(statusNum) ? STATUS_LABEL_MAP[statusNum] || '' : '',
        rating: m.score != null ? String(m.score) : '',
        malId: m.malId || undefined,
        genres,
        alternative_titles: altTitles,
        episodes,
        related: relations,
      },
    };
  }

  return { success: false, status: 404, message: 'Endpoint no soportado' };
}

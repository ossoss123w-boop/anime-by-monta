import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractAnimeSlug,
  buildApiHeaders,
  buildProxyUrl,
  isDirectVideoUrl,
  isHlsUrl,
  srtToVtt,
  filterSubtitlesEsAr,
  buildFilterRequest,
  buildCatalogByUrlEndpoint,
  readSwrCache,
  writeSwrCache,
  upsertBoundedCacheMap,
} from './kuroCore';

test('extractAnimeSlug strips episode suffix from latest-episodes items', () => {
  assert.equal(
    extractAnimeSlug({
      title: 'Kashita Maryoku',
      number: 9,
      slug: 'kashita-maryoku-wa-revo-barai-de-kyousei-choushuu-9',
      url: 'https://animeav1.com/media/kashita-maryoku-wa-revo-barai-de-kyousei-choushuu/9',
    }),
    'kashita-maryoku-wa-revo-barai-de-kyousei-choushuu'
  );

  assert.equal(
    extractAnimeSlug({
      number: 12,
      slug: 'boruto-naruto-next-generations-12',
    }),
    'boruto-naruto-next-generations'
  );

  assert.equal(
    extractAnimeSlug({
      slug: 'isekai-nonbiri-nouka-2',
      url: 'https://animeav1.com/media/isekai-nonbiri-nouka-2',
    }),
    'isekai-nonbiri-nouka-2'
  );
});

test('buildApiHeaders never blocks empty apiKey and injects headers when present', () => {
  const withoutKey = buildApiHeaders('');
  assert.equal(withoutKey.Accept, 'application/json');
  assert.equal('x-api-key' in withoutKey, false);
  assert.equal('Authorization' in withoutKey, false);

  const withKey = buildApiHeaders('secret_123', { 'Content-Type': 'application/json' });
  assert.equal(withKey['x-api-key'], 'secret_123');
  assert.equal(withKey['Authorization'], 'Bearer secret_123');
  assert.equal(withKey['Content-Type'], 'application/json');
});

test('buildProxyUrl encodes target URL cleanly', () => {
  const proxied = buildProxyUrl(
    'https://kuro-proxy.ossoss123w.workers.dev/',
    'https://opensubtitles-v3.strem.io/subtitles/series/tt0388629:1:1.json'
  );
  assert.equal(
    proxied,
    'https://kuro-proxy.ossoss123w.workers.dev/?url=https%3A%2F%2Fopensubtitles-v3.strem.io%2Fsubtitles%2Fseries%2Ftt0388629%3A1%3A1.json'
  );
});

test('isDirectVideoUrl and isHlsUrl detect direct streams vs external embeds', () => {
  assert.equal(isDirectVideoUrl('https://cdn.example.com/ep1.mp4?token=abc'), true);
  assert.equal(isDirectVideoUrl('https://cdn.example.com/master.m3u8'), true);
  assert.equal(isHlsUrl('https://cdn.example.com/master.m3u8?e=1'), true);
  assert.equal(isDirectVideoUrl('blob:http://localhost:3000/1234'), true);
  assert.equal(isDirectVideoUrl('https://player.zilla-networks.com/play/3f4fa614'), false);
  assert.equal(isDirectVideoUrl('https://voe.sx/e/rdu4vrk5dslm'), false);
});

test('srtToVtt converts SubRip timestamps and BOM into WEBVTT', () => {
  const srt = '\uFEFF1\r\n00:00:01,250 --> 00:00:04,500\r\nHola mundo\r\n\r\n2\r\n00:00:05,000 --> 00:00:07,100\r\nSegunda línea';
  const vtt = srtToVtt(srt);
  assert.ok(vtt.startsWith('WEBVTT\n\n'));
  assert.ok(vtt.includes('00:00:01.250 --> 00:00:04.500'));
  assert.ok(vtt.includes('00:00:05.000 --> 00:00:07.100'));
  assert.ok(vtt.includes('Hola mundo'));
  assert.equal(srtToVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nTest'), 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nTest\n');
});

test('filterSubtitlesEsAr isolates spa and ara tracks', () => {
  const res = filterSubtitlesEsAr([
    { id: '1', lang: 'eng', url: 'https://subs/en.srt' },
    { id: '2', lang: 'spa', url: 'https://subs/es.srt' },
    { id: '3', lang: 'ara', url: 'https://subs/ar.srt' },
    { id: '4', lang: 'spa', url: '' },
  ]);
  assert.equal(res.spa.length, 1);
  assert.equal(res.ara.length, 1);
  assert.equal(res.all.length, 2);
});

test('buildFilterRequest and buildCatalogByUrlEndpoint construct consistent filter queries', () => {
  const req = buildFilterRequest({
    types: ['tv-anime'],
    genres: ['accion', 'isekai'],
    statuses: ['emision'],
    order: 'popular',
    page: 2,
  });
  assert.equal(req.queryString, 'order=popular&page=2');
  assert.deepEqual(req.body, {
    types: ['tv-anime'],
    genres: ['accion', 'isekai'],
    statuses: ['emision'],
  });

  const byUrl = buildCatalogByUrlEndpoint({
    types: ['tv-anime'],
    genres: ['accion'],
    statuses: [],
    order: 'popular',
    page: 1,
  });
  assert.ok(byUrl.startsWith('/api/search/by-url?url='));
  const decoded = decodeURIComponent(byUrl.split('url=')[1]);
  assert.equal(decoded, 'https://animeav1.com/catalogo?category=tv-anime&genre=accion&order=popular&page=1');
});

test('SWR cache helpers store, read within TTL, expire cleanly, and cap LRU entries', () => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
  };

  assert.equal(writeSwrCache(storage, 'latest', [{ title: 'Bleach' }], 1000), true);
  assert.deepEqual(readSwrCache(storage, 'latest', 5000, 3000), [{ title: 'Bleach' }]);
  assert.equal(readSwrCache(storage, 'latest', 1000, 3000), null);

  mem.set('broken', '{not-json');
  assert.equal(readSwrCache(storage, 'broken', 5000, 3000), null);

  upsertBoundedCacheMap(storage, 'anime_map', 'a', { id: 1 }, 2, 100);
  upsertBoundedCacheMap(storage, 'anime_map', 'b', { id: 2 }, 2, 200);
  upsertBoundedCacheMap(storage, 'anime_map', 'c', { id: 3 }, 2, 300);
  const saved = JSON.parse(mem.get('anime_map') || '{}');
  assert.deepEqual(Object.keys(saved).sort(), ['b', 'c']);
});


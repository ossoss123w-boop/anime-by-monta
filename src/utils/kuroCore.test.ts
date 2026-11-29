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
  preferCoverOverThumbnail,
  resolveRouteTab,
  extractRoomInvite,
  WEEKDAYS_ES,
  groupAndRankWeeklySchedule,
  normalizeArabicServerList,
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

test('preferCoverOverThumbnail upgrades episode thumbnail path to portrait cover path', () => {
  assert.equal(
    preferCoverOverThumbnail('https://cdn.animeav1.com/thumbnails/4491.jpg'),
    'https://cdn.animeav1.com/covers/4491.jpg'
  );
  assert.equal(
    preferCoverOverThumbnail('https://cdn.animeav1.com/covers/171.jpg'),
    'https://cdn.animeav1.com/covers/171.jpg'
  );
});

test('resolveRouteTab maps Spanish and English hashes to app views', () => {
  assert.equal(resolveRouteTab('#ultimos'), 'latest');
  assert.equal(resolveRouteTab('#calendario'), 'schedule');
  assert.equal(resolveRouteTab('#explorar'), 'explore');
  assert.equal(resolveRouteTab('#watch2together'), 'w2g');
  assert.equal(resolveRouteTab('#buscar'), 'search');
  assert.equal(resolveRouteTab('#inicio'), 'home');
  assert.equal(resolveRouteTab(''), 'home');
});

test('groupAndRankWeeklySchedule groups by weekday, filters adult/low-pop, deduplicates, and ranks top global anime first', () => {
  assert.equal(WEEKDAYS_ES.length, 7);
  assert.equal(WEEKDAYS_ES[0].label, 'Lunes');
  assert.equal(WEEKDAYS_ES[6].label, 'Domingo');

  const sample = [
    {
      airingAt: 1000,
      episode: 5,
      media: {
        id: 1,
        isAdult: false,
        popularity: 12000,
        averageScore: 70,
        title: { romaji: 'Mid Show', english: 'Mid Show' },
        coverImage: { extraLarge: 'https://img/1.jpg' },
      },
    },
    {
      airingAt: 1000,
      episode: 9,
      media: {
        id: 2,
        isAdult: false,
        popularity: 110000,
        averageScore: 88,
        title: { romaji: 'Top Hit', english: 'Top Hit Global' },
        coverImage: { extraLarge: 'https://img/2.jpg' },
      },
    },
    {
      airingAt: 1000,
      episode: 10,
      media: {
        id: 2,
        isAdult: false,
        popularity: 110000,
        averageScore: 88,
        title: { romaji: 'Top Hit', english: 'Top Hit Global' },
      },
    },
    {
      airingAt: 1000,
      episode: 1,
      media: {
        id: 3,
        isAdult: true,
        popularity: 50000,
        averageScore: 90,
        title: { romaji: 'Adult Filter' },
      },
    },
    {
      airingAt: 2000,
      episode: 3,
      media: {
        id: 4,
        isAdult: false,
        popularity: 200,
        averageScore: 95,
        title: { romaji: 'Obscure' },
      },
    },
  ];

  // Deterministic fake getDayFn: airingAt 1000 -> Monday (1), 2000 -> Friday (5)
  const grouped = groupAndRankWeeklySchedule(sample, (sec) => (sec === 1000 ? 1 : 5), 10);
  assert.equal(grouped[1].length, 2);
  assert.equal(grouped[1][0].title, 'Top Hit Global');
  assert.equal(grouped[1][1].title, 'Mid Show');
  assert.equal(grouped[5].length, 0);
});

test('extractRoomInvite parses both full Watch2Together invite URLs and raw room IDs', () => {
  assert.deepEqual(
    extractRoomInvite('https://anime-by-monta.ossoss123w.workers.dev/?room=bymonta-ab12cd&slug=shingeki-no-kyojin&ep=5'),
    { roomId: 'bymonta-ab12cd', slug: 'shingeki-no-kyojin', ep: 5 }
  );
  assert.deepEqual(
    extractRoomInvite('bymonta-xy99zz'),
    { roomId: 'bymonta-xy99zz', slug: '', ep: 1 }
  );
});

test('normalizeArabicServerList extracts Arabic embed & direct video sources safely without breaking on empty payloads', () => {
  assert.deepEqual(normalizeArabicServerList({ items: [], count: 0 }), []);
  const parsed = normalizeArabicServerList({
    servers: [
      { name: 'WitAnime HD', url: 'https://cdn.example.com/ar-ep1.mp4' },
      { server: 'StreamWish', url: 'https://streamwish.example.com/e/1234' },
      { name: 'Duplicate', url: 'https://cdn.example.com/ar-ep1.mp4' },
    ],
  });
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].label, 'WitAnime HD (AR)');
  assert.equal(parsed[0].mode, 'video');
  assert.equal(parsed[0].isDirect, true);
  assert.equal(parsed[1].label, 'StreamWish (AR)');
  assert.equal(parsed[1].mode, 'iframe');
  assert.equal(parsed[1].isDirect, false);
});

import {
  parseOkAnimeSearch,
  parseBlkomSearch,
  parseOkAnimeLatest,
  parseOkAnimeEpisodeServers,
  parseBlkomEpisodeServers,
} from './kuroCore.ts';

test('parseOkAnimeSearch & parseOkAnimeEpisodeServers extract real Arabic catalog entries and server embeds', () => {
  const searchHtml = `
    <div data-track-card="anime" data-track-anime="sword-art-online">
      <div class="anime-card">
        <img src="https://ww3.okanime.xyz/media/posters/sao.jpg" />
        <a href="https://ww3.okanime.xyz/anime/sword-art-online"></a>
        <div class="anime-details"><h3>Sword Art Online</h3></div>
      </div>
    </div>
  `;
  const search = parseOkAnimeSearch(searchHtml);
  assert.equal(search.length, 1);
  assert.equal(search[0].provider, 'OkAnime');
  assert.equal(search[0].slug, 'sword-art-online');
  assert.equal(search[0].title, 'Sword Art Online');

  const epHtml = `
    <a href="javascript:void(0)" data-server="mp4upload" data-umami-event-quality="1080p" @click="setServer('https://mp4upload.com/embed-abc.html')"><span>FHD</span>Mp4upload</a>
    <a href="javascript:void(0)" data-server="sendvid" data-umami-event-quality="720p" @click="setServer('https://sendvid.com/embed/xyz')"><span>HD</span>Sendvid</a>
  `;
  const servers = parseOkAnimeEpisodeServers(epHtml);
  assert.equal(servers.length, 2);
  assert.equal(servers[0].label, 'OkAnime · FHD Mp4upload 1080p (AR)');
  assert.equal(servers[0].url, 'https://mp4upload.com/embed-abc.html');
  assert.equal(servers[1].url, 'https://sendvid.com/embed/xyz');
});

test('parseOkAnimeLatest parses Arabic latest episode cards cleanly', () => {
  const homeHtml = `
    <div class="anime-card episode-card">
      <img src="https://ww3.okanime.xyz/media/posters/ao-ashi.jpg" alt="Ao Ashi Season 2 الحلقة 9 مترجمة">
      <span class="ep-number-badge">9</span>
      <a href="https://ww3.okanime.xyz/episode/ao-ashi-season-2-episode-9"></a>
    </div>
  `;
  const latest = parseOkAnimeLatest(homeHtml);
  assert.equal(latest.length, 1);
  assert.equal(latest[0].title, 'Ao Ashi Season 2');
  assert.equal(latest[0].episode, 9);
  assert.equal(latest[0].slug, 'ao-ashi-season-2');
});

test('parseBlkomSearch & parseBlkomEpisodeServers parse AnimeBlkom search cards and data-src servers', () => {
  const searchHtml = `
    <div class="content-inner">
      <div class="poster"><a href="https://animeblkom.net/anime/sword-art-online"><img class="lazy" data-original="/uploads/sao.jpg"></a></div>
      <div class="info"><div class="name"><a href="https://animeblkom.net/anime/sword-art-online">Sword Art Online</a></div></div>
    </div>
  `;
  const list = parseBlkomSearch(searchHtml);
  assert.equal(list.length, 1);
  assert.equal(list[0].cover, 'https://animeblkom.net/uploads/sao.jpg');
  assert.equal(list[0].slug, 'sword-art-online');

  const epHtml = `
    <span class="server active"><a data-src="https://bkvideo.site/embedvideo/123?s=abc">Blkom</a></span>
    <span class="server fansub"><a data-src="https://drive.google.com/file/d/xyz/preview">Google</a></span>
  `;
  const servers = parseBlkomEpisodeServers(epHtml);
  assert.equal(servers.length, 2);
  assert.equal(servers[0].label, 'Blkom · Blkom (AR)');
  assert.equal(servers[1].url, 'https://drive.google.com/file/d/xyz/preview');
});




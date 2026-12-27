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
  parseBkVideoMp4Sources,
  parseSendvidMp4Source,
  parseTioAnimeSearch,
  parseTioAnimeEpisodeVideos,
  parseShahiidSearch,
  parseShahiidEpisodeUrl,
  parseShahiidEpisodeServers,
  parseOkAnimeSearchJson,
  pickStrictTitleMatch,
  parseShahiidSeasonUrls,
  parseMonosChinosEpisodeServers,
} from './kuroCore';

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
    <div class="content-inner">
      <div class="poster"><a href="https://animeblkom.net/movie/the-last-naruto-the-movie"><img class="lazy" data-original="/uploads/last.jpg"></a></div>
      <div class="info"><div class="name"><a href="https://animeblkom.net/movie/the-last-naruto-the-movie">The Last: Naruto the Movie</a></div></div>
    </div>
  `;
  const list = parseBlkomSearch(searchHtml);
  assert.equal(list.length, 2);
  assert.equal(list[0].cover, 'https://animeblkom.net/uploads/sao.jpg');
  assert.equal(list[0].slug, 'sword-art-online');
  assert.equal(list[1].slug, 'the-last-naruto-the-movie');

  const epHtml = `
    <span class="server active"><a data-src="https://bkvideo.site/embedvideo/123?s=abc">Blkom</a></span>
    <span class="server fansub"><a data-src="https://drive.google.com/file/d/xyz/preview">Google</a></span>
  `;
  const servers = parseBlkomEpisodeServers(epHtml);
  assert.equal(servers.length, 2);
  assert.equal(servers[0].label, 'Blkom · Blkom (AR)');
  assert.equal(servers[1].url, 'https://drive.google.com/file/d/xyz/preview');
});

test('parseBkVideoMp4Sources & parseSendvidMp4Source extract highest-quality direct HTML5 MP4 streams', () => {
  const bkHtml = `
    <video>
      <source src="https://videos.bkvideo.site/videos/043/abc/360p.mp4?token=1" label="360p" />
      <source src="https://videos.bkvideo.site/videos/043/abc/720p.mp4?token=2" label="720p" />
      <source src="https://videos.bkvideo.site/videos/043/abc/1080p.mp4?token=3&amp;noip=yes" label="1080p" />
    </video>
  `;
  const bkSources = parseBkVideoMp4Sources(bkHtml);
  assert.equal(bkSources.length, 2);
  assert.equal(bkSources[0].label, 'Blkom Directo 1080P (AR · HTML5)');
  assert.equal(bkSources[0].url, 'https://videos.bkvideo.site/videos/043/abc/1080p.mp4?token=3&noip=yes');
  assert.equal(bkSources[0].mode, 'video');
  assert.equal(bkSources[0].isDirect, true);
  assert.equal(bkSources[1].label, 'Blkom Directo 720P (AR · HTML5)');

  const svHtml = `<script>var video_source = "https://videos2.sendvid.com/7b/39/tyu17ce5.mp4?rate=250k";</script>`;
  const svSources = parseSendvidMp4Source(svHtml);
  assert.equal(svSources.length, 1);
  assert.equal(svSources[0].label, 'Sendvid Directo HD (AR · HTML5)');
  assert.equal(svSources[0].url, 'https://videos2.sendvid.com/7b/39/tyu17ce5.mp4?rate=250k');
  assert.equal(svSources[0].mode, 'video');
});

test('parseTioAnimeSearch & parseTioAnimeEpisodeVideos extract Spanish HD servers sorted by quality', () => {
  const searchHtml = `<article><a href="/anime/ao-no-hako-season-2"><h3 class="title">Ao no Hako Season 2</h3></a></article>`;
  const matches = parseTioAnimeSearch(searchHtml);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].slug, 'ao-no-hako-season-2');

  const epHtml = `<script>var videos = [["YourUpload","https://www.yourupload.com/embed/CEIa",0,0],["Voe","https://voe.sx/e/yugq",0,0],["Netu","https://hqq.tv/player/embed_player.php?vid=1",0,1],["Mega","https://mega.nz/embed/!abc",0,0]];</script>`;
  const vids = parseTioAnimeEpisodeVideos(epHtml);
  assert.equal(vids.length, 3);
  assert.equal(vids[0].label, 'TioAnime · Voe (ES HD)');
  assert.equal(vids[1].label, 'TioAnime · Mega (ES HD)');
  assert.equal(vids[2].label, 'TioAnime · YourUpload (ES HD)');
});

test('parseShahiidSearch, parseShahiidEpisodeUrl & parseShahiidEpisodeServers extract Megamax 1080p BDrip embeds', () => {
  const searchHtml = `
    <a href="https://shahiid-anime.net/seasons/ao-no-hako-season-2/" title="Ao no Hako Season 2">Ao no Hako Season 2</a>
  `;
  const search = parseShahiidSearch(searchHtml);
  assert.equal(search.length, 1);
  assert.equal(search[0].slug, 'ao-no-hako-season-2');

  const seriesHtml = `
    <a href="https://shahiid-anime.net/episodes/ao-no-hako-season-2-ep-7/">Ep 7</a>
    <a href="https://shahiid-anime.net/episodes/ao-no-hako-season-2-ep-8/">Ep 8</a>
  `;
  assert.equal(
    parseShahiidEpisodeUrl(seriesHtml, 8),
    'https://shahiid-anime.net/episodes/ao-no-hako-season-2-ep-8/'
  );

  const epHtml = `<div class="player"><iframe src="https://share4max.com/iframe/CutUEyO7Bmtog" allowfullscreen></iframe></div>`;
  const servers = parseShahiidEpisodeServers(epHtml);
  assert.equal(servers.length, 1);
  assert.equal(servers[0].label, 'Shahiid · Megamax 1080p BDrip (AR)');
  assert.equal(servers[0].url, 'https://share4max.com/iframe/CutUEyO7Bmtog');
});

test('pickStrictTitleMatch rejects Boruto/movies/unrelated shows when user asks for Naruto', () => {
  const okResults = parseOkAnimeSearchJson([
    { name: 'Boruto: Naruto Next Generations', slug: 'boruto-naruto-next-generations', poster: 'https://img/b.jpg' },
    { name: 'Naruto Movie 1: Dai Katsugeki!!', slug: 'naruto-movie-1', poster: 'https://img/m.jpg' },
  ]);
  assert.equal(okResults.length, 2);
  assert.equal(pickStrictTitleMatch(okResults, 'Naruto'), null);

  const exactList = [
    ...okResults,
    { title: 'Naruto', slug: 'naruto' },
  ];
  assert.equal(pickStrictTitleMatch(exactList, 'Naruto')?.slug, 'naruto');
  assert.equal(pickStrictTitleMatch([{ title: 'Sword Art Online II', slug: 'sword-art-online-ii' }], 'Sword Art Online'), null);
});

test('parseShahiidSeasonUrls & parseMonosChinosEpisodeServers decode season links and base64 HD players', () => {
  const seriesHtml = `
    <a href="https://shahiid-anime.net/seasons/page/2/">Next</a>
    <a href="https://shahiid-anime.net/seasons/naruto-sub/">Naruto Season 1</a>
  `;
  assert.deepEqual(parseShahiidSeasonUrls(seriesHtml), ['https://shahiid-anime.net/seasons/naruto-sub/']);

  const voeB64 = Buffer.from('https://voe.sx/e/chrlqr49k3gz').toString('base64');
  const okB64 = Buffer.from('http://ok.ru/videoembed/6169605638687').toString('base64');
  const mcHtml = `
    <li data-player="${okB64}">ok</li>
    <li data-player="${voeB64}">voe</li>
  `;
  const servers = parseMonosChinosEpisodeServers(mcHtml);
  assert.equal(servers.length, 2);
  assert.equal(servers[0].label, 'MonosChinos · VOE (ES HD)');
  assert.equal(servers[0].url, 'https://voe.sx/e/chrlqr49k3gz');
  assert.equal(servers[1].label, 'MonosChinos · OK (ES HD)');
  assert.equal(servers[1].url, 'https://ok.ru/videoembed/6169605638687');
});

import {
  parseOkAnimeEpisodeNumbers,
  parseBlkomEpisodeNumbers,
  mergeAnimeEpisodeLists,
} from './kuroCore';

test('parseOkAnimeEpisodeNumbers & parseBlkomEpisodeNumbers ignore sidebar shows and merge new episodes', () => {
  const okHtml = `
    <a href="https://ww3.okanime.xyz/episode/kanata-kara-episode-9">Sidebar</a>
    <a href="https://ww3.okanime.xyz/episode/ao-ashi-season-2-episode-8">Ep 8</a>
    <a href="https://ww3.okanime.xyz/episode/ao-ashi-season-2-episode-9">Ep 9</a>
  `;
  assert.deepEqual(parseOkAnimeEpisodeNumbers(okHtml, 'ao-ashi-season-2'), [8, 9]);

  const blkHtml = `
    <a href="https://animeblkom.net/watch/enen-no-shouboutai-ni-no-shou/23">Sidebar 23</a>
    <a href="https://animeblkom.net/watch/ao-ashi-season-2/7">7</a>
    <a href="https://animeblkom.net/watch/ao-ashi-season-2/9">9</a>
  `;
  assert.deepEqual(parseBlkomEpisodeNumbers(blkHtml, 'ao-ashi-season-2'), [7, 9]);

  const merged = mergeAnimeEpisodeLists([{ number: 7 }, { number: 8 }], [8, 9]);
  assert.deepEqual(
    merged.map((e) => e.number),
    [7, 8, 9]
  );
  assert.equal((merged[2] as { externalOnly?: boolean }).externalOnly, true);
});

import {
  sanitizeHttpUrl,
  formatTimeMMSS,
  computeSyncedRoomSeconds,
} from './kuroCore';

test('sanitizeHttpUrl accepts http/https and rejects javascript/data injection vectors', () => {
  assert.equal(sanitizeHttpUrl('https://cdn.example.com/v.mp4'), 'https://cdn.example.com/v.mp4');
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeHttpUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeHttpUrl('blob:https://app.example/123', true), 'blob:https://app.example/123');
  assert.equal(sanitizeHttpUrl('blob:https://app.example/123', false), '');
});

test('formatTimeMMSS and computeSyncedRoomSeconds track exact synced playback time', () => {
  assert.equal(formatTimeMMSS(0), '00:00');
  assert.equal(formatTimeMMSS(305), '05:05');
  assert.equal(formatTimeMMSS(3665), '01:01:05');

  assert.equal(
    computeSyncedRoomSeconds(
      { playbackState: 'paused', positionSeconds: 300, playbackUpdatedAtMs: 1000 },
      11000
    ),
    300
  );
  assert.equal(
    computeSyncedRoomSeconds(
      { playbackState: 'playing', positionSeconds: 300, playbackUpdatedAtMs: 1000 },
      11000
    ),
    310
  );
  assert.equal(resolveRouteTab('#amigos'), 'social');
  assert.equal(resolveRouteTab('#perfil'), 'social');
});

import {
  containsArabicText,
  shouldAutoActivateSubtitles,
  isHevcOrIncompatibleCodec,
  parseWebVttCues,
} from './kuroCore';
import {
  buildAliasVariants,
  rewriteHlsPlaylist,
  isHevcOrUnsupportedCodecHint,
  isBlockedEmbedHost,
  detectCodecFromBinaryBytes,
  parseSubtitleCueStarts,
  computeSubtitleSyncMatch,
  shiftVttContent,
  decryptMegaPlayEnc,
  signMegaPlayCdnUrl,
  parseAnime4UpS2Stream,
  parseAnime4UpS2ArabicVtts,
  matchAnime4UpEpisodeLink,
  matchAnime4UpEpisodeFromHtml,
} from '../shared/streamEngine';

test('subtitle cue parser extracts ES accents/ñ and detects Arabic RTL cues cleanly with offset', () => {
  const srt = `1
00:00:01,000 --> 00:00:03,500
{\\an8}<i>¡Año nuevo en España!</i>

2
00:00:05,000 --> 00:00:08,000
مرحبا بكم في الحلقة الأولى!`;

  const cues = parseWebVttCues(srt, 0.5);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].startSec, 1.5);
  assert.equal(cues[0].endSec, 4.0);
  assert.equal(cues[0].text, '¡Año nuevo en España!');
  assert.equal(cues[0].isRtl, false);

  assert.equal(cues[1].isRtl, true);
  assert.equal(containsArabicText(cues[1].text), true);
  assert.equal(cues[1].startSec, 5.5);
});

test('shouldAutoActivateSubtitles enables ES/AR auto-subs ONLY for Japanese original audio', () => {
  assert.equal(shouldAutoActivateSubtitles('jp-sub'), true);
  assert.equal(shouldAutoActivateSubtitles('auto'), true);
  assert.equal(shouldAutoActivateSubtitles('es-lat'), false);
  assert.equal(shouldAutoActivateSubtitles('es-cast'), false);
  assert.equal(shouldAutoActivateSubtitles('ar'), false);
});

test('HEVC/10-bit detection and HLS master/media playlist rewriter handle keys, maps, and segments', () => {
  assert.equal(isHevcOrIncompatibleCodec('video_1080p_hevc_10bit.mp4'), true);
  assert.equal(isHevcOrUnsupportedCodecHint('CODECS="hvc1.1.6.L120,mp4a.40.2"'), true);
  assert.equal(isHevcOrUnsupportedCodecHint('CODECS="avc1.640028,mp4a.40.2"'), false);
  assert.equal(isBlockedEmbedHost('https://player.zilla-networks.com/play/eb4f9232'), false);

  const masterWithHevcAndAvc = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=3000000,CODECS="hvc1.1.6.L120,mp4a.40.2"
https://cdn.example.com/hevc.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2400000,CODECS="avc1.640028,mp4a.40.2"
avc/index.m3u8`;

  const rw = rewriteHlsPlaylist(masterWithHevcAndAvc, 'https://cdn.example.com/root/master.m3u8', 'https://cdn.example.com/');
  assert.equal(rw.ok, true);
  if (rw.ok) {
    assert.equal(rw.body.includes('hevc.m3u8'), false);
    assert.equal(rw.body.includes('/api/proxy/media?url='), true);
    assert.equal(rw.body.includes(encodeURIComponent('https://cdn.example.com/root/avc/index.m3u8')), true);
  }

  const mediaPlaylist = `#EXTM3U
#EXT-X-VERSION:7
#EXT-X-KEY:METHOD=AES-128,URI="enc.key"
#EXT-X-MAP:URI="https://player.zilla-networks.com/segs/abc/init.html"
#EXTINF:10.0,
https://player.zilla-networks.com/segs/abc/000.html`;
  const rwMedia = rewriteHlsPlaylist(mediaPlaylist, 'https://player.zilla-networks.com/m3u8/abc', 'https://player.zilla-networks.com/play/abc');
  assert.equal(rwMedia.ok, true);
  if (rwMedia.ok) {
    assert.ok(rwMedia.body.includes(encodeURIComponent('https://player.zilla-networks.com/m3u8/enc.key')));
    assert.ok(rwMedia.body.includes(encodeURIComponent('https://player.zilla-networks.com/segs/abc/init.html')));
    assert.ok(rwMedia.body.includes(encodeURIComponent('https://player.zilla-networks.com/segs/abc/000.html')));
  }
});

test('buildAliasVariants normalizes subtitles/colons for movies, OVAs, and sequels', () => {
  const res = buildAliasVariants(
    ['Berserk: Ougon Jidai-hen III - Kourin', 'Berserk: The Golden Age Arc III - The Advent'],
    'berserk-ougon-jidai-hen-iii-kourin'
  );
  assert.ok(res.aliases.includes('Berserk'));
  assert.ok(res.aliases.includes('Berserk: The Golden Age Arc III - The Advent'));
  assert.ok(res.slugAliases.includes('berserk-ougon-jidai-hen-iii-kourin'));
});

test('detectCodecFromBinaryBytes accurately distinguishes H.264, AV1, and HEVC ISO BMFF headers', () => {
  const toBytes = (s: string) => new TextEncoder().encode(s);
  assert.equal(detectCodecFromBinaryBytes(toBytes('0000ftypisom0000avc1mp4a')), 'h264');
  assert.equal(detectCodecFromBinaryBytes(toBytes('0000ftypiso5iso6av01mp41')), 'av1');
  assert.equal(detectCodecFromBinaryBytes(toBytes('0000ftypisom0000hvc1mp4a')), 'hevc');
  assert.equal(detectCodecFromBinaryBytes(toBytes('0000ftypisom0000hev1mp4a')), 'hevc');
  assert.equal(detectCodecFromBinaryBytes(toBytes('short')), 'unknown');
});

test('parseSubtitleCueStarts parses both SRT and VTT cue start times accurately', () => {
  const mixed = `WEBVTT

00:00:01.250 --> 00:00:03.000
Hola

00:01:05,500 --> 00:01:07,000
Adiós

02:10.000 --> 02:12.000
Fin`;
  assert.deepEqual(parseSubtitleCueStarts(mixed), [1.25, 65.5, 130]);
});

test('computeSubtitleSyncMatch detects exact 0s, shifted +6.3s / -12.5s, and rejects truncated out-of-sync tracks', () => {
  // Pseudo-random non-periodic cue timeline simulating a real anime episode
  const ref = [
    4.2, 8.7, 13.1, 21.5, 29.8, 35.4, 48.2, 57.9,
    72.3, 81.6, 95.0, 108.4, 121.7, 138.9, 152.3, 171.6,
    189.2, 205.5, 224.8, 241.1,
  ];

  // 1) Exact match (0s)
  const exact = computeSubtitleSyncMatch([...ref], ref);
  assert.equal(exact.offsetSec, 0);
  assert.equal(exact.score, 1);
  assert.equal(exact.coverageRatio, 1);

  // 2) Early by 6.3s -> engine must recommend +6.3s shift
  const early = ref.map((t) => Math.max(0.1, t - 6.3));
  const earlyMatch = computeSubtitleSyncMatch(early, ref);
  assert.ok(Math.abs(earlyMatch.offsetSec - 6.3) <= 0.2, `expected ~+6.3, got ${earlyMatch.offsetSec}`);
  assert.ok(earlyMatch.score >= 0.95);
  assert.equal(earlyMatch.coverageRatio, 1);

  // 3) Late by 12.5s -> engine must recommend -12.5s shift
  const late = ref.map((t) => t + 12.5);
  const lateMatch = computeSubtitleSyncMatch(late, ref);
  assert.ok(Math.abs(lateMatch.offsetSec + 12.5) <= 0.2, `expected ~-12.5, got ${lateMatch.offsetSec}`);
  assert.ok(lateMatch.score >= 0.95);

  // 4) Truncated / wrong-cut upload (only 12 of 20 cues, wrong spacing)
  const truncated = [2.0, 11.4, 19.8, 37.1, 44.0, 61.2, 79.9, 98.3, 117.6, 140.5, 162.8, 191.0];
  const truncMatch = computeSubtitleSyncMatch(truncated, ref);
  assert.ok(truncMatch.coverageRatio < 0.72, `expected low coverage, got ${truncMatch.coverageRatio}`);
  assert.ok(truncMatch.score < 0.72, `expected low score, got ${truncMatch.score}`);
});

test('shiftVttContent shifts timestamps forward/backward and clamps negatives to 00:00:00.000', () => {
  const vtt = `WEBVTT

00:00:02.000 --> 00:00:05.500
Line one

00:01:00.250 --> 00:01:04.750
Line two`;

  const shiftedFwd = shiftVttContent(vtt, 6.3);
  assert.ok(shiftedFwd.includes('00:00:08.300 --> 00:00:11.800'));
  assert.ok(shiftedFwd.includes('00:01:06.550 --> 00:01:11.050'));

  const shiftedBack = shiftVttContent(vtt, -5);
  assert.ok(shiftedBack.includes('00:00:00.000 --> 00:00:00.500'));
  assert.ok(shiftedBack.includes('00:00:55.250 --> 00:00:59.750'));
});

test('signMegaPlayCdnUrl signs master.m3u8 URLs with t=sub and HMAC-SHA256 token', async () => {
  const raw = 'https://fetch1.nexabloom.top/anime/e7093313bd18aab07f36fbb18a54fdf7/0d40bd381a47ca97ffb9d8216e78620c/master.m3u8';
  const signed = await signMegaPlayCdnUrl(raw, 'sub', 1700000000);
  assert.ok(signed.includes('?t=sub&token='), `unexpected signed url: ${signed}`);
  const token = decodeURIComponent(new URL(signed).searchParams.get('token') || '');
  const parts = token.split('.');
  assert.equal(parts.length, 2);
  const payload = atob(parts[0].replace(/-/g, '+').replace(/_/g, '/'));
  assert.equal(payload, '1700000090|e7093313bd18aab07f36fbb18a54fdf7/0d40bd381a47ca97ffb9d8216e78620c');

  // Decrypt invalid payload returns null cleanly instead of throwing
  assert.equal(await decryptMegaPlayEnc('not-valid-b64'), null);
});

test('parseAnime4UpS2Stream and parseAnime4UpS2ArabicVtts extract clean HLS URL and prioritize arabic-synced VTT', () => {
  const html = `
    <script>
      const src = "https://cdn2.fbpue2d.shop/?token=abc_123.def-456";
      const subs = [
        "https://animee4up.com/wp-content/uploads/vnx-subtitle/ep1.vtt?v=1",
        "https://animee4up.com/wp-content/uploads/2026/09/episode-1-arabic-synced.vtt?vnx_uploaded_subtitle=99",
        "https://animee4up.com/wp-content/uploads/2026/09/episode-1-arabic-synced.vtt?vnx_uploaded_subtitle=99"
      ];
    </script>
  `;
  assert.equal(parseAnime4UpS2Stream(html), 'https://cdn2.fbpue2d.shop/?token=abc_123.def-456');
  const vtts = parseAnime4UpS2ArabicVtts(html);
  assert.equal(vtts.length, 2);
  assert.equal(vtts[0].srclang, 'ar');
  assert.equal(vtts[0].label, 'Árabe');
  assert.ok(vtts[0].url.includes('arabic-synced.vtt'));
  assert.equal(vtts[1].label, 'Árabe #2');
  assert.ok(vtts[1].url.includes('vnx-subtitle/ep1.vtt'));

  // Rejects unsafe/missing URLs cleanly
  assert.equal(parseAnime4UpS2Stream('<script>const src = "javascript:alert(1)";</script>'), '');
  assert.deepEqual(parseAnime4UpS2ArabicVtts('<div>no subtitles</div>'), []);
});

test('matchAnime4UpEpisodeLink matches exact Arabic/Latin episode numbers without colliding with 17/70', () => {
  const links = [
    'https://animee4up.com/episode/%d8%a7%d9%86%d9%85%d9%8a-tokyo-revengers-santen-sensou-hen-%d8%a7%d9%84%d8%ad%d9%84%d9%82%d8%a9-17-%d9%85%d8%aa%d8%b1%d8%ac%d9%85%d8%a9/',
    'https://animee4up.com/episode/%d8%a7%d9%86%d9%85%d9%8a-tokyo-revengers-santen-sensou-hen-%d8%a7%d9%84%d8%ad%d9%84%d9%82%d8%a9-7-%d9%85%d8%aa%d8%b1%d8%ac%d9%85%d8%a9/',
    'https://animee4up.com/episode/%d8%a7%d9%86%d9%85%d9%8a-tokyo-revengers-santen-sensou-hen-%d8%a7%d9%84%d8%ad%d9%84%d9%82%d8%a9-13-%d9%88%d8%a7%d9%84%d8%a7%d8%ae%d9%8a%d8%b1%d8%a9-%d9%85%d8%aa%d8%b1%d8%ac%d9%85%d8%a9/',
  ];
  assert.equal(matchAnime4UpEpisodeLink(links, 7), links[1]);
  assert.equal(matchAnime4UpEpisodeLink(links, 13), links[2]);
  assert.equal(matchAnime4UpEpisodeLink(links, 17), links[0]);
  assert.equal(matchAnime4UpEpisodeLink(links, 70), '');
});

test('matchAnime4UpEpisodeFromHtml resolves random-slug Anime4Up links by visible Arabic text', () => {
  const html = `
    <a href="https://animee4up.com/episode/death-note-الحلقة-or2k8/">مشاهدة وتحميل الآن</a>
    <a href="https://animee4up.com/episode/death-note-الحلقة-nniva/"><span>الحلقة 4</span></a>
    <a href="https://animee4up.com/episode/death-note-الحلقة-yae6z/"><span>الحلقة 3</span></a>
    <a href="https://animee4up.com/episode/death-note-الحلقة-yived/"><span>الحلقة 2</span></a>
    <a href="https://animee4up.com/episode/death-note-الحلقة-or2k8/"><span>الحلقة 1</span></a>
  `;
  assert.equal(
    matchAnime4UpEpisodeFromHtml(html, 1),
    'https://animee4up.com/episode/death-note-الحلقة-or2k8/'
  );
  assert.equal(
    matchAnime4UpEpisodeFromHtml(html, 2),
    'https://animee4up.com/episode/death-note-الحلقة-yived/'
  );
  assert.equal(
    matchAnime4UpEpisodeFromHtml(html, 4),
    'https://animee4up.com/episode/death-note-الحلقة-nniva/'
  );
  assert.equal(matchAnime4UpEpisodeFromHtml(html, 12), '');
});


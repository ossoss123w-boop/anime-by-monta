import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeSvelteKitDevalue,
  normalizeSiteDataForApiEndpoint,
  resolveApiEndpointToSiteDataUrl,
} from './svelteDataDecoder';

test('decodeSvelteKitDevalue resolves nested references and arrays cleanly', () => {
  const table = [
    { media: 1, episodes: 4 },
    { id: 2, title: 3 },
    4446,
    'Tokyo Revengers',
    [5, 6],
    { number: 7 },
    { number: 8 },
    11,
    12,
  ];
  const decoded = decodeSvelteKitDevalue(table, 0) as Record<string, unknown>;
  assert.deepEqual(decoded, {
    media: { id: 4446, title: 'Tokyo Revengers' },
    episodes: [{ number: 11 }, { number: 12 }],
  });
});

test('resolveApiEndpointToSiteDataUrl translates all legacy API routes to SvelteKit __data.json URLs', () => {
  const base = 'https://animeav1.com';
  assert.equal(
    resolveApiEndpointToSiteDataUrl('/api/list/latest-episodes', base),
    'https://animeav1.com/__data.json'
  );
  assert.equal(
    resolveApiEndpointToSiteDataUrl('/api/search?query=naruto&page=2', base),
    'https://animeav1.com/catalogo/__data.json?search=naruto&page=2'
  );
  assert.equal(
    resolveApiEndpointToSiteDataUrl(
      '/api/search/by-url?url=' + encodeURIComponent('https://animeav1.com/catalogo?order=popular&page=1'),
      base
    ),
    'https://animeav1.com/catalogo/__data.json?order=popular&page=1'
  );
  assert.equal(
    resolveApiEndpointToSiteDataUrl('/api/anime/shingeki-no-kyojin', base),
    'https://animeav1.com/media/shingeki-no-kyojin/__data.json'
  );
  assert.equal(
    resolveApiEndpointToSiteDataUrl('/api/anime/shingeki-no-kyojin/10', base),
    'https://animeav1.com/media/shingeki-no-kyojin/10/__data.json'
  );
});

test('normalizeSiteDataForApiEndpoint maps catalog, detail, and episode embeds/downloads accurately', () => {
  const base = 'https://animeav1.com';
  const cdn = 'https://cdn.animeav1.com';

  const epEnvelope = {
    type: 'data',
    nodes: [
      null,
      {
        type: 'data',
        data: [
          { embeds: 1, downloads: 7 },
          { SUB: 2, DUB: 3 },
          [4],
          [5],
          { server: 6, url: 8 },
          { server: 6, url: 9 },
          'MP4Upload',
          { SUB: 10 },
          'https://www.mp4upload.com/embed-sub.html',
          'https://www.mp4upload.com/embed-dub.html',
          [],
        ],
      },
    ],
  };

  const epResult = normalizeSiteDataForApiEndpoint('/api/anime/tokyo/10', epEnvelope, base, cdn);
  assert.equal(epResult.success, true);
  assert.deepEqual(epResult.data, {
    embeds: [
      { name: 'MP4Upload', type: 'SUB', url: 'https://www.mp4upload.com/embed-sub.html' },
      { name: 'MP4Upload', type: 'DUB', url: 'https://www.mp4upload.com/embed-dub.html' },
    ],
    downloads: [],
  });

  const detailEnvelope = {
    type: 'data',
    nodes: [
      null,
      {
        type: 'data',
        data: [
          { media: 1 },
          {
            id: 2,
            title: 3,
            slug: 4,
            synopsis: 5,
            startDate: 6,
            status: 7,
            score: 8,
            malId: 9,
            category: 10,
            genres: 12,
            aka: 14,
            episodes: 16,
            relations: 18,
          },
          171,
          'Shingeki no Kyojin',
          'shingeki-no-kyojin',
          'Sinopsis test',
          '2013-04-07',
          0,
          8.54,
          16498,
          { name: 11 },
          'TV Anime',
          [13],
          { name: 15 },
          { 'en-us': 19 },
          'Acción',
          [20],
          1,
          [21],
          'Attack on Titan',
          { id: 22, number: 17 },
          { type: 17, destination: 23 },
          999,
          { id: 24, slug: 25, title: 26, startDate: 27 },
          172,
          'shingeki-s2',
          'Shingeki S2',
          '2017-04-01',
        ],
      },
    ],
  };

  const detailResult = normalizeSiteDataForApiEndpoint('/api/anime/shingeki-no-kyojin', detailEnvelope, base, cdn);
  assert.equal(detailResult.success, true);
  const d = detailResult.data as Record<string, unknown>;
  assert.equal(d.title, 'Shingeki no Kyojin');
  assert.equal(d.cover, 'https://cdn.animeav1.com/covers/171.jpg');
  assert.equal(d.status, 'Finalizado');
  assert.equal(d.year, '2013');
  assert.deepEqual(d.genres, ['Acción']);
  assert.deepEqual(d.alternative_titles, ['Attack on Titan']);
  assert.deepEqual(d.episodes, [{ id: 999, number: 1 }]);
  assert.deepEqual(d.related, [
    {
      title: 'Shingeki S2',
      slug: 'shingeki-s2',
      cover: 'https://cdn.animeav1.com/covers/172.jpg',
      relation: 'Precuela',
      year: '2017',
    },
  ]);
});

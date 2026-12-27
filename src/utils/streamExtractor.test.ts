import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDirectVideoCandidatesFromHtml,
  formatPlayerRemaining,
  inferAudioLangFromLabel,
  pickBestSourceForPreferences,
} from './streamExtractor';

test('extractDirectVideoCandidatesFromHtml extracts HLS/MP4 and filters ad domains', () => {
  const html = `
    <script>
      var playerConfig = {
        file: "https://cdn.example.com/1080p/master.m3u8",
        adUrl: "https://popads.net/pop.mp4"
      };
    </script>
    <video>
      <source src="https://media.example.com/ep1_720p.mp4" label="720p" />
    </video>
  `;
  const candidates = extractDirectVideoCandidatesFromHtml(html);
  assert.equal(candidates.length, 2);
  assert.equal(candidates[0].url, 'https://cdn.example.com/1080p/master.m3u8');
  assert.equal(candidates[0].isHls, true);
  assert.equal(candidates[0].quality, '1080p');
  assert.equal(candidates[1].url, 'https://media.example.com/ep1_720p.mp4');
  assert.equal(candidates[1].quality, '720p');
});

test('pickBestSourceForPreferences matches audio dub, prefers direct HTML5, and respects quality', () => {
  const sources = [
    { label: 'Voe (SUB)', url: 'https://voe.sx/e/123', mode: 'iframe' as const, isDirect: false },
    { label: 'Directo 1080p (SUB)', url: 'https://cdn.test/sub_1080p.mp4', mode: 'video' as const, isDirect: true },
    { label: 'Byse (DUB)', url: 'https://byse.sx/e/456', mode: 'iframe' as const, isDirect: false },
    { label: 'Latino HD (DUB)', url: 'https://cdn.test/dub_720p.mp4', mode: 'video' as const, isDirect: true },
    { label: 'OkAnime 1080p (AR)', url: 'https://cdn.test/ar_1080p.mp4', mode: 'video' as const, isDirect: true },
  ];

  assert.equal(inferAudioLangFromLabel('Latino HD (DUB)'), 'es');
  assert.equal(inferAudioLangFromLabel('OkAnime 1080p (AR)'), 'ar');
  assert.equal(inferAudioLangFromLabel('Directo 1080p (SUB)'), 'jp');

  const jpBest = pickBestSourceForPreferences(sources, 'jp', '1080p');
  assert.equal(jpBest?.url, 'https://cdn.test/sub_1080p.mp4');

  const esBest = pickBestSourceForPreferences(sources, 'es', 'auto');
  assert.equal(esBest?.url, 'https://cdn.test/dub_720p.mp4');

  const arBest = pickBestSourceForPreferences(sources, 'ar', '1080p');
  assert.equal(arBest?.url, 'https://cdn.test/ar_1080p.mp4');
});

test('extractDirectVideoCandidatesFromHtml supports <video src> and prefers non-challenge hosts over voe.sx', () => {
  const html = `<video id="player" src="https://a2.mp4upload.com:183/d/abc123/video.mp4"></video>`;
  const candidates = extractDirectVideoCandidatesFromHtml(html);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].url, 'https://a2.mp4upload.com:183/d/abc123/video.mp4');
  assert.equal(candidates[0].isHls, false);

  assert.equal(inferAudioLangFromLabel('AR HD · FHD #1'), 'ar');
  assert.equal(inferAudioLangFromLabel('AR HD · 1080p BDrip'), 'ar');

  const dubPool = [
    { label: 'Voe (DUB)', url: 'https://voe.sx/e/dub1', mode: 'iframe' as const, isDirect: false },
    { label: 'MP4Upload (DUB)', url: 'https://www.mp4upload.com/embed-dub.html', mode: 'iframe' as const, isDirect: false },
  ];
  assert.equal(pickBestSourceForPreferences(dubPool, 'es', 'auto')?.url, 'https://www.mp4upload.com/embed-dub.html');

  const arPool = [
    { label: 'Voe (SUB)', url: 'https://voe.sx/e/sub1', mode: 'iframe' as const, isDirect: false },
    { label: 'AR HD · FHD #1', url: 'https://share4max.com/iframe/LU1uRhxO00BLl', mode: 'iframe' as const, isDirect: false },
  ];
  assert.equal(pickBestSourceForPreferences(arPool, 'ar', 'auto')?.url, 'https://share4max.com/iframe/LU1uRhxO00BLl');
});

test('formatPlayerRemaining displays Crunchyroll elapsed / negative remaining time', () => {
  assert.equal(formatPlayerRemaining(25, 1419), '00:25 / -23:14');
  assert.equal(formatPlayerRemaining(0, 0), '00:00 / 00:00');
});

test('skips vidcache.net hotlink URLs and deprioritizes stale mega.nz embeds', () => {
  const html = `
    <script>
      var file = "https://vidcache.net:8161/abc/video.mp4";
      var backup = "https://a4.mp4upload.com:183/d/xyz/video.mp4";
    </script>
  `;
  const candidates = extractDirectVideoCandidatesFromHtml(html);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].url, 'https://a4.mp4upload.com:183/d/xyz/video.mp4');

  const picked = pickBestSourceForPreferences(
    [
      { label: 'HD-2 · Mega (ES HD)', url: 'https://mega.nz/embed/!dead', mode: 'iframe', isDirect: false },
      { label: 'Byse (SUB)', url: 'https://byselapuix.com/e/live', mode: 'iframe', isDirect: false },
    ],
    'jp',
    'auto'
  );
  assert.equal(picked?.url, 'https://byselapuix.com/e/live');
});

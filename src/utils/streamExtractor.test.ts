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

test('formatPlayerRemaining displays Crunchyroll elapsed / negative remaining time', () => {
  assert.equal(formatPlayerRemaining(25, 1419), '00:25 / -23:14');
  assert.equal(formatPlayerRemaining(0, 0), '00:00 / 00:00');
});

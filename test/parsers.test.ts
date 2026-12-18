import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLrc, parsePlainLyrics, parseTtml, parseTtmlTime } from '../src/lyrics/parsers';
import { cleanAlbumName, cleanTrackTitle } from '../src/lyrics/lyricsService';
import { normalizeArtworkUrl, parseCiderTrackInfo } from '../src/players/ciderProvider';

test('parseLrc handles multi-timestamp lines, offsets, and sorting', () => {
  const sample = `
[ar:Fleetwood Mac]
[offset:500]
[00:12.50]Listen to the wind blow
[00:20.00][01:05.25]And if you don't love me now
[00:15.00]
  `;

  const lines = parseLrc(sample);
  assert.equal(lines.length, 4);
  assert.deepEqual(lines[0], { timeMs: 12000, text: 'Listen to the wind blow' });
  assert.deepEqual(lines[1], { timeMs: 14500, text: '' });
  assert.deepEqual(lines[2], { timeMs: 19500, text: "And if you don't love me now" });
  assert.deepEqual(lines[3], { timeMs: 64750, text: "And if you don't love me now" });
});

test('parseTtmlTime parses seconds, mm:ss.sss, and hh:mm:ss.sss', () => {
  assert.equal(parseTtmlTime('12.34s'), 12340);
  assert.equal(parseTtmlTime('500ms'), 500);
  assert.equal(parseTtmlTime('01:02.500'), 62500);
  assert.equal(parseTtmlTime('01:00:05.250'), 3605250);
});

test('parseTtml parses syllable-synced Apple Music TTML and strips translations', () => {
  const ttml = `
    <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
      <body>
        <div>
          <p begin="00:10.200" end="00:14.000">
            <span begin="00:10.200" end="00:11.000">Hello </span>
            <span begin="00:11.000" end="00:12.000">world &amp; </span>
            <span begin="00:12.000" end="00:14.000">friends</span>
            <span ttm:role="x-translation">Hola mundo</span>
          </p>
          <p begin="00:14.500" end="00:18.000">Don&#39;t stop now</p>
        </div>
      </body>
    </tt>
  `;

  const lines = parseTtml(ttml);
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0], { timeMs: 10200, endMs: 14000, text: 'Hello world & friends' });
  assert.deepEqual(lines[1], { timeMs: 14500, endMs: 18000, text: "Don't stop now" });
});

test('parsePlainLyrics collapses consecutive blank lines', () => {
  const lines = parsePlainLyrics('Line 1\n\n\nLine 2\n\n');
  assert.deepEqual(lines, [
    { timeMs: null, text: 'Line 1' },
    { timeMs: null, text: '' },
    { timeMs: null, text: 'Line 2' }
  ]);
});

test('parseCiderTrackInfo extracts catalog ID, duration, and normalized artwork', () => {
  const track = parseCiderTrackInfo({
    name: 'Like Water (feat. MNDR)',
    artistName: 'Flume',
    albumName: 'Skin',
    durationInMillis: 193633,
    currentPlaybackTime: 42.5,
    isPlaying: true,
    playParams: { id: '1481729389', kind: 'song' },
    artwork: { url: 'https://is1-ssl.mzstatic.com/image/thumb/{w}x{h}bb.jpg' }
  });

  assert.ok(track);
  assert.equal(track.id, '1481729389');
  assert.equal(track.catalogId, '1481729389');
  assert.equal(track.durationSec, 193.633);
  assert.equal(track.positionSec, 42.5);
  assert.equal(track.artworkUrl, 'https://is1-ssl.mzstatic.com/image/thumb/120x120bb.jpg');
});

test('cleanTrackTitle and cleanAlbumName strip edition suffixes for fallback search', () => {
  assert.equal(cleanTrackTitle('Like Water (feat. MNDR)'), 'Like Water');
  assert.equal(cleanTrackTitle('The Chain - 2004 Remaster'), 'The Chain');
  assert.equal(cleanAlbumName('Midnight - Single'), 'Midnight');
  assert.equal(normalizeArtworkUrl('https://example.com/{w}x{h}.{f}', 80), 'https://example.com/80x80.jpg');
});

import {
  parseSpotifyAppleScriptOutput,
  parseSpotifyPlayerctlOutput,
  parseSpotifyWindowsJson
} from '../src/players/spotifyProvider';

test('parseSpotifyAppleScriptOutput parses macOS Spotify track with ms duration and artwork', () => {
  const stdout =
    'playing\tBlinding Lights\tThe Weeknd\tAfter Hours\t200040\t45.5\tspotify:track:0VjIjW4GlUZAMYd2vXMi3b\thttps://i.scdn.co/image/abc123';
  const status = parseSpotifyAppleScriptOutput(stdout, 1000);

  assert.equal(status.kind, 'playing');
  if (status.kind === 'playing') {
    assert.equal(status.track.id, 'spotify:track:0VjIjW4GlUZAMYd2vXMi3b');
    assert.equal(status.track.title, 'Blinding Lights');
    assert.equal(status.track.artist, 'The Weeknd');
    assert.equal(status.track.album, 'After Hours');
    assert.equal(status.track.durationSec, 200.04);
    assert.equal(status.track.positionSec, 45.5);
    assert.equal(status.track.isPlaying, true);
    assert.equal(status.track.artworkUrl, 'https://i.scdn.co/image/abc123');
    assert.equal(status.track.source, 'spotify');
  }
});

test('parseSpotifyAppleScriptOutput handles NOT_RUNNING and STOPPED', () => {
  assert.equal(parseSpotifyAppleScriptOutput('NOT_RUNNING').kind, 'disconnected');
  assert.equal(parseSpotifyAppleScriptOutput('STOPPED').kind, 'idle');
});

test('parseSpotifyPlayerctlOutput parses Linux MPRIS microseconds length and position', () => {
  const stdout =
    'Paused\tDreams\tFleetwood Mac\tRumours\t257800000\t12.25\t/com/spotify/track/xyz\thttps://i.scdn.co/image/def';
  const status = parseSpotifyPlayerctlOutput(stdout, 2000);

  assert.equal(status.kind, 'playing');
  if (status.kind === 'playing') {
    assert.equal(status.track.title, 'Dreams');
    assert.equal(status.track.durationSec, 257.8);
    assert.equal(status.track.positionSec, 12.25);
    assert.equal(status.track.isPlaying, false);
    assert.equal(status.track.source, 'spotify');
  }
});

test('parseSpotifyWindowsJson parses Windows SMTC JSON payload', () => {
  const json = JSON.stringify({
    status: 'Playing',
    title: 'Nights',
    artist: 'Frank Ocean',
    album: 'Blonde',
    durationSec: 307.15,
    positionSec: 91.4
  });
  const status = parseSpotifyWindowsJson(json, 3000);

  assert.equal(status.kind, 'playing');
  if (status.kind === 'playing') {
    assert.equal(status.track.title, 'Nights');
    assert.equal(status.track.artist, 'Frank Ocean');
    assert.equal(status.track.album, 'Blonde');
    assert.equal(status.track.durationSec, 307.15);
    assert.equal(status.track.positionSec, 91.4);
    assert.equal(status.track.isPlaying, true);
    assert.equal(status.track.source, 'spotify');
  }
  assert.equal(parseSpotifyWindowsJson('{"status":"NOT_RUNNING"}').kind, 'disconnected');
});

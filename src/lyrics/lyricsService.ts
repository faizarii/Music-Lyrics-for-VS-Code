import { ExtensionConfig, LyricsResult, NowPlaying } from '../types';
import { CiderProvider } from '../players/ciderProvider';
import { parseLrc, parsePlainLyrics, parseTtml } from './parsers';

const USER_AGENT = 'VS-Code-Lyrics/0.1.0 (https://github.com/faizarii/Music-Lyrics-for-VS-Code)';
const LRCLIB_BASE = 'https://lrclib.net/api';

interface LrcLibTrackResponse {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

export function cleanTrackTitle(title: string): string {
  return title
    .replace(/\s*[\(\[](?:feat\.?|ft\.?|featuring|with)\s+[^\)\]]+[\)\]]/gi, '')
    .replace(/\s*[\(\[](?:\d{4}\s+)?(?:remaster(?:ed)?|deluxe|bonus track|explicit|clean|single|radio edit|acoustic|live)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|single|deluxe|radio edit|from\s+.+).*$/i, '')
    .trim();
}

export function cleanAlbumName(album: string): string {
  return album
    .replace(/\s+-\s+(?:Single|EP)$/i, '')
    .replace(/\s*[\(\[](?:Deluxe|Explicit|Clean|Remastered|Special Edition)[^\)\]]*[\)\]]/gi, '')
    .trim();
}

function normalizeCompare(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\u00c0-\u024f\u3040-\u30ff\u4e00-\u9faf\uac00-\ud7af]+/g, ' ')
    .trim();
}

function scoreLrcLibCandidate(candidate: LrcLibTrackResponse, track: NowPlaying): number {
  let score = 0;

  const targetTitle = normalizeCompare(cleanTrackTitle(track.title));
  const candTitle = normalizeCompare(cleanTrackTitle(candidate.trackName || ''));
  if (candTitle === targetTitle) {
    score += 50;
  } else if (candTitle.includes(targetTitle) || targetTitle.includes(candTitle)) {
    score += 25;
  }

  const targetArtist = normalizeCompare(track.artist);
  const candArtist = normalizeCompare(candidate.artistName || '');
  if (candArtist === targetArtist) {
    score += 40;
  } else if (candArtist.includes(targetArtist) || targetArtist.includes(candArtist)) {
    score += 20;
  }

  if (track.durationSec > 0 && typeof candidate.duration === 'number' && candidate.duration > 0) {
    const diff = Math.abs(candidate.duration - track.durationSec);
    if (diff <= 2) {
      score += 35;
    } else if (diff <= 5) {
      score += 20;
    } else if (diff <= 10) {
      score += 5;
    } else {
      score -= 30;
    }
  }

  if (candidate.syncedLyrics) {
    score += 15;
  } else if (candidate.plainLyrics) {
    score += 5;
  }

  return score;
}

function convertLrcLibResponse(data: LrcLibTrackResponse): LyricsResult | null {
  if (data.instrumental) {
    return {
      synced: false,
      instrumental: true,
      source: 'lrclib',
      lines: []
    };
  }

  if (data.syncedLyrics) {
    const lines = parseLrc(data.syncedLyrics);
    if (lines.length > 0) {
      return {
        synced: true,
        instrumental: false,
        source: 'lrclib',
        lines
      };
    }
  }

  if (data.plainLyrics) {
    const lines = parsePlainLyrics(data.plainLyrics);
    if (lines.length > 0) {
      return {
        synced: false,
        instrumental: false,
        source: 'lrclib',
        lines
      };
    }
  }

  return null;
}

export class LyricsService {
  private readonly cache = new Map<string, LyricsResult>();
  private readonly inflight = new Map<string, Promise<LyricsResult>>();

  constructor(private readonly ciderProvider: CiderProvider) {}

  public clearCache(): void {
    this.cache.clear();
  }

  public async getLyrics(track: NowPlaying, config: ExtensionConfig, forceRefresh = false): Promise<LyricsResult> {
    const cacheKey = `${track.id}::${config.lyricsSource}::${config.storefront}`;

    if (!forceRefresh) {
      const cached = this.cache.get(cacheKey);
      if (cached) {
        return cached;
      }
      const existing = this.inflight.get(cacheKey);
      if (existing) {
        return existing;
      }
    }

    const promise = this.resolveLyrics(track, config)
      .then((result) => {
        if (this.cache.size >= 100) {
          const oldestKey = this.cache.keys().next().value;
          if (oldestKey) {
            this.cache.delete(oldestKey);
          }
        }
        this.cache.set(cacheKey, result);
        return result;
      })
      .finally(() => {
        this.inflight.delete(cacheKey);
      });

    this.inflight.set(cacheKey, promise);
    return promise;
  }

  private async resolveLyrics(track: NowPlaying, config: ExtensionConfig): Promise<LyricsResult> {
    // 1. Try Cider's Apple Music API proxy for native TTML lyrics
    if (
      track.source === 'cider' &&
      track.catalogId &&
      config.lyricsSource !== 'lrclib'
    ) {
      const ttml = await this.ciderProvider.fetchAmapiLyricsTtml(track.catalogId, config.storefront);
      if (ttml) {
        const lines = parseTtml(ttml);
        if (lines.length > 0) {
          return {
            synced: lines.some((l) => l.timeMs !== null),
            instrumental: false,
            source: 'apple-music',
            lines
          };
        }
      }
    }

    // 2. Fall back to LRCLIB (fast, free, synced LRC + plain lyrics)
    if (config.lyricsSource !== 'ciderAmapi') {
      const lrcResult = await this.fetchFromLrcLib(track);
      if (lrcResult) {
        return lrcResult;
      }
    }

    return {
      synced: false,
      instrumental: false,
      source: 'none',
      lines: []
    };
  }

  private async fetchFromLrcLib(track: NowPlaying): Promise<LyricsResult | null> {
    const duration = track.durationSec > 0 ? Math.round(track.durationSec) : undefined;
    const cleanedAlbum = cleanAlbumName(track.album);
    const cleanedTitle = cleanTrackTitle(track.title);

    // Exact match with album + duration
    const exact = await this.queryLrcLibGet({
      track_name: track.title,
      artist_name: track.artist,
      album_name: cleanedAlbum || undefined,
      duration
    });
    if (exact) {
      return exact;
    }

    // Retry without album_name (Apple Music album editions frequently differ)
    if (cleanedAlbum) {
      const withoutAlbum = await this.queryLrcLibGet({
        track_name: cleanedTitle || track.title,
        artist_name: track.artist,
        duration
      });
      if (withoutAlbum) {
        return withoutAlbum;
      }
    }

    // Fallback to fuzzy search
    return this.queryLrcLibSearch(track, cleanedTitle || track.title);
  }

  private async queryLrcLibGet(params: {
    track_name: string;
    artist_name: string;
    album_name?: string;
    duration?: number;
  }): Promise<LyricsResult | null> {
    const query = new URLSearchParams({
      track_name: params.track_name,
      artist_name: params.artist_name
    });
    if (params.album_name) {
      query.set('album_name', params.album_name);
    }
    if (params.duration !== undefined) {
      query.set('duration', String(params.duration));
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${LRCLIB_BASE}/get?${query.toString()}`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal
      });
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as LrcLibTrackResponse;
      return convertLrcLibResponse(data);
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async queryLrcLibSearch(track: NowPlaying, queryTitle: string): Promise<LyricsResult | null> {
    const primaryArtist = track.artist.split(/[,&]|feat\.|ft\./i)[0].trim() || track.artist;
    const query = new URLSearchParams({
      track_name: queryTitle,
      artist_name: primaryArtist
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${LRCLIB_BASE}/search?${query.toString()}`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal
      });
      if (!res.ok) {
        return null;
      }
      const candidates = (await res.json()) as LrcLibTrackResponse[];
      if (!Array.isArray(candidates) || candidates.length === 0) {
        return null;
      }

      const ranked = candidates
        .map((candidate) => ({ candidate, score: scoreLrcLibCandidate(candidate, track) }))
        .filter((item) => item.score >= 45)
        .sort((a, b) => b.score - a.score);

      for (const { candidate } of ranked) {
        const parsed = convertLrcLibResponse(candidate);
        if (parsed) {
          return parsed;
        }
      }

      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }
}

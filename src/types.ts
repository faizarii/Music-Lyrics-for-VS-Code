export type PlayerSource = 'cider' | 'apple-music' | 'spotify';

export interface NowPlaying {
  id: string;
  catalogId?: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  positionSec: number;
  isPlaying: boolean;
  artworkUrl?: string;
  source: PlayerSource;
  updatedAt: number;
}

export type PlayerStatus =
  | { kind: 'playing'; track: NowPlaying }
  | { kind: 'idle'; source?: PlayerSource; message: string }
  | { kind: 'auth-required'; message: string }
  | { kind: 'disconnected'; message: string };

export interface LyricLine {
  timeMs: number | null;
  endMs?: number;
  text: string;
}

export interface LyricsResult {
  synced: boolean;
  instrumental: boolean;
  source: 'apple-music' | 'lrclib' | 'none';
  lines: LyricLine[];
}

export interface ExtensionConfig {
  provider: 'auto' | 'cider' | 'spotify' | 'appleMusic';
  ciderUrl: string;
  ciderToken: string;
  lyricsSource: 'auto' | 'ciderAmapi' | 'lrclib';
  storefront: string;
  syncOffsetMs: number;
  autoScroll: boolean;
  showArtwork: boolean;
}

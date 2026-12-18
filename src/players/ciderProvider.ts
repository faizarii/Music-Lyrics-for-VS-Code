import { io, Socket } from 'socket.io-client';
import { NowPlaying, PlayerStatus } from '../types';

export interface CiderConfig {
  baseUrl: string;
  token: string;
}

interface CiderArtwork {
  url?: string;
}

interface CiderTrackInfo {
  name?: string;
  artistName?: string;
  albumName?: string;
  durationInMillis?: number;
  duration?: number;
  currentPlaybackTime?: number;
  isPlaying?: boolean;
  songId?: string;
  playParams?: {
    id?: string;
    catalogId?: string;
    kind?: string;
  };
  artwork?: CiderArtwork;
}

interface CiderNowPlayingResponse {
  status?: string;
  info?: CiderTrackInfo;
}

interface CiderPlaybackPacket {
  type?: string;
  data?: Record<string, unknown>;
}

export function normalizeArtworkUrl(url?: string, size = 120): string | undefined {
  if (!url) {
    return undefined;
  }
  return url
    .replace(/\{w\}/g, String(size))
    .replace(/\{h\}/g, String(size))
    .replace(/\{f\}/g, 'jpg');
}

export function parseCiderTrackInfo(info: CiderTrackInfo | undefined, isPlayingFallback?: boolean): NowPlaying | null {
  if (!info || !info.name) {
    return null;
  }

  const catalogId =
    info.playParams?.catalogId ||
    (info.playParams?.id && !info.playParams.id.startsWith('i.') ? info.playParams.id : undefined) ||
    info.songId;

  const durationSec =
    typeof info.durationInMillis === 'number' && info.durationInMillis > 0
      ? info.durationInMillis / 1000
      : typeof info.duration === 'number' && info.duration > 0
        ? info.duration
        : 0;

  const positionSec =
    typeof info.currentPlaybackTime === 'number' && info.currentPlaybackTime >= 0
      ? info.currentPlaybackTime
      : 0;

  const artist = info.artistName?.trim() || 'Unknown Artist';
  const title = info.name.trim();
  const album = info.albumName?.trim() || '';
  const id = catalogId || info.playParams?.id || `${artist.toLowerCase()}::${title.toLowerCase()}`;

  const isPlaying =
    typeof info.isPlaying === 'boolean'
      ? info.isPlaying
      : typeof isPlayingFallback === 'boolean'
        ? isPlayingFallback
        : true;

  return {
    id,
    catalogId,
    title,
    artist,
    album,
    durationSec,
    positionSec,
    isPlaying,
    artworkUrl: normalizeArtworkUrl(info.artwork?.url),
    source: 'cider',
    updatedAt: Date.now()
  };
}

export class CiderProvider {
  private config: CiderConfig;
  private socket: Socket | null = null;
  private lastTrack: NowPlaying | null = null;
  private onUpdateCallback: ((status: PlayerStatus) => void) | null = null;
  private socketConnected = false;

  constructor(config: CiderConfig) {
    this.config = {
      baseUrl: config.baseUrl.replace(/\/+$/, ''),
      token: config.token.trim()
    };
  }

  public updateConfig(config: CiderConfig): void {
    const normalizedUrl = config.baseUrl.replace(/\/+$/, '');
    const normalizedToken = config.token.trim();
    const changed = normalizedUrl !== this.config.baseUrl || normalizedToken !== this.config.token;
    this.config = { baseUrl: normalizedUrl, token: normalizedToken };
    if (changed && this.socket) {
      this.disconnectSocket();
      if (this.onUpdateCallback) {
        this.connectSocket(this.onUpdateCallback);
      }
    }
  }

  public isSocketConnected(): boolean {
    return this.socketConnected;
  }

  private getHeaders(includeJson = false): Record<string, string> {
    const headers: Record<string, string> = {};
    if (includeJson) {
      headers['Content-Type'] = 'application/json';
    }
    if (this.config.token) {
      headers['apptoken'] = this.config.token;
      headers['apitoken'] = this.config.token;
    }
    return headers;
  }

  public connectSocket(onUpdate: (status: PlayerStatus) => void): void {
    this.onUpdateCallback = onUpdate;
    if (this.socket) {
      return;
    }

    const extraHeaders = this.getHeaders();
    this.socket = io(this.config.baseUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10000,
      timeout: 4000,
      auth: this.config.token ? { token: this.config.token } : undefined,
      extraHeaders: Object.keys(extraHeaders).length > 0 ? extraHeaders : undefined
    });

    this.socket.on('connect', () => {
      this.socketConnected = true;
      void this.fetchNowPlaying().then((status) => this.onUpdateCallback?.(status));
    });

    this.socket.on('disconnect', () => {
      this.socketConnected = false;
    });

    this.socket.on('connect_error', () => {
      this.socketConnected = false;
    });

    this.socket.on('API:Playback', (packet: CiderPlaybackPacket) => {
      this.handlePlaybackPacket(packet);
    });
  }

  public disconnectSocket(): void {
    this.socketConnected = false;
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
  }

  private handlePlaybackPacket(packet: CiderPlaybackPacket): void {
    if (!packet || !packet.type) {
      return;
    }

    const type = packet.type;
    const data = packet.data ?? {};

    if (type === 'playbackStatus.playbackTimeDidChange' && this.lastTrack) {
      const currentPlaybackTime =
        typeof data.currentPlaybackTime === 'number' ? data.currentPlaybackTime : undefined;
      const isPlaying =
        typeof data.isPlaying === 'boolean' ? data.isPlaying : this.lastTrack.isPlaying;
      const duration =
        typeof data.currentPlaybackDuration === 'number' && data.currentPlaybackDuration > 0
          ? data.currentPlaybackDuration
          : this.lastTrack.durationSec;

      if (currentPlaybackTime !== undefined) {
        this.lastTrack = {
          ...this.lastTrack,
          positionSec: Math.max(0, currentPlaybackTime),
          durationSec: duration,
          isPlaying,
          updatedAt: Date.now()
        };
        this.onUpdateCallback?.({ kind: 'playing', track: this.lastTrack });
        return;
      }
    }

    if (type === 'playbackStatus.playbackStateDidChange' && this.lastTrack) {
      const state = typeof data.state === 'string' ? data.state.toLowerCase() : '';
      if (state === 'playing' || state === 'paused' || state === 'stopped') {
        this.lastTrack = {
          ...this.lastTrack,
          isPlaying: state === 'playing',
          updatedAt: Date.now()
        };
        this.onUpdateCallback?.({ kind: 'playing', track: this.lastTrack });
        return;
      }
    }

    if (
      type === 'playbackStatus.nowPlayingItemDidChange' ||
      type === 'playbackStatus.nowPlayingStatusDidChange'
    ) {
      const parsed = parseCiderTrackInfo(data as unknown as CiderTrackInfo, this.lastTrack?.isPlaying);
      if (parsed) {
        this.lastTrack = parsed;
        this.onUpdateCallback?.({ kind: 'playing', track: parsed });
      } else {
        void this.fetchNowPlaying().then((status) => this.onUpdateCallback?.(status));
      }
    }
  }

  public async fetchNowPlaying(): Promise<PlayerStatus> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);

    try {
      const res = await fetch(`${this.config.baseUrl}/api/v1/playback/now-playing`, {
        headers: this.getHeaders(),
        signal: controller.signal
      });

      if (res.status === 401 || res.status === 403) {
        return {
          kind: 'auth-required',
          message:
            'Cider requires an API token. Create one in Cider → Settings → Connectivity → Manage External Application Access.'
        };
      }

      if (!res.ok) {
        return {
          kind: 'disconnected',
          message: `Cider API returned HTTP ${res.status}.`
        };
      }

      const json = (await res.json()) as CiderNowPlayingResponse;
      const info = json?.info;

      if (!info || !info.name) {
        this.lastTrack = null;
        return {
          kind: 'idle',
          source: 'cider',
          message: 'Connected to Cider — play a song to view lyrics.'
        };
      }

      let isPlayingFallback: boolean | undefined;
      if (typeof info.isPlaying !== 'boolean') {
        isPlayingFallback = await this.fetchIsPlaying();
      }

      const track = parseCiderTrackInfo(info, isPlayingFallback);
      if (!track) {
        this.lastTrack = null;
        return {
          kind: 'idle',
          source: 'cider',
          message: 'Connected to Cider — play a song to view lyrics.'
        };
      }

      this.lastTrack = track;
      return { kind: 'playing', track };
    } catch {
      return {
        kind: 'disconnected',
        message: 'Could not reach Cider. Open Cider and enable WebSockets API in Settings → Connectivity.'
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  private async fetchIsPlaying(): Promise<boolean | undefined> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetch(`${this.config.baseUrl}/api/v1/playback/is-playing`, {
        headers: this.getHeaders(),
        signal: controller.signal
      });
      if (!res.ok) {
        return undefined;
      }
      const data = (await res.json()) as { is_playing?: boolean; isPlaying?: boolean };
      if (typeof data.is_playing === 'boolean') {
        return data.is_playing;
      }
      if (typeof data.isPlaying === 'boolean') {
        return data.isPlaying;
      }
      return undefined;
    } catch {
      return undefined;
    } finally {
      clearTimeout(timeout);
    }
  }

  public async fetchAmapiLyricsTtml(catalogId: string, storefront: string): Promise<string | null> {
    const cleanStorefront = (storefront || 'us').trim().toLowerCase();
    const endpoints = [
      `v1/catalog/${cleanStorefront}/songs/${encodeURIComponent(catalogId)}/syllable-lyrics`,
      `v1/catalog/${cleanStorefront}/songs/${encodeURIComponent(catalogId)}/lyrics`
    ];

    for (const path of endpoints) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      try {
        const res = await fetch(`${this.config.baseUrl}/api/v1/amapi/run-v3`, {
          method: 'POST',
          headers: this.getHeaders(true),
          body: JSON.stringify({ path, method: 'GET' }),
          signal: controller.signal
        });

        if (!res.ok) {
          continue;
        }

        const payload = (await res.json()) as Record<string, unknown>;
        const ttml = extractTtmlFromAmapiResponse(payload);
        if (ttml) {
          return ttml;
        }
      } catch {
        // Try next endpoint or fall back to LRCLIB
      } finally {
        clearTimeout(timeout);
      }
    }

    return null;
  }

  public async seek(positionSec: number): Promise<boolean> {
    const clamped = Math.max(0, positionSec);
    const urls = [
      `${this.config.baseUrl}/api/v1/playback/seek`,
      `${this.config.baseUrl}/api/v2/playback/seek`
    ];

    for (const url of urls) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: this.getHeaders(true),
          body: JSON.stringify({ position: clamped })
        });
        if (res.ok) {
          if (this.lastTrack) {
            this.lastTrack = { ...this.lastTrack, positionSec: clamped, updatedAt: Date.now() };
            this.onUpdateCallback?.({ kind: 'playing', track: this.lastTrack });
          }
          return true;
        }
      } catch {
        // Try fallback URL
      }
    }
    return false;
  }

  public async togglePlayPause(): Promise<boolean> {
    const explicitAction = this.lastTrack?.isPlaying ? 'pause' : 'play';
    const attempts: Array<{ path: string; method: 'POST' | 'GET' }> = [
      { path: '/api/v1/playback/playpause', method: 'POST' },
      { path: '/api/v1/playback/playpause', method: 'GET' },
      { path: `/api/v1/playback/${explicitAction}`, method: 'POST' },
      { path: `/api/v1/playback/${explicitAction}`, method: 'GET' }
    ];

    for (const attempt of attempts) {
      try {
        const res = await fetch(`${this.config.baseUrl}${attempt.path}`, {
          method: attempt.method,
          headers: this.getHeaders()
        });
        if (res.ok) {
          if (this.lastTrack) {
            this.lastTrack = {
              ...this.lastTrack,
              isPlaying: !this.lastTrack.isPlaying,
              updatedAt: Date.now()
            };
            this.onUpdateCallback?.({ kind: 'playing', track: this.lastTrack });
          }
          return true;
        }
      } catch {
        // Try next fallback route/method
      }
    }

    return false;
  }

  public async nextTrack(): Promise<boolean> {
    try {
      const res = await fetch(`${this.config.baseUrl}/api/v1/playback/next`, {
        method: 'POST',
        headers: this.getHeaders()
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async previousTrack(): Promise<boolean> {
    try {
      const res = await fetch(`${this.config.baseUrl}/api/v1/playback/previous`, {
        method: 'POST',
        headers: this.getHeaders()
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}

function extractTtmlFromAmapiResponse(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }

  const obj = payload as Record<string, unknown>;
  const outerData = obj.data;

  // Cider sometimes wraps Apple Music response as { data: { data: [ { attributes: { ttml } } ] } }
  const items = Array.isArray(outerData)
    ? outerData
    : outerData && typeof outerData === 'object' && Array.isArray((outerData as Record<string, unknown>).data)
      ? ((outerData as Record<string, unknown>).data as unknown[])
      : [];

  for (const item of items) {
    if (item && typeof item === 'object') {
      const attributes = (item as Record<string, unknown>).attributes;
      if (attributes && typeof attributes === 'object') {
        const ttml = (attributes as Record<string, unknown>).ttml;
        if (typeof ttml === 'string' && ttml.trim().length > 0) {
          return ttml;
        }
      }
    }
  }

  return null;
}

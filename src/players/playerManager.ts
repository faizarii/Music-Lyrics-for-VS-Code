import { ExtensionConfig, PlayerSource, PlayerStatus } from '../types';
import { AppleMusicProvider } from './appleMusicProvider';
import { CiderProvider } from './ciderProvider';
import { SpotifyProvider } from './spotifyProvider';

export class PlayerManager {
  private readonly cider: CiderProvider;
  private readonly spotify: SpotifyProvider;
  private readonly appleMusic: AppleMusicProvider;
  private config: ExtensionConfig;
  private activeSource: PlayerSource | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private listener: ((status: PlayerStatus) => void) | null = null;
  private running = false;
  private pollingInFlight = false;

  constructor(config: ExtensionConfig) {
    this.config = config;
    this.cider = new CiderProvider({
      baseUrl: config.ciderUrl,
      token: config.ciderToken
    });
    this.spotify = new SpotifyProvider();
    this.appleMusic = new AppleMusicProvider();
  }

  public getCiderProvider(): CiderProvider {
    return this.cider;
  }

  public updateConfig(config: ExtensionConfig): void {
    const prevProvider = this.config.provider;
    this.config = config;
    this.cider.updateConfig({
      baseUrl: config.ciderUrl,
      token: config.ciderToken
    });

    if (this.running && prevProvider !== config.provider) {
      this.stop();
      if (this.listener) {
        this.start(this.listener);
      }
    } else if (this.running) {
      void this.pollOnce();
    }
  }

  public start(onStatus: (status: PlayerStatus) => void): void {
    this.listener = onStatus;
    if (this.running) {
      return;
    }
    this.running = true;

    if (this.config.provider === 'auto' || this.config.provider === 'cider') {
      this.cider.connectSocket((status) => {
        if (!this.running) {
          return;
        }
        if (status.kind === 'playing' && status.track.isPlaying) {
          this.activeSource = 'cider';
          this.listener?.(status);
          return;
        }
        if (this.config.provider === 'cider' || this.activeSource === 'cider' || this.activeSource === null) {
          if (status.kind === 'playing' || status.kind === 'idle') {
            this.activeSource = 'cider';
          }
          this.listener?.(status);
        }
      });
    }

    void this.pollOnce();

    // Poll every 1.5s for Spotify / Apple Music and as a fallback when Cider socket is disconnected.
    this.pollTimer = setInterval(() => {
      if (this.activeSource === 'cider' && this.cider.isSocketConnected()) {
        return;
      }
      void this.pollOnce();
    }, 1500);
  }

  public stop(): void {
    this.running = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.cider.disconnectSocket();
  }

  public async pollOnce(): Promise<PlayerStatus> {
    if (this.pollingInFlight) {
      return { kind: 'idle', message: 'Refreshing…' };
    }
    this.pollingInFlight = true;

    try {
      const status = await this.queryProviders();
      if (this.running) {
        this.listener?.(status);
      }
      return status;
    } finally {
      this.pollingInFlight = false;
    }
  }

  private async queryProviders(): Promise<PlayerStatus> {
    if (this.config.provider === 'cider') {
      const status = await this.cider.fetchNowPlaying();
      this.activeSource = status.kind === 'playing' || status.kind === 'idle' ? 'cider' : null;
      return status;
    }

    if (this.config.provider === 'spotify') {
      const status = await this.spotify.fetchNowPlaying();
      this.activeSource = status.kind === 'playing' || status.kind === 'idle' ? 'spotify' : null;
      return status;
    }

    if (this.config.provider === 'appleMusic') {
      const status = await this.appleMusic.fetchNowPlaying();
      this.activeSource = status.kind === 'playing' || status.kind === 'idle' ? 'apple-music' : null;
      return status;
    }

    // Auto mode: prioritize whichever player is actively playing (Cider -> Spotify -> Apple Music),
    // then fall back to a paused track, Cider auth prompt, or idle player.
    const ciderStatus = await this.cider.fetchNowPlaying();
    if (ciderStatus.kind === 'playing' && ciderStatus.track.isPlaying) {
      this.activeSource = 'cider';
      return ciderStatus;
    }

    const spotifyStatus = this.spotify.isSupported()
      ? await this.spotify.fetchNowPlaying()
      : null;
    if (spotifyStatus?.kind === 'playing' && spotifyStatus.track.isPlaying) {
      this.activeSource = 'spotify';
      return spotifyStatus;
    }

    const amStatus = this.appleMusic.isSupported()
      ? await this.appleMusic.fetchNowPlaying()
      : null;
    if (amStatus?.kind === 'playing' && amStatus.track.isPlaying) {
      this.activeSource = 'apple-music';
      return amStatus;
    }

    // None actively playing — prefer any paused track
    if (ciderStatus.kind === 'playing') {
      this.activeSource = 'cider';
      return ciderStatus;
    }
    if (spotifyStatus?.kind === 'playing') {
      this.activeSource = 'spotify';
      return spotifyStatus;
    }
    if (amStatus?.kind === 'playing') {
      this.activeSource = 'apple-music';
      return amStatus;
    }

    if (ciderStatus.kind === 'auth-required') {
      this.activeSource = null;
      return ciderStatus;
    }

    if (ciderStatus.kind === 'idle') {
      this.activeSource = 'cider';
      return ciderStatus;
    }
    if (spotifyStatus?.kind === 'idle') {
      this.activeSource = 'spotify';
      return spotifyStatus;
    }
    if (amStatus?.kind === 'idle') {
      this.activeSource = 'apple-music';
      return amStatus;
    }

    this.activeSource = null;
    return {
      kind: 'disconnected',
      message:
        'No active player found. Play a song in Spotify, Apple Music, or Cider (enable WebSockets API in Cider → Settings → Connectivity).'
    };
  }

  public async seek(positionSec: number): Promise<void> {
    if (this.activeSource === 'cider') {
      await this.cider.seek(positionSec);
    } else if (this.activeSource === 'spotify') {
      await this.spotify.seek(positionSec);
      void this.pollOnce();
    } else if (this.activeSource === 'apple-music') {
      await this.appleMusic.seek(positionSec);
      void this.pollOnce();
    }
  }

  public async togglePlayPause(): Promise<void> {
    if (this.activeSource === 'cider') {
      await this.cider.togglePlayPause();
      setTimeout(() => void this.pollOnce(), 150);
    } else if (this.activeSource === 'spotify') {
      await this.spotify.togglePlayPause();
      setTimeout(() => void this.pollOnce(), 150);
    } else if (this.activeSource === 'apple-music') {
      await this.appleMusic.togglePlayPause();
      setTimeout(() => void this.pollOnce(), 150);
    }
  }

  public async nextTrack(): Promise<void> {
    if (this.activeSource === 'cider') {
      await this.cider.nextTrack();
      setTimeout(() => void this.pollOnce(), 250);
    } else if (this.activeSource === 'spotify') {
      await this.spotify.nextTrack();
      setTimeout(() => void this.pollOnce(), 250);
    } else if (this.activeSource === 'apple-music') {
      await this.appleMusic.nextTrack();
      setTimeout(() => void this.pollOnce(), 250);
    }
  }

  public async previousTrack(): Promise<void> {
    if (this.activeSource === 'cider') {
      await this.cider.previousTrack();
      setTimeout(() => void this.pollOnce(), 250);
    } else if (this.activeSource === 'spotify') {
      await this.spotify.previousTrack();
      setTimeout(() => void this.pollOnce(), 250);
    } else if (this.activeSource === 'apple-music') {
      await this.appleMusic.previousTrack();
      setTimeout(() => void this.pollOnce(), 250);
    }
  }
}

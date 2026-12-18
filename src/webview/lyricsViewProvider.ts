import * as vscode from 'vscode';
import { ExtensionConfig, LyricsResult, NowPlaying, PlayerStatus } from '../types';
import { LyricsService } from '../lyrics/lyricsService';
import { PlayerManager } from '../players/playerManager';
import { getLyricsWebviewHtml } from './lyricsHtml';

export const LYRICS_VIEW_ID = 'vscodeLyrics.lyricsView';

export function readExtensionConfig(): ExtensionConfig {
  const cfg = vscode.workspace.getConfiguration('vscodeLyrics');
  return {
    provider: cfg.get<'auto' | 'cider' | 'spotify' | 'appleMusic'>('provider', 'auto'),
    ciderUrl: cfg.get<string>('ciderUrl', 'http://127.0.0.1:10767'),
    ciderToken: cfg.get<string>('ciderToken', ''),
    lyricsSource: cfg.get<'auto' | 'ciderAmapi' | 'lrclib'>('lyricsSource', 'auto'),
    storefront: cfg.get<string>('storefront', 'us'),
    syncOffsetMs: cfg.get<number>('syncOffsetMs', 0),
    autoScroll: cfg.get<boolean>('autoScroll', true),
    showArtwork: cfg.get<boolean>('showArtwork', true)
  };
}

export class LyricsViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | null = null;
  private config: ExtensionConfig;
  private readonly playerManager: PlayerManager;
  private readonly lyricsService: LyricsService;

  private currentStatus: PlayerStatus | null = null;
  private currentTrack: NowPlaying | null = null;
  private currentLyrics: LyricsResult | null = null;
  private loadingLyrics = false;
  private lyricsTrackId: string | null = null;
  private lyricsRequestNonce = 0;

  constructor() {
    this.config = readExtensionConfig();
    this.playerManager = new PlayerManager(this.config);
    this.lyricsService = new LyricsService(this.playerManager.getCiderProvider());
  }

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;

    webviewView.webview.options = {
      enableScripts: true
    };

    webviewView.webview.html = getLyricsWebviewHtml(webviewView.webview.cspSource);

    webviewView.webview.onDidReceiveMessage((message: { type?: string; positionSec?: number }) => {
      switch (message?.type) {
        case 'ready':
          this.postState();
          break;
        case 'seek':
          if (typeof message.positionSec === 'number') {
            void this.playerManager.seek(message.positionSec);
          }
          break;
        case 'togglePlayPause':
          void this.playerManager.togglePlayPause();
          break;
        case 'next':
          void this.playerManager.nextTrack();
          break;
        case 'previous':
          void this.playerManager.previousTrack();
          break;
        case 'retry':
          void this.refresh(true);
          break;
        case 'configureToken':
          void vscode.commands.executeCommand('vscodeLyrics.configureCiderToken');
          break;
        case 'openSettings':
          void vscode.commands.executeCommand('vscodeLyrics.openSettings');
          break;
      }
    });

    webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible) {
        this.startTracking();
      } else {
        this.playerManager.stop();
      }
    });

    webviewView.onDidDispose(() => {
      this.playerManager.stop();
      this.view = null;
    });

    if (webviewView.visible) {
      this.startTracking();
    }
  }

  public onConfigChanged(): void {
    const prev = this.config;
    this.config = readExtensionConfig();
    this.playerManager.updateConfig(this.config);

    const lyricsConfigChanged =
      prev.lyricsSource !== this.config.lyricsSource ||
      prev.storefront !== this.config.storefront;

    if (lyricsConfigChanged && this.currentTrack) {
      void this.loadLyricsForTrack(this.currentTrack, true);
    } else {
      this.postState();
    }
  }

  public async refresh(forceLyrics = true): Promise<void> {
    if (forceLyrics) {
      this.lyricsService.clearCache();
      this.lyricsTrackId = null;
    }

    const status = await this.playerManager.pollOnce();
    this.handlePlayerStatus(status, forceLyrics);
  }

  private startTracking(): void {
    this.playerManager.start((status) => {
      this.handlePlayerStatus(status, false);
    });
    this.postState();
  }

  private handlePlayerStatus(status: PlayerStatus, forceLyrics: boolean): void {
    this.currentStatus = status;

    if (status.kind !== 'playing') {
      this.currentTrack = null;
      this.currentLyrics = null;
      this.loadingLyrics = false;
      this.lyricsTrackId = null;
      this.postState();
      return;
    }

    const track = status.track;
    const trackChanged = track.id !== this.lyricsTrackId;
    this.currentTrack = track;

    if (trackChanged || forceLyrics) {
      void this.loadLyricsForTrack(track, forceLyrics);
    } else {
      this.postState();
    }
  }

  private async loadLyricsForTrack(track: NowPlaying, forceRefresh: boolean): Promise<void> {
    const requestId = ++this.lyricsRequestNonce;
    this.lyricsTrackId = track.id;
    this.loadingLyrics = true;
    this.currentLyrics = null;
    this.postState();

    const lyrics = await this.lyricsService.getLyrics(track, this.config, forceRefresh);
    if (requestId !== this.lyricsRequestNonce) {
      return;
    }

    this.loadingLyrics = false;
    this.currentLyrics = lyrics;
    this.postState();
  }

  private postState(): void {
    if (!this.view) {
      return;
    }

    void this.view.webview.postMessage({
      type: 'state',
      payload: {
        status: this.currentStatus,
        track: this.currentTrack,
        lyrics: this.currentLyrics,
        loadingLyrics: this.loadingLyrics,
        config: {
          syncOffsetMs: this.config.syncOffsetMs,
          autoScroll: this.config.autoScroll,
          showArtwork: this.config.showArtwork
        }
      }
    });
  }

  public dispose(): void {
    this.playerManager.stop();
  }
}

import crypto from 'crypto';

export function getLyricsWebviewHtml(cspSource: string): string {
  const nonce = crypto.randomBytes(16).toString('base64');

  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; img-src ${cspSource} https: http: data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';"
  />
  <title>Lyrics</title>
  <style>
    :root {
      color-scheme: light dark;
    }

    * {
      box-sizing: border-box;
    }

    html, body {
      margin: 0;
      padding: 0;
      height: 100%;
      width: 100%;
      overflow: hidden;
      background: transparent;
      color: var(--vscode-foreground);
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size, 13px);
      -webkit-font-smoothing: antialiased;
    }

    #app {
      display: flex;
      flex-direction: column;
      height: 100%;
      width: 100%;
      position: relative;
    }

    /* Compact Now Playing Header */
    .header {
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 8px 12px 9px;
      border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-panel-border, rgba(128, 128, 128, 0.2)));
      flex-shrink: 0;
      position: relative;
    }

    .header.hidden {
      display: none;
    }

    .artwork {
      width: 34px;
      height: 34px;
      border-radius: 4px;
      object-fit: cover;
      flex-shrink: 0;
      background: var(--vscode-editorWidget-background, rgba(128, 128, 128, 0.15));
      border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.18));
    }

    .artwork.hidden {
      display: none;
    }

    .meta {
      min-width: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }

    .title {
      font-size: 12px;
      font-weight: 600;
      color: var(--vscode-foreground);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1.3;
    }

    .subtitle {
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1.3;
    }

    .controls {
      display: flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }

    .icon-btn {
      appearance: none;
      border: none;
      background: transparent;
      color: var(--vscode-icon-foreground, var(--vscode-foreground));
      width: 22px;
      height: 22px;
      padding: 0;
      border-radius: 4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      opacity: 0.78;
      transition: background 120ms ease, opacity 120ms ease;
    }

    .icon-btn:hover {
      background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.2));
      opacity: 1;
    }

    .icon-btn:focus-visible {
      outline: 1px solid var(--vscode-focusBorder);
      outline-offset: -1px;
      opacity: 1;
    }

    .icon-btn svg {
      width: 13px;
      height: 13px;
      fill: currentColor;
    }

    .progress-track {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 2px;
      background: transparent;
      overflow: hidden;
    }

    .progress-fill {
      height: 100%;
      width: 0%;
      background: var(--vscode-progressBar-background, var(--vscode-focusBorder, #007acc));
      opacity: 0.85;
      transition: width 250ms linear;
    }

    /* Lyrics Scroll Container */
    .lyrics-scroll {
      flex: 1;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 12px 10px 44px;
      scroll-behavior: smooth;
    }

    @media (prefers-reduced-motion: reduce) {
      .lyrics-scroll {
        scroll-behavior: auto;
      }
      .lyric-line {
        transition: none !important;
      }
    }

    .lyrics-scroll.hidden {
      display: none;
    }

    .lyrics-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .lyric-line {
      margin: 0;
      padding: 5px 8px;
      border-radius: 4px;
      border-left: 2px solid transparent;
      font-size: 13px;
      line-height: 1.48;
      word-break: break-word;
      color: var(--vscode-foreground);
      opacity: 0.66;
      transition: opacity 180ms ease, color 180ms ease, background 140ms ease, border-color 180ms ease;
    }

    .lyric-line.synced {
      cursor: pointer;
    }

    .lyric-line.synced:hover {
      background: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.12));
      opacity: 0.92;
    }

    .lyric-line.past {
      opacity: 0.4;
    }

    .lyric-line.active {
      opacity: 1;
      font-weight: 600;
      color: var(--vscode-editor-foreground, var(--vscode-foreground));
      border-left-color: var(--vscode-focusBorder, var(--vscode-textLink-foreground));
      background: var(--vscode-list-inactiveSelectionBackground, rgba(128, 128, 128, 0.14));
    }

    .lyric-line.plain {
      opacity: 0.9;
      padding: 2px 8px;
    }

    .lyric-line.spacer {
      height: 12px;
      padding: 0;
      pointer-events: none;
    }

    .lyric-line.interlude {
      font-size: 11px;
      letter-spacing: 3px;
      opacity: 0;
      height: 6px;
      padding: 0 8px;
      overflow: hidden;
      pointer-events: none;
    }

    .lyric-line.interlude.active {
      opacity: 0.55;
      height: 22px;
      padding: 3px 8px;
      background: transparent;
      border-left-color: transparent;
      font-weight: 400;
    }

    .footer-meta {
      margin-top: 16px;
      padding: 0 8px;
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
      opacity: 0.72;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
    }

    /* Empty / Error / Loading States */
    .state-view {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 20px 16px;
      gap: 10px;
      color: var(--vscode-descriptionForeground);
    }

    .state-view.hidden {
      display: none;
    }

    .state-icon {
      opacity: 0.65;
      font-size: 20px;
      line-height: 1;
    }

    .state-title {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--vscode-foreground);
      margin: 0;
    }

    .state-message {
      font-size: 11.5px;
      line-height: 1.45;
      margin: 0;
      max-width: 240px;
    }

    .state-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 6px;
      margin-top: 4px;
    }

    .btn {
      appearance: none;
      border: none;
      border-radius: 3px;
      padding: 5px 10px;
      font-family: var(--vscode-font-family);
      font-size: 11.5px;
      cursor: pointer;
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
    }

    .btn:hover {
      background: var(--vscode-button-hoverBackground);
    }

    .btn.secondary {
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
    }

    .btn.secondary:hover {
      background: var(--vscode-button-secondaryHoverBackground);
    }

    .btn:focus-visible {
      outline: 1px solid var(--vscode-focusBorder);
      outline-offset: 1px;
    }

    /* Floating Resume Sync Pill */
    .sync-pill {
      position: absolute;
      bottom: 10px;
      right: 12px;
      appearance: none;
      border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
      border-radius: 999px;
      padding: 4px 10px;
      font-family: var(--vscode-font-family);
      font-size: 11px;
      cursor: pointer;
      background: var(--vscode-editorWidget-background, var(--vscode-sideBar-background));
      color: var(--vscode-foreground);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28);
      opacity: 0;
      transform: translateY(6px);
      pointer-events: none;
      transition: opacity 150ms ease, transform 150ms ease;
    }

    .sync-pill.visible {
      opacity: 1;
      transform: translateY(0);
      pointer-events: auto;
    }

    .sync-pill:hover {
      background: var(--vscode-list-hoverBackground);
    }

    /* Subtle loading pulse */
    .skeleton-stack {
      width: 100%;
      padding: 14px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .skeleton-line {
      height: 11px;
      border-radius: 3px;
      background: var(--vscode-editorWidget-background, rgba(128, 128, 128, 0.18));
      animation: pulse 1.3s ease-in-out infinite;
    }

    @keyframes pulse {
      0%, 100% { opacity: 0.35; }
      50% { opacity: 0.7; }
    }
  </style>
</head>
<body>
  <div id="app">
    <div id="header" class="header hidden">
      <img id="artwork" class="artwork hidden" alt="" />
      <div class="meta">
        <div id="track-title" class="title"></div>
        <div id="track-artist" class="subtitle"></div>
      </div>
      <div class="controls">
        <button id="btn-prev" class="icon-btn" title="Previous track" aria-label="Previous track">
          <svg viewBox="0 0 16 16"><path d="M3.5 3.5h1.5v9H3.5v-9zm2.5 4.5 6.5-4.5v9L6 8z"/></svg>
        </button>
        <button id="btn-play" class="icon-btn" title="Play / Pause" aria-label="Play or Pause">
          <svg id="play-icon" viewBox="0 0 16 16"><path d="M4.5 3.5 12.5 8l-8 4.5v-9z"/></svg>
        </button>
        <button id="btn-next" class="icon-btn" title="Next track" aria-label="Next track">
          <svg viewBox="0 0 16 16"><path d="M11 3.5h1.5v9H11v-9zM3.5 3.5 10 8l-6.5 4.5v-9z"/></svg>
        </button>
      </div>
      <div class="progress-track">
        <div id="progress-fill" class="progress-fill"></div>
      </div>
    </div>

    <div id="lyrics-scroll" class="lyrics-scroll hidden" role="region" aria-label="Song lyrics">
      <div id="lyrics-list" class="lyrics-list"></div>
      <div id="footer-meta" class="footer-meta"></div>
    </div>

    <div id="state-view" class="state-view">
      <div class="state-icon">♪</div>
      <p class="state-title">Waiting for music…</p>
      <p class="state-message">Play a song in Cider, Spotify, or Apple Music to view lyrics here.</p>
    </div>

    <button id="sync-pill" class="sync-pill" type="button">Resume sync</button>
  </div>

  <script nonce="${nonce}">
    (() => {
      const vscode = acquireVsCodeApi();

      const headerEl = document.getElementById('header');
      const artworkEl = document.getElementById('artwork');
      const titleEl = document.getElementById('track-title');
      const artistEl = document.getElementById('track-artist');
      const playIconEl = document.getElementById('play-icon');
      const progressFillEl = document.getElementById('progress-fill');
      const lyricsScrollEl = document.getElementById('lyrics-scroll');
      const lyricsListEl = document.getElementById('lyrics-list');
      const footerMetaEl = document.getElementById('footer-meta');
      const stateViewEl = document.getElementById('state-view');
      const syncPillEl = document.getElementById('sync-pill');

      const PLAY_PATH = 'M4.5 3.5 12.5 8l-8 4.5v-9z';
      const PAUSE_PATH = 'M4 3.5h2.75v9H4v-9zm5.25 0H12v9H9.25v-9z';

      let state = {
        status: null,
        track: null,
        lyrics: null,
        loadingLyrics: false,
        config: {
          syncOffsetMs: 0,
          autoScroll: true,
          showArtwork: true
        }
      };

      let renderedTrackId = null;
      let renderedLyricsSig = null;
      let lineElements = [];
      let activeIndex = -1;
      let userScrolled = false;
      let userScrollIntentUntil = 0;
      let draggingScrollbar = false;
      let rafId = null;

      document.getElementById('btn-prev').addEventListener('click', () => {
        vscode.postMessage({ type: 'previous' });
      });

      document.getElementById('btn-play').addEventListener('click', () => {
        vscode.postMessage({ type: 'togglePlayPause' });
      });

      document.getElementById('btn-next').addEventListener('click', () => {
        vscode.postMessage({ type: 'next' });
      });

      syncPillEl.addEventListener('click', () => {
        userScrolled = false;
        userScrollIntentUntil = 0;
        syncPillEl.classList.remove('visible');
        scrollActiveLineIntoView(true);
      });

      function markUserScrollIntent(durationMs) {
        if (state.lyrics && state.lyrics.synced && state.config.autoScroll) {
          userScrollIntentUntil = Date.now() + durationMs;
        }
      }

      lyricsScrollEl.addEventListener('wheel', () => markUserScrollIntent(600), { passive: true });
      lyricsScrollEl.addEventListener('touchstart', () => markUserScrollIntent(1200), { passive: true });
      lyricsScrollEl.addEventListener('touchmove', () => markUserScrollIntent(1200), { passive: true });
      lyricsScrollEl.addEventListener('pointerdown', (e) => {
        // Track scrollbar thumb drags without treating lyric clicks as manual scroll
        if (e.offsetX >= lyricsScrollEl.clientWidth - 16) {
          draggingScrollbar = true;
          markUserScrollIntent(1500);
        }
      });
      window.addEventListener('pointerup', () => {
        if (draggingScrollbar) {
          draggingScrollbar = false;
          markUserScrollIntent(300);
        }
      });
      window.addEventListener('pointercancel', () => {
        draggingScrollbar = false;
      });
      lyricsScrollEl.addEventListener('keydown', (e) => {
        if (
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'PageUp' ||
          e.key === 'PageDown' ||
          e.key === 'Home' ||
          e.key === 'End' ||
          e.key === ' '
        ) {
          markUserScrollIntent(600);
        }
      });

      lyricsScrollEl.addEventListener('scroll', () => {
        if (!state.lyrics || !state.lyrics.synced || !state.config.autoScroll) {
          return;
        }
        // Ignore programmatic smooth-scroll frames and sidebar resize reflows
        if (!draggingScrollbar && Date.now() > userScrollIntentUntil) {
          return;
        }
        userScrolled = true;
        syncPillEl.classList.add('visible');
      }, { passive: true });

      function setPlayIcon(isPlaying) {
        playIconEl.innerHTML = '<path d="' + (isPlaying ? PAUSE_PATH : PLAY_PATH) + '"/>';
      }

      function renderHeader(track) {
        if (!track) {
          headerEl.classList.add('hidden');
          return;
        }

        headerEl.classList.remove('hidden');
        titleEl.textContent = track.title || '';
        artistEl.textContent = track.artist || '';
        setPlayIcon(Boolean(track.isPlaying));

        if (state.config.showArtwork && track.artworkUrl) {
          if (artworkEl.src !== track.artworkUrl) {
            artworkEl.src = track.artworkUrl;
          }
          artworkEl.classList.remove('hidden');
        } else {
          artworkEl.classList.add('hidden');
        }
      }

      function renderStateCard({ icon, title, message, actions }) {
        lyricsScrollEl.classList.add('hidden');
        syncPillEl.classList.remove('visible');
        stateViewEl.classList.remove('hidden');
        stateViewEl.innerHTML = '';

        const iconDiv = document.createElement('div');
        iconDiv.className = 'state-icon';
        iconDiv.textContent = icon || '♪';
        stateViewEl.appendChild(iconDiv);

        const titleP = document.createElement('p');
        titleP.className = 'state-title';
        titleP.textContent = title;
        stateViewEl.appendChild(titleP);

        if (message) {
          const msgP = document.createElement('p');
          msgP.className = 'state-message';
          msgP.textContent = message;
          stateViewEl.appendChild(msgP);
        }

        if (actions && actions.length > 0) {
          const row = document.createElement('div');
          row.className = 'state-actions';
          for (const action of actions) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = action.secondary ? 'btn secondary' : 'btn';
            btn.textContent = action.label;
            btn.addEventListener('click', () => vscode.postMessage({ type: action.command }));
            row.appendChild(btn);
          }
          stateViewEl.appendChild(row);
        }
      }

      function renderLoadingLyrics() {
        lyricsScrollEl.classList.add('hidden');
        syncPillEl.classList.remove('visible');
        stateViewEl.classList.remove('hidden');
        stateViewEl.innerHTML = '';

        const stack = document.createElement('div');
        stack.className = 'skeleton-stack';
        const widths = ['78%', '62%', '86%', '54%', '74%', '66%'];
        for (const w of widths) {
          const bar = document.createElement('div');
          bar.className = 'skeleton-line';
          bar.style.width = w;
          stack.appendChild(bar);
        }
        stateViewEl.appendChild(stack);
      }

      function renderLyrics(lyrics, track) {
        const sig = track.id + ':' + lyrics.source + ':' + lyrics.synced + ':' + lyrics.lines.length;
        if (sig === renderedLyricsSig && !lyricsScrollEl.classList.contains('hidden')) {
          return;
        }
        renderedLyricsSig = sig;
        activeIndex = -1;
        userScrolled = false;
        syncPillEl.classList.remove('visible');

        stateViewEl.classList.add('hidden');
        lyricsScrollEl.classList.remove('hidden');
        lyricsListEl.innerHTML = '';
        lineElements = [];

        for (let i = 0; i < lyrics.lines.length; i++) {
          const line = lyrics.lines[i];
          const el = document.createElement('div');

          if (lyrics.synced) {
            if (!line.text) {
              el.className = 'lyric-line interlude';
              el.textContent = '• • •';
            } else {
              el.className = 'lyric-line synced';
              el.textContent = line.text;
              el.addEventListener('click', () => {
                if (typeof line.timeMs === 'number') {
                  userScrolled = false;
                  userScrollIntentUntil = 0;
                  syncPillEl.classList.remove('visible');
                  vscode.postMessage({ type: 'seek', positionSec: line.timeMs / 1000 });
                }
              });
            }
          } else {
            if (!line.text) {
              el.className = 'lyric-line spacer';
            } else {
              el.className = 'lyric-line plain';
              el.textContent = line.text;
            }
          }

          lyricsListEl.appendChild(el);
          lineElements.push(el);
        }

        const sourceLabel = lyrics.source === 'apple-music' ? 'Apple Music' : 'LRCLIB';
        const modeLabel = lyrics.synced ? 'Synced · click line to seek' : 'Plain lyrics';
        const playerLabel =
          track.source === 'cider'
            ? 'Cider'
            : track.source === 'spotify'
              ? 'Spotify'
              : 'Apple Music';
        footerMetaEl.innerHTML = '';
        const left = document.createElement('span');
        left.textContent = modeLabel;
        const right = document.createElement('span');
        right.textContent = sourceLabel + ' · ' + playerLabel;
        footerMetaEl.appendChild(left);
        footerMetaEl.appendChild(right);

        userScrollIntentUntil = 0;
        lyricsScrollEl.scrollTop = 0;
        updateSyncTick();
      }

      function scrollActiveLineIntoView(force) {
        if (activeIndex < 0 || !lineElements[activeIndex]) {
          return;
        }
        if (!force && (userScrolled || !state.config.autoScroll)) {
          return;
        }
        const el = lineElements[activeIndex];
        const containerHeight = lyricsScrollEl.clientHeight;
        const targetTop = Math.max(0, el.offsetTop - containerHeight * 0.36);
        lyricsScrollEl.scrollTo({ top: targetTop, behavior: 'smooth' });
      }

      function getCurrentPositionMs() {
        const track = state.track;
        if (!track) {
          return 0;
        }
        let sec = track.positionSec || 0;
        if (track.isPlaying && track.updatedAt) {
          sec += Math.max(0, (Date.now() - track.updatedAt) / 1000);
        }
        if (track.durationSec > 0) {
          sec = Math.min(sec, track.durationSec);
        }
        return sec * 1000 + (state.config.syncOffsetMs || 0);
      }

      function updateSyncTick() {
        const track = state.track;
        if (!track) {
          return;
        }

        // Update thin progress bar
        if (track.durationSec > 0) {
          const elapsedSec = Math.max(0, getCurrentPositionMs() - (state.config.syncOffsetMs || 0)) / 1000;
          const pct = Math.min(100, Math.max(0, (elapsedSec / track.durationSec) * 100));
          progressFillEl.style.width = pct.toFixed(2) + '%';
        } else {
          progressFillEl.style.width = '0%';
        }

        const lyrics = state.lyrics;
        if (!lyrics || !lyrics.synced || lineElements.length === 0) {
          return;
        }

        const nowMs = getCurrentPositionMs();
        let nextIndex = -1;
        for (let i = 0; i < lyrics.lines.length; i++) {
          const t = lyrics.lines[i].timeMs;
          if (typeof t === 'number' && t <= nowMs) {
            nextIndex = i;
          } else if (typeof t === 'number' && t > nowMs) {
            break;
          }
        }

        if (nextIndex !== activeIndex) {
          activeIndex = nextIndex;
          for (let i = 0; i < lineElements.length; i++) {
            const el = lineElements[i];
            el.classList.toggle('active', i === activeIndex);
            el.classList.toggle('past', activeIndex >= 0 && i < activeIndex);
          }
          scrollActiveLineIntoView(false);
        }
      }

      function startTicker() {
        if (rafId !== null) {
          return;
        }
        let lastRun = 0;
        const step = (ts) => {
          if (ts - lastRun >= 80) {
            lastRun = ts;
            updateSyncTick();
          }
          if (state.track && state.track.isPlaying) {
            rafId = requestAnimationFrame(step);
          } else {
            rafId = null;
          }
        };
        rafId = requestAnimationFrame(step);
      }

      function stopTicker() {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      }

      function applyState(next) {
        state = next;
        const status = state.status;

        if (!status || status.kind === 'disconnected') {
          stopTicker();
          renderedTrackId = null;
          renderedLyricsSig = null;
          renderHeader(null);
          renderStateCard({
            icon: '♪',
            title: 'No player connected',
            message:
              (status && status.message) ||
              'Play a song in Spotify, Apple Music, or Cider (enable WebSockets API in Cider → Settings → Connectivity).',
            actions: [
              { label: 'Retry', command: 'retry' },
              { label: 'Settings', command: 'openSettings', secondary: true }
            ]
          });
          return;
        }

        if (status.kind === 'auth-required') {
          stopTicker();
          renderedTrackId = null;
          renderedLyricsSig = null;
          renderHeader(null);
          renderStateCard({
            icon: '🔑',
            title: 'Cider API token required',
            message: status.message,
            actions: [
              { label: 'Set Cider Token', command: 'configureToken' },
              { label: 'Retry', command: 'retry', secondary: true }
            ]
          });
          return;
        }

        if (status.kind === 'idle') {
          stopTicker();
          renderedTrackId = null;
          renderedLyricsSig = null;
          renderHeader(null);
          renderStateCard({
            icon: '♪',
            title: 'Nothing playing',
            message: status.message || 'Play a song in Cider, Spotify, or Apple Music to see lyrics.'
          });
          return;
        }

        // Playing or paused track
        const track = state.track;
        renderHeader(track);

        if (track && track.id !== renderedTrackId) {
          renderedTrackId = track.id;
          renderedLyricsSig = null;
        }

        if (state.loadingLyrics) {
          renderLoadingLyrics();
        } else if (!state.lyrics || state.lyrics.source === 'none') {
          renderStateCard({
            icon: '♪',
            title: 'No lyrics found',
            message: 'Could not find lyrics for "' + track.title + '".',
            actions: [{ label: 'Retry', command: 'retry', secondary: true }]
          });
        } else if (state.lyrics.instrumental) {
          renderStateCard({
            icon: '♫',
            title: 'Instrumental',
            message: 'This track does not have vocals.'
          });
        } else {
          renderLyrics(state.lyrics, track);
        }

        updateSyncTick();
        if (track && track.isPlaying) {
          startTicker();
        } else {
          stopTicker();
        }
      }

      window.addEventListener('message', (event) => {
        const msg = event.data;
        if (msg && msg.type === 'state') {
          applyState(msg.payload);
        }
      });

      vscode.postMessage({ type: 'ready' });
    })();
  </script>
</body>
</html>`;
}

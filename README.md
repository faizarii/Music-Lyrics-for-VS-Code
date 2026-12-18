<p align="center">
  <img src="media/icon.png" width="96" alt="VS Code Lyrics icon" />
</p>

# VS Code Lyrics

A collapsible **Lyrics** section in VS Code's Explorer sidebar that displays live synced lyrics for **Cider**, **Spotify**, and **Apple Music**.

## Features

- **Collapsible Explorer sidebar view** — expand `> Lyrics` when you want to read along, collapse it to pause all polling and network activity.
- **Cider integration** — connects to Cider's local API (`http://127.0.0.1:10767`) over Socket.IO + REST for instant track updates, album artwork, playback controls, and click-to-seek.
- **Spotify desktop support (zero API keys)** — automatically detects Spotify playback with play/pause/skip and click-to-seek on macOS (AppleScript), Windows (Windows Media Transport Controls), and Linux (`playerctl`).
- **macOS Apple Music support** — detects playback from the native macOS Apple Music app automatically.
- **Synced lyrics** — checks Cider's Apple Music TTML lyrics proxy first when using Cider, then falls back to [LRCLIB](https://lrclib.net) for synced LRC or plain lyrics.
- **Native VS Code styling** — inherits your active VS Code color theme automatically.

## Player Setup

### Spotify
No API key or login needed — just open the **Spotify desktop app** and play a song.
- **macOS & Windows:** works out of the box.
- **Linux:** make sure `playerctl` is installed.

### Cider
1. Open **Cider** → **Settings** → **Connectivity** (or **Manage External Application Access**).
2. Enable **WebSockets API** (default port `10767`).
3. If **Require API Tokens** is turned on, create a token and run **Lyrics: Set Cider API Token** from the VS Code Command Palette (or click **Set Cider Token** directly in the Lyrics view).

### Apple Music (macOS)
No setup needed — just play a song in the macOS **Music** app.

## Installing

### From a `.vsix` file
1. Open VS Code → **Extensions** (`Cmd/Ctrl + Shift + X`).
2. Click the **`...`** menu at the top-right → **Install from VSIX...**
3. Select `vscode-lyrics-0.2.2.vsix` (or run `code --install-extension vscode-lyrics-0.2.2.vsix`).

### Build from source
```bash
npm install
npm run build
npm run package
code --install-extension vscode-lyrics-0.2.2.vsix
```

Or open this folder in VS Code and press **F5** to launch an Extension Development Host window.

## Settings

- `vscodeLyrics.provider`: `auto` (default), `cider`, `spotify`, or `appleMusic`
- `vscodeLyrics.ciderUrl`: Cider local API URL (default `http://127.0.0.1:10767`)
- `vscodeLyrics.ciderToken`: Optional Cider API token
- `vscodeLyrics.lyricsSource`: `auto` (default), `ciderAmapi`, or `lrclib`
- `vscodeLyrics.storefront`: Apple Music storefront code (default `us`)
- `vscodeLyrics.syncOffsetMs`: Fine-tune lyric timing in milliseconds
- `vscodeLyrics.autoScroll`: Keep the active lyric line centered
- `vscodeLyrics.showArtwork`: Show compact cover art in the header

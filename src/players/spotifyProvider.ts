import { execFile } from 'child_process';
import { promisify } from 'util';
import { NowPlaying, PlayerStatus } from '../types';

const execFileAsync = promisify(execFile);

const MACOS_SPOTIFY_SCRIPT = `
if application "Spotify" is not running then
  return "NOT_RUNNING"
end if
tell application "Spotify"
  set pState to player state as string
  if pState is "stopped" then
    return "STOPPED"
  end if
  set tName to name of current track
  set tArtist to artist of current track
  set tAlbum to album of current track
  set tDurationMs to duration of current track
  set tPos to player position
  set tId to id of current track
  set tArt to artwork url of current track
  return pState & "\t" & tName & "\t" & tArtist & "\t" & tAlbum & "\t" & tDurationMs & "\t" & tPos & "\t" & tId & "\t" & tArt
end tell
`;

const WINDOWS_SPOTIFY_SMTC_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
if (-not $mgr) { Write-Output '{"status":"NOT_RUNNING"}'; exit 0 }
$target = $null
foreach ($s in $mgr.GetSessions()) {
  if ($s.SourceAppUserModelId -like '*Spotify*') { $target = $s; break }
}
if (-not $target) { Write-Output '{"status":"NOT_RUNNING"}'; exit 0 }
$pb = $target.GetPlaybackInfo()
$state = $pb.PlaybackStatus.ToString()
if ($state -eq 'Closed' -or $state -eq 'Stopped') { Write-Output '{"status":"STOPPED"}'; exit 0 }
$props = Await ($target.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$tl = $target.GetTimelineProperties()
$posSec = $tl.Position.TotalSeconds
if ($state -eq 'Playing' -and $tl.LastUpdatedTime.Year -gt 2000) {
  $elapsed = ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime).TotalSeconds
  if ($elapsed -gt 0 -and $elapsed -lt 3600) { $posSec = $posSec + $elapsed }
}
[PSCustomObject]@{
  status = $state
  title = $props.Title
  artist = $props.Artist
  album = $props.AlbumTitle
  durationSec = $tl.EndTime.TotalSeconds
  positionSec = $posSec
} | ConvertTo-Json -Compress
`;

function buildWindowsSpotifyActionScript(action: 'playpause' | 'next' | 'previous' | 'seek', positionSec?: number): string {
  const actionLine =
    action === 'playpause'
      ? 'Await ($target.TryTogglePlayPauseAsync()) ([bool]) | Out-Null'
      : action === 'next'
        ? 'Await ($target.TrySkipNextAsync()) ([bool]) | Out-Null'
        : action === 'previous'
          ? 'Await ($target.TrySkipPreviousAsync()) ([bool]) | Out-Null'
          : `$ticks = [int64](${Math.max(0, Math.round((positionSec ?? 0) * 10_000_000))}); Await ($target.TryChangePlaybackPositionAsync($ticks)) ([bool]) | Out-Null`;

  return `
$ErrorActionPreference = 'Stop'
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
if (-not $mgr) { exit 1 }
$target = $null
foreach ($s in $mgr.GetSessions()) {
  if ($s.SourceAppUserModelId -like '*Spotify*') { $target = $s; break }
}
if (-not $target) { exit 1 }
${actionLine}
`;
}

export function parseSpotifyAppleScriptOutput(stdout: string, now = Date.now()): PlayerStatus {
  const line = stdout.trim();
  if (!line || line === 'NOT_RUNNING') {
    return {
      kind: 'disconnected',
      message: 'Spotify is not running.'
    };
  }

  if (line === 'STOPPED') {
    return {
      kind: 'idle',
      source: 'spotify',
      message: 'Spotify is idle — play a song to view lyrics.'
    };
  }

  const parts = line.split('\t');
  if (parts.length < 6) {
    return {
      kind: 'idle',
      source: 'spotify',
      message: 'Play a song in Spotify to view lyrics.'
    };
  }

  const [state, rawTitle, rawArtist, rawAlbum, durationMsStr, positionStr, trackId, artworkUrl] = parts;
  const title = rawTitle.trim();
  if (!title) {
    return {
      kind: 'idle',
      source: 'spotify',
      message: 'Play a song in Spotify to view lyrics.'
    };
  }

  const artist = rawArtist.trim() || 'Unknown Artist';
  const album = rawAlbum.trim();
  const rawDuration = Number.parseFloat(durationMsStr.replace(',', '.')) || 0;
  // Spotify AppleScript reports track duration in milliseconds
  const durationSec = rawDuration > 0 ? rawDuration / 1000 : 0;
  const positionSec = Math.max(0, Number.parseFloat(positionStr.replace(',', '.')) || 0);
  const cleanArtwork = artworkUrl?.trim() || undefined;

  const track: NowPlaying = {
    id: trackId?.trim() || `spotify::${artist.toLowerCase()}::${title.toLowerCase()}`,
    title,
    artist,
    album,
    durationSec,
    positionSec,
    isPlaying: state.trim().toLowerCase() === 'playing',
    artworkUrl: cleanArtwork,
    source: 'spotify',
    updatedAt: now
  };

  return { kind: 'playing', track };
}

export function parseSpotifyPlayerctlOutput(stdout: string, now = Date.now()): PlayerStatus {
  const line = stdout.trim();
  if (!line) {
    return {
      kind: 'disconnected',
      message: 'Spotify is not running.'
    };
  }

  const parts = line.split('\t');
  if (parts.length < 6) {
    return {
      kind: 'idle',
      source: 'spotify',
      message: 'Play a song in Spotify to view lyrics.'
    };
  }

  const [status, rawTitle, rawArtist, rawAlbum, lengthUsStr, posSecStr, trackId, artUrl] = parts;
  const normalizedStatus = status.trim().toLowerCase();
  if (normalizedStatus === 'stopped') {
    return {
      kind: 'idle',
      source: 'spotify',
      message: 'Spotify is idle — play a song to view lyrics.'
    };
  }

  const title = rawTitle.trim();
  if (!title) {
    return {
      kind: 'idle',
      source: 'spotify',
      message: 'Play a song in Spotify to view lyrics.'
    };
  }

  const artist = rawArtist.trim() || 'Unknown Artist';
  const album = rawAlbum.trim();
  const lengthUs = Number.parseFloat(lengthUsStr) || 0;
  const durationSec = lengthUs > 0 ? lengthUs / 1_000_000 : 0;
  const positionSec = Math.max(0, Number.parseFloat(posSecStr) || 0);

  const track: NowPlaying = {
    id: trackId?.trim() || `spotify::${artist.toLowerCase()}::${title.toLowerCase()}`,
    title,
    artist,
    album,
    durationSec,
    positionSec,
    isPlaying: normalizedStatus === 'playing',
    artworkUrl: artUrl?.trim() || undefined,
    source: 'spotify',
    updatedAt: now
  };

  return { kind: 'playing', track };
}

interface WindowsSpotifyPayload {
  status?: string;
  title?: string;
  artist?: string;
  album?: string;
  durationSec?: number;
  positionSec?: number;
}

export function parseSpotifyWindowsJson(stdout: string, now = Date.now()): PlayerStatus {
  const trimmed = stdout.trim();
  if (!trimmed) {
    return {
      kind: 'disconnected',
      message: 'Spotify is not running.'
    };
  }

  let data: WindowsSpotifyPayload;
  try {
    data = JSON.parse(trimmed) as WindowsSpotifyPayload;
  } catch {
    return {
      kind: 'disconnected',
      message: 'Could not read Spotify playback state on Windows.'
    };
  }

  if (data.status === 'NOT_RUNNING') {
    return {
      kind: 'disconnected',
      message: 'Spotify is not running.'
    };
  }

  if (data.status === 'STOPPED' || !data.title?.trim()) {
    return {
      kind: 'idle',
      source: 'spotify',
      message: 'Spotify is idle — play a song to view lyrics.'
    };
  }

  const title = data.title.trim();
  const artist = data.artist?.trim() || 'Unknown Artist';
  const album = data.album?.trim() || '';
  const durationSec = typeof data.durationSec === 'number' && data.durationSec > 0 ? data.durationSec : 0;
  const positionSec = typeof data.positionSec === 'number' && data.positionSec >= 0 ? data.positionSec : 0;

  const track: NowPlaying = {
    id: `spotify::${artist.toLowerCase()}::${title.toLowerCase()}`,
    title,
    artist,
    album,
    durationSec,
    positionSec: durationSec > 0 ? Math.min(positionSec, durationSec) : positionSec,
    isPlaying: (data.status || '').toLowerCase() === 'playing',
    source: 'spotify',
    updatedAt: now
  };

  return { kind: 'playing', track };
}

export class SpotifyProvider {
  public isSupported(): boolean {
    return (
      process.platform === 'darwin' ||
      process.platform === 'win32' ||
      process.platform === 'linux'
    );
  }

  public async fetchNowPlaying(): Promise<PlayerStatus> {
    if (process.platform === 'darwin') {
      return this.fetchMacOs();
    }
    if (process.platform === 'win32') {
      return this.fetchWindows();
    }
    if (process.platform === 'linux') {
      return this.fetchLinux();
    }
    return {
      kind: 'disconnected',
      message: 'Spotify detection is not supported on this platform.'
    };
  }

  private async fetchMacOs(): Promise<PlayerStatus> {
    try {
      const { stdout } = await execFileAsync('osascript', ['-e', MACOS_SPOTIFY_SCRIPT], {
        timeout: 2500
      });
      return parseSpotifyAppleScriptOutput(stdout);
    } catch {
      return {
        kind: 'disconnected',
        message: 'Could not read playback from Spotify.'
      };
    }
  }

  private async fetchWindows(): Promise<PlayerStatus> {
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_SPOTIFY_SMTC_SCRIPT],
        { timeout: 4000, windowsHide: true }
      );
      return parseSpotifyWindowsJson(stdout);
    } catch {
      return {
        kind: 'disconnected',
        message: 'Could not read playback from Spotify on Windows.'
      };
    }
  }

  private async fetchLinux(): Promise<PlayerStatus> {
    try {
      const format =
        '{{status}}\t{{title}}\t{{artist}}\t{{album}}\t{{mpris:length}}\t{{position}}\t{{mpris:trackid}}\t{{mpris:artUrl}}';
      const { stdout } = await execFileAsync(
        'playerctl',
        ['--player=spotify', 'metadata', '--format', format],
        { timeout: 2500 }
      );
      return parseSpotifyPlayerctlOutput(stdout);
    } catch {
      return {
        kind: 'disconnected',
        message: 'Spotify is not running (on Linux, make sure Spotify and playerctl are installed).'
      };
    }
  }

  public async seek(positionSec: number): Promise<boolean> {
    const clamped = Math.max(0, Number(positionSec.toFixed(2)));
    try {
      if (process.platform === 'darwin') {
        await execFileAsync(
          'osascript',
          ['-e', `if application "Spotify" is running then tell application "Spotify" to set player position to ${clamped}`],
          { timeout: 2000 }
        );
        return true;
      }
      if (process.platform === 'linux') {
        await execFileAsync('playerctl', ['--player=spotify', 'position', String(clamped)], {
          timeout: 2000
        });
        return true;
      }
      if (process.platform === 'win32') {
        await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', buildWindowsSpotifyActionScript('seek', clamped)],
          { timeout: 3000, windowsHide: true }
        );
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  public async togglePlayPause(): Promise<boolean> {
    try {
      if (process.platform === 'darwin') {
        await execFileAsync(
          'osascript',
          ['-e', 'if application "Spotify" is running then tell application "Spotify" to playpause'],
          { timeout: 2000 }
        );
        return true;
      }
      if (process.platform === 'linux') {
        await execFileAsync('playerctl', ['--player=spotify', 'play-pause'], { timeout: 2000 });
        return true;
      }
      if (process.platform === 'win32') {
        await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', buildWindowsSpotifyActionScript('playpause')],
          { timeout: 3000, windowsHide: true }
        );
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  public async nextTrack(): Promise<boolean> {
    try {
      if (process.platform === 'darwin') {
        await execFileAsync(
          'osascript',
          ['-e', 'if application "Spotify" is running then tell application "Spotify" to next track'],
          { timeout: 2000 }
        );
        return true;
      }
      if (process.platform === 'linux') {
        await execFileAsync('playerctl', ['--player=spotify', 'next'], { timeout: 2000 });
        return true;
      }
      if (process.platform === 'win32') {
        await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', buildWindowsSpotifyActionScript('next')],
          { timeout: 3000, windowsHide: true }
        );
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  public async previousTrack(): Promise<boolean> {
    try {
      if (process.platform === 'darwin') {
        await execFileAsync(
          'osascript',
          ['-e', 'if application "Spotify" is running then tell application "Spotify" to previous track'],
          { timeout: 2000 }
        );
        return true;
      }
      if (process.platform === 'linux') {
        await execFileAsync('playerctl', ['--player=spotify', 'previous'], { timeout: 2000 });
        return true;
      }
      if (process.platform === 'win32') {
        await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', buildWindowsSpotifyActionScript('previous')],
          { timeout: 3000, windowsHide: true }
        );
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }
}

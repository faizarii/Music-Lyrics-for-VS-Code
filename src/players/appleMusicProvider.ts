import { execFile } from 'child_process';
import { promisify } from 'util';
import { NowPlaying, PlayerStatus } from '../types';

const execFileAsync = promisify(execFile);

const APPLE_MUSIC_SCRIPT = `
if application "Music" is not running then
  return "NOT_RUNNING"
end if
tell application "Music"
  set pState to player state as string
  if pState is "stopped" then
    return "STOPPED"
  end if
  set tName to name of current track
  set tArtist to artist of current track
  set tAlbum to album of current track
  set tDuration to duration of current track
  set tPos to player position
  set tId to persistent ID of current track
  return pState & "\t" & tName & "\t" & tArtist & "\t" & tAlbum & "\t" & tDuration & "\t" & tPos & "\t" & tId
end tell
`;

export class AppleMusicProvider {
  public isSupported(): boolean {
    return process.platform === 'darwin';
  }

  public async fetchNowPlaying(): Promise<PlayerStatus> {
    if (!this.isSupported()) {
      return {
        kind: 'disconnected',
        message: 'Native Apple Music app detection is only available on macOS.'
      };
    }

    try {
      const { stdout } = await execFileAsync('osascript', ['-e', APPLE_MUSIC_SCRIPT], {
        timeout: 2500
      });
      const line = stdout.trim();

      if (!line || line === 'NOT_RUNNING') {
        return {
          kind: 'disconnected',
          message: 'Apple Music app is not running.'
        };
      }

      if (line === 'STOPPED') {
        return {
          kind: 'idle',
          source: 'apple-music',
          message: 'Apple Music is idle — play a song to view lyrics.'
        };
      }

      const parts = line.split('\t');
      if (parts.length < 6) {
        return {
          kind: 'idle',
          source: 'apple-music',
          message: 'Play a song in Apple Music to view lyrics.'
        };
      }

      const [state, title, artist, album, durationStr, positionStr, persistentId] = parts;
      const durationSec = Number.parseFloat(durationStr.replace(',', '.')) || 0;
      const positionSec = Number.parseFloat(positionStr.replace(',', '.')) || 0;

      const track: NowPlaying = {
        id: persistentId || `${artist.toLowerCase()}::${title.toLowerCase()}`,
        title: title.trim(),
        artist: artist.trim() || 'Unknown Artist',
        album: album.trim(),
        durationSec,
        positionSec: Math.max(0, positionSec),
        isPlaying: state.toLowerCase() === 'playing',
        source: 'apple-music',
        updatedAt: Date.now()
      };

      return { kind: 'playing', track };
    } catch {
      return {
        kind: 'disconnected',
        message: 'Could not read playback from Apple Music app.'
      };
    }
  }

  public async seek(positionSec: number): Promise<boolean> {
    if (!this.isSupported()) {
      return false;
    }
    const clamped = Math.max(0, Number(positionSec.toFixed(2)));
    try {
      await execFileAsync(
        'osascript',
        ['-e', `if application "Music" is running then tell application "Music" to set player position to ${clamped}`],
        { timeout: 2000 }
      );
      return true;
    } catch {
      return false;
    }
  }

  public async togglePlayPause(): Promise<boolean> {
    if (!this.isSupported()) {
      return false;
    }
    try {
      await execFileAsync(
        'osascript',
        ['-e', 'if application "Music" is running then tell application "Music" to playpause'],
        { timeout: 2000 }
      );
      return true;
    } catch {
      return false;
    }
  }

  public async nextTrack(): Promise<boolean> {
    if (!this.isSupported()) {
      return false;
    }
    try {
      await execFileAsync(
        'osascript',
        ['-e', 'if application "Music" is running then tell application "Music" to next track'],
        { timeout: 2000 }
      );
      return true;
    } catch {
      return false;
    }
  }

  public async previousTrack(): Promise<boolean> {
    if (!this.isSupported()) {
      return false;
    }
    try {
      await execFileAsync(
        'osascript',
        ['-e', 'if application "Music" is running then tell application "Music" to previous track'],
        { timeout: 2000 }
      );
      return true;
    } catch {
      return false;
    }
  }
}

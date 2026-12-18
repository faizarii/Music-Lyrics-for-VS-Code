import { LyricLine } from '../types';

const LRC_TIMESTAMP_RE = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_OFFSET_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCodePoint(Number.parseInt(num, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)));
}

/**
 * Parses a TTML timestamp such as "12.345", "12.34s", "01:12.345", or "00:01:12.345" into milliseconds.
 */
export function parseTtmlTime(raw: string): number | null {
  const value = raw.trim();
  if (!value) {
    return null;
  }

  if (value.endsWith('ms')) {
    const ms = Number.parseFloat(value.slice(0, -2));
    return Number.isFinite(ms) ? Math.round(ms) : null;
  }

  if (value.endsWith('s')) {
    const sec = Number.parseFloat(value.slice(0, -1));
    return Number.isFinite(sec) ? Math.round(sec * 1000) : null;
  }

  const parts = value.split(':');
  if (parts.length === 1) {
    const sec = Number.parseFloat(parts[0]);
    return Number.isFinite(sec) ? Math.round(sec * 1000) : null;
  }

  if (parts.length === 2) {
    const min = Number.parseInt(parts[0], 10);
    const sec = Number.parseFloat(parts[1]);
    if (!Number.isFinite(min) || !Number.isFinite(sec)) {
      return null;
    }
    return Math.round((min * 60 + sec) * 1000);
  }

  if (parts.length === 3) {
    const hr = Number.parseInt(parts[0], 10);
    const min = Number.parseInt(parts[1], 10);
    const sec = Number.parseFloat(parts[2]);
    if (!Number.isFinite(hr) || !Number.isFinite(min) || !Number.isFinite(sec)) {
      return null;
    }
    return Math.round((hr * 3600 + min * 60 + sec) * 1000);
  }

  return null;
}

/**
 * Parses standard LRC synced lyrics into chronologically ordered LyricLines.
 */
export function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  let offsetMs = 0;

  for (const rawLine of lrc.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    const offsetMatch = trimmed.match(LRC_OFFSET_RE);
    if (offsetMatch) {
      offsetMs = Number.parseInt(offsetMatch[1], 10) || 0;
      continue;
    }

    const timestamps: number[] = [];
    LRC_TIMESTAMP_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = LRC_TIMESTAMP_RE.exec(trimmed)) !== null) {
      const minutes = Number.parseInt(match[1], 10);
      const seconds = Number.parseInt(match[2], 10);
      const fractionRaw = match[3] ?? '0';
      const millis =
        fractionRaw.length === 1
          ? Number.parseInt(fractionRaw, 10) * 100
          : fractionRaw.length === 2
            ? Number.parseInt(fractionRaw, 10) * 10
            : Number.parseInt(fractionRaw.slice(0, 3), 10);

      const timeMs = Math.max(0, (minutes * 60 + seconds) * 1000 + millis - offsetMs);
      timestamps.push(timeMs);
    }

    if (timestamps.length === 0) {
      continue;
    }

    const text = trimmed.replace(LRC_TIMESTAMP_RE, '').trim();
    for (const timeMs of timestamps) {
      lines.push({ timeMs, text });
    }
  }

  lines.sort((a, b) => (a.timeMs ?? 0) - (b.timeMs ?? 0));

  // Collapse consecutive empty instrumental markers and drop leading empty lines
  const cleaned: LyricLine[] = [];
  for (const line of lines) {
    if (!line.text) {
      if (cleaned.length > 0 && cleaned[cleaned.length - 1].text !== '') {
        cleaned.push(line);
      }
    } else {
      cleaned.push(line);
    }
  }

  return cleaned;
}

/**
 * Parses Apple Music TTML XML (both line-synced and syllable-synced) into LyricLines.
 */
export function parseTtml(ttml: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;

  let match: RegExpExecArray | null;
  while ((match = pRegex.exec(ttml)) !== null) {
    const attrs = match[1];
    let inner = match[2];

    const beginMatch = attrs.match(/\bbegin="([^"]+)"/i);
    const endMatch = attrs.match(/\bend="([^"]+)"/i);

    const timeMs = beginMatch ? parseTtmlTime(beginMatch[1]) : null;
    const endMs = endMatch ? parseTtmlTime(endMatch[1]) ?? undefined : undefined;

    // Strip translation/romanization spans if present so lines stay crisp
    inner = inner.replace(
      /<span\b[^>]*ttm:role="x-(?:translation|roman)"[^>]*>[\s\S]*?<\/span>/gi,
      ''
    );

    // Replace <br/> with a space, then strip remaining XML tags
    const plain = decodeXmlEntities(
      inner
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<[^>]+>/g, '')
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (!plain) {
      continue;
    }

    lines.push({
      timeMs,
      endMs,
      text: plain
    });
  }

  const hasTimestamps = lines.some((l) => l.timeMs !== null);
  if (hasTimestamps) {
    lines.sort((a, b) => (a.timeMs ?? 0) - (b.timeMs ?? 0));
  }

  return lines;
}

/**
 * Splits plain (unsynced) lyrics into lines while collapsing excessive blank lines.
 */
export function parsePlainLyrics(plain: string): LyricLine[] {
  const rawLines = plain.split(/\r?\n/);
  const result: LyricLine[] = [];
  let consecutiveBlank = 0;

  for (const raw of rawLines) {
    const text = raw.trim();
    if (!text) {
      consecutiveBlank++;
      if (result.length > 0 && consecutiveBlank === 1) {
        result.push({ timeMs: null, text: '' });
      }
    } else {
      consecutiveBlank = 0;
      result.push({ timeMs: null, text });
    }
  }

  while (result.length > 0 && result[result.length - 1].text === '') {
    result.pop();
  }

  return result;
}

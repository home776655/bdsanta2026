/** LRC helpers for the Home karaoke: "[mm:ss.xx] text". */
export interface LrcLine {
  t: number;
  text: string;
}

export const HOME_LRC_STORAGE_KEY = 'bdsanta.homeLrc';

export function parseLrc(src: string): LrcLine[] {
  const out: LrcLine[] = [];
  for (const raw of src.split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d+):(\d{1,2}(?:\.\d+)?)\]/g)];
    if (tags.length === 0) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    if (!text) continue;
    for (const m of tags) out.push({ t: Number(m[1]) * 60 + Number(m[2]), text });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function formatLrcTime(t: number): string {
  const cs = Math.max(0, Math.round(t * 100));
  const mm = Math.floor(cs / 6000);
  const ss = Math.floor((cs % 6000) / 100);
  const xx = cs % 100;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(xx).padStart(2, '0')}`;
}

export function serializeLrc(lines: readonly LrcLine[]): string {
  return lines.map((l) => `[${formatLrcTime(l.t)}] ${l.text}`).join('\n') + '\n';
}

/** Lyrics file: non blank lines, trimmed (blank lines are section breaks and are dropped). */
export function parseLyrics(src: string): string[] {
  return src
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Index of the line being sung at time t (last line with line.t <= t), or -1 before the first. */
export function findLineIndex(lines: readonly LrcLine[], t: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

function baseUrl(): string {
  const raw = import.meta.env?.BASE_URL ?? '/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}
export const HOME_LRC_URL = () => `${baseUrl()}audio/music/home.lrc`;
export const HOME_LYRICS_URL = () => `${baseUrl()}audio/music/home.lyrics.txt`;
export const HOME_MP3_URL = () => `${baseUrl()}audio/music/home.mp3`;

async function fetchText(url: string): Promise<string | null> {
  try {
    const r = await fetch(url);
    const ct = (r.headers.get('content-type') ?? '').toLowerCase();
    if (!r.ok || ct.includes('text/html')) return null;
    return await r.text();
  } catch {
    return null;
  }
}

export function loadStoredLrc(): LrcLine[] {
  try {
    return parseLrc(globalThis.localStorage?.getItem(HOME_LRC_STORAGE_KEY) ?? '');
  } catch {
    return [];
  }
}

/** home.lrc file first, then the version stored on this device, else null (karaoke hidden). */
export async function loadKaraokeLines(): Promise<LrcLine[] | null> {
  const file = await fetchText(HOME_LRC_URL());
  const fromFile = file ? parseLrc(file) : [];
  if (fromFile.length > 0) return fromFile;
  const stored = loadStoredLrc();
  return stored.length > 0 ? stored : null;
}

export async function loadLyricsLines(): Promise<string[]> {
  const txt = await fetchText(HOME_LYRICS_URL());
  return txt ? parseLyrics(txt) : [];
}

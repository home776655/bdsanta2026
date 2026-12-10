import { describe, expect, it } from 'vitest';
import { findLineIndex, formatLrcTime, parseLrc, parseLyrics, serializeLrc } from './lrc';

describe('lrc', () => {
  it('formats time', () => {
    expect(formatLrcTime(0)).toBe('00:00.00');
    expect(formatLrcTime(65.456)).toBe('01:05.46');
    expect(formatLrcTime(-3)).toBe('00:00.00');
  });
  it('round trips', () => {
    const lines = [
      { t: 1.5, text: '¡Dale!' },
      { t: 70.25, text: 'Tú eres el jefe' },
    ];
    const s = serializeLrc(lines);
    expect(s).toBe('[00:01.50] ¡Dale!\n[01:10.25] Tú eres el jefe\n');
    expect(parseLrc(s)).toEqual(lines);
  });
  it('parses messy input: sorts, skips junk and empty text, multi tags', () => {
    const l = parseLrc('[ar:x]\r\n[00:10.00] b\n[00:02] a\n[00:03.5][00:20.0] c\n[00:30.00]\nfoo');
    expect(l.map((x) => x.text)).toEqual(['a', 'c', 'b', 'c']);
    expect(l[1].t).toBe(3.5);
  });
  it('parses lyrics dropping blank lines', () => {
    expect(parseLyrics('a\n\n  b \r\n\nc')).toEqual(['a', 'b', 'c']);
  });
  it('finds current line', () => {
    const l = parseLrc('[00:05.00] a\n[00:10.00] b\n[00:20.00] c');
    expect(findLineIndex(l, 0)).toBe(-1);
    expect(findLineIndex(l, 5)).toBe(0);
    expect(findLineIndex(l, 9.99)).toBe(0);
    expect(findLineIndex(l, 10)).toBe(1);
    expect(findLineIndex(l, 999)).toBe(2);
    expect(findLineIndex([], 3)).toBe(-1);
  });
});

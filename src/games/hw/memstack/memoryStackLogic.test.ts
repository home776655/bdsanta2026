import { describe, expect, it } from 'vitest';
import {
  COLS, ROWS, collides, createEmptyGrid, fallInterval, findFullRows, isDownFlick, landingY, levelForLines,
  lineScore, mergeBest, estimateLevelSeconds, holesUnder, cumulativeLines, linesInLevel, linesForLevel, MAX_LEVEL, removeRows, rotateMatrixCW, shuffledBag, spawnPiece, starsFromLevelScore, FALL_INTERVALS,
} from './memoryStackLogic';

describe('memoryStackLogic', () => {
  it('grid is 10x20', () => {
    const g = createEmptyGrid();
    expect(g.length).toBe(ROWS);
    expect(g[0].length).toBe(COLS);
  });
  it('bag has each piece once', () => {
    expect(new Set(shuffledBag()).size).toBe(7);
  });
  it('rotating 4 times returns the original', () => {
    const m = spawnPiece('STACK').matrix;
    let r = m;
    for (let i = 0; i < 4; i += 1) r = rotateMatrixCW(r);
    expect(r).toEqual(m);
  });
  it('collides on walls and floor', () => {
    const g = createEmptyGrid();
    const p = spawnPiece('FLOAT32');
    expect(collides(g, p.matrix, -1, 0)).toBe(true);
    expect(collides(g, p.matrix, COLS - 1, 0)).toBe(true);
    expect(collides(g, p.matrix, 0, ROWS - 1)).toBe(true);
    expect(collides(g, p.matrix, 0, ROWS - 2)).toBe(false);
  });
  it('landing y rests on the floor and on stacks', () => {
    const g = createEmptyGrid();
    const p = spawnPiece('FLOAT32');
    expect(landingY(g, p)).toBe(ROWS - 2);
    g[ROWS - 1][p.x] = 'HEAP';
    expect(landingY(g, p)).toBe(ROWS - 3);
  });
  it('clears full rows and drops the rest', () => {
    const g = createEmptyGrid();
    g[ROWS - 1].fill('INT8');
    g[ROWS - 2][0] = 'DMA';
    const full = findFullRows(g);
    expect(full).toEqual([ROWS - 1]);
    const n = removeRows(g, full);
    expect(n[ROWS - 1][0]).toBe('DMA');
    expect(n[ROWS - 1][1]).toBeNull();
    expect(n.length).toBe(ROWS);
  });
  it('scores scale with level', () => {
    expect(lineScore(1, 1)).toBe(100);
    expect(lineScore(4, 3)).toBe(2400);
  });
  it('speed curve strictly faster over 8 levels', () => {
    expect(FALL_INTERVALS.length).toBe(8);
    for (let l = 2; l <= 8; l += 1) expect(fallInterval(l)).toBeLessThan(fallInterval(l - 1));
  });
  it('level from lines caps at 8', () => {
    expect(levelForLines(0)).toBe(1);
    expect(levelForLines(6)).toBe(1);
    expect(levelForLines(7)).toBe(2);
    expect(levelForLines(cumulativeLines(7))).toBe(8);
    expect(linesInLevel(2, 9)).toBe(2);
    expect(linesInLevel(2, 99)).toBe(linesForLevel(2));
    expect(levelForLines(500)).toBe(8);
  });
  it('stars rise with score', () => {
    expect(starsFromLevelScore(1, 100)).toBe(1);
    expect(starsFromLevelScore(1, 1000)).toBe(2);
    expect(starsFromLevelScore(2, 4000)).toBe(3);
  });
  it('merge best keeps the max', () => {
    expect(mergeBest(undefined, 100, 1).newBest).toBe(true);
    const m = mergeBest({ score: 500, stars: 3 }, 200, 1);
    expect(m.newBest).toBe(false);
    expect(m.record).toEqual({ score: 500, stars: 3 });
  });
  it('flick detection', () => {
    expect(isDownFlick([{ t: 0, x: 0, y: 0 }, { t: 50, x: 2, y: 60 }])).toBe(true);
    expect(isDownFlick([{ t: 0, x: 0, y: 0 }, { t: 500, x: 0, y: 60 }])).toBe(false);
    expect(isDownFlick([{ t: 0, x: 0, y: 0 }, { t: 50, x: 80, y: 60 }])).toBe(false);
  });
  it('level durations for a good player: L1 60-75 s, ramp 75-120 s, never decreasing below L1', () => {
    const d = Array.from({ length: MAX_LEVEL }, (_, i) => estimateLevelSeconds(i + 1));
    expect(d[0]).toBeGreaterThanOrEqual(60);
    expect(d[0]).toBeLessThanOrEqual(75);
    for (let l = 1; l < MAX_LEVEL; l += 1) {
      expect(d[l]).toBeGreaterThanOrEqual(75);
      expect(d[l]).toBeLessThanOrEqual(120);
    }
  });
  it('holesUnder is 0 on the floor and counts gaps on uneven stacks', () => {
    const g = createEmptyGrid();
    const p = spawnPiece('FLOAT32');
    p.y = ROWS - 2;
    expect(holesUnder(g, p)).toBe(0);
    g[ROWS - 1][p.x] = 'HEAP';
    p.y = ROWS - 3;
    expect(holesUnder(g, p)).toBe(1);
  });
});

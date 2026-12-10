import { describe, expect, it } from 'vitest';
import {
  GROW_PER_PART,
  START_LEN,
  partsFor,
  buildLayout,
  clkOpen,
  createGame,
  gridFor,
  idx,
  queueTurn,
  starsFromTime,
  stepGame,
  stepIntervalMs,
  unlockedAfter,
} from './pcbDashLogic';

describe('grid', () => {
  it('fills a portrait box with near-square cells', () => {
    const { cols, rows } = gridFor(350, 440);
    expect(rows).toBeGreaterThan(cols);
    const sx = 350 / cols;
    const sy = 440 / rows;
    expect(Math.abs(sx / sy - 1)).toBeLessThan(0.08);
  });
});

describe('layout', () => {
  it('is deterministic, has 6 reachable free parts and an open CLK cell for every level/size', () => {
    for (const [c, r] of [
      [14, 18],
      [15, 20],
      [13, 17],
    ]) {
      for (let lv = 1; lv <= 5; lv += 1) {
        const a = buildLayout(lv, c, r);
        const b = buildLayout(lv, c, r);
        expect(a.parts).toEqual(b.parts);
        expect(a.parts).toHaveLength(partsFor(lv, c, r));
        a.parts.forEach((p) => expect(a.blocked[idx(a, p.x, p.y)]).toBe(0));
        expect(a.clk.x).toBe(c - 1);
        expect(a.blocked[idx(a, a.clk.x, a.clk.y)]).toBe(0);
      }
    }
  });
});

describe('snake', () => {
  const mk = () => createGame(buildLayout(1, 14, 18));
  it('starts on first turn and ignores reverse / double queue', () => {
    const s = mk();
    expect(queueTurn(s, 'left')).toBe(false);
    expect(queueTurn(s, 'up')).toBe(true);
    expect(s.status).toBe('running');
    expect(queueTurn(s, 'down')).toBe(false); // buffer full
    stepGame(s);
    expect(s.dir).toBe('up');
    expect(queueTurn(s, 'down')).toBe(false); // reverse
    expect(queueTurn(s, 'up')).toBe(false); // same
    expect(queueTurn(s, 'right')).toBe(true);
  });
  it('grows when it eats a part', () => {
    const s = mk();
    s.layout.blocked.fill(0);
    const p = s.layout.parts[0];
    s.status = 'running';
    s.cells = [{ x: p.x - 1, y: p.y }, { x: p.x - 2, y: p.y }, { x: p.x - 3, y: p.y }];
    s.dir = 'right';
    expect(stepGame(s)).toBe('eat');
    expect(s.collected).toBe(1);
    const len = s.cells.length;
    for (let i = 0; i < GROW_PER_PART; i += 1) {
      s.status = 'running';
      stepGame(s);
    }
    expect(s.cells.length).toBe(len + GROW_PER_PART);
  });
  it('faults on edge, self and closed gate', () => {
    const s = mk();
    s.status = 'running';
    s.cells = [{ x: 0, y: 5 }, { x: 1, y: 5 }];
    s.dir = 'left';
    expect(stepGame(s)).toBe('fault');
    expect(s.cause).toBe('edge');
    const t = mk();
    t.status = 'running';
    t.cells = [
      { x: 5, y: 5 }, { x: 6, y: 5 }, { x: 6, y: 6 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 5 }, { x: 3, y: 5 },
    ];
    t.dir = 'left';
    expect(stepGame(t)).toBe('fault');
    expect(t.cause).toBe('self');
    const g = mk();
    g.status = 'running';
    g.cells = [{ x: g.layout.clk.x - 1, y: g.layout.clk.y }, { x: g.layout.clk.x - 2, y: g.layout.clk.y }];
    g.dir = 'right';
    expect(stepGame(g)).toBe('fault');
    expect(g.cause).toBe('gate');
  });
  it('wins only through an open CLK_OUT', () => {
    const g = mk();
    g.status = 'running';
    g.collected = g.layout.parts.length;
    expect(clkOpen(g)).toBe(true);
    g.cells = [{ x: g.layout.clk.x - 1, y: g.layout.clk.y }, { x: g.layout.clk.x - 2, y: g.layout.clk.y }];
    g.dir = 'right';
    expect(stepGame(g)).toBe('win');
    expect(g.status).toBe('won');
  });
  it('tail cell is free when not growing', () => {
    const g = mk();
    g.status = 'running';
    g.cells = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 5 }];
    g.dir = 'left';
    expect(stepGame(g)).toBe('move');
  });
  it('has START_LEN', () => expect(mk().cells).toHaveLength(START_LEN));
});

describe('speed, stars, unlock', () => {
  it('speeds up with length and boost', () => {
    expect(stepIntervalMs(20, 1, false)).toBeLessThan(stepIntervalMs(5, 1, false));
    expect(stepIntervalMs(5, 1, true)).toBeLessThan(stepIntervalMs(5, 1, false));
    expect(stepIntervalMs(60, 5, false)).toBeGreaterThanOrEqual(128);
  });
  it('stars and unlock', () => {
    expect(starsFromTime(1, 50)).toBe(3);
    expect(starsFromTime(1, 80)).toBe(2);
    expect(starsFromTime(1, 199)).toBe(1);
    expect(unlockedAfter(1, 1)).toBe(2);
    expect(unlockedAfter(4, 2)).toBe(4);
    expect(unlockedAfter(5, 5)).toBe(5);
  });
});

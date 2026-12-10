/* Bot for PCB Dash: plays a layout with BFS to the nearest lit part, to estimate the run time of a good player. */
import type { Cell, Dir } from './pcbDashLogic';
import { ACTIVE_PARTS, DIR_VEC, buildLayout, createGame, idx, queueTurn, stepGame, stepIntervalMs } from './pcbDashLogic';

export interface SimResult {
  won: boolean;
  steps: number;
  seconds: number;
}

/** Human factor: a good player loses time on turns, detours and reaction (1.0 = perfect bot). */
export function simulate(level: number, cols: number, rows: number, humanFactor = 1.2, maxSteps = 4000): SimResult {
  const g = createGame(buildLayout(level, cols, rows));
  const l = g.layout;
  let ms = 0;
  const dirs = Object.keys(DIR_VEC) as Dir[];
  const bfs = (goal: Cell): Dir | null => {
    const head = g.cells[0];
    const n = g.cells.length;
    const bodyAt = new Map<number, number>(); // cell -> index in the snake (0 = head)
    g.cells.forEach((c, i) => bodyAt.set(idx(l, c.x, c.y), i));
    const dist = new Map<number, number>([[idx(l, head.x, head.y), 0]]);
    const first = new Map<number, Dir>();
    const q: Cell[] = [head];
    const gk = idx(l, goal.x, goal.y);
    const clkK = idx(l, l.clk.x, l.clk.y);
    while (q.length) {
      const c = q.shift() as Cell;
      const ck = idx(l, c.x, c.y);
      if (ck === gk) return first.get(ck) ?? null;
      const dc = dist.get(ck) as number;
      for (const d of dirs) {
        const nx = c.x + DIR_VEC[d].x;
        const ny = c.y + DIR_VEC[d].y;
        if (nx < 0 || ny < 0 || nx >= l.cols || ny >= l.rows) continue;
        const k = idx(l, nx, ny);
        if (dist.has(k)) continue;
        if (k === clkK ? k !== gk : l.blocked[k]) continue;
        const bi = bodyAt.get(k);
        if (bi !== undefined && n - bi > dc + 1) continue; // still occupied when we arrive
        if (c === head && DIR_VEC[d].x === -DIR_VEC[g.dir].x && DIR_VEC[d].y === -DIR_VEC[g.dir].y) continue;
        dist.set(k, dc + 1);
        first.set(k, c === head ? d : (first.get(ck) as Dir));
        q.push({ x: nx, y: ny });
      }
    }
    return null;
  };
  // note: prev stores the FIRST direction of the path, so the walk above ends at it directly.
  let steps = 0;
  while (g.status !== 'won' && steps < maxSteps) {
    let goal: Cell = l.clk;
    if (g.collected < l.parts.length) {
      let best = 1e9;
      l.parts.forEach((p, i) => {
        if (g.taken[i] || i >= g.collected + ACTIVE_PARTS) return;
        const d = Math.abs(p.x - g.cells[0].x) + Math.abs(p.y - g.cells[0].y);
        if (d < best) {
          best = d;
          goal = p;
        }
      });
    }
    const d = bfs(goal);
    const opp = (x: Dir): Dir => (x === 'up' ? 'down' : x === 'down' ? 'up' : x === 'left' ? 'right' : 'left');
    const room = (x: Dir): number => {
      const h0 = g.cells[0];
      const sx = h0.x + DIR_VEC[x].x;
      const sy = h0.y + DIR_VEC[x].y;
      if (sx < 0 || sy < 0 || sx >= l.cols || sy >= l.rows || l.blocked[idx(l, sx, sy)]) return -1;
      const body = new Set(g.cells.slice(0, -1).map((c) => idx(l, c.x, c.y)));
      if (body.has(idx(l, sx, sy))) return -1;
      const seen = new Set<number>([idx(l, sx, sy)]);
      const st: Cell[] = [{ x: sx, y: sy }];
      while (st.length) {
        const c = st.pop() as Cell;
        for (const e of dirs) {
          const nx = c.x + DIR_VEC[e].x;
          const ny = c.y + DIR_VEC[e].y;
          if (nx < 0 || ny < 0 || nx >= l.cols || ny >= l.rows) continue;
          const k = idx(l, nx, ny);
          if (seen.has(k) || l.blocked[k] || body.has(k)) continue;
          seen.add(k);
          st.push({ x: nx, y: ny });
        }
      }
      return seen.size;
    };
    let dd = d;
    if (!dd || room(dd) < g.cells.length + 3) {
      const alt = dirs.filter((x) => x !== opp(g.dir)).sort((a, b) => room(b) - room(a))[0];
      if (!dd || room(alt) > room(dd)) dd = alt;
    }
    if (dd && room(dd) < 0) dd = null;
    if (!dd) {
      // no route: take any move that does not die now
      const head = g.cells[0];
      dd = dirs.find((x) => {
        const nx = head.x + DIR_VEC[x].x;
        const ny = head.y + DIR_VEC[x].y;
        return (
          x !== (g.dir === 'up' ? 'down' : g.dir === 'down' ? 'up' : g.dir === 'left' ? 'right' : 'left') &&
          nx >= 0 && ny >= 0 && nx < l.cols && ny < l.rows && !l.blocked[idx(l, nx, ny)] &&
          !g.cells.slice(0, -1).some((c) => c.x === nx && c.y === ny)
        );
      }) ?? null;
    }
    if (!dd) return { won: false, steps, seconds: (ms * humanFactor) / 1000 };
    g.queued = null;
    if (g.status === 'ready') queueTurn(g, dd);
    else g.queued = dd === g.dir ? null : dd;
    ms += stepIntervalMs(g.cells.length, level, false);
    stepGame(g);
    steps += 1;
    if (g.status === 'fault') return { won: false, steps, seconds: (ms * humanFactor) / 1000 };
  }
  return { won: g.status === 'won', steps, seconds: (ms * humanFactor) / 1000 };
}

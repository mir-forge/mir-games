/**
 * 扫雷规则层（纯函数，不碰 DOM / 定时器；计时由组件负责）。
 *
 * 三档难度：初级 9x9-10 / 中级 16x16-40 / 高级 16x30-99。
 *
 * 状态形状：
 *   {
 *     level: 'beginner' | 'intermediate' | 'expert',
 *     rows, cols, mines,
 *     cells: [{ mine, revealed, flagged, adjacent }, ...]   // 行优先一维数组
 *     placed: boolean,      // 地雷是否已经布下（首点之后才布）
 *     over: boolean, won: boolean, exploded: number | null,
 *     revealedCount, flagCount
 *   }
 *
 * 关键规则：
 *  - **首点不炸**：地雷在第一次点开格子时才布置，且该格与它周围 8 格都不放雷
 *    （所以首点一定是 0 区，会展开一片）；
 *  - 0 区连通展开：BFS 揭开所有相邻的 0，以及它们边界上的数字格；
 *  - 胜利：所有非雷格子都被揭开。
 */

import { randInt } from './rng.js';

export const MINESWEEPER_LEVELS = Object.freeze({
  beginner: Object.freeze({ id: 'beginner', label: '初级', rows: 9, cols: 9, mines: 10 }),
  intermediate: Object.freeze({ id: 'intermediate', label: '中级', rows: 16, cols: 16, mines: 40 }),
  expert: Object.freeze({ id: 'expert', label: '高级', rows: 16, cols: 30, mines: 99 })
});

export const MINESWEEPER_LEVEL_IDS = Object.freeze(['beginner', 'intermediate', 'expert']);

export function isMinesweeperLevel(level) {
  return Object.prototype.hasOwnProperty.call(MINESWEEPER_LEVELS, level);
}

export function levelConfig(level) {
  const cfg = MINESWEEPER_LEVELS[level];
  if (!cfg) throw new Error(`未知的扫雷难度：${level}`);
  return cfg;
}

export function createMinesweeperState(level = 'beginner') {
  const cfg = levelConfig(level);
  const cells = Array.from({ length: cfg.rows * cfg.cols }, () => ({
    mine: false,
    revealed: false,
    flagged: false,
    adjacent: 0
  }));
  return {
    level: cfg.id,
    rows: cfg.rows,
    cols: cfg.cols,
    mines: cfg.mines,
    cells,
    placed: false,
    over: false,
    won: false,
    exploded: null,
    revealedCount: 0,
    flagCount: 0
  };
}

/** 8 邻域下标（不越界）。 */
export function neighbors(index, rows, cols) {
  const x = index % cols;
  const y = Math.floor(index / cols);
  const out = [];
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      out.push(ny * cols + nx);
    }
  }
  return out;
}

/**
 * 首点安全布雷：把 `mines` 颗雷随机放到「safeIndex 及其 8 邻域」之外的格子里。
 * 如果雷数太多放不下（极端配置），退化成只保证 safeIndex 本身安全。
 * 返回新 state（placed=true，adjacent 已算好）。
 */
export function placeMines(state, safeIndex, rng = Math.random) {
  const { rows, cols, mines } = state;
  const total = rows * cols;
  const safe = new Set([safeIndex, ...neighbors(safeIndex, rows, cols)]);
  let candidates = [];
  for (let i = 0; i < total; i += 1) if (!safe.has(i)) candidates.push(i);
  if (candidates.length < mines) {
    candidates = [];
    for (let i = 0; i < total; i += 1) if (i !== safeIndex) candidates.push(i);
  }
  const shuffled = candidates.slice();
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = randInt(rng, i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const mineSet = new Set(shuffled.slice(0, Math.min(mines, shuffled.length)));
  const cells = state.cells.map((cell, i) => ({
    mine: mineSet.has(i),
    revealed: false,
    flagged: cell.flagged,
    adjacent: 0
  }));
  for (let i = 0; i < total; i += 1) {
    if (cells[i].mine) continue;
    let count = 0;
    for (const n of neighbors(i, rows, cols)) if (cells[n].mine) count += 1;
    cells[i].adjacent = count;
  }
  return { ...state, cells, placed: true };
}

/**
 * 连通展开（纯函数）：从 startIndex 开始 BFS 揭开 0 区以及边界上的数字格。
 * 返回 { cells, revealed: 本次新揭开的格数 }（不改原 cells）。
 */
export function floodReveal(cells, rows, cols, startIndex) {
  const next = cells.map((c) => ({ ...c }));
  const queue = [startIndex];
  const seen = new Set([startIndex]);
  let revealed = 0;

  while (queue.length) {
    const i = queue.shift();
    const cell = next[i];
    if (cell.revealed || cell.flagged) continue;
    cell.revealed = true;
    revealed += 1;
    if (cell.adjacent === 0 && !cell.mine) {
      for (const n of neighbors(i, rows, cols)) {
        if (seen.has(n)) continue;
        seen.add(n);
        const nb = next[n];
        if (!nb.revealed && !nb.flagged && !nb.mine) queue.push(n);
      }
    }
  }
  return { cells: next, revealed };
}

/**
 * 点开一格。
 *  - 已揭开 / 已插旗 / 已结束 → 原样返回；
 *  - 第一次点开时先布雷（保证首点不炸）；
 *  - 踩雷 → over=true, exploded=index；
 *  - 否则连通展开，并在揭开全部非雷格时判胜。
 */
export function revealCell(state, index, { rng = Math.random } = {}) {
  if (state.over) return state;
  if (!Number.isInteger(index) || index < 0 || index >= state.cells.length) return state;
  const cell = state.cells[index];
  if (cell.revealed || cell.flagged) return state;

  let base = state;
  if (!state.placed) {
    base = placeMines(state, index, rng);
    if (base.cells[index].mine) {
      // 理论上不会发生（safeIndex 被排除），留作兜底
      const cells = base.cells.map((c, i) => ({ ...c, revealed: c.revealed || c.mine || i === index }));
      return { ...base, cells, over: true, won: false, exploded: index };
    }
  }

  const target = base.cells[index];
  if (target.mine) {
    const cells = base.cells.map((c, i) => (i === index ? { ...c, revealed: true } : { ...c }));
    return { ...base, cells, over: true, won: false, exploded: index };
  }

  const { cells: flooded, revealed } = floodReveal(base.cells, base.rows, base.cols, index);
  const revealedCount = base.revealedCount + revealed;
  const safeTotal = base.rows * base.cols - base.mines;
  const won = revealedCount >= safeTotal;
  return {
    ...base,
    cells: flooded,
    revealedCount,
    won,
    over: won
  };
}

/** 右键插旗 / 取消插旗。已揭开的格子不能插旗。 */
export function toggleFlag(state, index) {
  if (state.over) return state;
  if (!Number.isInteger(index) || index < 0 || index >= state.cells.length) return state;
  const cell = state.cells[index];
  if (cell.revealed) return state;
  const cells = state.cells.map((c, i) => (i === index ? { ...c, flagged: !c.flagged } : c));
  const flagCount = cells.reduce((acc, c) => acc + (c.flagged ? 1 : 0), 0);
  return { ...state, cells, flagCount };
}

/**
 * 快捷开格（chord）：在一个已揭开的数字格上同时点击，如果它周围的旗子数
 * 正好等于该数字，就揭开其余未插旗的邻格。踩到雷同样算失败。
 */
export function chordReveal(state, index, { rng = Math.random } = {}) {
  if (state.over) return state;
  const cell = state.cells[index];
  if (!cell || !cell.revealed || cell.adjacent <= 0) return state;
  const nb = neighbors(index, state.rows, state.cols);
  const flagged = nb.filter((n) => state.cells[n].flagged).length;
  if (flagged !== cell.adjacent) return state;

  let next = state;
  for (const n of nb) {
    const c = next.cells[n];
    if (c.revealed || c.flagged) continue;
    if (c.mine) {
      const cells = next.cells.map((cc, i) => (i === n ? { ...cc, revealed: true } : { ...cc }));
      return { ...next, cells, over: true, won: false, exploded: n };
    }
    next = revealCell(next, n, { rng });
    if (next.over) return next;
  }
  return next;
}

/** 剩余雷数估计（总雷数 - 已插旗数，可能为负，渲染层自行 max(0)）。 */
export function remainingMines(state) {
  return state.mines - state.flagCount;
}

export function isWon(state) {
  return Boolean(state.won);
}

export function isLost(state) {
  return Boolean(state.over && !state.won);
}

/** 失败时把所有雷露出来（渲染用，不改 state）。 */
export function revealAllMines(cells) {
  return cells.map((c) => (c.mine ? { ...c, revealed: true } : { ...c }));
}

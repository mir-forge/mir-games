/**
 * 2048 规则层（纯函数，不碰 DOM / Canvas / 定时器）。
 *
 * 状态形状：
 *   {
 *     size: 4,                       // 4x4
 *     board: number[4][4],           // 0 表示空格
 *     score, moves,
 *     reached2048: boolean,          // 是否已经合成过 2048（提示一次即可）
 *     over: boolean,                 // 无路可走
 *     history: [{ board, score, moves, reached2048 }, ...]   // undo 栈（最多 20 步）
 *   }
 *
 * 合并规则（经典 2048）：一行内的合并**从左到右只发生一次** ——
 *   [2,2,2,2] → [4,4,0,0]（不是 [8,0,0,0]）
 *   [4,4,8,8] → [8,16,0,0]
 *   [2,2,4,0] → [4,4,0,0]（新合成的 4 不会在这一步继续和后面的 4 合并）
 * 所有导出函数都返回新对象，不修改传入的 state。
 */

import { randInt } from './rng.js';

export const G2048_SIZE = 4;
export const G2048_WIN_TILE = 2048;
export const G2048_HISTORY_LIMIT = 20;

export const G2048_DIRS = Object.freeze(['left', 'right', 'up', 'down']);

export function emptyBoard(size = G2048_SIZE) {
  return Array.from({ length: size }, () => new Array(size).fill(0));
}

export function cloneBoard(board) {
  return board.map((row) => row.slice());
}

export function isG2048Dir(dir) {
  return G2048_DIRS.includes(dir);
}

/**
 * 单行向左滑动 + 合并（纯函数）。
 * 返回 { line: 等长新数组, gained: 本次得分, merges: 合并次数 }。
 */
export function slideLine(line) {
  const n = line.filter((v) => v !== 0);
  const out = [];
  let gained = 0;
  let merges = 0;
  let i = 0;
  while (i < n.length) {
    if (i + 1 < n.length && n[i] === n[i + 1]) {
      const merged = n[i] * 2;
      out.push(merged);
      gained += merged;
      merges += 1;
      i += 2; // 合并后的新方块本步不再参与合并
    } else {
      out.push(n[i]);
      i += 1;
    }
  }
  while (out.length < line.length) out.push(0);
  return { line: out, gained, merges };
}

function rowsOf(board) {
  return board.map((row) => row.slice());
}

function columnsOf(board) {
  const size = board.length;
  const cols = [];
  for (let x = 0; x < size; x += 1) {
    const col = [];
    for (let y = 0; y < size; y += 1) col.push(board[y][x]);
    cols.push(col);
  }
  return cols;
}

function fromColumns(cols) {
  const size = cols.length;
  const board = emptyBoard(size);
  for (let x = 0; x < size; x += 1) {
    for (let y = 0; y < size; y += 1) board[y][x] = cols[x][y];
  }
  return board;
}

function boardsEqual(a, b) {
  for (let y = 0; y < a.length; y += 1) {
    for (let x = 0; x < a[y].length; x += 1) {
      if (a[y][x] !== b[y][x]) return false;
    }
  }
  return true;
}

/**
 * 整盘朝一个方向移动（不生成新方块）。
 * 返回 { board, gained, moved, merges }。
 */
export function moveBoard(board, dir) {
  if (!isG2048Dir(dir)) throw new Error(`未知的方向：${dir}`);
  const size = board.length;
  let next = emptyBoard(size);
  let gained = 0;
  let merges = 0;

  if (dir === 'left' || dir === 'right') {
    const rows = rowsOf(board);
    for (let y = 0; y < size; y += 1) {
      const src = dir === 'left' ? rows[y] : rows[y].slice().reverse();
      const res = slideLine(src);
      gained += res.gained;
      merges += res.merges;
      next[y] = dir === 'left' ? res.line : res.line.slice().reverse();
    }
  } else {
    const cols = columnsOf(board);
    for (let x = 0; x < size; x += 1) {
      const src = dir === 'up' ? cols[x] : cols[x].slice().reverse();
      const res = slideLine(src);
      gained += res.gained;
      merges += res.merges;
      cols[x] = dir === 'up' ? res.line : res.line.slice().reverse();
    }
    next = fromColumns(cols);
  }

  return { board: next, gained, moved: !boardsEqual(board, next), merges };
}

export function emptyCells(board) {
  const cells = [];
  for (let y = 0; y < board.length; y += 1) {
    for (let x = 0; x < board[y].length; x += 1) {
      if (board[y][x] === 0) cells.push({ x, y });
    }
  }
  return cells;
}

export function maxTile(board) {
  let max = 0;
  for (const row of board) {
    for (const v of row) if (v > max) max = v;
  }
  return max;
}

/** 是否还有合法走法（有空格，或存在相邻同值）。 */
export function hasMoves(board) {
  const size = board.length;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const v = board[y][x];
      if (v === 0) return true;
      if (x + 1 < size && board[y][x + 1] === v) return true;
      if (y + 1 < size && board[y + 1][x] === v) return true;
    }
  }
  return false;
}

/**
 * 随机挑一个空格生成新方块：90% 是 2，10% 是 4。
 * 返回 { board, spawned: { x, y, value } | null }（不改原 board）。
 */
export function spawnTile(board, rng = Math.random) {
  const free = emptyCells(board);
  if (!free.length) return { board: cloneBoard(board), spawned: null };
  const pos = free[randInt(rng, free.length)];
  const value = rng() < 0.9 ? 2 : 4;
  const next = cloneBoard(board);
  next[pos.y][pos.x] = value;
  return { board: next, spawned: { x: pos.x, y: pos.y, value } };
}

export function createG2048State({ size = G2048_SIZE, rng = Math.random } = {}) {
  let board = emptyBoard(size);
  board = spawnTile(board, rng).board;
  board = spawnTile(board, rng).board;
  return {
    size,
    board,
    score: 0,
    moves: 0,
    reached2048: maxTile(board) >= G2048_WIN_TILE,
    over: false,
    history: []
  };
}

/**
 * 执行一次移动：滑动 → 合并计分 → 在空格里生成新方块 → 判断是否无路可走。
 * 如果这个方向走不动（棋盘不变），直接返回原 state（不生成新方块、不计步数）。
 */
export function applyMove(state, dir, { rng = Math.random } = {}) {
  if (state.over) return state;
  if (!isG2048Dir(dir)) return state;
  const res = moveBoard(state.board, dir);
  if (!res.moved) {
    // 棋盘走不动：如果本来就已经无路可走，顺手把 over 标上
    return hasMoves(state.board) ? state : { ...state, over: true };
  }

  const snapshot = {
    board: cloneBoard(state.board),
    score: state.score,
    moves: state.moves,
    reached2048: state.reached2048
  };
  const spawned = spawnTile(res.board, rng);
  const board = spawned.board;
  const history = [...state.history, snapshot].slice(-G2048_HISTORY_LIMIT);
  const reached2048 = state.reached2048 || maxTile(board) >= G2048_WIN_TILE;

  return {
    ...state,
    board,
    score: state.score + res.gained,
    moves: state.moves + 1,
    reached2048,
    over: !hasMoves(board),
    history
  };
}

/** 撤销一步（回到上一步移动前的棋盘 / 分数）。没有历史就原样返回。 */
export function undoMove(state) {
  if (!state.history.length) return state;
  const snapshot = state.history[state.history.length - 1];
  return {
    ...state,
    board: cloneBoard(snapshot.board),
    score: snapshot.score,
    moves: snapshot.moves,
    reached2048: snapshot.reached2048,
    over: false,
    history: state.history.slice(0, -1)
  };
}

export function canUndo(state) {
  return Boolean(state.history && state.history.length);
}

/** 方块数值 → 配色档位（渲染层用）。 */
export function tileTier(value) {
  if (!value) return 0;
  let tier = 0;
  let v = value;
  while (v > 2 && tier < 11) {
    v /= 2;
    tier += 1;
  }
  return tier;
}

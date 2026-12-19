/**
 * 俄罗斯方块规则层（纯函数，不碰 DOM / Canvas / 定时器）。
 *
 * 状态形状：
 *   {
 *     cols: 10, rows: 20,
 *     board: (string|null)[rows][cols]     // 已落定的方块（存类型字母，便于上色）
 *     bag: string[]                        // 7-bag 随机袋
 *     current: { type, rot, x, y } | null
 *     next: string | null                  // 下一块预览
 *     score, lines, level, pieces,
 *     alive,
 *     lastClear: number                    // 上一次落子消掉的行数（渲染层做提示）
 *   }
 *
 * 7 种方块（I/O/T/S/Z/J/L）的 4 个旋转态由 `buildShapes()` 用同一个旋转公式
 * `(x, y) -> (box-1-y, x)` 自动算出，避免手写 28 组坐标抄错。
 */

export const TETRIS_COLS = 10;
export const TETRIS_ROWS = 20;
export const TETRIS_TYPES = Object.freeze(['I', 'O', 'T', 'S', 'Z', 'J', 'L']);

/** 每种方块的基准坐标（旋转态 0）与外接正方形边长。 */
const BASE_SHAPES = {
  I: { box: 4, cells: [[0, 1], [1, 1], [2, 1], [3, 1]] },
  O: { box: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  T: { box: 3, cells: [[1, 0], [0, 1], [1, 1], [2, 1]] },
  S: { box: 3, cells: [[1, 0], [2, 0], [0, 1], [1, 1]] },
  Z: { box: 3, cells: [[0, 0], [1, 0], [1, 1], [2, 1]] },
  J: { box: 3, cells: [[0, 0], [0, 1], [1, 1], [2, 1]] },
  L: { box: 3, cells: [[2, 0], [0, 1], [1, 1], [2, 1]] }
};

function rotateCells(cells, box) {
  return cells.map(([x, y]) => [box - 1 - y, x]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

/** { I: [rot0, rot1, rot2, rot3], ... }，每态 4 个 [x, y]。 */
export const SHAPES = (() => {
  const out = {};
  for (const type of TETRIS_TYPES) {
    const { box, cells } = BASE_SHAPES[type];
    const rots = [];
    let cur = cells.map(([x, y]) => [x, y]);
    for (let r = 0; r < 4; r += 1) {
      rots.push(cur.map(([x, y]) => [x, y]));
      cur = rotateCells(cur, box);
    }
    out[type] = rots;
  }
  return out;
})();

/** 旋转踢墙候选偏移（先原地，再左右各 1、2 格；最后尝试上抬 1 格）。 */
export const KICK_OFFSETS = Object.freeze([
  [0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [-1, -1], [1, -1]
]);

export const LINE_SCORES = Object.freeze({ 0: 0, 1: 100, 2: 300, 3: 500, 4: 800 });

export function emptyBoard(rows = TETRIS_ROWS, cols = TETRIS_COLS) {
  return Array.from({ length: rows }, () => new Array(cols).fill(null));
}

/** 第 level 级的下落间隔（毫秒）：每级 ×0.86，下限 80ms。 */
export function tetrisDropInterval(level = 1) {
  const lv = Math.max(1, Number(level) || 1);
  return Math.max(80, Math.round(800 * 0.86 ** (lv - 1)));
}

/** 方块在棋盘上的绝对格子坐标。 */
export function pieceCells(piece) {
  if (!piece) return [];
  const rots = SHAPES[piece.type];
  if (!rots) return [];
  const cells = rots[((piece.rot % 4) + 4) % 4] || rots[0];
  return cells.map(([x, y]) => ({ x: piece.x + x, y: piece.y + y, type: piece.type }));
}

/** 出生时把方块顶到棋盘最上方（y 取负最小 y 值，保证可见）。 */
export function spawnPiece(type) {
  const cells = SHAPES[type][0];
  const minY = Math.min(...cells.map(([, y]) => y));
  const width = Math.max(...cells.map(([x]) => x)) + 1;
  const x = Math.floor((TETRIS_COLS - width) / 2);
  return { type, rot: 0, x, y: minY > 0 ? -minY : 0 };
}

export function collides(board, piece, rows = TETRIS_ROWS, cols = TETRIS_COLS) {
  for (const c of pieceCells(piece)) {
    if (c.x < 0 || c.x >= cols) return true;
    if (c.y >= rows) return true;
    if (c.y < 0) continue; // 棋盘上方（出生瞬间）不算碰撞
    const row = board[c.y];
    if (row && row[c.x]) return true;
  }
  return false;
}

/** 从袋子里抽一块；袋子空了就重新洗一副 7-bag。 */
export function drawFromBag(bag, rng = Math.random) {
  if (!Array.isArray(bag) || bag.length === 0) {
    const fresh = [...TETRIS_TYPES];
    for (let i = fresh.length - 1; i > 0; i -= 1) {
      const j = Math.min(i, Math.floor(Math.max(0, Math.min(0.999999, rng())) * (i + 1)));
      [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
    }
    const [head, ...rest] = fresh;
    return { type: head, bag: rest };
  }
  const [head, ...rest] = bag;
  return { type: head, bag: rest };
}

export function createTetrisState({ rng = Math.random } = {}) {
  let bag = [];
  const first = drawFromBag(bag, rng);
  bag = first.bag;
  const second = drawFromBag(bag, rng);
  bag = second.bag;
  return {
    cols: TETRIS_COLS,
    rows: TETRIS_ROWS,
    board: emptyBoard(TETRIS_ROWS, TETRIS_COLS),
    bag,
    current: spawnPiece(first.type),
    next: second.type,
    score: 0,
    lines: 0,
    level: 1,
    pieces: 0,
    alive: true,
    lastClear: 0
  };
}

export function canPlace(state, piece) {
  return !collides(state.board, piece, state.rows, state.cols);
}

/** 左右平移。 */
export function moveHorizontal(state, dx) {
  if (!state.alive || !state.current) return state;
  const moved = { ...state.current, x: state.current.x + dx };
  if (!canPlace(state, moved)) return state;
  return { ...state, current: moved };
}

/** 顺时针（dir=1）/ 逆时针（dir=-1）旋转，带简化踢墙。 */
export function rotateCurrent(state, dir = 1) {
  if (!state.alive || !state.current) return { state, rotated: false, kickX: 0, kickY: 0 };
  const step = dir < 0 ? -1 : 1;
  const nextRot = ((state.current.rot + step) % 4 + 4) % 4;
  for (const [kx, ky] of KICK_OFFSETS) {
    const candidate = { ...state.current, rot: nextRot, x: state.current.x + kx, y: state.current.y + ky };
    if (canPlace(state, candidate)) {
      return { state: { ...state, current: candidate }, rotated: true, kickX: kx, kickY: ky };
    }
  }
  return { state, rotated: false, kickX: 0, kickY: 0 };
}

/** 消行：返回 { board, cleared }（board 为新数组，不修改入参）。 */
export function clearLines(board) {
  const kept = [];
  let cleared = 0;
  for (const row of board) {
    const full = row.every((cell) => Boolean(cell));
    if (full) cleared += 1;
    else kept.push(row);
  }
  while (kept.length < board.length) kept.unshift(new Array(board[0].length).fill(null));
  return { board: kept, cleared };
}

/** 把当前方块落定：写盘 → 消行 → 计分 → 生成下一块。 */
function lockAndSpawn(state, rng = Math.random) {
  const board = state.board.map((row) => [...row]);
  let toppedOut = false;
  for (const c of pieceCells(state.current)) {
    if (c.y < 0) {
      toppedOut = true;
      continue;
    }
    if (board[c.y]) board[c.y][c.x] = state.current.type;
  }
  if (toppedOut) {
    return { ...state, current: null, alive: false, lastClear: 0 };
  }

  const { board: clearedBoard, cleared } = clearLines(board);
  const lines = state.lines + cleared;
  const level = Math.floor(lines / 10) + 1;
  const gain = (LINE_SCORES[Math.min(4, cleared)] || 0) * state.level;

  // 1) 本轮的下一块出场：优先用已经预览过的 next，缺失时从袋里抽。
  let bag = Array.isArray(state.bag) ? state.bag : [];
  let upcoming = state.next;
  if (!upcoming) {
    const drawn = drawFromBag(bag, rng);
    upcoming = drawn.type;
    bag = drawn.bag;
  }
  const current = spawnPiece(upcoming);
  const spawned = { ...state, board: clearedBoard, lines, level };
  if (collides(spawned.board, current, spawned.rows, spawned.cols)) {
    return { ...spawned, current: null, alive: false, lastClear: cleared };
  }

  // 2) 抽下一块做预览
  const drawnNext = drawFromBag(bag, rng);
  return {
    ...spawned,
    current,
    next: drawnNext.type,
    bag: drawnNext.bag,
    score: state.score + gain,
    pieces: state.pieces + 1,
    lastClear: cleared
  };
}

/** 重力下落一格；落不动就锁块并生成下一块。 */
export function stepTetris(state, { rng = Math.random } = {}) {
  if (!state.alive || !state.current) return state;
  const down = { ...state.current, y: state.current.y + 1 };
  if (canPlace(state, down)) {
    return { ...state, current: down, lastClear: 0 };
  }
  return lockAndSpawn(state, rng);
}

/** 软降（每次 +1 分）。 */
export function softDrop(state, { rng = Math.random } = {}) {
  if (!state.alive || !state.current) return state;
  const down = { ...state.current, y: state.current.y + 1 };
  if (canPlace(state, down)) {
    return { ...state, current: down, score: state.score + 1, lastClear: 0 };
  }
  return lockAndSpawn(state, rng);
}

/** 当前方块落到底会停在哪一格（ghost）。 */
export function dropDistance(state) {
  if (!state.alive || !state.current) return 0;
  let d = 0;
  while (true) {
    const candidate = { ...state.current, y: state.current.y + d + 1 };
    if (!canPlace(state, candidate)) break;
    d += 1;
    if (d > state.rows + 4) break;
  }
  return d;
}

export function ghostPiece(state) {
  if (!state.alive || !state.current) return null;
  return { ...state.current, y: state.current.y + dropDistance(state) };
}

/** 硬降（每格 +2 分），立刻锁块。 */
export function hardDrop(state, { rng = Math.random } = {}) {
  if (!state.alive || !state.current) return state;
  const d = dropDistance(state);
  const landed = { ...state, current: { ...state.current, y: state.current.y + d }, score: state.score + d * 2 };
  return lockAndSpawn(landed, rng);
}

/** 棋盘堆高（最上面一行有方块的行号；空盘返回 rows）。渲染层可以据此做压力提示。 */
export function stackHeight(state) {
  for (let y = 0; y < state.rows; y += 1) {
    if (state.board[y].some((c) => Boolean(c))) return state.rows - y;
  }
  return 0;
}

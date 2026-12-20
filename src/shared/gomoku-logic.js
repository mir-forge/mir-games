/**
 * 五子棋规则层（纯函数，不碰 DOM / Canvas；AI 是内置启发式评分，零外部依赖）。
 *
 * 15×15 棋盘，一维数组存 225 个格子：0 空 / 1 黑 / 2 白。
 * 不实现禁手（黑棋长连、三三、四四都算赢）——需求明确「胜负与禁手不要求」。
 *
 * 状态形状：
 *   {
 *     size: 15,
 *     board: number[225],
 *     turn: 1 | 2,
 *     winner: 0 | 1 | 2,      // 0 = 尚未分出胜负
 *     winLine: number[] | null,
 *     over: boolean,
 *     draw: boolean,
 *     lastMove: number | null,
 *     moves: number[],
 *     mode: 'ai' | 'pvp',
 *     aiSide: 1 | 2           // 人机模式下 AI 执子
 *   }
 */

export const GOMOKU_SIZE = 15;
export const GOMOKU_EMPTY = 0;
export const GOMOKU_BLACK = 1;
export const GOMOKU_WHITE = 2;

/** 四个扫描方向：横 / 竖 / 主对角（↘）/ 副对角（↗）。 */
export const GOMOKU_DIRS = Object.freeze([
  Object.freeze([1, 0]),
  Object.freeze([0, 1]),
  Object.freeze([1, 1]),
  Object.freeze([1, -1])
]);

export function createGomokuState({ size = GOMOKU_SIZE, mode = 'ai', aiSide = GOMOKU_WHITE, first = GOMOKU_BLACK } = {}) {
  return {
    size,
    board: new Array(size * size).fill(GOMOKU_EMPTY),
    turn: first === GOMOKU_WHITE ? GOMOKU_WHITE : GOMOKU_BLACK,
    winner: 0,
    winLine: null,
    over: false,
    draw: false,
    lastMove: null,
    moves: [],
    mode: mode === 'pvp' ? 'pvp' : 'ai',
    aiSide: aiSide === GOMOKU_BLACK ? GOMOKU_BLACK : GOMOKU_WHITE
  };
}

export function opponentOf(player) {
  return player === GOMOKU_BLACK ? GOMOKU_WHITE : GOMOKU_BLACK;
}

function inBounds(x, y, size) {
  return x >= 0 && y >= 0 && x < size && y < size;
}

/**
 * 检查刚落下的这颗子是否连成五子（横 / 竖 / 两条斜线）。
 * 返回连成的所有格子下标（按升序）或 null。
 */
export function findWinLine(board, size, index, player) {
  if (board[index] !== player) return null;
  const x0 = index % size;
  const y0 = Math.floor(index / size);

  for (const [dx, dy] of GOMOKU_DIRS) {
    const line = [index];
    for (const sign of [1, -1]) {
      let x = x0 + dx * sign;
      let y = y0 + dy * sign;
      while (inBounds(x, y, size) && board[y * size + x] === player) {
        line.push(y * size + x);
        x += dx * sign;
        y += dy * sign;
      }
    }
    if (line.length >= 5) return line.sort((a, b) => a - b);
  }
  return null;
}

/** 落子。非法落子（越界 / 已有子 / 已结束）原样返回 state。 */
export function placeStone(state, index) {
  if (state.over) return state;
  if (!Number.isInteger(index) || index < 0 || index >= state.board.length) return state;
  if (state.board[index] !== GOMOKU_EMPTY) return state;

  const player = state.turn;
  const board = state.board.slice();
  board[index] = player;
  const line = findWinLine(board, state.size, index, player);
  const moves = [...state.moves, index];
  const base = { ...state, board, moves, lastMove: index };

  if (line) {
    return { ...base, winner: player, winLine: line, over: true, draw: false };
  }
  if (board.every((v) => v !== GOMOKU_EMPTY)) {
    return { ...base, winner: 0, winLine: null, over: true, draw: true };
  }
  return { ...base, turn: opponentOf(player) };
}

/** 一步棋的棋型得分（只看「落在 index 后」在该方向形成的连子数与活端数）。 */
function linePattern(board, size, index, player, dx, dy) {
  const x0 = index % size;
  const y0 = Math.floor(index / size);
  let count = 1;
  let openEnds = 0;

  for (const sign of [1, -1]) {
    let x = x0 + dx * sign;
    let y = y0 + dy * sign;
    while (inBounds(x, y, size) && board[y * size + x] === player) {
      count += 1;
      x += dx * sign;
      y += dy * sign;
    }
    if (inBounds(x, y, size) && board[y * size + x] === GOMOKU_EMPTY) openEnds += 1;
  }
  return { count, openEnds };
}

export const GOMOKU_PATTERN_SCORES = Object.freeze({
  five: 10_000_000,
  openFour: 1_000_000,
  four: 100_000,
  openThree: 20_000,
  three: 1_000,
  openTwo: 400,
  two: 100,
  openOne: 10,
  one: 1
});

/** 把「连子数 + 活端数」映射成分值。 */
export function patternScore(count, openEnds) {
  const S = GOMOKU_PATTERN_SCORES;
  if (count >= 5) return S.five;
  if (count === 4) return openEnds === 2 ? S.openFour : openEnds === 1 ? S.four : 0;
  if (count === 3) return openEnds === 2 ? S.openThree : openEnds === 1 ? S.three : 0;
  if (count === 2) return openEnds === 2 ? S.openTwo : openEnds === 1 ? S.two : 0;
  if (count === 1) return openEnds === 2 ? S.openOne : openEnds === 1 ? S.one : 0;
  return 0;
}

/** 假设 player 在 index 落子，该点的总分（四个方向棋型分之和）。纯函数，不落子。 */
export function scoreAt(board, size, index, player) {
  if (board[index] !== GOMOKU_EMPTY) return 0;
  let total = 0;
  for (const [dx, dy] of GOMOKU_DIRS) {
    const { count, openEnds } = linePattern(board, size, index, player, dx, dy);
    total += patternScore(count, openEnds);
  }
  return total;
}

/** 候选点：已有棋子周围 2 格内的空点（空棋盘时取天元）。 */
export function candidateCells(state) {
  const { board, size } = state;
  const out = [];
  let hasStone = false;
  const mark = new Set();
  for (let i = 0; i < board.length; i += 1) {
    if (board[i] === GOMOKU_EMPTY) continue;
    hasStone = true;
    const x0 = i % size;
    const y0 = Math.floor(i / size);
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const x = x0 + dx;
        const y = y0 + dy;
        if (!inBounds(x, y, size)) continue;
        const j = y * size + x;
        if (board[j] !== GOMOKU_EMPTY || mark.has(j)) continue;
        mark.add(j);
        out.push(j);
      }
    }
  }
  if (!hasStone) {
    const c = Math.floor(size / 2) * size + Math.floor(size / 2);
    return [c];
  }
  return out;
}

function centerBonus(index, size) {
  const x = index % size;
  const y = Math.floor(index / size);
  const c = (size - 1) / 2;
  return -0.01 * (Math.abs(x - c) + Math.abs(y - c));
}

/**
 * 简单启发式 AI：对每个候选点同时算「我下这里的进攻分」与「对手下这里的威胁分」，
 * 取 进攻 × 1.1 + 防守 + 靠中心微调 最大的点。完全确定性（同局面永远同一手）。
 */
export function chooseAiMove(state) {
  if (state.over) return -1;
  const ai = state.aiSide;
  const human = opponentOf(ai);
  const { board, size } = state;
  const candidates = candidateCells(state);
  if (!candidates.length) return -1;

  let best = -1;
  let bestScore = -Infinity;
  for (const index of candidates) {
    const attack = scoreAt(board, size, index, ai);
    const defend = scoreAt(board, size, index, human);
    const score = attack * 1.1 + defend + centerBonus(index, size);
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  }
  return best;
}

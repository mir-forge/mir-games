/**
 * 蜘蛛纸牌规则层（纯函数，不碰 DOM）。
 *
 * 规则（按需求约定）：
 *  - 104 张牌（2 副牌）：1 花色 = 全 ♠（每个点数 8 份）；2 花色 = ♠♥（每个点数 4 份）；
 *    4 花色 = ♠♥♦♣（每个点数 2 份）。
 *  - 发 10 列牌堆：前 4 列 6 张，后 6 列 5 张（共 54 张），每列最后一张明牌；
 *    剩下 50 张进发牌堆，每次点击发 10 张（每列 1 张，明牌），共 5 次。
 *  - 合法移动：把一列末尾的「同花色连续降序」牌串（run）整体搬到另一列：
 *      · 目标列非空 → 目标顶牌与牌串首张**同花色**且点数大 1；
 *      · 目标列为空 → 只有 K（点数 13）或 K 开头的牌串能进去；
 *      · 只能是明牌、且从起点到列尾必须全部同花色连续降序。
 *  - 完整序列（K→A 同花色 13 张）出现在列尾时自动收走（completed + 1），8 组收完即通关。
 *  - 发牌堆要求 10 列都非空（标准规则，防止靠空列刷牌）。
 *
 * 状态形状：
 *   {
 *     suits: 1|2|4, seed,
 *     columns: Card[][],                 // Card = { id, suit, rank(1..13), faceUp }
 *     stock: Card[],                     // 牌堆顶在数组末尾
 *     completed: number,                 // 已收走的完整序列数（0..8）
 *     deals: number,                     // 已发牌次数（0..5）
 *     moves: number,
 *     startedAt: ms,
 *     won: boolean
 *   }
 */

import { mulberry32, shuffle } from './rng.js';

export const SUITS = Object.freeze(['spades', 'hearts', 'diamonds', 'clubs']);
export const SUIT_SYMBOLS = Object.freeze({ spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' });
export const RANK_LABELS = Object.freeze(['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']);
export const TABLEAU_COLUMNS = 10;
export const COLUMN_DEAL_COUNTS = Object.freeze([6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
export const TOTAL_CARDS = 104;
export const MAX_COMPLETED = 8;
export const EMPTY_COLUMN_MIN_RANK = 13; // 空列只收 K 开头的牌串

export const DIFFICULTIES = Object.freeze([
  { suits: 1, label: '1 花色' },
  { suits: 2, label: '2 花色' },
  { suits: 4, label: '4 花色' }
]);

export function suitsForDifficulty(suits) {
  if (suits === 2) return ['spades', 'hearts'];
  if (suits === 4) return [...SUITS];
  return ['spades'];
}

export function normalizeDifficulty(suits) {
  const n = Number(suits);
  return n === 2 || n === 4 ? n : 1;
}

/** 按难度造一副 104 张的牌（未洗）。 */
export function buildDeck(suits = 1) {
  const activeSuits = suitsForDifficulty(normalizeDifficulty(suits));
  const copies = MAX_COMPLETED / activeSuits.length; // 1 花色→8 份，2 花色→4 份，4 花色→2 份
  const deck = [];
  let id = 0;
  for (const suit of activeSuits) {
    for (let rank = 1; rank <= 13; rank += 1) {
      for (let c = 0; c < copies; c += 1) {
        id += 1;
        deck.push({ id: `c${id}`, suit, rank, faceUp: false });
      }
    }
  }
  return deck;
}

/** 创建一局新游戏。`seed` 传数字则完全可复现。 */
export function createSpiderState({ suits = 1, seed, rng, now = Date.now() } = {}) {
  const difficulty = normalizeDifficulty(suits);
  const resolvedSeed = seed ?? Math.floor(Math.random() * 0xffffffff);
  const rand = typeof rng === 'function' ? rng : mulberry32(resolvedSeed);
  const deck = shuffle(buildDeck(difficulty), rand);

  const columns = [];
  let cursor = 0;
  for (let c = 0; c < TABLEAU_COLUMNS; c += 1) {
    const count = COLUMN_DEAL_COUNTS[c];
    const cards = deck.slice(cursor, cursor + count).map((card) => ({ ...card }));
    cursor += count;
    if (cards.length) cards[cards.length - 1].faceUp = true;
    columns.push(cards);
  }
  const stock = deck.slice(cursor).map((card) => ({ ...card, faceUp: false }));

  return {
    suits: difficulty,
    seed: resolvedSeed,
    columns,
    stock,
    completed: 0,
    deals: 0,
    moves: 0,
    startedAt: now,
    won: false
  };
}

/** 深拷贝状态（撤销栈用，保证历史快照不被后续操作改动）。 */
export function cloneSpiderState(state) {
  return {
    ...state,
    columns: state.columns.map((col) => col.map((card) => ({ ...card }))),
    stock: state.stock.map((card) => ({ ...card }))
  };
}

/** 从 startIndex 到列尾是否构成「同花色连续降序、全部明牌」的合法牌串。 */
export function getMovableRunLength(column, startIndex) {
  if (!Array.isArray(column)) return 0;
  if (startIndex < 0 || startIndex >= column.length) return 0;
  const first = column[startIndex];
  if (!first || !first.faceUp) return 0;
  for (let i = startIndex; i < column.length; i += 1) {
    const card = column[i];
    if (!card.faceUp) return 0;
    if (card.suit !== first.suit) return 0;
    const expected = first.rank - (i - startIndex);
    if (card.rank !== expected) return 0;
  }
  return column.length - startIndex;
}

/** 该列所有可以起拖的位置（用于 UI 高亮 / 点击选择）。 */
export function movableStartIndices(column) {
  const out = [];
  for (let i = 0; i < column.length; i += 1) {
    if (getMovableRunLength(column, i) > 0) out.push(i);
  }
  return out;
}

/** 判断能否把 fromCol 的第 startIndex 张起的牌串搬到 toCol。 */
export function canMoveCards(state, fromCol, startIndex, toCol) {
  if (!state || state.won) return false;
  if (fromCol === toCol) return false;
  if (toCol < 0 || toCol >= state.columns.length) return false;
  const source = state.columns[fromCol];
  const target = state.columns[toCol];
  if (!source || !target) return false;
  if (getMovableRunLength(source, startIndex) === 0) return false;

  const moving = source[startIndex];
  if (target.length === 0) return moving.rank === EMPTY_COLUMN_MIN_RANK;
  const top = target[target.length - 1];
  return top.suit === moving.suit && top.rank === moving.rank + 1;
}

/** 收走所有列尾的完整同花序列（K→A）。返回 { columns, completed }（不改入参）。 */
export function collectCompletedRuns(columns) {
  let completed = 0;
  const nextColumns = columns.map((col) => col.map((card) => ({ ...card })));
  let changed = true;
  while (changed) {
    changed = false;
    for (const col of nextColumns) {
      if (col.length < 13) continue;
      const tail = col.slice(col.length - 13);
      let ok = true;
      for (let i = 0; i < 13; i += 1) {
        const card = tail[i];
        if (!card.faceUp || card.rank !== 13 - i || card.suit !== tail[0].suit) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      col.splice(col.length - 13, 13);
      if (col.length) col[col.length - 1].faceUp = true;
      completed += 1;
      changed = true;
    }
  }
  return { columns: nextColumns, completed };
}

/** 搬牌。返回 { state, moved, completedDelta, reason }。 */
export function moveCards(state, fromCol, startIndex, toCol) {
  if (!canMoveCards(state, fromCol, startIndex, toCol)) {
    return { state, moved: false, completedDelta: 0, reason: 'illegal' };
  }
  const columns = state.columns.map((col) => col.map((card) => ({ ...card })));
  const moving = columns[fromCol].splice(startIndex);
  columns[toCol].push(...moving);
  const source = columns[fromCol];
  if (source.length && !source[source.length - 1].faceUp) source[source.length - 1].faceUp = true;

  const collected = collectCompletedRuns(columns);
  const completed = state.completed + collected.completed;
  const completedDelta = collected.completed;
  const nextState = {
    ...state,
    columns: collected.columns,
    completed,
    moves: state.moves + 1,
    won: completed >= MAX_COMPLETED
  };
  return { state: nextState, moved: true, completedDelta, reason: null };
}

/** 现在能不能发牌：牌堆够 10 张，且 10 列都非空。 */
export function canDealStock(state) {
  if (!state || state.won) return false;
  if (state.stock.length < TABLEAU_COLUMNS) return false;
  return state.columns.every((col) => col.length > 0);
}

/** 发一轮牌（每列 1 张明牌）。 */
export function dealStock(state) {
  if (!canDealStock(state)) {
    return { state, dealt: false, completedDelta: 0, reason: dealBlockReason(state) };
  }
  const stock = state.stock.map((card) => ({ ...card }));
  const columns = state.columns.map((col) => col.map((card) => ({ ...card })));
  for (const col of columns) {
    const card = stock.pop();
    col.push({ ...card, faceUp: true });
  }
  const collected = collectCompletedRuns(columns);
  const completed = state.completed + collected.completed;
  return {
    state: {
      ...state,
      columns: collected.columns,
      stock,
      completed,
      deals: state.deals + 1,
      moves: state.moves + 1,
      won: completed >= MAX_COMPLETED
    },
    dealt: true,
    completedDelta: collected.completed,
    reason: null
  };
}

export function dealBlockReason(state) {
  if (!state) return 'no-state';
  if (state.won) return 'won';
  if (state.stock.length < TABLEAU_COLUMNS) return 'stock-empty';
  if (!state.columns.every((col) => col.length > 0)) return 'empty-column';
  return null;
}

export function isWon(state) {
  return Boolean(state && (state.won || state.completed >= MAX_COMPLETED));
}

/** 场上剩余的牌数（棋盘 + 牌堆）。 */
export function remainingCards(state) {
  const onBoard = state.columns.reduce((sum, col) => sum + col.length, 0);
  return onBoard + state.stock.length;
}

/** 还有没有可走的步（用于「无解提示」；不做完全搜索，只看一步）。 */
export function hasAnyMove(state) {
  if (!state || state.won) return false;
  if (canDealStock(state)) return true;
  const cols = state.columns;
  for (let from = 0; from < cols.length; from += 1) {
    const col = cols[from];
    for (const start of movableStartIndices(col)) {
      const moving = col[start];
      for (let to = 0; to < cols.length; to += 1) {
        if (to === from) continue;
        const target = cols[to];
        if (target.length === 0) {
          if (moving.rank === EMPTY_COLUMN_MIN_RANK) return true;
        } else {
          const top = target[target.length - 1];
          if (top.suit === moving.suit && top.rank === moving.rank + 1) return true;
        }
      }
    }
  }
  return false;
}

export function cardLabel(card) {
  if (!card) return '';
  return `${RANK_LABELS[card.rank] || card.rank}${SUIT_SYMBOLS[card.suit] || ''}`;
}

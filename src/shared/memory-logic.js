/**
 * 记忆翻牌规则层（纯函数，不碰 DOM / 定时器；不匹配的翻回由组件延时调用 resolveMismatch）。
 *
 * 状态形状：
 *   {
 *     cols, rows,
 *     cards: [{ index, pairId, faceUp, matched }, ...],
 *     flipped: number[],       // 当前翻开的牌下标（0 / 1 / 2 张）
 *     pending: boolean,        // 两张不匹配的牌正翻开等待翻回
 *     moves,                   // 计步：每翻开一对算 1 步
 *     matchedPairs, totalPairs,
 *     started, over, won
 *   }
 *
 * 规则：
 *  - 翻第一张 → faceUp；翻第二张 → 若 pairId 相同则两张 matched（永久亮着），否则 pending=true
 *    等 resolveMismatch() 把它们翻回；
 *  - pending 期间不接受新的翻牌；
 *  - 全部配对 → won=true, over=true。
 */

import { shuffle } from './rng.js';

export const MEMORY_SIZES = Object.freeze([
  Object.freeze({ id: '4x4', label: '4×4', cols: 4, rows: 4, pairs: 8 }),
  Object.freeze({ id: '6x6', label: '6×6', cols: 6, rows: 6, pairs: 18 })
]);

export const MEMORY_SIZE_IDS = Object.freeze(['4x4', '6x6']);

/** 把 cols/rows 或 '4x4'/'6x6' 之类的输入归一成 { cols, rows }。 */
export function resolveMemorySize(input) {
  if (typeof input === 'string') {
    const found = MEMORY_SIZES.find((s) => s.id === input);
    if (found) return { cols: found.cols, rows: found.rows };
    const m = /^(\d+)\s*[x×*]\s*(\d+)$/i.exec(input.trim());
    if (m) return { cols: Number(m[1]), rows: Number(m[2]) };
  }
  if (input && typeof input === 'object') {
    const cols = Number(input.cols);
    const rows = Number(input.rows);
    if (Number.isFinite(cols) && Number.isFinite(rows) && cols > 0 && rows > 0) {
      return { cols: Math.round(cols), rows: Math.round(rows) };
    }
  }
  return { cols: 4, rows: 4 };
}

export function createMemoryState({ cols = 4, rows = 4, rng = Math.random } = {}) {
  const total = cols * rows;
  if (total % 2 !== 0) throw new Error('翻牌格子数必须是偶数');
  const pairs = total / 2;
  const deck = [];
  for (let p = 0; p < pairs; p += 1) deck.push(p, p);
  const shuffled = shuffle(deck, rng);
  const cards = shuffled.map((pairId, index) => ({ index, pairId, faceUp: false, matched: false }));
  return {
    cols,
    rows,
    cards,
    flipped: [],
    pending: false,
    moves: 0,
    matchedPairs: 0,
    totalPairs: pairs,
    started: false,
    over: false,
    won: false
  };
}

/**
 * 翻开一张牌。已配对 / 已翻开 / 等待翻回 / 已结束 都原样返回。
 * 翻到第二张时立即判定配对，不匹配则 pending=true（等 resolveMismatch 翻回）。
 */
export function flipCard(state, index) {
  if (state.over || state.pending) return state;
  if (!Number.isInteger(index) || index < 0 || index >= state.cards.length) return state;
  const card = state.cards[index];
  if (card.matched || card.faceUp) return state;

  const cards = state.cards.map((c) => ({ ...c }));
  cards[index].faceUp = true;
  const flipped = [...state.flipped, index];
  const base = { ...state, cards, flipped, started: true };

  if (flipped.length < 2) return base;

  const [a, b] = flipped;
  const moves = state.moves + 1;
  if (cards[a].pairId === cards[b].pairId) {
    cards[a].matched = true;
    cards[b].matched = true;
    const matchedPairs = state.matchedPairs + 1;
    const won = matchedPairs >= state.totalPairs;
    return {
      ...base,
      cards,
      flipped: [],
      moves,
      matchedPairs,
      won,
      over: won,
      pending: false
    };
  }
  return { ...base, moves, pending: true };
}

/** 把不匹配的两张牌翻回去（组件延时调用）。没有 pending 就原样返回。 */
export function resolveMismatch(state) {
  if (!state.pending) return state;
  const cards = state.cards.map((c) => ({ ...c }));
  for (const i of state.flipped) {
    if (!cards[i].matched) cards[i].faceUp = false;
  }
  return { ...state, cards, flipped: [], pending: false };
}

/** 当前应该显示正面（翻开 或 已配对）的牌数。 */
export function faceUpCount(state) {
  return state.cards.reduce((acc, c) => acc + (c.faceUp ? 1 : 0), 0);
}

/** 记分用的尺寸 key（'4' / '6'）：取 cols。 */
export function memorySizeKey(state) {
  return String(state.cols);
}

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MEMORY_SIZES,
  MEMORY_SIZE_IDS,
  createMemoryState,
  faceUpCount,
  flipCard,
  memorySizeKey,
  resolveMemorySize,
  resolveMismatch
} from '../src/shared/memory-logic.js';
import { mulberry32 } from '../src/shared/rng.js';

/** 找到某一对牌的两个下标。 */
function findPair(state, pairId) {
  const out = [];
  state.cards.forEach((c) => {
    if (c.pairId === pairId) out.push(c.index);
  });
  return out;
}

test('记忆翻牌：4x4 / 6x6 两种尺寸，每种恰好成对、牌堆被洗过', () => {
  assert.deepEqual([...MEMORY_SIZE_IDS], ['4x4', '6x6']);
  assert.deepEqual(MEMORY_SIZES.map((s) => [s.cols, s.rows, s.pairs]), [[4, 4, 8], [6, 6, 18]]);

  const s4 = createMemoryState({ cols: 4, rows: 4, rng: mulberry32(11) });
  assert.equal(s4.cards.length, 16);
  assert.equal(s4.totalPairs, 8);
  assert.equal(s4.cards.every((c) => !c.faceUp && !c.matched), true);
  for (let p = 0; p < 8; p += 1) assert.equal(findPair(s4, p).length, 2, `pairId=${p} 应该正好两张`);

  const s6 = createMemoryState({ cols: 6, rows: 6, rng: mulberry32(12) });
  assert.equal(s6.cards.length, 36);
  assert.equal(s6.totalPairs, 18);
  for (let p = 0; p < 18; p += 1) assert.equal(findPair(s6, p).length, 2);

  // 不同种子会洗出不同排列（不是按顺序发牌）
  const a = createMemoryState({ cols: 4, rows: 4, rng: mulberry32(1) }).cards.map((c) => c.pairId).join(',');
  const b = createMemoryState({ cols: 4, rows: 4, rng: mulberry32(2) }).cards.map((c) => c.pairId).join(',');
  assert.notEqual(a, b);
  assert.throws(() => createMemoryState({ cols: 3, rows: 3 }), /偶数/);
});

test('记忆翻牌：翻一张只翻开自己；翻第二张指到同一张不重复计步', () => {
  const s0 = createMemoryState({ cols: 4, rows: 4, rng: mulberry32(5) });
  const [a] = findPair(s0, 0);
  const s1 = flipCard(s0, a);
  assert.equal(s1.cards[a].faceUp, true);
  assert.equal(s1.flipped.length, 1);
  assert.equal(s1.moves, 0, '只翻一张还不计步');
  assert.equal(s1.started, true);
  assert.equal(s1.pending, false);
  assert.equal(faceUpCount(s1), 1);

  // 同一张再点一次 → 忽略
  assert.equal(flipCard(s1, a), s1);
  // 原 state 不被修改（纯函数）
  assert.equal(s0.cards[a].faceUp, false);
  assert.equal(s0.started, false);
});

test('记忆翻牌：两张相同 → 配对成功，永久亮着，计 1 步', () => {
  const s0 = createMemoryState({ cols: 4, rows: 4, rng: mulberry32(6) });
  const [a, b] = findPair(s0, 3);
  const s1 = flipCard(flipCard(s0, a), b);
  assert.equal(s1.cards[a].matched, true);
  assert.equal(s1.cards[b].matched, true);
  assert.equal(s1.cards[a].faceUp, true);
  assert.equal(s1.cards[b].faceUp, true);
  assert.equal(s1.flipped.length, 0);
  assert.equal(s1.moves, 1);
  assert.equal(s1.matchedPairs, 1);
  assert.equal(s1.pending, false);
  assert.equal(s1.won, false);

  // 已配对的牌点不动
  assert.equal(flipCard(s1, a), s1);
  // 已配对的牌也不会被 resolveMismatch 翻回去
  assert.equal(resolveMismatch(s1), s1);
});

test('记忆翻牌：两张不同 → pending，两张都还翻着；resolveMismatch 才把它们翻回', () => {
  const s0 = createMemoryState({ cols: 4, rows: 4, rng: mulberry32(7) });
  const [a] = findPair(s0, 0);
  const [b] = findPair(s0, 1);

  const s1 = flipCard(s0, a);
  const s2 = flipCard(s1, b);
  assert.equal(s2.pending, true, '不匹配 → 进入等待翻回状态');
  assert.equal(s2.cards[a].faceUp, true, '两张暂时还亮着（给玩家看）');
  assert.equal(s2.cards[b].faceUp, true);
  assert.equal(s2.cards[a].matched, false);
  assert.equal(s2.cards[b].matched, false);
  assert.equal(s2.moves, 1);
  assert.equal(s2.matchedPairs, 0);
  assert.equal(s2.flipped.length, 2);

  // pending 期间不能翻第三张
  const [c] = findPair(s2, 2);
  assert.equal(flipCard(s2, c), s2, '不匹配的两张还没翻回去，不能继续翻');

  const s3 = resolveMismatch(s2);
  assert.equal(s3.pending, false);
  assert.equal(s3.cards[a].faceUp, false, '不匹配的牌必须翻回');
  assert.equal(s3.cards[b].faceUp, false);
  assert.equal(s3.flipped.length, 0);
  assert.equal(s3.moves, 1, '翻回不额外计步');
  assert.equal(faceUpCount(s3), 0);

  // 翻回之后可以继续正常翻牌
  const [d, e] = findPair(s3, 2);
  const s4 = flipCard(flipCard(s3, d), e);
  assert.equal(s4.matchedPairs, 1);
  assert.equal(s4.moves, 2);
});

test('记忆翻牌：全部配对 → won / over，且之后不能再翻', () => {
  let s = createMemoryState({ cols: 4, rows: 4, rng: mulberry32(8) });
  for (let p = 0; p < 8; p += 1) {
    const [a, b] = findPair(s, p);
    s = flipCard(s, a);
    s = flipCard(s, b);
    if (p < 7) {
      assert.equal(s.won, false, `还差 ${8 - p - 1} 对时不能赢`);
      assert.equal(s.matchedPairs, p + 1);
    }
  }
  assert.equal(s.matchedPairs, 8);
  assert.equal(s.won, true);
  assert.equal(s.over, true);
  assert.equal(s.moves, 8, '8 对全部一次配对 → 8 步');
  assert.equal(faceUpCount(s), 16);
  assert.equal(flipCard(s, 0), s, '结束后点牌无效');
  assert.equal(resolveMismatch(s), s);
});

test('记忆翻牌：尺寸解析与记分 key', () => {
  assert.deepEqual(resolveMemorySize('4x4'), { cols: 4, rows: 4 });
  assert.deepEqual(resolveMemorySize('6x6'), { cols: 6, rows: 6 });
  assert.deepEqual(resolveMemorySize('6×6'), { cols: 6, rows: 6 });
  assert.deepEqual(resolveMemorySize('4*4'), { cols: 4, rows: 4 });
  assert.deepEqual(resolveMemorySize({ cols: 6, rows: 6 }), { cols: 6, rows: 6 });
  assert.deepEqual(resolveMemorySize('乱写'), { cols: 4, rows: 4 }, '不认识就回退 4x4');
  assert.deepEqual(resolveMemorySize(null), { cols: 4, rows: 4 });

  assert.equal(memorySizeKey(createMemoryState({ cols: 6, rows: 6, rng: mulberry32(1) })), '6');
  assert.equal(memorySizeKey(createMemoryState({ cols: 4, rows: 4, rng: mulberry32(1) })), '4');
});

test('记忆翻牌：越界 / 非法下标被忽略', () => {
  const s = createMemoryState({ cols: 4, rows: 4, rng: mulberry32(9) });
  assert.equal(flipCard(s, -1), s);
  assert.equal(flipCard(s, 16), s);
  assert.equal(flipCard(s, 1.5), s);
});

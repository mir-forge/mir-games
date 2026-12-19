import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TOTAL_CARDS,
  TABLEAU_COLUMNS,
  COLUMN_DEAL_COUNTS,
  MAX_COMPLETED,
  buildDeck,
  createSpiderState,
  cloneSpiderState,
  getMovableRunLength,
  movableStartIndices,
  canMoveCards,
  moveCards,
  collectCompletedRuns,
  canDealStock,
  dealStock,
  dealBlockReason,
  isWon,
  remainingCards,
  hasAnyMove,
  suitsForDifficulty,
  normalizeDifficulty,
  cardLabel,
  RANK_LABELS,
  SUIT_SYMBOLS
} from '../src/shared/spider-logic.js';

/** 造一张牌的测试替身（id 只需唯一）。 */
let cardSeq = 0;
function card(rank, suit = 'spades', faceUp = true) {
  cardSeq += 1;
  return { id: `t${cardSeq}`, suit, rank, faceUp };
}

/** 直接捏一个状态（绕开发牌随机），方便测规则。 */
function makeState({ columns, stock = [], completed = 0, suits = 1, deals = 0 } = {}) {
  const cols = columns.map((col) => col.map((c) => ({ ...c })));
  while (cols.length < TABLEAU_COLUMNS) cols.push([]);
  return {
    suits,
    seed: 1,
    columns: cols,
    stock: stock.map((c) => ({ ...c, faceUp: false })),
    completed,
    deals,
    moves: 0,
    startedAt: 0,
    won: false
  };
}

/** 从 K 到 A 的同花 13 张。 */
function fullRun(suit = 'spades') {
  const run = [];
  for (let rank = 13; rank >= 1; rank -= 1) run.push(card(rank, suit));
  return run;
}

function dummyStock(count) {
  return Array.from({ length: count }, (_, i) => card((i % 13) + 1, 'hearts', false));
}

test('蜘蛛纸牌：牌库 104 张，1/2/4 花色的花色份数正确', () => {
  assert.equal(TOTAL_CARDS, 104);
  const d1 = buildDeck(1);
  assert.equal(d1.length, 104);
  assert.equal(d1.every((c) => c.suit === 'spades'), true);
  assert.equal(d1.every((c) => c.faceUp === false), true);
  assert.equal(new Set(d1.map((c) => c.id)).size, 104, 'id 必须唯一');
  const countRank = (deck, rank) => deck.filter((c) => c.rank === rank).length;
  for (let rank = 1; rank <= 13; rank += 1) assert.equal(countRank(d1, rank), 8, '1 花色每个点数 8 张');

  const d2 = buildDeck(2);
  assert.equal(d2.length, 104);
  assert.deepEqual(suitsForDifficulty(2), ['spades', 'hearts']);
  for (const suit of ['spades', 'hearts']) {
    for (let rank = 1; rank <= 13; rank += 1) {
      assert.equal(d2.filter((c) => c.suit === suit && c.rank === rank).length, 4);
    }
  }

  const d4 = buildDeck(4);
  assert.equal(d4.length, 104);
  for (const suit of ['spades', 'hearts', 'diamonds', 'clubs']) {
    for (let rank = 1; rank <= 13; rank += 1) {
      assert.equal(d4.filter((c) => c.suit === suit && c.rank === rank).length, 2);
    }
  }
  assert.equal(normalizeDifficulty(3), 1, '非法难度回落到 1 花色');
  assert.equal(normalizeDifficulty('4'), 4);
});

test('蜘蛛纸牌：发 10 列 6/6/6/6/5/5/5/5/5/5，每列仅末张明牌，剩余 50 张进牌堆', () => {
  const s = createSpiderState({ suits: 1, seed: 20261219, now: 1000 });
  assert.equal(s.columns.length, TABLEAU_COLUMNS);
  assert.deepEqual(s.columns.map((c) => c.length), [...COLUMN_DEAL_COUNTS]);
  assert.deepEqual(s.columns.map((c) => c.length), [6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
  assert.equal(s.columns.reduce((sum, c) => sum + c.length, 0), 54);
  assert.equal(s.stock.length, 50);
  assert.equal(remainingCards(s), 104);
  assert.equal(s.completed, 0);
  assert.equal(s.moves, 0);
  assert.equal(s.deals, 0);
  assert.equal(s.won, false);
  assert.equal(s.startedAt, 1000);
  // 每列只有最后一张是明牌
  for (const col of s.columns) {
    const faceUp = col.filter((c) => c.faceUp).length;
    assert.equal(faceUp, 1, '每列恰好一张明牌');
    assert.equal(col[col.length - 1].faceUp, true);
    assert.ok(col.slice(0, -1).every((c) => c.faceUp === false));
  }
  // 全部 104 张牌的 id 唯一（2 副牌里同点同花也要区分）
  const ids = [...s.columns.flat(), ...s.stock].map((c) => c.id);
  assert.equal(new Set(ids).size, 104);

  // 同一 seed 完全可复现；不同 seed 应该不同
  const again = createSpiderState({ suits: 1, seed: 20261219, now: 1000 });
  assert.deepEqual(again.columns, s.columns);
  const other = createSpiderState({ suits: 1, seed: 7, now: 1000 });
  assert.notDeepEqual(other.columns, s.columns);
});

test('蜘蛛纸牌：1/2/4 花色的实际花色分布', () => {
  const s2 = createSpiderState({ suits: 2, seed: 11 });
  const suits2 = new Set([...s2.columns.flat(), ...s2.stock].map((c) => c.suit));
  assert.deepEqual([...suits2].sort(), ['hearts', 'spades']);

  const s4 = createSpiderState({ suits: 4, seed: 12 });
  const suits4 = new Set([...s4.columns.flat(), ...s4.stock].map((c) => c.suit));
  assert.deepEqual([...suits4].sort(), ['clubs', 'diamonds', 'hearts', 'spades']);
  assert.equal(s4.suits, 4);
});

test('蜘蛛纸牌：合法牌串判定（同花连续降序、全明牌）', () => {
  const col = [card(9, 'hearts', false), card(8, 'spades'), card(7, 'spades'), card(6, 'spades')];
  assert.equal(getMovableRunLength(col, 0), 0, '暗牌不能拖');
  assert.equal(getMovableRunLength(col, 1), 3, '8-7-6 同花连续降序 ✓');
  assert.equal(getMovableRunLength(col, 2), 2);
  assert.equal(getMovableRunLength(col, 3), 1, '单张永远可拖');
  assert.equal(getMovableRunLength(col, 4), 0, '越界');
  assert.equal(getMovableRunLength(col, -1), 0);
  assert.deepEqual(movableStartIndices(col), [1, 2, 3]);

  // 断档：8-7-5 不连续 → 只有最后一张能拖
  const broken = [card(8, 'spades'), card(7, 'spades'), card(5, 'spades')];
  assert.equal(getMovableRunLength(broken, 0), 0);
  assert.equal(getMovableRunLength(broken, 1), 0);
  assert.equal(getMovableRunLength(broken, 2), 1);

  // 混花：8♠-7♥ 不能一起拖
  const mixed = [card(8, 'spades'), card(7, 'hearts')];
  assert.equal(getMovableRunLength(mixed, 0), 0);
  assert.equal(getMovableRunLength(mixed, 1), 1);

  // 升序不是合法牌串
  const ascending = [card(5, 'spades'), card(6, 'spades')];
  assert.equal(getMovableRunLength(ascending, 0), 0);
});

test('蜘蛛纸牌：合法移动判定（同花且大 1；空列只收 K）', () => {
  const state = makeState({
    columns: [
      [card(10, 'spades'), card(9, 'spades'), card(8, 'spades')], // 0: 9-8 可整体拖
      [card(10, 'spades')], // 1: 顶牌 10♠
      [card(10, 'hearts')], // 2: 顶牌 10♥（花色不同）
      [card(9, 'spades')], // 3: 顶牌 9♠（点数不匹配）
      [card(13, 'clubs'), card(12, 'clubs')], // 4: K♣-Q♣（K 开头的合法牌串）
      [] // 5: 空列
    ]
  });

  assert.equal(canMoveCards(state, 0, 1, 1), true, '9♠ 放到 10♠ 上');
  assert.equal(canMoveCards(state, 0, 1, 2), false, '不能放到异花 10♥ 上');
  assert.equal(canMoveCards(state, 0, 1, 3), false, '点数不匹配（8♠ 不能放 9♠ 上）');
  assert.equal(canMoveCards(state, 1, 0, 1), false, '不能自己拖到自己列');
  assert.equal(canMoveCards(state, 0, 0, 5), false, '10 开头的牌串不能进空列');
  assert.equal(canMoveCards(state, 4, 0, 5), true, 'K 开头的牌串可以进空列');
  assert.equal(canMoveCards(state, 4, 1, 5), false, '单张 Q 不能进空列');
  assert.equal(canMoveCards(state, 0, 0, 9), false, '目标列越界');
  assert.equal(canMoveCards(state, 0, 1, 6), false, '9 开头的牌串不能进空列（未显式给出的空列同理）');
});

test('蜘蛛纸牌：移动后源列翻牌、步数 +1、卡片不丢不重', () => {
  const state = makeState({
    columns: [
      [card(4, 'clubs', false), card(10, 'spades'), card(9, 'spades'), card(8, 'spades')],
      [card(11, 'spades')] // J♠ 接 10♠
    ]
  });
  const before = state.columns[0].length + state.columns[1].length;
  const res = moveCards(state, 0, 1, 1);
  assert.equal(res.moved, true);
  assert.equal(res.completedDelta, 0);
  const next = res.state;
  assert.equal(next.moves, 1);
  assert.equal(next.columns[0].length, 1, '源列只剩 1 张');
  assert.equal(next.columns[0][0].faceUp, true, '源列新露出的牌自动翻明');
  assert.deepEqual(next.columns[1].map((c) => c.rank), [11, 10, 9, 8], '10-9-8 整体搬到目标列尾');
  assert.equal(next.columns[1].length, 4);
  assert.equal(next.columns[0].length + next.columns[1].length, before, '牌数守恒');
  // 原状态不被修改（纯函数）
  assert.equal(state.columns[0].length, 4);
  assert.equal(state.moves, 0);

  // 非法移动：状态原样返回
  const bad = moveCards(state, 0, 1, 0);
  assert.equal(bad.moved, false);
  assert.equal(bad.state, state);
  assert.equal(bad.reason, 'illegal');
});

test('蜘蛛纸牌：完整同花 K→A 序列自动收走并计 completed', () => {
  // 列 0 已有 K..2（12 张），把 A 搬过去凑齐 13 张
  const run = fullRun('spades');
  const twelve = run.slice(0, 12); // K..2
  const ace = run[12]; // A
  const state = makeState({
    columns: [
      [...twelve],
      [card(2, 'hearts'), ace] // A♠ 在列 1（单张可拖；2♥ 不匹配但 A 只拖自己）
    ]
  });
  assert.equal(state.columns[0].length, 12);
  // A♠ 不能在 2♠ 之上吗？可以：同花且点数大 1（2♠ 顶牌）
  assert.equal(canMoveCards(state, 1, 1, 0), true);
  const res = moveCards(state, 1, 1, 0);
  assert.equal(res.moved, true);
  assert.equal(res.completedDelta, 1, '凑齐 13 张立刻收走');
  assert.equal(res.state.completed, 1);
  assert.equal(res.state.columns[0].length, 0, '整列被收走');
  assert.equal(res.state.columns[1].length, 1);
  assert.equal(res.state.won, false, '收走 1 组还没通关');
});

test('蜘蛛纸牌：collectCompletedRuns 只收「同花 + K..A 连续 + 全明牌」的列尾 13 张', () => {
  // 合法：♠ K..A
  const ok = collectCompletedRuns([fullRun('spades')]);
  assert.equal(ok.completed, 1);
  assert.equal(ok.columns[0].length, 0);

  // 合法：列里前面还有别的牌，只收尾部 13 张
  const withPrefix = [card(5, 'hearts'), card(6, 'hearts'), ...fullRun('hearts')];
  const ok2 = collectCompletedRuns([withPrefix]);
  assert.equal(ok2.completed, 1);
  assert.deepEqual(ok2.columns[0].map((c) => c.rank), [5, 6]);

  // 不合法：混花
  const mixedRun = fullRun('spades');
  mixedRun[5] = card(8, 'hearts');
  const badMixed = collectCompletedRuns([mixedRun]);
  assert.equal(badMixed.completed, 0);
  assert.equal(badMixed.columns[0].length, 13);

  // 不合法：断档
  const gapRun = fullRun('spades');
  gapRun[3] = card(9, 'spades'); // 缺了 10
  const badGap = collectCompletedRuns([gapRun]);
  assert.equal(badGap.completed, 0);

  // 不合法：有暗牌
  const faceDownRun = fullRun('spades');
  faceDownRun[0].faceUp = false;
  const badFace = collectCompletedRuns([faceDownRun]);
  assert.equal(badFace.completed, 0);

  // 收走后露出的新顶牌要自动翻明
  const prefixed = [card(9, 'clubs', false), ...fullRun('diamonds')];
  const ok3 = collectCompletedRuns([prefixed]);
  assert.equal(ok3.completed, 1);
  assert.equal(ok3.columns[0].length, 1);
  assert.equal(ok3.columns[0][0].faceUp, true);

  // 8 组收完即通关
  const eight = collectCompletedRuns([fullRun('spades'), fullRun('spades')]);
  assert.equal(eight.completed, 2);
});

test('蜘蛛纸牌：收满 8 组即通关（won=true，之后不能再动）', () => {
  const state = makeState({
    completed: MAX_COMPLETED - 1,
    columns: [[card(3, 'hearts')], [...fullRun('spades').slice(0, 12), card(1, 'spades')].slice(0, 12), [card(1, 'spades')]]
  });
  // 列 1 是 K..2（12 张），列 2 是 A♠ → 拖过去凑齐第 8 组
  const res = moveCards(state, 2, 0, 1);
  assert.equal(res.moved, true);
  assert.equal(res.completedDelta, 1);
  assert.equal(res.state.completed, MAX_COMPLETED);
  assert.equal(res.state.won, true);
  assert.equal(isWon(res.state), true);
  // 通关后任何移动 / 发牌都被拒
  assert.equal(canMoveCards(res.state, 0, 0, 1), false);
  assert.equal(canDealStock(res.state), false);
  assert.equal(dealStock(res.state).dealt, false);
  assert.equal(dealBlockReason(res.state), 'won');
  assert.equal(hasAnyMove(res.state), false);
});

test('蜘蛛纸牌：发牌（每列 1 张明牌、牌堆 -10），空列时禁止发牌', () => {
  const s = createSpiderState({ suits: 1, seed: 5 });
  assert.equal(canDealStock(s), true);
  const res = dealStock(s);
  assert.equal(res.dealt, true);
  assert.equal(res.state.stock.length, 40);
  assert.equal(res.state.deals, 1);
  assert.equal(res.state.moves, 1);
  for (const col of res.state.columns) {
    assert.equal(col[col.length - 1].faceUp, true, '发出来的牌是明牌');
  }
  assert.deepEqual(res.state.columns.map((c) => c.length), [7, 7, 7, 7, 6, 6, 6, 6, 6, 6]);
  assert.equal(remainingCards(res.state), 104);

  // 5 次发完
  let cur = s;
  for (let i = 0; i < 5; i += 1) {
    const r = dealStock(cur);
    assert.equal(r.dealt, true, `第 ${i + 1} 次发牌应成功`);
    cur = r.state;
  }
  assert.equal(cur.stock.length, 0);
  assert.equal(cur.deals, 5);
  const empty = dealStock(cur);
  assert.equal(empty.dealt, false);
  assert.equal(empty.reason, 'stock-empty');
  assert.equal(canDealStock(cur), false);

  // 有空列时禁止发牌（标准规则）
  const withEmpty = makeState({ columns: [[card(5, 'spades')], []], stock: dummyStock(10) });
  assert.equal(canDealStock(withEmpty), false);
  assert.equal(dealBlockReason(withEmpty), 'empty-column');
  const blocked = dealStock(withEmpty);
  assert.equal(blocked.dealt, false);
  assert.equal(blocked.state, withEmpty);
});

test('蜘蛛纸牌：hasAnyMove —— 没步可走且牌堆空了才是真的死局', () => {
  const stuck = makeState({
    columns: [
      [card(5, 'spades')],
      [card(8, 'hearts')],
      [card(9, 'clubs')]
    ],
    stock: []
  });
  assert.equal(hasAnyMove(stuck), false, '花色点数都对不上、也没牌堆 → 无解');

  const canMove = makeState({
    columns: [
      [card(5, 'spades')],
      [card(6, 'spades')]
    ],
    stock: []
  });
  assert.equal(hasAnyMove(canMove), true);

  const canEmptyColumn = makeState({
    columns: [
      [card(13, 'spades')],
      [card(4, 'hearts')],
      []
    ],
    stock: []
  });
  assert.equal(hasAnyMove(canEmptyColumn), true, 'K 可以进空列');

  const nonKingToEmpty = makeState({
    columns: [
      [card(5, 'spades')],
      [card(4, 'hearts')],
      []
    ],
    stock: []
  });
  assert.equal(hasAnyMove(nonKingToEmpty), false, '非 K 不能进空列 → 无解');

  // 10 列都非空 + 牌堆还剩 10 张 → 还能发牌，不算死局
  const tenCols = [];
  for (let i = 0; i < TABLEAU_COLUMNS; i += 1) tenCols.push([card((i % 7) + 2, 'spades')]);
  const canDeal = makeState({ columns: tenCols, stock: dummyStock(10) });
  assert.equal(canDealStock(canDeal), true);
  assert.equal(hasAnyMove(canDeal), true, '还能发牌就不算死局');
});

test('蜘蛛纸牌：cloneSpiderState 深拷贝，撤销栈不会被后续操作污染', () => {
  const s = createSpiderState({ suits: 1, seed: 99 });
  const snap = cloneSpiderState(s);
  const res = moveCards(s, 0, s.columns[0].length - 1, 1);
  assert.equal(res.moved === true || res.moved === false, true);
  // snap 与 s 完全一致，且不是同一个对象
  assert.notEqual(snap.columns, s.columns);
  assert.notEqual(snap.columns[0][0], s.columns[0][0]);
  assert.deepEqual(snap.columns, s.columns);
  // 修改 snap 不影响 s
  snap.columns[0][0].faceUp = true;
  assert.equal(s.columns[0][0].faceUp, false);
  assert.deepEqual(cloneSpiderState(s).stock.length, s.stock.length);
});

test('蜘蛛纸牌：牌面文案（A/2..10/J/Q/K + 花色符号）', () => {
  assert.equal(RANK_LABELS[1], 'A');
  assert.equal(RANK_LABELS[11], 'J');
  assert.equal(RANK_LABELS[13], 'K');
  assert.equal(SUIT_SYMBOLS.spades, '♠');
  assert.equal(cardLabel(card(13, 'hearts')), 'K♥');
  assert.equal(cardLabel(card(1, 'spades')), 'A♠');
  assert.equal(cardLabel(card(10, 'diamonds')), '10♦');
  assert.equal(cardLabel(null), '');
});

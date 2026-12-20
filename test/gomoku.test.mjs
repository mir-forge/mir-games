import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GOMOKU_BLACK,
  GOMOKU_SIZE,
  GOMOKU_WHITE,
  candidateCells,
  chooseAiMove,
  createGomokuState,
  findWinLine,
  opponentOf,
  patternScore,
  placeStone,
  scoreAt
} from '../src/shared/gomoku-logic.js';

const idx = (x, y, size = GOMOKU_SIZE) => y * size + x;

/** 按顺序落子（跳过已占的格子），返回最终 state。 */
function play(state, points) {
  let s = state;
  for (const [x, y] of points) s = placeStone(s, idx(x, y));
  return s;
}

test('五子棋：初始状态（15x15、黑先、空棋盘）', () => {
  const s = createGomokuState();
  assert.equal(s.size, GOMOKU_SIZE);
  assert.equal(s.board.length, 225);
  assert.equal(s.board.every((v) => v === 0), true);
  assert.equal(s.turn, GOMOKU_BLACK);
  assert.equal(s.over, false);
  assert.equal(s.winner, 0);
  assert.equal(s.mode, 'ai');
  assert.equal(s.aiSide, GOMOKU_WHITE);
  assert.equal(opponentOf(GOMOKU_BLACK), GOMOKU_WHITE);
  assert.equal(opponentOf(GOMOKU_WHITE), GOMOKU_BLACK);
});

test('五子棋：横向五连获胜', () => {
  const s0 = createGomokuState({ mode: 'pvp' });
  // 黑：0..4 列；白：0..3 列（第 4 列还没落）
  let s = s0;
  for (let i = 0; i < 4; i += 1) {
    s = placeStone(s, idx(i, 7));
    assert.equal(s.winner, 0);
    s = placeStone(s, idx(i, 8));
  }
  assert.equal(s.turn, GOMOKU_BLACK);
  s = placeStone(s, idx(4, 7));
  assert.equal(s.winner, GOMOKU_BLACK);
  assert.equal(s.over, true);
  assert.equal(s.winLine.length, 5);
  assert.deepEqual(s.winLine, [idx(0, 7), idx(1, 7), idx(2, 7), idx(3, 7), idx(4, 7)]);
});

test('五子棋：竖向五连获胜', () => {
  let s = createGomokuState({ mode: 'pvp' });
  for (let i = 0; i < 4; i += 1) {
    s = placeStone(s, idx(3, i));
    s = placeStone(s, idx(4, i));
  }
  s = placeStone(s, idx(3, 4));
  assert.equal(s.winner, GOMOKU_BLACK);
  assert.deepEqual(s.winLine, [idx(3, 0), idx(3, 1), idx(3, 2), idx(3, 3), idx(3, 4)]);
});

test('五子棋：主对角线（↘）五连获胜', () => {
  let s = createGomokuState({ mode: 'pvp' });
  for (let i = 0; i < 4; i += 1) {
    s = placeStone(s, idx(i, i));
    s = placeStone(s, idx(i + 1, i));
  }
  s = placeStone(s, idx(4, 4));
  assert.equal(s.winner, GOMOKU_BLACK);
  assert.deepEqual(s.winLine, [idx(0, 0), idx(1, 1), idx(2, 2), idx(3, 3), idx(4, 4)]);
});

test('五子棋：副对角线（↗）五连获胜（白棋也能赢）', () => {
  let s = createGomokuState({ mode: 'pvp' });
  // 白：(4,0),(3,1),(2,2),(1,3),(0,4) 是 ↗ 方向（x 减、y 增）
  // 黑：(10,10),(11,10),(12,10),(13,10) 横向 4 连，不构成胜利
  const whites = [[4, 0], [3, 1], [2, 2], [1, 3]];
  const blacks = [[10, 10], [11, 10], [12, 10], [13, 10]];
  for (let i = 0; i < 4; i += 1) {
    s = placeStone(s, idx(blacks[i][0], blacks[i][1]));
    s = placeStone(s, idx(whites[i][0], whites[i][1]));
  }
  s = placeStone(s, idx(0, 14)); // 黑补一手（不连五），轮到白
  assert.equal(s.turn, GOMOKU_WHITE);
  assert.equal(s.winner, 0);
  s = placeStone(s, idx(0, 4));
  assert.equal(s.winner, GOMOKU_WHITE);
  assert.equal(s.winLine.length, 5);
  assert.deepEqual([...s.winLine].sort((a, b) => a - b), [idx(4, 0), idx(3, 1), idx(2, 2), idx(1, 3), idx(0, 4)].sort((a, b) => a - b));
});

test('五子棋：四连不算赢，长连（六子）算赢，且只判刚落下的那颗子', () => {
  let s = createGomokuState({ mode: 'pvp' });
  for (let i = 0; i < 4; i += 1) {
    s = placeStone(s, idx(i, 5));
    s = placeStone(s, idx(i, 6));
  }
  assert.equal(s.winner, 0, '四连还没赢');
  assert.equal(s.over, false);

  // 另一块棋盘：黑在 0..5 连成 6 颗（长连）→ 第 5 颗落下时就赢了
  let t = createGomokuState({ mode: 'pvp' });
  for (let i = 0; i < 4; i += 1) {
    t = placeStone(t, idx(i, 1));
    t = placeStone(t, idx(i, 12));
  }
  t = placeStone(t, idx(4, 1));
  assert.equal(t.winner, GOMOKU_BLACK);
  assert.equal(t.winLine.length, 5, '落第 5 颗时正好五连');

  // findWinLine 直接测六连
  const board = new Array(225).fill(0);
  for (let x = 0; x < 6; x += 1) board[idx(x, 3)] = GOMOKU_BLACK;
  const line = findWinLine(board, GOMOKU_SIZE, idx(5, 3), GOMOKU_BLACK);
  assert.equal(line.length, 6);
  assert.equal(findWinLine(board, GOMOKU_SIZE, idx(2, 3), GOMOKU_BLACK).length, 6, '从中间任意一颗看也是 6 连');
  assert.equal(findWinLine(board, GOMOKU_SIZE, idx(2, 3), GOMOKU_WHITE), null, '看的是白棋 → 没连');
});

test('五子棋：非法落子被忽略（已有子 / 越界 / 已结束）', () => {
  let s = createGomokuState({ mode: 'pvp' });
  s = placeStone(s, idx(7, 7));
  const after = placeStone(s, idx(7, 7));
  assert.equal(after, s, '已有子的格子不能再落');
  assert.equal(placeStone(s, -1), s);
  assert.equal(placeStone(s, 999), s);
  assert.equal(placeStone(s, 1.5), s);

  // 已结束（有人五连）后落子无效
  let t = createGomokuState({ mode: 'pvp' });
  for (let i = 0; i < 4; i += 1) {
    t = placeStone(t, idx(i, 0));
    t = placeStone(t, idx(i, 14));
  }
  t = placeStone(t, idx(4, 0));
  assert.equal(t.over, true);
  assert.equal(placeStone(t, idx(9, 9)), t);
});

test('五子棋：棋型分值（五连 > 活四 > 冲四 > 活三）', () => {
  assert.ok(patternScore(5, 0) > patternScore(4, 2));
  assert.ok(patternScore(4, 2) > patternScore(4, 1));
  assert.ok(patternScore(4, 1) > patternScore(3, 2));
  assert.ok(patternScore(3, 2) > patternScore(3, 1));
  assert.ok(patternScore(3, 1) > patternScore(2, 2));
  assert.ok(patternScore(2, 2) > patternScore(1, 2));
  assert.equal(patternScore(4, 0), 0, '两端都被堵死不算威胁');
});

test('五子棋：scoreAt 能识别「落子即成五」和「活三」', () => {
  const board = new Array(225).fill(0);
  // 黑：(3,7)(4,7)(5,7)(6,7) → 在 (2,7) 或 (7,7) 落子都能成五
  for (let x = 3; x <= 6; x += 1) board[idx(x, 7)] = GOMOKU_BLACK;
  assert.ok(scoreAt(board, GOMOKU_SIZE, idx(2, 7), GOMOKU_BLACK) >= 10_000_000, '落子即成五');
  assert.ok(scoreAt(board, GOMOKU_SIZE, idx(7, 7), GOMOKU_BLACK) >= 10_000_000, '另一端也能成五');
  assert.equal(scoreAt(board, GOMOKU_SIZE, idx(3, 7), GOMOKU_BLACK), 0, '已有子的格子分值 0');

  // 活三：黑 (4,4)(5,4)(6,4)，两端空 → 落在 (3,4) 是活四
  const b2 = new Array(225).fill(0);
  for (let x = 4; x <= 6; x += 1) b2[idx(x, 4)] = GOMOKU_BLACK;
  const s = scoreAt(b2, GOMOKU_SIZE, idx(3, 4), GOMOKU_BLACK);
  assert.ok(s >= 1_000_000, '活四应该 >= openFour 档');
});

test('五子棋 AI：自己有连四时直接成五取胜', () => {
  let s = createGomokuState({ mode: 'ai', aiSide: GOMOKU_WHITE });
  // 黑（人类）先手；白（AI）在 (5,5)..(8,5) 连了四颗，两端都空
  const seq = [
    [0, 0], [5, 5],
    [0, 1], [6, 5],
    [0, 2], [7, 5],
    [0, 3], [8, 5],
    [14, 14]
  ];
  for (const [x, y] of seq) s = placeStone(s, idx(x, y));
  assert.equal(s.turn, GOMOKU_WHITE, '轮到 AI');
  assert.equal(s.winner, 0, '黑棋只有竖着的四连，还没赢');
  const move = chooseAiMove(s);
  assert.ok(move === idx(4, 5) || move === idx(9, 5), 'AI 应该走成五的那一手');
  const after = placeStone(s, move);
  assert.equal(after.winner, GOMOKU_WHITE);
});

test('五子棋 AI：对手连四时必定堵（不会去忙自己的）', () => {
  let s = createGomokuState({ mode: 'ai', aiSide: GOMOKU_WHITE });
  // 黑（人类）在 (5,8)..(8,8) 连了四颗，两端空；白在别处随便放四颗
  const seq = [
    [5, 8], [1, 1],
    [6, 8], [1, 2],
    [7, 8], [1, 3],
    [8, 8], [2, 2],
    [14, 14]
  ];
  for (const [x, y] of seq) s = placeStone(s, idx(x, y));
  assert.equal(s.turn, GOMOKU_WHITE);
  const move = chooseAiMove(s);
  assert.ok(move === idx(4, 8) || move === idx(9, 8), `AI 应该堵在 (4,8) 或 (9,8)，实际 ${move}`);
  const after = placeStone(s, move);
  assert.equal(after.winner, 0, '堵住之后黑棋没有连五');
});

test('五子棋 AI：空棋盘走天元，且同一局面永远同一手（确定性）', () => {
  const empty = createGomokuState({ mode: 'ai', aiSide: GOMOKU_BLACK });
  assert.deepEqual(candidateCells(empty), [idx(7, 7)]);
  assert.equal(chooseAiMove(empty), idx(7, 7));

  const s1 = placeStone(createGomokuState({ mode: 'ai', aiSide: GOMOKU_WHITE }), idx(7, 7));
  const a = chooseAiMove(s1);
  const b = chooseAiMove(s1);
  assert.equal(a, b, '同局面同一手');
  assert.ok(a >= 0 && a < 225);
  assert.equal(s1.board[a], 0, 'AI 只会挑空点');
  assert.equal(chooseAiMove({ ...s1, over: true }), -1, '已结束返回 -1');
});

test('五子棋 AI：候选点只取已有棋子周围 2 格内，不会满盘乱走', () => {
  const s = placeStone(createGomokuState({ mode: 'ai', aiSide: GOMOKU_WHITE }), idx(7, 7));
  const cands = candidateCells(s);
  assert.ok(cands.length > 0 && cands.length <= 25, `候选点数量合理（实际 ${cands.length}）`);
  for (const c of cands) {
    const x = c % GOMOKU_SIZE;
    const y = Math.floor(c / GOMOKU_SIZE);
    assert.ok(Math.abs(x - 7) <= 2 && Math.abs(y - 7) <= 2, '候选点都在已有棋子 2 格内');
  }
});

test('五子棋：棋盘下满且无人连五 → 和棋', () => {
  // 5x5 小棋盘：每行 4 个同色 + 1 个异色，行列斜都没有五连；最后一格 (4,4) 留给白棋
  const size = 5;
  const pattern = [
    [1, 1, 1, 1, 2],
    [2, 2, 2, 2, 1],
    [1, 1, 1, 1, 2],
    [2, 2, 2, 2, 1],
    [1, 1, 1, 1, 0]
  ];
  const board = pattern.flat();
  let s = createGomokuState({ mode: 'pvp', size });
  s = { ...s, board, turn: GOMOKU_WHITE, moves: new Array(24).fill(0) };
  const filled = placeStone(s, 24);
  assert.equal(filled.board.every((v) => v !== 0), true, '棋盘已满');
  assert.equal(filled.winner, 0, '没人连五');
  assert.equal(filled.draw, true);
  assert.equal(filled.over, true);
  assert.equal(placeStone(filled, 0), filled, '和棋之后不能再落子');
});

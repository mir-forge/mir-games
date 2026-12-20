import test from 'node:test';
import assert from 'node:assert/strict';

import {
  G2048_SIZE,
  G2048_WIN_TILE,
  applyMove,
  canUndo,
  createG2048State,
  emptyBoard,
  emptyCells,
  hasMoves,
  maxTile,
  moveBoard,
  slideLine,
  spawnTile,
  undoMove
} from '../src/shared/g2048-logic.js';
import { mulberry32 } from '../src/shared/rng.js';

test('2048：一行内的合并只发生一次（不会连锁合并）', () => {
  assert.deepEqual(slideLine([2, 2, 2, 2]).line, [4, 4, 0, 0], '[2,2,2,2] → [4,4,0,0]');
  assert.equal(slideLine([2, 2, 2, 2]).gained, 8);
  assert.equal(slideLine([2, 2, 2, 2]).merges, 2);

  assert.deepEqual(slideLine([4, 4, 8, 8]).line, [8, 16, 0, 0]);
  assert.deepEqual(slideLine([2, 2, 4, 0]).line, [4, 4, 0, 0], '新合成的 4 不会在这一步继续和后面的 4 合并');
  assert.deepEqual(slideLine([2, 4, 4, 0]).line, [2, 8, 0, 0]);
  assert.deepEqual(slideLine([2, 0, 2, 4]).line, [4, 4, 0, 0], '空格被压缩后再合并');
  assert.deepEqual(slideLine([4, 2, 2, 0]).line, [4, 4, 0, 0]);
  assert.deepEqual(slideLine([0, 0, 0, 2]).line, [2, 0, 0, 0]);
  assert.deepEqual(slideLine([0, 0, 0, 0]).line, [0, 0, 0, 0]);
  assert.equal(slideLine([0, 0, 0, 0]).gained, 0);
  assert.deepEqual(slideLine([8, 4, 2, 1]).line, [8, 4, 2, 1], '没有相邻同值就不动');
});

test('2048：四个方向滑动（上下左右）都正确，且原棋盘不被修改', () => {
  const board = [
    [2, 2, 0, 0],
    [4, 0, 4, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 2]
  ];
  const snapshot = JSON.stringify(board);

  const left = moveBoard(board, 'left');
  assert.deepEqual(left.board[0], [4, 0, 0, 0]);
  assert.deepEqual(left.board[1], [8, 0, 0, 0]);
  assert.deepEqual(left.board[3], [2, 0, 0, 0]);
  assert.equal(left.moved, true);
  assert.equal(left.gained, 4 + 8);

  const right = moveBoard(board, 'right');
  assert.deepEqual(right.board[0], [0, 0, 0, 4]);
  assert.deepEqual(right.board[1], [0, 0, 0, 8]);
  assert.deepEqual(right.board[3], [0, 0, 0, 2]);

  const up = moveBoard(board, 'up');
  // 第 0 列：2,4,0,0 → [2,4,0,0]；第 3 列：0,0,0,2 → [2,0,0,0]
  assert.deepEqual(up.board.map((r) => r[0]), [2, 4, 0, 0]);
  assert.deepEqual(up.board.map((r) => r[3]), [2, 0, 0, 0]);

  const down = moveBoard(board, 'down');
  assert.deepEqual(down.board.map((r) => r[0]), [0, 0, 2, 4]);
  assert.deepEqual(down.board.map((r) => r[3]), [0, 0, 0, 2]);

  assert.equal(JSON.stringify(board), snapshot, '原棋盘不被修改（纯函数）');
  assert.throws(() => moveBoard(board, 'diagonal'), /未知的方向/);
});

test('2048：走不动的方向不生成新方块、不计步数', () => {
  const board = [
    [2, 4, 8, 16],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ];
  const res = moveBoard(board, 'left');
  assert.equal(res.moved, false);
  assert.equal(res.gained, 0);

  const state = { size: 4, board, score: 10, moves: 3, reached2048: false, over: false, history: [] };
  const same = applyMove(state, 'left', { rng: mulberry32(1) });
  assert.equal(same, state, '棋盘没变 → 原样返回（不刷方块）');
  assert.equal(same.moves, 3);
});

test('2048：applyMove 合并计分 + 生成新方块 + 记录 undo 快照', () => {
  const state = {
    size: 4,
    board: [
      [2, 2, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0]
    ],
    score: 0,
    moves: 0,
    reached2048: false,
    over: false,
    history: []
  };
  const next = applyMove(state, 'left', { rng: mulberry32(42) });
  assert.equal(next.score, 4);
  assert.equal(next.moves, 1);
  assert.equal(emptyCells(next.board).length, 14, '合并出 1 格 + 新生成 1 格 → 空 14 格');
  assert.equal(next.history.length, 1);
  assert.equal(canUndo(next), true);
  assert.equal(state.score, 0, '原 state 不被修改');

  const back = undoMove(next);
  assert.deepEqual(back.board, state.board);
  assert.equal(back.score, 0);
  assert.equal(back.moves, 0);
  assert.equal(canUndo(back), false);
  assert.equal(undoMove(back), back, '没有历史时原样返回');
});

test('2048：新生成的方块只会是 2 或 4，且落在空格上', () => {
  const board = emptyBoard();
  board[0][0] = 8;
  for (let seed = 1; seed <= 40; seed += 1) {
    const { board: next, spawned } = spawnTile(board, mulberry32(seed));
    assert.ok(spawned, '棋盘没满就应该生成方块');
    assert.ok(spawned.value === 2 || spawned.value === 4);
    assert.equal(next[spawned.y][spawned.x], spawned.value);
    assert.equal(board[spawned.y][spawned.x], 0, '只落在空格上');
  }
  // 4 的概率约 10%：40 个种子里至少出现一次 4，也至少出现一次 2
  const values = new Set();
  for (let seed = 1; seed <= 40; seed += 1) values.add(spawnTile(board, mulberry32(seed)).spawned.value);
  assert.deepEqual([...values].sort(), [2, 4]);

  const full = [
    [2, 4, 8, 16],
    [4, 8, 16, 32],
    [8, 16, 32, 64],
    [16, 32, 64, 128]
  ];
  const res = spawnTile(full, mulberry32(1));
  assert.equal(res.spawned, null);
  assert.deepEqual(res.board, full);
});

test('2048：无路可走判定（满盘且无相邻同值）与 maxTile', () => {
  const stuck = [
    [2, 4, 8, 16],
    [4, 8, 16, 32],
    [8, 16, 32, 64],
    [16, 32, 64, 128]
  ];
  assert.equal(hasMoves(stuck), false);
  assert.equal(maxTile(stuck), 128);

  const withGap = stuck.map((r) => r.slice());
  withGap[3][3] = 0;
  assert.equal(hasMoves(withGap), true);

  const mergeable = [
    [2, 2, 8, 16],
    [4, 8, 16, 32],
    [8, 16, 32, 64],
    [16, 32, 64, 128]
  ];
  assert.equal(hasMoves(mergeable), true);

  const vertical = [
    [2, 4, 8, 16],
    [2, 8, 16, 32],
    [8, 16, 32, 64],
    [16, 32, 64, 128]
  ];
  assert.equal(hasMoves(vertical), true, '竖直相邻同值也算有走法');

  const state = { size: 4, board: stuck, score: 0, moves: 0, reached2048: false, over: false, history: [] };
  // 满盘但还能合：走一步之后才判 over
  const dead = applyMove({ ...state, board: stuck.map((r) => r.slice()) }, 'left');
  assert.equal(dead.over, true);
});

test('2048：达成 2048 会置 reached2048 标记，且游戏可以继续', () => {
  const state = {
    size: 4,
    board: [
      [1024, 1024, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0]
    ],
    score: 0,
    moves: 0,
    reached2048: false,
    over: false,
    history: []
  };
  const next = applyMove(state, 'left', { rng: mulberry32(7) });
  assert.equal(maxTile(next.board), G2048_WIN_TILE);
  assert.equal(next.reached2048, true);
  assert.equal(next.over, false, '达成 2048 不结束游戏（可以继续玩）');
  assert.equal(next.score, 2048);
  // 继续玩：状态仍然是可移动的
  assert.equal(hasMoves(next.board), true);
});

test('2048：初始状态有 2 个方块，尺寸为 4x4', () => {
  const s = createG2048State({ rng: mulberry32(9) });
  assert.equal(s.size, G2048_SIZE);
  assert.equal(s.board.length, 4);
  assert.equal(s.board.flat().filter((v) => v !== 0).length, 2);
  assert.equal(s.score, 0);
  assert.equal(s.over, false);
  assert.equal(s.history.length, 0);
  assert.equal(emptyCells(s.board).length, 14);
});

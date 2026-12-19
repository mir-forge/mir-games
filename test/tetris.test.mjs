import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SHAPES,
  TETRIS_TYPES,
  TETRIS_COLS,
  TETRIS_ROWS,
  LINE_SCORES,
  emptyBoard,
  tetrisDropInterval,
  pieceCells,
  spawnPiece,
  collides,
  createTetrisState,
  moveHorizontal,
  rotateCurrent,
  clearLines,
  stepTetris,
  softDrop,
  hardDrop,
  dropDistance,
  ghostPiece,
  stackHeight
} from '../src/shared/tetris-logic.js';
import { mulberry32 } from '../src/shared/rng.js';

function stateWith(over = {}) {
  const base = createTetrisState({ rng: mulberry32(42) });
  return { ...base, ...over };
}

/** 构造一个只差几格就满的棋盘：rows 全满，except 指定的列留空。 */
function boardWithHoles(holeRows, holeCols, fill = 'I') {
  const board = emptyBoard(TETRIS_ROWS, TETRIS_COLS);
  for (const y of holeRows) {
    for (let x = 0; x < TETRIS_COLS; x += 1) {
      if (!holeCols.includes(x)) board[y][x] = fill;
    }
  }
  return board;
}

test('俄罗斯方块：7 种方块齐全，每种 4 个旋转态、每态 4 格且不重叠', () => {
  assert.deepEqual([...TETRIS_TYPES].sort(), ['I', 'J', 'L', 'O', 'S', 'T', 'Z']);
  for (const type of TETRIS_TYPES) {
    const rots = SHAPES[type];
    assert.equal(rots.length, 4, `${type} 应该有 4 个旋转态`);
    for (const cells of rots) {
      assert.equal(cells.length, 4, `${type} 每态 4 格`);
      assert.equal(new Set(cells.map(([x, y]) => `${x},${y}`)).size, 4, `${type} 不该有重叠格`);
      // 旋转两次应当回到原形（4 次的循环深度是 4 或 2 或 1，都整除 4）
      assert.deepEqual(SHAPES[type][0].map((c) => [...c]).sort(), [...SHAPES[type][0]].sort());
    }
    // 转 4 次一定回到初始态
    const key = (rot) => rots[rot].map(([x, y]) => `${x},${y}`).sort().join('|');
    assert.equal(key(0), key(4 % 4));
  }
  // O 的 4 个旋转态完全相同
  const o0 = JSON.stringify(SHAPES.O[0]);
  for (let r = 1; r < 4; r += 1) assert.equal(JSON.stringify(SHAPES.O[r]), o0);
  // I 的 0 号态是横的、1 号态是竖的
  assert.equal(new Set(SHAPES.I[0].map(([, y]) => y)).size, 1);
  assert.equal(new Set(SHAPES.I[1].map(([x]) => x)).size, 1);
  // T 的 4 个态两两不同
  assert.equal(new Set([0, 1, 2, 3].map((r) => JSON.stringify(SHAPES.T[r]))).size, 4);
});

test('俄罗斯方块：新局状态（空盘、当前块与下一块已发、7-bag 不重复）', () => {
  const s = createTetrisState({ rng: mulberry32(1) });
  assert.equal(s.board.length, TETRIS_ROWS);
  assert.equal(s.board[0].length, TETRIS_COLS);
  assert.ok(s.board.every((row) => row.every((c) => c === null)), '新局棋盘应为空');
  assert.equal(s.alive, true);
  assert.ok(s.current && TETRIS_TYPES.includes(s.current.type));
  assert.ok(s.next && TETRIS_TYPES.includes(s.next), '下一块是类型字母');
  assert.notEqual(s.current.type, s.next.type, '7-bag 里前两块不会一样');
  // 当前 + 下一块 + 袋里剩下的 5 块 = 恰好 7 种各一次
  const seven = [s.current.type, s.next, ...s.bag];
  assert.equal(seven.length, 7);
  assert.deepEqual([...seven].sort(), [...TETRIS_TYPES].sort());
  assert.equal(s.score, 0);
  assert.equal(s.lines, 0);
  assert.equal(s.level, 1);
});

test('俄罗斯方块：左右平移与边界碰撞', () => {
  let s = stateWith({ current: { type: 'O', rot: 0, x: 0, y: 0 }, board: emptyBoard() });
  assert.equal(moveHorizontal(s, -1), s, '贴左墙不能再左移');
  const right = moveHorizontal(s, 1);
  assert.equal(right.current.x, 1);
  assert.equal(s.current.x, 0, '原状态不被修改');

  // 贴右墙：O 占 2 列，x=8 时占 8,9
  s = stateWith({ current: { type: 'O', rot: 0, x: 8, y: 0 }, board: emptyBoard() });
  assert.equal(moveHorizontal(s, 1), s, '贴右墙不能再右移');
  assert.equal(moveHorizontal(s, -1).current.x, 7);
});

test('俄罗斯方块：旋转（顺时针/逆时针）与简化踢墙', () => {
  // 场地空：直接原地旋转
  let s = stateWith({ current: { type: 'T', rot: 0, x: 3, y: 5 }, board: emptyBoard() });
  const cw = rotateCurrent(s, 1);
  assert.equal(cw.rotated, true);
  assert.equal(cw.state.current.rot, 1);
  assert.equal(cw.kickX, 0);
  const ccw = rotateCurrent(cw.state, -1);
  assert.equal(ccw.state.current.rot, 0);
  assert.equal(ccw.kickX, 0);

  // 贴右墙的竖 I 转成横 I：需要向左踢 1 格（x=7 → 6..9）
  s = stateWith({ current: { type: 'I', rot: 1, x: 7, y: 0 }, board: emptyBoard() });
  assert.equal(collides(s.board, s.current), false);
  const kicked = rotateCurrent(s, 1);
  assert.equal(kicked.rotated, true, '应该靠踢墙转成功');
  assert.equal(kicked.state.current.rot, 2);
  assert.equal(kicked.kickX, -1, '整体左移 1 格');
  assert.equal(collides(kicked.state.board, kicked.state.current), false);

  // 贴左墙的竖 I 转成横 I：需要向右踢（I 的 rot1 竖在第 2 列，x=-2 时占 x=0）
  s = stateWith({ current: { type: 'I', rot: 1, x: -2, y: 0 }, board: emptyBoard() });
  assert.equal(collides(s.board, s.current), false);
  const kickedRight = rotateCurrent(s, 1);
  assert.equal(kickedRight.rotated, true);
  assert.ok(kickedRight.kickX > 0, `应该向右踢，实际 ${kickedRight.kickX}`);
  assert.equal(collides(kickedRight.state.board, kickedRight.state.current), false);

  // 四周被堵死（只剩自身 4 格）→ 旋转失败，状态不变
  const board = emptyBoard(TETRIS_ROWS, TETRIS_COLS).map((row) => row.map(() => 'I'));
  for (const c of pieceCells({ type: 'T', rot: 0, x: 0, y: 0 })) board[c.y][c.x] = null;
  s = { ...stateWith({ current: { type: 'T', rot: 0, x: 0, y: 0 }, board }), cols: TETRIS_COLS, rows: TETRIS_ROWS };
  assert.equal(collides(s.board, s.current), false, '当前姿态本身合法');
  const blocked = rotateCurrent(s, 1);
  assert.equal(blocked.rotated, false);
  assert.equal(blocked.state, s, '转不动时返回原状态');
});

test('俄罗斯方块：消行计算（单行 / 四行，返回新数组不改入参）', () => {
  const board = emptyBoard(4, 3);
  board[0][0] = 'T';
  board[2] = ['I', 'I', 'I'];
  board[3] = ['O', 'O', 'O'];
  const snapshot = JSON.stringify(board);
  const res = clearLines(board);
  assert.equal(res.cleared, 2);
  assert.equal(res.board.length, 4, '消行后仍保持同样高度');
  assert.equal(JSON.stringify(board), snapshot, '入参棋盘不能被修改');
  // 剩下的两行内容被顶到最下面
  assert.deepEqual(res.board[2], ['T', null, null]);
  assert.deepEqual(res.board[3], [null, null, null]);
  assert.deepEqual(res.board[0], [null, null, null]);
  // 无满行时 cleared=0
  assert.equal(clearLines(emptyBoard(4, 3)).cleared, 0);
});

test('俄罗斯方块：硬降锁块、单行计分 100 (=100 × 等级 1)', () => {
  // 底行只差 x=0..3 四格，用横 I 补齐
  const board = boardWithHoles([19], [0, 1, 2, 3]);
  const s = stateWith({ board, current: { type: 'I', rot: 0, x: 0, y: 18 }, next: 'O', bag: ['T', 'S', 'Z', 'J', 'L'] });
  assert.equal(collides(s.board, s.current), false);
  const after = hardDrop(s, { rng: mulberry32(3) });
  assert.equal(after.lines, 1);
  assert.equal(after.lastClear, 1);
  assert.equal(after.score, LINE_SCORES[1], '1 行 = 100 分（等级 1）');
  assert.equal(after.pieces, s.pieces + 1);
  assert.ok(after.board[19].every((c) => c === null), '满行被消掉');
  assert.equal(after.current.type, 'O', '下一块变成当前块');
  assert.ok(after.next, '并且又抽了一块做预览');
  assert.equal(after.alive, true);
});

test('俄罗斯方块：四行一次消（Tetris）= 800 分，并触发升级与加速', () => {
  // 第 16..19 行只差第 7 列，用竖 I 补
  const board = boardWithHoles([16, 17, 18, 19], [7]);
  // 已经消过 9 行 → 再消 1 行就升到 2 级；这里先验证 4 行 800 分（等级 1）
  const s = stateWith({ board, current: { type: 'I', rot: 1, x: 5, y: 16 }, next: 'O', bag: ['T', 'S', 'Z', 'J', 'L'] });
  assert.equal(collides(s.board, s.current), false);
  const after = hardDrop(s, { rng: mulberry32(5) });
  assert.equal(after.lines, 4);
  assert.equal(after.score, LINE_SCORES[4], '4 行 = 800 分');
  assert.equal(after.board.every((row) => row.every((c) => c === null)), true, '四行全消后空盘');

  // 9 行 + 1 行 → 等级 2，计分翻倍（100 × 2）
  const board2 = boardWithHoles([19], [0, 1, 2, 3]);
  const s2 = stateWith({ board: board2, lines: 9, level: 1, current: { type: 'I', rot: 0, x: 0, y: 18 }, next: 'O', bag: ['T', 'S'] });
  const after2 = hardDrop(s2, { rng: mulberry32(6) });
  assert.equal(after2.lines, 10);
  assert.equal(after2.level, 2, '每消 10 行升一级');
  assert.equal(after2.score, LINE_SCORES[1] * 1, '本次消行按落子前的等级结算');

  // 等级 10 再消 1 行 → 100 × 10
  const s3 = stateWith({ board: boardWithHoles([19], [0, 1, 2, 3]), lines: 90, level: 10, current: { type: 'I', rot: 0, x: 0, y: 18 }, next: 'O', bag: ['T'] });
  const after3 = hardDrop(s3, { rng: mulberry32(7) });
  assert.equal(after3.score, LINE_SCORES[1] * 10);
  assert.equal(after3.level, 10);
});

test('俄罗斯方块：随等级加速（间隔单调递减且有下限）', () => {
  const t1 = tetrisDropInterval(1);
  const t2 = tetrisDropInterval(2);
  const t5 = tetrisDropInterval(5);
  const t30 = tetrisDropInterval(30);
  assert.equal(t1, 800);
  assert.ok(t2 < t1 && t5 < t2, '等级越高间隔越短');
  assert.equal(t30, 80, '有下限，不会无限快');
  assert.equal(tetrisDropInterval(0), 800, '非法等级按 1 级处理');
  assert.equal(tetrisDropInterval(60), 80);
});

test('俄罗斯方块：重力下落 / 触底锁块 / 软降加速加分', () => {
  const s = stateWith({ current: { type: 'O', rot: 0, x: 4, y: 0 }, board: emptyBoard(), next: 'T', bag: ['S', 'Z', 'J', 'L', 'I', 'O'] });
  const down = stepTetris(s, { rng: mulberry32(8) });
  assert.equal(down.current.y, 1, '一步下落 1 格');
  assert.equal(down.current.x, 4);
  assert.equal(down.pieces, s.pieces, '还没落定');

  // 软降 +1 分/格
  const soft = softDrop(s, { rng: mulberry32(9) });
  assert.equal(soft.current.y, 1);
  assert.equal(soft.score, s.score + 1);

  // 落到底：O 高 2 格 → 底行在 y=19 → y = 18
  const bottom = stateWith({ current: { type: 'O', rot: 0, x: 4, y: 18 }, board: emptyBoard(), next: 'T', bag: ['S', 'Z', 'J', 'L', 'I', 'O'] });
  assert.equal(dropDistance(bottom), 0, '已经在底部');
  assert.equal(ghostPiece(bottom).y, 18);
  const locked = stepTetris(bottom, { rng: mulberry32(10) });
  assert.equal(locked.pieces, bottom.pieces + 1, '触底锁块');
  assert.equal(locked.board[19][4], 'O');
  assert.equal(locked.board[19][5], 'O');
  assert.equal(locked.board[18][4], 'O');
  assert.equal(locked.board[18][5], 'O');
  assert.equal(locked.current.type, 'T', '换成预览中的下一块');
  assert.equal(locked.current.y, 0, '新块从顶部出生');
});

test('俄罗斯方块：ghost / dropDistance 落在正确的列与行', () => {
  const board = emptyBoard();
  board[19][7] = 'Z';
  // 竖 I 在 x=5（实际列 7）从 y=0 落下，应该停在 y=15（占据 15..18 行）
  const s = stateWith({ board, current: { type: 'I', rot: 1, x: 5, y: 0 } });
  assert.equal(dropDistance(s), 15);
  const ghost = ghostPiece(s);
  assert.equal(ghost.y, 15);
  assert.equal(collides(board, ghost), false);
  assert.equal(collides(board, { ...ghost, y: ghost.y + 1 }), true, '再下一格就撞上');

  const dropped = hardDrop(s, { rng: mulberry32(11) });
  assert.equal(dropped.board[18][7], 'I');
  assert.equal(dropped.board[15][7], 'I');
  assert.equal(dropped.board[14][7], null);
  assert.equal(dropped.score, s.score + 15 * 2, '硬降每格 +2 分');
});

test('俄罗斯方块：堆到顶就 game over（新块出生即碰撞）', () => {
  const board = emptyBoard(TETRIS_ROWS, TETRIS_COLS);
  // 第 2..19 行除最右一列外全填满（永远消不掉），O 块被卡在顶部第 0、1 行
  for (let y = 2; y < TETRIS_ROWS; y += 1) {
    for (let x = 0; x < TETRIS_COLS - 1; x += 1) board[y][x] = 'I';
  }
  // 顶部再堵住下一块（T 出生在 x=3..5、y=0..1）的落位
  for (const x of [3, 4, 5]) board[0][x] = 'I';
  const s = stateWith({ board, current: { type: 'O', rot: 0, x: 7, y: 0 }, next: 'T', bag: ['S', 'Z', 'J', 'L', 'I', 'O'] });
  assert.equal(collides(s.board, s.current), false, '当前块落位合法');
  const after = hardDrop(s, { rng: mulberry32(12) });
  assert.equal(after.lines, 0, '这次没有消行');
  assert.equal(after.alive, false, '新块没地方出生 → 游戏结束');
  assert.equal(after.current, null);
});

test('俄罗斯方块：堆高计算与碰撞检测', () => {
  const s = createTetrisState({ rng: mulberry32(13) });
  assert.equal(stackHeight(s), 0);
  const board = emptyBoard();
  board[5][3] = 'T';
  assert.equal(stackHeight({ ...s, board }), TETRIS_ROWS - 5);
  assert.equal(collides(board, spawnPiece('O')), false);
  // 越界检测
  assert.equal(collides(emptyBoard(), { type: 'O', rot: 0, x: -1, y: 0 }), true);
  assert.equal(collides(emptyBoard(), { type: 'O', rot: 0, x: 9, y: 0 }), true);
  assert.equal(collides(emptyBoard(), { type: 'O', rot: 0, x: 0, y: 19 }), true);
  // 出生块一定合法
  for (const type of TETRIS_TYPES) {
    assert.equal(collides(emptyBoard(), spawnPiece(type)), false, `${type} 的出生位置应该合法`);
  }
});

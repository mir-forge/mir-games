import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MINESWEEPER_LEVELS,
  MINESWEEPER_LEVEL_IDS,
  chordReveal,
  createMinesweeperState,
  floodReveal,
  isLost,
  isWon,
  levelConfig,
  neighbors,
  placeMines,
  remainingMines,
  revealAllMines,
  revealCell,
  toggleFlag
} from '../src/shared/minesweeper-logic.js';
import { mulberry32 } from '../src/shared/rng.js';

/** 手工造一个已布雷的局面（绕过随机，方便断言）。 */
function riggedState(level, mineIndexes) {
  const base = createMinesweeperState(level);
  const mineSet = new Set(mineIndexes);
  const cells = base.cells.map((c, i) => ({ ...c, mine: mineSet.has(i), adjacent: 0 }));
  for (let i = 0; i < cells.length; i += 1) {
    if (cells[i].mine) continue;
    cells[i].adjacent = neighbors(i, base.rows, base.cols).filter((n) => cells[n].mine).length;
  }
  return { ...base, cells, placed: true, mines: mineSet.size };
}

test('扫雷：三档难度配置与初始状态', () => {
  assert.deepEqual([...MINESWEEPER_LEVEL_IDS], ['beginner', 'intermediate', 'expert']);
  assert.deepEqual([levelConfig('beginner').rows, levelConfig('beginner').cols, levelConfig('beginner').mines], [9, 9, 10]);
  assert.deepEqual([levelConfig('intermediate').rows, levelConfig('intermediate').cols, levelConfig('intermediate').mines], [16, 16, 40]);
  assert.deepEqual([levelConfig('expert').rows, levelConfig('expert').cols, levelConfig('expert').mines], [16, 30, 99]);
  assert.throws(() => levelConfig('nightmare'), /未知的扫雷难度/);

  const s = createMinesweeperState('beginner');
  assert.equal(s.cells.length, 81);
  assert.equal(s.placed, false, '首点之前不布雷');
  assert.equal(s.cells.every((c) => !c.mine && !c.revealed), true);
  assert.equal(s.over, false);
  assert.equal(s.flagCount, 0);
});

test('扫雷：首点安全 —— 第一次点开的格子一定不是雷，且周围 8 格也没有雷', () => {
  // 不管随机数怎么给，首点都不炸
  for (const seed of [1, 2, 3, 17, 99]) {
    const s0 = createMinesweeperState('beginner');
    const first = 40; // 正中
    const s1 = revealCell(s0, first, { rng: mulberry32(seed) });
    assert.equal(s1.placed, true);
    assert.equal(s1.cells[first].mine, false, `seed=${seed} 首点不能是雷`);
    assert.equal(s1.over, false, `seed=${seed} 首点不能炸`);
    assert.equal(s1.won, false);
    assert.equal(s1.cells[first].revealed, true);
    assert.equal(s1.cells[first].adjacent, 0, '首点周围无雷 → 一定是 0 区');
    for (const n of neighbors(first, s1.rows, s1.cols)) {
      assert.equal(s1.cells[n].mine, false, `seed=${seed} 首点邻域也不能有雷`);
    }
    assert.equal(s1.cells.filter((c) => c.mine).length, MINESWEEPER_LEVELS.beginner.mines, '雷数不变');
  }
});

test('扫雷：首点即展开一片连通 0 区（点击 0 区会带出边界数字）', () => {
  const s0 = createMinesweeperState('beginner');
  const s1 = revealCell(s0, 40, { rng: mulberry32(5) });
  assert.ok(s1.revealedCount > 1, '首点是 0 区，应该连通展开不止一格');
  assert.equal(s1.revealedCount, s1.cells.filter((c) => c.revealed).length);
  // 展开出来的格子一定不是雷
  assert.equal(s1.cells.some((c) => c.revealed && c.mine), false);
  // 所有已揭开的 0 格，其邻居都已揭开（连通展开的闭包性质）
  for (let i = 0; i < s1.cells.length; i += 1) {
    if (!s1.cells[i].revealed || s1.cells[i].adjacent !== 0) continue;
    for (const n of neighbors(i, s1.rows, s1.cols)) {
      assert.equal(s1.cells[n].revealed, true, '0 格的邻居应该全被揭开');
    }
  }
});

test('扫雷：floodReveal 只展开连通 0 区，不越过数字格', () => {
  // 9x9 棋盘：第 8 行前两格是雷，其余全空
  const state = riggedState('beginner', [72, 73]);
  // 从 0 号格（左上角，0 区）展开：应该把整个 0 区 + 边界数字都揭开，但不会揭开雷
  const { cells, revealed } = floodReveal(state.cells, state.rows, state.cols, 0);
  assert.ok(revealed > 1);
  assert.equal(cells[72].revealed, false, '雷不会被展开');
  assert.equal(cells[73].revealed, false);
  // 65 号格（第 7 行第 3 列，紧挨着 73 号雷）是数字 1，被作为边界揭开
  assert.equal(cells[65].adjacent, 1);
  assert.equal(cells[65].revealed, true);
  // 63 / 64（第 7 行前两列）同时挨着两颗雷 → 数字 2
  assert.equal(cells[63].adjacent, 2);
  assert.equal(cells[64].adjacent, 2);
  assert.equal(cells[63].revealed, true);
  assert.equal(cells[72].mine, true);
  // 原 cells 不被修改
  assert.equal(state.cells.some((c) => c.revealed), false);
});

test('扫雷：踩雷失败、已插旗的格子不能被点开', () => {
  const state = riggedState('beginner', [0]);
  assert.equal(remainingMines(state), 1, '这个手工局面只有 1 颗雷');
  const flagged = toggleFlag(state, 0);
  assert.equal(flagged.cells[0].flagged, true);
  assert.equal(flagged.flagCount, 1);
  assert.equal(remainingMines(flagged), 0, '插了一面旗 → 剩余雷数 0');

  const afterFlagClick = revealCell(flagged, 0, { rng: mulberry32(1) });
  assert.equal(afterFlagClick, flagged, '插旗的格子点不开');
  assert.equal(afterFlagClick.over, false);

  const unflagged = toggleFlag(flagged, 0);
  assert.equal(unflagged.cells[0].flagged, false);
  assert.equal(unflagged.flagCount, 0);

  const boom = revealCell(state, 0, { rng: mulberry32(1) });
  assert.equal(boom.over, true);
  assert.equal(boom.won, false);
  assert.equal(boom.exploded, 0);
  assert.equal(isLost(boom), true);
  assert.equal(isWon(boom), false);
  assert.equal(boom.cells[0].revealed, true);

  // 失败后任何操作都不改变状态
  assert.equal(revealCell(boom, 1, { rng: mulberry32(1) }), boom);
  assert.equal(toggleFlag(boom, 1), boom);
});

test('扫雷：揭开所有非雷格即通关', () => {
  // 9x9 只放 1 颗雷在 0 号格；其余 80 格全是安全格
  const state = riggedState('beginner', [0]);
  let next = state;
  // 从 1 号格（数字 1）开始点：先把周围 0 区展开
  next = revealCell(next, 1, { rng: mulberry32(1) });
  assert.equal(next.over, false, '还有没揭开的格子');
  // 逐个点开剩余安全格
  for (let i = 0; i < next.cells.length; i += 1) {
    if (next.over) break;
    if (next.cells[i].mine || next.cells[i].revealed) continue;
    next = revealCell(next, i, { rng: mulberry32(1) });
  }
  assert.equal(next.won, true);
  assert.equal(next.over, true);
  assert.equal(isWon(next), true);
  assert.equal(next.revealedCount, 80, '80 个非雷格全部揭开');
  assert.equal(next.cells[0].revealed, false, '雷没有被揭开');
});

test('扫雷：已揭开的数字格不能插旗，快捷开格（chord）在旗数对上时展开邻格', () => {
  // 0 与 2 是雷；1 号格同时挨着两颗雷 → adjacent = 2
  const state = riggedState('beginner', [0, 2]);
  const opened = revealCell(state, 1, { rng: mulberry32(1) });
  assert.equal(opened.cells[1].revealed, true);
  assert.equal(opened.cells[1].adjacent, 2);
  assert.equal(opened.revealedCount, 1, '数字格只开自己，不展开');
  assert.equal(toggleFlag(opened, 1), opened, '已揭开的格子不能插旗');

  // 旗数没对上 → chord 什么也不做
  assert.equal(chordReveal(opened, 1, { rng: mulberry32(1) }), opened);
  const oneFlag = toggleFlag(opened, 0);
  assert.equal(chordReveal(oneFlag, 1, { rng: mulberry32(1) }), oneFlag, '只插了一面旗 → 不开格');

  // 旗插错了（0 是雷，9 不是）：旗数凑够 2 → chord 会点到没插旗的雷 2 → 失败
  const wrongFlags = toggleFlag(oneFlag, 9);
  assert.equal(wrongFlags.flagCount, 2);
  const boom = chordReveal(wrongFlags, 1, { rng: mulberry32(1) });
  assert.equal(boom.over, true);
  assert.equal(boom.won, false);
  assert.equal(boom.exploded, 2);

  // 两面旗都插对 → chord 安全展开其余邻格
  const rightFlags = toggleFlag(oneFlag, 2);
  assert.equal(rightFlags.flagCount, 2);
  const chorded = chordReveal(rightFlags, 1, { rng: mulberry32(1) });
  assert.notEqual(chorded, rightFlags);
  assert.equal(chorded.over, false);
  assert.ok(chorded.revealedCount > rightFlags.revealedCount, '邻格被展开');
  assert.equal(chorded.cells[0].revealed, false, '插旗的雷格不会被 chord 点开');
  assert.equal(chorded.cells[2].revealed, false);
});

test('扫雷：失败时 revealAllMines 露出所有雷（纯函数，不改原数组）', () => {
  const state = riggedState('beginner', [0, 80]);
  const shown = revealAllMines(state.cells);
  assert.equal(shown[0].revealed, true);
  assert.equal(shown[80].revealed, true);
  assert.equal(shown[40].revealed, false);
  assert.equal(state.cells[0].revealed, false, '原数组不被修改');
});

test('扫雷：placeMines 在雷数放不下时退化为「只保证首点安全」', () => {
  const base = createMinesweeperState('beginner');
  // 人为把雷数调成 80（9x9 共 81 格）：safe 区（9 格）放不下，只能退化
  const weird = { ...base, mines: 80 };
  const placed = placeMines(weird, 40, mulberry32(3));
  assert.equal(placed.cells[40].mine, false, '不管怎样首点一定安全');
  assert.equal(placed.cells.filter((c) => c.mine).length, 80);
});

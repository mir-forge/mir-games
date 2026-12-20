import test from 'node:test';
import assert from 'node:assert/strict';

import {
  setupCanvas,
  drawSnake,
  drawTetris,
  drawTetrisPreview,
  draw2048,
  drawBreakout,
  drawGomoku,
  TETRIS_COLORS
} from '../src/renderer/draw.js';
import { createG2048State, emptyBoard } from '../src/shared/g2048-logic.js';
import {
  BREAKOUT_H,
  BREAKOUT_STATUS,
  BREAKOUT_W,
  createBreakoutState,
  launchBall,
  stepBreakout
} from '../src/shared/breakout-logic.js';
import { createGomokuState, placeStone } from '../src/shared/gomoku-logic.js';
import { createSnakeState, stepSnake } from '../src/shared/snake-logic.js';
import {
  createTetrisState,
  hardDrop,
  moveHorizontal,
  rotateCurrent,
  pieceCells,
  TETRIS_COLS,
  TETRIS_ROWS
} from '../src/shared/tetris-logic.js';
import { mulberry32 } from '../src/shared/rng.js';

/** 记录调用的假 2d context —— 只验证「画得下去且没崩」，不关心像素。 */
function fakeCanvas() {
  const calls = [];
  const handler = {
    get(target, prop) {
      if (prop in target) return target[prop];
      return (...args) => {
        calls.push({ name: String(prop), args });
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      calls.push({ name: `set:${String(prop)}`, args: [value] });
      return true;
    }
  };
  const ctx = new Proxy({}, handler);
  return {
    canvas: { width: 0, height: 0, style: {}, getContext: () => ctx },
    calls
  };
}

test('绘制：setupCanvas 按 dpr 设置 backing store 与 CSS 尺寸', () => {
  const { canvas, calls } = fakeCanvas();
  setupCanvas(canvas, 240, 320);
  assert.equal(canvas.style.width, '240px');
  assert.equal(canvas.style.height, '320px');
  assert.equal(canvas.width, 240); // node 环境没有 window.devicePixelRatio → dpr=1
  assert.equal(canvas.height, 320);
  const transform = calls.find((c) => c.name === 'setTransform');
  assert.deepEqual(transform.args, [1, 0, 0, 1, 0, 0]);
});

test('绘制：贪吃蛇（开局 / 吃到食物 / 撞墙结束）都能画且不报错', () => {
  const { canvas, calls } = fakeCanvas();
  const ctx = setupCanvas(canvas, 420, 420);
  const cell = 20;
  let s = createSnakeState({ rng: mulberry32(3) });
  drawSnake(ctx, s, { cell, now: 0 });
  assert.ok(calls.some((c) => c.name === 'fillRect'), '应该铺了背景');
  assert.ok(calls.some((c) => c.name === 'arc'), '应该画了食物圆点');

  // 走几步吃到食物
  s.food = { x: s.snake[0].x + 1, y: s.snake[0].y };
  s = stepSnake(s, { rng: mulberry32(4) });
  const before = calls.length;
  drawSnake(ctx, s, { cell, now: 500 });
  assert.ok(calls.length > before);

  // 撞墙后的状态（alive=false、food 可能为 null）也能画
  const dead = { ...s, alive: false, reason: 'wall', food: null };
  assert.doesNotThrow(() => drawSnake(ctx, dead, { cell, now: 1000 }));
  // 单格、超小 cell 也不能崩
  assert.doesNotThrow(() => drawSnake(ctx, { ...s, snake: [{ x: 0, y: 0 }] }, { cell: 3, now: 0 }));
});

test('绘制：俄罗斯方块（含 ghost / 下一块预览）能画，颜色表覆盖 7 种方块', () => {
  assert.deepEqual(Object.keys(TETRIS_COLORS).sort(), ['I', 'J', 'L', 'O', 'S', 'T', 'Z']);
  const { canvas, calls } = fakeCanvas();
  const ctx = setupCanvas(canvas, TETRIS_COLS * 24, TETRIS_ROWS * 24);
  let s = createTetrisState({ rng: mulberry32(21) });
  assert.doesNotThrow(() => drawTetris(ctx, s, { cell: 24 }));
  assert.ok(calls.filter((c) => c.name === 'fill').length > 0);

  // 移动旋转硬降之后再画
  s = moveHorizontal(s, -1);
  s = rotateCurrent(s, 1).state;
  s = hardDrop(s, { rng: mulberry32(22) });
  assert.doesNotThrow(() => drawTetris(ctx, s, { cell: 24 }));
  // 结束（current=null）时只画棋盘，不能崩
  assert.doesNotThrow(() => drawTetris(ctx, { ...s, alive: false, current: null }, { cell: 24 }));
  // 棋盘上方还有格子（y<0）也不应该画崩
  const above = { ...s, current: { type: 'I', rot: 1, x: 3, y: -3 } };
  assert.ok(pieceCells(above.current).some((c) => c.y < 0));
  assert.doesNotThrow(() => drawTetris(ctx, above, { cell: 24 }));

  // 预览：7 种方块都画一遍
  for (const type of ['I', 'O', 'T', 'S', 'Z', 'J', 'L']) {
    const preview = fakeCanvas();
    assert.doesNotThrow(() => drawTetrisPreview(preview.canvas, type));
    assert.ok(preview.calls.some((c) => c.name === 'fill'), `${type} 预览应该画出了方块`);
  }
  const emptyPreview = fakeCanvas();
  assert.doesNotThrow(() => drawTetrisPreview(emptyPreview.canvas, null));
  assert.doesNotThrow(() => drawTetrisPreview(emptyPreview.canvas, 'X'));
});

test('绘制：2048（开局 / 带 2048 大数 / 满盘）能画且不报错', () => {
  const { canvas, calls } = fakeCanvas();
  const ctx = setupCanvas(canvas, 4 * 60, 4 * 60);
  const s = createG2048State({ rng: mulberry32(31) });
  assert.doesNotThrow(() => draw2048(ctx, s, { cell: 60 }));
  assert.ok(calls.some((c) => c.name === 'fillText'), '有方块就应该写字');
  assert.ok(calls.some((c) => c.name === 'fill'));

  const big = {
    ...s,
    board: [
      [2, 4, 8, 16],
      [32, 64, 128, 256],
      [512, 1024, 2048, 4096],
      [8192, 0, 0, 0]
    ]
  };
  const before = calls.length;
  assert.doesNotThrow(() => draw2048(ctx, big, { cell: 60 }));
  assert.ok(calls.length > before);
  // 空棋盘（只有底色）也能画
  assert.doesNotThrow(() => draw2048(ctx, { ...s, board: emptyBoard() }, { cell: 20 }));
});

test('绘制：打砖块（待发球 / 对打中 / 结束）能画且不报错', () => {
  const { canvas, calls } = fakeCanvas();
  const ctx = setupCanvas(canvas, BREAKOUT_W, BREAKOUT_H);
  const ready = createBreakoutState();
  assert.doesNotThrow(() => drawBreakout(ctx, ready, { scale: 1, worldW: BREAKOUT_W, worldH: BREAKOUT_H }));
  assert.ok(calls.some((c) => c.name === 'fillRect'));
  assert.ok(calls.some((c) => c.name === 'arc'), '应该画了球');
  assert.ok(calls.some((c) => c.name === 'scale'), '按面板尺寸整体缩放');

  const running = stepBreakout(launchBall(ready), 16);
  assert.doesNotThrow(() => drawBreakout(ctx, running, { scale: 0.5 }));
  const over = { ...running, status: BREAKOUT_STATUS.over, lives: 0, bricks: running.bricks.map((b) => ({ ...b, alive: false })) };
  assert.doesNotThrow(() => drawBreakout(ctx, over, { scale: 0.5 }));
});

test('绘制：五子棋（空盘 / 落子 / 连五高亮）能画且不报错', () => {
  const { canvas, calls } = fakeCanvas();
  const ctx = setupCanvas(canvas, 16 * 24, 16 * 24);
  let s = createGomokuState({ mode: 'pvp' });
  assert.doesNotThrow(() => drawGomoku(ctx, s, { cell: 24, pad: 12 }));
  assert.ok(calls.some((c) => c.name === 'stroke'), '应该画了棋盘线');

  for (let i = 0; i < 4; i += 1) {
    s = placeStone(s, 7 * 15 + i);
    s = placeStone(s, 8 * 15 + i);
  }
  s = placeStone(s, 7 * 15 + 4);
  assert.equal(s.over, true);
  assert.ok(Array.isArray(s.winLine));
  const before = calls.length;
  assert.doesNotThrow(() => drawGomoku(ctx, s, { cell: 24, pad: 12 }));
  assert.ok(calls.length > before);
  assert.ok(calls.some((c) => c.name === 'arc'), '应该画了棋子 / 高亮');
});

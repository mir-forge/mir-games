import test from 'node:test';
import assert from 'node:assert/strict';

import { setupCanvas, drawSnake, drawTetris, drawTetrisPreview, TETRIS_COLORS } from '../src/renderer/draw.js';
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

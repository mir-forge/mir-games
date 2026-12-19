import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SNAKE_BASE_INTERVAL_MS,
  SNAKE_MIN_INTERVAL_MS,
  SNAKE_FOOD_SCORE,
  SNAKE_START_LENGTH,
  createSnakeState,
  stepSnake,
  queueDirection,
  snakeTickInterval,
  pickFoodWithRng,
  isOppositeDir,
  snakeOccupancy
} from '../src/shared/snake-logic.js';
import { mulberry32 } from '../src/shared/rng.js';

const HEAD = (s) => s.snake[0];
const keyOf = (p) => `${p.x},${p.y}`;

test('贪吃蛇：初始状态 3 节、食物不在蛇身上', () => {
  const s = createSnakeState({ rng: mulberry32(7) });
  assert.equal(s.snake.length, SNAKE_START_LENGTH);
  assert.equal(s.alive, true);
  assert.ok(s.food, '应该生成了一个食物');
  assert.equal(s.snake.some((c) => keyOf(c) === keyOf(s.food)), false);
  // 身体连续且不重叠
  assert.equal(new Set(s.snake.map(keyOf)).size, s.snake.length);
  assert.equal(s.tickIntervalMs, SNAKE_BASE_INTERVAL_MS);
});

test('贪吃蛇：走一步只移动一格，长度不变、头前进尾收缩', () => {
  const s0 = createSnakeState({ rng: mulberry32(1) });
  s0.food = null; // 避免这步正好吃到食物
  const s1 = stepSnake(s0, { rng: mulberry32(2) });
  assert.equal(s1.alive, true);
  assert.equal(s1.snake.length, s0.snake.length);
  assert.deepEqual(HEAD(s1), { x: s0.snake[0].x + 1, y: s0.snake[0].y });
  // 原来的第二节变成新的第二节
  assert.deepEqual(s1.snake[1], s0.snake[0]);
  // 原尾部已经不在蛇身上（除非 eaten）
  assert.equal(s1.snake.some((c) => keyOf(c) === keyOf(s0.snake[s0.snake.length - 1])), false);
  // 原状态未被修改（纯函数）
  assert.equal(s0.snake[0].x, s1.snake[0].x - 1);
});

test('贪吃蛇：吃食物变长、加分、加速，新食物不落在蛇身上', () => {
  const s0 = createSnakeState({ rng: mulberry32(3) });
  const head = s0.snake[0];
  s0.food = { x: head.x + 1, y: head.y };
  const s1 = stepSnake(s0, { rng: mulberry32(4) });
  assert.equal(s1.alive, true);
  assert.equal(s1.snake.length, s0.snake.length + 1);
  assert.equal(s1.eaten, 1);
  assert.equal(s1.score, SNAKE_FOOD_SCORE);
  assert.deepEqual(HEAD(s1), { x: head.x + 1, y: head.y });
  assert.ok(s1.food, '吃完应该立刻刷出新食物');
  assert.equal(s1.snake.some((c) => keyOf(c) === keyOf(s1.food)), false);
  assert.equal(s1.tickIntervalMs, SNAKE_BASE_INTERVAL_MS - 6);
  assert.ok(s1.tickIntervalMs < s0.tickIntervalMs, '吃食物后应该更快');
});

test('贪吃蛇：撞墙结束（reason=wall）', () => {
  const s = {
    cols: 8,
    rows: 8,
    snake: [{ x: 7, y: 3 }, { x: 6, y: 3 }, { x: 5, y: 3 }],
    dir: 'right',
    queue: [],
    food: { x: 0, y: 0 },
    score: 0,
    eaten: 0,
    alive: true,
    reason: null,
    tickIntervalMs: SNAKE_BASE_INTERVAL_MS
  };
  const s1 = stepSnake(s);
  assert.equal(s1.alive, false);
  assert.equal(s1.reason, 'wall');
  // 已经结束的状态再走一步不再变化
  assert.equal(stepSnake(s1), s1);
});

test('贪吃蛇：撞自己结束（reason=self）', () => {
  const s = {
    cols: 10,
    rows: 10,
    snake: [
      { x: 2, y: 2 },
      { x: 2, y: 3 },
      { x: 1, y: 3 },
      { x: 1, y: 2 },
      { x: 1, y: 1 }
    ],
    dir: 'down',
    queue: [],
    food: { x: 8, y: 8 },
    score: 0,
    eaten: 0,
    alive: true,
    reason: null,
    tickIntervalMs: SNAKE_BASE_INTERVAL_MS
  };
  const s1 = stepSnake(s);
  assert.equal(s1.alive, false);
  assert.equal(s1.reason, 'self');
});

test('贪吃蛇：不吃食物时，下一步踩到即将腾空的尾巴是合法的', () => {
  const s = {
    cols: 5,
    rows: 5,
    snake: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 } // 尾巴
    ],
    dir: 'down',
    queue: [],
    food: { x: 4, y: 4 },
    score: 0,
    eaten: 0,
    alive: true,
    reason: null,
    tickIntervalMs: SNAKE_BASE_INTERVAL_MS
  };
  const s1 = stepSnake(s);
  assert.equal(s1.alive, true);
  assert.deepEqual(HEAD(s1), { x: 0, y: 1 });
  assert.equal(s1.snake.length, 4);
});

test('贪吃蛇：方向排队——反向/同向被忽略，最多排 2 个', () => {
  const s0 = createSnakeState({ rng: mulberry32(5) });
  assert.equal(isOppositeDir('left', 'right'), true);
  assert.equal(isOppositeDir('up', 'down'), true);
  assert.equal(isOppositeDir('up', 'left'), false);

  // 初始朝右
  assert.equal(queueDirection(s0, 'right'), s0, '同向忽略');
  assert.equal(queueDirection(s0, 'left'), s0, '反向忽略');
  assert.equal(queueDirection(s0, 'nonsense'), s0, '非法方向忽略');

  const up = queueDirection(s0, 'up');
  assert.deepEqual(up.queue, ['up']);
  const upLeft = queueDirection(up, 'left');
  assert.deepEqual(upLeft.queue, ['up', 'left']);
  const overflow = queueDirection(upLeft, 'right');
  assert.equal(overflow, upLeft, '队列已满（2 个）不再接收');

  // 排队的方向按顺序生效，且两连按不会一帧内反向自杀
  const step1 = stepSnake(upLeft, { rng: mulberry32(6) });
  assert.deepEqual(HEAD(step1), { x: s0.snake[0].x, y: s0.snake[0].y - 1 });
  assert.deepEqual(step1.queue, ['left']);
  const step2 = stepSnake(step1, { rng: mulberry32(6) });
  assert.deepEqual(HEAD(step2), { x: s0.snake[0].x - 1, y: s0.snake[0].y - 1 });
});

test('贪吃蛇：速度随食物递减但有下限', () => {
  assert.equal(snakeTickInterval(0), SNAKE_BASE_INTERVAL_MS);
  assert.equal(snakeTickInterval(1), SNAKE_BASE_INTERVAL_MS - 6);
  assert.ok(snakeTickInterval(5) < snakeTickInterval(1));
  assert.equal(snakeTickInterval(999), SNAKE_MIN_INTERVAL_MS);
  assert.equal(snakeTickInterval(-3), SNAKE_BASE_INTERVAL_MS);
});

test('贪吃蛇：棋盘被吃满时结束（reason=full，算通关而不是撞死）', () => {
  // 2x1 的棋盘：蛇吃掉唯一剩下的格子后整盘被填满
  const s = {
    cols: 2,
    rows: 1,
    snake: [{ x: 0, y: 0 }],
    dir: 'right',
    queue: [],
    food: { x: 1, y: 0 },
    score: 0,
    eaten: 0,
    alive: true,
    reason: null,
    tickIntervalMs: SNAKE_BASE_INTERVAL_MS
  };
  const s1 = stepSnake(s, { rng: mulberry32(9) });
  assert.equal(s1.reason, 'full');
  assert.equal(s1.alive, false);
  assert.equal(s1.food, null);
  assert.equal(s1.eaten, 1);
  assert.equal(s1.snake.length, 2);
});

test('贪吃蛇：pickFoodWithRng 永不落在蛇身上 / 满盘返回 null', () => {
  const rng = mulberry32(11);
  const state = {
    cols: 4,
    rows: 4,
    snake: [{ x: 1, y: 1 }, { x: 2, y: 1 }]
  };
  for (let i = 0; i < 200; i += 1) {
    const food = pickFoodWithRng(state, rng);
    assert.ok(food);
    assert.equal(state.snake.some((c) => keyOf(c) === keyOf(food)), false);
    assert.ok(food.x >= 0 && food.x < 4 && food.y >= 0 && food.y < 4);
  }
  const full = { cols: 1, rows: 1, snake: [{ x: 0, y: 0 }] };
  assert.equal(pickFoodWithRng(full, rng), null);
});

test('贪吃蛇：占用率随长度变化', () => {
  const s = createSnakeState({ cols: 10, rows: 10, rng: mulberry32(12) });
  assert.ok(Math.abs(snakeOccupancy(s) - 3 / 100) < 1e-9);
});

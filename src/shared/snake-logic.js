/**
 * 贪吃蛇规则层（纯函数，不碰 DOM / Canvas / 定时器）。
 *
 * 状态形状：
 *   {
 *     cols, rows,
 *     snake: [{ x, y }, ...]      // 头在前，尾在后
 *     dir: 'up'|'down'|'left'|'right'
 *     queue: [dir, ...]          // 最多 2 个待生效的转向（防止一帧内两次反向自杀）
 *     food: { x, y } | null
 *     score, eaten,
 *     alive: boolean,
 *     reason: 'wall' | 'self' | 'full' | null
 *   }
 *
 * 所有 step / queueDirection / createSnakeState 都返回**新对象**（不改传入的 state），
 * 所以渲染层可以直接把旧 state 存进数组做回放。
 */

export const SNAKE_COLS = 21;
export const SNAKE_ROWS = 21;
export const SNAKE_START_LENGTH = 3;
export const SNAKE_FOOD_SCORE = 10;
export const SNAKE_BASE_INTERVAL_MS = 150;
export const SNAKE_MIN_INTERVAL_MS = 55;
export const SNAKE_SPEEDUP_PER_FOOD = 6;
export const SNAKE_MAX_QUEUE = 2;

export const SNAKE_DIRS = Object.freeze({
  up: Object.freeze({ x: 0, y: -1 }),
  down: Object.freeze({ x: 0, y: 1 }),
  left: Object.freeze({ x: -1, y: 0 }),
  right: Object.freeze({ x: 1, y: 0 })
});

export const SNAKE_DIR_NAMES = Object.freeze(['up', 'down', 'left', 'right']);

export function isOppositeDir(a, b) {
  const da = SNAKE_DIRS[a];
  const db = SNAKE_DIRS[b];
  if (!da || !db) return false;
  return da.x === -db.x && da.y === -db.y;
}

/** 吃 N 个食物后的每步间隔（越吃越快，有下限）。 */
export function snakeTickInterval(eaten = 0) {
  const n = Math.max(0, Number(eaten) || 0);
  return Math.max(SNAKE_MIN_INTERVAL_MS, SNAKE_BASE_INTERVAL_MS - n * SNAKE_SPEEDUP_PER_FOOD);
}

function keyOf(x, y) {
  return `${x},${y}`;
}

/** 随机挑一个空格子放食物；棋盘满了返回 null。`rng` 可注入以便单测复现。 */
export function pickFoodWithRng(state, rng = Math.random) {
  const taken = new Set(state.snake.map((s) => keyOf(s.x, s.y)));
  const free = [];
  for (let y = 0; y < state.rows; y += 1) {
    for (let x = 0; x < state.cols; x += 1) {
      if (!taken.has(keyOf(x, y))) free.push({ x, y });
    }
  }
  if (!free.length) return null;
  const r = Math.min(0.999999, Math.max(0, Number(rng()) || 0));
  return free[Math.floor(r * free.length)];
}

export function createSnakeState({ cols = SNAKE_COLS, rows = SNAKE_ROWS, rng = Math.random } = {}) {
  const cy = Math.floor(rows / 2);
  const headX = Math.min(cols - 1, Math.floor(cols / 2) + Math.floor((SNAKE_START_LENGTH - 1) / 2));
  const snake = [];
  for (let i = 0; i < SNAKE_START_LENGTH; i += 1) snake.push({ x: headX - i, y: cy });
  const state = {
    cols,
    rows,
    snake,
    dir: 'right',
    queue: [],
    food: null,
    score: 0,
    eaten: 0,
    alive: true,
    reason: null,
    tickIntervalMs: snakeTickInterval(0)
  };
  state.food = pickFoodWithRng(state, rng);
  return state;
}

/**
 * 排队一个转向。与「最近一次有效方向」相同或相反都会被忽略（忽略而不是报错，
 * 玩家按错键不至于卡死）；队列满 2 个也不再接收。
 */
export function queueDirection(state, dir) {
  if (!state.alive) return state;
  if (!SNAKE_DIRS[dir]) return state;
  const effective = state.queue.length ? state.queue[state.queue.length - 1] : state.dir;
  if (dir === effective) return state;
  if (isOppositeDir(dir, effective)) return state;
  if (state.queue.length >= SNAKE_MAX_QUEUE) return state;
  return { ...state, queue: [...state.queue, dir] };
}

/** 走一步。返回新 state；撞墙 / 撞自己 → alive=false。 */
export function stepSnake(state, { rng = Math.random } = {}) {
  if (!state.alive) return state;

  const dir = state.queue.length ? state.queue[0] : state.dir;
  const queue = state.queue.length ? state.queue.slice(1) : state.queue;
  const delta = SNAKE_DIRS[dir];
  const head = state.snake[0];
  const next = { x: head.x + delta.x, y: head.y + delta.y };

  if (next.x < 0 || next.y < 0 || next.x >= state.cols || next.y >= state.rows) {
    return { ...state, dir, queue, alive: false, reason: 'wall' };
  }

  const willEat = Boolean(state.food && next.x === state.food.x && next.y === state.food.y);
  // 不吃食物时尾巴会腾出来，所以尾巴那一格不算障碍（经典规则）
  const body = willEat ? state.snake : state.snake.slice(0, Math.max(0, state.snake.length - 1));
  if (body.some((s) => s.x === next.x && s.y === next.y)) {
    return { ...state, dir, queue, alive: false, reason: 'self' };
  }

  const snake = [next, ...state.snake];
  const nextState = { ...state, snake, dir, queue };

  if (!willEat) {
    snake.pop();
    return nextState;
  }

  const eaten = state.eaten + 1;
  const withGrowth = {
    ...nextState,
    eaten,
    score: state.score + SNAKE_FOOD_SCORE,
    tickIntervalMs: snakeTickInterval(eaten)
  };
  const food = pickFoodWithRng(withGrowth, rng);
  if (!food) {
    // 棋盘被填满：算通关（不是失败），也结束这一局
    return { ...withGrowth, food: null, alive: false, reason: 'full' };
  }
  return { ...withGrowth, food };
}

/** 棋盘占用率（0..1），渲染层用来画进度条之类；纯计算。 */
export function snakeOccupancy(state) {
  const total = state.cols * state.rows;
  return total ? state.snake.length / total : 0;
}

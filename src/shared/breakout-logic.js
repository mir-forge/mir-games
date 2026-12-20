/**
 * 打砖块规则层（纯函数，不碰 DOM / Canvas / rAF；dt 由组件喂进来）。
 *
 * 世界坐标固定为 480 × 360 的逻辑单位（渲染层按面板尺寸整体缩放），
 * 这样物理参数与单测都不依赖屏幕分辨率。
 *
 * 状态形状：
 *   {
 *     level, score, lives,
 *     bricks: [{ row, col, x, y, w, h, hp, alive }, ...],
 *     paddle: { x, y, w, h },
 *     ball:   { x, y, vx, vy, r },
 *     speed,                       // 当前球速（逻辑单位/秒）
 *     status: 'ready' | 'running' | 'cleared' | 'over',
 *     bricksBroken
 *   }
 *
 * 关键规则：
 *  - 法线反射：v' = v - 2 (v · n) n（n 是单位轴向量，墙面 / 砖块共用）；
 *  - 挡板反弹按**撞击点偏移**决定出射角（-1..1 → ±60°），速度大小不变；
 *  - 砖块有 1~2 点耐久，耐久打光才算碎（+10 分；打伤 2 耐久砖 +5 分）；
 *  - 3 条命，球落底扣一条；砖块清空 → 进入下一关（球速 ×1.08 每关，封顶 520）；
 *  - 子步进（每步 ≤ 4ms）避免高速穿墙 / 穿砖。
 */

export const BREAKOUT_W = 480;
export const BREAKOUT_H = 360;
export const BREAKOUT_COLS = 10;
export const BREAKOUT_ROWS = 5;
export const BREAKOUT_MARGIN = 8;
export const BREAKOUT_TOP = 36;
export const BREAKOUT_BRICK_H = 18;
export const BREAKOUT_PADDLE_W = 76;
export const BREAKOUT_PADDLE_H = 10;
export const BREAKOUT_PADDLE_Y = BREAKOUT_H - 26;
export const BREAKOUT_BALL_R = 6;
export const BREAKOUT_BASE_SPEED = 240;
export const BREAKOUT_MAX_SPEED = 520;
export const BREAKOUT_START_LIVES = 3;
export const BREAKOUT_MAX_BOUNCE_ANGLE = Math.PI / 3; // ±60°
export const BREAKOUT_BRICK_SCORE = 10;
export const BREAKOUT_DAMAGE_SCORE = 5;
export const BREAKOUT_SUBSTEP_MS = 4;

export const BREAKOUT_STATUS = Object.freeze({
  ready: 'ready',
  running: 'running',
  cleared: 'cleared',
  over: 'over'
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function speedForLevel(level) {
  const n = Math.max(1, Math.round(Number(level) || 1));
  return Math.min(BREAKOUT_MAX_SPEED, BREAKOUT_BASE_SPEED * Math.pow(1.08, n - 1));
}

/** 砖块布局（确定性：同 level 永远同一布局，方便单测与回放）。 */
export function createBricks(level = 1) {
  const lv = Math.max(1, Math.round(Number(level) || 1));
  const brickW = (BREAKOUT_W - BREAKOUT_MARGIN * 2) / BREAKOUT_COLS;
  const bricks = [];
  for (let row = 0; row < BREAKOUT_ROWS; row += 1) {
    for (let col = 0; col < BREAKOUT_COLS; col += 1) {
      const tough = lv >= 2 && (row + col) % (lv >= 3 ? 2 : 3) === 0;
      bricks.push({
        row,
        col,
        x: BREAKOUT_MARGIN + col * brickW,
        y: BREAKOUT_TOP + row * BREAKOUT_BRICK_H,
        w: brickW,
        h: BREAKOUT_BRICK_H,
        hp: tough ? 2 : 1,
        alive: true
      });
    }
  }
  return bricks;
}

export function createPaddle(x = BREAKOUT_W / 2 - BREAKOUT_PADDLE_W / 2) {
  return {
    x: clamp(x, 0, BREAKOUT_W - BREAKOUT_PADDLE_W),
    y: BREAKOUT_PADDLE_Y,
    w: BREAKOUT_PADDLE_W,
    h: BREAKOUT_PADDLE_H
  };
}

export function createBall(paddle) {
  return {
    x: paddle.x + paddle.w / 2,
    y: paddle.y - BREAKOUT_BALL_R,
    vx: 0,
    vy: 0,
    r: BREAKOUT_BALL_R
  };
}

export function createBreakoutState({ level = 1, lives = BREAKOUT_START_LIVES, score = 0 } = {}) {
  const lv = Math.max(1, Math.round(Number(level) || 1));
  const paddle = createPaddle();
  return {
    level: lv,
    score: Math.max(0, Math.round(Number(score) || 0)),
    lives,
    bricks: createBricks(lv),
    paddle,
    ball: createBall(paddle),
    speed: speedForLevel(lv),
    status: BREAKOUT_STATUS.ready,
    bricksBroken: 0
  };
}

/* ------------------------------------------------------------- 物理纯函数 */

/** 关于单位法线 n 的镜面反射：v' = v - 2 (v · n) n。 */
export function reflectNormal(velocity, normal) {
  const dot = velocity.x * normal.x + velocity.y * normal.y;
  return {
    x: velocity.x - 2 * dot * normal.x,
    y: velocity.y - 2 * dot * normal.y
  };
}

/**
 * 挡板反弹：按球心相对挡板中心的偏移决定出射角。
 * offset ∈ [-1, 1] → angle ∈ [-60°, 60°]（0 = 垂直向上），速度大小保持为 speed。
 */
export function paddleBounce(ball, paddle, speed) {
  const half = paddle.w / 2;
  const center = paddle.x + half;
  const offset = clamp((ball.x - center) / half, -1, 1);
  const angle = offset * BREAKOUT_MAX_BOUNCE_ANGLE;
  const v = Number.isFinite(speed) && speed > 0 ? speed : Math.hypot(ball.vx, ball.vy);
  return {
    ...ball,
    y: paddle.y - ball.r,
    vx: Math.sin(angle) * v,
    vy: -Math.cos(angle) * v
  };
}

/**
 * 圆 vs 轴对齐矩形：返回 { hit, normal }，normal 指向球应该被弹回的方向
 * （按最小穿透深度选轴，避免角上抖动）。
 */
export function brickCollision(ball, brick) {
  const r = ball.r;
  const withinX = ball.x + r > brick.x && ball.x - r < brick.x + brick.w;
  const withinY = ball.y + r > brick.y && ball.y - r < brick.y + brick.h;
  if (!withinX || !withinY) return { hit: false, normal: null };

  const overlapLeft = ball.x + r - brick.x;
  const overlapRight = brick.x + brick.w - (ball.x - r);
  const overlapTop = ball.y + r - brick.y;
  const overlapBottom = brick.y + brick.h - (ball.y - r);
  const minX = Math.min(overlapLeft, overlapRight);
  const minY = Math.min(overlapTop, overlapBottom);

  if (minX < minY) {
    return { hit: true, normal: { x: overlapLeft < overlapRight ? -1 : 1, y: 0 } };
  }
  return { hit: true, normal: { x: 0, y: overlapTop < overlapBottom ? -1 : 1 } };
}

export function aliveBricks(state) {
  return state.bricks.filter((b) => b.alive).length;
}

/** 让球贴到挡板中心、速度归零，等待发球。 */
export function resetBall(state) {
  const paddle = state.paddle;
  return {
    ...state,
    paddle,
    ball: createBall(paddle),
    status: BREAKOUT_STATUS.ready
  };
}

/** 发球：向左上或右上 25° 出发（固定向右上，避免每次手感不同）。 */
export function launchBall(state) {
  if (state.status !== BREAKOUT_STATUS.ready) return state;
  const angle = Math.PI / 7; // ≈ 25.7°
  const speed = state.speed;
  return {
    ...state,
    ball: {
      ...state.ball,
      vx: Math.sin(angle) * speed,
      vy: -Math.cos(angle) * speed
    },
    status: BREAKOUT_STATUS.running
  };
}

/** 把挡板移到指定 x（会夹在世界内；球待发时跟着挡板走）。 */
export function movePaddle(state, x) {
  const nextX = clamp(x, 0, BREAKOUT_W - state.paddle.w);
  const paddle = { ...state.paddle, x: nextX };
  if (state.status === BREAKOUT_STATUS.ready) {
    return { ...state, paddle, ball: createBall(paddle) };
  }
  return { ...state, paddle };
}

export function movePaddleBy(state, dx) {
  return movePaddle(state, state.paddle.x + dx);
}

/** 清空当前关 → 下一关（保留分数与命，球速变快，球回到挡板上待发）。 */
export function advanceLevel(state) {
  const level = state.level + 1;
  const paddle = createPaddle(state.paddle.x);
  return {
    ...state,
    level,
    bricks: createBricks(level),
    bricksBroken: 0,
    paddle,
    ball: createBall(paddle),
    speed: speedForLevel(level),
    status: BREAKOUT_STATUS.ready
  };
}

/**
 * 推进 dt 毫秒。纯函数：返回新的 state，不修改传入的 state。
 * dt 会被夹到 50ms 以内，并按 ≤4ms 子步进。
 */
export function stepBreakout(state, dtMs) {
  if (state.status !== BREAKOUT_STATUS.running) return state;
  const dt = clamp(Number(dtMs) || 0, 0, 50);
  if (dt <= 0) return state;
  const steps = Math.max(1, Math.ceil(dt / BREAKOUT_SUBSTEP_MS));
  const h = dt / steps / 1000; // 每个子步的秒数

  let next = {
    ...state,
    bricks: state.bricks.map((b) => ({ ...b })),
    paddle: { ...state.paddle },
    ball: { ...state.ball }
  };

  for (let s = 0; s < steps; s += 1) {
    next = substep(next, h);
    if (next.status !== BREAKOUT_STATUS.running) break;
  }
  return next;
}

/** 就地改速度（只动 vx / vy，不要碰位置字段）。 */
function applyReflect(ball, normal) {
  const v = reflectNormal({ x: ball.vx, y: ball.vy }, normal);
  ball.vx = v.x;
  ball.vy = v.y;
}

function substep(state, h) {
  const ball = state.ball;
  ball.x += ball.vx * h;
  ball.y += ball.vy * h;

  // 左右墙
  if (ball.x - ball.r < 0) {
    ball.x = ball.r;
    if (ball.vx < 0) applyReflect(ball, { x: 1, y: 0 });
  } else if (ball.x + ball.r > BREAKOUT_W) {
    ball.x = BREAKOUT_W - ball.r;
    if (ball.vx > 0) applyReflect(ball, { x: -1, y: 0 });
  }
  // 上墙
  if (ball.y - ball.r < 0) {
    ball.y = ball.r;
    if (ball.vy < 0) applyReflect(ball, { x: 0, y: 1 });
  }

  // 挡板
  const p = state.paddle;
  if (ball.vy > 0 && ball.y + ball.r >= p.y && ball.y - ball.r <= p.y + p.h && ball.x + ball.r >= p.x && ball.x - ball.r <= p.x + p.w) {
    const bounced = paddleBounce(ball, p, state.speed);
    ball.x = bounced.x;
    ball.y = bounced.y;
    ball.vx = bounced.vx;
    ball.vy = bounced.vy;
  }

  // 砖块（每子步最多撞一块，撞完立刻反弹并退出）
  for (const brick of state.bricks) {
    if (!brick.alive) continue;
    const col = brickCollision(ball, brick);
    if (!col.hit) continue;

    const reflected = reflectNormal({ x: ball.vx, y: ball.vy }, col.normal);
    ball.vx = reflected.x;
    ball.vy = reflected.y;
    // 推离砖块，避免下一子步还嵌在里面
    if (col.normal.x !== 0) ball.x = col.normal.x < 0 ? brick.x - ball.r - 0.01 : brick.x + brick.w + ball.r + 0.01;
    else ball.y = col.normal.y < 0 ? brick.y - ball.r - 0.01 : brick.y + brick.h + ball.r + 0.01;

    brick.hp -= 1;
    if (brick.hp <= 0) {
      brick.alive = false;
      state.bricksBroken += 1;
      state.score += BREAKOUT_BRICK_SCORE * state.level;
    } else {
      state.score += BREAKOUT_DAMAGE_SCORE * state.level;
    }
    break;
  }

  // 砖块清空
  if (!state.bricks.some((b) => b.alive)) {
    state.status = BREAKOUT_STATUS.cleared;
    return state;
  }

  // 掉出底部
  if (ball.y - ball.r > BREAKOUT_H) {
    state.lives -= 1;
    if (state.lives <= 0) {
      state.lives = 0;
      state.status = BREAKOUT_STATUS.over;
      return state;
    }
    const paddle = state.paddle;
    state.ball = createBall(paddle);
    state.status = BREAKOUT_STATUS.ready;
  }
  return state;
}

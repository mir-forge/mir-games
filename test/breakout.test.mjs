import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BREAKOUT_BALL_R,
  BREAKOUT_BASE_SPEED,
  BREAKOUT_COLS,
  BREAKOUT_H,
  BREAKOUT_MAX_BOUNCE_ANGLE,
  BREAKOUT_MAX_SPEED,
  BREAKOUT_ROWS,
  BREAKOUT_START_LIVES,
  BREAKOUT_STATUS,
  BREAKOUT_W,
  advanceLevel,
  aliveBricks,
  brickCollision,
  createBreakoutState,
  createBricks,
  launchBall,
  movePaddle,
  movePaddleBy,
  paddleBounce,
  reflectNormal,
  speedForLevel,
  stepBreakout
} from '../src/shared/breakout-logic.js';

test('打砖块：法线反射（水平 / 垂直 / 斜向入射都等幅反弹）', () => {
  // 撞竖直墙（法线 ±x）：vx 取反，vy 不变
  assert.deepEqual(reflectNormal({ x: 3, y: 4 }, { x: -1, y: 0 }), { x: -3, y: 4 });
  assert.deepEqual(reflectNormal({ x: -3, y: 4 }, { x: 1, y: 0 }), { x: 3, y: 4 });
  // 撞水平墙（法线 ±y）：vy 取反，vx 不变
  assert.deepEqual(reflectNormal({ x: 3, y: 4 }, { x: 0, y: 1 }), { x: 3, y: -4 });
  assert.deepEqual(reflectNormal({ x: 3, y: -4 }, { x: 0, y: -1 }), { x: 3, y: 4 });
  // 速度大小守恒
  const v = { x: 30, y: -40 };
  const r = reflectNormal(v, { x: 0, y: 1 });
  assert.equal(Math.hypot(r.x, r.y), Math.hypot(v.x, v.y));
});

test('打砖块：挡板撞击角 —— 打中间垂直弹出，打边缘出射角趋近 ±60°', () => {
  const paddle = { x: 200, y: 334, w: 76, h: 10 };
  const speed = 300;

  const middle = paddleBounce({ x: paddle.x + paddle.w / 2, y: paddle.y - 6, vx: 0, vy: speed, r: 6 }, paddle, speed);
  assert.ok(Math.abs(middle.vx) < 1e-9, '正中间 → 垂直向上');
  assert.ok(Math.abs(middle.vy + speed) < 1e-9, 'vy = -speed');
  assert.equal(middle.y, paddle.y - 6, '球被推到挡板上沿');

  const rightEdge = paddleBounce({ x: paddle.x + paddle.w, y: paddle.y - 6, vx: 0, vy: speed, r: 6 }, paddle, speed);
  const rightAngle = Math.atan2(rightEdge.vx, -rightEdge.vy);
  assert.ok(rightAngle > 0, '打右边缘 → 向右弹');
  assert.ok(Math.abs(rightAngle - BREAKOUT_MAX_BOUNCE_ANGLE) < 1e-9, '最边缘 = 60°');
  assert.ok(Math.abs(Math.hypot(rightEdge.vx, rightEdge.vy) - speed) < 1e-6, '速度大小不变');

  const leftEdge = paddleBounce({ x: paddle.x, y: paddle.y - 6, vx: 0, vy: speed, r: 6 }, paddle, speed);
  assert.ok(leftEdge.vx < 0, '打左边缘 → 向左弹');
  assert.ok(Math.abs(Math.atan2(leftEdge.vx, -leftEdge.vy) + BREAKOUT_MAX_BOUNCE_ANGLE) < 1e-9);

  const off = paddleBounce({ x: paddle.x + paddle.w / 2 + paddle.w / 4, y: paddle.y - 6, vx: 0, vy: speed, r: 6 }, paddle, speed);
  const offAngle = Math.atan2(off.vx, -off.vy);
  assert.ok(Math.abs(offAngle - BREAKOUT_MAX_BOUNCE_ANGLE / 2) < 1e-6, '半偏 → 30°');

  // 超出挡板范围时 offset 被夹到 ±1（不会算出 >60° 的怪角度）
  const beyond = paddleBounce({ x: paddle.x + paddle.w * 3, y: paddle.y - 6, vx: 0, vy: speed, r: 6 }, paddle, speed);
  assert.ok(Math.abs(Math.atan2(beyond.vx, -beyond.vy) - BREAKOUT_MAX_BOUNCE_ANGLE) < 1e-9);
});

test('打砖块：砖块碰撞法线按最小穿透轴判定（正面撞 vs 侧面撞）', () => {
  const brick = { x: 100, y: 100, w: 46, h: 18, hp: 1, alive: true };
  const ball = (x, y) => ({ x, y, vx: 1, vy: 1, r: BREAKOUT_BALL_R });

  // 从上方压下来：球心在砖块正上方，只重叠一点点 → 法线朝上
  const fromTop = brickCollision(ball(120, 100 - BREAKOUT_BALL_R + 1), brick);
  assert.equal(fromTop.hit, true);
  assert.deepEqual(fromTop.normal, { x: 0, y: -1 });

  // 从下方顶上去 → 法线朝下
  const fromBottom = brickCollision(ball(120, 100 + 18 + BREAKOUT_BALL_R - 1), brick);
  assert.equal(fromBottom.hit, true);
  assert.deepEqual(fromBottom.normal, { x: 0, y: 1 });

  // 从左侧撞过来 → 法线朝左
  const fromLeft = brickCollision(ball(100 - BREAKOUT_BALL_R + 1, 108), brick);
  assert.equal(fromLeft.hit, true);
  assert.deepEqual(fromLeft.normal, { x: -1, y: 0 });

  // 从右侧撞过来 → 法线朝右
  const fromRight = brickCollision(ball(100 + 46 + BREAKOUT_BALL_R - 1, 108), brick);
  assert.equal(fromRight.hit, true);
  assert.deepEqual(fromRight.normal, { x: 1, y: 0 });

  // 没碰到
  assert.equal(brickCollision(ball(300, 300), brick).hit, false);
});

test('打砖块：初始状态（3 条命 / 10x5 砖块 / 待发球）', () => {
  const s = createBreakoutState();
  assert.equal(s.lives, BREAKOUT_START_LIVES);
  assert.equal(s.level, 1);
  assert.equal(s.score, 0);
  assert.equal(s.status, BREAKOUT_STATUS.ready);
  assert.equal(s.bricks.length, BREAKOUT_COLS * BREAKOUT_ROWS);
  assert.equal(aliveBricks(s), 50);
  assert.equal(s.speed, BREAKOUT_BASE_SPEED);
  assert.equal(s.bricks.every((b) => b.hp === 1), true, '第 1 关全是 1 击砖');
  assert.ok(s.paddle.x > 0 && s.paddle.x + s.paddle.w <= BREAKOUT_W);
});

test('打砖块：第 2 关起出现 2 击砖（有耐久差异），关卡越高球速越快（有封顶）', () => {
  const lv2 = createBricks(2);
  assert.equal(lv2.length, 50);
  assert.equal(lv2.some((b) => b.hp === 2), true, '第 2 关应该有 2 击砖');
  assert.equal(lv2.some((b) => b.hp === 1), true, '也要有 1 击砖');
  assert.deepEqual(createBricks(3), createBricks(3), '同 level 布局确定');
  assert.notDeepEqual(createBricks(3), lv2);

  assert.equal(speedForLevel(1), BREAKOUT_BASE_SPEED);
  assert.ok(speedForLevel(2) > speedForLevel(1));
  assert.ok(speedForLevel(3) > speedForLevel(2));
  assert.ok(speedForLevel(100) <= BREAKOUT_MAX_SPEED, '球速有封顶');
});

test('打砖块：发球后每帧推进，撞左右墙会反弹且不出界', () => {
  let s = launchBall(createBreakoutState());
  assert.equal(s.status, BREAKOUT_STATUS.running);
  assert.ok(s.ball.vy < 0, '发球向上走');
  assert.ok(Math.abs(Math.hypot(s.ball.vx, s.ball.vy) - s.speed) < 1e-6, '发球速度 = 关卡速度');

  let x = s.ball.x;
  for (let i = 0; i < 60; i += 1) {
    s = stepBreakout(s, 16);
    assert.ok(s.ball.x - s.ball.r >= -1e-6 && s.ball.x + s.ball.r <= BREAKOUT_W + 1e-6, '球永远不出左右墙');
    if (s.status !== BREAKOUT_STATUS.running) break;
  }
  assert.ok(Math.abs(s.ball.x - x) > 1 || s.score > 0, '球确实动了');
});

test('打砖块：撞砖扣耐久、清空后进入下一关（分数与命保留、球速变快）', () => {
  let s = createBreakoutState();
  // 球在最后一行砖块下方 2 格，正向上撞 → 应该打掉一块砖并向下反弹
  s = { ...s, status: BREAKOUT_STATUS.running };
  s.ball = { x: 30, y: 134, vx: 0, vy: -200, r: BREAKOUT_BALL_R };
  const before = s.score;
  const hit = stepBreakout(s, 16);
  assert.equal(hit.bricks.filter((b) => !b.alive).length, 1, '应该打掉一块砖');
  assert.equal(aliveBricks(hit), 49);
  assert.ok(hit.score > before, '打砖加分');
  assert.ok(hit.ball.vy > 0, '撞砖后向下反弹');
  assert.equal(hit.status, BREAKOUT_STATUS.running, '还有砖没打完，不换关');

  // 把除一块之外所有砖都打掉，再撞掉最后一块 → cleared
  const only = createBreakoutState();
  only.status = BREAKOUT_STATUS.running;
  only.bricks = only.bricks.map((b, i) => ({ ...b, alive: i === 0, hp: 1 }));
  only.ball = { x: 30, y: 62, vx: 0, vy: -200, r: BREAKOUT_BALL_R };
  const cleared = stepBreakout(only, 16);
  assert.equal(cleared.status, BREAKOUT_STATUS.cleared);
  assert.equal(aliveBricks(cleared), 0);

  const nextLevel = advanceLevel(cleared);
  assert.equal(nextLevel.level, 2);
  assert.equal(nextLevel.status, BREAKOUT_STATUS.ready);
  assert.equal(nextLevel.lives, cleared.lives, '命保留');
  assert.equal(nextLevel.score, cleared.score, '分数保留');
  assert.equal(aliveBricks(nextLevel), 50, '新关卡重铺砖块');
  assert.ok(nextLevel.speed > cleared.speed, '每关加速');
});

test('打砖块：2 击砖先被打伤（+5）再被打破（+10×关卡），hp 不会低于 0', () => {
  let s = createBreakoutState();
  s = { ...s, status: BREAKOUT_STATUS.running, level: 1 };
  s.bricks = s.bricks.map((b, i) => ({ ...b, alive: i === 0, hp: 2 }));
  s.ball = { x: 30, y: 61, vx: 0, vy: -200, r: BREAKOUT_BALL_R };
  const hit1 = stepBreakout(s, 16);
  assert.equal(hit1.bricks[0].alive, true, '2 击砖第一次不会碎');
  assert.equal(hit1.bricks[0].hp, 1);
  assert.equal(hit1.score, 5);

  // 让它再撞一次（把球放回砖块下方往上看）
  const again = { ...hit1, ball: { x: hit1.bricks[0].x + hit1.bricks[0].w / 2, y: hit1.bricks[0].y + hit1.bricks[0].h + BREAKOUT_BALL_R + 2, vx: 0, vy: -200, r: BREAKOUT_BALL_R } };
  const hit2 = stepBreakout(again, 16);
  assert.equal(hit2.bricks[0].alive, false, '第二次打碎');
  assert.equal(hit2.bricks[0].hp, 0);
  assert.equal(hit2.score, 5 + 10);
  assert.equal(hit2.bricksBroken, 1);
});

test('打砖块：球落底扣一条命，3 条命用完就结束', () => {
  let s = createBreakoutState();
  s = { ...s, status: BREAKOUT_STATUS.running };
  // 把球放在挡板右侧外面、正往下掉（不会碰到挡板）
  s.ball = { x: BREAKOUT_W - 2, y: BREAKOUT_H - 4, vx: 0, vy: 300, r: BREAKOUT_BALL_R };
  const lost = stepBreakout(s, 50);
  assert.equal(lost.lives, 2);
  assert.equal(lost.status, BREAKOUT_STATUS.ready, '扣命后回到待发球');
  assert.equal(lost.ball.x, lost.paddle.x + lost.paddle.w / 2, '球回到挡板中心');
  assert.equal(lost.ball.vx, 0);

  // 只剩 1 条命时再掉 → over
  const last = { ...lost, lives: 1, status: BREAKOUT_STATUS.running, ball: { x: BREAKOUT_W - 2, y: BREAKOUT_H - 4, vx: 0, vy: 300, r: BREAKOUT_BALL_R } };
  const over = stepBreakout(last, 50);
  assert.equal(over.lives, 0);
  assert.equal(over.status, BREAKOUT_STATUS.over);
  assert.equal(stepBreakout(over, 16), over, '结束之后不再推进');
});

test('打砖块：挡板移动被夹在世界内，待发球时球跟着挡板走', () => {
  const s = createBreakoutState();
  const left = movePaddle(s, -999);
  assert.equal(left.paddle.x, 0);
  assert.equal(left.ball.x, left.paddle.w / 2, '待发球时球跟着挡板');

  const right = movePaddle(s, 9999);
  assert.equal(right.paddle.x, BREAKOUT_W - right.paddle.w);
  assert.equal(right.ball.x, right.paddle.x + right.paddle.w / 2);

  const by = movePaddleBy({ ...right }, -10);
  assert.equal(by.paddle.x, right.paddle.x - 10);

  // 非待发球状态下球不会跟着挡板跳
  const running = launchBall(createBreakoutState());
  const moved = movePaddle(running, 10);
  assert.equal(moved.ball.x, running.ball.x);
  assert.equal(moved.ball.y, running.ball.y);
});

test('打砖块：dt 为 0 / 负数时状态不变；待发球状态下 stepBreakout 不推进', () => {
  const ready = createBreakoutState();
  assert.equal(stepBreakout(ready, 16), ready, '待发球时球不动');
  const running = launchBall(createBreakoutState());
  assert.equal(stepBreakout(running, 0), running);
  assert.equal(stepBreakout(running, -5), running);
  const stepped = stepBreakout(running, 16);
  assert.notEqual(stepped, running, '正常帧返回新 state');
  assert.equal(running.ball.x, launchBall(createBreakoutState()).ball.x, '原 state 不被修改');
});

/**
 * Canvas 2D 绘制辅助（只画，不改状态）。
 *
 * 所有函数接收已经算好的格子边长 `cell`，不读 DOM 尺寸、不读 Vue 响应式 ——
 * 这样尺寸计算全部集中在组件里，绘制函数保持简单可预测。
 */

import { ghostPiece, pieceCells, SHAPES } from '../shared/tetris-logic.js';

export const TETRIS_COLORS = {
  I: '#22d3ee',
  O: '#facc15',
  T: '#c084fc',
  S: '#4ade80',
  Z: '#fb7185',
  J: '#60a5fa',
  L: '#fb923c'
};

const BOARD_BG = '#0f1115';
const GRID_LINE = 'rgba(255, 255, 255, 0.05)';

/** 按 CSS 尺寸 + devicePixelRatio 重设 backing store，返回已缩放好的 2d context。 */
export function setupCanvas(canvas, cssW, cssH) {
  const dpr = Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const w = Math.max(1, Math.round(cssW));
  const h = Math.max(1, Math.round(cssH));
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

function drawGrid(ctx, cols, rows, cell) {
  const w = cols * cell;
  const h = rows * cell;
  ctx.strokeStyle = GRID_LINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 1; x < cols; x += 1) {
    const px = Math.round(x * cell) + 0.5;
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
  }
  for (let y = 1; y < rows; y += 1) {
    const py = Math.round(y * cell) + 0.5;
    ctx.moveTo(0, py);
    ctx.lineTo(w, py);
  }
  ctx.stroke();
}

/* ------------------------------------------------------------------ 贪吃蛇 */

export function drawSnake(ctx, state, { cell, now = 0 }) {
  const w = state.cols * cell;
  const h = state.rows * cell;
  ctx.clearRect(0, 0, w + 2, h + 2);
  ctx.fillStyle = BOARD_BG;
  ctx.fillRect(0, 0, w, h);
  drawGrid(ctx, state.cols, state.rows, cell);

  // 食物：呼吸感的圆点
  if (state.food) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 220);
    const r = cell * (0.3 + pulse * 0.06);
    const cx = state.food.x * cell + cell / 2;
    const cy = state.food.y * cell + cell / 2;
    ctx.beginPath();
    ctx.fillStyle = 'rgba(244, 114, 182, 0.18)';
    ctx.arc(cx, cy, r * 1.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = '#f472b6';
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 蛇身：从头到尾渐变变暗
  const n = state.snake.length;
  const pad = Math.max(1, cell * 0.09);
  for (let i = n - 1; i >= 0; i -= 1) {
    const seg = state.snake[i];
    const t = n > 1 ? i / (n - 1) : 0;
    if (i === 0) {
      ctx.fillStyle = state.alive ? '#7dd3fc' : '#94a3b8';
    } else {
      const light = 60 - t * 20;
      ctx.fillStyle = `hsl(${168 + t * 14}, 68%, ${light}%)`;
    }
    roundRectPath(ctx, seg.x * cell + pad, seg.y * cell + pad, cell - pad * 2, cell - pad * 2, Math.max(2, cell * 0.24));
    ctx.fill();
  }

  // 眼睛（朝当前方向看）
  if (n > 0) {
    const head = state.snake[0];
    const dx = state.dir === 'left' ? -1 : state.dir === 'right' ? 1 : 0;
    const dy = state.dir === 'up' ? -1 : state.dir === 'down' ? 1 : 0;
    const cx = head.x * cell + cell / 2;
    const cy = head.y * cell + cell / 2;
    const off = cell * 0.17;
    const eyeR = Math.max(1, cell * 0.09);
    ctx.fillStyle = '#0f1115';
    for (const sign of [-1, 1]) {
      const ex = cx + dx * off + (dx === 0 ? sign * off : 0);
      const ey = cy + dy * off + (dy === 0 ? sign * off : 0);
      ctx.beginPath();
      ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/* ------------------------------------------------------------ 俄罗斯方块 */

function drawBlock(ctx, x, y, cell, color, { alpha = 1, ghost = false } = {}) {
  const pad = Math.max(1, cell * 0.06);
  const px = x * cell + pad;
  const py = y * cell + pad;
  const size = cell - pad * 2;
  ctx.globalAlpha = alpha;
  if (ghost) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, cell * 0.09);
    roundRectPath(ctx, px, py, size, size, Math.max(2, cell * 0.18));
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    roundRectPath(ctx, px, py, size, size, Math.max(2, cell * 0.18));
    ctx.fill();
    // 顶部高光
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    roundRectPath(ctx, px + size * 0.12, py + size * 0.1, size * 0.76, size * 0.22, Math.max(1, cell * 0.08));
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function drawTetris(ctx, state, { cell }) {
  const w = state.cols * cell;
  const h = state.rows * cell;
  ctx.clearRect(0, 0, w + 2, h + 2);
  ctx.fillStyle = BOARD_BG;
  ctx.fillRect(0, 0, w, h);
  drawGrid(ctx, state.cols, state.rows, cell);

  // 已落定的方块
  for (let y = 0; y < state.rows; y += 1) {
    const row = state.board[y];
    for (let x = 0; x < state.cols; x += 1) {
      const type = row[x];
      if (type) drawBlock(ctx, x, y, cell, TETRIS_COLORS[type] || '#94a3b8');
    }
  }

  const cur = state.current;
  if (!cur) return;

  // 落点影子
  const ghost = ghostPiece(state);
  if (ghost) {
    for (const c of pieceCells(ghost)) {
      if (c.y < 0) continue;
      drawBlock(ctx, c.x, c.y, cell, TETRIS_COLORS[cur.type] || '#94a3b8', { ghost: true, alpha: 0.45 });
    }
  }

  // 当前方块
  for (const c of pieceCells(cur)) {
    if (c.y < 0) continue;
    drawBlock(ctx, c.x, c.y, cell, TETRIS_COLORS[cur.type] || '#94a3b8');
  }
}

/** 下一块预览（自己的小 canvas）。 */
export function drawTetrisPreview(canvas, type) {
  const cssSize = 64;
  const ctx = setupCanvas(canvas, cssSize, cssSize);
  ctx.clearRect(0, 0, cssSize, cssSize);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.fillRect(0, 0, cssSize, cssSize);
  if (!type || !SHAPES[type]) return;
  const cells = SHAPES[type][0];
  const xs = cells.map(([x]) => x);
  const ys = cells.map(([, y]) => y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const wCells = maxX - minX + 1;
  const hCells = maxY - minY + 1;
  const cell = Math.floor(Math.min(cssSize / (wCells + 0.6), cssSize / (hCells + 0.6)));
  const offX = (cssSize - wCells * cell) / 2 - minX * cell;
  const offY = (cssSize - hCells * cell) / 2 - minY * cell;
  for (const [x, y] of cells) {
    const pad = Math.max(1, cell * 0.06);
    ctx.fillStyle = TETRIS_COLORS[type];
    roundRectPath(ctx, offX + x * cell + pad, offY + y * cell + pad, cell - pad * 2, cell - pad * 2, Math.max(2, cell * 0.2));
    ctx.fill();
  }
}

/* ------------------------------------------------------------------ 2048 */

export const G2048_TILE_COLORS = Object.freeze([
  '#1a1d24', // 0 空格
  '#eee4da', // 2
  '#ede0c8', // 4
  '#f2b179', // 8
  '#f59563', // 16
  '#f67c5f', // 32
  '#f65e3b', // 64
  '#edcf72', // 128
  '#edcc61', // 256
  '#edc850', // 512
  '#edc53f', // 1024
  '#edc22e', // 2048
  '#3c3a32' // 4096+
]);

export function draw2048(ctx, state, { cell }) {
  const size = state.size;
  const w = size * cell;
  ctx.clearRect(0, 0, w + 2, w + 2);
  ctx.fillStyle = '#12141a';
  ctx.fillRect(0, 0, w, w);

  const gap = Math.max(2, cell * 0.06);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const value = state.board[y][x];
      const tier = Math.min(G2048_TILE_COLORS.length - 1, tileTierOf(value));
      const px = x * cell + gap;
      const py = y * cell + gap;
      const size2 = cell - gap * 2;
      ctx.fillStyle = G2048_TILE_COLORS[tier];
      roundRectPath(ctx, px, py, size2, size2, Math.max(2, cell * 0.1));
      ctx.fill();
      if (!value) continue;
      const text = String(value);
      const digits = text.length;
      const fontSize = Math.max(8, Math.floor((cell - gap * 2) * (digits <= 2 ? 0.44 : digits === 3 ? 0.36 : digits === 4 ? 0.29 : 0.24)));
      ctx.fillStyle = value <= 4 ? '#3a2f26' : '#f9fafb';
      ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, px + size2 / 2, py + size2 / 2 + fontSize * 0.04);
    }
  }
}

function tileTierOf(value) {
  if (!value) return 0;
  let tier = 0;
  let v = value;
  while (v > 2 && tier < 11) {
    v /= 2;
    tier += 1;
  }
  return tier + 1;
}

/* ---------------------------------------------------------------- 打砖块 */

export function drawBreakout(ctx, state, { scale = 1, worldW = 480, worldH = 360 } = {}) {
  ctx.save();
  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, worldW + 2, worldH + 2);
  ctx.fillStyle = BOARD_BG;
  ctx.fillRect(0, 0, worldW, worldH);

  // 砖块：1 耐久 = 青绿，2 耐久 = 橙红（受伤后变暗）
  for (const b of state.bricks) {
    if (!b.alive) continue;
    const pad = 1.2;
    ctx.fillStyle = b.hp >= 2 ? '#fb7185' : '#4ade80';
    if (b.hp >= 2) ctx.fillStyle = '#fb7185';
    roundRectPath(ctx, b.x + pad, b.y + pad, b.w - pad * 2, b.h - pad * 2, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    roundRectPath(ctx, b.x + pad + 2, b.y + pad + 2, b.w - pad * 2 - 4, Math.max(1, b.h * 0.28), 2);
    ctx.fill();
  }

  // 挡板
  const p = state.paddle;
  ctx.fillStyle = '#7dd3fc';
  roundRectPath(ctx, p.x, p.y, p.w, p.h, 4);
  ctx.fill();

  // 球
  const ball = state.ball;
  ctx.beginPath();
  ctx.fillStyle = '#f8fafc';
  ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/* ---------------------------------------------------------------- 五子棋 */

export function drawGomoku(ctx, state, { cell, pad = 0 } = {}) {
  const size = state.size;
  const boardSize = (size - 1) * cell;
  const w = boardSize + pad * 2 + cell;
  ctx.clearRect(0, 0, w + 2, w + 2);
  ctx.fillStyle = '#1b1f2a';
  ctx.fillRect(0, 0, w, w);

  const origin = pad + cell / 2;
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < size; i += 1) {
    const p = Math.round(origin + i * cell) + 0.5;
    ctx.moveTo(origin, p);
    ctx.lineTo(origin + boardSize, p);
    ctx.moveTo(p, origin);
    ctx.lineTo(p, origin + boardSize);
  }
  ctx.stroke();

  // 星位
  const stars = size === 15 ? [[3, 3], [11, 3], [3, 11], [11, 11], [7, 7]] : [[3, 3], [size - 4, 3], [3, size - 4], [size - 4, size - 4], [Math.floor(size / 2), Math.floor(size / 2)]];
  ctx.fillStyle = 'rgba(226, 232, 240, 0.5)';
  for (const [sx, sy] of stars) {
    if (sx >= size || sy >= size) continue;
    ctx.beginPath();
    ctx.arc(origin + sx * cell, origin + sy * cell, Math.max(1.5, cell * 0.07), 0, Math.PI * 2);
    ctx.fill();
  }

  // 棋子
  for (let i = 0; i < state.board.length; i += 1) {
    const v = state.board[i];
    if (!v) continue;
    const x = origin + (i % size) * cell;
    const y = origin + Math.floor(i / size) * cell;
    const r = cell * 0.42;
    ctx.beginPath();
    ctx.fillStyle = v === 1 ? '#111318' : '#f8fafc';
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (v === 1) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // 最后一手标记
  if (Number.isInteger(state.lastMove) && state.lastMove >= 0) {
    const x = origin + (state.lastMove % size) * cell;
    const y = origin + Math.floor(state.lastMove / size) * cell;
    ctx.beginPath();
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = Math.max(1.5, cell * 0.08);
    ctx.arc(x, y, cell * 0.2, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 连五高亮
  if (Array.isArray(state.winLine)) {
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = Math.max(2, cell * 0.1);
    ctx.beginPath();
    for (const i of state.winLine) {
      const x = origin + (i % size) * cell;
      const y = origin + Math.floor(i / size) * cell;
      ctx.moveTo(x, y);
      ctx.arc(x, y, cell * 0.44, 0, Math.PI * 2);
    }
    ctx.stroke();
  }
}

<template>
  <div class="mg-game">
    <div class="mg-stats">
      <span class="mg-stat">分数 <b>{{ state.score }}</b></span>
      <span class="mg-stat">最高 <b>{{ highScore }}</b></span>
      <span class="mg-stat">关卡 <b>{{ state.level }}</b></span>
      <span class="mg-stat">生命 <b>{{ '●'.repeat(Math.max(0, state.lives)) || '—' }}</b></span>
      <span class="mg-stat mg-dim">{{ speedText }}</span>
      <span class="mg-spacer"></span>
      <button class="mg-link" type="button" @click="restart">重开</button>
    </div>

    <div ref="wrapEl" class="mg-board-wrap" @pointermove="onPointerMove">
      <canvas ref="canvasEl" class="mg-canvas" @pointerdown="onCanvasDown"></canvas>
      <div v-if="banner" class="mg-banner">{{ banner }}</div>
    </div>

    <div class="mg-foot-hint">鼠标移动 / ← → 或 A D 控板 · 空格 或 点击 发球 · R 重开</div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { invoke, isPanelActive, notify } from '../api';
import { useGameRuntime, shouldHandleKey } from '../use-game-loop';
import { setupCanvas, drawBreakout } from '../draw';
import {
  BREAKOUT_H,
  BREAKOUT_STATUS,
  BREAKOUT_W,
  advanceLevel,
  createBreakoutState,
  launchBall,
  movePaddle,
  movePaddleBy,
  stepBreakout
} from '../../shared/breakout-logic.js';

const props = defineProps({ record: { type: Object, default: () => ({ highScore: 0 }) } });
const emit = defineEmits(['recorded']);

const wrapEl = ref(null);
const canvasEl = ref(null);
const state = ref(createBreakoutState());

let scale = 0;
let recorded = false;
let resizeObserver = null;
const pressed = new Set();

const PADDLE_SPEED = 340; // 逻辑单位/秒（键盘控板）

const highScore = computed(() => Math.max(Number(props.record?.highScore) || 0, state.value.score));
const speedText = computed(() => `球速 ${Math.round(state.value.speed)}`);

const banner = computed(() => {
  const s = state.value;
  if (s.status === BREAKOUT_STATUS.over) return `游戏结束 · 得分 ${s.score} · 到达第 ${s.level} 关 · 按空格重开`;
  if (s.status === BREAKOUT_STATUS.ready) return '空格 或 点击 发球';
  return '';
});

function draw() {
  const canvas = canvasEl.value;
  if (!canvas || !scale) return;
  const ctx = setupCanvas(canvas, BREAKOUT_W * scale, BREAKOUT_H * scale);
  drawBreakout(ctx, state.value, { scale, worldW: BREAKOUT_W, worldH: BREAKOUT_H });
}

function fit() {
  const wrap = wrapEl.value;
  if (!wrap) return;
  const rect = wrap.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) return;
  const next = Math.min(rect.width / BREAKOUT_W, rect.height / BREAKOUT_H);
  if (Math.abs(next - scale) > 0.001) {
    scale = next;
    draw();
  }
}

const runtime = useGameRuntime({
  shouldRun: () => {
    const s = state.value.status;
    return s === BREAKOUT_STATUS.running || s === BREAKOUT_STATUS.ready;
  },
  onFrame: (dt) => {
    let s = state.value;
    if (pressed.size) {
      const dir = (pressed.has('right') ? 1 : 0) - (pressed.has('left') ? 1 : 0);
      if (dir !== 0) s = movePaddleBy(s, (dir * PADDLE_SPEED * dt) / 1000);
    }
    if (s.status === BREAKOUT_STATUS.running) {
      s = stepBreakout(s, dt);
      if (s.status === BREAKOUT_STATUS.cleared) s = advanceLevel(s);
    }
    state.value = s;
    draw();
  }
});

watch(
  () => state.value.status,
  (status) => {
    if (status === BREAKOUT_STATUS.over) void finish();
    runtime.sync();
  }
);

async function finish() {
  if (recorded) return;
  recorded = true;
  try {
    const res = await invoke('games:record', {
      game: 'breakout',
      result: { score: state.value.score, level: state.value.level }
    });
    if (res?.record) emit('recorded', res.record);
  } catch (err) {
    notify(`保存成绩失败：${err?.message || err}`, 'error');
  }
}

function restart() {
  state.value = createBreakoutState();
  recorded = false;
  pressed.clear();
  runtime.sync();
  draw();
}

function launch() {
  if (state.value.status === BREAKOUT_STATUS.over) {
    restart();
    return;
  }
  state.value = launchBall(state.value);
  runtime.sync();
}

function onCanvasDown(event) {
  event.preventDefault();
  launch();
}

function onPointerMove(event) {
  if (!scale) return;
  const canvas = canvasEl.value;
  if (!canvas) return;
  const cRect = canvas.getBoundingClientRect();
  const logicalX = ((event.clientX - cRect.left) / cRect.width) * BREAKOUT_W;
  if (logicalX < -20 || logicalX > BREAKOUT_W + 20) return;
  state.value = movePaddle(state.value, logicalX - state.value.paddle.w / 2);
  draw();
}

function onKeyDown(event) {
  if (!shouldHandleKey(event, isPanelActive())) return;
  const k = event.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
    event.preventDefault();
    pressed.add('left');
    return;
  }
  if (k === 'ArrowRight' || k === 'd' || k === 'D') {
    event.preventDefault();
    pressed.add('right');
    return;
  }
  if (k === ' ' || k === 'Enter') {
    event.preventDefault();
    launch();
    return;
  }
  if (k === 'r' || k === 'R') {
    event.preventDefault();
    restart();
  }
}

function onKeyUp(event) {
  const k = event.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') pressed.delete('left');
  if (k === 'ArrowRight' || k === 'd' || k === 'D') pressed.delete('right');
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  if (typeof ResizeObserver !== 'undefined' && wrapEl.value) {
    resizeObserver = new ResizeObserver(() => fit());
    resizeObserver.observe(wrapEl.value);
  }
  fit();
  draw();
  runtime.sync();
  invoke('games:activity', { game: 'breakout' }).catch(() => {});
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  if (resizeObserver) resizeObserver.disconnect();
  resizeObserver = null;
});
</script>

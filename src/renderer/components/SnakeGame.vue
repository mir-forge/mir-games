<template>
  <div class="mg-game">
    <div class="mg-stats">
      <span class="mg-stat">分数 <b>{{ score }}</b></span>
      <span class="mg-stat">最高 <b>{{ highScore }}</b></span>
      <span class="mg-stat">长度 <b>{{ state.snake.length }}</b></span>
      <span class="mg-stat mg-dim">{{ speedText }}</span>
      <span class="mg-spacer"></span>
      <button class="mg-link" type="button" @click="togglePause">{{ paused ? '继续' : '暂停' }}</button>
      <button class="mg-link" type="button" @click="restart">重开</button>
    </div>

    <div ref="wrapEl" class="mg-board-wrap">
      <canvas ref="canvasEl" class="mg-canvas"></canvas>
      <div v-if="banner" class="mg-banner">{{ banner }}</div>
    </div>

    <div class="mg-foot-hint">方向键 / WASD 控制 · 空格 暂停/继续 · R 重开</div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { invoke, isPanelActive, notify } from '../api';
import { useGameRuntime, shouldHandleKey } from '../use-game-loop';
import { setupCanvas, drawSnake } from '../draw';
import {
  SNAKE_COLS,
  SNAKE_ROWS,
  createSnakeState,
  stepSnake,
  queueDirection
} from '../../shared/snake-logic.js';

const props = defineProps({ record: { type: Object, default: () => ({ highScore: 0 }) } });
const emit = defineEmits(['recorded']);

const wrapEl = ref(null);
const canvasEl = ref(null);
const state = ref(createSnakeState({ rng: Math.random }));
const paused = ref(false);

let cell = 0;
let acc = 0;
let recorded = false;
let resizeObserver = null;

const score = computed(() => state.value.score);
const highScore = computed(() => Math.max(Number(props.record?.highScore) || 0, state.value.score));
const speedText = computed(() => `${Math.round(1000 / Math.max(1, state.value.tickIntervalMs))} 格/秒`);

const banner = computed(() => {
  const s = state.value;
  if (!s.alive) {
    const reason = s.reason === 'full' ? '棋盘填满，通关！' : s.reason === 'self' ? '撞到自己了' : '撞墙了';
    return `${reason} · 得分 ${s.score} · 按空格重开`;
  }
  if (paused.value) return '已暂停 · 按空格继续';
  return '';
});

function draw() {
  const canvas = canvasEl.value;
  if (!canvas || !cell) return;
  const s = state.value;
  const ctx = setupCanvas(canvas, cell * s.cols, cell * s.rows);
  drawSnake(ctx, s, { cell, now: performance.now() });
}

function fit() {
  const wrap = wrapEl.value;
  if (!wrap) return;
  const rect = wrap.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) return; // 面板被隐藏（visibility:hidden 时仍有尺寸，这里只是兜底）
  const cols = state.value.cols || SNAKE_COLS;
  const rows = state.value.rows || SNAKE_ROWS;
  const next = Math.max(8, Math.floor(Math.min(rect.width / cols, rect.height / rows)));
  if (next !== cell) {
    cell = next;
    draw();
  }
}

const runtime = useGameRuntime({
  shouldRun: () => state.value.alive && !paused.value && cell > 0,
  onFrame: (dt) => {
    const s = state.value;
    acc += dt;
    const step = s.tickIntervalMs;
    let guard = 0;
    while (acc >= step && state.value.alive && guard < 4) {
      acc -= step;
      guard += 1;
      state.value = stepSnake(state.value, { rng: Math.random });
    }
    if (acc > step * 4) acc = 0;
    draw();
  },
  onResume: () => {
    acc = 0;
  }
});

watch(
  () => state.value.alive,
  (alive) => {
    if (!alive) void finish();
  }
);

async function finish() {
  if (recorded) return;
  recorded = true;
  runtime.sync(); // 结束即停 rAF
  try {
    const res = await invoke('games:record', { game: 'snake', result: { score: state.value.score } });
    if (res?.record) emit('recorded', res.record);
  } catch (err) {
    notify(`保存成绩失败：${err?.message || err}`, 'error');
  }
}

function restart() {
  state.value = createSnakeState({ rng: Math.random });
  acc = 0;
  paused.value = false;
  recorded = false;
  runtime.sync();
  draw();
}

function togglePause() {
  if (!state.value.alive) {
    restart();
    return;
  }
  paused.value = !paused.value;
  acc = 0;
  runtime.sync();
  draw();
}

const KEY_DIRS = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  a: 'left',
  s: 'down',
  d: 'right',
  W: 'up',
  A: 'left',
  S: 'down',
  D: 'right'
};

function onKeyDown(event) {
  if (!shouldHandleKey(event, isPanelActive())) return;
  const dir = KEY_DIRS[event.key];
  if (dir) {
    event.preventDefault();
    if (paused.value || !state.value.alive) return;
    state.value = queueDirection(state.value, dir);
    return;
  }
  if (event.key === ' ' || event.key === 'Enter') {
    event.preventDefault();
    togglePause();
    return;
  }
  if (event.key === 'r' || event.key === 'R') {
    event.preventDefault();
    restart();
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  if (typeof ResizeObserver !== 'undefined' && wrapEl.value) {
    resizeObserver = new ResizeObserver(() => fit());
    resizeObserver.observe(wrapEl.value);
  }
  fit();
  draw();
  runtime.sync();
  invoke('games:activity', { game: 'snake' }).catch(() => {});
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  if (resizeObserver) resizeObserver.disconnect();
  resizeObserver = null;
});
</script>

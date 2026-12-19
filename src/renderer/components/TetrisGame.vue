<template>
  <div class="mg-game">
    <div class="mg-stats">
      <span class="mg-stat">分数 <b>{{ state.score }}</b></span>
      <span class="mg-stat">最高 <b>{{ highScore }}</b></span>
      <span class="mg-stat">消行 <b>{{ state.lines }}</b></span>
      <span class="mg-stat">等级 <b>{{ state.level }}</b></span>
      <span class="mg-stat mg-dim">{{ dropText }}</span>
      <span class="mg-spacer"></span>
      <button class="mg-link" type="button" @click="togglePause">{{ paused ? '继续' : '暂停' }}</button>
      <button class="mg-link" type="button" @click="restart">重开</button>
    </div>

    <div ref="wrapEl" class="mg-tetris-wrap">
      <canvas ref="canvasEl" class="mg-canvas"></canvas>
      <aside class="mg-side">
        <div class="mg-side-title">下一块</div>
        <canvas ref="nextEl" class="mg-next"></canvas>
        <div class="mg-side-note">←→ 移动<br />↑ 旋转<br />↓ 软降<br />空格 硬降</div>
      </aside>
      <div v-if="banner" class="mg-banner">{{ banner }}</div>
    </div>

    <div class="mg-foot-hint">←→ / A D 移动 · ↑ / W 旋转 · Z 反向旋转 · ↓ 软降 · 空格 硬降 · P 暂停 · R 重开</div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { invoke, isPanelActive, notify } from '../api';
import { useGameRuntime, shouldHandleKey } from '../use-game-loop';
import { setupCanvas, drawTetris, drawTetrisPreview } from '../draw';
import {
  TETRIS_COLS,
  TETRIS_ROWS,
  createTetrisState,
  tetrisDropInterval,
  moveHorizontal,
  rotateCurrent,
  stepTetris,
  softDrop,
  hardDrop
} from '../../shared/tetris-logic.js';

const props = defineProps({ record: { type: Object, default: () => ({ highScore: 0 }) } });
const emit = defineEmits(['recorded']);

const wrapEl = ref(null);
const canvasEl = ref(null);
const nextEl = ref(null);
const state = ref(createTetrisState({ rng: Math.random }));
const paused = ref(false);

let cell = 0;
let acc = 0;
let recorded = false;
let resizeObserver = null;

const highScore = computed(() => Math.max(Number(props.record?.highScore) || 0, state.value.score));
const dropText = computed(() => `下落 ${(tetrisDropInterval(state.value.level) / 1000).toFixed(2)}s`);

const banner = computed(() => {
  if (!state.value.alive) return `游戏结束 · 得分 ${state.value.score} · 消行 ${state.value.lines} · 按空格重开`;
  if (paused.value) return '已暂停 · 按 P 或 Enter 继续';
  return '';
});

function draw() {
  const canvas = canvasEl.value;
  if (!canvas || !cell) return;
  const s = state.value;
  const ctx = setupCanvas(canvas, cell * TETRIS_COLS, cell * TETRIS_ROWS);
  drawTetris(ctx, s, { cell });
  if (nextEl.value) drawTetrisPreview(nextEl.value, s.next);
}

function fit() {
  const wrap = wrapEl.value;
  if (!wrap) return;
  const rect = wrap.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) return;
  const sideWidth = 96;
  const usableW = Math.max(80, rect.width - sideWidth);
  const next = Math.max(8, Math.floor(Math.min(usableW / TETRIS_COLS, rect.height / TETRIS_ROWS)));
  if (next !== cell) {
    cell = next;
    draw();
  }
}

const runtime = useGameRuntime({
  shouldRun: () => state.value.alive && !paused.value && cell > 0,
  onFrame: (dt) => {
    const s = state.value;
    const interval = tetrisDropInterval(s.level);
    acc += dt;
    let guard = 0;
    while (acc >= interval && state.value.alive && guard < 3) {
      acc -= interval;
      guard += 1;
      state.value = stepTetris(state.value, { rng: Math.random });
    }
    if (acc > interval * 3) acc = 0;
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
  runtime.sync();
  try {
    const res = await invoke('games:record', {
      game: 'tetris',
      result: { score: state.value.score, lines: state.value.lines, level: state.value.level }
    });
    if (res?.record) emit('recorded', res.record);
  } catch (err) {
    notify(`保存成绩失败：${err?.message || err}`, 'error');
  }
}

function restart() {
  state.value = createTetrisState({ rng: Math.random });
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

/** 玩家主动操作后立即重绘（暂停时也要看得到结果）。 */
function apply(next) {
  if (next && next !== state.value) state.value = next;
  draw();
}

function onKeyDown(event) {
  if (!shouldHandleKey(event, isPanelActive())) return;
  const key = event.key;

  if (key === 'p' || key === 'P' || key === 'Enter') {
    event.preventDefault();
    togglePause();
    return;
  }
  if (key === 'r' || key === 'R') {
    event.preventDefault();
    restart();
    return;
  }
  if (!state.value.alive || paused.value) return;

  switch (key) {
    case 'ArrowLeft':
    case 'a':
    case 'A':
      event.preventDefault();
      apply(moveHorizontal(state.value, -1));
      break;
    case 'ArrowRight':
    case 'd':
    case 'D':
      event.preventDefault();
      apply(moveHorizontal(state.value, 1));
      break;
    case 'ArrowDown':
    case 's':
    case 'S':
      event.preventDefault();
      apply(softDrop(state.value, { rng: Math.random }));
      break;
    case 'ArrowUp':
    case 'w':
    case 'W':
    case 'x':
    case 'X':
      event.preventDefault();
      apply(rotateCurrent(state.value, 1).state);
      break;
    case 'z':
    case 'Z':
      event.preventDefault();
      apply(rotateCurrent(state.value, -1).state);
      break;
    case ' ':
      event.preventDefault();
      apply(hardDrop(state.value, { rng: Math.random }));
      break;
    default:
      break;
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
  invoke('games:activity', { game: 'tetris' }).catch(() => {});
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  if (resizeObserver) resizeObserver.disconnect();
  resizeObserver = null;
});
</script>

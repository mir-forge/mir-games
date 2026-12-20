<template>
  <div class="mg-game">
    <div class="mg-stats">
      <span class="mg-stat">分数 <b>{{ state.score }}</b></span>
      <span class="mg-stat">最高 <b>{{ highScore }}</b></span>
      <span class="mg-stat">最大 <b>{{ maxTile }}</b></span>
      <span class="mg-stat">步数 <b>{{ state.moves }}</b></span>
      <span class="mg-spacer"></span>
      <button class="mg-link" type="button" :disabled="!canUndo" @click="undo">撤销</button>
      <button class="mg-link" type="button" @click="restart">重开</button>
    </div>

    <div ref="wrapEl" class="mg-board-wrap" @pointerdown="onPointerDown" @pointerup="onPointerUp">
      <canvas ref="canvasEl" class="mg-canvas"></canvas>
      <div v-if="banner" class="mg-banner">{{ banner }}</div>
    </div>

    <div class="mg-foot-hint">方向键 / WASD 滑动 · 触摸板可滑动手势 · Z 撤销 · R 重开</div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { invoke, isPanelActive, notify } from '../api';
import { shouldHandleKey } from '../use-game-loop';
import { setupCanvas, draw2048 } from '../draw';
import {
  G2048_SIZE,
  applyMove,
  canUndo as canUndoState,
  createG2048State,
  maxTile as maxTileOf,
  undoMove
} from '../../shared/g2048-logic.js';

const props = defineProps({ record: { type: Object, default: () => ({ highScore: 0 }) } });
const emit = defineEmits(['recorded']);

const wrapEl = ref(null);
const canvasEl = ref(null);
const state = ref(createG2048State({ rng: Math.random }));
const winDismissed = ref(false);

let cell = 0;
let recorded = false;
let resizeObserver = null;
let pointerStart = null;

const highScore = computed(() => Math.max(Number(props.record?.highScore) || 0, state.value.score));
const maxTile = computed(() => maxTileOf(state.value.board));
const canUndo = computed(() => canUndoState(state.value));

const banner = computed(() => {
  if (state.value.over) return `无路可走 · 得分 ${state.value.score} · 最大方块 ${maxTile.value} · 按 R 重开`;
  if (state.value.reached2048 && !winDismissed.value) return '达成 2048！可以继续玩（按空格继续）';
  return '';
});

function draw() {
  const canvas = canvasEl.value;
  if (!canvas || !cell) return;
  const ctx = setupCanvas(canvas, cell * G2048_SIZE, cell * G2048_SIZE);
  draw2048(ctx, state.value, { cell });
}

function fit() {
  const wrap = wrapEl.value;
  if (!wrap) return;
  const rect = wrap.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) return;
  const next = Math.max(24, Math.floor(Math.min(rect.width / G2048_SIZE, rect.height / G2048_SIZE)));
  if (next !== cell) {
    cell = next;
    draw();
  }
}

const DIR_KEYS = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  a: 'left',
  d: 'right',
  w: 'up',
  s: 'down',
  A: 'left',
  D: 'right',
  W: 'up',
  S: 'down'
};

function move(dir) {
  if (state.value.over) return;
  const before = state.value;
  const next = applyMove(before, dir, { rng: Math.random });
  if (next === before) return;
  state.value = next;
  draw();
}

function undo() {
  if (!canUndo.value) return;
  state.value = undoMove(state.value);
  recorded = false;
  draw();
}

function restart() {
  state.value = createG2048State({ rng: Math.random });
  winDismissed.value = false;
  recorded = false;
  draw();
}

watch(
  () => state.value.over,
  (over) => {
    if (over) void finish();
  }
);

async function finish() {
  if (recorded) return;
  recorded = true;
  try {
    const res = await invoke('games:record', {
      game: 'g2048',
      result: { score: state.value.score, tile: maxTileOf(state.value.board) }
    });
    if (res?.record) emit('recorded', res.record);
  } catch (err) {
    notify(`保存成绩失败：${err?.message || err}`, 'error');
  }
}

function onKeyDown(event) {
  if (!shouldHandleKey(event, isPanelActive())) return;
  const dir = DIR_KEYS[event.key];
  if (dir) {
    event.preventDefault();
    move(dir);
    return;
  }
  if (event.key === 'z' || event.key === 'Z') {
    event.preventDefault();
    undo();
    return;
  }
  if (event.key === 'r' || event.key === 'R') {
    event.preventDefault();
    restart();
    return;
  }
  if (event.key === ' ') {
    event.preventDefault();
    if (state.value.over) restart();
    else winDismissed.value = true;
  }
}

function onPointerDown(event) {
  pointerStart = { x: event.clientX, y: event.clientY };
}

function onPointerUp(event) {
  if (!pointerStart) return;
  const dx = event.clientX - pointerStart.x;
  const dy = event.clientY - pointerStart.y;
  pointerStart = null;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < 24) return;
  if (ax > ay) move(dx > 0 ? 'right' : 'left');
  else move(dy > 0 ? 'down' : 'up');
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  if (typeof ResizeObserver !== 'undefined' && wrapEl.value) {
    resizeObserver = new ResizeObserver(() => fit());
    resizeObserver.observe(wrapEl.value);
  }
  fit();
  draw();
  invoke('games:activity', { game: 'g2048' }).catch(() => {});
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  if (resizeObserver) resizeObserver.disconnect();
  resizeObserver = null;
});
</script>

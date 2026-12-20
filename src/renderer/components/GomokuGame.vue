<template>
  <div class="mg-game">
    <div class="mg-stats">
      <span class="mg-diffs">
        <button
          v-for="m in MODES"
          :key="m.id"
          class="mg-tab"
          :class="{ on: mode === m.id }"
          type="button"
          @click="changeMode(m.id)"
        >{{ m.label }}</button>
      </span>
      <span class="mg-stat">轮到 <b>{{ turnText }}</b></span>
      <span class="mg-stat">手数 <b>{{ state.moves.length }}</b></span>
      <span class="mg-stat mg-dim">{{ recordText }}</span>
      <span class="mg-spacer"></span>
      <button class="mg-link" type="button" @click="restart">新局</button>
    </div>

    <div ref="wrapEl" class="mg-board-wrap">
      <canvas ref="canvasEl" class="mg-canvas" @pointerdown="onCanvasClick"></canvas>
      <div v-if="banner" class="mg-banner">{{ banner }}</div>
    </div>

    <div class="mg-foot-hint">点击棋盘落子 · 人机模式下你执黑先行 · R 新局</div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { invoke, isPanelActive, notify } from '../api';
import { shouldHandleKey } from '../use-game-loop';
import { setupCanvas, drawGomoku } from '../draw';
import {
  GOMOKU_BLACK,
  GOMOKU_WHITE,
  chooseAiMove,
  createGomokuState,
  opponentOf,
  placeStone
} from '../../shared/gomoku-logic.js';

const props = defineProps({ record: { type: Object, default: () => ({}) } });
const emit = defineEmits(['recorded']);

const MODES = [
  { id: 'ai', label: '人机对战' },
  { id: 'pvp', label: '双人对战' }
];

const wrapEl = ref(null);
const canvasEl = ref(null);
const mode = ref('ai');
const state = ref(createGomokuState({ mode: 'ai', aiSide: GOMOKU_WHITE }));

let cell = 0;
let resizeObserver = null;
let aiTimer = 0;
let recorded = false;

const turnText = computed(() => {
  if (state.value.over) return state.value.draw ? '和棋' : state.value.winner === GOMOKU_BLACK ? '黑胜' : '白胜';
  return state.value.turn === GOMOKU_BLACK ? '黑' : '白';
});

const recordText = computed(() => {
  const r = props.record || {};
  const wins = Number(r.wins) || 0;
  const losses = Number(r.losses) || 0;
  return `胜 ${wins} / 负 ${losses}`;
});

const banner = computed(() => {
  const s = state.value;
  if (!s.over) return '';
  if (s.draw) return '棋盘已满，和棋 · 按 R 新局';
  const who = s.winner === GOMOKU_BLACK ? '黑棋' : '白棋';
  if (s.mode === 'ai') {
    const youWin = s.winner === opponentOf(s.aiSide);
    return `${who}五连 · ${youWin ? '你赢了' : 'AI 获胜'} · 按 R 新局`;
  }
  return `${who}五连 · 获胜 · 按 R 新局`;
});

function draw() {
  const canvas = canvasEl.value;
  if (!canvas || !cell) return;
  const size = state.value.size;
  const px = cell * (size + 1);
  const ctx = setupCanvas(canvas, px, px);
  drawGomoku(ctx, state.value, { cell, pad: cell / 2 });
}

function fit() {
  const wrap = wrapEl.value;
  if (!wrap) return;
  const rect = wrap.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) return;
  const size = state.value.size;
  const next = Math.max(10, Math.floor(Math.min(rect.width, rect.height) / (size + 1)));
  if (next !== cell) {
    cell = next;
    draw();
  }
}

function clearAiTimer() {
  if (aiTimer) clearTimeout(aiTimer);
  aiTimer = 0;
}

function scheduleAi() {
  clearAiTimer();
  const s = state.value;
  if (s.mode !== 'ai' || s.over) return;
  if (s.turn !== s.aiSide) return;
  aiTimer = setTimeout(() => {
    aiTimer = 0;
    const cur = state.value;
    if (cur.over || cur.mode !== 'ai' || cur.turn !== cur.aiSide) return;
    const idx = chooseAiMove(cur);
    if (idx < 0) return;
    state.value = placeStone(cur, idx);
    draw();
  }, 180);
}

function recordIfOver() {
  const s = state.value;
  if (!s.over || recorded) return;
  recorded = true;
  const result =
    s.mode === 'ai'
      ? { mode: 'ai', won: !s.draw && s.winner === opponentOf(s.aiSide), draw: Boolean(s.draw) }
      : { mode: 'pvp', won: !s.draw && s.winner !== 0, draw: Boolean(s.draw) };
  void saveResult(result);
}

async function saveResult(result) {
  try {
    const res = await invoke('games:record', { game: 'gomoku', result });
    if (res?.record) emit('recorded', res.record);
  } catch (err) {
    notify(`保存成绩失败：${err?.message || err}`, 'error');
  }
}

function onCanvasClick(event) {
  const canvas = canvasEl.value;
  if (!canvas || !cell) return;
  const s = state.value;
  if (s.over) return;
  if (s.mode === 'ai' && s.turn === s.aiSide) return;

  const rect = canvas.getBoundingClientRect();
  const size = s.size;
  const origin = cell; // pad(cell/2) + cell/2
  let x = Math.round((event.clientX - rect.left - origin) / cell);
  let y = Math.round((event.clientY - rect.top - origin) / cell);
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  const idx = y * size + x;
  if (s.board[idx] !== 0) return;

  state.value = placeStone(s, idx);
  draw();
  if (!state.value.over) scheduleAi();
}

function restart() {
  clearAiTimer();
  mode.value = state.value.mode;
  state.value = createGomokuState({ mode: mode.value, aiSide: GOMOKU_WHITE });
  recorded = false;
  draw();
  scheduleAi();
}

function changeMode(next) {
  if (mode.value === next) return;
  mode.value = next;
  restart();
}

function onKeyDown(event) {
  if (!shouldHandleKey(event, isPanelActive())) return;
  if (event.key === 'r' || event.key === 'R') {
    event.preventDefault();
    restart();
  }
}

watch(
  () => state.value.over,
  (over) => {
    if (over) recordIfOver();
  }
);

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  if (typeof ResizeObserver !== 'undefined' && wrapEl.value) {
    resizeObserver = new ResizeObserver(() => fit());
    resizeObserver.observe(wrapEl.value);
  }
  fit();
  draw();
  invoke('games:activity', { game: 'gomoku' }).catch(() => {});
});

onUnmounted(() => {
  clearAiTimer();
  window.removeEventListener('keydown', onKeyDown);
  if (resizeObserver) resizeObserver.disconnect();
  resizeObserver = null;
});
</script>

<template>
  <div class="mg-game">
    <div class="mg-stats">
      <span class="mg-diffs">
        <button
          v-for="lv in LEVELS"
          :key="lv.id"
          class="mg-tab"
          :class="{ on: level === lv.id }"
          type="button"
          @click="changeLevel(lv.id)"
        >{{ lv.label }}</button>
      </span>
      <span class="mg-stat">剩余雷 <b>{{ Math.max(0, remaining) }}</b></span>
      <span class="mg-stat">用时 <b>{{ timeText }}</b></span>
      <span class="mg-stat mg-dim">{{ bestText }}</span>
      <span class="mg-spacer"></span>
      <button class="mg-link" type="button" @click="restart">重开</button>
    </div>

    <div ref="boardEl" class="mg-ms" :style="boardVars" @contextmenu.prevent>
      <div class="mg-ms-grid" :style="gridVars">
        <button
          v-for="(cell, i) in displayCells"
          :key="i"
          class="mg-ms-cell"
          :class="cellClass(cell)"
          type="button"
          @click="onLeftClick(i)"
          @contextmenu.prevent="onRightClick(i)"
          @pointerdown="onPointerDown(i, $event)"
          @pointerup="onPointerUp"
          @pointerleave="cancelLongPress"
          @pointercancel="cancelLongPress"
        >{{ cellText(cell) }}</button>
      </div>
      <div v-if="banner" class="mg-banner">{{ banner }}</div>
    </div>

    <div class="mg-foot-hint">左键 开格 · 右键 插旗 · 长按（触屏）插旗 · 点已揭开的数字可快捷开格</div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { invoke, isPanelActive, notify } from '../api';
import { shouldHandleKey } from '../use-game-loop';
import {
  MINESWEEPER_LEVELS,
  MINESWEEPER_LEVEL_IDS,
  chordReveal,
  createMinesweeperState,
  isMinesweeperLevel,
  remainingMines,
  revealAllMines,
  revealCell,
  toggleFlag
} from '../../shared/minesweeper-logic.js';

const props = defineProps({ record: { type: Object, default: () => ({}) } });
const emit = defineEmits(['recorded']);

const LEVELS = MINESWEEPER_LEVEL_IDS.map((id) => MINESWEEPER_LEVELS[id]);

const level = ref('beginner');
const state = ref(createMinesweeperState('beginner'));
const elapsedMs = ref(0);
const boardEl = ref(null);
const cellSize = ref(26);
const recorded = ref(false);

let timer = 0;
let startedAt = 0;
let longPressTimer = 0;
let longPressFired = false;
let resizeObserver = null;

const remaining = computed(() => remainingMines(state.value));
const timeText = computed(() => formatTime(elapsedMs.value));
const bestText = computed(() => {
  const bucket = props.record?.byLevel?.[level.value];
  const best = bucket?.bestTimeMs;
  return best ? `最佳 ${formatTime(best)}` : '暂无最佳';
});

const displayCells = computed(() => {
  const s = state.value;
  if (!s.over || s.won) return s.cells;
  return revealAllMines(s.cells);
});

const gridVars = computed(() => ({
  gridTemplateColumns: `repeat(${state.value.cols}, ${cellSize.value}px)`
}));

const boardVars = computed(() => ({
  '--mg-ms-cell': `${cellSize.value}px`
}));

const banner = computed(() => {
  const s = state.value;
  if (s.won) return `通关！用时 ${formatTime(elapsedMs.value)} · 按 R 重开`;
  if (s.over && !s.won) return `踩到雷了 · 按 R 重开`;
  return '';
});

function formatTime(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function cellClass(cell) {
  if (cell.revealed) {
    if (cell.mine) return 'mg-ms-open mg-ms-mine';
    return cell.adjacent ? `mg-ms-open mg-ms-n${cell.adjacent}` : 'mg-ms-open';
  }
  return cell.flagged ? 'mg-ms-flag' : '';
}

function cellText(cell) {
  if (!cell.revealed) return cell.flagged ? '⚑' : '';
  if (cell.mine) return '✸';
  return cell.adjacent ? String(cell.adjacent) : '';
}

function startTimer() {
  if (timer) return;
  startedAt = Date.now();
  timer = setInterval(() => {
    if (state.value.over) return;
    elapsedMs.value = Date.now() - startedAt;
  }, 200);
}

function stopTimer() {
  if (timer) clearInterval(timer);
  timer = 0;
}

function fit() {
  const el = boardEl.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) return;
  const { cols, rows } = state.value;
  const size = Math.floor(Math.min((rect.width - 2) / cols, (rect.height - 2) / rows));
  cellSize.value = Math.max(12, Math.min(40, size));
}

function onLeftClick(i) {
  if (state.value.over) return;
  if (longPressFired) {
    longPressFired = false;
    return;
  }
  const cell = state.value.cells[i];
  if (cell.revealed) {
    const next = chordReveal(state.value, i, { rng: Math.random });
    if (next !== state.value) {
      state.value = next;
      afterMove();
    }
    return;
  }
  if (cell.flagged) return;
  if (!state.value.placed) startTimer();
  state.value = revealCell(state.value, i, { rng: Math.random });
  afterMove();
}

function onRightClick(i) {
  if (state.value.over) return;
  state.value = toggleFlag(state.value, i);
}

function onPointerDown(i, event) {
  if (event.pointerType === 'mouse') return;
  longPressFired = false;
  cancelLongPress();
  longPressTimer = setTimeout(() => {
    longPressTimer = 0;
    longPressFired = true;
    onRightClick(i);
  }, 420);
}

function onPointerUp() {
  cancelLongPress();
}

function cancelLongPress() {
  if (longPressTimer) clearTimeout(longPressTimer);
  longPressTimer = 0;
}

function afterMove() {
  if (!state.value.over) return;
  stopTimer();
  if (state.value.won && !recorded.value) {
    recorded.value = true;
    void saveResult(true);
  } else if (!state.value.won && !recorded.value) {
    recorded.value = true;
    void saveResult(false);
  }
}

async function saveResult(won) {
  try {
    const res = await invoke('games:record', {
      game: 'minesweeper',
      result: { level: level.value, won, timeMs: elapsedMs.value }
    });
    if (res?.record) emit('recorded', res.record);
  } catch (err) {
    notify(`保存成绩失败：${err?.message || err}`, 'error');
  }
}

function restart(nextLevel) {
  stopTimer();
  if (nextLevel && isMinesweeperLevel(nextLevel)) level.value = nextLevel;
  state.value = createMinesweeperState(level.value);
  elapsedMs.value = 0;
  recorded.value = false;
  longPressFired = false;
  fit();
}

function changeLevel(id) {
  if (level.value === id) return;
  restart(id);
}

function onKeyDown(event) {
  if (!shouldHandleKey(event, isPanelActive())) return;
  if (event.key === 'r' || event.key === 'R') {
    event.preventDefault();
    restart();
  }
}

watch(
  () => state.value.won,
  (won) => {
    if (won) afterMove();
  }
);

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  if (typeof ResizeObserver !== 'undefined' && boardEl.value) {
    resizeObserver = new ResizeObserver(() => fit());
    resizeObserver.observe(boardEl.value);
  }
  fit();
  invoke('games:activity', { game: 'minesweeper' }).catch(() => {});
});

onUnmounted(() => {
  stopTimer();
  cancelLongPress();
  window.removeEventListener('keydown', onKeyDown);
  if (resizeObserver) resizeObserver.disconnect();
  resizeObserver = null;
});
</script>

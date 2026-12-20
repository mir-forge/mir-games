<template>
  <div class="mg-game">
    <div class="mg-stats">
      <span class="mg-diffs">
        <button
          v-for="sz in SIZES"
          :key="sz.id"
          class="mg-tab"
          :class="{ on: sizeId === sz.id }"
          type="button"
          @click="changeSize(sz.id)"
        >{{ sz.label }}</button>
      </span>
      <span class="mg-stat">步数 <b>{{ state.moves }}</b></span>
      <span class="mg-stat">配对 <b>{{ state.matchedPairs }}/{{ state.totalPairs }}</b></span>
      <span class="mg-stat">用时 <b>{{ timeText }}</b></span>
      <span class="mg-stat mg-dim">{{ bestText }}</span>
      <span class="mg-spacer"></span>
      <button class="mg-link" type="button" @click="restart">重开</button>
    </div>

    <div class="mg-mem">
      <div class="mg-mem-grid" :style="gridVars">
        <button
          v-for="card in state.cards"
          :key="card.index"
          class="mg-mem-card"
          :class="{ 'mg-mem-up': card.faceUp || card.matched, 'mg-mem-matched': card.matched }"
          type="button"
          @click="onFlip(card.index)"
        >{{ card.faceUp || card.matched ? card.pairId + 1 : '' }}</button>
      </div>
      <div v-if="banner" class="mg-banner">{{ banner }}</div>
    </div>

    <div class="mg-foot-hint">点击翻开两张牌，图案相同即配对；不匹配会翻回 · R 重开</div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { invoke, isPanelActive, notify } from '../api';
import { shouldHandleKey } from '../use-game-loop';
import {
  MEMORY_SIZES,
  createMemoryState,
  flipCard,
  resolveMemorySize,
  resolveMismatch
} from '../../shared/memory-logic.js';

const props = defineProps({ record: { type: Object, default: () => ({}) } });
const emit = defineEmits(['recorded']);

const SIZES = MEMORY_SIZES;
const MISMATCH_DELAY_MS = 700;

const sizeId = ref('4x4');
const state = ref(createMemoryState({ ...resolveMemorySize('4x4'), rng: Math.random }));
const elapsedMs = ref(0);

let timer = 0;
let startedAt = 0;
let mismatchTimer = 0;
let recorded = false;

const timeText = computed(() => formatTime(elapsedMs.value));

const bestText = computed(() => {
  const key = String(state.value.cols);
  const bucket = props.record?.bySize?.[key];
  if (!bucket || (!bucket.bestMoves && !bucket.bestTimeMs)) return '暂无最佳';
  const parts = [];
  if (bucket.bestMoves) parts.push(`${bucket.bestMoves} 步`);
  if (bucket.bestTimeMs) parts.push(formatTime(bucket.bestTimeMs));
  return `最佳 ${parts.join(' / ')}`;
});

const gridVars = computed(() => ({
  gridTemplateColumns: `repeat(${state.value.cols}, minmax(0, 1fr))`
}));

const banner = computed(() => {
  if (!state.value.won) return '';
  return `全部配对！${state.value.moves} 步 · ${formatTime(elapsedMs.value)} · 按 R 重开`;
});

function formatTime(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function startTimer() {
  if (timer) return;
  startedAt = Date.now();
  timer = setInterval(() => {
    if (state.value.won) return;
    elapsedMs.value = Date.now() - startedAt;
  }, 200);
}

function stopTimer() {
  if (timer) clearInterval(timer);
  timer = 0;
}

function clearMismatchTimer() {
  if (mismatchTimer) clearTimeout(mismatchTimer);
  mismatchTimer = 0;
}

function onFlip(index) {
  if (state.value.won) return;
  if (!state.value.started) startTimer();
  const next = flipCard(state.value, index);
  if (next === state.value) {
    // 点到已翻开 / 已配对的牌：什么都不做
    return;
  }
  state.value = next;
  if (next.pending) {
    clearMismatchTimer();
    mismatchTimer = setTimeout(() => {
      mismatchTimer = 0;
      state.value = resolveMismatch(state.value);
    }, MISMATCH_DELAY_MS);
  } else if (next.won) {
    stopTimer();
  }
}

watch(
  () => state.value.won,
  (won) => {
    if (!won || recorded) return;
    recorded = true;
    stopTimer();
    void saveResult();
  }
);

async function saveResult() {
  try {
    const res = await invoke('games:record', {
      game: 'memory',
      result: {
        size: state.value.cols,
        won: true,
        moves: state.value.moves,
        timeMs: elapsedMs.value
      }
    });
    if (res?.record) emit('recorded', res.record);
  } catch (err) {
    notify(`保存成绩失败：${err?.message || err}`, 'error');
  }
}

function restart(nextSize) {
  clearMismatchTimer();
  stopTimer();
  const target = nextSize || sizeId.value;
  const found = MEMORY_SIZES.find((s) => s.id === target);
  sizeId.value = found ? found.id : '4x4';
  state.value = createMemoryState({ ...resolveMemorySize(sizeId.value), rng: Math.random });
  elapsedMs.value = 0;
  recorded = false;
}

function changeSize(next) {
  if (sizeId.value === next) return;
  restart(next);
}

function onKeyDown(event) {
  if (!shouldHandleKey(event, isPanelActive())) return;
  if (event.key === 'r' || event.key === 'R') {
    event.preventDefault();
    restart();
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  invoke('games:activity', { game: 'memory' }).catch(() => {});
});

onUnmounted(() => {
  clearMismatchTimer();
  stopTimer();
  window.removeEventListener('keydown', onKeyDown);
});
</script>

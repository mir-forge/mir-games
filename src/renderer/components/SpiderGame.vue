<template>
  <div class="mg-game">
    <div class="mg-stats">
      <span class="mg-diffs">
        <button
          v-for="d in DIFFICULTIES"
          :key="d.suits"
          class="mg-tab"
          :class="{ on: state.suits === d.suits }"
          type="button"
          @click="changeDifficulty(d.suits)"
        >{{ d.label }}</button>
      </span>
      <span class="mg-stat">步数 <b>{{ state.moves }}</b></span>
      <span class="mg-stat">收走 <b>{{ state.completed }}/8</b></span>
      <span class="mg-stat">剩余 <b>{{ remaining }}</b></span>
      <span class="mg-stat mg-dim">{{ bestText }}</span>
      <span class="mg-spacer"></span>
      <button class="mg-link" type="button" :disabled="!history.length" @click="undo">撤销</button>
      <button class="mg-link" type="button" @click="newGame()">新局</button>
    </div>

    <div ref="boardEl" class="mg-spider" :style="boardVars">
      <div class="mg-spider-inner">
        <div
          v-for="(col, ci) in state.columns"
          :key="ci"
          class="mg-col"
          :class="{ 'mg-col-target': targetCols.has(ci) }"
          :style="{ height: layout[ci].height + 'px' }"
          @pointerdown="onColumnPointerDown($event, ci)"
        >
          <div
            v-for="(card, ii) in col"
            :key="card.id"
            class="mg-card"
            :class="cardClass(card, ci, ii)"
            :style="{ top: layout[ci].offsets[ii] + 'px' }"
            @pointerdown.stop="onCardPointerDown($event, ci, ii)"
          >
            <template v-if="card.faceUp">
              <span class="mg-card-corner">{{ rankOnly(card.rank) }}{{ suitSymbol(card.suit) }}</span>
              <span class="mg-card-big">{{ suitSymbol(card.suit) }}</span>
            </template>
          </div>
        </div>
      </div>

      <div v-if="drag && drag.active" class="mg-drag" :style="dragStyle">
        <div
          v-for="(card, i) in drag.cards"
          :key="card.id"
          class="mg-card mg-card-drag"
          :class="{ 'mg-red': isRed(card.suit) }"
          :style="{ top: i * upOffset + 'px', height: cardH + 'px' }"
        >
          <span class="mg-card-corner">{{ rankOnly(card.rank) }}{{ suitSymbol(card.suit) }}</span>
          <span class="mg-card-big">{{ suitSymbol(card.suit) }}</span>
        </div>
      </div>
    </div>

    <div class="mg-foot">
      <button class="mg-link" type="button" :disabled="!canDeal" @click="deal">{{ dealText }}</button>
      <span class="mg-dim">{{ message || '点击选牌串 → 点击目标列移动；也可以直接拖拽；撤销可回退一步' }}</span>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { invoke, isPanelActive, notify } from '../api';
import { shouldHandleKey } from '../use-game-loop';
import {
  DIFFICULTIES,
  createSpiderState,
  cloneSpiderState,
  getMovableRunLength,
  canMoveCards,
  moveCards,
  canDealStock,
  dealStock,
  dealBlockReason,
  remainingCards,
  isWon,
  cardLabel
} from '../../shared/spider-logic.js';

const props = defineProps({ record: { type: Object, default: () => ({}) } });
const emit = defineEmits(['recorded']);

const boardEl = ref(null);
const state = ref(createSpiderState({ suits: 1, now: Date.now() }));
const history = ref([]);
const selected = ref(null);
const drag = ref(null);
const message = ref('');
const startedAt = ref(Date.now());
const boardW = ref(0);

const CARD_GAP = 6;
const MAX_HISTORY = 300;

let resizeObserver = null;
let moveHandler = null;
let upHandler = null;

/* ------------------------------------------------------------------ 尺寸 */

const cardW = computed(() => Math.max(30, Math.floor((boardW.value - CARD_GAP * 9) / 10)));
const cardH = computed(() => Math.round(cardW.value * 1.4));
const downOffset = computed(() => Math.max(6, Math.round(cardH.value * 0.16)));
const upOffset = computed(() => Math.max(10, Math.round(cardH.value * 0.28)));

const boardVars = computed(() => ({
  '--mg-card-w': `${cardW.value}px`,
  '--mg-card-h': `${cardH.value}px`,
  '--mg-card-gap': `${CARD_GAP}px`
}));

const layout = computed(() => {
  return state.value.columns.map((col) => {
    const offsets = [];
    let y = 0;
    for (let i = 0; i < col.length; i += 1) {
      offsets.push(y);
      y += col[i].faceUp ? upOffset.value : downOffset.value;
    }
    const last = offsets.length ? offsets[offsets.length - 1] + cardH.value : cardH.value;
    return { offsets, height: Math.max(cardH.value, last + 2) };
  });
});

/* ------------------------------------------------------------------ 文案 */

const remaining = computed(() => remainingCards(state.value));
const dealsLeft = computed(() => Math.floor(state.value.stock.length / 10));
const canDeal = computed(() => canDealStock(state.value));
const dealText = computed(() => (dealsLeft.value > 0 ? `发牌堆 · 还能发 ${dealsLeft.value} 次` : '发牌堆已空'));
const bestText = computed(() => {
  const best = props.record?.byDifficulty?.[String(state.value.suits)]?.bestMoves;
  return best ? `本难度最佳 ${best} 步` : '';
});

const targetCols = computed(() => {
  const out = new Set();
  const sel = selected.value;
  if (!sel) return out;
  for (let ci = 0; ci < state.value.columns.length; ci += 1) {
    if (ci !== sel.col && canMoveCards(state.value, sel.col, sel.index, ci)) out.add(ci);
  }
  return out;
});

/* ------------------------------------------------------------------ 渲染辅助 */

function isRed(suit) {
  return suit === 'hearts' || suit === 'diamonds';
}

function rankOnly(rank) {
  return cardLabel({ rank, suit: 'spades' }).replace('♠', '');
}

function suitSymbol(suit) {
  return cardLabel({ rank: 1, suit }).replace('A', '');
}

function cardClass(card, ci, ii) {
  const sel = selected.value;
  const isSelected = sel && sel.col === ci && ii >= sel.index;
  return {
    'mg-down': !card.faceUp,
    'mg-red': card.faceUp && isRed(card.suit),
    'mg-sel': Boolean(isSelected)
  };
}

const dragStyle = computed(() => {
  const d = drag.value;
  if (!d) return {};
  return {
    left: `${Math.round(d.x - cardW.value / 2)}px`,
    top: `${Math.round(d.y - cardH.value / 2)}px`,
    width: `${cardW.value}px`
  };
});

/* ------------------------------------------------------------------ 状态变更 */

function pushHistory() {
  history.value.push(cloneSpiderState(state.value));
  if (history.value.length > MAX_HISTORY) history.value.shift();
}

function tryMove(fromCol, startIndex, toCol) {
  if (!canMoveCards(state.value, fromCol, startIndex, toCol)) return false;
  const before = cloneSpiderState(state.value);
  const res = moveCards(state.value, fromCol, startIndex, toCol);
  if (!res.moved) return false;
  history.value.push(before);
  if (history.value.length > MAX_HISTORY) history.value.shift();
  state.value = res.state;
  selected.value = null;
  message.value = res.completedDelta > 0 ? `收走 ${res.completedDelta} 组完整序列` : '';
  if (res.state.won) void onWin();
  return true;
}

function undo() {
  if (!history.value.length) return;
  state.value = history.value.pop();
  selected.value = null;
  drag.value = null;
  message.value = '已撤销一步';
}

function deal() {
  const reason = dealBlockReason(state.value);
  if (reason) {
    message.value =
      reason === 'empty-column'
        ? '有空列时不能发牌（先把空列填上）'
        : reason === 'stock-empty'
          ? '发牌堆已经空了'
          : reason === 'won'
            ? '这一局已经通关了'
            : '现在不能发牌';
    return;
  }
  const before = cloneSpiderState(state.value);
  const res = dealStock(state.value);
  if (!res.dealt) return;
  history.value.push(before);
  if (history.value.length > MAX_HISTORY) history.value.shift();
  state.value = res.state;
  selected.value = null;
  message.value = res.completedDelta > 0 ? `收走 ${res.completedDelta} 组完整序列` : '';
  if (res.state.won) void onWin();
}

async function recordResult(result) {
  try {
    const res = await invoke('games:record', { game: 'spider', result });
    if (res?.record) emit('recorded', res.record);
  } catch (err) {
    notify(`保存成绩失败：${err?.message || err}`, 'error');
  }
}

async function onWin() {
  message.value = '通关！';
  await recordResult({
    suits: state.value.suits,
    won: true,
    moves: state.value.moves,
    timeMs: Math.max(1, Date.now() - startedAt.value)
  });
}

function newGame(nextSuits) {
  const suits = Number(nextSuits) === 2 || Number(nextSuits) === 4 ? Number(nextSuits) : 1;
  const prev = state.value;
  // 上一局打过但没通关 → 记一局未通关，统计里的局数才真实
  if (prev.moves > 0 && !isWon(prev)) {
    void recordResult({ suits: prev.suits, won: false, moves: prev.moves });
  }
  state.value = createSpiderState({ suits, now: Date.now() });
  history.value = [];
  selected.value = null;
  drag.value = null;
  message.value = '';
  startedAt.value = Date.now();
  invoke('games:activity', { game: 'spider' }).catch(() => {});
}

function changeDifficulty(suits) {
  if (suits === state.value.suits) return;
  newGame(suits);
}

/* ------------------------------------------------------------------ 交互 */

function handleClick(colIndex, index) {
  const sel = selected.value;
  if (sel) {
    if (sel.col === colIndex && sel.index === index) {
      selected.value = null;
      message.value = '';
      return;
    }
    if (sel.col !== colIndex && tryMove(sel.col, sel.index, colIndex)) return;
  }
  const col = state.value.columns[colIndex];
  if (index >= 0 && index < col.length && getMovableRunLength(col, index) > 0) {
    selected.value = { col: colIndex, index };
    message.value = '';
  } else {
    selected.value = null;
  }
}

function columnRects() {
  const root = boardEl.value;
  if (!root) return [];
  return Array.from(root.querySelectorAll('.mg-col')).map((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right };
  });
}

function columnAtX(clientX, rects) {
  for (let i = 0; i < rects.length; i += 1) {
    if (clientX >= rects[i].left && clientX <= rects[i].right) return i;
  }
  return null;
}

function cleanupDragListeners() {
  if (moveHandler) window.removeEventListener('pointermove', moveHandler);
  if (upHandler) window.removeEventListener('pointerup', upHandler);
  moveHandler = null;
  upHandler = null;
}

function onColumnPointerDown(event, colIndex) {
  if (selected.value && selected.value.col !== colIndex) {
    if (tryMove(selected.value.col, selected.value.index, colIndex)) return;
  }
  selected.value = null;
  message.value = '';
}

function onCardPointerDown(event, colIndex, index) {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  const col = state.value.columns[colIndex];
  const card = col?.[index];
  if (!card || !card.faceUp) {
    onColumnPointerDown(event, colIndex);
    return;
  }
  const movable = getMovableRunLength(col, index) > 0;
  const startX = event.clientX;
  const startY = event.clientY;
  const rects = columnRects();
  const cards = movable ? col.slice(index).map((c) => ({ ...c })) : [];

  const move = (ev) => {
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    if (!drag.value && movable && Math.hypot(dx, dy) > 6) {
      drag.value = { fromCol: colIndex, fromIndex: index, x: ev.clientX, y: ev.clientY, active: true, cards };
    } else if (drag.value) {
      drag.value = { ...drag.value, x: ev.clientX, y: ev.clientY };
    }
  };

  const up = (ev) => {
    cleanupDragListeners();
    const dragging = drag.value && drag.value.active;
    if (dragging) {
      const to = columnAtX(ev.clientX, rects);
      const from = drag.value.fromCol;
      const fromIndex = drag.value.fromIndex;
      drag.value = null;
      if (to === null) return;
      if (to === from) return;
      if (!tryMove(from, fromIndex, to)) message.value = '这里放不下';
      return;
    }
    drag.value = null;
    handleClick(colIndex, index);
  };

  cleanupDragListeners();
  moveHandler = move;
  upHandler = up;
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function onKeyDown(event) {
  if (!shouldHandleKey(event, isPanelActive())) return;
  const key = event.key;
  if (key === 'z' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    undo();
    return;
  }
  if (key === 'u' || key === 'U') {
    event.preventDefault();
    undo();
  } else if (key === 'd' || key === 'D' || key === 'Enter') {
    event.preventDefault();
    deal();
  } else if (key === 'n' || key === 'N') {
    event.preventDefault();
    newGame();
  } else if (key === 'Escape') {
    selected.value = null;
  }
}

function onResize(entries) {
  for (const entry of entries) {
    const w = Math.floor(entry.contentRect.width);
    if (w > 0 && w !== boardW.value) boardW.value = w;
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  if (typeof ResizeObserver !== 'undefined' && boardEl.value) {
    resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(boardEl.value);
    boardW.value = Math.floor(boardEl.value.clientWidth);
  }
  invoke('games:activity', { game: 'spider' }).catch(() => {});
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  cleanupDragListeners();
  if (resizeObserver) resizeObserver.disconnect();
  resizeObserver = null;
});
</script>

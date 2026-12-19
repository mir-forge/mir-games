<template>
  <div class="mg-root">
    <header class="mg-bar">
      <nav class="mg-tabs" role="tablist">
        <button
          v-for="g in GAMES"
          :key="g.id"
          class="mg-tab"
          :class="{ on: active === g.id }"
          type="button"
          role="tab"
          :aria-selected="active === g.id"
          @click="switchGame(g.id)"
        >{{ g.label }}</button>
      </nav>
      <span class="mg-spacer"></span>
      <label class="mg-opt" title="开启后，每次开始玩会自动向 Mirai 发一条静默事件（priority low / 不回复），默认关闭">
        <input type="checkbox" :checked="emitActivity" @change="toggleActivity" />
        静默提示 Mirai
      </label>
    </header>

    <div class="mg-stage">
      <SnakeGame v-if="active === 'snake'" :record="scores.snake" @recorded="onRecorded('snake', $event)" />
      <TetrisGame v-else-if="active === 'tetris'" :record="scores.tetris" @recorded="onRecorded('tetris', $event)" />
      <SpiderGame v-else :record="scores.spider" @recorded="onRecorded('spider', $event)" />
    </div>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import { invoke, notify } from '../api';
import SnakeGame from './SnakeGame.vue';
import TetrisGame from './TetrisGame.vue';
import SpiderGame from './SpiderGame.vue';
import { defaultGameRecord } from '../../shared/score-model.js';

const GAMES = [
  { id: 'snake', label: '贪吃蛇' },
  { id: 'tetris', label: '俄罗斯方块' },
  { id: 'spider', label: '蜘蛛纸牌' }
];

const active = ref('snake');
const emitActivity = ref(false);
const scores = reactive({
  snake: defaultGameRecord('snake'),
  tetris: defaultGameRecord('tetris'),
  spider: defaultGameRecord('spider')
});

function applyState(res) {
  if (!res) return;
  for (const game of ['snake', 'tetris', 'spider']) {
    if (res.games && res.games[game]) scores[game] = res.games[game];
  }
  if (res.settings) emitActivity.value = res.settings.emitActivity === true;
}

function switchGame(id) {
  if (active.value === id) return;
  active.value = id;
}

function onRecorded(game, record) {
  if (record) scores[game] = record;
}

async function toggleActivity(e) {
  const next = Boolean(e?.target?.checked);
  emitActivity.value = next;
  try {
    applyState(await invoke('games:settings:save', { emitActivity: next }));
  } catch (err) {
    emitActivity.value = !next;
    notify(`保存设置失败：${err?.message || err}`, 'error');
  }
}

onMounted(async () => {
  try {
    applyState(await invoke('games:scores'));
  } catch (err) {
    notify(`加载成绩失败：${err?.message || err}`, 'error');
  }
});
</script>

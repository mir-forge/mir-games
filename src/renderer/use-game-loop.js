/**
 * 游戏运行时（requestAnimationFrame 循环的开关与清理）。
 *
 * 两条硬约束（用户明确要求，别在后台空转烧 CPU）：
 *  1. 面板被切走（MIR 用 visibility:hidden 藏起来，组件不会卸载）→ 必须停 rAF；
 *  2. 游戏暂停 / 结束 → 停 rAF。
 *
 * 做法：
 *  - `shouldRun()` 由各游戏给出（不暂停、不结束、无浮层）；
 *  - 一个 200ms 的轻量看门狗（只读一个字符串比较）负责发现「面板又回到前台了」并把
 *    rAF 重新拉起来 —— rAF 停掉之后没有别的东西能唤醒循环；
 *  - 组件卸载（切到别的游戏是 v-if 卸载）时 stop + 清掉看门狗与监听。
 *
 * 注意：这里完全不碰 Canvas / 规则，只负责「什么时候调 onFrame」。
 */

import { onMounted, onUnmounted, ref } from 'vue';
import { isPanelActive } from './api.js';

export function useGameRuntime({ shouldRun, onFrame, onResume, watchdogMs = 200 } = {}) {
  let rafId = 0;
  let lastTs = 0;
  let loopRunning = false;
  let timer = 0;

  const panelActive = ref(true);
  const docVisible = ref(typeof document === 'undefined' ? true : document.visibilityState !== 'hidden');

  function frame(ts) {
    if (!loopRunning) return;
    const dt = lastTs ? Math.min(250, ts - lastTs) : 0;
    lastTs = ts;
    try {
      onFrame?.(dt, ts);
    } catch (err) {
      console.error('[mir-games] frame error', err);
    }
    if (loopRunning) rafId = requestAnimationFrame(frame);
  }

  function start() {
    if (loopRunning) return;
    loopRunning = true;
    lastTs = 0;
    rafId = requestAnimationFrame(frame);
  }

  function stop() {
    loopRunning = false;
    lastTs = 0;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  /** 重新评估：面板在前台 && 文档可见 && 游戏需要跑 → 跑，否则停。 */
  function sync() {
    const active = isPanelActive();
    panelActive.value = active;
    const visible = typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';
    docVisible.value = visible;
    const want = active && visible && Boolean(shouldRun?.());
    if (want && !loopRunning) {
      start();
      try {
        onResume?.();
      } catch (err) {
        console.error('[mir-games] resume error', err);
      }
    } else if (!want && loopRunning) {
      stop();
    }
  }

  function onVisibilityChange() {
    sync();
  }

  onMounted(() => {
    sync();
    timer = setInterval(sync, watchdogMs);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange);
  });

  onUnmounted(() => {
    stop();
    if (timer) clearInterval(timer);
    timer = 0;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange);
  });

  return {
    sync,
    start,
    stop,
    isLoopRunning: () => loopRunning,
    panelActive,
    docVisible
  };
}

/** 键盘事件是否应该被游戏吃掉：面板在前台，且焦点不在输入框里。 */
export function shouldHandleKey(event, isActive) {
  if (!isActive) return false;
  const el = event?.target;
  if (el && typeof el.tagName === 'string') {
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable) return false;
  }
  return true;
}

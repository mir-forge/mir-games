/**
 * mir-games 主进程入口：注册面板 IPC，持久化最高分 / 通关记录。
 *
 * 不做任何定时器、不做轮询：只有面板真的调用 IPC 时才动一下磁盘。
 * （游戏循环完全在渲染层，且切走 / 关闭面板就停 rAF，见 renderer/use-game-loop.js）
 */

import { homedir } from 'node:os';
import { ScoreStore } from '../shared/score-store.js';
import { resolveGamesDataDir } from '../shared/paths.js';
import { GAME_IDS, GAME_LABELS, isGameId } from '../shared/score-model.js';

let active = null;

function wrap(fn) {
  return async (...args) => {
    try {
      const data = await fn(...args);
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  };
}

/** 数据目录：`<ctx.paths.home>/.mir/mir-games`（可由 MIR_GAMES_DATA_DIR 覆盖，与 MCP 侧同一套解析）。 */
function resolveDataDir(ctx) {
  const home = ctx?.paths?.home || homedir();
  return resolveGamesDataDir({ env: process.env, home });
}

export async function activate(ctx) {
  const dataDir = resolveDataDir(ctx);
  const store = new ScoreStore({ dataDir });
  await store.load();

  active = { store, ctx, dataDir };

  const scoresPayload = async () => ({
    games: await store.readAll(),
    settings: await store.readSettings(),
    labels: GAME_LABELS,
    gameIds: GAME_IDS
  });

  ctx.ipc.registerHandler(
    'games:scores',
    wrap(async () => scoresPayload())
  );

  // 记录一局结果（只增不减：applyGameResult 只在更高时才覆盖 highScore）
  ctx.ipc.registerHandler(
    'games:record',
    wrap(async (input = {}) => {
      const game = String(input?.game || '');
      if (!isGameId(game)) throw new Error(`未知的游戏：${game}`);
      const res = await store.record(game, input?.result || input || {});
      return { ...res, ...(await scoresPayload()) };
    })
  );

  ctx.ipc.registerHandler(
    'games:settings:save',
    wrap(async (patch = {}) => {
      const settings = await store.saveSettings({
        emitActivity: patch?.emitActivity === true
      });
      return { settings, ...(await scoresPayload()) };
    })
  );

  /**
   * 「用户开始玩某款游戏」——默认关闭的静默事件（priority low / replyPolicy silent）。
   * 开关在面板底部，默认 false；关闭时这里直接返回 { emitted: false }。
   */
  ctx.ipc.registerHandler(
    'games:activity',
    wrap(async (input = {}) => {
      const game = String(input?.game || '');
      if (!isGameId(game)) throw new Error(`未知的游戏：${game}`);
      const gate = await store.checkActivity(game);
      if (!gate.emit) return { emitted: false, reason: gate.reason };
      const label = GAME_LABELS[game] || game;
      const event = {
        source: 'plugin:mir-games',
        eventType: 'games.activity',
        title: `用户在玩${label}`,
        body: `用户刚在 MIR 侧栏打开了「${label}」。这是休闲时间，不需要主动搭话或打扰；用户自己提起时再回应即可。`,
        dedupeKey: gate.dedupeKey,
        priority: 'low',
        replyPolicy: 'silent',
        payload: { game, label, at: new Date().toISOString() }
      };
      try {
        await ctx.assistant?.emitEvent?.(event);
      } catch (err) {
        ctx.logger?.warn?.(`mir-games 静默事件投递失败：${err?.message || err}`);
        return { emitted: false, reason: 'emit-failed' };
      }
      return { emitted: true, dedupeKey: gate.dedupeKey };
    })
  );

  ctx.logger?.info?.(`mir-games main plugin activated (dataDir=${dataDir})`);
}

export async function deactivate() {
  active = null;
}

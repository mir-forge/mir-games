/**
 * 成绩持久化（每款游戏一个文件，原子写 + 串行锁）。
 *
 *   ~/.mir/mir-games/snake.json / tetris.json / spider.json
 *   ~/.mir/mir-games/settings.json    面板设置（目前只有「玩游戏时静默通知 Mirai」，默认关）
 *   ~/.mir/mir-games/activity.json    「玩游戏」静默事件的冷却时间戳
 *
 * 主进程（面板 IPC）与 MCP Server 是两个进程，各自持有 ScoreStore 实例：
 * 每次写都在**锁内重新读盘**再改，避免用旧快照覆盖对方（与 mir-todo 同一套做法）。
 */

import { mkdir, readFile, writeFile, rename, chmod, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { GAME_IDS, applyGameResult, defaultGameRecord, isGameId, normalizeGameRecord } from './score-model.js';
import { ACTIVITY_FILE_NAME, SETTINGS_FILE_NAME, scoreFilePath } from './paths.js';

export const STORE_VERSION = 1;
export const DEFAULT_SETTINGS = Object.freeze({ emitActivity: false, activityCooldownMs: 20 * 60 * 1000 });

export async function atomicWriteJson(filePath, data) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.floor(Math.random() * 1e6)}.tmp`;
  try {
    await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await chmod(tmp, 0o600).catch(() => {});
    await rename(tmp, filePath);
    await chmod(filePath, 0o600).catch(() => {});
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

async function readJsonSafe(filePath, fallback) {
  try {
    const text = await readFile(filePath, 'utf8');
    if (!text.trim()) return fallback;
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function normalizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const cooldown = Number(src.activityCooldownMs);
  return {
    emitActivity: src.emitActivity === true,
    activityCooldownMs: Number.isFinite(cooldown) && cooldown >= 0 ? Math.round(cooldown) : DEFAULT_SETTINGS.activityCooldownMs
  };
}

export class ScoreStore {
  constructor({ dataDir, now = () => Date.now() } = {}) {
    if (!dataDir) throw new Error('ScoreStore 需要 dataDir');
    this.dataDir = dataDir;
    this.now = typeof now === 'function' ? now : () => Date.now();
    this.settings = { ...DEFAULT_SETTINGS };
    this.activity = {};
    this._chain = Promise.resolve();
    this._loaded = false;
  }

  pathFor(game) {
    return scoreFilePath(game, this.dataDir);
  }

  get settingsPath() {
    return join(this.dataDir, SETTINGS_FILE_NAME);
  }

  get activityPath() {
    return join(this.dataDir, ACTIVITY_FILE_NAME);
  }

  /** 串行化所有「读-改-写」。 */
  _withLock(fn) {
    const run = this._chain.then(fn, fn);
    this._chain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async load() {
    await mkdir(this.dataDir, { recursive: true });
    this.settings = normalizeSettings(await readJsonSafe(this.settingsPath, {}));
    const rawActivity = await readJsonSafe(this.activityPath, {});
    this.activity = rawActivity && typeof rawActivity === 'object' ? { ...rawActivity } : {};
    this._loaded = true;
    return this;
  }

  async _readRaw(game) {
    if (!isGameId(game)) throw new Error(`未知的游戏：${game}`);
    return readJsonSafe(this.pathFor(game), null);
  }

  async read(game) {
    if (!isGameId(game)) throw new Error(`未知的游戏：${game}`);
    return normalizeGameRecord(game, await this._readRaw(game));
  }

  async readAll() {
    const out = {};
    for (const game of GAME_IDS) out[game] = await this.read(game);
    return out;
  }

  /** 记录一局结果：锁内重新读盘 → applyGameResult → 原子写回。 */
  record(game, result = {}) {
    return this._withLock(async () => {
      if (!isGameId(game)) throw new Error(`未知的游戏：${game}`);
      const raw = await this._readRaw(game); // 锁内重新读盘，避免用旧快照覆盖另一个进程刚写入的成绩
      const before = normalizeGameRecord(game, raw);
      const at = new Date(this.now());
      const applied = applyGameResult(before, game, result, { at });
      await mkdir(this.dataDir, { recursive: true });
      await atomicWriteJson(this.pathFor(game), applied.record);
      return { record: applied.record, improved: applied.improved, previousHighScore: applied.previousHighScore };
    });
  }

  async readSettings() {
    if (!this._loaded) await this.load();
    this.settings = normalizeSettings(await readJsonSafe(this.settingsPath, this.settings));
    return { ...this.settings };
  }

  saveSettings(patch = {}) {
    return this._withLock(async () => {
      const current = normalizeSettings(await readJsonSafe(this.settingsPath, this.settings));
      const next = normalizeSettings({ ...current, ...(patch || {}) });
      await mkdir(this.dataDir, { recursive: true });
      await atomicWriteJson(this.settingsPath, next);
      this.settings = next;
      return { ...next };
    });
  }

  /**
   * 「用户在玩游戏」静默事件：默认关闭；开启后同一款游戏在冷却窗口内只发一次。
   * 返回 { emit, dedupeKey, reason }。
   */
  checkActivity(game) {
    return this._withLock(async () => {
      if (!isGameId(game)) throw new Error(`未知的游戏：${game}`);
      const settings = normalizeSettings(await readJsonSafe(this.settingsPath, this.settings));
      if (!settings.emitActivity) return { emit: false, dedupeKey: null, reason: 'disabled' };
      const rawActivity = await readJsonSafe(this.activityPath, this.activity);
      const activity = rawActivity && typeof rawActivity === 'object' ? { ...rawActivity } : {};
      const now = this.now();
      const last = Number(activity[game] || 0);
      const cooldown = settings.activityCooldownMs || DEFAULT_SETTINGS.activityCooldownMs;
      if (last && now - last < cooldown) {
        return { emit: false, dedupeKey: null, reason: 'cooldown' };
      }
      activity[game] = now;
      await mkdir(this.dataDir, { recursive: true });
      await atomicWriteJson(this.activityPath, activity);
      this.activity = activity;
      return { emit: true, dedupeKey: activityDedupeKey(game, now), reason: null };
    });
  }
}

/** `games.activity:<game>:<YYYY-MM-DDTHH>`（同一小时同一款游戏不会重复广播）。 */
export function activityDedupeKey(game, ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  const hourKey = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}`;
  return `games.activity:${game}:${hourKey}`;
}

export { defaultGameRecord };

/**
 * 数据目录解析：主进程与 MCP Server 共用同一份成绩文件。
 *
 * 规范目录：`~/.mir/mir-games`（每款游戏一个 JSON，用户可读可备份）。
 * 可用 `MIR_GAMES_DATA_DIR` 覆盖（MIR 拉起 MCP Server 时会注入 `${pluginDataDir}`），
 * 规则与 mir-note / mir-todo 一致：**规范目录优先**——只有「规范目录还没初始化、
 * 而传入目录已经有成绩文件」时才用传入的那个，保证面板（主进程）与 MCP 落在同一批文件上。
 */

import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { GAME_IDS } from './score-model.js';

export const SETTINGS_FILE_NAME = 'settings.json';
export const ACTIVITY_FILE_NAME = 'activity.json';

export function expandHome(targetPath, home = homedir()) {
  const raw = String(targetPath ?? '').trim();
  if (!raw) return '';
  if (raw === '~') return home;
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return join(home, raw.slice(2));
  return raw;
}

/** `~/.mir/mir-games` */
export function canonicalGamesDir(home = homedir()) {
  return join(home, '.mir', 'mir-games');
}

export function scoreFilePath(game, dir) {
  return join(dir, `${game}.json`);
}

/** 该目录里是否已经有任意一款游戏的成绩文件（即已经初始化过）。 */
export function looksInitialized(dir) {
  if (!dir) return false;
  try {
    return GAME_IDS.some((game) => existsSync(join(dir, `${game}.json`)));
  } catch {
    return false;
  }
}

/**
 * Resolve the games data directory.
 * @param {{ env?: Record<string, string|undefined>, home?: string, explicitDir?: string }} [opts]
 */
export function resolveGamesDataDir({ env = process.env, home = homedir(), explicitDir } = {}) {
  const canonical = canonicalGamesDir(home);
  const explicit = expandHome(explicitDir || env?.MIR_GAMES_DATA_DIR, home);
  if (!explicit) return canonical;
  if (resolve(explicit) === resolve(canonical)) return canonical;
  if (looksInitialized(canonical)) return canonical;
  if (looksInitialized(explicit)) return resolve(explicit);
  return canonical;
}

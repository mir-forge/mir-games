/**
 * 最高分 / 战绩数据模型（纯函数）。
 *
 * 每款游戏一个独立文件（`~/.mir/mir-games/<game>.json`，"按游戏分开存"）：
 *   snake.json   { version, game:'snake', highScore, bestAt, plays, totalScore, lastScore, updatedAt }
 *   tetris.json  { version, game:'tetris', highScore, bestAt, plays, bestLines, totalLines, bestLevel, updatedAt }
 *   spider.json  { version, game:'spider', plays, wins, bestMoves, bestTimeMs, byDifficulty: { '1'|'2'|'4': {...} }, updatedAt }
 */

export const GAME_IDS = Object.freeze(['snake', 'tetris', 'spider']);
export const GAME_LABELS = Object.freeze({ snake: '贪吃蛇', tetris: '俄罗斯方块', spider: '蜘蛛纸牌' });
export const SCORE_FILE_VERSION = 1;

export function isGameId(game) {
  return GAME_IDS.includes(game);
}

export function defaultGameRecord(game) {
  if (game === 'snake') {
    return { version: SCORE_FILE_VERSION, game, highScore: 0, bestAt: null, plays: 0, totalScore: 0, lastScore: 0, updatedAt: null };
  }
  if (game === 'tetris') {
    return {
      version: SCORE_FILE_VERSION,
      game,
      highScore: 0,
      bestAt: null,
      plays: 0,
      bestLines: 0,
      totalLines: 0,
      bestLevel: 1,
      lastScore: 0,
      updatedAt: null
    };
  }
  if (game === 'spider') {
    const byDifficulty = {};
    for (const suits of [1, 2, 4]) {
      byDifficulty[String(suits)] = { plays: 0, wins: 0, bestMoves: null, bestTimeMs: null, bestAt: null };
    }
    return { version: SCORE_FILE_VERSION, game, plays: 0, wins: 0, bestMoves: null, bestTimeMs: null, byDifficulty, updatedAt: null };
  }
  throw new Error(`未知的游戏：${game}`);
}

function intOr(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.round(n));
}

function positiveOrNull(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

function minPositiveOrNull(a, b) {
  const x = positiveOrNull(a);
  const y = positiveOrNull(b);
  if (x === null) return y;
  if (y === null) return x;
  return Math.min(x, y);
}

/** 把磁盘上读到的任意 JSON 收敛成合法记录（字段缺失/类型不对一律回退默认值）。 */
export function normalizeGameRecord(game, raw) {
  const base = defaultGameRecord(game);
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base };
  if (game === 'snake') {
    out.highScore = intOr(raw.highScore, 0);
    out.bestAt = raw.bestAt ? String(raw.bestAt) : null;
    out.plays = intOr(raw.plays, 0);
    out.totalScore = intOr(raw.totalScore, 0);
    out.lastScore = intOr(raw.lastScore, 0);
    out.updatedAt = raw.updatedAt ? String(raw.updatedAt) : null;
    return out;
  }
  if (game === 'tetris') {
    out.highScore = intOr(raw.highScore, 0);
    out.bestAt = raw.bestAt ? String(raw.bestAt) : null;
    out.plays = intOr(raw.plays, 0);
    out.bestLines = intOr(raw.bestLines, 0);
    out.totalLines = intOr(raw.totalLines, 0);
    out.bestLevel = Math.max(1, intOr(raw.bestLevel, 1));
    out.lastScore = intOr(raw.lastScore, 0);
    out.updatedAt = raw.updatedAt ? String(raw.updatedAt) : null;
    return out;
  }
  out.plays = intOr(raw.plays, 0);
  out.wins = intOr(raw.wins, 0);
  out.bestMoves = positiveOrNull(raw.bestMoves);
  out.bestTimeMs = positiveOrNull(raw.bestTimeMs);
  out.updatedAt = raw.updatedAt ? String(raw.updatedAt) : null;
  const by = raw.byDifficulty && typeof raw.byDifficulty === 'object' ? raw.byDifficulty : {};
  for (const suits of ['1', '2', '4']) {
    const src = by[suits] && typeof by[suits] === 'object' ? by[suits] : {};
    out.byDifficulty[suits] = {
      plays: intOr(src.plays, 0),
      wins: intOr(src.wins, 0),
      bestMoves: positiveOrNull(src.bestMoves),
      bestTimeMs: positiveOrNull(src.bestTimeMs),
      bestAt: src.bestAt ? String(src.bestAt) : null
    };
  }
  return out;
}

/**
 * 把一局结果并入记录（纯函数，返回新记录，不写盘）。
 * 结果形状按游戏：
 *   snake:  { score, at? }
 *   tetris: { score, lines?, level?, at? }
 *   spider: { suits, won, moves?, timeMs?, at? }
 */
export function applyGameResult(record, game, result = {}, { at = new Date() } = {}) {
  const iso = toIso(at);
  const next = normalizeGameRecord(game, record);

  if (game === 'snake') {
    const score = intOr(result.score, 0);
    next.plays += 1;
    next.totalScore += score;
    next.lastScore = score;
    const improved = score > next.highScore;
    if (improved) {
      next.highScore = score;
      next.bestAt = iso;
    }
    next.updatedAt = iso;
    return { record: next, improved: { highScore: improved }, previousHighScore: normalizeGameRecord(game, record).highScore };
  }

  if (game === 'tetris') {
    const score = intOr(result.score, 0);
    const lines = intOr(result.lines, 0);
    const level = Math.max(1, intOr(result.level, 1));
    next.plays += 1;
    next.totalLines += lines;
    next.lastScore = score;
    const improved = score > next.highScore;
    if (improved) {
      next.highScore = score;
      next.bestAt = iso;
    }
    if (lines > next.bestLines) next.bestLines = lines;
    if (level > next.bestLevel) next.bestLevel = level;
    next.updatedAt = iso;
    return { record: next, improved: { highScore: improved }, previousHighScore: normalizeGameRecord(game, record).highScore };
  }

  if (game === 'spider') {
    const suits = Number(result.suits) === 2 || Number(result.suits) === 4 ? Number(result.suits) : 1;
    const key = String(suits);
    const won = Boolean(result.won);
    const moves = positiveOrNull(result.moves);
    const timeMs = positiveOrNull(result.timeMs);
    next.plays += 1;
    if (!next.byDifficulty[key]) next.byDifficulty[key] = { plays: 0, wins: 0, bestMoves: null, bestTimeMs: null, bestAt: null };
    const bucket = next.byDifficulty[key];
    bucket.plays += 1;
    let improved = false;
    if (won) {
      next.wins += 1;
      bucket.wins += 1;
      if (moves !== null && (bucket.bestMoves === null || moves < bucket.bestMoves)) {
        bucket.bestMoves = moves;
        improved = true;
      }
      if (timeMs !== null && (bucket.bestTimeMs === null || timeMs < bucket.bestTimeMs)) {
        bucket.bestTimeMs = timeMs;
      }
      bucket.bestAt = iso;
      next.bestMoves = minPositiveOrNull(next.bestMoves, moves);
      next.bestTimeMs = minPositiveOrNull(next.bestTimeMs, timeMs);
    }
    next.updatedAt = iso;
    return { record: next, improved: { bestMoves: improved }, previousHighScore: null };
  }

  throw new Error(`未知的游戏：${game}`);
}

function toIso(at) {
  if (at instanceof Date) return at.toISOString();
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

/** 给 MCP 工具 / 面板用的摘要文案。 */
export function summarizeRecord(game, record) {
  const rec = normalizeGameRecord(game, record);
  if (game === 'snake') {
    return `最高分 ${rec.highScore}（玩过 ${rec.plays} 局）`;
  }
  if (game === 'tetris') {
    return `最高分 ${rec.highScore}（单局最多消 ${rec.bestLines} 行，最高 ${rec.bestLevel} 级，玩过 ${rec.plays} 局）`;
  }
  const parts = [`通关 ${rec.wins} 次 / 共 ${rec.plays} 局`];
  for (const suits of ['1', '2', '4']) {
    const b = rec.byDifficulty[suits];
    parts.push(`${suits} 花色：${b.wins} 胜 / ${b.plays} 局${b.bestMoves ? `，最少 ${b.bestMoves} 步` : ''}`);
  }
  return parts.join('；');
}

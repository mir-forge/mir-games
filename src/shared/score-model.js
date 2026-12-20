/**
 * 最高分 / 战绩数据模型（纯函数）。
 *
 * 每款游戏一个独立文件（`~/.mir/mir-games/<game>.json`，"按游戏分开存"）：
 *   snake.json        { version, game:'snake', highScore, bestAt, plays, totalScore, lastScore, updatedAt }
 *   tetris.json       { version, game:'tetris', highScore, bestAt, plays, bestLines, totalLines, bestLevel, updatedAt }
 *   spider.json       { version, game:'spider', plays, wins, bestMoves, bestTimeMs, byDifficulty: { '1'|'2'|'4': {...} }, updatedAt }
 *   g2048.json        { version, game:'g2048', highScore, bestTile, bestAt, plays, totalScore, lastScore, updatedAt }
 *   minesweeper.json  { version, game:'minesweeper', plays, wins, bestTimeMs, byLevel: { beginner|intermediate|expert }, updatedAt }
 *   breakout.json     { version, game:'breakout', highScore, bestLevel, bestAt, plays, totalScore, lastScore, updatedAt }
 *   gomoku.json       { version, game:'gomoku', plays, wins, losses, aiPlays, aiWins, aiLosses, updatedAt }
 *   memory.json       { version, game:'memory', plays, wins, bestMoves, bestTimeMs, bySize: { '4'|'6': {...} }, updatedAt }
 */

export const GAME_IDS = Object.freeze([
  'snake',
  'tetris',
  'spider',
  'g2048',
  'minesweeper',
  'breakout',
  'gomoku',
  'memory'
]);

export const GAME_LABELS = Object.freeze({
  snake: '贪吃蛇',
  tetris: '俄罗斯方块',
  spider: '蜘蛛纸牌',
  g2048: '2048',
  minesweeper: '扫雷',
  breakout: '打砖块',
  gomoku: '五子棋',
  memory: '记忆翻牌'
});

export const SCORE_FILE_VERSION = 1;

export const MINESWEEPER_LEVEL_KEYS = Object.freeze(['beginner', 'intermediate', 'expert']);
export const MEMORY_SIZE_KEYS = Object.freeze(['4', '6']);

export function isGameId(game) {
  return GAME_IDS.includes(game);
}

function emptyTimedBucket() {
  return { plays: 0, wins: 0, bestMoves: null, bestTimeMs: null, bestAt: null };
}

function emptyLevelBucket() {
  return { plays: 0, wins: 0, bestTimeMs: null, bestAt: null };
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
  if (game === 'g2048') {
    return {
      version: SCORE_FILE_VERSION,
      game,
      highScore: 0,
      bestTile: 0,
      bestAt: null,
      plays: 0,
      totalScore: 0,
      lastScore: 0,
      updatedAt: null
    };
  }
  if (game === 'minesweeper') {
    const byLevel = {};
    for (const key of MINESWEEPER_LEVEL_KEYS) byLevel[key] = { plays: 0, wins: 0, bestTimeMs: null, bestAt: null };
    return { version: SCORE_FILE_VERSION, game, plays: 0, wins: 0, bestTimeMs: null, byLevel, updatedAt: null };
  }
  if (game === 'breakout') {
    return {
      version: SCORE_FILE_VERSION,
      game,
      highScore: 0,
      bestLevel: 1,
      bestAt: null,
      plays: 0,
      totalScore: 0,
      lastScore: 0,
      updatedAt: null
    };
  }
  if (game === 'gomoku') {
    return {
      version: SCORE_FILE_VERSION,
      game,
      plays: 0,
      wins: 0,
      losses: 0,
      aiPlays: 0,
      aiWins: 0,
      aiLosses: 0,
      bestAt: null,
      updatedAt: null
    };
  }
  if (game === 'memory') {
    const bySize = {};
    for (const key of MEMORY_SIZE_KEYS) bySize[key] = emptyTimedBucket();
    return { version: SCORE_FILE_VERSION, game, plays: 0, wins: 0, bestMoves: null, bestTimeMs: null, bySize, updatedAt: null };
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

function isoOrNull(value) {
  return value ? String(value) : null;
}

function normalizeBucketMap(raw, keys, factory) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const key of keys) {
    const bucket = src[key] && typeof src[key] === 'object' ? src[key] : {};
    const base = factory(bucket);
    out[key] = base;
  }
  return out;
}

/** 把磁盘上读到的任意 JSON 收敛成合法记录（字段缺失/类型不对一律回退默认值）。 */
export function normalizeGameRecord(game, raw) {
  const base = defaultGameRecord(game);
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base };

  if (game === 'snake') {
    out.highScore = intOr(raw.highScore, 0);
    out.bestAt = isoOrNull(raw.bestAt);
    out.plays = intOr(raw.plays, 0);
    out.totalScore = intOr(raw.totalScore, 0);
    out.lastScore = intOr(raw.lastScore, 0);
    out.updatedAt = isoOrNull(raw.updatedAt);
    return out;
  }

  if (game === 'tetris') {
    out.highScore = intOr(raw.highScore, 0);
    out.bestAt = isoOrNull(raw.bestAt);
    out.plays = intOr(raw.plays, 0);
    out.bestLines = intOr(raw.bestLines, 0);
    out.totalLines = intOr(raw.totalLines, 0);
    out.bestLevel = Math.max(1, intOr(raw.bestLevel, 1));
    out.lastScore = intOr(raw.lastScore, 0);
    out.updatedAt = isoOrNull(raw.updatedAt);
    return out;
  }

  if (game === 'spider') {
    out.plays = intOr(raw.plays, 0);
    out.wins = intOr(raw.wins, 0);
    out.bestMoves = positiveOrNull(raw.bestMoves);
    out.bestTimeMs = positiveOrNull(raw.bestTimeMs);
    out.updatedAt = isoOrNull(raw.updatedAt);
    out.byDifficulty = normalizeBucketMap(raw.byDifficulty, ['1', '2', '4'], (src) => ({
      plays: intOr(src.plays, 0),
      wins: intOr(src.wins, 0),
      bestMoves: positiveOrNull(src.bestMoves),
      bestTimeMs: positiveOrNull(src.bestTimeMs),
      bestAt: isoOrNull(src.bestAt)
    }));
    return out;
  }

  if (game === 'g2048') {
    out.highScore = intOr(raw.highScore, 0);
    out.bestTile = intOr(raw.bestTile, 0);
    out.bestAt = isoOrNull(raw.bestAt);
    out.plays = intOr(raw.plays, 0);
    out.totalScore = intOr(raw.totalScore, 0);
    out.lastScore = intOr(raw.lastScore, 0);
    out.updatedAt = isoOrNull(raw.updatedAt);
    return out;
  }

  if (game === 'minesweeper') {
    out.plays = intOr(raw.plays, 0);
    out.wins = intOr(raw.wins, 0);
    out.bestTimeMs = positiveOrNull(raw.bestTimeMs);
    out.updatedAt = isoOrNull(raw.updatedAt);
    out.byLevel = normalizeBucketMap(raw.byLevel, MINESWEEPER_LEVEL_KEYS, (src) => ({
      plays: intOr(src.plays, 0),
      wins: intOr(src.wins, 0),
      bestTimeMs: positiveOrNull(src.bestTimeMs),
      bestAt: isoOrNull(src.bestAt)
    }));
    return out;
  }

  if (game === 'breakout') {
    out.highScore = intOr(raw.highScore, 0);
    out.bestLevel = Math.max(1, intOr(raw.bestLevel, 1));
    out.bestAt = isoOrNull(raw.bestAt);
    out.plays = intOr(raw.plays, 0);
    out.totalScore = intOr(raw.totalScore, 0);
    out.lastScore = intOr(raw.lastScore, 0);
    out.updatedAt = isoOrNull(raw.updatedAt);
    return out;
  }

  if (game === 'gomoku') {
    out.plays = intOr(raw.plays, 0);
    out.wins = intOr(raw.wins, 0);
    out.losses = intOr(raw.losses, 0);
    out.aiPlays = intOr(raw.aiPlays, 0);
    out.aiWins = intOr(raw.aiWins, 0);
    out.aiLosses = intOr(raw.aiLosses, 0);
    out.bestAt = isoOrNull(raw.bestAt);
    out.updatedAt = isoOrNull(raw.updatedAt);
    return out;
  }

  // memory
  out.plays = intOr(raw.plays, 0);
  out.wins = intOr(raw.wins, 0);
  out.bestMoves = positiveOrNull(raw.bestMoves);
  out.bestTimeMs = positiveOrNull(raw.bestTimeMs);
  out.updatedAt = isoOrNull(raw.updatedAt);
  out.bySize = normalizeBucketMap(raw.bySize, MEMORY_SIZE_KEYS, (src) => ({
    plays: intOr(src.plays, 0),
    wins: intOr(src.wins, 0),
    bestMoves: positiveOrNull(src.bestMoves),
    bestTimeMs: positiveOrNull(src.bestTimeMs),
    bestAt: isoOrNull(src.bestAt)
  }));
  return out;
}

function normalizeMinesweeperLevel(value) {
  const key = String(value ?? '').trim().toLowerCase();
  return MINESWEEPER_LEVEL_KEYS.includes(key) ? key : 'beginner';
}

function normalizeMemorySizeKey(value) {
  const key = String(value ?? '').trim();
  if (key === '6' || key === '6x6' || key === '6×6') return '6';
  return '4';
}

/**
 * 把一局结果并入记录（纯函数，返回新记录，不写盘）。
 * 结果形状按游戏：
 *   snake:        { score, at? }
 *   tetris:       { score, lines?, level?, at? }
 *   spider:       { suits, won, moves?, timeMs?, at? }
 *   g2048:        { score, tile? }
 *   minesweeper:  { level, won, timeMs? }
 *   breakout:     { score, level? }
 *   gomoku:       { mode?: 'ai'|'pvp', won, draw? }
 *   memory:       { cols?/size?, won, moves?, timeMs? }
 */
export function applyGameResult(record, game, result = {}, { at = new Date() } = {}) {
  const iso = toIso(at);
  const previous = normalizeGameRecord(game, record);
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
    return { record: next, improved: { highScore: improved }, previousHighScore: previous.highScore };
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
    return { record: next, improved: { highScore: improved }, previousHighScore: previous.highScore };
  }

  if (game === 'spider') {
    const suits = Number(result.suits) === 2 || Number(result.suits) === 4 ? Number(result.suits) : 1;
    const key = String(suits);
    const won = Boolean(result.won);
    const moves = positiveOrNull(result.moves);
    const timeMs = positiveOrNull(result.timeMs);
    next.plays += 1;
    if (!next.byDifficulty[key]) next.byDifficulty[key] = emptyTimedBucket();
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

  if (game === 'g2048') {
    const score = intOr(result.score, 0);
    const tile = intOr(result.tile, 0);
    next.plays += 1;
    next.totalScore += score;
    next.lastScore = score;
    const improved = score > next.highScore;
    if (improved) {
      next.highScore = score;
      next.bestAt = iso;
    }
    if (tile > next.bestTile) next.bestTile = tile;
    next.updatedAt = iso;
    return { record: next, improved: { highScore: improved }, previousHighScore: previous.highScore };
  }

  if (game === 'minesweeper') {
    const levelKey = normalizeMinesweeperLevel(result.level);
    const won = Boolean(result.won);
    const timeMs = positiveOrNull(result.timeMs);
    next.plays += 1;
    const bucket = next.byLevel[levelKey];
    bucket.plays += 1;
    let improved = false;
    if (won) {
      next.wins += 1;
      bucket.wins += 1;
      if (timeMs !== null && (bucket.bestTimeMs === null || timeMs < bucket.bestTimeMs)) {
        bucket.bestTimeMs = timeMs;
        improved = true;
      }
      bucket.bestAt = iso;
      next.bestTimeMs = minPositiveOrNull(next.bestTimeMs, timeMs);
    }
    next.updatedAt = iso;
    return { record: next, improved: { bestTimeMs: improved }, previousHighScore: null };
  }

  if (game === 'breakout') {
    const score = intOr(result.score, 0);
    const level = Math.max(1, intOr(result.level, 1));
    next.plays += 1;
    next.totalScore += score;
    next.lastScore = score;
    const improved = score > next.highScore;
    if (improved) {
      next.highScore = score;
      next.bestAt = iso;
    }
    if (level > next.bestLevel) next.bestLevel = level;
    next.updatedAt = iso;
    return { record: next, improved: { highScore: improved }, previousHighScore: previous.highScore };
  }

  if (game === 'gomoku') {
    const isAi = String(result.mode || 'ai') !== 'pvp';
    const draw = result.draw === true;
    const won = result.won === true && !draw;
    next.plays += 1;
    if (isAi) next.aiPlays += 1;
    let improved = false;
    if (draw) {
      // 和棋只计局数，不计胜负
    } else if (won) {
      next.wins += 1;
      if (isAi) next.aiWins += 1;
      improved = true;
      next.bestAt = iso;
    } else {
      next.losses += 1;
      if (isAi) next.aiLosses += 1;
    }
    next.updatedAt = iso;
    return { record: next, improved: { win: improved }, previousHighScore: null };
  }

  if (game === 'memory') {
    const sizeKey = normalizeMemorySizeKey(result.size ?? result.cols);
    const won = Boolean(result.won);
    const moves = positiveOrNull(result.moves);
    const timeMs = positiveOrNull(result.timeMs);
    next.plays += 1;
    const bucket = next.bySize[sizeKey];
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

function formatDuration(ms) {
  const total = Math.max(0, Math.round(Number(ms) || 0));
  const sec = Math.round(total / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`;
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
  if (game === 'spider') {
    const parts = [`通关 ${rec.wins} 次 / 共 ${rec.plays} 局`];
    for (const suits of ['1', '2', '4']) {
      const b = rec.byDifficulty[suits];
      parts.push(`${suits} 花色：${b.wins} 胜 / ${b.plays} 局${b.bestMoves ? `，最少 ${b.bestMoves} 步` : ''}`);
    }
    return parts.join('；');
  }
  if (game === 'g2048') {
    return `最高分 ${rec.highScore}（最大方块 ${rec.bestTile || 0}，玩过 ${rec.plays} 局）`;
  }
  if (game === 'minesweeper') {
    const parts = [`通关 ${rec.wins} 次 / 共 ${rec.plays} 局`];
    const labels = { beginner: '初级', intermediate: '中级', expert: '高级' };
    for (const key of MINESWEEPER_LEVEL_KEYS) {
      const b = rec.byLevel[key];
      parts.push(`${labels[key]}：${b.wins} 胜 / ${b.plays} 局${b.bestTimeMs ? `，最佳 ${formatDuration(b.bestTimeMs)}` : ''}`);
    }
    return parts.join('；');
  }
  if (game === 'breakout') {
    return `最高分 ${rec.highScore}（最远到第 ${rec.bestLevel} 关，玩过 ${rec.plays} 局）`;
  }
  if (game === 'gomoku') {
    return `胜 ${rec.wins} / 负 ${rec.losses}（共 ${rec.plays} 局；人机 ${rec.aiWins} 胜 / ${rec.aiLosses} 负）`;
  }
  const memoryParts = [`通关 ${rec.wins} 次 / 共 ${rec.plays} 局`];
  for (const key of MEMORY_SIZE_KEYS) {
    const b = rec.bySize[key];
    const extras = [];
    if (b.bestMoves) extras.push(`最少 ${b.bestMoves} 步`);
    if (b.bestTimeMs) extras.push(`最快 ${formatDuration(b.bestTimeMs)}`);
    memoryParts.push(`${key}×${key}：${b.wins} 胜 / ${b.plays} 局${extras.length ? `，${extras.join('、')}` : ''}`);
  }
  return memoryParts.join('；');
}

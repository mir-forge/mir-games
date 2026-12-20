import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import {
  GAME_IDS,
  GAME_LABELS,
  defaultGameRecord,
  normalizeGameRecord,
  applyGameResult,
  summarizeRecord
} from '../src/shared/score-model.js';
import { ScoreStore, atomicWriteJson, activityDedupeKey, normalizeSettings } from '../src/shared/score-store.js';
import { buildGameTools, TOOL_NAMES } from '../src/shared/game-tools.js';
import { resolveGamesDataDir, canonicalGamesDir, expandHome, scoreFilePath } from '../src/shared/paths.js';

const NOW = new Date(2026, 11, 20, 10, 30, 0).getTime();

async function withTmpDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'mir-games-test-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('成绩模型：八款游戏各有独立默认记录', () => {
  assert.deepEqual([...GAME_IDS], ['snake', 'tetris', 'spider', 'g2048', 'minesweeper', 'breakout', 'gomoku', 'memory']);
  assert.equal(GAME_LABELS.snake, '贪吃蛇');
  assert.equal(GAME_LABELS.g2048, '2048');
  assert.equal(GAME_LABELS.minesweeper, '扫雷');
  assert.equal(GAME_LABELS.breakout, '打砖块');
  assert.equal(GAME_LABELS.gomoku, '五子棋');
  assert.equal(GAME_LABELS.memory, '记忆翻牌');
  const snake = defaultGameRecord('snake');
  assert.equal(snake.highScore, 0);
  assert.equal(snake.plays, 0);
  const tetris = defaultGameRecord('tetris');
  assert.equal(tetris.highScore, 0);
  assert.equal(tetris.bestLines, 0);
  assert.equal(tetris.bestLevel, 1);
  const spider = defaultGameRecord('spider');
  assert.equal(spider.wins, 0);
  assert.deepEqual(Object.keys(spider.byDifficulty).sort(), ['1', '2', '4']);

  const g2048 = defaultGameRecord('g2048');
  assert.equal(g2048.highScore, 0);
  assert.equal(g2048.bestTile, 0);
  const mines = defaultGameRecord('minesweeper');
  assert.deepEqual(Object.keys(mines.byLevel), ['beginner', 'intermediate', 'expert']);
  assert.equal(mines.bestTimeMs, null);
  const breakout = defaultGameRecord('breakout');
  assert.equal(breakout.bestLevel, 1);
  const gomoku = defaultGameRecord('gomoku');
  assert.equal(gomoku.wins, 0);
  assert.equal(gomoku.aiLosses, 0);
  const memory = defaultGameRecord('memory');
  assert.deepEqual(Object.keys(memory.bySize), ['4', '6']);
  assert.equal(memory.bestMoves, null);

  assert.throws(() => defaultGameRecord('chess'), /未知的游戏/);
});

test('成绩模型：normalizeGameRecord 容忍脏数据（缺失/类型错/负值）', () => {
  const s = normalizeGameRecord('snake', { highScore: '120', plays: -3, totalScore: 'abc', bestAt: 12345 });
  assert.equal(s.highScore, 120);
  assert.equal(s.plays, 0);
  assert.equal(s.totalScore, 0);
  assert.equal(s.bestAt, '12345');
  assert.equal(normalizeGameRecord('snake', null).highScore, 0);
  assert.equal(normalizeGameRecord('snake', 'garbage').plays, 0);

  const sp = normalizeGameRecord('spider', { byDifficulty: { 2: { wins: '3', bestMoves: 0 } } });
  assert.equal(sp.byDifficulty['2'].wins, 3);
  assert.equal(sp.byDifficulty['2'].bestMoves, null, '0 步不是合法成绩');
  assert.equal(sp.byDifficulty['4'].wins, 0);
  assert.equal(normalizeGameRecord('tetris', { bestLevel: 0 }).bestLevel, 1, '等级至少是 1');
});

test('成绩模型：applyGameResult —— 贪吃蛇只在更高时刷新最高分', () => {
  const r0 = defaultGameRecord('snake');
  const a = applyGameResult(r0, 'snake', { score: 50 }, { at: NOW });
  assert.equal(a.record.highScore, 50);
  assert.equal(a.record.plays, 1);
  assert.equal(a.record.totalScore, 50);
  assert.equal(a.record.lastScore, 50);
  assert.equal(a.record.bestAt, new Date(NOW).toISOString());
  assert.equal(a.improved.highScore, true);
  assert.equal(a.previousHighScore, 0);
  assert.equal(r0.highScore, 0, '原记录不被修改（纯函数）');

  const b = applyGameResult(a.record, 'snake', { score: 30 }, { at: NOW + 1000 });
  assert.equal(b.record.highScore, 50, '低于最高分不覆盖');
  assert.equal(b.record.lastScore, 30);
  assert.equal(b.record.plays, 2);
  assert.equal(b.record.totalScore, 80);
  assert.equal(b.improved.highScore, false);
  assert.equal(b.previousHighScore, 50);
  assert.equal(b.record.bestAt, new Date(NOW).toISOString(), '最高分时间不变');

  const c = applyGameResult(b.record, 'snake', { score: 80 }, { at: NOW + 2000 });
  assert.equal(c.record.highScore, 80);
  assert.equal(c.improved.highScore, true);
  assert.equal(c.record.bestAt, new Date(NOW + 2000).toISOString());
});

test('成绩模型：applyGameResult —— 俄罗斯方块统计消行与最高等级', () => {
  let rec = defaultGameRecord('tetris');
  let res = applyGameResult(rec, 'tetris', { score: 900, lines: 12, level: 2 }, { at: NOW });
  assert.equal(res.record.highScore, 900);
  assert.equal(res.record.bestLines, 12);
  assert.equal(res.record.totalLines, 12);
  assert.equal(res.record.bestLevel, 2);
  assert.equal(res.record.plays, 1);

  res = applyGameResult(res.record, 'tetris', { score: 300, lines: 20, level: 3 }, { at: NOW });
  assert.equal(res.record.highScore, 900, '分数更低但消行更多');
  assert.equal(res.record.bestLines, 20);
  assert.equal(res.record.totalLines, 32);
  assert.equal(res.record.bestLevel, 3);
  assert.equal(res.record.lastScore, 300);
  assert.equal(res.improved.highScore, false);
});

test('成绩模型：applyGameResult —— 蜘蛛纸牌按难度分桶统计通关', () => {
  let rec = defaultGameRecord('spider');
  let res = applyGameResult(rec, 'spider', { suits: 1, won: true, moves: 120, timeMs: 300000 }, { at: NOW });
  assert.equal(res.record.wins, 1);
  assert.equal(res.record.plays, 1);
  assert.equal(res.record.byDifficulty['1'].wins, 1);
  assert.equal(res.record.byDifficulty['1'].bestMoves, 120);
  assert.equal(res.record.byDifficulty['1'].bestTimeMs, 300000);
  assert.equal(res.record.bestMoves, 120);
  assert.equal(res.improved.bestMoves, true);

  res = applyGameResult(res.record, 'spider', { suits: 1, won: true, moves: 100, timeMs: 400000 }, { at: NOW });
  assert.equal(res.record.byDifficulty['1'].bestMoves, 100, '步数更少 → 记录刷新');
  assert.equal(res.record.byDifficulty['1'].bestTimeMs, 300000, '时间没更快 → 不覆盖');
  assert.equal(res.record.byDifficulty['1'].wins, 2);
  assert.equal(res.record.bestMoves, 100);

  res = applyGameResult(res.record, 'spider', { suits: 2, won: false, moves: 50 }, { at: NOW });
  assert.equal(res.record.byDifficulty['2'].plays, 1);
  assert.equal(res.record.byDifficulty['2'].wins, 0);
  assert.equal(res.record.byDifficulty['2'].bestMoves, null, '没通关不记最佳步数');
  assert.equal(res.record.wins, 2, '未通关不增加 wins');
  assert.equal(res.record.plays, 3);
});

test('成绩模型：summarizeRecord 文案', () => {
  assert.match(summarizeRecord('snake', { highScore: 120, plays: 3 }), /最高分 120（玩过 3 局）/);
  assert.match(summarizeRecord('tetris', { highScore: 500, bestLines: 8, bestLevel: 2, plays: 4 }), /最高分 500（单局最多消 8 行，最高 2 级，玩过 4 局）/);
  const spiderText = summarizeRecord('spider', { plays: 2, wins: 1, byDifficulty: { 1: { plays: 2, wins: 1, bestMoves: 99 } } });
  assert.match(spiderText, /通关 1 次 \/ 共 2 局/);
  assert.match(spiderText, /1 花色：1 胜 \/ 2 局，最少 99 步/);
});

test('成绩模型：applyGameResult —— 2048 记最高分与最大方块', () => {
  let rec = defaultGameRecord('g2048');
  let res = applyGameResult(rec, 'g2048', { score: 2000, tile: 512 }, { at: NOW });
  assert.equal(res.record.highScore, 2000);
  assert.equal(res.record.bestTile, 512);
  assert.equal(res.record.plays, 1);
  assert.equal(res.record.totalScore, 2000);
  assert.equal(res.improved.highScore, true);
  assert.equal(res.previousHighScore, 0);

  // 分数更低但最大方块更大：最高分不覆盖，bestTile 更新
  res = applyGameResult(res.record, 'g2048', { score: 1500, tile: 1024 }, { at: NOW + 1000 });
  assert.equal(res.record.highScore, 2000);
  assert.equal(res.record.bestTile, 1024);
  assert.equal(res.record.lastScore, 1500);
  assert.equal(res.record.plays, 2);
  assert.equal(res.improved.highScore, false);
  assert.match(summarizeRecord('g2048', res.record), /最高分 2000（最大方块 1024，玩过 2 局）/);
});

test('成绩模型：applyGameResult —— 扫雷按难度分桶记最佳时间', () => {
  let res = applyGameResult(defaultGameRecord('minesweeper'), 'minesweeper', { level: 'beginner', won: true, timeMs: 45000 }, { at: NOW });
  assert.equal(res.record.plays, 1);
  assert.equal(res.record.wins, 1);
  assert.equal(res.record.byLevel.beginner.wins, 1);
  assert.equal(res.record.byLevel.beginner.bestTimeMs, 45000);
  assert.equal(res.record.bestTimeMs, 45000);
  assert.equal(res.improved.bestTimeMs, true);

  // 同难度更快 → 刷新；更慢 → 不覆盖
  res = applyGameResult(res.record, 'minesweeper', { level: 'beginner', won: true, timeMs: 30000 }, { at: NOW });
  assert.equal(res.record.byLevel.beginner.bestTimeMs, 30000);
  res = applyGameResult(res.record, 'minesweeper', { level: 'beginner', won: true, timeMs: 90000 }, { at: NOW });
  assert.equal(res.record.byLevel.beginner.bestTimeMs, 30000);
  assert.equal(res.record.byLevel.beginner.wins, 3);

  // 失败不记最佳时间，但计局数
  res = applyGameResult(res.record, 'minesweeper', { level: 'expert', won: false, timeMs: 12000 }, { at: NOW });
  assert.equal(res.record.byLevel.expert.plays, 1);
  assert.equal(res.record.byLevel.expert.wins, 0);
  assert.equal(res.record.byLevel.expert.bestTimeMs, null);
  assert.equal(res.record.wins, 3);
  assert.equal(res.record.plays, 4);
  assert.equal(res.record.bestTimeMs, 30000, '全局最佳时间只由通关局刷新');

  // 非法难度回退 beginner
  res = applyGameResult(res.record, 'minesweeper', { level: '??', won: true, timeMs: 1000 }, { at: NOW });
  assert.equal(res.record.byLevel.beginner.plays, 4);

  const text = summarizeRecord('minesweeper', res.record);
  assert.match(text, /通关 4 次 \/ 共 5 局/);
  assert.match(text, /初级：4 胜 \/ 4 局，最佳 1 秒/);
  assert.match(text, /高级：0 胜 \/ 1 局/);
});

test('成绩模型：applyGameResult —— 打砖块记最高分与最远关卡', () => {
  let res = applyGameResult(defaultGameRecord('breakout'), 'breakout', { score: 900, level: 3 }, { at: NOW });
  assert.equal(res.record.highScore, 900);
  assert.equal(res.record.bestLevel, 3);
  assert.equal(res.record.plays, 1);
  res = applyGameResult(res.record, 'breakout', { score: 400, level: 5 }, { at: NOW });
  assert.equal(res.record.highScore, 900, '分数低不覆盖');
  assert.equal(res.record.bestLevel, 5, '但关卡更远要记');
  assert.equal(res.record.lastScore, 400);
  assert.match(summarizeRecord('breakout', res.record), /最高分 900（最远到第 5 关，玩过 2 局）/);
});

test('成绩模型：applyGameResult —— 五子棋记胜负与人机战绩', () => {
  let res = applyGameResult(defaultGameRecord('gomoku'), 'gomoku', { mode: 'ai', won: true }, { at: NOW });
  assert.equal(res.record.plays, 1);
  assert.equal(res.record.wins, 1);
  assert.equal(res.record.aiPlays, 1);
  assert.equal(res.record.aiWins, 1);
  assert.equal(res.record.losses, 0);
  res = applyGameResult(res.record, 'gomoku', { mode: 'ai', won: false }, { at: NOW });
  assert.equal(res.record.losses, 1);
  assert.equal(res.record.aiLosses, 1);
  assert.equal(res.record.wins, 1);
  // 双人对局：计总局数，不计人机
  res = applyGameResult(res.record, 'gomoku', { mode: 'pvp', won: true }, { at: NOW });
  assert.equal(res.record.plays, 3);
  assert.equal(res.record.wins, 2);
  assert.equal(res.record.aiPlays, 2, '双人对局不计入人机局数');
  assert.equal(res.record.aiWins, 1);
  // 和棋：只计局数
  res = applyGameResult(res.record, 'gomoku', { mode: 'ai', draw: true }, { at: NOW });
  assert.equal(res.record.plays, 4);
  assert.equal(res.record.wins, 2);
  assert.equal(res.record.losses, 1);
  assert.match(summarizeRecord('gomoku', res.record), /胜 2 \/ 负 1（共 4 局；人机 1 胜 \/ 1 负）/);
});

test('成绩模型：applyGameResult —— 记忆翻牌按尺寸分桶记步数与用时', () => {
  let res = applyGameResult(defaultGameRecord('memory'), 'memory', { size: 4, won: true, moves: 14, timeMs: 30000 }, { at: NOW });
  assert.equal(res.record.plays, 1);
  assert.equal(res.record.wins, 1);
  assert.equal(res.record.bySize['4'].bestMoves, 14);
  assert.equal(res.record.bySize['4'].bestTimeMs, 30000);
  assert.equal(res.record.bestMoves, 14);
  res = applyGameResult(res.record, 'memory', { size: 4, won: true, moves: 12, timeMs: 50000 }, { at: NOW });
  assert.equal(res.record.bySize['4'].bestMoves, 12, '步数更少 → 刷新');
  assert.equal(res.record.bySize['4'].bestTimeMs, 30000, '时间没更快 → 不覆盖');
  res = applyGameResult(res.record, 'memory', { size: 6, won: true, moves: 40, timeMs: 120000 }, { at: NOW });
  assert.equal(res.record.bySize['6'].bestMoves, 40);
  assert.equal(res.record.bySize['4'].plays, 2, '6x6 不影响 4x4 分桶');
  res = applyGameResult(res.record, 'memory', { size: 6, won: false, moves: 30 }, { at: NOW });
  assert.equal(res.record.bySize['6'].plays, 2);
  assert.equal(res.record.bySize['6'].wins, 1);
  const text = summarizeRecord('memory', res.record);
  assert.match(text, /通关 3 次 \/ 共 4 局/);
  assert.match(text, /4×4：2 胜 \/ 2 局，最少 12 步、最快 30 秒/);
  assert.match(text, /6×6：1 胜 \/ 2 局/);
});

test('成绩存储：八款游戏全部能落盘并读回', async () => {
  await withTmpDir(async (dir) => {
    const store = new ScoreStore({ dataDir: dir, now: () => NOW });
    await store.load();
    await store.record('g2048', { score: 100, tile: 256 });
    await store.record('minesweeper', { level: 'intermediate', won: true, timeMs: 60000 });
    await store.record('breakout', { score: 500, level: 2 });
    await store.record('gomoku', { mode: 'ai', won: true });
    await store.record('memory', { size: 6, won: true, moves: 22, timeMs: 90000 });
    const files = (await readdir(dir)).sort();
    assert.deepEqual(files, ['breakout.json', 'g2048.json', 'gomoku.json', 'memory.json', 'minesweeper.json']);
    const all = await store.readAll();
    assert.equal(all.g2048.bestTile, 256);
    assert.equal(all.minesweeper.byLevel.intermediate.bestTimeMs, 60000);
    assert.equal(all.breakout.bestLevel, 2);
    assert.equal(all.gomoku.aiWins, 1);
    assert.equal(all.memory.bySize['6'].bestMoves, 22);
    assert.equal(all.snake.plays, 0, '没玩过的游戏是默认记录');
  });
});

test('成绩存储：三款游戏各写一个文件、按游戏分开存、0600 权限', async () => {
  await withTmpDir(async (dir) => {
    const store = new ScoreStore({ dataDir: dir, now: () => NOW });
    await store.load();
    const r1 = await store.record('snake', { score: 70 });
    assert.equal(r1.record.highScore, 70);
    const r2 = await store.record('tetris', { score: 400, lines: 5, level: 1 });
    assert.equal(r2.record.highScore, 400);
    const r3 = await store.record('spider', { suits: 4, won: true, moves: 88, timeMs: 60000 });
    assert.equal(r3.record.wins, 1);

    const files = (await readdir(dir)).sort();
    assert.deepEqual(files, ['snake.json', 'spider.json', 'tetris.json'], '每款游戏一个文件');
    for (const game of ['snake', 'tetris', 'spider']) {
      const raw = JSON.parse(await readFile(scoreFilePath(game, dir), 'utf8'));
      assert.equal(raw.game, game);
      const info = await stat(scoreFilePath(game, dir));
      assert.equal(info.mode & 0o777, 0o600, `${game}.json 权限应为 0600`);
    }
    // 重开一个 store 读回同样的数据（跨进程可见性）
    const store2 = new ScoreStore({ dataDir: dir });
    await store2.load();
    assert.equal((await store2.read('snake')).highScore, 70);
    assert.equal((await store2.read('spider')).byDifficulty['4'].bestMoves, 88);
    assert.equal((await store2.read('tetris')).bestLines, 5);
  });
});

test('成绩存储：连续记录只保留更高分，且不留临时文件', async () => {
  await withTmpDir(async (dir) => {
    const store = new ScoreStore({ dataDir: dir, now: () => NOW });
    await store.load();
    await store.record('snake', { score: 10 });
    await store.record('snake', { score: 5 });
    await store.record('snake', { score: 25 });
    const rec = await store.read('snake');
    assert.equal(rec.highScore, 25);
    assert.equal(rec.plays, 3);
    assert.equal(rec.totalScore, 40);
    assert.equal(rec.lastScore, 25);
    const files = await readdir(dir);
    assert.equal(files.some((f) => f.endsWith('.tmp')), false, '不能留临时文件');
  });
});

test('成绩存储：并发 record 全部落在串行锁内（不丢局数）', async () => {
  await withTmpDir(async (dir) => {
    const store = new ScoreStore({ dataDir: dir, now: () => NOW });
    await store.load();
    await Promise.all(Array.from({ length: 8 }, (_, i) => store.record('snake', { score: (i + 1) * 10 })));
    const rec = await store.read('snake');
    assert.equal(rec.plays, 8, '8 局都要记上');
    assert.equal(rec.highScore, 80);
    assert.equal(rec.totalScore, 10 + 20 + 30 + 40 + 50 + 60 + 70 + 80);
    const raw = await readFile(scoreFilePath('snake', dir), 'utf8');
    assert.doesNotThrow(() => JSON.parse(raw), '文件必须是完整 JSON');
  });
});

test('成绩存储：坏文件不炸（降级成默认记录），写入时覆盖成合法 JSON', async () => {
  await withTmpDir(async (dir) => {
    await writeFile(join(dir, 'snake.json'), '{ not json at all', 'utf8');
    const store = new ScoreStore({ dataDir: dir, now: () => NOW });
    await store.load();
    const rec = await store.read('snake');
    assert.equal(rec.highScore, 0);
    assert.equal(rec.plays, 0);
    const res = await store.record('snake', { score: 42 });
    assert.equal(res.record.highScore, 42);
    const raw = JSON.parse(await readFile(join(dir, 'snake.json'), 'utf8'));
    assert.equal(raw.highScore, 42);
  });
});

test('成绩存储：未知游戏名一律报错（不写野文件）', async () => {
  await withTmpDir(async (dir) => {
    const store = new ScoreStore({ dataDir: dir });
    await store.load();
    await assert.rejects(() => store.record('chess', { score: 1 }), /未知的游戏/);
    await assert.rejects(() => store.read('chess'), /未知的游戏/);
    const files = await readdir(dir);
    assert.deepEqual(files, []);
  });
});

test('成绩存储：设置默认关闭「静默通知」，开启后同一款游戏在冷却窗口内只发一次', async () => {
  await withTmpDir(async (dir) => {
    let clock = NOW;
    const store = new ScoreStore({ dataDir: dir, now: () => clock });
    await store.load();
    assert.deepEqual(await store.readSettings(), { emitActivity: false, activityCooldownMs: 20 * 60 * 1000 });
    assert.equal((await store.checkActivity('snake')).emit, false, '默认关闭 → 不发事件');
    assert.equal((await store.checkActivity('snake')).reason, 'disabled');

    await store.saveSettings({ emitActivity: true });
    const first = await store.checkActivity('snake');
    assert.equal(first.emit, true);
    assert.match(first.dedupeKey, /^games\.activity:snake:\d{4}-\d{2}-\d{2}T\d{2}$/);
    const second = await store.checkActivity('snake');
    assert.equal(second.emit, false, '冷却窗口内不重复打扰');
    assert.equal(second.reason, 'cooldown');
    const otherGame = await store.checkActivity('tetris');
    assert.equal(otherGame.emit, true, '别的游戏不受影响');

    clock += 21 * 60 * 1000;
    assert.equal((await store.checkActivity('snake')).emit, true, '冷却结束后可以再发');
    assert.equal(normalizeSettings({ emitActivity: 'yes' }).emitActivity, false, '只认严格的 true');
    assert.equal(normalizeSettings(null).activityCooldownMs, 20 * 60 * 1000);
    assert.equal(activityDedupeKey('snake', NOW), 'games.activity:snake:2026-12-20T10');
  });
});

test('MCP 工具 games_highscores：只读、可按游戏过滤、非法游戏报错', async () => {
  await withTmpDir(async (dir) => {
    const store = new ScoreStore({ dataDir: dir, now: () => NOW });
    await store.load();
    await store.record('snake', { score: 60 });
    await store.record('spider', { suits: 2, won: true, moves: 150 });
    const tools = buildGameTools({ store });
    assert.deepEqual(TOOL_NAMES, ['games_highscores']);
    assert.equal(typeof tools.games_highscores, 'function');

    const all = await tools.games_highscores();
    assert.equal(all.ok, true);
    assert.equal(all.count, GAME_IDS.length);
    assert.equal(all.count, 8);
    assert.deepEqual(Object.keys(all.games).sort(), [...GAME_IDS].sort());
    assert.equal(all.games.snake.highScore, 60);
    assert.equal(all.games.snake.label, '贪吃蛇');
    assert.equal(all.games.spider.byDifficulty['2'].bestMoves, 150);
    assert.equal(all.games.tetris.highScore, 0);
    assert.match(all.summary.snake, /最高分 60/);

    const one = await tools.games_highscores({ game: 'tetris' });
    assert.equal(one.count, 1);
    assert.deepEqual(Object.keys(one.games), ['tetris']);

    await assert.rejects(() => tools.games_highscores({ game: 'chess' }), /未知的游戏/);
    // 只读：调用工具不改变磁盘上的成绩
    const again = await store.read('snake');
    assert.equal(again.highScore, 60);
    assert.equal(again.plays, 1);
    // 工具不提供任何写入口
    assert.deepEqual(Object.keys(tools), ['games_highscores']);
  });
});

test('数据目录解析：规范目录优先，MIR_GAMES_DATA_DIR 只在规范目录未初始化时生效', async () => {
  await withTmpDir(async (home) => {
    const canonical = canonicalGamesDir(home);
    assert.equal(canonical, join(home, '.mir', 'mir-games'));
    const explicit = join(home, 'from-mcp-env');
    assert.equal(resolveGamesDataDir({ env: {}, home }), canonical);
    assert.equal(resolveGamesDataDir({ env: { MIR_GAMES_DATA_DIR: explicit }, home }), canonical, '规范目录还没初始化 → 仍用规范目录');
    assert.equal(resolveGamesDataDir({ env: { MIR_GAMES_DATA_DIR: '~/x' }, home }), canonical);
    assert.equal(expandHome('~/a/b', '/tmp/h'), '/tmp/h/a/b');
    assert.equal(expandHome('~', '/tmp/h'), '/tmp/h');
    assert.equal(expandHome('', '/tmp/h'), '');

    // explicit 目录有成绩、规范目录还没初始化 → 用 explicit
    const { mkdir } = await import('node:fs/promises');
    await mkdir(explicit, { recursive: true });
    await atomicWriteJson(scoreFilePath('snake', explicit), defaultGameRecord('snake'));
    assert.deepEqual(await readdir(explicit), ['snake.json']);
    assert.equal(resolveGamesDataDir({ env: { MIR_GAMES_DATA_DIR: explicit }, home }), explicit);

    // 规范目录也有文件 → 规范目录优先
    await mkdir(canonical, { recursive: true });
    await atomicWriteJson(scoreFilePath('snake', canonical), defaultGameRecord('snake'));
    assert.equal(resolveGamesDataDir({ env: { MIR_GAMES_DATA_DIR: explicit }, home }), canonical);
  });
});

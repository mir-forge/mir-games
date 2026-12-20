/**
 * MCP 工具（只读）——MCP Server 与单测共用同一套实现。
 *
 * 只有 games_highscores 一个工具：让 Mirai 能查用户各游戏最高分 / 通关记录。
 * 刻意**不提供写入工具**：最高分只能由用户自己玩出来（规则见 rules/AGENTS.md）。
 */

import { GAME_IDS, GAME_LABELS, isGameId, summarizeRecord } from './score-model.js';

export const TOOL_NAMES = ['games_highscores'];

/** 每款游戏返回给 MCP 的精简字段（不把整份记录原样吐出去）。 */
function briefRecord(game, record) {
  if (game === 'snake') {
    return { highScore: record.highScore, bestAt: record.bestAt, plays: record.plays, totalScore: record.totalScore, lastScore: record.lastScore };
  }
  if (game === 'tetris') {
    return {
      highScore: record.highScore,
      bestAt: record.bestAt,
      plays: record.plays,
      bestLines: record.bestLines,
      totalLines: record.totalLines,
      bestLevel: record.bestLevel,
      lastScore: record.lastScore
    };
  }
  if (game === 'spider') {
    return {
      plays: record.plays,
      wins: record.wins,
      bestMoves: record.bestMoves,
      bestTimeMs: record.bestTimeMs,
      byDifficulty: record.byDifficulty
    };
  }
  if (game === 'g2048') {
    return {
      highScore: record.highScore,
      bestTile: record.bestTile,
      bestAt: record.bestAt,
      plays: record.plays,
      totalScore: record.totalScore,
      lastScore: record.lastScore
    };
  }
  if (game === 'minesweeper') {
    return {
      plays: record.plays,
      wins: record.wins,
      bestTimeMs: record.bestTimeMs,
      byLevel: record.byLevel
    };
  }
  if (game === 'breakout') {
    return {
      highScore: record.highScore,
      bestLevel: record.bestLevel,
      bestAt: record.bestAt,
      plays: record.plays,
      totalScore: record.totalScore,
      lastScore: record.lastScore
    };
  }
  if (game === 'gomoku') {
    return {
      plays: record.plays,
      wins: record.wins,
      losses: record.losses,
      aiPlays: record.aiPlays,
      aiWins: record.aiWins,
      aiLosses: record.aiLosses,
      bestAt: record.bestAt
    };
  }
  return {
    plays: record.plays,
    wins: record.wins,
    bestMoves: record.bestMoves,
    bestTimeMs: record.bestTimeMs,
    bySize: record.bySize
  };
}

export function buildGameTools({ store } = {}) {
  if (!store) throw new Error('buildGameTools requires a store');

  return {
    /** 只读：查各游戏最高分 / 通关记录。可传 game 只看一款。 */
    async games_highscores({ game } = {}) {
      const requested = game ? String(game).trim().toLowerCase() : '';
      if (requested && !isGameId(requested)) {
        throw new Error(`未知的游戏：${game}（可选：${GAME_IDS.join(' / ')}）`);
      }
      const ids = requested ? [requested] : GAME_IDS;
      const games = {};
      const summary = {};
      for (const id of ids) {
        const record = await store.read(id);
        games[id] = { label: GAME_LABELS[id], ...briefRecord(id, record) };
        summary[id] = summarizeRecord(id, record);
      }
      return { ok: true, count: ids.length, games, summary };
    }
  };
}

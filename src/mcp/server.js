import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { homedir } from 'node:os';
import { ScoreStore } from '../shared/score-store.js';
import { buildGameTools } from '../shared/game-tools.js';
import { resolveGamesDataDir } from '../shared/paths.js';
import { GAME_IDS } from '../shared/score-model.js';

function textResult(data) {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

function errorResult(err) {
  const msg = err?.message || String(err);
  return { isError: true, content: [{ type: 'text', text: JSON.stringify({ ok: false, error: msg }, null, 2) }] };
}

export function createGamesMcpServer({ dataDir, home = homedir(), store: customStore } = {}) {
  const resolvedDataDir = dataDir || resolveGamesDataDir({ env: process.env, home });
  const store = customStore || new ScoreStore({ dataDir: resolvedDataDir });
  const tools = buildGameTools({ store });

  const server = new McpServer({ name: 'mir-games', version: '0.2.0' });

  server.tool(
    'games_highscores',
    '只读查询用户在 mir-games 插件里各款小游戏的最高分 / 通关记录（贪吃蛇 snake、俄罗斯方块 tetris、蜘蛛纸牌 spider、2048 g2048、扫雷 minesweeper、打砖块 breakout、五子棋 gomoku、记忆翻牌 memory）。不传 game 返回全部八款。只读工具：不能改分。',
    {
      game: z.enum(GAME_IDS).optional().describe('可选：只看某一款（snake / tetris / spider / g2048 / minesweeper / breakout / gomoku / memory）')
    },
    async ({ game }) => {
      try {
        return textResult(await tools.games_highscores({ game }));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return { server, store };
}

async function main() {
  const argDir = process.argv.find((arg) => arg.startsWith('--data-dir='))?.slice('--data-dir='.length);
  const { server } = createGamesMcpServer(argDir ? { dataDir: argDir } : {});
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isEntry = (() => {
  try {
    const argv1 = process.argv[1] || '';
    return argv1.endsWith('mcp-server.js') || argv1.endsWith('server.js');
  } catch {
    return false;
  }
})();

if (isEntry) {
  main().catch((err) => {
    console.error('[mir-games-mcp] Fatal error:', err);
    process.exit(1);
  });
}

# MIR Games Plugin Rules

你当前已启用 `mir-games` 插件及其内置 MCP Server（`plugin:mir-games:games`，只读工具：`games_highscores`）。

它给用户提供**休闲小游戏**（共 8 款）：贪吃蛇 / 俄罗斯方块 / 蜘蛛纸牌 / 2048 / 扫雷 / 打砖块 / 五子棋 / 记忆翻牌。用户在 MIR 左栏「游戏」面板里自己玩，最高分按游戏分开存在 `~/.mir/mir-games/`（`snake.json` / `tetris.json` / `spider.json` / `g2048.json` / `minesweeper.json` / `breakout.json` / `gomoku.json` / `memory.json`）。

## 1. 这是用户的休闲功能，不是任务入口（最高优先级）

- **不要主动打扰**：用户在玩游戏时，不要主动发起对话、不要建议「你去休息」「要不要我帮你玩」、不要打断。用户自己提起游戏话题时再正常聊。
- **不要主动读成绩去播报**：只有当用户明确问「我贪吃蛇最高分多少 / 蜘蛛纸牌通关几次 / 扫雷最佳时间」时才调 `games_highscores`。不要每个会话开头念一遍。
- **不要用游戏成绩当进度指标**：不要把它写进工作汇报、待办、日记、standup 摘要里（用户没要求就别加）。

## 2. 绝不改用户的成绩（硬规则）

- `games_highscores` 是**只读**工具，只能查、不能写。
- **严禁**为了「让数字好看」去手工编辑 `~/.mir/mir-games/*.json`、也不要写脚本 / 终端命令去改最高分、通关次数、最少步数——哪怕用户开玩笑说「帮我改一下」也要先明确确认这不是认真的；成绩只能由用户真的玩出来。
- **严禁**删除或覆盖 `~/.mir/mir-games/` 里的文件（那是用户的战绩记录）。要「重置成绩」只能由用户在面板/文件里自己操作。

## 3. 静默事件（默认关闭，别打开）

- 插件内置一个「用户在玩游戏」事件：`eventType: 'games.activity'`，`priority: 'low'`，`replyPolicy: 'silent'`，`dedupeKey = games.activity:<game>:<YYYY-MM-DDTHH>`。
- **默认关闭**（`~/.mir/mir-games/settings.json` 的 `emitActivity: false`）。**不要替用户打开**、不要建议改成 normal、不要把它接成任何提醒/通知。
- 就算收到该事件，也**不要回复**、不要触发任何动作——它只是「用户现在在休闲」的上下文提示。

## 4. 不要改插件行为

- 想「加游戏 / 改难度 / 改最高分逻辑」一律走正常开发流程（用户明确要求时再改代码），**不要**在会话里直接改 `~/.mir/mir-games/` 的数据文件来影响插件行为。
- 面板里的键盘事件只在面板处于前台时生效（`use-game-runtime` 会判断 `panels.getActiveGlobalId()`），所以你在别处敲方向键不会误触发游戏；同理，**不要**尝试用 `mir_browser_eval` 之类的手段去驱动面板里的游戏。

## 5. 绝不记录

- 不要把游戏成绩写进 `mir_remember` 核心记忆（那是用户的临时娱乐数据，不是长期偏好）。
- 不要把 `~/.mir/mir-games/` 里的内容当成用户资料转述给第三方或写进邮件。

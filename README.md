# mir-games

**小游戏合集**（MIR 插件，共 8 款）：贪吃蛇 / 俄罗斯方块 / 蜘蛛纸牌 / 2048 / 扫雷 / 打砖块 / 五子棋 / 记忆翻牌。规则层是纯函数（可单测），渲染层只用 Canvas 2D 与 DOM，**零外部运行依赖**（没有游戏引擎，也没有自写依赖）。

MIR 左栏「游戏」面板里用**纯文字 Tab** 切换八款游戏，最高分按游戏分开存到 `~/.mir/mir-games/`，并给 Mirai 一个只读的 MCP 工具 `games_highscores`。

## 功能特性

面板形态：`panels.registerGlobal({ id: 'mir-games', label: '游戏', icon: '🎮', order: 62 })`；顶部**纯文字 Tab**（选中只加亮下划线，无胶囊无边框，窄面板自动换行），右上角一个默认关闭的「静默提示 Mirai」勾选框。游戏区域尺寸自适应面板宽高（`ResizeObserver` → 格子/牌面尺寸重算 → canvas 按 devicePixelRatio 重设 backing store）。

### 1. 贪吃蛇（Canvas 2D）

| 项 | 规则 |
|---|---|
| 操作 | 方向键 / WASD 转向 · 空格 暂停/继续（结束后空格重开）· R 重开 |
| 吃食物 | 每个食物 **+10 分**、蛇身 +1 节、步进间隔 **-6ms**（基准 150ms，下限 55ms → 越吃越快） |
| 结束 | 撞墙（`reason: wall`）/ 撞到自己（`reason: self`）/ 棋盘被吃满（`reason: full`，算通关） |
| 转向 | 走一个长度 ≤2 的**方向队列**：同向/反向被忽略（不会一帧内反向自杀），方向按顺序生效 |
| 最高分 | `snake.json` 的 `highScore`，面板实时显示 `max(历史最高, 本局)` |

### 2. 俄罗斯方块（Canvas 2D）

| 项 | 规则 |
|---|---|
| 方块 | 标准 7 种（I/O/T/S/Z/J/L），**7-bag 随机器**（每 7 块各出现一次），右侧「下一块」预览 |
| 操作 | ← → / A D 左右 · ↑ / W / X 顺时针 · Z 逆时针 · ↓ / S 软降（+1 分/格）· 空格 硬降（+2 分/格）· P / Enter 暂停 · R 重开 |
| 旋转 | 简化踢墙：原地 → 左 1 → 右 1 → 左 2 → 右 2 → 上抬 1（8 个候选偏移），都不行就保持原状 |
| 消行计分 | 1 / 2 / 3 / 4 行 = **100 / 300 / 500 / 800 × 当前等级** |
| 升级加速 | 每消 10 行升 1 级；下落间隔 `800 × 0.86^(level-1)` ms，下限 80ms |
| 结束 | 新方块出生即碰撞（堆到顶），或锁定时有方块超出棋盘上沿 |
| 辅助 | 落点影子（ghost piece，半透明描边） |
| 最高分 | `tetris.json` 的 `highScore`，另记 `bestLines` / `bestLevel` / `totalLines` |

### 3. 蜘蛛纸牌（DOM + CSS）

| 项 | 规则 |
|---|---|
| 难度 | 1 花色（全 ♠，每点 8 张）/ 2 花色（♠♥，每点 4 张）/ 4 花色（♠♥♦♣，每点 2 张）—— 都是 104 张 |
| 发牌 | 10 列：前 4 列 6 张、后 6 列 5 张（共 54 张），每列仅末张明牌；剩余 50 张进发牌堆（5 轮，每轮每列 1 张明牌） |
| 合法牌串 | 从起点到列尾必须**同一花色、连续降序、全部明牌** |
| 合法移动 | 目标列非空 → 目标顶牌与牌串首张**同花且大 1**；目标列为空 → 只能放 **K 开头**的牌串（`EMPTY_COLUMN_MIN_RANK = 13`） |
| 自动收牌 | 列尾凑齐同花 K→A 13 张自动收走（`completed + 1`），收满 8 组通关（`won`） |
| 发牌限制 | 牌堆 ≥10 张**且 10 列都非空**才能发牌（标准规则，防靠空列刷牌） |
| 操作 | 点牌串选中 → 点目标列移动；也可以直接**拖拽**（位移 >6px 起拖，按 x 坐标判定落点列）· U / Ctrl+Z 撤销一步 · D / Enter 发牌 · N 新局 · Esc 取消选中 |
| 提示 | 选中后所有合法目标列淡蓝高亮；顶部显示步数 / 已收走组数 / 剩余牌数 / 本难度最少步数 |
| 记录 | `spider.json`：`wins` / `plays` / `bestMoves` / `bestTimeMs` 以及 `byDifficulty` 三个难度分桶 |

### 4. 2048（Canvas 2D）

| 项 | 规则 |
|---|---|
| 棋盘 | 4×4，开局随机生成 2 个方块（90% 是 2，10% 是 4） |
| 操作 | 方向键 / WASD 滑动 · 触摸板**左右上下滑动手势**（位移 ≥24px）· Z 撤销一步 · R 重开 · 空格关闭「达成 2048」提示 |
| 合并 | 一行内**只合并一次**：`[2,2,2,2] → [4,4,0,0]`、`[4,4,8,8] → [8,16,0,0]`、`[2,2,4,0] → [4,4,0,0]`（新合成的方块本步不再参与合并） |
| 计分 | 每次合并得分 = 合成出的方块值；**走不动的方向不生成新方块、不计步数** |
| 提示 | 首次合成出 2048 → 横幅「达成 2048！可以继续玩」（可关掉继续玩，游戏不结束） |
| 结束 | 棋盘满且横竖相邻都没有同值 |
| 撤销 | 最多保留 20 步快照（`history`），撤销回退棋盘 / 分数 / 步数，不额外刷方块 |
| 最高分 | `g2048.json` 的 `highScore`，另记 `bestTile`（本局最大方块）与 `totalScore` |

### 5. 扫雷（DOM 网格）

| 项 | 规则 |
|---|---|
| 难度 | 初级 9×9 **10 雷** / 中级 16×16 **40 雷** / 高级 16×30 **99 雷**（顶部纯文字 Tab 切换） |
| 首点不炸 | 地雷在**第一次点开**时才布置，且该格与它周围 8 格都不放雷 → 首点一定是 0 区，会连通展开一片 |
| 连通展开 | BFS：揭开所有相邻的 0，以及它们边界上的数字格（插旗的格子跳过） |
| 操作 | 左键 开格 · 右键 插旗/取消旗 · 触屏**长按 420ms** 插旗 · 点已揭开的数字格做**快捷开格（chord）**：周围旗数 == 数字时揭开其余邻格（旗插错了会踩雷）· R 重开 |
| 计时 | 第一次开格开始计时，结束（胜/负）停表；顶部显示剩余雷数（总雷数 - 旗数）、用时、当前难度最佳时间 |
| 胜负 | 踩雷即失败（结束时把所有雷 ✸ 露出来）；**所有非雷格都被揭开**即通关 |
| 记录 | `minesweeper.json`：`plays` / `wins` / `bestTimeMs` 以及 `byLevel` 三档分桶（每档 `plays` / `wins` / `bestTimeMs` / `bestAt`） |

### 6. 打砖块（Canvas 2D + rAF）

| 项 | 规则 |
|---|---|
| 世界 | 固定 480×360 逻辑单位（渲染按面板尺寸整体缩放，物理参数与分辨率无关）；砖块 10 列 × 5 行，顶部偏移 36 |
| 操作 | 鼠标移动 / ← → 或 A D 控板（340 单位/秒）· 空格 或 点击画面发球 · R 重开 |
| 砖块耐久 | 1~2 击：第 1 关全是 1 击砖，第 2 关起按 `(row+col) % 3 === 0` 出现 2 击砖，第 3 关起模 2（更密）；打伤 2 击砖 +5、打碎 +10（**× 当前关卡**） |
| 碰撞 | 墙面 / 砖块用**法线反射** `v' = v - 2(v·n)n`；砖块按**最小穿透轴**判定法线（正面 / 侧面不抖） |
| 挡板反弹 | 按球心相对挡板中心的偏移 `[-1,1]` 决定出射角 `±60°`（正中间垂直向上），**速度大小不变** |
| 生命 | 3 条；球落底扣一条并回到挡板中心待发球，用完即结束 |
| 关卡 | 砖块清空 → 进入下一关：砖块重铺、球速 `×1.08`（基准 240，封顶 520）、分数与命保留 |
| 精度 | 每帧 dt 夹到 ≤50ms，按 **≤4ms 子步进**推进，避免高速穿墙 / 穿砖 |
| 记录 | `breakout.json`：`highScore` / `bestLevel` / `plays` / `totalScore` / `lastScore` |

### 7. 五子棋（Canvas 2D）

| 项 | 规则 |
|---|---|
| 棋盘 | 15×15（一维 225 格：0 空 / 1 黑 / 2 白），黑先；显示星位、最后一手红圈、连五高亮 |
| 模式 | **人机对战**（你执黑，AI 执白）/ **双人对战**（顶部纯文字 Tab 切换） |
| 胜负 | 横 / 竖 / 两条斜线任意方向连成 **≥5 子**即胜（长连算胜，**不实现禁手**）；棋盘下满无人连五判和棋 |
| AI | 内置启发式评分，**零外部依赖**：只考虑已有棋子 2 格内的候选点，对每个点同时算「我下这里的进攻分」与「对手下这里的威胁分」（五连 1e7 / 活四 1e6 / 冲四 1e5 / 活三 2e4 / 眠三 1e3 / 活二 400 / 眠二 100 / 活一 10 / 眠一 1），取 `进攻×1.1 + 防守 + 靠中心微调` 最大者；**完全确定性**（同局面永远同一手） |
| 记录 | `gomoku.json`：`plays` / `wins` / `losses` 与 `aiPlays` / `aiWins` / `aiLosses`（双人对局只计总局数，和棋只计局数不计胜负） |

### 8. 记忆翻牌（DOM 网格）

| 项 | 规则 |
|---|---|
| 尺寸 | 4×4（8 对）/ 6×6（18 对），顶部纯文字 Tab 切换；洗牌用 Fisher–Yates |
| 操作 | 点击翻开两张：`pairId` 相同 → 配对成功（永久亮着）；不同 → **两张先亮 700ms 再翻回**（`pending` 期间不接受新的翻牌） |
| 计步与计时 | 每翻开一对算 1 步；第一次翻牌开始计时，全部配对停表 |
| 记录 | `memory.json`：`plays` / `wins` / `bestMoves` / `bestTimeMs` 以及 `bySize`（`'4'` / `'6'` 两个分桶，各记最少步数与最快用时） |

### 9. 持久化（按游戏分开存）

```
~/.mir/mir-games/
├── snake.json       { version, game, highScore, bestAt, plays, totalScore, lastScore, updatedAt }
├── tetris.json      { version, game, highScore, bestLines, bestLevel, plays, totalLines, lastScore, updatedAt }
├── spider.json      { version, game, plays, wins, bestMoves, bestTimeMs, byDifficulty: { '1'|'2'|'4': {...} } }
├── g2048.json       { version, game, highScore, bestTile, bestAt, plays, totalScore, lastScore, updatedAt }
├── minesweeper.json { version, game, plays, wins, bestTimeMs, byLevel: { beginner|intermediate|expert: {...} } }
├── breakout.json    { version, game, highScore, bestLevel, bestAt, plays, totalScore, lastScore, updatedAt }
├── gomoku.json      { version, game, plays, wins, losses, aiPlays, aiWins, aiLosses, updatedAt }
├── memory.json      { version, game, plays, wins, bestMoves, bestTimeMs, bySize: { '4'|'6': {...} } }
├── settings.json    { emitActivity, activityCooldownMs }   # 静默事件开关，默认 false
└── activity.json    # 「用户在玩游戏」静默事件的冷却时间戳
```

- **原子写**：同目录 `.<pid>.<ts>.<rand>.tmp` → `rename`，权限 `0600`；失败清理临时文件。
- **串行锁**：进程内 promise 链把所有「读-改-写」排队；`record` 在锁内**重新读盘**再改，所以面板（主进程）与 MCP Server 两个进程交替写也不会用旧快照覆盖对方。
- **只增不减**：`applyGameResult` 只在**更高**时刷新 `highScore` / `bestMoves` / `bestLines`（`improved` 标志），低分只累加 `plays` / `totalScore` / `lastScore`。
- **容忍坏文件**：JSON 解析失败 → 降级成默认记录（不抛错、不瘫痪面板），下次写入覆盖成合法 JSON。
- 数据目录解析（`src/shared/paths.js`，主进程与 MCP 共用）：规范目录 `~/.mir/mir-games` 优先；`MIR_GAMES_DATA_DIR`（MIR 拉起 MCP 时注入 `${pluginDataDir}`）只在「规范目录未初始化且它已经有成绩文件」时生效。

### 10. MCP 工具（只读）

| 工具 | 参数 | 行为 |
|---|---|---|
| `games_highscores` | `{ game?: 'snake' \| 'tetris' \| 'spider' \| 'g2048' \| 'minesweeper' \| 'breakout' \| 'gomoku' \| 'memory' }` | 返回八款（或指定一款）的完整记录 + 中文摘要 `summary`；非法 `game` 报错 |

**刻意不提供任何写工具**：最高分只能由用户自己玩出来（规则写在 `rules/AGENTS.md`）。

### 11. 「用户在玩游戏」静默事件（可选，默认关闭）

- 面板底部勾选「静默提示 Mirai」才会开启（`settings.json` 的 `emitActivity`，默认 `false`）。
- 开启后，每次**开始**玩某款游戏时主进程调
  `ctx.assistant.emitEvent({ source: 'plugin:mir-games', eventType: 'games.activity', title, body, dedupeKey, priority: 'low', replyPolicy: 'silent', payload })`。
- 冷却：同一款游戏 **20 分钟**内只发一次（`activity.json` 记时间戳），`dedupeKey = games.activity:<game>:<YYYY-MM-DDTHH>`。

## 技术实现要点

### 逻辑与渲染分离

```
src/shared/snake-logic.js    纯函数：createSnakeState / stepSnake / queueDirection / snakeTickInterval
src/shared/tetris-logic.js   纯函数：SHAPES / createTetrisState / rotateCurrent / clearLines / stepTetris / hardDrop / ghostPiece
src/shared/spider-logic.js   纯函数：createSpiderState / getMovableRunLength / canMoveCards / moveCards / collectCompletedRuns / dealStock
src/shared/g2048-logic.js    纯函数：slideLine / moveBoard / spawnTile / applyMove / undoMove / hasMoves / maxTile
src/shared/minesweeper-logic.js 纯函数：placeMines / floodReveal / revealCell / toggleFlag / chordReveal / remainingMines
src/shared/breakout-logic.js 纯函数：reflectNormal / paddleBounce / brickCollision / stepBreakout / launchBall / advanceLevel（dt 注入）
src/shared/gomoku-logic.js   纯函数：placeStone / findWinLine / patternScore / scoreAt / candidateCells / chooseAiMove
src/shared/memory-logic.js   纯函数：createMemoryState / flipCard / resolveMismatch / resolveMemorySize
src/shared/score-model.js    纯函数：normalizeGameRecord / applyGameResult / summarizeRecord
src/shared/score-store.js    落盘：ScoreStore（原子写 + 串行锁 + 设置 + 静默事件冷却）
src/shared/game-tools.js     MCP 工具纯函数实现（MCP Server 与单测共用）
src/renderer/draw.js         Canvas 2D 绘制（只画，不改状态）
src/renderer/use-game-loop.js rAF 循环的开关与清理
```

- 所有规则模块**不碰 DOM / Canvas / 定时器**，随机性通过注入的 `rng`（`src/shared/rng.js` 的 mulberry32）传入 —— 单测完全确定性、可复现，`createSpiderState({ seed })` 能给同一副牌。
- 状态更新是**不可变**的（每个操作返回新对象，不改入参）：撤销栈（`cloneSpiderState` 快照）和「原状态不被修改」的单测都靠这一点。
- 俄罗斯方块的 28 组旋转坐标**不手写**：`SHAPES = buildShapes()` 用同一个旋转公式 `(x, y) → (box-1-y, x)` 从 7 个基准形态自动生成 4 个旋转态，少抄错 21 组坐标。`O` 块的 4 个态自然相同。
- 渲染层只负责「读状态 → 画」，尺寸计算集中在组件（`fit()`），`draw.js` 只接收算好的 `cell`。

### 动画循环与后台空转（用户硬约束）

MIR 的 `registerGlobal` 面板是**一直挂在 DOM 上**的（切走时给宿主加 `visibility: hidden`，组件不会卸载），所以「组件卸载」不等于「面板看不见」。本插件的处理：

1. **切游戏**：八款游戏用 `v-if` 渲染 → 切换即卸载旧组件 → `onUnmounted` 里 `cancelAnimationFrame` + `clearInterval` / `clearTimeout` + 移除键盘监听。
   （只有**打砖块**用 rAF 循环；贪吃蛇 / 俄罗斯方块 / 2048 / 扫雷 / 五子棋 / 记忆翻牌都是回合制，按键后单次 `draw()` 重绘，不常驻 rAF。扫雷/记忆翻牌的计时器与「不匹配翻回」的 `setTimeout`、五子棋 AI 的延时落子都在卸载时清理。）
2. **切走面板 / 窗口最小化**：`useGameRuntime` 每 200ms 的轻量看门狗调 `isPanelActive()`（读 `ctx.panels.getActiveGlobalId() === 'mir-games'`）与 `document.visibilityState`，不满足就 `stop()` 停掉 rAF；回到前台再看门狗把循环拉起来（rAF 停掉后没有别的东西能唤醒它，所以需要这个看门狗）。
3. **暂停 / 结束**：`shouldRun()` 返回 false → 立即停 rAF；手动按键修改状态时用**单次 `draw()`** 重绘（不依赖 rAF）。
4. dt 上限 250ms、单帧最多补 4 步（蛇）/ 3 步（方块），打砖块每帧 dt 夹到 50ms 并按 ≤4ms 子步进，切回前台不会「瞬移 / 穿模」。

### 键盘

- 三款游戏各自在 `window` 上监听 `keydown`，但都先过 `shouldHandleKey(event, isPanelActive())`：**面板不在前台就不处理**（不会在编辑器里敲方向键时误触游戏），焦点在 `input/textarea/select/contenteditable` 时也不处理。
- 方向键 / 空格都 `preventDefault()`，避免面板滚动。

### 尺寸自适应

- 蛇/方块：`ResizeObserver` 观察棋盘容器 → `cell = floor(min(w/cols, h/rows))`（最小 8px）→ `setupCanvas` 按 `devicePixelRatio`（上限 3）重设 backing store 并 `setTransform`，所以高分屏不模糊。
- 纸牌：观察容器 `contentRect.width` → `cardW = (w - 9×6) / 10`、`cardH = cardW×1.4`、暗牌叠放偏移 16%、明牌 28%，写成 CSS 变量给所有牌用；列过长时容器纵向滚动。

## 踩坑

1. **`registerGlobal` 面板常驻 DOM，不是卸载**：MIR 只是把宿主 `visibility: hidden`。如果只在 `onUnmounted` 里清 rAF，切到别的面板后游戏循环会一直在后台跑。必须配合 `ctx.panels.getActiveGlobalId()` 判断前台状态（本插件用 200ms 看门狗 + `visibilitychange`）。
2. **停掉 rAF 之后没有东西能唤醒它**：看门狗（`setInterval`）不是可选项——否则面板切回来游戏就卡住了。
3. **隐藏的面板仍然有布局尺寸**：`visibility: hidden` 不是 `display: none`，`getBoundingClientRect()` 依然返回尺寸，所以不能用「尺寸为 0」判断面板是否可见；`ResizeObserver` 也不会因为 `visibility` 变化而触发。
4. **`spawnPiece` 的 `-0`**：`y: -minY` 在 `minY === 0` 时得到 `-0`，`assert.equal(-0, 0)` 在 `node:assert/strict` 下**不通过**（`Object.is`）。改成 `minY > 0 ? -minY : 0`。
5. **贪吃蛇「踩尾巴」是合法的**：不吃食物时尾巴会腾出格子，自撞判定必须排除最后一节（`snake.slice(0, -1)`）；否则贴着自己尾巴转向会被误判撞死。
6. **方向键连按**：如果每次都直接改 `dir`，高速下「右→上→左」两帧内就能反向撞死自己。用 ≤2 长度的方向队列，并按队列尾判反向。
7. **消行必须在锁块之后、生成新块之前**：`lockAndSpawn` 的顺序是 写盘 → `clearLines` → 按落子前的等级计分 → 生成下一块（并检查出生碰撞）。顺序反了会出现「按新等级计分」或「新块出生位置被已消的行挡住」。
8. **下一次抽块别复用同一个 `next`**：第一版 `lockAndSpawn` 在 `next` 存在且袋子非空时忘了再抽一块，导致预览块一直重复。现在的写法：`next` 先变成 `current`，再从袋里抽新的 `next`（袋空自动重洗 7-bag）。
9. **蜘蛛纸牌的空列只收 K**：`getMovableRunLength` 只看「牌串本身合法」，`canMoveCards` 再叠加目标列约束（空列要求 `rank === 13`）；把两条规则分开写，单测才能分别覆盖。
10. **自动收牌要「循环收」**：收走 13 张后新露出的牌可能让另一组完整序列成立（甚至同列再来一组），`collectCompletedRuns` 用 `while (changed)` 循环直到没有新完成序列；收完还要把新露出的顶牌翻明。
11. **纸牌 DOM 的拖拽要用「起点快照」判定落点**：拖拽过程中列会重排，`columnRects()` 在 `pointerdown` 时就快照 10 列的左右边界，`pointerup` 用这份快照按 x 判断目标列，避免拖动时布局抖动导致落点漂移。
12. **`pointerdown` 冒泡**：牌上的 `pointerdown` 用 `.stop` 阻止冒泡到列，否则「点牌」会同时触发「点列」把刚选的牌取消掉。空列/列空白处的 `pointerdown` 才走列处理器。
13. **两个进程写同一个成绩文件**：主进程（面板）和 MCP Server 是不同进程。`record` 必须在锁内重新读盘再算，否则会覆盖对方刚写入的成绩；`record` 写前不会再做「比较后决定是否覆盖」，因为 `applyGameResult` 本身就是单调的（只在更高时刷新）。
14. **纸牌统计别在「新局」和「通关」都加一局**：`newGame` 只有在上一局 `moves > 0 && !won` 时补记一条 `won: false`，通关那局走 `won: true`；否则 `plays` 会翻倍。
15. **`node --test` 只测纯函数**：单测里不碰 `requestAnimationFrame`、不碰 `window`（`draw.js` 的假 2d context 用 Proxy 造，`window` 未定义时 `setupCanvas` 取 `dpr = 1`）。测试里**没有**任何定时器/动画依赖，秒级跑完。

## 目录结构

```
mir-games/
├── plugin.json                     MIR 插件清单（mcpServers / skills / rules）
├── package.json                    npm 脚本与依赖（运行时依赖只有 MCP SDK 与 zod）
├── scripts/build.mjs               vite 渲染侧 → main.js + mir.css；esbuild → main-main.js / mcp-server.js
├── src/
│   ├── shared/
│   │   ├── rng.js                  mulberry32 确定性随机 + 洗牌
│   │   ├── snake-logic.js          贪吃蛇规则（纯函数）
│   │   ├── tetris-logic.js         俄罗斯方块规则（纯函数）
│   │   ├── spider-logic.js         蜘蛛纸牌规则（纯函数）
│   │   ├── g2048-logic.js          2048 规则（纯函数）
│   │   ├── minesweeper-logic.js    扫雷规则（纯函数）
│   │   ├── breakout-logic.js       打砖块规则与物理（纯函数）
│   │   ├── gomoku-logic.js         五子棋规则 + 启发式 AI（纯函数）
│   │   ├── memory-logic.js         记忆翻牌规则（纯函数）
│   │   ├── score-model.js          成绩数据模型（纯函数）
│   │   ├── score-store.js          成绩落盘（原子写 / 串行锁 / 设置 / 静默事件冷却）
│   │   ├── paths.js                数据目录解析
│   │   └── game-tools.js           MCP 工具纯函数实现
│   ├── main/index.js               主进程 IPC：games:scores / games:record / games:settings:save / games:activity
│   ├── mcp/server.js               MCP Server（stdio，只读工具 games_highscores）
│   └── renderer/
│       ├── index.js                registerGlobal（order 62）+ 命令 mir-games:open
│       ├── api.js                  invoke / notify / isPanelActive
│       ├── use-game-loop.js        rAF 循环开关、看门狗、visibilitychange 清理
│       ├── draw.js                 Canvas 2D 绘制（蛇 / 方块 / 下一块预览 / 2048 / 打砖块 / 五子棋）
│       ├── styles.css              面板样式（纯文字 Tab、紧凑、跟随主题变量）
│       └── components/
│           ├── GamesPanel.vue      面板外壳：纯文字 Tab + 静默提示开关 + 成绩装载
│           ├── SnakeGame.vue       贪吃蛇
│           ├── TetrisGame.vue      俄罗斯方块
│           ├── SpiderGame.vue      蜘蛛纸牌（DOM 牌面 + 点击选中 + 拖拽 + 撤销 + 发牌堆）
│           ├── Game2048.vue        2048（Canvas + 键盘/手势 + 撤销）
│           ├── MinesweeperGame.vue 扫雷（DOM 网格 + 右键/长按插旗 + 计时）
│           ├── BreakoutGame.vue    打砖块（Canvas + rAF + 鼠标/键盘控板）
│           ├── GomokuGame.vue      五子棋（Canvas + 人机/双人）
│           └── MemoryGame.vue      记忆翻牌（DOM 网格 + 计步/计时）
├── rules/AGENTS.md                 常驻规则（别打扰、别改成绩、别开静默事件）
├── skills/games/SKILL.md           给 Mirai 的玩法/工具说明
└── test/                           node:test 自测（snake / tetris / spider / g2048 / minesweeper / breakout / gomoku / memory / scores / draw）
```

## 开发

```bash
npm install
npm run check   # node --check 全量语法检查
npm test        # node:test 自测（111 条）
npm run build   # vite 构建渲染侧 -> main.js + mir.css；esbuild 打包 main-main.js / mcp-server.js
```

构建产物（`main.js`、`main-main.js`、`mcp-server.js`、`mir.css` 及 `*.map`）不入库。

### 安装到 MIR

`npm install && npm run build` 之后，在插件管理面板里选「从本地目录安装」，指向本仓库根目录。

### 测试覆盖

| 文件 | 覆盖内容 |
|---|---|
| `snake.test.mjs` | 初始状态 3 节 + 食物不落在蛇身上 · 走一步头进尾缩（原状态不改）· 吃食物变长/加分/加速/刷新食物 · 撞墙 · 撞自己 · **踩即将腾空的尾巴合法** · 方向队列（同向/反向忽略、最多 2 个、按序生效）· 速度下限 · 棋盘填满（`full`）· 随机放食物不落在蛇身上 · 占用率 |
| `tetris.test.mjs` | 7 种方块 × 4 旋转态 × 4 格不重叠 · 7-bag 前两块不同 · 平移与左右墙 · 旋转 + **左右踢墙** + 被堵死时转不动 · `clearLines`（返回新数组、入参不变）· 单行 100 分 · 四行 800 分 · 9→10 行升级按落子前等级结算 · 等级 10 计分 ×10 · 下落间隔单调递减且下限 80ms · 重力/触底锁块/软降 +1/硬降 +2 · ghost 落点 · 堆到顶 game over · 堆高与越界碰撞 |
| `spider.test.mjs` | 104 张牌库（1/2/4 花色的份数与花色集合）· 发牌 6/6/6/6/5/5/5/5/5/5 与 50 张牌堆、每列仅末张明牌、id 唯一 · 同 seed 可复现 · 合法牌串判定（暗牌/断档/混花/升序都不合法）· 合法移动（同花大 1 / 空列只收 K / 同列拒绝 / 越界）· 移动后源列翻牌与牌数守恒 · 完整 K→A 自动收走（混花/断档/暗牌都不收）· 收满 8 组通关且之后不能动 · 发牌（每列 1 张明牌、牌堆 -10、5 次发完、空列禁发、通关禁发）· 死局判定 · `cloneSpiderState` 深拷贝（撤销栈不被污染）· 牌面文案 |
| `g2048.test.mjs` | **一行内合并只发生一次**（`[2,2,2,2]→[4,4,0,0]`、`[4,4,8,8]→[8,16,0,0]`、`[2,2,4,0]→[4,4,0,0]`）· 四方向滑动且原棋盘不变 · 走不动的方向不刷方块不计步 · 合并计分 + 生成新方块 + undo 快照与回退 · 新方块只会是 2/4 且落在空格 · 无路可走判定（横竖相邻同值都算有走法）· 达成 2048 只置标记不结束游戏 · 初始 2 个方块 |
| `minesweeper.test.mjs` | 三档难度配置（9×9-10 / 16×16-40 / 16×30-99）· **首点不炸**（多 seed 循环：首点与其 8 邻域都不是雷、首点 adjacent=0、雷数不变）· **首点连通展开**（所有已揭开的 0 格邻居全揭开）· `floodReveal` 只展开连通 0 区不越过数字格、不揭雷、不改原数组 · 踩雷失败 / 插旗格点不开 / 结束后操作无效 · 揭开所有非雷格通关（80/80）· 已揭开格不能插旗 · chord 快捷开格（旗数没对上不动 / 旗插错会踩雷 / 旗插对安全展开）· `revealAllMines` · 雷数放不下时退化为只保证首点安全 |
| `breakout.test.mjs` | **法线反射**（水平/垂直/斜向都等幅反弹、速度大小守恒）· **挡板撞击角**（正中垂直向上、半偏 30°、边缘 ±60°、越界夹到 60°）· 砖块碰撞法线按最小穿透轴（上下左右四向）· 初始状态 3 命 / 50 砖 / 全 1 击砖 · 第 2 关起出现 2 击砖、布局确定、球速递增且有封顶 · 发球速度 = 关卡速度、球永不出左右墙 · 撞砖加分并向下反弹 · 2 击砖先伤（+5）后碎（+10）、hp 不为负 · 清空砖块 → 下一关（命/分保留、球速变快、砖块重铺）· 落底扣命、3 命用完结束 · 挡板夹在世界内、待发球时球跟挡板 · dt 为 0/负数不推进、待发球不推进、原 state 不被修改 |
| `gomoku.test.mjs` | 初始状态 15×15 黑先 · **横向 / 竖向 / 主对角 / 副对角连五获胜**（含白棋获胜与 `winLine` 精确下标）· 四连不算赢、长连（六子）算赢、`findWinLine` 只判落下的那颗子 · 非法落子被忽略（已有子 / 越界 / 非整数 / 已结束）· 棋型分值单调（五连 > 活四 > 冲四 > 活三 > 眠三 > 活二）· `scoreAt` 识别「落子即成五」与活四 · **AI 自己连四时成五取胜**、**对手连四时必定堵**、空盘走天元、同局面同一手（确定性）、候选点只在 2 格内 · 棋盘下满且无人连五判和棋 |
| `memory.test.mjs` | 4×4（8 对）/ 6×6（18 对）每种恰好成对且被洗过（不同 seed 不同排列）· 奇数格报错 · 翻一张只开自己、重复点同一张忽略 · 两张相同 → 配对永久亮着、计 1 步 · **两张不同 → pending 两张暂亮、`resolveMismatch` 才翻回、期间不能翻第三张** · 全部配对 → won/over 且之后不能翻 · 尺寸解析（`6x6` / `6×6` / `4*4` / 对象 / 乱写回退）· 越界与非法下标被忽略 |
| `scores.test.mjs` | 八款默认记录 · `normalizeGameRecord` 容忍脏数据 · 八款游戏的 `applyGameResult`（只增不减、按难度/尺寸分桶、未通关/失败不计最佳、和棋只计局数）· `summarizeRecord` 文案 · **每款游戏一个文件 + 0600 权限** · 重开 store 读回一致 · 连续记录只留更高分且不留 tmp · 8 个并发 record 不丢局数 · 坏文件降级 · 未知游戏报错不写野文件 · 静默事件默认关闭 + 冷却 + 冷却结束可再发 · `games_highscores` 只读/过滤/报错 · 数据目录解析（规范目录优先） |
| `draw.test.mjs` | 假 2d context（Proxy）跑 `setupCanvas` / `drawSnake`（开局、吃到食物、撞墙、空食物、超小 cell）/ `drawTetris`（ghost、结束 current=null、y<0 的出生块）/ `drawTetrisPreview`（7 种 + 空 + 非法类型）/ `draw2048`（开局、含 2048/4096 大数、空棋盘）/ `drawBreakout`（待发球、对打中、结束、缩放）/ `drawGomoku`（空盘、落子、连五高亮）都不抛错 |

## License

MIT

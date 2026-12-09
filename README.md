# Pokecard · 宝可梦全图鉴

一个开源的、非官方的宝可梦主题卡牌收集网页小游戏：开卡包、补全图鉴、组建阵容、实时对战。

- 直接双击 `index.html` 即可玩（同级目录保留 `art/` 和 `assets/`）
- 卡池涵盖 1025 种宝可梦。同种宝可梦每世代一张卡，重复获得时按原作成长曲线累积经验，最高 Lv.100
- 图鉴支持编号查找、稀有度筛选与排序（编号 / 等级 / 种族值）
- 对战：3 只上阵（UR 最多 2 只）、竖版战场、属性克制、实时匹配（服务端在 `server/`）

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `index.html` | 构建产物，用浏览器直接打开 |
| `src/base/100.html` | 原版外壳（开包动画、卡面骨架、图鉴、市场、等级） |
| `src/patch_logic.js` | 改造层：卡池、卡包、宝可梦等级、图鉴、每日礼物等 |
| `src/battle_ui.js` | 对战、阵型、排行榜、对战奖励 |
| `src/pack_config.js` | 卡包配置 |
| `src/load_game.js` | 游戏脚本加载、GitHub 回退与离线缓存 |
| `src/assemble.py` | 生成首页、游戏脚本和 Service Worker |
| `server/` | 对战匹配服务（零依赖 Node） |
| `docs/说明.txt` | 完整玩法与规则说明 |

改代码请改 `src/`，然后运行：

```bash
python src/assemble.py
```

## 发布静态资源

玩家继续从 GitHub Pages 进入游戏。Cloudflare Pages 提供脚本和卡图，GitHub Pages 保留同一份资源副本。

```bash
python src/assemble.py --mirror-dir ../pokecard-cloudflare-upload
npx wrangler pages deploy ../pokecard-cloudflare-upload --project-name dttiger-pokecard-assets --branch main
```

确认 Cloudflare 上的新脚本可访问后，再提交本次生成的 `index.html`、`sw.js`、`version.json` 和 `assets/game.*.js` 到 GitHub。上一个版本的脚本请保留在 GitHub，供仍开着旧版或使用旧版离线首页的浏览器读取。

游戏打开、恢复联网或保持打开时会检查新版。新版首页和脚本校验完成后，游戏标签页自动切换，存档和卡图缓存继续保留。

对战服务使用同一次构建生成的 `server/server.js` 和 `server/battle-runtime.cjs`，需要 Node.js 18 或更新版本。服务器计算真人和人机的战报、积分和奖励。服务器的 `/battle-stats` 按对战类型汇总使用技能的局数与次数。查看现有 ECS 的安装步骤见 [部署说明](docs/feat-部署.md)。

## 免责声明

本游戏是**开源的、非官方**的宝可梦主题卡牌收集网页版，仅用于编程学习与技术演示，**完全免费、不含任何商业行为**。

- 与任天堂、GAME FREAK、The Pokémon Company 及其关联公司**没有任何隶属或合作关系**，未获其授权、赞助或背书。
- 宝可梦的名称、形象、精灵图、商标及其它一切相关权利，均归原权利人所有；本项目不主张任何相关权利。
- 卡面数值与图鉴资料整理自 PokeAPI 等公开数据源，精灵图取自 PokeAPI/sprites（含 Pokémon HOME 模型），仅供学习交流，**请勿用于商业用途**。
- 游戏存档（卡牌、训练家名称、等级等）只保存在浏览器本地，不会上传；实时对战仅同步阵容与比分。
- 若权利人认为本项目的任何内容侵犯了其权益，请发送邮件至 [ws1234561959@outlook.com](mailto:ws1234561959@outlook.com)，我们将立即删除相关内容。

## 数据来源

- 宝可梦升级所需的累计经验取自 [PokéAPI growth-rate](https://pokeapi.github.io/pokeapi.co/v2/openapi/operations/growth_rate_retrieve/)。

图鉴数值与版本名录来自 [PokeAPI](https://pokeapi.co/)，精灵图来自 [PokeAPI/sprites](https://github.com/PokeAPI/sprites)（固定提交 `c0542f7c`）。感谢原作者的开放数据。

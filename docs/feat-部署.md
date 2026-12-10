# feat 版本发布与华为云更新

建议顺序为 Cloudflare 静态资源 → 华为云匹配服务 → GitHub Pages 首页。网页入口、对战 WebSocket 地址和存档位置沿用现网配置。

每次上线前，将当版更新弹窗的标题和完整正文发给用户确认。收到明确确认后再部署。如果确认后修改文案，按修改后的版本重新确认。

## 1. 生成并上传静态资源

在本地 Pokecard 仓库检查分支为 `feat/level-exp-rework`。保留当前生产版的 `assets/game.*.js`，给缓存旧首页的玩家和回滚使用。

```bash
python src/assemble.py --mirror-dir ../pokecard-cloudflare-upload
node --check server/server.js
npx wrangler pages deploy ../pokecard-cloudflare-upload --project-name dttiger-pokecard-assets --branch main
```

用 `version.json` 中的构建号检查 Cloudflare 上新脚本的地址 `/assets/game.<构建号>.js`，并抽查 `/art/special/` 和 `/art/items/` 素材。提交并推送功能分支，记下完整提交号。此时先不合并 GitHub Pages 的生产分支。

## 2. 更新华为云匹配服务

用 CloudShell 连接原 ECS。使用 `sudo -i` 进入 root，运行 `systemctl show pokemon-pvp -p ExecStart -p ActiveState`。应看到原路径 `/opt/pokemon-pvp/server.js`，并确认 `node --version` 至少为 18。

此次部署同时更新 `server.js` 和同次构建生成的 `battle-runtime.cjs`。先确认当前 systemd 的 `BOARD_FILE` 指向既有排行榜。保留现有 systemd、Nginx 和存档目录。

1. 从同一个发布提交取得 `server/server.js` 与 `server/battle-runtime.cjs`，暂存到新建的临时目录。
2. 在暂存目录运行 `node --check server.js`、`node --check battle-runtime.cjs`。用 `node -p "require('./battle-runtime.cjs').build"` 核对该构建号和发布的 `version.json` 一致。
3. 备份安装目录内的现有服务文件和 `BOARD_FILE` 指向的排行榜存档，再把两个文件安装到 `/opt/pokemon-pvp`，保持运行账号能读取。
4. 运行 `systemctl restart pokemon-pvp`，检查 `systemctl is-active pokemon-pvp` 及原监听端口的 `/health`。打开同一端口的 `/battle-stats` 查看技能统计。统计文件默认与排行榜同目录，可通过 `BATTLE_STATS_FILE` 改路径。
5. 发布 GitHub Pages 后用同一版客户端进入匹配。客户端与服务端构建号不一致期间，匹配会提示版本不一致。

## 3. 发布 GitHub Pages 并验收

将功能分支合并到生产分支。等待 Pages 发布完成，确认生产 `version.json`、首页和 Cloudflare 脚本的构建号一致。服务会自动读取该版本号，旧客户端不能进入队列。

- 用两个浏览器档案从原地址打开。测试 1650 种族值的三只阵容能匹配，再检查超过 1650 时客户端会提示超限。
- 给收藏了 Mega 或超极巨化版本的原形态宝可梦装备进化石。双方应看到相同形态，携带者首轮不攻击。
- 开神奇糖果包确认技能和道具均可产出，重复卡会叠加。确认 8 秒人机、10 回合上限和两边一致的服务端战报。

## 周排行榜结算

首次启动周榜版本时，现有排行榜积分计入第 1 赛季。服务在北京时间每周二 10:00 结算，将榜单、赛季编号和奖励写入同一个排行榜存档。停机跨过结算时间时，服务在恢复启动后补结算。玩家再次打开游戏时，排名奖励自动写入原有卡包存档。

## 管理排行榜与匹配资格

先更新匹配服务和网页端，再将 [player-admin.js](../server/player-admin.js) 放到服务器上。华为云现有部署的服务目录是 `/opt/pokemon-pvp`，其他部署以运行中的 `server.js` 所在目录为准。脚本默认读取同目录的 `board.json`。

```bash
node player-admin.js find --name "昵称片段" --dir /opt/pokemon-pvp
node player-admin.js remove --name "完整昵称" --dir /opt/pokemon-pvp
node player-admin.js restore --name "完整昵称" --dir /opt/pokemon-pvp
```

移出和恢复只对唯一匹配的完整昵称生效。重名时，用查询结果里的 `--id 玩家ID` 替代 `--name`。操作保留原有积分和等级，规则更新后无需为单次操作重启服务。队列中的玩家会退出匹配，已开始的对局可以打完。

如果服务把排行榜存档放在其他目录，查看服务配置中的 `BOARD_FILE`，在命令末尾加 `--board /实际路径/board.json`。`--dir` 仍使用匹配服务目录，确保服务可以读取移除标记。

## 回滚

先把 GitHub Pages 恢复到上一版完整发布物，包括首页、`sw.js` 和 `version.json`，确认 Cloudflare 仍能提供上一版脚本。需要回退华为云时，将对应版本的服务文件从备份恢复到 `/opt/pokemon-pvp`，执行 `systemctl restart pokemon-pvp` 并检查 `/health`。若回退到周榜功能之前的服务，旧版仅支持数组格式的排行榜存档。上线前的排行榜备份可用于完整回退，恢复它会回到备份时的积分与奖励状态。

# feat 版本发布与华为云更新

建议顺序为 Cloudflare 静态资源 → 华为云匹配服务 → GitHub Pages 首页。网页入口、对战 WebSocket 地址和存档位置沿用现网配置。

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

下面仅更新阵容校验、配对和道具形态转发。安装脚本以现有服务为底稿，保留榜单位置、监听地址、域名白名单和版本校验。将第一行的提交号换成刚推送的完整提交号：

```bash
bash <<'RELAY_UPDATE'
set -euo pipefail
release='填入已推送的完整提交号'
[[ "$release" =~ ^[0-9a-f]{40}$ ]]
unit=pokemon-pvp
target=/opt/pokemon-pvp/server.js
systemctl show "$unit" -p ExecStart --value | grep -Fq "$target"
pid=$(systemctl show "$unit" -p MainPID --value)
port=$(tr '\0' '\n' < "/proc/$pid/environ" | sed -n 's/^PORT=\([0-9][0-9]*\)$/\1/p')
health="http://127.0.0.1:${port:-8788}/health"
curl -fsS --max-time 4 "$health"

work=$(mktemp -d)
staged=$(mktemp --suffix=.js /opt/pokemon-pvp/.feat-update.XXXXXX)
trap 'rm -f -- "$staged" "$work/server.js" "$work/prepare-feat-relay.js"; rmdir "$work"' EXIT
for name in server.js prepare-feat-relay.js; do
  curl -fsSL --retry 2 --max-time 25 -H 'Accept: application/vnd.github.raw+json' \
    "https://api.github.com/repos/DtTiger/Pokecard/contents/server/$name?ref=$release" -o "$work/$name"
done
rm -f -- "$staged"
node "$work/prepare-feat-relay.js" "$target" "$staged"
node --check "$staged"
grep -F 'evolutions: foe.evolutions' "$staged"

backup="$target.bak-$(date +%Y%m%d-%H%M%S)"
cp -ap -- "$target" "$backup"
chmod --reference="$target" "$staged"
chown --reference="$target" "$staged"
mv -f -- "$staged" "$target"
if systemctl restart "$unit" && curl -fsS --retry 5 --retry-connrefused --max-time 5 "$health" &&
   systemctl is-active --quiet "$unit"; then
  printf '\n更新完成，备份 %s\n' "$backup"
else
  cp -ap -- "$backup" "$target"
  systemctl restart "$unit"
  exit 1
fi
RELAY_UPDATE
```

## 3. 发布 GitHub Pages 并验收

将功能分支合并到生产分支。等待 Pages 发布完成，确认生产 `version.json`、首页和 Cloudflare 脚本的构建号一致。服务会自动读取该版本号，旧客户端不能进入队列。

- 用两个浏览器档案从原地址打开。测试 1800 种族值的三只阵容能匹配，再检查超过 1800 时客户端会提示超限。
- 给收藏了 Mega 或超极巨化版本的原形态宝可梦装备进化石。双方应看到相同形态，携带者首轮不攻击。
- 开神奇糖果包确认产出为道具。用批量翻牌确认 DIA 显示与动画，打开图鉴和选卡页核对强化排序。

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

先把 GitHub Pages 恢复到上一版完整发布物，包括首页、`sw.js` 和 `version.json`，确认 Cloudflare 仍能提供上一版脚本。需要回退华为云时，将安装输出中记录的备份文件恢复到 `/opt/pokemon-pvp/server.js`，执行 `systemctl restart pokemon-pvp` 并检查 `/health`。服务更新不会迁移排行榜数据。

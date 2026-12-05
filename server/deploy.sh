#!/usr/bin/env bash
# ============================================================
# 宝可梦对战匹配服务器 · 一键部署脚本（华为云 ECS / 通用 Linux）
# 用法：
#   sudo bash deploy.sh pvp.example.com        # 有域名（自动申请免费证书 + 配 wss）
#   sudo bash deploy.sh --no-tls               # 没域名（只跑 ws，仅供本机/内网测试）
# 支持：Ubuntu 20.04+ / Debian 11+ / 华为云 EulerOS 2.0 / CentOS 8+ / openEuler
# ============================================================
set -euo pipefail

DOMAIN=""
NO_TLS=0
if [ "${1:-}" = "--no-tls" ]; then NO_TLS=1; else DOMAIN="${1:-}"; fi

APP_DIR=/opt/pvp
SVC=pvp
PORT=8788
CERT_DIR=/etc/pvp/cert

say(){ printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn(){ printf '\033[1;33m[!] %s\033[0m\n' "$*"; }

if [ "$(id -u)" != "0" ]; then echo "请用 root 运行：sudo bash deploy.sh 你的域名"; exit 1; fi
if [ -z "$DOMAIN" ] && [ "$NO_TLS" != "1" ]; then
  echo "用法：sudo bash deploy.sh 你的域名     （或者 sudo bash deploy.sh --no-tls）"; exit 1
fi

# ---------- 1. 判断包管理器 ----------
if command -v apt-get >/dev/null 2>&1; then PM=apt
elif command -v dnf >/dev/null 2>&1; then PM=dnf
elif command -v yum >/dev/null 2>&1; then PM=yum
else echo "没识别出包管理器（apt/dnf/yum），请手动装 node 与 nginx"; exit 1; fi
say "包管理器：$PM"

# ---------- 2. 装 Node 20 ----------
if command -v node >/dev/null 2>&1 && [ "$(node -v | sed 's/v//;s/\..*//')" -ge 18 ]; then
  say "已装 Node $(node -v)，跳过"
else
  say "安装 Node 20"
  if [ "$PM" = "apt" ]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs curl ca-certificates
  else
    curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
    $PM install -y nodejs curl ca-certificates
  fi
fi

# ---------- 3. 放程序 ----------
say "部署到 $APP_DIR"
mkdir -p $APP_DIR
if [ -f ./server.js ] && [ -f ./battle-runtime.cjs ]; then
  cp ./server.js $APP_DIR/server.js
  cp ./battle-runtime.cjs $APP_DIR/battle-runtime.cjs
elif [ ! -f $APP_DIR/server.js ] || [ ! -f $APP_DIR/battle-runtime.cjs ]; then
  echo "请把 server.js、battle-runtime.cjs 和本脚本放在同一目录再运行"; exit 1
fi

# ---------- 4. systemd ----------
say "注册系统服务 $SVC"
NODE_BIN=$(command -v node)
cat > /etc/systemd/system/$SVC.service <<EOF
[Unit]
Description=Pokemon PVP Match Server
After=network.target

[Service]
Type=simple
WorkingDirectory=$APP_DIR
ExecStart=$NODE_BIN $APP_DIR/server.js $PORT
Restart=always
RestartSec=3
User=root

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now $SVC
sleep 1
systemctl is-active --quiet $SVC && say "服务已启动：systemctl status $SVC" || { warn "服务没起来，看 journalctl -u $SVC -e"; exit 1; }
curl -fsS "http://127.0.0.1:$PORT/health" && echo " ← /health OK"

# ---------- 5. 装 Nginx ----------
if ! command -v nginx >/dev/null 2>&1; then
  say "安装 Nginx"
  if [ "$PM" = "apt" ]; then apt-get install -y nginx
  else $PM install -y nginx; fi
fi

# ---------- 6. 证书 ----------
if [ "$NO_TLS" != "1" ]; then
  say "申请证书：$DOMAIN（用 acme.sh，90 天自动续期）"
  if [ ! -f /root/.acme.sh/acme.sh ]; then
    curl -fsSL https://get.acme.sh | sh -s email=admin@$DOMAIN
  fi
  systemctl stop nginx 2>/dev/null || true
  /root/.acme.sh/acme.sh --set-default-ca --server letsencrypt >/dev/null 2>&1 || true
  /root/.acme.sh/acme.sh --issue -d "$DOMAIN" --standalone --keylength ec-256 || {
     warn "证书申请失败：确认域名已解析到本机公网 IP、安全组放行 80 端口、域名已备案（国内节点）"; }
  mkdir -p $CERT_DIR
  /root/.acme.sh/acme.sh --install-cert -d "$DOMAIN" --ecc \
    --key-file       $CERT_DIR/privkey.pem \
    --fullchain-file $CERT_DIR/fullchain.pem \
    --reloadcmd      "systemctl reload nginx" || true
fi

# ---------- 7. Nginx 配置 ----------
if [ "$NO_TLS" != "1" ] && [ ! -f "$CERT_DIR/fullchain.pem" ]; then
  warn "没拿到证书，先按 http 模式跑（功能可用，但 https 页面会拦 ws://）"
  NO_TLS=1
fi
say "写 Nginx 配置"
CONF=/etc/nginx/conf.d/pvp.conf
if [ "$NO_TLS" = "1" ]; then
cat > $CONF <<EOF
# 仅测试用：没有证书，浏览器若在 https 页面里会拦截，建议尽快换成域名 + wss
server {
    listen 80;
    server_name _;
    location /pvp {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
    location /health { proxy_pass http://127.0.0.1:$PORT/health; }
}
EOF
else
cat > $CONF <<EOF
server {
    listen 80;
    server_name $DOMAIN;
    location / { return 301 https://\$host\$request_uri; }
}

server {
    listen 443 ssl http2;
    server_name $DOMAIN;

    ssl_certificate     $CERT_DIR/fullchain.pem;
    ssl_certificate_key $CERT_DIR/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    location /pvp {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

    location /health { proxy_pass http://127.0.0.1:$PORT/health; }
}
EOF
fi
nginx -t
systemctl enable --now nginx
systemctl reload nginx || systemctl restart nginx

# ---------- 8. 本机防火墙（华为云还要在控制台放行） ----------
if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
  say "放行 firewalld 端口"
  firewall-cmd --permanent --add-service=http  >/dev/null || true
  firewall-cmd --permanent --add-service=https >/dev/null || true
  firewall-cmd --reload >/dev/null || true
fi

say "完成"
if [ "$NO_TLS" = "1" ]; then
  echo "  测试地址：ws://$(curl -s ifconfig.me 2>/dev/null || echo 你的公网IP)/pvp"
  echo "  注意：没有 TLS，正式环境请换成域名 + 证书后用 wss://"
else
  echo "  客户端填：wss://$DOMAIN/pvp"
  echo "  健康检查：https://$DOMAIN/health"
fi
echo "  改配置后：systemctl restart pvp   看日志：journalctl -u pvp -f"

# Roll Dashboard

Roll 官网与统一控制台单体项目，使用 Next.js App Router。首页公开展示 Roll Agent
能力，登录/受邀注册后进入 `/console` 控制台（旧 `/operator/*` 路径保留自动重定向）。

当前控制台能力：

- Roll 统一账号体系（手机号/邮箱登录、邀请制注册、迁移账号一次性设密激活、OAuth2 PKCE + Ed25519 JWKS）
- 我的租户（`/console/tenants`）：基于 `UserReplyAuthorityGrant` 进程内签发最小权限 Ed25519 短票，管理租户配置、品牌同步历史与回复策略
- 我的设备（`/console/devices`）：Companion Relay 终端一键绑定、一次性配对码、在线状态与远程吊销
- 账号与安全（`/console/account`）：个人资料编辑、验证旧密码的安全改密、Web / Roll CLI / Roll Desktop 活跃会话管理与踢下线
- 平台管理（`/console/admin/*`，仅 `admin`）：用户治理与一键签发一次性设密/重置链接、邀请码管理、Reply Authority 租户授权管理（支持上游全量租户目录多选）、全局 Companion 设备排查

## 项目结构

```text
app/          Next App Router 页面（/console/*、/console/admin/*）和 BFF API route
components/   React 组件（components/console/ui/* 收口 @ui-sdk/react 原语封装）
hooks/        可复用 React hook
lib/          服务端封装、数据库、鉴权、HTTP、Console 与 Relay 业务逻辑
data/         首页静态展示数据
docs/         长文档和上游 API 参考
prisma/       Prisma schema 和 migrations
scripts/      构建前资源准备与运维脚本
```

详细协作规则和命名约定见 `AGENTS.md`。Reply Authority API 参考见
`docs/reply-authority-api-reference.md`。

## 本地开发

```bash
pnpm install
pnpm db:generate
pnpm dev
pnpm build
pnpm lint
pnpm typecheck
pnpm check
node --test tests/*.test.mjs lib/auth/*.test.mjs lib/relay/*.test.mjs
```

## 环境变量

复制 `.env.example` 为 `.env.local` 后填写：

```bash
DATABASE_URL=
DIRECT_URL=
AUTH_SESSION_SECRET=
AUTH_ISSUER=
AUTH_JWT_KEY_ID=
AUTH_JWT_PRIVATE_KEY_PEM=
REPLY_AUTHORITY_BASE_URL=
REPLY_AUTHORITY_ADMIN_TOKEN= # 可选：用于管理后台拉取全量租户目录
```

认证使用 `DATABASE_URL`、`DIRECT_URL`、`AUTH_SESSION_SECRET`。客户端令牌与租户配置功能使用
`TOKEN_ENCRYPTION_KEY` 和 `REPLY_AUTHORITY_BASE_URL`。

数据库通过 Prisma 管理：

```bash
pnpm db:generate
pnpm db:migrate
pnpm db:deploy
pnpm db:studio
```

## 部署配置

本项目使用本地脚本构建 Docker 镜像包，并上传到部署服务器。部署服务器配置放在
`deploy.env.local`，该文件已被 `.gitignore` 忽略。

```bash
DEPLOY_SERVER_USER=<deploy-user>
DEPLOY_SERVER_HOST=<server-host-or-ip>
DEPLOY_SERVER_PORT=<ssh-port>
DEPLOY_REMOTE_DIR=<remote-app-dir>
DEPLOY_OUTPUT_DIR=./docker-images
ROLL_WEBSITE_REMOTE_DIR=<remote-app-dir>
ROLL_WEBSITE_OUTPUT_DIR=./docker-images
```

`release.sh` 和 `deploy.sh` 默认读取当前目录的 `deploy.env.local`。也可以通过
`DEPLOY_CONFIG_FILE=/path/to/deploy.env.local` 指定其他配置文件。

## 服务器 Compose 配置

服务器部署目录需要存在 `docker-compose.yaml`：

```yaml
services:
  app:
    image: roll-website:latest
    container_name: roll-website
    restart: always
    env_file:
      - .env.local
    environment:
      - NODE_ENV=production
      - NEXT_TELEMETRY_DISABLED=1
      - PORT=3000
      - HOSTNAME=0.0.0.0
    ports:
      - "3004:3000"
    healthcheck:
      test:
        [
          "CMD",
          "node",
          "-e",
          "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))",
        ]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 10s
    logging:
      driver: "json-file"
      options:
        max-size: "10m"
        max-file: "3"
```

服务器部署目录还需要提供 `.env.local`。发布脚本不会上传 `.env.local`，避免把生产密钥打入镜像或误传。

```bash
DATABASE_URL="<production pooled database url>"
DIRECT_URL="<production direct database url>"
AUTH_SESSION_SECRET="<long random secret>"
TOKEN_ENCRYPTION_KEY="<32-byte base64 key>"
REPLY_AUTHORITY_BASE_URL="<reply authority base url>"
```

`TOKEN_ENCRYPTION_KEY` 可通过以下命令生成：

```bash
openssl rand -base64 32
```

服务器端可用以下命令做只读校验：

```bash
cd /data/roll-website
chmod 600 .env.local
docker compose -f docker-compose.yaml config >/dev/null
set -a
. ./.env.local
set +a
node -e 'const required=["DATABASE_URL","DIRECT_URL","AUTH_SESSION_SECRET","TOKEN_ENCRYPTION_KEY","REPLY_AUTHORITY_BASE_URL"]; for (const k of required) { if (!process.env[k]) process.exit(1); } if (Buffer.from(process.env.TOKEN_ENCRYPTION_KEY,"base64").length !== 32) process.exit(1);'
```

## 发布流程

发布前先在本地检查：

```bash
pnpm check
```

如果这次包含 Prisma migration，需要先确认当前 `.env.local` 指向生产库，然后单独执行：

```bash
pnpm db:deploy
```

一键构建、上传并部署到服务器：

```bash
pnpm deploy:server
```

`pnpm deploy:server` 会按顺序执行：

1. `release.sh`：读取 `deploy.env.local`，构建 `roll-website:<timestamp>` 和
   `roll-website:latest`，导出 `roll-website-YYYYMMDDHHMMSS.tar.gz`，生成 md5，并上传到
   `ROLL_WEBSITE_REMOTE_DIR`。
2. `deploy.sh`：SSH 到服务器，进入 `ROLL_WEBSITE_REMOTE_DIR`，优先加载本次 `release.sh`
   产出的镜像包，然后执行 `docker compose -f docker-compose.yaml up -d --force-recreate`。

也可以单独执行两个阶段。

发布后在服务器验证：

```bash
cd /data/roll-website
docker compose ps
docker logs roll-website --tail 100
curl -I http://127.0.0.1:3004/
```

## CI/CD 自动部署

`.github/workflows/deploy.yml` 会在 PR 合并到 `main` 后自动执行部署。工作流监听
`pull_request_target.closed`，并且只在 `github.event.pull_request.merged == true` 时运行部署任务：

```text
PR merged into main
  -> GitHub Actions
  -> checkout merge_commit_sha
  -> pnpm deploy:server
  -> release.sh
  -> deploy.sh
```

也可以在 GitHub Actions 页面手动触发 `workflow_dispatch`，用于补发部署。

GitHub Actions 需要配置以下 Repository Secrets：

```bash
DEPLOY_SERVER_USER=<deploy-user>
DEPLOY_SERVER_HOST=<server-host-or-ip>
DEPLOY_SERVER_PORT=<ssh-port>
DEPLOY_SSH_PRIVATE_KEY=<用于登录服务器的 SSH 私钥>
DEPLOY_SSH_KNOWN_HOSTS=<服务器 SSH host key>
ROLL_WEBSITE_REMOTE_DIR=<remote-app-dir>
```

`DEPLOY_SSH_KNOWN_HOSTS` 可以在可信网络下通过以下命令生成：

```bash
ssh-keyscan -p <ssh-port> <server-host-or-ip>
```

自动部署和本地部署复用同一个入口：`pnpm deploy:server`。

本地构建镜像并上传到服务器：

```bash
cd /path/to/roll-dashboard
./release.sh
```

`release.sh` 会执行：

- 构建 `roll-website:YYYYMMDDHHMMSS` 和 `roll-website:latest`
- 导出 `./docker-images/roll-website-YYYYMMDDHHMMSS.tar.gz`
- 生成并上传 `.md5`
- 上传镜像包到 `ROLL_WEBSITE_REMOTE_DIR`
- 写入 `./docker-images/roll-website-latest.env`，供 `deploy.sh` 精确选择本次镜像

部署服务器上最新上传的镜像：

```bash
cd /path/to/roll-dashboard
./deploy.sh
```

`deploy.sh` 会通过 SSH 在服务器执行：

```bash
cd "$ROLL_WEBSITE_REMOTE_DIR"
IMAGE_FILE="${ROLL_WEBSITE_IMAGE_FILE:-roll-website-YYYYMMDDHHMMSS.tar.gz}"
gunzip -c "$IMAGE_FILE" | docker load
docker compose -f docker-compose.yaml up -d --force-recreate
docker compose -f docker-compose.yaml ps
```

访问地址：

```text
http://<server-host-or-domain>:<public-port>
```

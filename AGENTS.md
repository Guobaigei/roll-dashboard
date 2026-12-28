# Project Rules

- 前端页面和客户端组件只能请求当前项目封装的 BFF 接口（例如 `/api/console/*`、`/api/admin/*`、`/api/companion/*`）；不得在浏览器端直接请求 Reply Authority 或其他上游服务。
- 上游 Reply Authority 调用必须集中在服务端封装中（例如 `lib/reply-authority/*`、`lib/console/*` 与 `app/api/console/tenants/*`），并统一处理动态 Ed25519 短票签发、鉴权、错误映射和响应格式。
- 后台控制台统一使用 `/console` 路由，交互原语统一通过 `components/console/ui/*`（基于 `@ui-sdk/react` 与 `@ui-sdk/core` 封装）引入；开发模式下要对初始化请求做去重，避免 React dev effect 造成同一接口重复调用。使用 `@ui-sdk/react` 前先阅读 `node_modules/@ui-sdk/react/docs/llms.txt` 与对应组件文档。
- 本项目验收不需要截图，优先用 DOM 状态、接口返回、布局溢出指标和命令输出来验证。

## Project Shape

- `app/` 只放 Next App Router 页面、布局和 API route。控制台业务页面位于 `app/console/*`（旧 `/operator/*` 仅保留重定向），BFF API 按资源分组于 `app/api/console/*`、`app/api/admin/*`、`app/api/companion/*`。
- `components/` 只放 React 组件，组件文件使用 PascalCase。控制台业务组件放 `components/console/*` 与 `components/console/admin/*`，`@ui-sdk/react` 适配原语统一收口在 `components/console/ui/*`。
- `hooks/` 放可复用 React hook，文件名使用 kebab-case，导出函数仍使用 `useXxx`。
- `lib/` 放非组件逻辑，按能力分目录，例如 `lib/auth/*`、`lib/db/*`、`lib/http/*`、`lib/operator/*`、`lib/reply-authority/*`。
- `docs/` 放长文档和外部 API 参考。根目录只保留项目入口文档和配置文件。
- `data/` 放首页静态展示数据，不接入运行时 API。
- `prisma/` 放 schema 和 migrations，不在业务组件中直接引用 Prisma。

## Naming Rules

- React component files use PascalCase: `TenantDetailEditor.tsx`。
- Hook files use kebab-case paths and camelCase exports: `hooks/use-clipboard-feedback.ts` exports `useClipboardFeedback`。
- Library files use kebab-case and describe the capability, not the caller: prefer `lib/http/read-api-error.ts` over generic names like `client.ts`。
- Generic helpers should live under a purpose folder: prefer `lib/format/date-time.ts` over root-level `lib/format.ts`。
- Long reference docs should be named by domain: `docs/reply-authority-api-reference.md`。

## Validation

- 代码改动后优先运行 `pnpm check`。
- 涉及 Next 路由、构建配置、Prisma 或依赖变更时再运行 `pnpm build`。

<!-- gitnexus:start -->
## GitNexus

Resolve the repository by checkout path before relying on the index (expected name `roll-dashboard`). Confirm the worktree, target commit and freshness. For public contracts, cross-module refactors and critical state changes, inspect affected callers and execution paths. Use `context` or `impact` when the graph adds evidence. Local edits that preserve contracts need no per-symbol graph pass.

- Warn about HIGH or CRITICAL before editing. Check direct callers against actual contracts. Resolve UNKNOWN, missing, partial or truncated results using current source and focused tests. An empty result cannot establish safety.
- For renames, prefer a semantic preview and verify references afterward. Before committing, inspect the actual diff and relevant checks. Use `detect_changes` where useful, with the correct worktree and verified PR merge-base.
- Continue from source if the graph is stale or missing. A read-only review does not authorize reindexing or installing tools. For an authorized refresh use the existing runner or installed CLI with `analyze --index-only` to preserve project guidance.
<!-- gitnexus:end -->

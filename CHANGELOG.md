# Changelog

All notable changes to `superset-graphql-facade` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `Chart.wrappedCharts`：依 Superset chart tag `wraps:<chartId>` 巢狀回傳被包覆的圖表；`Dashboard.charts(tab:)` 會排除同一 tab 內被包覆的圖表。
- `Dashboard.filters` / `DashboardFilter`：暴露 dashboard native filter 設定（欄位、型別、預設值、是否多選），`values(limit:)` lazy 查詢可選值（5 分鐘快取）。
- `Dashboard.tabs` 與 `Dashboard.charts(tab:)`：依 position_json 取頁籤與頁籤內圖表。
- `Chart.data(filters:)`：篩選條件注入 query_context 的 `queries[0].filters`（與原條件 AND），不同 filters 各自快取。
- `docs/integration-guide.md`：串接指南（認證、查詢範例、快取、錯誤處理）。
- Phase 3: `chartIntrospection` query（AI Agent 可讀的 description / parameters / exampleQuery）、per API key sliding-window rate limit（`RATE_LIMIT_RPM`，超限 HTTP 429）、`GET /schema` SDL endpoint。
- per-scope 資料認證架構（方案 A — 範圍帳號）：以 `DATA_AUTH_MODE=per-scope` 啟用；chart data 與篩選器可選值查詢走範圍帳號 JWT，Superset RBAC + RLS 在 SQL 層執法；metadata 仍用服務帳號；預設 `service-account` 完全不影響既有行為。⚠️ `X-User-Token` 缺失或驗證失敗時會退回服務帳號查詢（見串接指南）。
- `src/auth/userToken.ts`：解析 `X-User-Token` header 的使用者 IdP token，使用 `jose` 驗簽（設 `USER_JWT_JWKS_URI`）或開發模式僅 decode。
- `ScopeTokenStore`（`src/superset/client.ts`）：per-scope Superset session，各範圍帳號各自獨立 JWT + 自動續期，憑證來自 `SCOPE_CREDENTIALS` env。
- `AppContext.scope`：GraphQL context 加入使用者 scope，傳遞至 chart data resolver。
- 新環境變數：`DATA_AUTH_MODE` / `USER_JWT_JWKS_URI` / `USER_JWT_ISSUER` / `USER_JWT_AUDIENCE` / `USER_JWT_SCOPE_CLAIM` / `SCOPE_CREDENTIALS`。
- Phase 0.0: 子專案目錄與 PLAN.md / PROGRESS.md 持久化計劃
- Phase 0.1: package.json, tsconfig.json, Dockerfile, ESLint/Prettier, Jest 配置
- Phase 0.1: README.md, LICENSE (Apache-2.0), .gitignore, .env.example
- Phase 0.2: docker-compose.yml（facade + redis）、GitHub Actions CI workflow
- Phase 1: GraphQL Yoga server 骨架（`src/index.ts`）、API Key auth、`/health` endpoint
- Phase 1: Superset REST client（JWT 自動續期 + concurrent login guard）
- Phase 1: GraphQL schema（Dashboard / Chart / Column / ChartData）與 resolvers
- Phase 1: JSON / DateTime scalar、pino structured logging、zod env 驗證
- Phase 2: 每請求獨立 CSRF session（`src/superset/csrf.ts`），避免 async-channel 衝突
- Phase 2: chart data polling 流程（`src/superset/polling.ts`）：initial POST → 5s/次最多 90s
- Phase 2: in-memory TTL cache（`src/cache/index.ts`）：query_context 5min、data dedup 1min
- Phase 2: `Chart.data` resolver 接真實 fetchChartData，帶結構化 error code

### Fixed
- `JSON` scalar 的 `parseLiteral` 原本只處理字串 literal，其餘一律回傳 `null`，導致 query 內直接寫 `filters: [{ col: "filter_month", op: "==", val: 9 }]` 時數字 `val` 變成 `null`（與透過 variables 傳入結果不一致）；改用 `valueFromASTUntyped` 支援 Int / Float / Boolean / Null / List / Object literal，字串 literal 維持原本的 `JSON.parse` 行為。新增 `src/schema/scalars.test.ts`。

### Changed
- 重構：將 `SupersetDatasetColumn`、`SupersetDatasetMetric`、`SupersetDatasetDetail` 等重複型別定義合併至 `src/superset/types.ts`，chart.ts 與 introspection.ts 改從共用型別 import
- 新增 `src/resolvers/chart.test.ts` 與 `src/resolvers/introspection.test.ts`，涵蓋 mapColumn/mapMetric/buildDescription/buildParameters 等 pure function 的單元測試
- 新增 docker-compose `test` service（profile: test），可於容器內執行 `docker compose --profile test run --rm test` 跑測試

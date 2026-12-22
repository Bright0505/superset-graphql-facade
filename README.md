# Superset GraphQL Façade

Apache Superset REST API 之上的 GraphQL Façade 層,讓內部前端 / AI agent / 合作夥伴系統可以用 GraphQL 查詢 Superset 既有 dashboard / chart 的數值,而不需要直接處理 Superset 的 JWT + CSRF + cookie + async polling。

> **核心設計原則:Superset 為 source of truth**
> Façade 不重新建模、不取代 Superset。報表開發者照常在 Superset 建 dashboard,Façade 自動暴露為 GraphQL。新增報表 → Façade **不需異動**。

串接指南(認證、查詢範例、錯誤處理):**[docs/integration-guide.md](./docs/integration-guide.md)**
執行進度:**[PROGRESS.md](./PROGRESS.md)**
早期規劃文件(歷史紀錄,現況以本 README 與 PROGRESS.md 為準):[PLAN.md](./PLAN.md)

---

## 架構簡述

```
[前端 / AI Agent / 合作夥伴]
         ↓ GraphQL
[Superset GraphQL Façade]   ← 本子專案
         ↓ JWT + REST
[Apache Superset]
         ↓
[Data Warehouse]
```

技術選型:**Node.js 22 + TypeScript + GraphQL Yoga**(理由見 PLAN.md「為什麼不用 CubeJS / GraphQL Mesh」章節)。

---

## 開發

### 前置需求
- Node.js >= 22
- npm
- 可存取的 Superset 環境(以 `SUPERSET_URL` 指定)

> 快取與 rate limit 皆為單一行程的記憶體實作,**不需要 Redis**。`REDIS_URL` 環境變數保留未使用。

### 啟動
```bash
# 1. 複製環境變數範本
cp .env.example .env
# 編輯 .env,填入 SUPERSET_PASSWORD 等

# 2. 安裝依賴
npm install

# 3. 啟動 dev server(熱重載)
npm run dev
```

啟動後 GraphQL Playground 在 `http://localhost:4000/graphql`(預設,可由 `PORT` 環境變數調整)。
有設定 `API_KEYS` 時,Playground 與 `GET /schema` 也需要 `Authorization: Bearer <api-key>`,瀏覽器直接開會回 401;只有 `/health` 免認證。

### 常用指令
| 指令 | 用途 |
|------|------|
| `npm run dev` | 啟動 dev server(tsx watch) |
| `npm run build` | TypeScript 編譯到 `dist/` |
| `npm start` | 執行 build 後的產物 |
| `npm test` | 執行 Jest 單元測試 |
| `npm run lint` | ESLint 檢查 |
| `npm run format` | Prettier 格式化 |
| `npm run typecheck` | TypeScript 型別檢查(不產出檔案) |

### Docker
```bash
# Build
docker build -t superset-graphql-facade .

# Run
docker run --rm -p 4000:4000 --env-file .env superset-graphql-facade
```

或用子專案內的 docker-compose(compose 內附的 redis service 目前未被程式使用):
```bash
docker compose up
```

### 部署

facade 是無狀態的單一容器,部署時只需:

- 以 `SUPERSET_URL` 指向要包裝的 Superset(dev / production 各自指向對應環境),並提供服務帳號 `SUPERSET_USERNAME` / `SUPERSET_PASSWORD`
- 對外開放容器的 `4000` port(dev / production 相同,可由 `PORT` 調整),前方可再接反向代理
- 依需要設定 `API_KEYS`、`RATE_LIMIT_RPM` 與 per-scope 相關變數(見 [.env.example](./.env.example) 與串接指南)

> **服務帳號看不到 dashboard?**
> Superset 啟用 `DASHBOARD_RBAC` 時,非 Admin 帳號即使有全域 dashboard 讀取權限,沒被列在該 dashboard 的 role 名單內,列表 API 仍會過濾掉(回空清單)。可擇一處理:把服務帳號的 role 加進各 dashboard 的 role 名單,或讓 facade 連到一個關閉 `DASHBOARD_RBAC` 的 Superset 實例(共用同一個 metadata DB 即可看到相同的 dashboard)。

---

## 目錄結構

```
superset-graphql-facade/
├── PLAN.md              ← 早期規劃(歷史文件)
├── PROGRESS.md          ← 執行進度 checklist
├── CHANGELOG.md
├── LICENSE              ← Apache 2.0
├── docs/
│   └── integration-guide.md ← 串接指南
├── package.json
├── tsconfig.json
├── Dockerfile
├── docker-compose.yml
├── eslint.config.mjs
├── .prettierrc.json
├── jest.config.ts
├── .env.example
└── src/                 ← 單元測試與原始碼放在一起(`*.test.ts`)
    ├── index.ts         ← GraphQL Yoga server entry + /health、/schema endpoint
    ├── config.ts        ← zod env 驗證(Superset、API_KEYS、rate limit、per-scope)
    ├── logger.ts        ← pino structured logging
    ├── schema/
    │   ├── typeDefs.ts  ← GraphQL SDL(Dashboard/Tab/Filter/Chart/Column/ChartData/Introspection)
    │   └── scalars.ts   ← JSON / DateTime scalar
    ├── resolvers/
    │   ├── dashboard.ts ← dashboards() / dashboard(id) / tabs / charts(tab) / filters
    │   ├── chart.ts     ← chart(id) / columns / data(filters) / wrappedCharts
    │   ├── introspection.ts ← chartIntrospection(id)
    │   └── index.ts     ← 組合所有 resolvers
    ├── superset/
    │   ├── client.ts    ← JWT 自動續期、concurrent login guard、per-scope 範圍帳號 session
    │   ├── csrf.ts      ← 每請求獨立 CSRF session
    │   ├── polling.ts   ← chart data / filter values 查詢 + async polling(5s/次,最多 90s)
    │   └── types.ts     ← Superset API 共用型別
    ├── auth/
    │   ├── apiKey.ts    ← API Key 解析
    │   ├── rateLimit.ts ← 每個 API key 的 sliding window rate limit
    │   ├── userToken.ts ← per-scope 模式的 X-User-Token 解析與驗簽
    │   └── context.ts   ← GraphQL AppContext
    └── cache/
        └── index.ts     ← in-memory TTL cache
```

---

## GraphQL Query 範例

```graphql
# 列出 dashboard
query {
  dashboards(pageSize: 5) {
    id
    title
    published
  }
}

# 取得 chart 欄位結構
query {
  chart(id: "1141") {
    name
    vizType
    columns { name type isMetric }
  }
}

# 取得 chart 數值（內部自動處理 CSRF + async polling）
query {
  chart(id: "1141") {
    data {
      rowCount
      columnNames
      cached
      rows
    }
  }
}

# 帶篩選條件(與圖表原有條件 AND)
query {
  chart(id: "1141") {
    data(filters: [{ col: "year", op: "==", val: 2024 }]) {
      rowCount
      rows
    }
  }
}

# 強制忽略 Superset 快取重新查詢
query {
  chart(id: "1141") {
    data(force: true) {
      rowCount
      rows
    }
  }
}
```

Dashboard tabs / filters、`wrappedCharts`、`chartIntrospection` 等完整範例見 [串接指南](./docs/integration-guide.md)。

---

## Repository

本專案的獨立 repository:`git@github.com:Bright0505/superset-graphql-facade.git`。
可以 git submodule 的方式掛在 Superset 部署專案內一起維護,CI / 部署 / 版本與 Superset 本體分開。

---

## License

Apache License 2.0 — see [LICENSE](./LICENSE).

# Superset GraphQL Façade — 串接指南

本文件說明如何從外部應用程式（前端、後端服務、AI Agent）串接 Superset GraphQL Façade。

---

## 端點

| 環境 | GraphQL Endpoint |
|------|-----------------|
| GraphQL | `http://<host>:4000/graphql` |
| 健康檢查 | `GET /health`（不需認證） |
| Schema SDL | `GET /schema`（純文字 SDL） |

> 服務監聽的 port 由 `PORT` 環境變數決定（預設 `4000`）。實際對外網址依部署端的反向代理設定為準。
> `API_KEYS` 有設定時，`GET /schema` 與 `GET /graphql`（Playground）同樣需要帶 API Key；只有 `/health` 免認證。

---

## 認證

### 呼叫端認證（伺服器設定 `API_KEYS` 時必要）

伺服器設定了 `API_KEYS` 時，所有請求（`/health` 除外）都需在 HTTP Header 帶入 API Key：

```
Authorization: Bearer <your-api-key>
```

API Key 由管理員在伺服器端 `API_KEYS` 環境變數設定，格式為 `name:key`，例如：

```
API_KEYS=internal-frontend:abcd1234,partner-x:efgh5678
```

缺少或帶錯 API Key 時，facade 直接回 **HTTP 401**（不是 GraphQL error）：

```json
{ "error": "Unauthorized", "hint": "Bearer <api-key> required" }
```

> `API_KEYS` 為空時不驗證 API Key，也不做 rate limit。

### 使用者身分（per-scope 模式）

當伺服器設定 `DATA_AUTH_MODE=per-scope` 時，需額外傳入使用者的 IdP token，
facade 會依此對應到對應的 Superset 範圍帳號，讓 Superset RBAC + RLS 執法。

```
X-User-Token: <idp-access-token>
```

| 伺服器環境變數 | 說明 |
|--------------|------|
| `DATA_AUTH_MODE` | `service-account`（預設，所有人同一帳號）或 `per-scope`（依範圍帳號執法） |
| `USER_JWT_JWKS_URI` | IdP 的 JWKS 端點。設定後才會驗證簽章與 `iss` / `aud`；**未設定時在任何環境（包含 `NODE_ENV=production`）都只 decode、不驗簽**，per-scope 上線前務必設定 |
| `USER_JWT_ISSUER` | JWT `iss` 期望值（可選；僅在設定 `USER_JWT_JWKS_URI` 時檢查） |
| `USER_JWT_AUDIENCE` | JWT `aud` 期望值（可選；僅在設定 `USER_JWT_JWKS_URI` 時檢查） |
| `USER_JWT_SCOPE_CLAIM` | token 中代表範圍的 claim 欄位，預設 `region` |
| `SCOPE_CREDENTIALS` | JSON：`{ "範圍key": "superset-username:password" }`（⚠️ 含密碼，請用 Secret Manager 注入） |

per-scope 模式只影響 **chart data（`Chart.data`）** 與 **篩選器可選值（`DashboardFilter.values`）** 的查詢；
dashboard / chart / dataset 的 metadata 一律使用服務帳號（`SUPERSET_USERNAME`）讀取。

**各種 token 狀況的實際行為：**

| 狀況 | 行為 |
|------|------|
| token 有效，scope claim 對應到 `SCOPE_CREDENTIALS` 的 key | 以該範圍帳號查詢，由 Superset RBAC + RLS 限制資料 |
| token 有效、有 scope claim，但 `SCOPE_CREDENTIALS` 沒有對應 key | 該欄位查詢失敗（錯誤，不回資料） |
| 沒帶 `X-User-Token`、token 空白、缺 scope claim、claim 不是字串、解析或驗簽失敗 | ⚠️ **不回錯誤，改用服務帳號查詢**（僅在 log 記錄 warn） |

> ⚠️ **風險**：上表最後一列會「fail-open」退回服務帳號。服務帳號的資料範圍通常大於範圍帳號，
> 因此在 per-scope 模式下，若前端漏帶或帶錯 token，使用者可能看到超出其範圍的資料。
> 啟用 per-scope 前，請確認呼叫端一定會帶有效 token，或在 facade 前方另外把關。

> **安全注意事項**：`DATA_AUTH_MODE=service-account`（預設）時，`X-User-Token` 即使傳入也不會被解析，不影響現有行為。

### Rate Limit

預設每個 API Key 每分鐘 60 次請求（60 秒 sliding window，計數存在單一 facade 行程的記憶體中）。超過限制會收到 **HTTP 429**：

```json
{ "error": "Too Many Requests", "retryAfterSeconds": 60 }
```

回應 header 另帶 `Retry-After: 60`、`X-RateLimit-Limit`、`X-RateLimit-Remaining`。管理員可透過 `RATE_LIMIT_RPM` 調整，設為 `0` 可停用；`API_KEYS` 為空時也不限流。

---

## 請求格式

標準 GraphQL over HTTP POST：

```http
POST /graphql
Authorization: Bearer abcd1234
Content-Type: application/json

{
  "query": "query { ... }",
  "variables": { ... }
}
```

---

## 查詢一覽

### 1. 列出 Dashboard

```graphql
query {
  dashboards(search: "銷售", page: 0, pageSize: 10) {
    id
    title
    slug
    published
  }
}
```

| 參數 | 類型 | 說明 |
|------|------|------|
| `search` | String | 關鍵字（模糊比對標題） |
| `page` | Int | 頁碼，從 0 開始（預設 0） |
| `pageSize` | Int | 每頁筆數（預設 25） |

---

### 2. 取得單一 Dashboard

```graphql
query {
  dashboard(id: "5") {
    id
    title
    published
  }
}
```

---

### 3. 查詢 Dashboard 的選項卡（Tabs）

```graphql
query {
  dashboard(id: "5") {
    tabs {
      id    # 格式：TAB-xxxxxxxx，傳入 charts(tab:) 時使用
      name  # 選項卡顯示名稱
    }
  }
}
```

---

### 4. 取得 Dashboard 內的圖表清單

**全部圖表：**

```graphql
query {
  dashboard(id: "5") {
    charts {
      id
      name
      vizType
    }
  }
}
```

**只取特定選項卡的圖表：**

```graphql
query {
  dashboard(id: "5") {
    tabs { id name }
    charts(tab: "TAB-xxxxxxxx") {
      id
      name
      vizType
    }
  }
}
```

> `tab` 參數填入 `tabs.id` 的值。未傳入時回傳全部圖表。

---

### 5. 取得圖表欄位結構

```graphql
query {
  chart(id: "1141") {
    name
    vizType
    columns {
      name
      label
      type      # 維度：dataset 欄位的資料庫原始型別（如 VARCHAR、BIGINT，可能為 null）；指標：固定 NUMERIC
      isMetric  # true = 指標, false = 維度
    }
  }
}
```

---

### 6. 取得圖表資料

**基本查詢：**

```graphql
query {
  chart(id: "1141") {
    data {
      rowCount
      columnNames
      rows       # JSON array，每筆為 object
      cached
      cachedAt
    }
  }
}
```

**強制略過 Superset 快取：**

```graphql
query {
  chart(id: "1141") {
    data(force: true) {
      rowCount
      rows
    }
  }
}
```

**加入篩選條件（filters）：**

```graphql
query {
  chart(id: "1141") {
    data(filters: [
      { col: "store_id", op: "==", val: "G001" }
    ]) {
      rowCount
      rows
    }
  }
}
```

**多條件篩選（AND 關係）：**

```graphql
query {
  chart(id: "1141") {
    data(filters: [
      { col: "region",  op: "IN",  val: ["North", "East"] },
      { col: "revenue", op: ">=",  val: 10000 },
      { col: "year",    op: "==",  val: 2024 }
    ]) {
      rowCount
      columnNames
      rows
    }
  }
}
```

**支援的 `op` 運算子：**

| op | 意義 |
|----|------|
| `==` | 等於 |
| `!=` | 不等於 |
| `IN` | 在列表中（val 為陣列） |
| `NOT IN` | 不在列表中（val 為陣列） |
| `>` | 大於 |
| `<` | 小於 |
| `>=` | 大於等於 |
| `<=` | 小於等於 |

> filters 與圖表本身原有的查詢條件為**疊加（AND）**關係，不會取代原有條件。不同 filters 組合各自獨立快取。

---

### 7. 圖表包覆（wrappedCharts）

某些圖表在語意上會「包覆」另一張圖表（例如同一頁籤內的主圖表與其附屬明細圖）。這個對應關係透過
Superset chart 本身的 **Tag** 定義：在「外層」圖表上加一個 `wraps:<被包覆的 chart id>` tag（可加多個
以包覆多張）。加上 tag 後：

- `dashboard.charts(tab: ...)` 的頂層結果不會再包含被包覆的圖表，改由外層圖表的 `wrappedCharts`
  欄位巢狀回傳。**限制**：只有帶 `tab` 參數、且 dashboard 有 position_json 時才會排除；而且排除清單
  只從「同一個 tab 內」圖表的 tag 計算。外層圖表若在另一個 tab，被包覆的圖表仍會出現在本 tab 的頂層。
  不帶 `tab` 時回傳全部圖表，不做排除。
- `wrappedCharts` 是一般的 `Chart` 欄位，可以正常查詢 `data`、`columns` 等子欄位，也可以再往下巢狀
  查詢自己的 `wrappedCharts`（若被包覆的圖表本身也有 `wraps:` tag）。

```graphql
query {
  dashboard(id: "139") {
    charts(tab: "TAB-xxxxxxxx") {
      id
      name
      wrappedCharts {
        id
        name
        data {
          columnNames
          rows
        }
      }
    }
  }
}
```

> 加 tag 的方式：對該 chart 呼叫 `POST /api/v1/tag/2/<chart_id>/`（Superset REST API，`2` 代表
> object type 為 chart），body 為 `{"properties": {"tags": ["wraps:<被包覆的 chart id>"]}}`。也可以在
> Superset UI 的圖表清單頁用「Add tag」批次操作加上同名 tag。

---

### 8. AI Agent 用的圖表 Introspection

```graphql
query {
  chartIntrospection(id: "1141") {
    chartId
    chartName
    vizType
    description    # 自然語言描述，適合作為 LLM tool description
    parameters {
      name
      label
      type
      isMetric
      description
    }
    exampleQuery   # 可直接複製執行的 GraphQL query 字串
  }
}
```

---

### 9. Dashboard 篩選器（filters）

暴露 dashboard 的 native filter 設定，方便呼叫端得知可用的篩選欄位、預設值與可選值，再帶進 `Chart.data(filters:)`。

```graphql
query {
  dashboard(id: "5") {
    filters {
      id            # NATIVE_FILTER-xxxx
      name          # 篩選器顯示名稱
      column        # 目標欄位，可直接當 ChartFilter.col 使用
      type          # filter_select / filter_range / filter_time ...
      defaultValue  # 預設值（defaultDataMask.filterState.value）
      multiple      # 是否可多選
      values(limit: 100)  # 可選值（預設 limit 1000）
    }
  }
}
```

> `values` 為 lazy 欄位：只有查詢此欄位時才會向 Superset 查 distinct 值，結果快取 5 分鐘。
> 篩選器沒有目標欄位或 dataset 時回傳空陣列。per-scope 模式下 `values` 會以範圍帳號查詢。

---

## 常見串接流程

### 流程 A：顯示指定 Dashboard 的所有圖表資料

```graphql
# Step 1：取得 dashboard 資訊與選項卡
query {
  dashboard(id: "5") {
    title
    tabs { id name }
  }
}

# Step 2：依選項卡取得圖表清單
query {
  dashboard(id: "5") {
    charts(tab: "TAB-xxxxxxxx") {
      id
      name
      vizType
    }
  }
}

# Step 3：取得各圖表的資料（可帶 filters）
query {
  chart(id: "1141") {
    data {
      columnNames
      rows
    }
  }
}
```

### 流程 B：搜尋 Dashboard 並一次查詢（合併請求）

```graphql
query DashboardWithData {
  dashboard(id: "5") {
    title
    tabs { id name }
    charts(tab: "TAB-xxxxxxxx") {
      id
      name
      data(filters: [{ col: "year", op: "==", val: 2024 }]) {
        rowCount
        columnNames
        rows
        cached
      }
    }
  }
}
```

---

## 程式碼範例

### JavaScript / TypeScript（fetch）

```typescript
const ENDPOINT = 'http://localhost:4000/graphql';
const API_KEY = 'abcd1234';

async function queryGraphQL<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({ query, variables }),
  });
  // 401（API Key 錯誤）/ 429（超過 rate limit）是 HTTP 層錯誤，body 不是 GraphQL 格式
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const json = await res.json();
  if (json.errors) throw new Error(json.errors[0].message);
  return json.data as T;
}

// 取得圖表資料
const data = await queryGraphQL(`
  query {
    chart(id: "1141") {
      data(filters: [{ col: "store_id", op: "==", val: "G001" }]) {
        rowCount
        rows
      }
    }
  }
`);
```

### Python（requests）

```python
import requests

ENDPOINT = "http://localhost:4000/graphql"
API_KEY = "abcd1234"

def query_graphql(query: str, variables: dict = None):
    res = requests.post(
        ENDPOINT,
        json={"query": query, "variables": variables or {}},
        headers={"Authorization": f"Bearer {API_KEY}"},
    )
    res.raise_for_status()  # 401 / 429 為 HTTP 層錯誤，在此拋出
    data = res.json()
    if "errors" in data:
        raise RuntimeError(data["errors"][0]["message"])
    return data["data"]

# 取得圖表資料
result = query_graphql("""
  query {
    chart(id: "1141") {
      data(filters: [{ col: "store_id", op: "==", val: "G001" }]) {
        rowCount
        rows
      }
    }
  }
""")
```

---

## 快取行為

| 資料類型 | TTL |
|---------|-----|
| Dashboard 詳情（position_json / json_metadata：tabs、charts(tab:)、filters 共用）| 5 分鐘 |
| Chart query_context | 5 分鐘 |
| Chart tags（`wrappedCharts` 判斷用）| 5 分鐘 |
| Chart data（無 filter）| 1 分鐘 |
| Chart data（有 filter）| 1 分鐘（按 filter 內容獨立快取） |
| Chart introspection | 5 分鐘 |
| 篩選器可選值（`DashboardFilter.values`）| 5 分鐘 |

以上皆為單一 facade 行程的記憶體快取（重啟即清空，多副本之間不共用）；per-scope 模式下 key 含範圍，不同範圍不共用。
使用 `force: true` 可略過 Façade 的 dedup cache，強制重新向 Superset 查詢。

---

## 錯誤處理

錯誤分成兩層，呼叫端需要分別處理。

### HTTP 層錯誤（請求被 facade 直接擋下）

回應不是 GraphQL 格式，body 為純 JSON：

| HTTP 狀態 | body | 原因 |
|-----------|------|------|
| `401` | `{"error":"Unauthorized","hint":"Bearer <api-key> required"}` | 伺服器設定了 `API_KEYS`，但 Authorization header 缺失或 API Key 無效 |
| `429` | `{"error":"Too Many Requests","retryAfterSeconds":60}` | 超過每分鐘請求上限 |

### GraphQL 錯誤（HTTP 200，`errors` 陣列）

```json
{
  "errors": [
    {
      "message": "錯誤描述",
      "extensions": { "code": "ERROR_CODE" }
    }
  ]
}
```

| `extensions.code` | 原因 |
|-------------------|------|
| `CHART_NO_QUERY_CONTEXT` | 該圖表在 Superset 尚未儲存 query_context |
| `TIMEOUT` | Superset async 查詢逾時（> 90 秒） |
| `SUPERSET_ERROR` | chart data 查詢（`/api/v1/chart/data`）時 Superset 回傳 HTTP 錯誤，`extensions.httpStatus` 帶原始狀態碼 |

其他錯誤（例如 metadata 類 REST 呼叫失敗、Superset 登入失敗、per-scope 找不到範圍憑證）沒有 `extensions.code`，
且依 GraphQL Yoga 預設的錯誤遮罩，`message` 會是通用的 `Unexpected error.`，詳細原因只記在 facade log。

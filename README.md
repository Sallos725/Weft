<div align="center">
  <img src="apps/web/public/favicon.svg" width="76" height="76" alt="Weft — Plain Weave Logo" />
  <h1>Weft</h1>
  <p>
    <strong>Weave scattered repos, papers, articles, videos, and notes into one living AI knowledge graph.</strong>
  </p>
  <p>
    흩어진 GitHub 레포지토리 · 학술 논문(DOI/arXiv/PDF/BibTeX) · 기술 아티클 · 유튜브 · 메모를<br/>
    <strong>3채널 벡터 검색 · 인터랙티브 클러스터 그래프 · 원격 MCP · PWA</strong>로 엮어내는 셀프호스팅 개인 지식 아카이브
  </p>

  <p>
    <a href="https://github.com/Sallos725/Weft/actions/workflows/ci.yml"><img src="https://github.com/Sallos725/Weft/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-111115?style=flat-square" alt="License: AGPL-3.0" /></a>
    <img src="https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/PostgreSQL_16-pgvector_+_pg__trgm-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 16 + pgvector" />
    <img src="https://img.shields.io/badge/MCP-Streamable_HTTP-111115?style=flat-square" alt="MCP Streamable HTTP" />
    <img src="https://img.shields.io/badge/React_19-React_Flow_Graph-141418?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19 + React Flow" />
    <img src="https://img.shields.io/badge/PWA-Installable_+_Share_Target-10B981?style=flat-square" alt="PWA Ready" />
    <img src="https://img.shields.io/badge/Docker-Self--Hosted-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker Compose" />
  </p>

  <p>
    <a href="#why-weft">Why Weft</a> ·
    <a href="#key-features">Key Features</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#remote-mcp-integration">Remote MCP</a> ·
    <a href="#provider-matrix">Providers</a> ·
    <a href="#architecture-decision-records">ADRs</a>
  </p>
</div>

---

## Why Weft

> **Weft (씨실)** — 세로로 흩어져 있던 날실(레포, 논문, 아티클, 메모)을 가로질러 하나의 직물로 엮어내는 실.

GitHub Star, Zotero PDF, 브라우저 북마크, 유튜브 강의, 그리고 작업 중 적어둔 메모는 늘 제각각 흩어져 쌓입니다. 정작 *"예전에 봐둔 그 툴이랑 이 논문을 이어 붙이면 파이프라인이 될 것 같은데?"* 싶을 때면 이름조차 떠오르지 않습니다.

**Weft**는 단순 북마크 관리자가 아닙니다. 모든 지식 조각에 대해 네 가지를 함께 구조화합니다.

1. **What it is** — 원본 README, 논문 초록/PDF 본문, 아티클 스냅샷 영구 보존
2. **What I/O it speaks** — `single-anime-image → layered-psd → live2d-cmo3` 같은 입출력 시그니처
3. **Why it caught your eye** — *"왜 저장했는지"*, *"어디에 써먹을지"*에 대한 개인 맥락 메모
4. **How everything connects** — `feeds_into`, `implements`, `explains`, `extends`, `similar_to` 등 타입이 있는 관계 그래프

저장한 지식은 **웹/PWA 인터랙티브 클러스터 그래프**에서 직접 탐색할 수도 있고, **원격 MCP(`/mcp`)**를 통해 Claude · Cursor · Antigravity 같은 AI 에이전트가 내 기억처럼 직접 검색·연결·조합할 수도 있습니다.

---

## Key Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Unified 6-Kind Smart Ingestion</h3>
      GitHub 레포, 학술 논문(DOI · Crossref · OpenAlex · arXiv · OpenReview · Semantic Scholar · HF Papers), 웹 아티클(Readability + Reader Fallback), YouTube, 북마크, URL 없는 자유 메모까지 자동 판별해 스냅샷으로 보존합니다.
    </td>
    <td width="50%" valign="top">
      <h3>Academic Papers, BibTeX & Local PDF</h3>
      Zotero처럼 <code>.bib</code> 일괄 임포트·원클릭 BibTeX 복사, 드래그 앤 드롭 PDF 업로드를 지원합니다. <code>unpdf</code>로 전문 텍스트를 추출해 벡터 인덱싱하고 원본 PDF는 Docker 볼륨에 영구 보관합니다.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>3-Channel Vector + Hybrid RRF + Rerank</h3>
      <code>fact</code>(객관 스펙) · <code>context</code>(개인 메모/의도) · <code>io</code>(입출력 포맷) 3채널 HNSW 벡터와 <code>pg_trgm</code> 키워드 검색을 RRF로 융합한 뒤 Cross-Encoder Reranker로 한/영 교차 정밀 정렬합니다.
    </td>
    <td width="50%" valign="top">
      <h3>Interactive Clustered Knowledge Graph</h3>
      Weighted Label Propagation으로 커뮤니티 클러스터를 자동 탐지하고, 탄성 물리 기반 드래그 · 클러스터 영역(Halo) · 1-hop 이웃 집중 · 파이프라인 계층 뷰 · Recursive CTE 기반 다단계 파이프라인 추천을 제공합니다.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Remote Streamable HTTP MCP (<code>/mcp</code>)</h3>
      Stateful <code>mcp-session-id</code> + 영구 <code>GET /mcp</code> SSE + Stateless 폴백을 모두 지원하는 표준 MCP 서버를 내장합니다. 9개 Tool과 <code>archive://index</code> 리소스로 어떤 AI 클라이언트든 즉시 연결됩니다.
    </td>
    <td width="50%" valign="top">
      <h3>Optional Background LLM & Settings Studio</h3>
      MCP 클라이언트 AI가 정리하는 무비용 모드와, 링크만 던져도 백그라운드 큐가 요약·I/O·태그·관계를 자동 추출하는 모드를 모두 지원합니다. 웹 Settings Studio에서 재시작 없이 프로바이더 교체·라이브 테스트·재인덱싱이 가능합니다.
    </td>
  </tr>
</table>

### Supported Content Types

| Kind | Identifier / Input | Auto-Extracted Data |
|---|---|---|
| `github_repo` | GitHub URL or `owner/repo` | Stars, language, license, topics, README excerpt, root file tree, package manifests, latest release |
| `paper` | DOI (`10.xxxx/...`), arXiv, OpenReview, Semantic Scholar, HF Papers, `.bib`, `.pdf` | Authors, year, venue, abstract, citation count, PDF text snapshot (`unpdf`), stored local PDF, BibTeX |
| `article` | Blog, docs, news URL | Clean Markdown/text snapshot via `@mozilla/readability` + `linkedom` (+ optional `WEB_READER_FALLBACK_URL` for JS-heavy SPA) |
| `video` | YouTube URL | oEmbed title, channel, thumbnail (+ optional Reader fallback) |
| `bookmark` | Any web URL | Metadata, site name, description, archived snapshot |
| `note` | Free-form text (no URL) | Ideas, troubleshooting logs, architecture notes, prompt snippets |

---

## Architecture

```mermaid
flowchart LR
    subgraph Clients["Clients & Capture Surfaces"]
        AI["AI Agents\n(Claude / Cursor / Antigravity)"]
        Quick["Bookmarklet · PWA Share Target\nMobile Shortcuts"]
        Web["Web Dashboard PWA\n(Obsidian Dark / Paper Ivory)"]
    end

    subgraph Server["apps/server — Hono + Node 22"]
        MCP["/mcp\nStreamable HTTP + SSE"]
        API["/api/*\nREST · PDF · BibTeX"]
        Static["Static PWA\n(apps/web/dist)"]
    end

    subgraph Core["packages/core — @weft/core"]
        Ingest["Smart Ingestor Router\n(GitHub · DOI · arXiv · Web · PDF)"]
        Search["3-Channel Hybrid RRF\n+ Cross-Encoder Rerank"]
        LLM["Background LLM Queue\n(Optional Auto-Enrich)"]
        Graph["Graph & Pipeline Engine\n(Recursive CTE + I/O Match)"]
    end

    subgraph Storage["Data & Local/Cloud AI"]
        PG[("PostgreSQL 16\npgvector HNSW + pg_trgm")]
        Vol[("weft_files\nPDF Archive Volume")]
        Providers["Pluggable AI Providers\n(Gemini / OpenAI / Voyage / Jina /\nCohere / Ollama / TEI / Custom)"]
    end

    AI -->|Streamable HTTP| MCP
    Quick -->|POST /api/items/inbox| API
    Web -->|HTTPS| Static
    Web -->|REST| API
    MCP --> Core
    API --> Core
    Search --> PG
    Graph --> PG
    Ingest --> Vol
    Search -.-> Providers
    LLM -.-> Providers
```

### Dual-Mode Ingestion Flow

- **Mode 1 — Client-Delegated 2-Step MCP (Zero Server LLM Cost)**: AI 클라이언트가 `inspect_url`로 스냅샷과 기존 관련 후보를 받아 스스로 분석한 뒤 `save_item`으로 구조화 저장합니다.
- **Mode 2 — Zero-Friction Inbox + Optional Background LLM**: Bookmarklet, Chrome/모바일 PWA 공유, Quick Capture로 링크나 PDF만 던져두면 즉시 `inbox`에 저장되고, 설정된 백그라운드 LLM(예: Gemini, OpenAI, Ollama, OpenRouter)이 비동기로 요약·I/O·태그·연결 후보를 채워줍니다.

> 상세 설계는 [docs/architecture.md](docs/architecture.md)에서 확인할 수 있습니다.

---

## Quick Start

### 1. Docker Compose (Recommended)

```bash
git clone https://github.com/Sallos725/Weft.git
cd Weft
cp .env.example .env
# .env에서 API_TOKEN 및 원하는 Embedding/Rerank 키를 입력하거나,
# 서버 실행 후 웹 UI Settings Studio에서 직접 설정할 수 있습니다.
docker compose up -d --build
```

실행 후 바로 사용할 수 있습니다:
- **Web Dashboard & PWA**: `http://localhost:3456` *(Chrome 주소창의 앱 설치 버튼으로 데스크톱/모바일 PWA 설치 가능)*
- **Remote MCP Endpoint**: `http://localhost:3456/mcp`
- **Health Check**: `http://localhost:3456/api/health`

### 2. 100% Local AI Stack (Zero External API Keys)

외부 API 키 없이 로컬 Ollama(`bge-m3`) + HuggingFace TEI(`bge-reranker-v2-m3`) 조합으로 완전 오프라인 구동할 수 있습니다.

```bash
# .env에서 EMBEDDING_PROVIDER=ollama, RERANKER_PROVIDER=tei 설정 후:
docker compose --profile local-ai up -d --build
docker exec weft-ollama ollama pull bge-m3
```

> 이미 호스트 머신에서 Ollama를 실행 중이라면 `host.docker.internal:11434`가 Docker Compose에 기본 매핑되어 있어 Settings Studio에서 바로 연결할 수 있습니다.

### 3. Local Development

```bash
pnpm install
docker compose up -d postgres
cp .env.example .env

pnpm dev:server   # Backend (Hono MCP + REST API on :3456)
pnpm dev:web      # Frontend (Vite HMR dev server on :5173)
```

```bash
pnpm build        # Build @weft/core -> @weft/server -> @weft/web
pnpm typecheck    # Workspace-wide TypeScript check
pnpm test         # Run Vitest suites (core + server)
```

---

## Remote MCP Integration

Claude Desktop, Cursor, Antigravity 등 Streamable HTTP를 지원하는 MCP 클라이언트에 아래와 같이 연결합니다.

```json
{
  "mcpServers": {
    "weft": {
      "url": "http://localhost:3456/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_API_TOKEN"
      }
    }
  }
}
```

*(로컬 개발 환경에서 `API_TOKEN`을 비워두었다면 `headers` 블록을 생략할 수 있습니다. 외부 도메인/리버스 프록시 노출 시에는 반드시 강력한 `API_TOKEN`을 설정하세요.)*

### MCP Tools & Resources

| Tool / Resource | Purpose |
|---|---|
| `inspect_url` | URL · DOI · arXiv · GitHub 슬러그 자동 수집 + 기존 아카이브 내 관련 후보 반환 (2-Step 1단계) |
| `save_item` | 요약 · I/O 시그니처 · 관심 이유 · 연동 아이디어 · 하이라이트 · 태그 · 관계 엣지 저장 및 3채널 임베딩 |
| `import_bibtex` | `.bib` BibTeX 문자열을 파싱해 다수의 논문을 일괄 저장 및 인덱싱 |
| `update_item` | 기존 아이템의 메모 · 상태 · 태그 · 관계 갱신 및 원본 메타/본문 재수집 |
| `list_inbox` | Bookmarklet · PWA Share Target · 웹 UI로 빠르게 넣어둔 `inbox` 아이템 목록 조회 |
| `search_items` | 한/영 하이브리드 검색(`pg_trgm` + `fact`/`context` 벡터 + RRF) + Cross-Encoder Rerank |
| `get_item_detail` | 아이템 전체 상세(아카이브 본문 스냅샷 포함) + Incoming/Outgoing 관계 엣지 조회 |
| `find_related_items` | 명시적 그래프 엣지 + 시맨틱 유사 + I/O 기반 다음 단계 파이프라인 후보 탐색 |
| `suggest_pipeline` | 목표 또는 출발 아이템 기준 다단계 파이프라인 조합 추천 (Recursive CTE + I/O 교차 매칭) |
| `archive://index` | *(Resource)* 전체 아카이브 요약 인덱스 스냅샷 |

### Typed Relation Ontology

| Category | Relation Types |
|---|---|
| **Pipeline & Composition** | `feeds_into` · `uses` · `wraps` · `extends` |
| **Knowledge & Research** | `implements` · `explains` · `reviews` · `cites` |
| **Comparison & Discovery** | `similar_to` · `alternative_to` · `related_to` |

---

## Provider Matrix

모든 프로바이더는 `.env` 또는 웹 UI **Settings Studio**에서 런타임 핫스왑, 라이브 연결 테스트, 원클릭 전체 재인덱싱이 가능합니다.

| Role | Supported Providers | Default / Recommended Models |
|---|---|---|
| **Embedding** | `gemini` · `openai` · `voyage` · `jina` · `ollama` · `custom` · `mock` | `gemini-embedding-001`, `text-embedding-3-small`, `voyage-3.5` / `voyage-4-lite`, `jina-embeddings-v3`, `bge-m3` |
| **Reranker** | `jina` · `voyage` · `cohere` · `tei` · `custom` · `none` | `jina-reranker-v2-base-multilingual`, `rerank-2.5`, `rerank-v3.5`, `BAAI/bge-reranker-v2-m3` |
| **Background LLM** *(Optional)* | `none` · `gemini` · `openai` · `ollama` · `custom` | `gemini-2.5-flash`, `gpt-4.1-mini`, `qwen3:8b`, OpenRouter / OpenAI-compatible endpoints |

---

## Project Structure

```text
Weft/
├── packages/core/             # @weft/core — DB schema/migrations, ingestors, BibTeX/PDF,
│   └── src/                   #   3-channel embeddings, RRF+rerank, LLM queue, graph CTE
├── apps/server/               # @weft/server — Hono HTTP server, Streamable HTTP /mcp,
│   └── src/                   #   REST API, PDF storage/serving, static PWA hosting
├── apps/web/                  # @weft/web — React 19 + Vite + React Flow clustered graph,
│   ├── public/                #   Plain Weave SVG logo, PWA manifest, Service Worker, icons
│   └── src/                   #   Archive, GraphView, PipelineView, Settings Studio, Drawer
├── docs/
│   ├── architecture.md        # Detailed system architecture & ER diagram
│   └── adr/                   # Architecture Decision Records (0001–0008)
├── docker-compose.yml         # PostgreSQL 16 (pgvector) + Weft App + optional local-ai profile
└── Dockerfile                 # Multi-stage Node 22 + pnpm production image
```

---

## Architecture Decision Records

| ADR | Decision |
|---|---|
| [ADR-0001](docs/adr/0001-client-delegated-ingestion.md) | Client-Delegated 2-Step Ingestion via MCP |
| [ADR-0002](docs/adr/0002-postgres-pgvector-single-db.md) | PostgreSQL + `pgvector` + `pg_trgm` Single Datastore |
| [ADR-0003](docs/adr/0003-three-channel-embedding-and-pluggable-rerank.md) | Three-Channel Embeddings & Pluggable Hybrid RRF / Rerank |
| [ADR-0004](docs/adr/0004-remote-mcp-streamable-http.md) | Remote MCP via Streamable HTTP |
| [ADR-0005](docs/adr/0005-unified-knowledge-archive.md) | Unified Personal Knowledge Archive (6 Content Kinds) |
| [ADR-0006](docs/adr/0006-runtime-settings-and-custom-endpoints.md) | Runtime Settings Studio, Custom Endpoints & Live Hot-Swap |
| [ADR-0007](docs/adr/0007-academic-papers-bibtex-and-pdf-archive.md) | Academic Paper Ingestion, BibTeX & Local PDF Archive |
| [ADR-0008](docs/adr/0008-optional-background-llm-enrichment.md) | Optional Background LLM Auto-Enrichment Queue |

---

<details>
<summary><strong>REST API Overview</strong> (click to expand)</summary>

| Method & Path | Description |
|---|---|
| `GET /api/health` | Service status & active Embedding / Reranker / LLM providers |
| `GET /api/items` · `POST /api/items` | List/filter archive items or create structured item |
| `GET /api/items/:id` · `PATCH` · `DELETE` | Read, update, or delete an item |
| `POST /api/items/inbox` | Zero-friction URL capture (+ auto-enqueues LLM enrichment if enabled) |
| `POST /api/items/:id/enrich` · `POST /api/items/inbox/enrich` | Trigger single or batch background LLM enrichment |
| `POST /api/items/bibtex` · `GET /api/items/:id/bibtex` | Bulk BibTeX import & single-item BibTeX export |
| `POST /api/items/pdf` · `GET /api/files/:fileId` | Upload PDF (extract text + persist file) & serve archived PDF |
| `POST /api/search` | Hybrid RRF + Cross-Encoder Rerank search |
| `GET /api/graph` · `POST /api/relations` · `DELETE /api/relations/:id` | Knowledge graph data & relation edge management |
| `POST /api/pipeline/suggest` | Multi-hop pipeline composition suggestions |
| `GET /api/settings` · `PATCH /api/settings` | Read (masked) & hot-swap runtime provider settings |
| `POST /api/settings/test-{embedding,rerank,llm}` · `POST /api/settings/reindex` | Live provider diagnostics & full 3-channel vector re-indexing |

</details>

<details>
<summary><strong>Environment Variables Reference</strong> (see <code>.env.example</code>)</summary>

| Variable | Default | Description |
|---|---|---|
| `PORT` / `HOST` | `3456` / `0.0.0.0` | HTTP server bind port & host |
| `API_TOKEN` | *(empty)* | Bearer token for `/mcp` & `/api/*` authentication |
| `DATABASE_URL` | `postgres://weft:...@localhost:5432/weft` | PostgreSQL 16 connection URL (`pgvector` + `pg_trgm`) |
| `GITHUB_TOKEN` | *(empty)* | Optional GitHub PAT (5,000 req/hr & private repos) |
| `WEB_READER_FALLBACK_URL` | *(empty)* | Optional Reader proxy (e.g. `https://r.jina.ai/`) for SPA pages |
| `EMBEDDING_PROVIDER` / `EMBEDDING_DIMENSIONS` | `gemini` / `1024` | `gemini`, `openai`, `voyage`, `jina`, `ollama`, `custom`, `mock` |
| `RERANKER_PROVIDER` | `jina` | `jina`, `voyage`, `cohere`, `tei`, `custom`, `none` |
| `LLM_PROVIDER` / `AUTO_ENRICH_ON_INBOX` | `none` / `true` | Optional background LLM (`gemini`, `openai`, `ollama`, `custom`, `none`) |

</details>

---

## Contributing, Security & License

- **Contributing**: See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, testing, and ADR conventions.
- **Security**: See [SECURITY.md](SECURITY.md) for vulnerability reporting and self-hosting hardening (`API_TOKEN` + TLS).
- **License**: Distributed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE).

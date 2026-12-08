# Weft — Unified Personal Knowledge Archive Architecture

> GitHub 레포지토리, 학술 논문(DOI · arXiv · OpenReview · Semantic Scholar · HF Papers · BibTeX · PDF), 기술 아티클, 유튜브 영상, 일반 북마크, 자유 메모를 하나의 지식 그래프로 통합 저장하고, **3채널 임베딩 + 한/영 Hybrid RRF/Rerank + 선택적 백그라운드 LLM + 원격 MCP + 인터랙티브 클러스터 그래프 PWA**로 꺼내 쓰는 셀프호스팅 시스템.

---

## 1. High-Level Architecture

```mermaid
flowchart LR
    subgraph Clients["Zero-Friction Capture & Clients"]
        AI["AI Agents\n(Claude / Cursor / Antigravity)"]
        BM["Bookmarklet · PWA Share Target\n& Mobile Shortcuts"]
        Browser["Web Dashboard PWA\n(Archive · Cluster Graph · Pipeline · Settings)"]
    end

    subgraph App["apps/server (Node.js 22 + TypeScript + Hono)"]
        MCP["/mcp\nStreamable HTTP MCP\n(Stateful Session + SSE + Stateless)"]
        API["/api/*\nREST API + PDF/BibTeX"]
        Static["Static PWA Bundle\n(apps/web dist)"]
    end

    subgraph Core["packages/core (@weft/core)"]
        Ingest["Smart URL & Academic Ingestor\n(GitHub · DOI · arXiv · OpenReview · S2 · HF · YouTube · Readability · PDF/BibTeX)"]
        Enrich["Optional Background LLM Queue\n(Concurrency 2 · Auto-Enrich)"]
        Ret["3-Channel Hybrid Retrieval + RRF\n+ Cross-Encoder Rerank"]
        Graph["Relation Graph Service\n(Recursive CTE + I/O Cross-Match)"]
        Settings["Runtime Settings Studio\n(Hot-Swap Providers & Reindex)"]
    end

    subgraph Infra["Docker Compose"]
        PG[("PostgreSQL 16\npgvector (HNSW) + pg_trgm")]
        Files[("weft_files Volume\nLocal PDF Archive")]
        LocalAI["Optional Local AI Stack\n(Ollama / HuggingFace TEI)"]
    end

    AI -->|Streamable HTTP| MCP
    BM -->|POST /api/items/inbox| API
    Browser -->|HTTPS| Static
    Browser -->|JSON / Multipart| API

    MCP --> Core
    API --> Core

    Ingest -->|HTTPS| External["GitHub / Crossref / OpenAlex / arXiv / Web / Reader Fallback"]
    Ret --> PG
    Graph --> PG
    Settings --> PG
    Core --> Files
    Enrich -.->|API or Local| LocalAI
    Ret -.->|API or Local| LocalAI
```

---

## 2. Dual-Mode Ingestion Workflows

Weft supports both **zero-server-LLM client-delegated ingestion** (via MCP) and **zero-friction link/PDF drop** with optional server-side background LLM enrichment.

```mermaid
sequenceDiagram
    actor User
    participant AI as MCP Client AI
    participant Server as Weft Server (/mcp & /api)
    participant Ingest as Smart Ingestor Router
    participant Queue as Background LLM Queue
    participant DB as PostgreSQL (pgvector)

    rect rgb(30, 41, 59)
    Note over User,DB: Path A — Client-Delegated 2-Step MCP Ingestion (Zero Server LLM Cost)
    User->>AI: "이 레포/논문 기억해둬. 기존 프로젝트랑 이어져"
    AI->>Server: inspect_url(url)
    Server->>Ingest: Route by URL / DOI / arXiv / GitHub / Web
    Ingest-->>Server: Normalized snapshot + metadata
    Server->>DB: Hybrid search for existing related candidates
    DB-->>Server: Candidate items
    Server-->>AI: Snapshot + existing candidates
    AI->>Server: save_item(summary, inputs/outputs, tags, relations)
    Server->>DB: Upsert item + 3-channel embeddings + graph edges
    end

    rect rgb(24, 38, 32)
    Note over User,DB: Path B — Zero-Friction Capture + Optional Background LLM
    User->>Server: Drop URL / PDF / Share Target -> POST /api/items/inbox
    Server->>Ingest: Scrape metadata + snapshot (+ unpdf text extraction)
    Server->>DB: Save immediately as status=inbox
    Server-->>User: Instant response (non-blocking)
    Server->>Queue: Enqueue enrichment job (if LLM_PROVIDER != none)
    Queue->>DB: Fetch candidate neighbors & synthesize summary/IO/tags/relations
    Queue->>DB: Update item + re-embed 3 channels
    end
```

---

## 3. Data Model (ER Diagram)

```mermaid
erDiagram
    ITEMS {
        uuid id PK
        text canonical_key UK "github:owner/repo | doi:... | arxiv:... | pdf:... | url | note:uuid"
        text kind "github_repo|paper|article|video|bookmark|note"
        text title
        text url "nullable for notes/pdfs"
        text description
        text content_snapshot "README / abstract / cleaned article / extracted PDF text"
        jsonb metadata "stars, language, authors, venue, doi, bibtex, pdfFileId..."
        text status "inbox|watching|tried|integrated|archived"
        text summary
        jsonb key_features
        jsonb tech_stack
        text[] inputs "e.g. single-anime-image, layered-psd"
        text[] outputs "e.g. layered-psd, live2d-cmo3"
        jsonb requirements
        text why_interesting
        text integration_ideas
        text notes
        jsonb highlights
        vector fact_embedding
        vector context_embedding
        vector io_embedding
        timestamp created_at
        timestamp updated_at
    }

    TAGS {
        uuid id PK
        text name UK
        text category
    }

    ITEM_TAGS {
        uuid item_id FK
        uuid tag_id FK
    }

    ITEM_RELATIONS {
        uuid id PK
        uuid source_item_id FK
        uuid target_item_id FK
        text relation_type "feeds_into|similar_to|alternative_to|extends|wraps|uses|implements|explains|reviews|cites|related_to"
        text reason
        real confidence
        text created_by "ai|user"
        timestamp created_at
    }

    APP_SETTINGS {
        text key PK "runtime"
        jsonb value "live embedding/rerank/llm/reader/github config"
        timestamp updated_at
    }

    ITEMS ||--o{ ITEM_TAGS : has
    TAGS ||--o{ ITEM_TAGS : labels
    ITEMS ||--o{ ITEM_RELATIONS : source
    ITEMS ||--o{ ITEM_RELATIONS : target
```

---

## 4. Hybrid Retrieval, Rerank & Pipeline Matching

- **3-Channel Embeddings**:
  - `fact_embedding`: Objective title, description, features, tech stack, and content snapshot.
  - `context_embedding`: Personal notes, `why_interesting`, `integration_ideas`, highlights, and tags (supports cross-lingual Korean ↔ English recall).
  - `io_embedding`: Semantic input/output signatures (`inputs` / `outputs`) for composable tool chaining.
- **2-Stage Retrieval**: `pg_trgm` Lexical + `fact_embedding` + `context_embedding` → **Reciprocal Rank Fusion (RRF)** → **Pluggable Cross-Encoder Reranker** (`jina` / `voyage` / `cohere` / `tei` / `custom` / `none`).
- **Graph Clustering & Pipeline Matching**:
  - **Client Graph View**: Weighted Label Propagation community detection, dynamic cluster halos, memoized React Flow nodes with elastic force-directed dragging, and 1-hop neighborhood isolation.
  - **Pipeline Discovery**: PostgreSQL `WITH RECURSIVE` CTE walks `feeds_into` / `extends` / `wraps` / `uses` multi-hop chains and pairs `outputs` ↔ `inputs` to suggest implicit composable steps.

---

## 5. Remote MCP Tool Specification (`/mcp`)

The `/mcp` endpoint implements MCP **Streamable HTTP** with stateful `mcp-session-id` session tracking, persistent `GET /mcp` SSE streams, `DELETE /mcp` cleanup, and stateless single-request fallback, plus the `archive://index` resource.

| Tool | 설명 |
|---|---|
| `inspect_url` | URL/DOI/arXiv/GitHub 슬러그 타입 자동 판별 수집 + 기존 DB 관련 후보 반환 |
| `save_item` | URL 기반 아이템 또는 자유 메모(`note`)를 구조화 데이터·I/O·메모·하이라이트·태그·관계와 함께 저장/인덱싱 |
| `import_bibtex` | BibTeX(`.bib`) 문자열을 파싱해 논문 아이템으로 일괄 저장 및 3채널 인덱싱 |
| `update_item` | 기존 아이템의 메모·상태·태그·관계 수정 또는 원본 메타/본문 재수집 |
| `list_inbox` | Bookmarklet·PWA 공유·웹 UI로 빠르게 던져둔 미정리(`inbox`) 아이템 목록 조회 |
| `search_items` | 한/영 하이브리드 검색 + Rerank (`kind`/`status`/`tags` 필터 지원) |
| `get_item_detail` | 아이템 전체 상세(아카이브 본문 스냅샷 포함) + 연결된 incoming/outgoing 관계 엣지 조회 |
| `find_related_items` | 명시적 관계 + 시맨틱 유사 + I/O 기반 다음 단계 파이프라인 후보 탐색 |
| `suggest_pipeline` | 목표 또는 시작 아이템 기준으로 다단계 조합 파이프라인 및 잠재 I/O 연결 추천 |

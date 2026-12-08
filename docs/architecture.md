# Repo Subscriber — Unified Personal Knowledge Archive Architecture

> GitHub 레포지토리뿐 아니라 **논문(arXiv), 기술 블로그/아티클, 유튜브 영상, 일반 북마크, 자유 메모**까지 하나의 지식 그래프("개인용 아카식 레코드")로 통합해 저장하고, **3채널 임베딩 + 한/영 Hybrid/Rerank + 원격 MCP + 관계 그래프 웹 UI**로 꺼내 쓰는 셀프호스팅 시스템.

---

## 1. High-Level Architecture

```mermaid
flowchart LR
    subgraph Clients["Zero-Friction Capture & Clients"]
        AI["AI Agents\n(Claude / Cursor / Antigravity)"]
        BM["Browser Bookmarklet\n& Mobile Shortcuts"]
        Browser["Web Dashboard\n(Cards · Graph · Pipeline)"]
    end

    subgraph App["apps/server (Node.js + TypeScript + Hono)"]
        MCP["/mcp\nStreamable HTTP MCP\n(Bearer Auth)"]
        API["/api/*\nREST API"]
        Static["Static Web UI\n(apps/web dist)"]
    end

    subgraph Core["packages/core"]
        Ingest["Smart URL Ingestor Router\n(GitHub · arXiv · YouTube · Readability + Reader Fallback)"]
        Ret["Hybrid Retrieval + RRF\n+ Pipeline Cross-Match"]
        Emb["EmbeddingProvider\n(Gemini / OpenAI / Ollama)"]
        Rrk["RerankerProvider\n(Jina / Cohere / TEI / Noop)"]
        Graph["Relation Graph Service\n(Recursive CTE)"]
    end

    subgraph Infra["Docker Compose"]
        PG[("PostgreSQL 16\n+ pgvector (HNSW)\n+ pg_trgm")]
        LocalAI["Optional Local Models\n(Ollama / TEI Profile)"]
    end

    AI -->|Streamable HTTP| MCP
    BM -->|POST /api/items/inbox| API
    Browser -->|HTTPS| Static
    Browser -->|JSON| API

    MCP --> Core
    API --> Core

    Ingest -->|HTTPS| External["GitHub / arXiv / Web / Optional Reader"]
    Ret --> PG
    Graph --> PG
    Emb -.->|API or Local| LocalAI
    Rrk -.->|API or Local| LocalAI
```

---

## 2. Core Workflow: 2-Step Client-Delegated Ingestion

```mermaid
sequenceDiagram
    actor User
    participant AI as MCP Client AI
    participant MCP as Server (/mcp)
    participant Ingest as Ingestor Router
    participant DB as PostgreSQL (pgvector)

    User->>AI: "이 SIGGRAPH 논문/블로그/psd2live 레포 기억해둬. see-through랑 이어져"
    AI->>MCP: inspect_url(url)
    MCP->>Ingest: Route by URL (GitHub / arXiv / YouTube / Readability+Fallback)
    Ingest-->>MCP: Normalized snapshot (title, content, metadata)
    MCP->>DB: Hybrid search for existing related items
    DB-->>MCP: Candidate items (e.g. shitagaki-lab/see-through)
    MCP-->>AI: Snapshot + existing candidates

    Note over AI: AI synthesizes summary, I/O signature,<br/>why_interesting, integration_ideas,<br/>and relation edges (feeds_into / implements / explains)

    AI->>MCP: save_item(structured_payload)
    MCP->>MCP: Generate 3-channel embeddings (facts / context / io)
    MCP->>DB: Upsert item + tags + relations + vectors
    DB-->>MCP: Saved item & linked relations
    MCP-->>AI: Confirmation
```

---

## 3. Data Model (ER Diagram)

```mermaid
erDiagram
    ITEMS {
        uuid id PK
        text canonical_key UK "github:owner/repo | arxiv:id | url | note:uuid"
        text kind "github_repo|paper|article|video|bookmark|note"
        text title
        text url "nullable for notes"
        text description
        text content_snapshot "README / abstract / cleaned article text"
        jsonb metadata "kind-specific: stars, language, authors, siteName, imageUrl..."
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

    ITEMS ||--o{ ITEM_TAGS : has
    TAGS ||--o{ ITEM_TAGS : labels
    ITEMS ||--o{ ITEM_RELATIONS : source
    ITEMS ||--o{ ITEM_RELATIONS : target
```

---

## 4. Hybrid Retrieval, Rerank & Pipeline Matching

- **3-Channel Embeddings**: `fact_embedding` (객관 스펙/본문), `context_embedding` (한국어 메모·관심 이유·연동 아이디어), `io_embedding` (입출력 포맷).
- **2-Stage Retrieval**: `pg_trgm` Lexical + `fact_embedding` + `context_embedding` → **RRF** → **Pluggable Reranker** (`jina` / `cohere` / `tei` / `none`).
- **Pipeline Matching**: `WITH RECURSIVE` CTE로 `feeds_into`/`extends`/`wraps`/`uses` 멀티홉 경로를 탐색하고, `outputs` ↔ `inputs` 교차 매칭으로 잠재 조합을 제안합니다.

---

## 5. Remote MCP Tool Specification (`/mcp`)

| Tool | 설명 |
|---|---|
| `inspect_url` | URL 타입 자동 판별(GitHub/arXiv/YouTube/Web+Reader fallback) 수집 + 기존 DB 관련 후보 반환 |
| `save_item` | URL 기반 아이템 또는 자유 메모(`note`)를 구조화 데이터·I/O·메모·태그·관계와 함께 저장/인덱싱 |
| `update_item` | 기존 아이템의 메모·상태·태그·관계 수정 또는 원본 메타/본문 재수집 |
| `list_inbox` | Bookmarklet·웹 UI 등에서 빠르게 던져둔 미정리(`inbox`) 아이템 목록 조회 |
| `search_items` | 한/영 하이브리드 검색 + Rerank (`kind`/`status`/`tags` 필터 지원) |
| `get_item_detail` | 아이템 전체 상세(본문 스냅샷 포함) + 연결된 incoming/outgoing 관계 엣지 조회 |
| `find_related_items` | 명시적 관계 + 시맨틱 유사 + I/O 기반 다음 단계 파이프라인 후보 탐색 |
| `suggest_pipeline` | 목표 또는 시작 아이템 기준으로 다단계 조합 파이프라인 및 잠재 I/O 연결 추천 |

# Weft — Personal AI Knowledge Archive

GitHub 레포지토리뿐 아니라 **논문(arXiv), 기술 블로그/아티클, 유튜브 영상, 일반 북마크, 자유 메모**까지 하나로 통합해 엮어두고, **"핵심 내용 · I/O 입출력 포맷 · 왜 재밌었는지 · 서로 어떤 관계인지"**를 **원격 MCP + 3채널 임베딩/Rerank + 관계 그래프 웹 UI**로 꺼내 쓰는 셀프호스팅 지식 그래프입니다.

서로 다른 레포·논문·아티클·영상을 하나의 그래프 안에서 `feeds_into` / `implements` / `explains` / `similar_to` 관계로 연결해 검색하고, 다단계 파이프라인 조합까지 추천받을 수 있습니다.

---

## Architecture Overview

```mermaid
flowchart LR
    AI["AI Clients\n(Claude / Cursor / Antigravity)"] -->|Streamable HTTP /mcp| Server["Hono Server\n(apps/server)"]
    BM["Bookmarklet / Mobile Shortcuts"] -->|POST /api/items/inbox| Server
    Web["Web Dashboard\n(apps/web)"] -->|REST /api/*| Server
    Server --> Core["packages/core\n(Smart URL Ingestor · Hybrid RRF · Rerank · Graph CTE)"]
    Core --> PG[("PostgreSQL 16\npgvector + pg_trgm")]
    Core -.->|Pluggable| Providers["Embedding (Gemini/OpenAI/Ollama)\nRerank (Jina/Cohere/TEI)\nOptional Reader Fallback"]
```

- 상세 아키텍처: [docs/architecture.md](docs/architecture.md)
- 아키텍처 결정 기록(ADR):
  - [ADR-0001: Client-Delegated 2-Step Ingestion via MCP](docs/adr/0001-client-delegated-ingestion.md)
  - [ADR-0002: PostgreSQL + pgvector + pg_trgm Single Datastore](docs/adr/0002-postgres-pgvector-single-db.md)
  - [ADR-0003: Three-Channel Embeddings & Pluggable Hybrid/Rerank](docs/adr/0003-three-channel-embedding-and-pluggable-rerank.md)
  - [ADR-0004: Remote MCP via Streamable HTTP](docs/adr/0004-remote-mcp-streamable-http.md)
  - [ADR-0005: Unified Personal Knowledge Archive](docs/adr/0005-unified-knowledge-archive.md)
  - [ADR-0006: Runtime Settings & Custom Endpoints](docs/adr/0006-runtime-settings-and-custom-endpoints.md)
  - [ADR-0007: Academic Paper Ingestion, BibTeX & Local PDF Archive](docs/adr/0007-academic-papers-bibtex-and-pdf-archive.md)
  - [ADR-0008: Optional Background LLM Auto-Enrichment](docs/adr/0008-optional-background-llm-enrichment.md)

---

## Supported Content & Smart URL Ingestors

| 종류 (`kind`) | 자동 추출 방식 |
|---|---|
| `github_repo` | GitHub REST API (메타데이터, README 발췌, 루트 트리, 매니페스트, 최신 릴리즈) |
| `paper` | DOI(Crossref + OpenAlex), arXiv, HuggingFace Papers, OpenReview, Semantic Scholar 자동 수집 + `.bib` BibTeX 임포트/복사 + 로컬 PDF 업로드(`unpdf` 텍스트 추출 & 볼륨 영구 보관) |
| `video` | YouTube oEmbed (+ 선택적 Reader Fallback) |
| `article` / `bookmark` | HTML fetch + `@mozilla/readability` + `linkedom` 본문 스냅샷 영구 보존. 본문이 부족한 SPA/소셜 페이지는 `WEB_READER_FALLBACK_URL`(예: `https://r.jina.ai/`) 설정 시 자동 폴백 |
| `note` | URL 없는 자유 아이디어·트러블슈팅·프롬프트 메모 |

---

## Quick Start (Docker Compose)

```bash
cp .env.example .env
# .env에서 API_TOKEN과 선호하는 Embedding/Rerank 키 설정
docker compose up -d --build
```

- Web UI & Bookmarklet 설치: `http://localhost:3456`
- Remote MCP endpoint: `http://localhost:3456/mcp`
- Health check: `http://localhost:3456/api/health`

### 100% 로컬 AI 모델로 구동하기 (API 키 불필요)

```bash
# .env에서 EMBEDDING_PROVIDER=ollama, RERANKER_PROVIDER=tei 설정 후:
docker compose --profile local-ai up -d --build
docker exec weft-ollama ollama pull bge-m3
```

---

## Connecting Remote MCP Clients

```json
{
  "mcpServers": {
    "weft": {
      "url": "https://your-domain.example.com/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_API_TOKEN"
      }
    }
  }
}
```

### 제공 MCP Tools

| Tool | 역할 |
|---|---|
| `inspect_url` | URL 타입 자동 판별(GitHub/arXiv/YouTube/Web+Reader fallback) 수집 + DB 내 기존 관련 후보 반환 |
| `save_item` | URL 기반 아이템 또는 자유 메모(`note`)를 요약, I/O 시그니처, 메모, 하이라이트, 태그, 관계 엣지와 함께 저장/인덱싱 |
| `import_bibtex` | BibTeX(`.bib`) 문자열을 파싱해 논문 아이템으로 일괄 저장 및 인덱싱 |
| `update_item` | 기존 아이템의 메모·상태·태그·관계 갱신 및 원본 메타/본문 재수집 |
| `list_inbox` | Bookmarklet·모바일 단축어·웹 UI로 빠르게 넣어둔 미정리(`inbox`) 아이템 조회 |
| `search_items` | 한/영 통합 하이브리드 검색(Trigram + Fact/Context Vector + RRF) + Rerank |
| `get_item_detail` | 아이템 상세(아카이브 본문 스냅샷 포함) 및 연결된 incoming/outgoing 관계 조회 |
| `find_related_items` | 명시적 관계 + 시맨틱 유사 + I/O 기반 다음 단계 파이프라인 후보 탐색 |
| `suggest_pipeline` | 목표 또는 출발 아이템 기반 다단계 조합 파이프라인 추천 (Recursive CTE + I/O 교차 매칭) |

---

## Local Development

```bash
pnpm install
docker compose up -d postgres
cp .env.example .env

pnpm dev:server   # Backend (MCP + REST API)
pnpm dev:web      # Frontend (Vite dev server)
```

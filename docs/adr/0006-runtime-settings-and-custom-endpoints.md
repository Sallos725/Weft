# ADR-0006: Runtime Settings Persistence, Custom Endpoints, and Live Provider Hot-Swap

- **Status**: Accepted
- **Date**: 2026-12-08

## Context
초기 구현에서는 임베딩(`GEMINI_API_KEY`, `OLLAMA_BASE_URL` 등), 리랭커(`JINA_API_KEY`, `COHERE_API_KEY`, `TEI_RERANK_URL`), 웹 리더(`WEB_READER_FALLBACK_URL`), GitHub 토큰이 모두 `.env` 환경 변수로만 주입되어 있어, 웹 대시보드에서 프로바이더·엔드포인트·API 키를 확인하거나 변경하려면 서버에 SSH 접속해 `.env`를 편집하고 컨테이너를 재시작해야 했습니다. 또한 Jina Embeddings 및 사설/호환 OpenAI-style 임베딩·리랭크 엔드포인트를 유연하게 연결할 수 없었습니다.

## Decision
1. **DB 영속 설정 테이블 (`app_settings`)**:
   - PostgreSQL에 `app_settings (key TEXT PRIMARY KEY, value JSONB, updated_at TIMESTAMPTZ)`를 추가하고, 환경 변수(`.env`)를 기본값으로 두고 DB 저장 값을 오버라이드로 병합합니다.
2. **프로바이더 & 커스텀 엔드포인트 확장**:
   - **Embedding**: `gemini`, `openai`, `jina`, `ollama`, `custom` (OpenAI-compatible `/v1/embeddings`), `mock` — 모두 커스텀 `baseUrl`과 `model` 지정 가능.
   - **Reranker**: `jina`, `cohere`, `tei`, `custom` (Jina/Cohere 호환 `/rerank`), `none` — 모두 커스텀 `baseUrl`과 `model` 지정 가능.
   - **Sources & Reader**: `githubToken`, `webReaderFallbackUrl` (예: `https://r.jina.ai/`), `webReaderApiKey`.
3. **시크릿 마스킹 & Hot-Swap**:
   - `GET /api/settings`는 저장된 API 키 원문을 절대 반환하지 않고 `hasKey: boolean` + 마스킹된 힌트(`jina_...9f2a`)만 노출합니다.
   - `PATCH /api/settings` 저장 시 DB에 영구 반영함과 동시에 서버 메모리의 Embedding/Reranker/Ingestor 인스턴스를 무중단 Hot-Swap합니다.
4. **연결 테스트 & 전체 재인덱싱**:
   - `POST /api/settings/test-embedding`, `POST /api/settings/test-rerank`로 저장 전/후 실제 엔드포인트 연결 상태·지연시간·차원을 검증합니다.
   - `POST /api/settings/reindex`로 프로바이더 전환 후 기존 모든 아이템의 3채널 임베딩을 일괄 재생성합니다.

## Consequences
- **장점**: 컨테이너 재시작이나 `.env` 수정 없이 웹 UI 설정 창에서 Jina/Gemini/OpenAI/Cohere/Ollama/커스텀 엔드포인트를 즉시 구성·검증·전환할 수 있습니다.
- **보안 주의**: 원격 배포 시 `API_TOKEN` 설정을 강력히 권장하며, 설정 API 역시 Bearer 인증으로 보호됩니다.

# ADR-0008: Optional Background LLM Auto-Enrichment Coexisting with MCP Delegation

- **Status**: Accepted
- **Date**: 2026-12-08

## Context
ADR-0001에서 채택한 MCP 클라이언트 AI 위임 방식은 AI와 대화하며 저장할 때 최적의 맥락 반영과 서버 LLM 비용 0원을 제공합니다. 그러나 모바일 PWA 공유 시트, 브라우저 Bookmarklet, PDF 업로드 등으로 "링크나 파일만 빠르게 던져둘 때"는 원문 스냅샷만 저장된 `inbox` 상태로 남아 사용자가 매번 별도 AI 세션에서 일괄 정리를 요청해야 하는 번거로움이 있습니다.

## Decision
기존 MCP 클라이언트 위임 흐름을 그대로 유지하면서, **선택적(Optional) 백그라운드 LLM 자동 정리 엔진**을 추가합니다.

1. **Pluggable LLM Provider (`packages/core/src/providers/llm.ts`)**:
   - `none` (기본값 — 기존과 동일한 0원 MCP 위임 모드), `gemini`, `openai`, `ollama` (로컬 무료), `custom` (OpenAI-compatible `/chat/completions`, OpenRouter/LiteLLM/vLLM 등).
   - Settings Studio(`app_settings`)에서 Endpoint URL, Model, API Key, `autoEnrichOnInbox` 토글을 런타임 설정 및 즉시 테스트(`POST /api/settings/test-llm`)할 수 있습니다.
2. **비동기 논블로킹 큐 + 사용자 메모 불변성**:
   - `autoEnrichOnInbox`가 켜져 있고 활성 LLM이 설정된 경우, `inbox` 등록·PDF 업로드·BibTeX 임포트 직후 HTTP 응답을 지연시키지 않고 백그라운드 동시성 제한 큐(최대 동시 2건)로 자동 분석을 수행합니다.
   - LLM은 원문 스냅샷과 기존 아카이브 관련 후보 Top-6를 바탕으로 `summary`, `keyFeatures`, `techStack`, `inputs`/`outputs`, `tags`, 관계 엣지(`relations`)를 구조화 JSON으로 추출하고 3채널 임베딩을 갱신합니다.
   - 사용자가 직접 입력한 `whyInteresting`과 `notes`는 절대 덮어쓰지 않습니다.
3. **수동 트리거 지원**:
   - 상세 드로어 단건 `AI 자동 정리` (`POST /api/items/:id/enrich`) 및 Inbox 일괄 정리 (`POST /api/items/inbox/enrich`)를 함께 제공합니다.

## Consequences
- **장점**: 서버 LLM을 쓰지 않는 사용자는 기존 0원 구조를 유지하고, 로컬 Ollama나 경량 API를 연결한 사용자는 모바일에서 링크만 던져도 자동으로 요약·태깅·관계 연결까지 완성되는 아카이브 경험을 얻습니다.
- **트레이드오프**: 인메모리 큐이므로 백그라운드 정리 도중 컨테이너가 재시작되면 미처리 항목이 `inbox`에 남습니다. 사용자는 언제든 `Inbox 일괄 AI 정리`로 재실행할 수 있습니다.

# ADR-0001: Client-Delegated 2-Step Ingestion via MCP

- **Status**: Accepted
- **Date**: 2026-12-08

## Context
GitHub 레포지토리를 저장할 때 단순한 README 복사가 아니라 핵심 기능 요약, I/O 시그니처 추출, 사용자의 관심 이유(`why_interesting`), 기존 레포와의 연동 가능성(`feeds_into`, `similar_to`)을 구조화해야 합니다.
서버 내부에서 매번 외부 LLM API를 호출하면 별도 LLM API 키 관리와 토큰 비용이 발생하고, 정작 사용자의 대화 맥락("방금 얘기하던 see-through와 이어 붙일 용도야")을 서버가 알기 어렵습니다.

## Decision
**2-Step Client-Delegated Ingestion** 패턴을 채택합니다.
1. `inspect_repo(url)`: 서버는 GitHub API로 원문 데이터(메타데이터, README, 트리, 매니페스트, 최신 릴리즈)만 경량 수집하고, 기존 DB에서 관련 후보 레포를 조회해 클라이언트 AI에 반환합니다.
2. `save_repo(payload)`: 대화 맥락을 이미 알고 있는 MCP 클라이언트 AI(Claude, Cursor, Antigravity 등)가 구조화 JSON과 관계 엣지를 생성해 서버로 전달하면, 서버는 검증·저장·임베딩 인덱싱만 담당합니다.
3. 웹 UI에서 AI 없이 URL을 바로 등록할 때는 `status = "inbox"`로 원문 메타데이터만 먼저 저장하고, 이후 AI 세션에서 `list_inbox`를 통해 일괄 정리할 수 있게 합니다.

## Consequences
- **장점**: 서버 측 LLM API 비용 0원, 사용자의 대화 맥락이 자연스럽게 메모와 관계 엣지에 반영됨, 최신 프론티어 모델 성능을 클라이언트 교체만으로 자동 향유.
- **트레이드오프**: 웹 UI 단독 사용 시 즉시 AI 요약이 채워지지 않고 `inbox` 상태로 대기함. 추후 필요 시 서버 측 optional LLM provider를 추가해 "웹에서 즉시 요약" 버튼을 확장할 수 있도록 코어 인터페이스를 열어둡니다.

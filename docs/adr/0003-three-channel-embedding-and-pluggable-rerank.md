# ADR-0003: Three-Channel Embeddings and Pluggable Hybrid + Rerank Pipeline

- **Status**: Accepted
- **Date**: 2026-12-08

## Context
저장되는 레포지토리의 원문(README, topics)은 주로 영어이지만, 사용자의 메모(`why_interesting`, `integration_ideas`)와 검색 질의는 주로 한국어입니다. 또한 단순 유사 레포 검색뿐 아니라 `see-through`(Image → PSD)와 `psd2live`(PSD → Live2D)처럼 **입출력이 맞물리는 파이프라인 조합**을 찾아야 합니다.

## Decision
1. **3채널 임베딩 분리**: 레포당 `fact_embedding`(객관 스펙), `context_embedding`(사용자 메모/의도), `io_embedding`(입력/출력 포맷)을 분리 저장합니다.
2. **2단계 Hybrid + Rerank**:
   - 1단계: Lexical(`pg_trgm`) + Dense(`fact_embedding`, `context_embedding`) 결과를 RRF(Reciprocal Rank Fusion)로 병합해 넓게 Recall
   - 2단계: Pluggable `RerankerProvider`로 질의 의도·메모·I/O 적합성을 정밀 재정렬
3. **Provider 추상화 (API + Local 동시 지원)**:
   - `EmbeddingProvider`: `gemini` (기본), `openai`, `ollama` (로컬 `bge-m3`), `mock` (테스트/임베딩 비활성)
   - `RerankerProvider`: `jina` (기본, 다국어 강점), `cohere`, `tei` (로컬 `bge-reranker-v2-m3`), `none` (RRF 패스스루)
   - 모든 임베딩 차원은 기본 `1024`(Matryoshka/outputDimensionality 활용)로 정규화하여 API↔로컬(`bge-m3` 1024차원) 전환 시 스키마 호환성을 유지합니다.

## Consequences
- **장점**: 한/영 크로스링구얼 검색 품질 향상, I/O 기반 파이프라인 추천 가능, API 비용/프라이버시 요구에 따라 환경 변수만으로 외부 API ↔ 로컬 컨테이너 전환 가능.
- **트레이드오프**: 레포 저장 시 임베딩 호출이 최대 3건(배치 1회 요청으로 처리) 발생하지만, 개인 큐레이션 빈도(일 수~수십 건)에서는 무시할 수준입니다.

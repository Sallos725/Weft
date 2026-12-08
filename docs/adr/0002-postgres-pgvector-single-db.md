# ADR-0002: PostgreSQL + pgvector + pg_trgm as Single Unified Datastore

- **Status**: Accepted
- **Date**: 2026-12-08

## Context
이 시스템은 네 가지 데이터 접근 패턴을 모두 필요로 합니다:
1. 구조화된 레포 메타데이터 및 태그 필터링 (Relational)
2. 레포명·라이브러리명·한국어 키워드 매칭 (Lexical / Trigram)
3. 다국어 의미 기반 검색 및 I/O 매칭 (Vector Similarity)
4. `similar_to` / `feeds_into` 관계 및 멀티홉 파이프라인 탐색 (Graph Traversal)

Qdrant + Neo4j + Postgres처럼 여러 DB를 조합하면 셀프호스팅 Docker 구성과 백업·동기화 복잡도가 과도하게 높아집니다.

## Decision
**PostgreSQL 16 + `pgvector` + `pg_trgm`**을 단일 데이터스토어로 채택하고, Drizzle ORM으로 스키마를 관리합니다.
- 벡터 인덱스: `pgvector`의 HNSW 코사인 인덱스
- 키워드 검색: `pg_trgm` 유사도 + 텍스트 매칭(한/영 혼합 환경에서 영어 전용 stemmer 의존도 완화)
- 그래프 탐색: `repo_relations` 테이블 + PostgreSQL `WITH RECURSIVE` CTE (개인 지식 베이스 규모 수백~수만 개 레포에서 밀리초 단위 응답)

## Consequences
- **장점**: Docker Compose 컨테이너 수 최소화(`app` + `postgres`), 트랜잭션 일관성 보장, 추후 Supabase/Neon 등 매니지드 PostgreSQL로 `DATABASE_URL` 교체만으로 무수정 이전 가능.
- **트레이드오프**: 임베딩 차원(`EMBEDDING_DIMENSIONS`, 기본 1024)을 변경할 때 벡터 컬럼 마이그레이션 및 재임베딩이 필요하므로, 환경 변수와 `reindex` CLI/API 유틸리티를 함께 설계합니다.

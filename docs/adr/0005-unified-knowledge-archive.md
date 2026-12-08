# ADR-0005: Unified Personal Knowledge Archive (Repos + Bookmarks + Papers + Videos + Notes)

- **Status**: Accepted
- **Date**: 2026-12-08
- **Supersedes (extends)**: Initial GitHub-only `repos` table design

## Context
GitHub 레포지토리만 별도로 관리하고 논문, 기술 블로그, 유튜브 데모, 커뮤니티 사용기, 자유 메모를 외부 북마크 앱(예: Karakeep)에 따로 저장하면:
1. 컨테이너와 데이터베이스가 이원화되어 동기화·중복 검색·권한 관리 복잡도가 증가합니다.
2. *"이 SIGGRAPH 논문을 구현한 레포가 뭐고, 이 레포의 사용기가 담긴 아티클과 다음 단계 파이프라인 레포가 무엇인가?"* 같은 크로스-콘텐츠 관계 그래프를 하나의 지식 베이스에서 탐색하기 어렵습니다.

## Decision
프로젝트의 핵심 엔티티를 GitHub 전용 `repos`에서 **범용 `items` (`KnowledgeItem`)** 모델로 일반화하고, 외부 북마크 서비스 없이 자체 경량 수집·아카이빙 계층을 내장합니다.

1. **통합 데이터 모델 (`items`, `item_tags`, `item_relations`)**:
   - `kind`: `github_repo` | `paper` | `article` | `video` | `bookmark` | `note`
   - `canonical_key`: 중복 방지 정규화 키 (`github:owner/repo`, `arxiv:2401.12345`, 정규화 URL, 또는 `note:<uuid>`)
   - `content_snapshot`: 링크 깨짐(Link Rot) 방지를 위한 정제 텍스트/README 영구 스냅샷
   - `metadata` (`jsonb`): 콘텐츠 종류별 확장 메타데이터 (GitHub stars/language/release, arXiv authors/pdfUrl, Web siteName/imageUrl/highlights 등)
   - 기존 핵심 강점인 **3채널 임베딩 (`fact_embedding`, `context_embedding`, `io_embedding`)**, **Hybrid RRF + Rerank**, **Recursive CTE 파이프라인 탐색**을 모든 콘텐츠 타입에 통합 적용합니다.
2. **URL 타입별 Pluggable Ingestor + 선택적 SPA Reader Fallback**:
   - `GitHubIngestor`: GitHub REST API (메타, README, 파일 트리, 매니페스트, 최신 릴리즈)
   - `ArxivIngestor`: arXiv Atom API (제목, 저자, 초록, 카테고리, PDF 링크)
   - `YouTubeIngestor`: YouTube oEmbed + 메타데이터
   - `WebPageIngestor`: 경량 HTML fetch + `@mozilla/readability` + `linkedom`으로 본문·OpenGraph 추출. 본문이 비어 있거나 JS 렌더링이 필요한 SPA/소셜 페이지는 `WEB_READER_FALLBACK_URL`(예: `https://r.jina.ai/` 또는 자체 프록시)이 설정된 경우 자동 폴백합니다.
3. **관계 타입 확장 (`item_relations`)**:
   - 파이프라인/기술 관계: `feeds_into`, `similar_to`, `alternative_to`, `extends`, `wraps`, `uses`
   - 지식/레퍼런스 관계: `implements`, `explains`, `reviews`, `cites`, `related_to`
4. **마찰 0 수집 (Zero-Friction Capture)**:
   - 웹 대시보드에서 원클릭 복사/드래그 가능한 **Bookmarklet** 제공 (현재 페이지 URL + 제목 + 드래그 선택 하이라이트를 즉시 `inbox`로 전송)
   - 원격 MCP 툴(`inspect_url` → `save_item`)로 AI 대화 중 모든 URL·메모를 구조화 저장

## Consequences
- **장점**: Docker 컨테이너 2개(`app` + `postgres`)의 단순함을 유지하면서도 GitHub 레포·논문·아티클·영상·메모를 단일 아카식 레코드(지식 그래프)로 통합 탐색 가능.
- **트레이드오프**: Headless Chrome 풀페이지 스크린샷/MHTML 아카이빙은 의도적으로 제외해 경량성을 유지합니다. 텍스트 스냅샷과 선택적 Reader fallback으로 대부분의 지식 보존 요구를 충족합니다.

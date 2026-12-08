# ADR-0007: Academic Paper Ingestion (DOI/OpenReview/S2/HF), BibTeX, and Local PDF Archive

- **Status**: Accepted
- **Date**: 2026-12-08

## Context
연구 논문은 arXiv뿐 아니라 SIGGRAPH/CVPR/ACM/IEEE/Nature 등의 DOI, OpenReview, Semantic Scholar, HuggingFace Papers, BibTeX 엔트리, 그리고 로컬 PDF 파일 등 다양한 형태로 수집됩니다. Zotero의 무거운 실시간 워드 프로세서 인용 플러그인(CSL 1만 종)과 전용 PDF 주석 편집기를 복제하는 대신, Weft의 강점인 **"논문 ↔ 구현 GitHub 레포(`implements`) ↔ 해설 블로그(`explains`) ↔ 파이프라인(`feeds_into`)의 AI 지식 그래프 통합"**에 집중해 마찰 없이 논문을 들여올 수 있어야 합니다.

## Decision
1. **학술 식별자 자동 라우팅 (`UrlIngestorRouter`)**:
   - **DOI (`10.xxxx/...` / `doi.org/...`)**: Crossref API + OpenAlex API 병렬 조회로 제목·저자·학회/저널(`venue`)·연도·인용 수·Open Access PDF URL·초록(OpenAlex inverted index 복원)을 API 키 없이 수집합니다.
   - **HuggingFace Papers**: arXiv ID를 추출해 arXiv 공식 API로 수집합니다.
   - **OpenReview**: OpenReview API v2(실패 시 v1 fallback)로 제목·저자·초록·학회 정보를 수집합니다.
   - **Semantic Scholar**: Semantic Scholar Graph API로 메타데이터·인용 수·초록·OA PDF URL을 수집합니다.
2. **BibTeX 임포트 & 원클릭 생성 (`packages/core/src/papers/bibtex.ts`)**:
   - 중첩 중괄호(`{...}`)를 지원하는 경량 TypeScript 파서로 단일/다중 `.bib` 항목을 일괄 임포트하고, 저장된 아이템(`paper`, `github_repo`)에서 표준 BibTeX를 즉시 생성해 복사할 수 있게 합니다.
3. **로컬 PDF 업로드 & 본문 아카이빙 (`unpdf` + Docker 볼륨)**:
   - 업로드된 PDF(최대 50MB)는 `FILES_DIR`(Docker 볼륨 `weft_files`)에 UUID 파일명으로 영구 저장하고, `unpdf`로 전체 텍스트와 페이지 수를 추출해 `content_snapshot` 및 3채널 임베딩에 인덱싱합니다.
   - 본문 앞부분에서 DOI 또는 arXiv ID가 감지되면 자동으로 학술 메타데이터를 보강합니다.

## Consequences
- **장점**: 별도 Zotero 서버나 유료 학술 API 키 없이도 DOI·학술 링크·BibTeX·로컬 PDF를 모두 Weft 지식 그래프와 원격 MCP에서 검색·연결할 수 있습니다.
- **트레이드오프**: 스캔본(이미지 전용) PDF는 OCR 없이 텍스트 추출이 제한됩니다. 추후 필요 시 선택적 OCR/Vision 추출기를 플러그인으로 추가할 수 있습니다.

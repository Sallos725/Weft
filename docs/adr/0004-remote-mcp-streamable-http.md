# ADR-0004: Remote MCP via Streamable HTTP Transport

- **Status**: Accepted
- **Date**: 2026-12-08

## Context
로컬 stdio 기반 MCP 서버는 단일 PC에 종속되어 여러 기기(데스크톱, 노트북, 웹/모바일 AI 클라이언트)에서 동일한 레포 지식 그래프를 공유하기 어렵습니다. 또한 웹 UI 대시보드와 동일한 백엔드 서비스에 통합되어야 운영이 단순합니다.

## Decision
`@modelcontextprotocol/sdk`의 **Streamable HTTP Transport**를 Hono 기반 Node.js HTTP 서버의 `/mcp` 엔드포인트로 노출합니다.
- Stateless 요청 단위로 MCP 서버/트랜스포트 인스턴스를 연결해 다중 기기 동시 접근과 컨테이너 재시작 복원력을 확보합니다.
- 인증은 `Authorization: Bearer <API_TOKEN>` 헤더로 `/mcp`와 `/api/*`를 보호합니다(로컬 개발 시 토큰 미설정이면 경고 후 개방 가능).

## Consequences
- **장점**: 단일 컨테이너에서 원격 MCP + REST API + 웹 UI를 동시에 제공, 리버스 프록시(Caddy/Nginx/Cloudflare Tunnel/Tailscale) 뒤에 올리면 어느 기기에서나 HTTPS 원격 MCP 연결 가능.
- **트레이드오프**: 일부 구형 MCP 클라이언트가 Streamable HTTP 대신 stdio만 지원할 경우 `mcp-remote` 프록시 등을 통해 연결해야 합니다.

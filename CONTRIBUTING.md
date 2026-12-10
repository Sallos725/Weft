# Contributing to Weft

Thank you for your interest in contributing to **Weft**!

## Development Setup

```bash
pnpm install
docker compose up -d postgres
cp .env.example .env

pnpm dev:server   # Hono MCP + REST API on http://localhost:3456
pnpm dev:web      # Vite dev server on http://localhost:5173
```

## Verification Before Opening a PR

Run the full workspace verification suite locally:

```bash
pnpm build
pnpm typecheck
pnpm test
```

## Architectural Changes & ADRs

Weft records consequential design decisions in [`docs/adr/`](docs/adr/). If your PR introduces a new datastore capability, protocol contract, or architectural pattern, please include or update an ADR (`docs/adr/NNNN-short-title.md` with **Context**, **Decision**, and **Consequences**).

## Commit & PR Guidelines

- Keep commits small, focused, and atomic using Conventional Commits (`feat(core): ...`, `fix(web): ...`, `docs: ...`).
- Never commit `.env`, personal data, or API keys.
- All contributions are licensed under the project's [AGPL-3.0](LICENSE) license.

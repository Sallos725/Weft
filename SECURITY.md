# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **Weft**, please **do not** open a public GitHub issue with exploit details.

Instead, report it privately via **GitHub Private Vulnerability Reporting** (Security tab -> *Report a vulnerability*) or contact the maintainer directly. Please include:

- Affected component (`@weft/core`, `@weft/server`, `@weft/web`, or Docker setup)
- Steps to reproduce or proof of concept
- Potential impact and any suggested remediation

## Self-Hosting Security Checklist

When exposing Weft beyond `localhost` (LAN, Tailscale, or public HTTPS reverse proxy):

1. **Always set `API_TOKEN`**: Leaving `API_TOKEN` empty disables Bearer auth on `/mcp` and `/api/*` and is intended strictly for local development.
2. **Terminate TLS in front of Weft**: Put Weft behind HTTPS (Caddy, Nginx, Cloudflare Tunnel, or Tailscale Serve) so Bearer tokens and provider API keys are never sent in plaintext.
3. **Keep PostgreSQL bound to localhost**: The default `docker-compose.yml` binds PostgreSQL to `127.0.0.1:5432`. Do not expose the database port publicly.
4. **Rotate leaked provider keys**: Runtime provider keys are stored in PostgreSQL (`app_settings`) and masked in `GET /api/settings`, so protect database backups accordingly.

# Stellar AgentKit Documentation

- **API Reference (summary)**: [API.md](./API.md) — Public methods, params, returns, and error codes.
- **Generated API (TypeDoc)**: [api/](./api/) — Run `pnpm run docs` to regenerate. Open `api/index.html` in a browser.

## Error contract

All transaction methods (`swap`, `bridge`, `lp.*`, `launchToken`) may throw **AgentKitError** with:

- `code`: One of `AgentKitErrorCode` (e.g. `INVALID_ADDRESS`, `TX_FAILED`).
- `message`: Human-readable description.
- `context`: Optional object (e.g. `address`, `hash`, `network`, `amount`).
- `cause`: Optional original error.

Use `isAgentKitError(e)` to check and `e.code` to branch. See [API.md](./API.md) for the full error code table.

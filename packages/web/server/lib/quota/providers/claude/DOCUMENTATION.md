# Claude quota

## Ownership

This folder owns Claude credential discovery, OAuth usage parsing and the
credential-scoped rate-limit cache. `limit-resets.ts` shapes the account's
limit resets from the reset list payload and holds the Claude Code client name
that only the reset list read and the claim send; the VS Code extension host
imports it too. `limit-reset-claim.ts` reads that list for the `limit-resets`
route and spends one reset for the `limit-reset/use` route. The usage read in
`index.ts` never sends the Claude Code name. The quota registry and shared formatters
belong to the parent module. Its Claude semantics are documented in
`../../DOCUMENTATION.md`.

## Invariants

- Nothing is read until OpenCode has an active `anthropic`, `claude`,
  `claude-agent` or `claude-code` credential or environment key. Without one
  the provider is not configured, for the default and an explicit home alike.
- Without an explicit Claude home, credential discovery checks the macOS
  Keychain, the Claude Code credentials file, OpenCode credentials and the
  environment in that order. An explicit home checks only that home's Keychain
  entry and credentials file.
- Credentials are read-only. Expiry is epoch milliseconds when reported, and
  absent refresh tokens, expiry and subscription labels remain null.
- Keychain and file JSON are unchecked external values. Object checks accept
  arrays, matching the shared `asObject` helper. Individual fields still pass
  through the shared string and timestamp validators.
- The Keychain wins over the credentials file because Claude Code leaves stale
  credentials files on macOS.
- The expanded account reader accepts a direct stored OAuth token. It never
  invokes credential discovery or selects a Claude Code home on behalf of a row.

## Decisions

### Why usage fields remain unknown until read

The HTTP response is unchecked JSON. The object parser accepts arrays and
leaves every field unknown, matching the shared object check without promising
an API schema. The limits parser checks only that the value is an array;
individual entries and fields are validated when read.

### Why cached usage belongs to a credential fingerprint

The last successful payload survives Anthropic rate limiting, but a hash of
both tokens keeps another account from receiving those values. The cooldown
belongs to the access token and is shared with the expanded account read
(`../../utils/cooldown.js`), so refreshed credentials can be tried immediately.

Only the selected OpenCode credential carries its stored account label. Local
Claude Code credentials and environment tokens name their source without
borrowing the active OpenCode account label or making a separate profile read.

### Why a denied usage request differs from expiry

A valid `claude setup-token` token lacks `user:profile` and receives 403 from
`https://api.anthropic.com/api/oauth/usage`. Signing in again cannot add that
scope to a setup token, so the error names Claude Code's `/login` instead.

# Queued Message Pause Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep queued milestones and their follow-ups on hold until the user unpauses them.

**Architecture:** Add pause and in-place text editing to the authoritative queue. Use the same first-pause boundary for auto-send and explicit queue takes, and project it in the existing composer controls.

**Tech Stack:** TypeScript, React, Zustand, Express, Vitest, Bun, browser behavior net.

**Spec:** `docs/superpowers/specs/2026-12-03-queued-message-pause-design.md`

## Global constraints

Reuse the queue transport and persistence. Older items without pause remain ready. No new dependencies.

## Review focus

Check that a pause during the idle probe wins before dispatch, a stale Send cannot cross a newly paused item, and editing or failed writes cannot release it. Exercise reconnect/restart, explicit sends and the existing VS Code local dispatcher.

## Task 1: Enforce server-side checkpoints

- [x] Write failing runtime tests for a held prefix boundary, a delayed idle probe and a restart.
- [x] Extend the persisted/public item, add validated pause and text-edit mutations, and enforce the boundary on automatic and manual takes.
- [x] Run the focused web queue tests. All 85 passed on Bun 1.4.5, including restart, failed writes, ordering, and the HTTP route. The 82 adjacent scheduled-task and OpenCode session tests also passed.

## Task 2: Expose checkpoints in chat and verify

- [x] Add failing store, composer and UI tests for the blocked suffix and in-place editing.
- [x] Apply authoritative mutation responses through the existing revision-aware store; implement the matching VS Code queue behavior and localized row controls.
- [x] Address the independent review and run focused UI tests. The Bun 1.4.5 rerun passed all 157 tests across 7 files, including the phone editor and the VS Code local queue behavior.
- [x] Run the browser queue scenarios. All 4 cases passed across direct Edge runs: row Send, Arrow Up, Ctrl+Enter, and the pause checkpoint surviving reload, editing, a fresh reply and ordered release. A separate two-client run passed editing on mobile web, syncing that edit to desktop and leaving the next checkpoint paused. The standard runner stopped during Git diff warm-up. Each direct run had one cold-start failure before the first turn reported busy; the same cases passed on the other run.
- [x] Pass `bun run check:changed`. The full gate passed on the pinned Bun 1.4.5.
- [x] Create the local commit.

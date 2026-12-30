---
name: writing-for-agents
description: Writing documents for agents. Use when creating or editing skills, AGENTS.md, agent definitions, or docs agents reach through instructions or context pointers, and when auditing them.
author: Matt Pocock
---

Use [the checklist](references/audit-checklist.md) for audits. Follow a link when its target supplies a rule, example or contract under review.

## Context pointers

A pointer says what to read and when. An agent deciding whether to open a skill sees its description alongside all the others. A precise rule inside the file can't help if the description gives the agent no reason to open it.

Start with the work that should trigger the skill because hosts may truncate the end. Name distinct cases using files or actions people actually mention. "Changing session bootstrap or reconnect handling" covers new work that "fixing a missing session after reconnect" would miss.

If agents miss a reference, clarify when to open it or put the rule where they need it.

## The two loads

**Context load** is what every turn spends on always-loaded instructions, skill and tool descriptions and parameter text. A loaded skill stays for the rest of the session. A separate reference saves context on paths that skip it, at the cost of its pointer.

**Cognitive load** is what a person has to remember. An unlinked document costs nothing in the agent's window but depends on someone recalling its name at the right moment. Reserve manual-only invocation for work only a person should start. Check host support first, since disabling model invocation can also prevent another skill from reaching it.

## Information hierarchy

Put ordered steps and rules every path needs up front. Group each concept with its exceptions. Flat review criteria can stay together. Move branch-specific material behind a direct pointer when it buries the steps.

### File mechanics

Give important references descriptive links directly from `SKILL.md`. A chain of links can hide a required step. A short index helps when a preview cuts off later sections. Consider a script for repeated deterministic work and distinguish examples from commands to run.

## Degrees of freedom

Give exact commands where changing the order or a flag can break a migration or release. For judgment calls such as a design review, give the goal, criteria and traps. A fixed sequence there can lead an agent to check every box and miss the problem specific to that screen.

Show strict output as a template. Teach style with a few input/output pairs. Give one default and explain what warrants an exception so the agent can choose without asking about routine cases.

## Steps and completion criteria

Make completion observable where an agent might stop early. "Classify every changed model" tells it how far to look and how to check for omissions. When a validator decides completion, fix failures in scope and distinguish a passing run from an unrelated blocker.

## When to split

If agents rush a step, a clearer completion test may help. A separate context can hide distracting later steps; an inline call keeps them visible. A distinct request or caller can also justify a separate skill.

## Leading words

Use one familiar term per concept across requests, pointers, code and instructions. Switching names can make one behavior look like several. Define unfamiliar terms where they first appear.

State the desired action. Repeating a bad example can make it the easiest one to copy. When a prohibition protects something important, put the safe alternative next to it.

## Reasons and emphasis

A rule without its reason is easy to apply outside its intended case. "A stash takes every session's edits" explains why even a quick comparison needs a separate checkout. Keep the reason where an agent might undo or overextend the rule. Leave the story of who lost work in git.

Reserve strong emphasis for guardrails agents crossed despite plain wording. If every instruction shouts, a routine preference looks as important as a safety boundary.

## Pruning

- Give each rule one owner. Other documents name it and state the local consequence. Module facts and invariants belong in the nearest `DOCUMENTATION.md`; skills own cross-module behavior.
- Cut introductions, summaries, obvious defaults, parameter descriptions that repeat types, and facts one file or command supplies. Keep expensive lookups, hidden traps and reasons the code cannot show. Separate legacy behavior only where agents still encounter it.
- Does the rule delay safe, reversible local work? Turn useful details into guidance. Keep decisions at the point of publication, loss of work, credential exposure, spending, security changes or undecided product behavior.

## Proving a document works

Check changed links, examples and machine-read formats against their callers. A wording fix can be checked in context. A claim that agents now act differently needs evidence from runs.

For a behavior comparison, use fresh runs on the same realistic request before and after. The writing conversation can supply details the document lost. Pick the comparison that tests the risk:

1. Test each trigger with requests it should catch and near misses that share words. A missed load points to the description. A file opened every time may belong in the main instructions.
2. Read the transcripts for skipped or repeated reads, unnecessary work and rules quoted but broken. Check conflicting examples and sibling instructions first. Tool descriptions are present from the start, so a missed tool rule can't be explained by a late read.
3. Where model differences matter, compare the smallest executing model with a stronger one selected by the caller. A stronger model can infer a missing step. They may find different amounts of evidence but should agree on what to skip, ask, verify, return and publish.

## Skill ownership in this repository

| Concern | Skill or reference |
|---|---|
| Product authority and contribution policy | root `AGENTS.md` |
| Issue triage, advisories and [product decisions](../github-triage/references/product-stances.md) | [Issue triage](../github-triage/references/issues.md) |
| PR queue, rounds and approved actions | [PR triage](../github-triage/references/pull-requests.md) |
| Release notes | `update-changelog` |
| CLI prompts and output | [CLI output](../openchamber-change-discipline/references/clack-cli-patterns.md) |
| Drag reordering | [drag reordering](../openchamber-ui-guidance/references/drag-to-reorder.md) |
| OpenCode contracts and versions | [OpenCode 2.x](../openchamber-change-discipline/references/opencode-v2.md) |
| iOS Simulator operation | `serve-sim` |
| PR verdicts, pickup mode, review output | `pr-review` |
| Change scope, abstraction discipline, and validation risk | `openchamber-change-discipline` |
| State authority, reconciliation, optimistic state, and lifecycle correctness | [sync rules](../openchamber-change-discipline/references/sync-state-invariants.md) |
| Isolated-space trust boundaries and the evidence that each one holds | [isolated spaces](../security-boundaries/references/isolated-spaces.md) |
| Enterprise mode: what counts as egress or exposure, how it is gated, and administrator knobs | [enterprise policy](../security-boundaries/references/enterprise.md) |
| Measurement, hot-path cost, caching performance, and optimization evidence | `performance-engineering` |
| Shared UI API, runtime boundaries and the five-runtime assessment | [runtime APIs](../openchamber-change-discipline/references/ui-api-decoupling.md) |
| WebSocket/SSE and private relay mechanics | [relay transport](../openchamber-change-discipline/references/relay-transport.md) |
| Electron native ownership and privilege boundary | `desktop-shell` |
| UI tokens, primitives, icons, and animation styling | [theme system](../openchamber-ui-guidance/references/theme-system.md) |
| Visual language and interaction patterns: depth, surfaces, stability, sizing, composition, density | `openchamber-ui-guidance` |
| Layout direction: logical sides, physical exceptions, and direction-aware geometry | [RTL layout](../openchamber-ui-guidance/references/rtl-layout.md) |
| Settings composition and search behavior | [Settings controls and layout](../openchamber-ui-guidance/references/settings-ui-patterns.md) |
| How human-facing text and replies read | `communication-style` |
| UI strings and localization | [UI language](../openchamber-ui-guidance/references/localization.md) |
| Agent-facing document structure and context pointers | `writing-for-agents` |

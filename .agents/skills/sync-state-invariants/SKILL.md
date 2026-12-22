---
name: sync-state-invariants
description: Use when changing session synchronization, bootstrap or reconnect state, event reducers, polling, optimistic updates, message queues, live activity, ordering/reconciliation, runtime-scoped caches, or directory-dependent session behavior.
---

# Sync State Invariants

## Required Context

`packages/ui/src/sync/DOCUMENTATION.md` describes ownership and lifetimes. For reconciliation that differs across runtimes see [Name The Surfaces Before Editing](../ui-api-decoupling/SKILL.md#name-the-surfaces-before-editing).

## Sources Of Truth

| Input | Valid use |
|---|---|
| Directory child store | Live per-directory session/message/status/permission state |
| Global sessions store | Complete global active/archived cache and retention/sidebar coverage |
| Persisted history/cache | Startup continuity and context restoration, never proof of current activity |
| Optimistic shadow state | Temporary UI continuity until authoritative reconciliation |

Give each state and its invariants one owner. Callers request domain transitions from that owner; they do not inspect one field, mutate another collection, and repair status externally. Split ownership only when the states have genuinely independent lifecycles.

Represent mutually exclusive lifecycle states with discriminated unions or equally precise contracts. Avoid boolean/nullable field combinations that permit impossible states. Reject invalid transitions at the owning boundary so downstream reducers and effects receive trusted state.

## Failure Is Not Empty

Any authoritative loader whose result can replace, delete, or clear state must distinguish failure from successful empty data.

Two existing patterns keep failure distinct:

- Throw when an outer logical block can catch and preserve prior state.
- Return `T | null` when follow-up work must continue and `null` exclusively means fetch failure.

Never swallow an SDK/API error into `[]`, `{}`, or another valid empty success. Verify that callers skip destructive replacement after failure.

Track completeness at the smallest entity/scope. One failed project or directory blocks destructive work for itself, not for unrelated complete scopes.

Inferring destructive cleanup from disappearance between snapshots requires an established authoritative baseline. This is separate from applying a complete snapshot whose contract explicitly authorizes first-load replacement.

- Never infer a disappearance event from the first snapshot, startup-empty state, filtered/visible subsets, or partially loaded scopes.
- Compare two complete authoritative snapshots from the same runtime and logical scope before treating disappearance as removal.
- Key disappearance by stable entity identity. Owner, directory, grouping, category, or presentation moves are not deletion unless the authoritative contract says so.
- Reset the baseline when runtime identity or authoritative scope changes.
- Prefer explicit deletion events; snapshot-difference cleanup is a fallback that requires completeness guarantees.

## Live And Historical State

- Scope delayed-live fallbacks to the active entity, never widen them to arbitrary historical records, and clear them when authoritative state arrives.
- Do not let stale persisted data keep a fallback active indefinitely.
- Define field precedence when global and local/live snapshots feed the same view.
- Use one ordering/rank source for all views of the same entities.

## Event Reducers

- Make the valid transition path explicit and flat. Return early for irrelevant entities and semantic no-ops; assert or reject transitions that violate an established invariant.
- Clone only fields the event mutates; preserve every unrelated reference.
- Return no change for semantically identical events.
- Reject stale async/event completions using generation or authoritative timestamps.

For streaming-frequency work see `performance-engineering`.

## Polling And Bootstrap

- Preserve rich fields when lightweight polling omits them.
- Use cheap change detection before heavy per-directory fetches.
- Refresh only directories already running: the selected one and those an event names, minus those this app never opened in the current runtime (`lib/directoryRequests.ts`). Each location-scoped OpenCode read starts it with its MCP servers (`opencode-v2`), so a refresh over every store is a fan-out.
- Treat startup 502/503 as transient with bounded retry/recovery.
- A retry loop requires a real failure signal; swallowed errors disable retries.
- Preserve previous authoritative state during transient bootstrap/reconnect failures.
- Distinguish stale-scope rejection from same-scope mutation reconciliation. A generation token rejects obsolete owners but does not protect mutations made while a still-valid request is in flight.
- Capture a mutation revision when an authoritative load or persisted hydration starts. At commit time, read current state and preserve or overlay entity mutations newer than that revision.
- Record removals as mutations even when the entity is already absent, so an in-flight response cannot resurrect it.
- Return committed reconciled state, not the raw fetched snapshot, when callers depend on the result.

## Optimistic Updates

- Insert optimistic data into the visible store and a separate shadow tracker.
- Use client-generated IDs accepted and echoed by the server to reconcile in place.
- Remove optimistic data from both visible and shadow state on failure.
- Reconcile deterministically on authoritative fetch/event; do not guess from unrelated events.
- Stabilize callbacks stored in module-level refs to avoid effect loops.

## Session And Queue Consistency

- Capture provider, model, agent, variant, and other send configuration when queueing.
- Do not re-resolve queued configuration from mutable current state at send time.
- Preserve server-backed attachments and convert paths at the transport boundary.
- Pass a directory hint when a newly created session is not indexed yet.
- Read mutable current directory at call time; never cache it in a long-lived closure.

## Cache And Lifecycle

- Match session-store limits to loaded data before events can trigger trimming.
- Invalidate message/prefetch/file caches on mutation and session eviction.
- Key runtime-scoped caches by runtime identity when IDs or paths can collide.
- Clean optimistic and local cache state after partial failures.

### Never Evict What Is In Use

An entry acquired during render but protected only after commit is unprotected
for the whole render pass. Eviction that runs on acquisition therefore disposes
entries that are actively mounting; the next render recreates them in a loading
state, which issues another fetch, which repeats forever. The symptom is an
endless request loop and sawtoothing listeners, heap, and CPU, and it appears
only once live entries outnumber the limit, so it never reproduces on a small
workspace.

- Define what protects an entry from eviction, and prove that protection is in
  place before eviction can observe the entry, not one commit later.
- In caches that protect entries after render, coalesce capacity scans into a deferred pass. Allow temporary overflow until idle eviction can distinguish unused entries from mounting ones. Raising the limit merely shifts the point where the loop begins.
- Keep observable release events synchronous so the last consumer can rely on cleanup.

## Persisted Snapshot Ordering

When state exists in memory and one or more persistent stores, define an explicit authority and ordering protocol:

- Preserve mutation order independently per owner by serializing writes or attaching monotonic revisions and rejecting stale writes. Do not rely on uncontrolled wall-clock timestamps.
- Capture runtime/owner identity with every debounced or asynchronous operation and verify it again before commit.
- Pending writes must complete against their captured owner, drain before an owner switch, or be canceled only under an explicit durability/data-loss contract. Apply the strongest available guarantee at page hide/freeze and shutdown boundaries.
- Distinguish a missing snapshot, authoritative empty data, read failure, and malformed data; validate payload shape before granting authority.
- Define retention explicitly; never silently evict older owner namespaces unless bounded retention and resulting data loss are intentional contracts.

## Verification

Choose transitions that can violate the changed invariant. Check them through the owning state and its consumers.

- For replacement, compare a fresh bootstrap, successful empty data and failure with prior data. A failed directory keeps its data while independent complete directories advance.
- For cleanup, establish the first baseline without deletion. Remove a later disappearance once. Check moves, category changes and resets across owners.
- For races, deliver repeated or stale events and finish loads after create, update, move, archive or delete. Check that newer mutations survive reconnect and hydration.
- For optimistic actions, check both reconciliation and rollback. Follow affected session transitions through creation, streaming, abort, permission, archive, deletion or revisit as relevant.
- For ownership changes, switch runtime or worktree and check directory resolution. For persistence distinguish missing, empty and malformed data and check write ordering and durability across lifecycle changes.

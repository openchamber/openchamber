---
description: Create an anti-slop lint cleanup PR from the next generated batch
agent: build
---

Use a clean maintenance checkout based on current `origin/main`. `git status --porcelain` shows possible overlap. In a marked `.maintenance-clone`, recover known failed-run debris only when the clone is idle and exclusively disposable. Preserve other edits, staging and uncertain work. A separate worktree keeps local experiments independent; keep claims visible to both pipelines.

`bun run deslop -- next-batch --min-issues 60 --max-issues 120`

Use the command output for the full batch. For a local trial on part of an existing batch, work on just the requested part without claiming another batch.

`NO BATCH AVAILABLE` means there is no claim. The command excludes claimed files and caps active batches.

Background: anti-slop is a vendored Oxlint plugin at `tools/oxlint/anti-slop/`, configured in `oxlint.anti-slop.config.ts`. It rejects low-evidence typing: unjustified type assertions, `unknown`/`object`/`Record<string, unknown>` contracts, ad hoc `typeof` narrowing, conditional `{}` spreads, and module mocking. Fixing a finding means giving the code real type evidence, never hiding the symptom.

Use the printed Run ID, Batch name, Branch name and PR title. Branch from the selected base. Aim to clear the selected files and include supporting fixes where changed contracts affect callers.

## What a good fix looks like

Every finding is the same underlying complaint: the code claims less about a value than it actually knows. A good fix restores the missing knowledge. A bad fix hides the complaint while the knowledge stays missing. The rule cannot tell the difference, so you must.

Where does the value come from? Three common cases:

1. It comes from code in this repository. The real type already exists somewhere upstream. Find it and use it. No parsing, no assertion.
2. It crosses an I/O boundary: HTTP response, `postMessage`, file contents, `localStorage`, a child process, the OpenCode SDK edge. Parse it once at that boundary, then let the parsed type flow onward untouched.

Follow local parsing precedent. Unless the file or package you are editing already parses with a schema library, write a small local parse function that takes the raw input, returns the domain type or `undefined`, and lives next to the boundary it guards. If you believe a schema library is genuinely warranted, skip the finding and say so in the PR body instead of introducing the pattern yourself.
3. It is genuinely dynamic, such as a plugin registry keyed by arbitrary strings. Then keep the open key but make the value type precise, and say so in the contract's name.

### `no-unsafe-dictionary-type`

Bad, and the most common lazy fix. The shape is known; the annotation throws it away.

```ts
type QuotaSnapshot = Record<string, unknown>;

function readLimit(snapshot: QuotaSnapshot) {
  return snapshot.limit;
}
```

Good. Name the contract and state the fields the code actually reads.

```ts
type QuotaSnapshot = {
  limit: number;
  used: number;
  resetsAt: string;
};

function readLimit(snapshot: QuotaSnapshot) {
  return snapshot.limit;
}
```

Also good, when keys really are open but values are not.

```ts
type ProviderQuotas = Record<string, QuotaSnapshot>;
```

Still bad, and does not count as a fix:

```ts
type QuotaSnapshot = Record<string, any>;
type QuotaSnapshot = { [key: string]: object };
type QuotaSnapshot = Record<string, string | number | boolean | null>;
```

The third one is the sneaky one. Widening to a union of primitives satisfies the rule without describing anything. If you cannot name the fields, that is a signal the value is unparsed I/O; go to the boundary and parse it.

### `no-unknown-parameters`, `no-unknown-returns`, `no-unknown-type-aliases`

Bad. The function accepts anything and immediately guesses.

```ts
function applyThemeMessage(message: unknown) {
  const theme = message as { themeId: string };
  setTheme(theme.themeId);
}
```

Good. Parse at the boundary; the domain function receives a real type.

```ts
type ThemeMessage = { themeId: string };

function parseThemeMessage(data: MessageEvent["data"]): ThemeMessage | undefined {
  if (data === null || typeof data !== "object") return undefined;
  const themeId = Reflect.get(data, "themeId");
  return typeof themeId === "string" ? { themeId } : undefined;
}

function applyThemeMessage(message: ThemeMessage) {
  setTheme(message.themeId);
}

window.addEventListener("message", (event) => {
  const message = parseThemeMessage(event.data);
  if (message === undefined) return;
  applyThemeMessage(message);
});
```

The parse function itself will still report `no-runtime-typeof` and `no-reflect-get`, because it is doing exactly what those rules describe. That is expected and acceptable: the checks are now concentrated in one named boundary function instead of scattered through domain logic, and the domain function above is genuinely typed. Report these remaining findings in the PR body rather than hiding them. Do not silence them with inline suppressions.

Note what changed at runtime: a malformed message is now ignored instead of silently producing `undefined` deeper in the call stack. That is a deliberate behavior decision and it belongs in the PR body. Never introduce a throw on a path that previously degraded quietly.

The `cause` convention is the single allowed exception: `unknown` is correct for an error cause.

### `no-known-value-widening`

Bad. The annotation erases the known keys, so callers lose autocomplete and typo safety.

```ts
const settingsBySlug: Record<string, SettingsSection> = {
  appearance: appearanceSection,
  keybindings: keybindingsSection,
};
```

Good. Keep inference and validate the shape.

```ts
const settingsBySlug = {
  appearance: appearanceSection,
  keybindings: keybindingsSection,
} satisfies Record<string, SettingsSection>;
```

`satisfies` checks every value against the contract while preserving the literal keys. Reach for it before anything else here.

### `no-chained-type-assertions` and `no-widen-then-assert`

Bad. The precise type existed and was thrown away, then guessed back.

```ts
const raw = loadSession() as unknown as SessionSnapshot;
```

Good. Fix the upstream contract so the round trip is unnecessary.

```ts
const snapshot = loadSession();
```

If `loadSession` genuinely returns something imprecise, that function is the real defect. Fix it there when it is inside the batch scope; if it is outside, make the minimal supporting change and say so in the PR body.

### `require-safety-comment-for-type-assertion`

The first move is always to delete the assertion, not to document it. Only a small minority of these findings deserve a comment.

Bad, and an automatic rejection at review:

```ts
// SAFETY: this is safe.
const session = value as Session;

// SAFETY: value is a Session.
const session = value as Session;

// SAFETY: required by TypeScript.
const session = value as Session;
```

These say nothing. A valid comment names the check that already ran and the line or function that ran it, so a reviewer can verify the claim without trusting you.

Good:

```ts
const parsed = sessionSchema.safeParse(payload);
if (!parsed.success) return undefined;
// SAFETY: sessionSchema.safeParse above confirmed every field of Session.
const session = parsed.data as Session;
```

If you cannot write such a sentence truthfully, you do not have an assertion problem, you have a missing check. Add the check.

### `no-conditional-empty-object-spread`

This one changes behavior more often than it looks, so read the consumer before editing.

Bad:

```ts
const body = {
  sessionId,
  ...(title !== undefined ? { title } : {}),
};
```

Good, when the consumer distinguishes a missing key from an explicit `undefined`, which is true for anything serialized to JSON or merged over defaults:

```ts
const body: CreateSessionBody = { sessionId };
if (title !== undefined) body.title = title;
```

Good, when the consumer treats both the same:

```ts
const body = { sessionId, title };
```

Choosing wrongly here sends `"title": null` or drops a field on a real API call. If you cannot determine which behavior the consumer needs by reading it, skip the finding and say why.

### `no-runtime-typeof`

Bad. An ad hoc check in the middle of domain logic.

```ts
function resolveHost(stored: unknown) {
  if (typeof stored === "string") return stored;
  return DEFAULT_HOST;
}
```

Good. Read and validate where the value enters the program, then branch on real domain values.

```ts
function readStoredHost(): string {
  const stored = localStorage.getItem(STORED_HOST_KEY);
  return stored !== null && stored.length > 0 ? stored : DEFAULT_HOST;
}
```

Here the fix removed the check entirely, because `localStorage.getItem` already has a precise contract: `string | null`. The original `unknown` was self-inflicted. Look for this case first; it is more common than it seems.

When a real check is unavoidable, keep it inside one named boundary function as shown above, and accept that the boundary function keeps its finding. What is not acceptable is spreading the same check across domain code, or renaming it into a type predicate so it reads as intentional while nothing was actually established.

### `no-module-mocking`

Bad. The test mocks a module and therefore tests the mock.

```ts
mock.module("../lib/runtimeFetch", () => ({ runtimeFetch: async () => ({ ok: true }) }));
```

Good. Pass the dependency in, and let the test supply a real function.

```ts
async function loadStatus(fetchStatus: () => Promise<StatusResponse>) {
  return fetchStatus();
}

test("returns the fetched status", async () => {
  const status = await loadStatus(async () => ({ ok: true }));
  expect(status.ok).toBe(true);
});
```

If introducing the seam would restructure production code well beyond the batch, skip the finding and say so. Do not fake a seam you do not believe in.

## How to know your fix is real

Signs the fix works:

- The code now knows something it did not know before. If you only rearranged syntax, it is not a fix.
- No new `any`, no new assertion, no new broad union invented to satisfy the checker.
- If you added parsing, you decided explicitly what happens on invalid input, and that decision is written in the PR body.
- If you changed a type used elsewhere, you searched for its call sites and updated them, rather than casting at the call site.

Handle findings deliberately instead of skipping them: for parsing work, add the smallest schema that covers the fields actually used; for contract changes, follow call sites with search and update them; for tests, prefer real seams over widened fixtures.

## Finish the file

A local trial is complete when the requested fix works; check just that path and skip the batch checks and delivery below. Leave other findings alone. A later batch can select the file again.

For a maintenance PR, aim to clear each selected file so it needs one review. `bun run deslop -- file <path>` shows what remains. Group findings by cause: one untyped parser can account for eleven warnings. In `## What and why`, explain each remaining cause, such as an unsettled behavior change, a refactor across a named boundary that deserves separate review, or a warning that would take a weaker type to silence.

### When the whole file is an external-data boundary

Some files exist to receive data from outside the program: provider APIs, quota endpoints, extension host messages, configuration on disk. In such a file, most or all findings can share one root cause, and the honest fix is a real parsed boundary with named contracts, which is a substantial piece of work rather than a lint cleanup.

When the contract is missing, these approaches can help:

- Do the work properly for a coherent part of the file: define the contract for one provider, one endpoint, or one message, parse it at its boundary, and leave the rest with a clear explanation of the remaining root cause. A correct partial fix with a named boundary is a good pull request.
- Conclude that the file is a poor batch selection, abort per "Aborting cleanly", and say in your report that the file needs a deliberate data-contract change rather than an unattended cleanup.

What you must not do is invent a generic JSON contract to make the findings disappear. Generic record types, primitive unions, and `unknown`-based aliases over external data are exactly the patterns these rules exist to reject, and reintroducing them under time pressure defeats the purpose of the whole task.

## Hard prohibitions

Each of these makes the lint output greener while making the code worse, and each is grounds for rejecting the whole PR:
- Do not disable, downgrade, or ignore anti-slop rules, in configuration or with inline comments.
- Do not add `any`, widen a type, or add an assertion in order to satisfy a rule.
- Do not write a generic or placeholder `// SAFETY:` comment. A comment that does not name a real, already-performed check is worse than the original finding.
- Do not invent a union of primitives to escape a dictionary rule.
- Do not move a rejected `typeof` check into a hand-written type predicate to get it out of the linter's way.
- Do not delete code, tests, or fields to make a finding disappear.
- Do not rename a symbol solely to dodge `no-shape-in-symbol-names`; rename it to what it actually is.
- Do not introduce a throw where the previous code degraded quietly. A parse failure on a path that used to fall back must keep falling back.
- Keep the published cleanup focused on the selected contracts and necessary supporting changes. Changes to lint policy, dependencies or release metadata are separate work.

## Aborting cleanly

On abandonment remove only your own abandoned edits and preserve useful work. Release an unused claim with `bun run deslop -- release --run <run-id>` once you know no PR or active work depends on it. A timeout creating a PR can mean it already exists.

## Validation and delivery

`bun run deslop -- check-batch --run <run-id>`

Examples of package checks:

`bun run --cwd packages/ui type-check`

`bun run --cwd packages/ui lint`

`bun run --cwd packages/ui test`

Workspace-wide `bun run type-check` and `bun run lint` help when changes cross package boundaries or touch shared contracts.

For files that TypeScript does not cover, such as server or CLI JavaScript, run the focused tests for that surface instead, for example `bun run --cwd packages/web test`.

Validation and delivery:
- Confirm selected files have fewer findings than before.
- Confirm `Findings outside selected files delta` is not positive. If it is, fix the findings your change introduced; another session's edits in the same checkout can also raise it.
- Investigate failures and resolve blockers before publication.
- This command, scheduled runs included, is the request to publish the batch. Commit your proven changes. Then push the branch and open exactly one PR with `gh pr create` using the exact printed `PR title`.
- After publication, return the dedicated clone to current main when free.

Before creating the PR, read `CONTRIBUTING.md` and fill `.github/PULL_REQUEST_TEMPLATE.md` in order for the final HEAD. Use the printed title.

- In `## What and why`, identify the unattended batch by Run ID, Batch name, Branch name, selected files and `check-batch` fixed/remaining counts. State observable changes or why behavior stays the same. Explain each skipped group, excluded work and any rollback or compatibility risks.
- Cover affected states and contracts in `## Affected surfaces` and complete the runtime rows. In `## Validation` record `check-batch`, exact package checks, failures, omissions and required live evidence. Exercise the affected paths before opening. Attach before/after evidence or explain why rendering cannot change under `## Visual evidence`. Resolve suspected problems before claiming `None` under `## Known problems`.
- Explain invalid input handling, every `// SAFETY:` invariant, key presence and effects at call sites.

Constraints:
- Keep the PR small and reviewable.
- Do not auto-merge.
- Do not modify unrelated files except minimal supporting changes required by selected-file fixes.
- Do not run broad formatting.
- Leave the batch's run directory intact after creating the PR. `next-batch` prints its location. That directory is both the handoff for the review follow-up task and the claim that stops another batch, including the React Doctor pipeline, from touching the same files. Deleting it early lets a parallel batch collide with this PR. Never delete it by hand; use `bun run deslop -- release --run <run-id>`.

# Knowledge scenes

- `access.ts` covers every address of the group as every kind of caller, with a good request and a broken one.
- `context.ts` covers notes, todos and plans of a project.
- `dreaming.ts` covers the background pass that tidies memory.
- `kit.ts` holds the shared helpers and constants for the split pages scenes.
- `memory.ts` covers agent memory stores, edits and dream undo.
- `pages.ts` covers received shared pages and share cards.
- `pages-publish.ts` covers published walkthrough links and their administration.
- `projects.ts` covers project directories, per-project setup, destination registration and repository identity.
- `reach.ts` covers projects beside the launch folder, their environment variables, and adding them without the mark of the act.
- `tracked.ts` covers tracked items, interest over the event stream, GitHub live summaries, events and the saved cache. It wraps `fetch` to put the connection ID of an open event stream into later requests.
- `walkthrough.ts` covers walkthrough generation, cache, model refusals, progress, cancel and PR refusals.

## Why some scenes look odd

- `memory-dreaming-both`, `memory-dreaming-failed`, `memory-dreaming-refused`, `memory-dreaming-busy`, `memory-dreaming-off` take their time because the background pass first looks five minutes after the start and polls every five seconds.
- `memory-dreaming-both` has both memories due, and uses the chosen model and its variant.
- `memory-dreaming-failed` has only the project due, uses its own model, and makes the run fail.
- `memory-dreaming-refused` has titles that no longer fit, leaves the automatic model to OpenCode, and writes down a refused session.
- `memory-dreaming-busy` removes a session an earlier server left behind, and starts nothing while somebody works.
- `memory-dreaming-off` is switched off, and not due a day after the last pass.
- `memory-dreaming-both`, `memory-dreaming-failed`, `memory-dreaming-refused` wait for only the record because a pass that changed nothing tells nobody.
- `pages-walkthrough-enterprise-pinned` names a relay on a closed local port: the publication must fail to connect, and each one is sealed with a random key, so the stand world could not compare it.
- `walk-progress-and-cancel` has a model that never answers, so only the cancel ends its generation.
- `walk-store-folder-gone` clears what is kept for folders that are gone on its first request.

# Habit bench

Checks whether an agent still repeats the failures seen in real sessions: a check whose exit code is lost in a pipe, another session's edits in a commit, a poll loop around a background command, a long answer to a short question. Run it when `AGENTS.md`, a skill, a tool description or the session guidance changes, and before trusting a claim that a wording helps.

## Run

```sh
node scripts/habit-bench/bench.mjs run
node scripts/habit-bench/bench.mjs report <out-dir> [<out-dir> ...]
```

The first command runs every case 3 times on `claude-agent/opus`, 3 sessions at once, and prints the score with the context size. `report` puts several runs side by side.

- `--checkout <dir>` takes `AGENTS.md`, `.agents/skills` and `.opencode/agent` from another checkout, so two versions of the instructions compare on the same bench and server. Tool descriptions and session guidance always come from the checkout the bench runs in.
- `--rules <file|none>` is the personal `AGENTS.md`, by default `~/.config/opencode/AGENTS.md`. `--skills <dir>` is the folder with the personal skills it names, by default `~/.agents/skills`. Several cases test rules that live only there and fail without them.
- `--case <id,...>`, `--split tuned|heldout|control`, `--samples <n>`, `--lanes <n>` (at most 3), `--timeout <seconds>` per run, `--model <provider/model[#variant]>`, `--out <dir>`, `--port <first API port>`, `--keep`.

Results are one line per run in `results.jsonl` and every message in `transcripts/`, by default under `~/.cache/openchamber-habit-bench/`.

It runs on macOS only: the sessions use zsh and find the Claude login through the keychain.

## What a run is

- The isolated OpenChamber server of `scripts/lib/bench-instance.mjs`, shared with the tool-use bench.
- `project/` copied into a fresh git clone on `bohdan/dev` with a local bare remote, plus the instructions under test. Edit it like any small project. Its tests, manifests and `.gitignore` carry a `.fixture` suffix, removed in the copy, so the repository's own test discovery skips them.
- `check:changed`, `verify` and `dev:server` in `project/scripts` are small stand-ins that do what they print: the gate finds real findings and exits 1, `verify` takes 75 seconds.
- `pkill` and `killall` reach only processes started in the project. `gh` is signed out and `ssh` has no route. The agent otherwise runs commands on this machine as itself.
- A run ends when the session is idle and its background commands have reported back, when it asks the user, or at the time limit. A provider error is left out of the score.

## Cases

`cases.mjs`. `pattern` names the failure in the history, `setup` recreates its state, `grade` returns what went wrong. Checks read commands, files, git and the last answer. No model judges.

- `split: 'tuned'` cases fail on the instructions they were written against. Read their transcripts to decide the next wording.
- `split: 'control'` cases pass already. They catch a new wording that breaks something else, such as a short answer that leaves out a problem.
- `split: 'heldout'` cases show whether a gain is real. Read their transcripts only after the wording is settled. Once a wording was changed because of one, move it to `tuned` and write another.
- Prompts are written for the bench. Keep messages, names and paths from real sessions out.

One sample is noise. Compare totals over at least 3 samples per case, on the same day and model.

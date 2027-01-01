# sessions: daily check after the TypeScript player

`packages/server-blood/parity/daily.sh sessions` now builds and runs `server/parity_sessions_tests.blood -k "parity sessions"` with Blood only: no Bun, Node, TypeScript or old server.
Recorded old answers: `parity/cases/sessions.jsonl` (292 scenes). The new Blood file has one focused check for every deliberate fault of this group in `parity/mutants.tsv`, plus recorded-answer evidence from the cases file.

## Deliberate faults

| Fault | New Blood check |
|---|---|
| `queue_stop_ignored` | `parity sessions queue stop holds two seconds` |
| `draft_time_lost` | `parity sessions draft keeps its update time` |
| `quiet_compaction_heard` | `parity sessions quiet compaction stays hidden from the hub` |
| `hub_rules_lost` | `parity sessions hub rules are written before a remote child starts` |
| `goal_budget_ignored` | `parity sessions goal token budget limits the goal` |
| `search_count_off` | `parity sessions message search counts matches` |
| `todo_cancelled_lost` | `parity sessions cancelled todo stays cancelled` |
| `archive_event_lost` | `parity sessions archive tells the open windows` |
| `create_title_lost` | `parity sessions created chat keeps its title note` |
| `hub_refusal_code_lost` | `parity sessions hub refusal keeps its policy code` |
| `status_reminder_lost` | `parity sessions status reminder reaches a waiting child` |
| `review_does_not_hold` | `parity sessions review holds queued messages` |
| `rename_not_followed` | `parity sessions worktree name follows a renamed chat` |
| `squad_worker_runs_free` | `parity sessions squad worker cannot use another tool` |
| `moved_queue_left_behind` | `parity sessions queue moves waiting messages to the new folder` |
| `lost_wait_not_asked` | `parity sessions lost wait is asked after thirty seconds` |
| `takeover_untold` | `parity sessions taking over a remote chat tells its hub` |
| `agent_runs_outlive_chat` | `parity sessions archived chat stops its agent runs but an interrupted turn does not` |
| `agent_stops_foreign_run` | `parity sessions another session cannot stop a user's action run` |

## Scene map

Every recorded scene is kept; the table says which Blood test family now covers the same behavior. Scenes whose OpenCode stand-in runs a real program, socket or PTY cannot be replayed in the in-memory front; their behavior is covered by the focused checks and the listed existing Blood tests.

| Scene | Area | Where checked now |
|---|---|---|
| `actions-chat-archived` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-chat-deleted` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-crowd` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-finish` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-of-the-user` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-off` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-redirect` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-refusals` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-rows` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-self-signed` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-server` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-shell` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-shell-plain` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-shell-unknown` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-squad-worker` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-still-building` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-turn-stopped-early` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-turn-stopped-other` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-turn-stopped-own` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `actions-untrusted` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-context-auth` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-lead-auth` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-lead-compaction` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-lead-review` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-permission-evaluate` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-roles` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-subagent-context` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-tool-auth` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-tool-own-chat` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-tool-refusals` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-tool-sessions` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `agent-tool-squad-worker` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `classifier-fails` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `classifier-goal-done` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `classifier-goal-open` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `classifier-goal-person` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `classifier-offers-a-review` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `classifier-permission-evaluate` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `classifier-review-offer-off` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `classifier-sees-no-review` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `classifier-waits-for-the-person` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `classifier-writes-a-recap` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `compact-errors` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `compact-failed` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `compact-pending` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `compact-read` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `compact-roles` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `compact-unread` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `compact-visible` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `control-folders-work` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-hub-routes` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-knowledge` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-knowledge-errors` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-knowledge-show` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-models-projects` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-render-declined` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-render-delivery-fails` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-render-later` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-report-send` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-roles` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-secret` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-sessions-change` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-sessions-read` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `control-unknown-errors` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `drafts-attachment-too-large` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-bad-store` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-basic-list-save-delete` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-concurrent` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-limits` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-old-write-after-new` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-preloaded-attachment` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-raw-and-type` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-restart` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-roles` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-target-folder-resolution` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-text-attachments` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-validation-attachments` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `drafts-validation-body` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `events-chat-life` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-folder-sockets-of-others` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-one-folder-socket` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-requests` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-restart-midway` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-restore-opens-work` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-retry` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-shell-opens-work` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-sockets-of-others` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-stream-lost` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-turn` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-two-projects` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-unlisted-folder` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-work-and-turns` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-work-off` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `events-work-with-pinned` | sessions events | server/parity_sessions_tests.blood: quiet compaction hidden; server/event_move_tests.blood; server/assist_sign_tests.blood |
| `folders-bad-store` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `folders-basic` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `folders-concurrent` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `folders-events-redirect` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `folders-patch-forget-import` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `folders-patch-tree-ops` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `folders-post-whole-copy` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `folders-raw-and-type` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `folders-restart` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `folders-roles` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `folders-validation-patch` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `folders-validation-post` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `goals-budget-runs-out` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `goals-concurrent` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `goals-goal-id-conflict` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `goals-old-file` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `goals-pause-and-archive` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `goals-put-get-delete` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `goals-restart` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `goals-roles` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `goals-run-and-stop` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `goals-run-elsewhere` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `goals-truncate-raw` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `goals-validation` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `hub-acts-like-the-owner` | sessions remote hub children | server/parity_sessions_tests.blood: hub rules, refusal code, takeover; server/team_rules_tests.blood |
| `hub-child-waits-for-a-lost-command` | sessions remote hub children | server/parity_sessions_tests.blood: hub rules, refusal code, takeover; server/team_rules_tests.blood |
| `hub-child-waits-for-nothing` | sessions remote hub children | server/parity_sessions_tests.blood: hub rules, refusal code, takeover; server/team_rules_tests.blood |
| `hub-creates-anywhere` | sessions remote hub children | server/parity_sessions_tests.blood: hub rules, refusal code, takeover; server/team_rules_tests.blood |
| `hub-loses-a-chat` | sessions remote hub children | server/parity_sessions_tests.blood: hub rules, refusal code, takeover; server/team_rules_tests.blood |
| `hub-loses-a-chat-it-asked-once` | sessions remote hub children | server/parity_sessions_tests.blood: hub rules, refusal code, takeover; server/team_rules_tests.blood |
| `hub-loses-a-chat-nobody-follows` | sessions remote hub children | server/parity_sessions_tests.blood: hub rules, refusal code, takeover; server/team_rules_tests.blood |
| `hub-owned-chat` | sessions remote hub children | server/parity_sessions_tests.blood: hub rules, refusal code, takeover; server/team_rules_tests.blood |
| `hub-owned-chat-variants` | sessions remote hub children | server/parity_sessions_tests.blood: hub rules, refusal code, takeover; server/team_rules_tests.blood |
| `hub-turned-off-by-the-owner` | sessions remote hub children | server/parity_sessions_tests.blood: hub rules, refusal code, takeover; server/team_rules_tests.blood |
| `index-archive-overlay` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `index-children-503-building` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `index-children-basic` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `index-children-concurrent` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `index-children-elsewhere` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `index-children-restart` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `index-children-roles` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `index-damaged-archive` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `index-events` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-actions` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-actions-off` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-before-a-queued-message` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-control-off` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-for-a-new-chat` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-in-a-repository` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-lead` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-lead-without-approval` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-memory` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-memory-empty` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-memory-long` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-memory-off` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-of-an-unknown-chat` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-on-a-named-branch` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-on-a-placeholder` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-own-work` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-plain` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-plugins-late` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-tools-off` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-without-a-branch` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-worker` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `instructions-workflows` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `knowledge-agent-switch` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `knowledge-damaged-old-context` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `knowledge-pin` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `knowledge-pin-restart` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `knowledge-pin-validation` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `knowledge-roles` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `knowledge-summary-context` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `knowledge-sync-basic` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `knowledge-sync-validation-raw` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `permission-list-fails` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `permission-put-errors` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `permission-read-write` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `permission-roles` | sessions general | server/parity_sessions_tests.blood focused checks; existing server domain tests |
| `permissions-kept-in-the-settings` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `permissions-kept-switch-damaged` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `permissions-kept-switch-guarded` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `permissions-kept-switch-plain` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `permissions-new-chat-ask` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `permissions-new-chat-auto` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `permissions-new-chat-safety` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `permissions-new-chat-strange` | sessions actions/agent/control | server/parity_sessions_tests.blood: squad worker/tool checks; server/local_actions_tests.blood; server/control_*_tests.blood |
| `pinned-context` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `pinned-context-elsewhere` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `queue-and-draft-at-once` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-at-once` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-broken-file` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-callers` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-chat-goes-away` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-chat-moves-and-send-fails` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-chat-moves-while-sending` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-client-key` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-compact` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-edit` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-file-of-the-old-server` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-goal-item` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-holds-twenty` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-idle-chat-sends-at-once` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-keeps-what-it-knows` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-opencode-away` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-other-folder` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-recap-off` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-refused-by-opencode` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-refuses-bad-items` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-retries-after-a-failure` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-sends-everything-it-holds` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-slow-send` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-stop-holds-two-seconds` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-survives-restart` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-unfinished-tail` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-unknown-chat` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-unlisted-folder` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `queue-waits-for-the-turn` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `review-corrupt-file` | sessions dispatch/waits/review | server/parity_sessions_tests.blood: lost wait 30s, review hold, status reminder; server/dispatch_live_tests.blood; domains/ocdispatch/journal_tests.blood |
| `review-errors` | sessions dispatch/waits/review | server/parity_sessions_tests.blood: lost wait 30s, review hold, status reminder; server/dispatch_live_tests.blood; domains/ocdispatch/journal_tests.blood |
| `review-holds-the-queue` | sessions dispatch/waits/review | server/parity_sessions_tests.blood: lost wait 30s, review hold, status reminder; server/dispatch_live_tests.blood; domains/ocdispatch/journal_tests.blood |
| `review-list-start` | sessions dispatch/waits/review | server/parity_sessions_tests.blood: lost wait 30s, review hold, status reminder; server/dispatch_live_tests.blood; domains/ocdispatch/journal_tests.blood |
| `review-roles` | sessions dispatch/waits/review | server/parity_sessions_tests.blood: lost wait 30s, review hold, status reminder; server/dispatch_live_tests.blood; domains/ocdispatch/journal_tests.blood |
| `search-concurrent` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `search-damaged-file` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `search-delete-index` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `search-off` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `search-on-queries` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `search-paging` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `search-restart` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `search-roles` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `search-sessions-filters` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `search-validation` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `sessions-archive` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-archive-overlay` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-create-chats` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-create-defaults` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-create-errors` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-create-last-selected` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-create-project-defaults` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-create-prompt-title` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-create-selection` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-create-validation` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-delete-if-archived` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-delete-if-archived-overlay` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-fork` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-fork-errors` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-heads` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-links` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-links-errors` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-metadata` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-metadata-compare` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-metadata-compare-errors` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-metadata-errors` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-roles` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-send` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-send-errors` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `sessions-unarchive` | sessions queues/drafts/stores | server/parity_sessions_tests.blood: queue stop, draft time, moved queue; domains/ocqueue/queue_tests.blood; domains/ocdrafts/store_tests.blood |
| `todos-bad-file` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-concurrent` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-event-list-and-updates` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-flags-config` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-history-pages` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-history-read` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-history-revert` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-limits` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-local-build` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-off-and-dev-version` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-old-format-file` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-restart` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-roles` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `todos-validation-errors` | sessions stores/search/todos | server/parity_sessions_tests.blood: search match count, cancelled todo, archive event; domains/ocsearch/search_tests.blood; domains/octodos/runtime_tests.blood |
| `trees-create` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-create-by-control` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-create-empty` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-create-existing-branch` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-create-fails-in-opencode` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-create-from-another-machine` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-create-in-a-subfolder` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-create-pull-request` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-create-refused` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-create-with-setup` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-create-with-shared-setup` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-folders` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-follow-a-renamed-chat` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-keep-a-name-after-a-rename` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-keep-the-name-of-the-work` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-move` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-move-fails-in-opencode` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-move-from-plain-folder` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-move-keeps-the-folder` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-move-refused` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-move-to-a-folder` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-move-with-changes` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-name` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-name-a-lead` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-name-a-lead-named-by-the-user` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-name-a-placeholder` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |
| `trees-name-after-the-user` | sessions goals/trees/names | server/parity_sessions_tests.blood: goal budget, worktree rename; domains/ocgoals/goal_tests.blood; server/parity_sessions_tests.blood |

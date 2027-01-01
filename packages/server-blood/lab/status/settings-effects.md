# Settings that changed the old Node server, and Blood’s reaction

Measured against old `packages/web/server` at `ee5b826bb2` (readers outside
`lib/settings/*` and outside the settings response) and Blood
`packages/server-blood` (`server/` and `domains/`, excluding `domains/ocsettings`
as the registry/sanitizer/response layer). UI-only keys are omitted. Extra rows
marked “legacy” are keys the old server reads from the saved file but that are
not fields in `settings-registry.json`.

`missing` means Blood stores or returns the value but has no reader that acts on
it. The quoted grep line is the only kind of occurrence found outside
`domains/ocsettings` (or the exact reader that proves the behaviour is absent).

| Key | Old Node server (file:line) | Blood (file:line) | Verdict / how it differs | Fix address group |
|---|---|---|---|---|
| projects | `runtime.ts:477`, `lib/projects/project-directory-runtime.ts:144` | `server/session_project.blood:174`, `server/project_confirm.blood:112` | same | sessions |
| activeProjectId | `lib/projects/project-directory-runtime.ts:152`, `lib/notifications/template-runtime.ts:381` | `domains/ocprojects/projects.blood:73` (active project picks default) | same (dreaming’s use is covered by the dreaming rows) | sessions |
| lastDirectory | `lib/opencode/default-directory.ts:23`, `lib/projects/project-directory-runtime.ts:136` | `domains/ocprojects/projects.blood:67` (`settings.last`) | same | sessions |
| defaultModel | `lib/openchamber-sessions/routes.ts:319`, `lib/scheduled-tasks/session-defaults.ts:93` | `server/session_defaults.blood:90` | same (project → settings → agent → OpenCode → last → fallback order is implemented) | sessions |
| defaultVariant | `lib/openchamber-sessions/routes.ts:321`, `lib/scheduled-tasks/session-defaults.ts:92` | `server/session_defaults.blood:90`, `server/session_options.blood:81` | same | sessions |
| defaultAgent | `lib/openchamber-sessions/routes.ts:359`, `lib/scheduled-tasks/session-defaults.ts:104` | `server/session_defaults.blood:48`, `server/session_options.blood:52` | same | sessions |
| chatsDefaultModel | `lib/scheduled-tasks/chats-scope.ts:13`, `lib/openchamber-sessions/routes.ts:99` | `server/session_service.blood` (`service_defaults`, chats folder) | same | sessions |
| chatsDefaultVariant | `lib/scheduled-tasks/chats-scope.ts:14` | `server/session_service.blood` (chats folder) | same | sessions |
| chatsDefaultAgent | `lib/scheduled-tasks/chats-scope.ts:12` | `server/session_service.blood` (chats folder) | same | sessions |
| lastSelectedModel | `lib/openchamber-sessions/routes.ts:406` | `server/session_defaults.blood:90` | same | sessions |
| lastUsedEfforts | `lib/openchamber-sessions/routes.ts:323` | `server/session_options.blood:115` | same | sessions |
| hiddenModels | `lib/openchamber-sessions/routes.ts:405`, `lib/nodes/wiring.ts:294` | `server/session_defaults.blood:76`, `server/model_search.blood:88` | same | sessions |
| favoriteModels | `lib/openchamber-control/model-search.ts:45` | `server/model_search.blood:87` | same | sessions |
| recentModels | `lib/openchamber-control/model-search.ts:45` | `server/model_search.blood:88` | same | sessions |
| messageSearchEnabled | `runtime.ts:1255` (`isMessageSearchEnabled`) | `server/search_feed.blood:127`, `server/search_api.blood:51` | same | sessions |
| sessionRecapEnabled | `lib/session-assist/runtime.ts:104` | `server/assist_gate.blood:101`, `server/assist.blood:251` | same (default on; `!== false`) | sessions |
| sessionSuggestionEnabled | `lib/session-assist/runtime.ts:105` | `server/assist_gate.blood:102` | same | sessions |
| sessionDoneHintEnabled | `lib/session-work/settings.ts:10` | `server/control_sessions.blood:166`, `server/local_handlers.blood:148` | same | sessions |
| sessionWorkEnabled | `lib/session-work/settings.ts:8` | `server/control_sessions.blood:164`, `server/local_handlers.blood:146` | same | sessions |
| sessionWorkIncludesPinned | `lib/session-work/settings.ts:9` | `server/control_sessions.blood:165` | same | sessions |
| sessionReviewOfferEnabled | `lib/session-work/runtime.ts:106`, `lib/session-work/runtime.ts:503` | `server/assist_gate.blood` (`assist_wants`), `server/session_turns.blood` | same | sessions |
| sessionGoalEnabled | `lib/session-goal/runtime.ts:111` | `server/goal_loop.blood:193` | same | sessions |
| sessionGoalChecker | `lib/session-goal/runtime.ts:112` | `server/goal_loop.blood:194` | same | sessions |
| sessionGoalMaxAutoTurns | `lib/session-goal/runtime.ts:113` | `server/goal_loop.blood:195` (1..200, default 20 in struct) | same | sessions |
| sessionGoalAuditTimeout | `lib/session-goal/audit-timeout.ts:13` | `server/goal_loop.blood:197` | same (custom only) | sessions |
| sessionGoalAuditTimeoutSeconds | `lib/session-goal/audit-timeout.ts:13` | `server/goal_loop.blood:197` | same (1..3600, default 60) | sessions |
| permissionAutoAccept | `lib/permission-auto-accept/runtime.ts:67`, `lib/permission-auto-accept/runtime.ts:166`, `lib/permission-auto-accept/hook.ts:99` | `server/session_modes.blood`, `server/permission_hook.blood`, `server/session_marks.blood` | same: stored modes move to the chats, the hook answers permission asks | sessions |
| permissionDefaultMode | `lib/permission-auto-accept/runtime.ts:67`, `lib/permission-auto-accept/runtime.ts:166` (`applyDefaultMode`), `runtime.ts:2264` | `server/session_modes.blood` (new chats), `server/permissions.blood` (administrator) | same | sessions |
| autoDeleteEnabled | nothing: only settings sanitizer (`lib/settings/settings-helpers.ts:769`); no server reader | nothing: only `domains/ocsettings/fields.blood:13` / `save.blood:40`; no reader | same (neither acts on it) | sessions |
| autoDeleteAfterDays | nothing: only `lib/settings/settings-helpers.ts:772`; no server reader | nothing: only `domains/ocsettings/fields.blood:13`; no reader | same (neither acts on it) | sessions |
| autoDeleteLastRunAt | nothing: registry says device/local and no server reader | nothing: `domains/ocsettings/fields.blood:157` lists it as device key; no reader | same (neither acts on it) | sessions |
| sessionRetentionOnlyArchived | nothing: only `lib/settings/settings-helpers.ts:776`; no server reader | nothing: only `domains/ocsettings/fields.blood:14` / `save.blood:41`; no reader | same (neither acts on it) | sessions |
| sessionRetentionIncludeInWork | nothing: only sanitizer; no server reader | nothing: only `domains/ocsettings/fields.blood:14` / `save.blood:42`; no reader | same (neither acts on it) | sessions |
| sessionRetentionAction | nothing: only `lib/settings/settings-helpers.ts:776`; no server reader | nothing: only `domains/ocsettings/fields.blood:82`; no reader | same (neither acts on it) | sessions |
| mergedWorktreeCleanupEnabled | `lib/pr-watch/worktree.ts:23-29`, `lib/pr-watch/worktree.ts:76` | `server/local_delivery.blood:226`, `server/local_delivery.blood:246` (3-minute grace) | same | git worktrees |
| worktreeArchiveOnDoneEnabled | nothing: only `lib/settings/settings-helpers.ts:788`; no server reader | nothing: only `domains/ocsettings/fields.blood:15` / `save.blood:43`; no reader | same (neither acts on it) | git worktrees |
| defaultGitIdentityId | `lib/nodes/satellites-git.ts:28`, `lib/machine-work/send-project.ts:167` | `server/satellite_git.blood:35` | same for satellite/local clone identity (old also reads the receiving machine’s default when sending a project; Blood clone path is not a reader — minor uncertainty) | git worktrees |
| agentControlToolEnabled | `lib/opencode/managed-config-file.ts:151`, `lib/opencode/external-plugin-bridge.ts:132`, `runtime.ts:1976` | `server/control.blood:80`, `server/dispatch.blood:13`, `server/local_duplex.blood:66` | same (default true) | agent tools |
| agentScheduleToolEnabled | `lib/opencode/managed-config-file.ts:152`, `lib/opencode/external-plugin-bridge.ts:133`, `lib/openchamber-control/agent-tool-gate.ts:13` | `server/control.blood:80` (`schedule.*` check, default true) | same (Blood still advertises the schedule tool and refuses schedule actions; old hides it when off — minor tool-list difference, same decision outcome) | agent tools |
| agentNotifyToolEnabled | `lib/opencode/managed-config-file.ts:156`, `runtime.ts:1983` | `server/control_notify.blood:49` | same (default off) | agent tools |
| agentRenderToolEnabled | `lib/opencode/managed-config-file.ts:157`, `lib/opencode/external-plugin-bridge.ts:130`, `runtime.ts:1977` | `server/control_render.blood:75`, `server/page_shared.blood:22` | same (default on) | agent tools |
| agentImageToolEnabled | `lib/openchamber-control/generate-image.ts:151`, `lib/opencode/managed-config-file.ts:159` | `server/model_image.blood:157` | same (default off) | agent tools |
| agentImageModel | `lib/openchamber-control/generate-image.ts:154` | `server/model_image.blood:158` | same (must be explicitly chosen; no fallback) | agent tools |
| agentSecretToolEnabled | `lib/opencode/managed-config-file.ts:160`, `runtime.ts:1978` | `server/control_image.blood:63`, `server/local_secret_plugin.blood:183` | same (default on) | agent tools |
| agentUsageToolEnabled | `lib/opencode/managed-config-file.ts:161`, `lib/openchamber-control/usage-read.ts:98` | `server/quota.blood:43`, `server/local_quota.blood:8` | same (default off) | agent tools |
| agentTerminalToolEnabled | `lib/opencode/managed-config-file.ts:162`, `lib/openchamber-control/terminal-read.ts:16` | `server/dispatch.blood:12`, `server/local_duplex.blood:66`, `server/local_terminal.blood:3` | same (default off) | agent tools |
| agentKnowledgeToolEnabled | `lib/opencode/managed-config-file.ts:155`, `runtime.ts:1976` | `server/control_knowledge.blood:33` | same (default on) | agent tools |
| agentMemoryToolEnabled | `lib/opencode/managed-config-file.ts:154`, `runtime.ts:745` | `server/memory.blood:21`, `server/sync_knowledge.blood:33` | same (default off) | agent tools |
| agentWorkflowToolEnabled | `lib/opencode/managed-config-file.ts:164`, `runtime.ts:1204` | `server/automation.blood:37`, `server/dispatch.blood:11`, `server/profile_image.blood:109` | same (default off; enterprise policy also forces off) | agent tools |
| agentWorkflowAutoApprove | `lib/session-lead/server.ts:431` | `server/local_workflow.blood:96` | same (true → always; policy can override) | agent tools |
| agentWorkflowAutoApproveLeads | `lib/session-lead/server.ts:432` | `server/local_workflow.blood:98` | same (true → leads) | agent tools |
| agentWebToolEnabled | `lib/opencode/managed-config-file.ts:153`, `lib/opencode/external-plugin-bridge.ts:134` | `server/managed_config.blood`, `server/external_bridge.blood` | same (default on) | agent tools |
| agentActionsToolEnabled | `lib/opencode/managed-config-file.ts:163`, `lib/opencode/external-plugin-bridge.ts:144`, `lib/openchamber-control/project-actions.ts:132` | `server/external_bridge.blood:38`, `server/instructions.blood:125`: OpenCode and its plugin are told whether the tool is on; running the actions belongs to the agent tools | partly | agent tools |
| agentMemoryDreamingEnabled | `lib/agent-memory/dreaming.ts:552`, scheduler `lib/agent-memory/dreaming.ts:559` | missing: only storage — `domains/ocsettings/save.blood:39: \| "agentMemoryDreamingEnabled" ...`; Blood has only the undo route `server/routes.blood:410: b.add_with_plan(http.Method.Post, "/api/agent-memory/dream/undo", 200, write)?`; no dreaming pass or scheduler reader | missing | agent tools |
| agentMemoryDreamingModel | `lib/agent-memory/dreaming.ts:402` | missing: `domains/ocsettings/response.blood:131: if !s.is_empty() \|\| k == "agentMemoryDreamingModel" \|\| ...`; no server/domain reader | missing | agent tools |
| agentMemoryDreamingVariant | `lib/agent-memory/dreaming.ts:404` | missing: `domains/ocsettings/fields.blood:141: \| "agentMemoryDreamingVariant" ...`; no server/domain reader | missing | agent tools |
| leadModelApprovalEnabled | `lib/session-knowledge/managed-runtime.ts:67`, `lib/session-knowledge/runtime.ts:517` | missing: only storage/visibility — `domains/ocsettings/fields.blood:30: \| "leadModelApprovalEnabled" ...` and `domains/occomposer/visibility.blood:38`; no reader outside ocsettings/visibility | missing | agent tools |
| browserProvider | `lib/browser-control/provider.ts:83`, `lib/browser-control/provider.ts:88` | `server/control_image.blood:137-138`: `let provider = field_text(doc,"browserProvider").trim(); if !provider.is_empty() && provider != "builtin" { return call_error(call,503,"Browser provider unavailable") }` | differs: Blood only supports builtin; a selected extension provider fails 503 instead of proxying to it | agent tools |
| terminalShell | `lib/openchamber-control/project-actions.ts:204` | missing: only storage — `domains/ocsettings/save.blood:28: \| "terminalShell" \| "terminalLoginShells" => true`; grep finds no reader in `server/` or `domains/` | missing (old only used it for project actions; Blood has no actions runner) | agent tools |
| terminalLoginShells | `lib/openchamber-control/project-actions.ts:205` | missing: only storage — `domains/ocsettings/fields.blood:16: \| "terminalShell" \| "terminalLoginShells" ...`; no server/domain reader | missing | agent tools |
| leadsAutoCompact | `lib/session-lead/runtime.ts:227`, `lib/agent-context/compaction.ts:41` | `server/lead_sleep.blood:226` | same (default on) | agent tools |
| titleModelOverride | `lib/small-model/title-model.ts:14`, `lib/small-model/routes.ts:42`, `lib/opencode/managed-config-file.ts:192` | `server/model_text.blood:31`, `server/model_route.blood:70` | same (used for title generation/session-title purpose) | sessions |
| titleModelVariant | `lib/small-model/title-model.ts:14`, `lib/small-model/routes.ts:71` | `server/model_text.blood:31` | same | sessions |
| smallModelUseDefault | `lib/small-model/index.ts:130` | `server/model_text.blood:201` | same (`false` enables override; default true → use default/discovered) | sessions |
| smallModelOverride | `lib/small-model/index.ts:131` | `server/model_text.blood:202` | same | sessions |
| smallModelVariant | `lib/small-model/index.ts:133` | `server/model_text.blood:202` | same | sessions |
| walkthroughModelOverride | `lib/walkthrough/model-settings.ts:18`, `lib/walkthrough/index.ts:198` | `server/walk_host.blood:27` | same | sessions |
| walkthroughModelVariant | `lib/walkthrough/model-settings.ts:29`, `lib/walkthrough/index.ts:204` | `server/walk_host.blood:27` | same | sessions |
| fallbackModel | `lib/limit-failover/policy.ts:104`, `lib/limit-failover/runtime.ts:432` | `domains/oclimit/policy.blood:15`, `domains/oclimit/runtime.blood:145` | same (limit failover plugin enabled when configured) | sessions |
| fallbackVariant | `lib/limit-failover/runtime.ts:433`, `lib/limit-failover/policy.ts:108` | `domains/oclimit/policy.blood:22` | same | sessions |
| accountSwitchProviders | `lib/limit-failover/policy.ts:105`, `lib/limit-failover/runtime.ts:405` | `domains/oclimit/policy.blood:27-39`, `domains/oclimit/runtime.blood:133` | same | sessions |
| dictationEnabled | nothing: only sanitizer/profile; no server reader | nothing: only visibility `domains/occomposer/visibility.blood:8`; no server reader | same (neither acts on it) | dictation and tts |
| dictationAutoSend | nothing: only sanitizer/profile; no server reader | nothing: only visibility `domains/occomposer/visibility.blood:8`; no server reader | same (neither acts on it) | dictation and tts |
| sttProvider | nothing: only sanitizer `lib/settings/settings-dictation.ts:18`; no server reader | nothing: only `domains/ocsettings/fields.blood:98`/`response.blood:122`; no server/domain reader | same (neither acts on it) | dictation and tts |
| sttOpencodeModel | nothing: only sanitizer `lib/settings/settings-dictation.ts`; no server reader | nothing: `domains/ocsettings/fields.blood:279`; no server/domain reader | same (neither acts on it) | dictation and tts |
| sttServerUrl | nothing: only `lib/settings/settings-dictation.ts:28`; no server reader | nothing: `domains/ocsettings/fields.blood:279`; no server/domain reader | same (neither acts on it) | dictation and tts |
| sttEndpointPath | nothing: only sanitizer; no server reader | nothing: `domains/ocsettings/fields.blood:281`; no server/domain reader | same (neither acts on it) | dictation and tts |
| sttKeyProvider | nothing: only sanitizer; no server reader | nothing: `domains/ocsettings/fields.blood:279`; no server/domain reader | same (neither acts on it) | dictation and tts |
| sttModel | nothing: only sanitizer; no server reader | nothing: `domains/ocsettings/fields.blood:279`; no server/domain reader | same (neither acts on it) | dictation and tts |
| sttLocalModel | nothing: only sanitizer; no server reader | nothing: `domains/ocsettings/fields.blood:279`; no server/domain reader | same (neither acts on it) | dictation and tts |
| sttLanguage | nothing: only sanitizer/profile; no server reader | nothing: `domains/ocsettings/fields.blood:18`; no server/domain reader | same (neither acts on it) | dictation and tts |
| sttPrompt | nothing: only sanitizer/profile; no server reader | nothing: `domains/ocsettings/fields.blood:18`; no server/domain reader | same (neither acts on it) | dictation and tts |
| sttCorrectTranscript | nothing: only sanitizer/profile; no server reader | nothing: `domains/ocsettings/fields.blood:18`; no server/domain reader | same (neither acts on it) | dictation and tts |
| locale | `lib/notifications/runtime.ts:534`, `:636`, `:983`; `lib/notifications/goal-notice.ts:46` | `server/notice_text.blood:156`, `server/github_follow.blood:103`, `server/share_notice.blood:121` | same (notification templates/text language) | notifications |
| nativeNotificationsEnabled | `lib/notifications/runtime.ts:579`, `lib/notifications/emit-route.ts:81` | `server/session_notice.blood:382`, `server/session_notice.blood:394`, `server/notifications.blood:165` | same (true for window notices; emit route only blocks on explicit false) | notifications |
| notificationMode | `lib/notifications/runtime.ts:517`, `:588`, `:625` | `server/session_notice.blood:376`, `server/session_notice.blood:388`, `server/github_follow.blood:97` | same (`always` vs hidden-only) | notifications |
| notifyOnSubtasks | `lib/notifications/runtime.ts:478`, `:543` | `server/session_notice.blood:351`, `server/goal_notice.blood:46` | same (default on) | notifications |
| notifyOnCompletion | `lib/notifications/runtime.ts:506`, `:981`, `lib/notifications/goal-notice.ts:40` | `server/session_notice.blood:316`, `server/push_runtime.blood:296`, `server/share_notice.blood:115` | same (default on) | notifications |
| notifyOnError | `lib/notifications/runtime.ts:616` | `server/session_notice.blood:316`, `server/push_runtime.blood:296` | same (default on) | notifications |
| notifyOnQuestion | `lib/notifications/runtime.ts:729`, `:852` | `server/session_notice.blood:316` | same (default on) | notifications |
| notifyOnSubagentErrors | `lib/notifications/runtime.ts:618` | `server/session_notice.blood:355` | same (default off; needs explicit true) | notifications |
| notifyOnPullRequests | `lib/notifications/pull-request-notice.ts:32` | `server/github_follow.blood:96` | same (default on) | notifications |
| notifyOnWorkDone | `lib/notifications/runtime.ts:504`, `lib/session-assist/runtime.ts:106` | `server/assist_sign.blood`, `server/session_notice.blood` | same (the check runs, the notice follows ten minutes after the turn) | notifications |
| notifyOnWaitingOnYou | `lib/notifications/runtime.ts:503`, `lib/session-assist/runtime.ts:107` | `server/assist_sign.blood`, `server/session_notice.blood` | same | notifications |
| notificationTemplates | `lib/notifications/runtime.ts:541`, `:748`, `lib/notifications/template-runtime.ts:381` | `server/notice_text.blood` | same, `workDone` and `waitingOnYou` included | notifications |
| suppressMobilePushWhileDesktopActive | `lib/notifications/push-fanout.ts:120-124`, `lib/notifications/plugin-push.ts:95` | `server/push_runtime.blood:319`, `server/push_fanout.blood:66` | same (default off) | notifications |
| maxLastMessageLength | `lib/notifications/message.ts:60-65` | `server/notice_text.blood:192` | same (default 250, capped at 1000, <=0 falls back to 250) | notifications |
| apnsConfig (legacy extra) | `lib/notifications/apns-runtime.ts:353` (fallback after env) | `server/push_fanout.blood`, `server/push_apns.go` | same (fills in when the environment lacks the key, its id or the team) | notifications |
| vapidKeys (legacy extra) | `lib/notifications/push-runtime.ts:54`, `:146`, `:164` | `server/push_store.blood` | same: the keys stay in `settings.json` | notifications |
| tunnelProvider | `lib/tunnels/routes.ts:142`, `:359` | `server/tunnel_api.blood:90`, `:106` | same (default cloudflare; request overrides setting) | tunnels and access |
| tunnelMode | `lib/tunnels/routes.ts:343`, `:476` | `server/tunnel_api.blood:16`, `:106` | same (default quick) | tunnels and access |
| tunnelHttpsPort | `lib/tunnels/routes.ts:520` | `server/tunnel_api.blood:38` | same (provider-allowed ports; Blood validates against descriptor `httpsPorts`) | tunnels and access |
| tunnelBootstrapTtlMs | `lib/tunnels/routes.ts:353`, `lib/server-frame/server-startup-runtime.ts:148` | `server/tunnel_settings.blood:136` | same (null = none; default 30m; 1m–24h) | tunnels and access |
| tunnelSessionTtlMs | `lib/tunnels/routes.ts:356`, `:517`, `lib/server-frame/core-routes.ts:646` | `server/tunnel_settings.blood:135` | same (default 8h; 5m–30d) | tunnels and access |
| managedLocalTunnelConfigPath | `lib/tunnels/routes.ts:263`, `:486`, `lib/cloudflare-tunnel.ts:199-212` | `server/tunnel_api.blood:127`, `server/tunnel_settings.blood:80-95` | differs in limits: old expands `~` and reads any readable config path; Blood requires the path to stay under `$home/`, be `.yml/.yaml/.json`, ≤256 KiB, parseable, and contain/accept a hostname | tunnels and access |
| managedRemoteTunnelHostname | `lib/tunnels/routes.ts:267`, `:344` | `server/tunnel_api.blood:13`, `:123` | same (request > setting; fallback `namedTunnelHostname` read in both) | tunnels and access |
| managedRemoteTunnelToken | `lib/tunnels/routes.ts:285`, `:496` | `server/tunnel_settings.blood:124` | same (request/config preset > setting; fallback `namedTunnelToken`) | tunnels and access |
| managedRemoteTunnelPresets | `lib/settings/settings-runtime.ts:987` (`syncManagedRemoteTunnelConfigWithPresets`) | refuses save: `domains/ocsettings/accepted.blood:10: \| "managedRemoteTunnelPresets" \| "managedRemoteTunnelPresetTokens" => true` (listed in `unserved`, so `usable_update` keeps it and the save fails); status reads presets from `server/tunnel_settings.blood:25` file only | differs: saving presets through the settings API works in old and syncs the tunnel book; Blood refuses the settings save | tunnels and access |
| managedRemoteTunnelPresetTokens | `lib/settings/settings-runtime.ts:991` (`upsertManagedRemoteTunnelToken`) | refuses save: `domains/ocsettings/accepted.blood:11: "managedRemoteTunnelPresetTokens" => {` under `unserved`; `server/tunnel_settings.blood:25-60` only reads token file | differs: saving preset tokens via settings updates the tunnel book in old; Blood fails the settings request | tunnels and access |
| outboundProxyUrl | `lib/outbound-proxy-runtime.ts:11`, `runtime.ts:2116` (startup), `runtime.ts:571` (`onOutboundProxyChanged` immediate) | `server/profile_image.blood:63: return problem(501, "This server runtime cannot apply a saved outbound proxy. Configure the launch environment instead.")`; only skill downloads read it (`server/skill_repository.blood:96`) | differs: old applies the saved proxy at startup and on save for all Node HTTP; Blood rejects saving and uses it only for skill repository fetches | tunnels and access |
| publicOrigin | `lib/security/request-security.ts:198`, `lib/ui-auth/ui-passkeys.ts:283`, `lib/trackers/session-origin.ts:130`, `lib/notifications/push-runtime.ts:420`, `lib/notifications/routes.ts:131` | `server/account_login.blood:183: let named: Vec<str> = [field_text(account_settings(config) ?? .Null,"publicOrigin"),` only for account callback origins; `server/access.blood:40` reads `OPENCHAMBER_PUBLIC_ORIGIN` env, not the saved key | differs: saved publicOrigin is not used for allowed request origins, passkey origin, tracker links, push subject, or auto-stored links; only account callbacks use it | tunnels and access |
| machinePreviewDomain | `lib/nodes/wiring.ts:587`, `lib/nodes/http.ts:152`, `lib/nodes/preview-domain.ts:41` | missing: only storage — `domains/ocsettings/fields.blood:14: \| "nodeProjectsRoot" ... "machinePreviewDomain" ...` and `save.blood:41`; `server/node_preview.blood:193` always returns `http://openchamber-preview.localhost:$local` and never reads the domain | missing: custom preview domain / remote preview launch is not implemented | tunnels and access |
| desktopLanAccessEnabled | only response/sanitizer: `lib/settings/settings-helpers.ts:470`, `:1263`; no web-server reader | only save gate/response: `server/profile_image.blood:46: if update.get_view("desktopUiPassword").is_some() \|\| update.get_view("desktopLanAccessEnabled").is_some() {` (requires desktop window) and response from env; no access reader | same runtime in a web launch (neither uses saved setting for access; both compute `desktopLanAccessActive` from env); differs in save: Blood rejects web save 403, old accepts save | tunnels and access |
| desktopUiPassword | response/has flag only: `lib/settings/settings-helpers.ts:527`, `:1252`; no web auth reader | save gate: `server/profile_image.blood:46`; response `hasDesktopUiPassword` `domains/ocsettings/response.blood:281`; auth uses launch/env password only | same runtime in a web launch (neither uses saved value to require auth); differs in save: Blood rejects web save 403 (“Desktop window required”), old persists it from web | tunnels and access |
| nodeIcon | `lib/nodes/wiring.ts:303`, `lib/node-self/machine-icon.ts:67` | `server/machine_icon.blood:100`, `server/machines.blood:206` | same | tunnels and access |
| nodeProjectsRoot | `lib/nodes/wiring.ts:307`, `lib/nodes/satellites-wiring.ts:119` | `server/machine_reports.blood:110`, `server/satellite.blood:204` | same | tunnels and access |
| autoIncludesLocal | `lib/nodes/wiring.ts:439` | `server/machine_draft.blood:74` | same (default included; false excludes local from auto machine choice) | tunnels and access |
| isolatedSpacesEnabled | `runtime.ts:2269` (builds spaces host at startup if true), `runtime.ts:2461` (persist) | `server/spaces.blood:36` reads setting only inside routes admitted by `config.local_spaces` (`server/spaces.blood:6`); `server/space_dispatch.blood:219` only gates dispatch; env `OPENCHAMBER_LOCAL_SPACES` is required (`server/access.blood:105`) | differs: saved `true` does not start/offer isolated spaces in Blood; a manual env launch is required (matches `lab/status/server-a.md`) | isolated spaces |
| isolatedSpacesIdleStop | `runtime.ts:2262`, `lib/spaces/idle-stop.ts:18` | `server/spaces.blood:108`, `server/spaces.blood:115`, `server/idle_title.blood:41` | same (default `{enabled:true,hours:4}`, 1–168 hours, strict object) | isolated spaces |
| isolatedSpacesSshHost | `runtime.ts:2247`, `runtime.ts:2462` | `server/spaces.blood:53`, `server/resource_routes.blood:41` | same (validated SSH destination; used to build/configure docker place when spaces are enabled) | isolated spaces |
| opencodeBinary | `lib/opencode/env-runtime.ts:941-951`, `:1138`, `lib/opencode/lifecycle.ts:634` (resolves/launches from saved setting; env/policy overrides) | `server/opencode_program.blood` | same (policy, then the setting, then the environment) | OpenCode process |
| useGlobalOpenCodeService | `lib/opencode/shared-service.ts:140`, `lib/opencode/lifecycle.ts:851`, `:1130` | `server/opencode_shared.blood`, `server/opencode_restart.blood` | same | OpenCode process |
| serverUpdateChannel | `lib/package-manager.ts:686` (`readUpdateChannel`) | `server/updates_adapter.blood:106: host.channel = update_text(update_snapshot("$profile/settings.json"),"serverUpdateChannel")` | same (stable/canary, default by version) | OpenCode process |
| skillCatalogs | `lib/opencode/skill-routes.ts:303`, `:358` | `server/skill_catalog.blood:140`, `:164` | same | settings itself |
| customProviderIcons | `lib/appearance/provider-icon-routes.ts:16` | `server/provider_choice.blood:36`, `:97` | same | settings itself |
| customProviderLogos | `lib/appearance/provider-logo-routes.ts:123`, `:137` | `server/custom_icon_store.blood:21` | same | settings itself |
| pwaAppName | `lib/appearance/pwa-manifest-routes.ts:243` | `server/static.blood:24` | same | settings itself |
| pwaOrientation | `lib/appearance/pwa-manifest-routes.ts:244` | `server/static.blood:33` | same | settings itself |
| githubClientId | `lib/github/auth.ts:557` | `server/scm_device.blood:31` | same (env > saved > default; default client id matches) | settings itself |
| githubScopes | `lib/github/auth.ts:566` | `server/scm_device.blood:35` | same | settings itself |
| gitlabClientId | `lib/gitlab/device-flow.ts:80` | `server/scm_device.blood:32` | same (hosted GitLab default hash matches) | settings itself |

Unsure / not verified: the extracted old-server limits for
`managedLocalTunnelConfigPath` are based on reading the code (no runtime probe);
`defaultGitIdentityId` on the receiving side of a cross-machine project clone is
only partially mirrored by Blood; and the two legacy rows (`apnsConfig`,
`vapidKeys`) are keys the old server reads from its settings document, but
whether the current old save path still persists them was not run (tests stub
them).

## What a person would notice, and the smallest fix

- **chatsDefaultModel / chatsDefaultVariant / chatsDefaultAgent (missing):** a scheduled task or chat created in the Chats folder silently uses the global defaults instead of the Chats-specific model/agent. Fix: in Blood’s schedule/session default resolution, treat the chats root as the Chats scope and read these three keys before the global `default*` values (`server/local_schedule.blood` / `server/session_defaults.blood`).
- **sessionReviewOfferEnabled (missing):** turning on “offer a review when work looks done” has no effect; no review card is offered after a work turn. Fix: add the offer to the session-work turn-end classifier and metadata patch, reading this key on the work path.
- **permissionAutoAccept (differs/missing):** per-session auto-accept/safety entries appear in the legacy API, but permission requests still ask; stored modes also stay in settings instead of moving into session metadata, and new chats do not get the default mode. Fix: add the permission hook to Blood’s OpenCode plugin config and drive `Runtime.background` on session events, as old `permission-auto-accept/{runtime,hook}.ts` does.
- **permissionDefaultMode (missing):** choosing Safety or Auto as the default mode in Settings still leaves new chats asking on first run; Blood reads only the admin policy copy. Fix: merge the saved setting through the policy/limit check in `server/permissions.blood` and apply it when a root session is created.
- **agentActionsToolEnabled (partly):** OpenCode and its plugin now follow the switch (default off). The project actions themselves belong to the agent tools group.
- **agentMemoryDreamingEnabled / agentMemoryDreamingModel / agentMemoryDreamingVariant (missing):** no automatic memory dreaming happens; only the “undo last pass” endpoint exists, so the switch and chosen model do nothing. Fix: add the dreaming scheduler (5-minute first delay, hourly check, memory tool must be on), reading model/variant overrides.
- **leadModelApprovalEnabled (missing):** turning off lead model approval never changes the lead instructions sent to models. Fix: pass this setting into the lead knowledge/context builder where old `session-knowledge/managed-runtime.ts:67` did.
- **browserProvider (differs):** choosing an extension browser provider still fails agent browser actions with 503 “Browser provider unavailable”; only builtin works. Fix: route non-builtin providers through the guest service proxy as old `browser-control/provider.ts` does, or reject the setting at save time if intentionally unsupported.
- **terminalShell / terminalLoginShells (missing):** changing the Linux shell or login-shell list has no effect on agent project actions because Blood does not run them. Fix: when adding project actions, pass these into terminal creation as old `project-actions.ts:204-205` does.
- **managedLocalTunnelConfigPath (differs):** a config file outside the home folder (or older/larger files) accepted by old is rejected by Blood; Blood also requires yml/yaml/json and a parsed hostname. Fix: relax Blood’s `tunnel_config` path/size/extension checks to old acceptance or make the new limits explicit in the UI.
- **managedRemoteTunnelPresets / managedRemoteTunnelPresetTokens (differs):** saving tunnel presets or their tokens through the settings API fails in Blood as an unserved field, while old saves them and updates the tunnel book. Fix: serve these two fields in Blood’s settings save path by writing the tunnel book (or migrate their edit path fully to the tunnel API).
- **outboundProxyUrl (differs):** saving a proxy URL returns 501 “This server runtime cannot apply a saved outbound proxy”, and an existing saved proxy is ignored for normal requests (only skill downloads use it). Fix: apply the saved proxy at startup and on change through the HTTP client dispatcher as old does, or remove the setting from web saving if unsupported.
- **publicOrigin (differs):** setting `publicOrigin` in settings no longer lets that origin through request security, passkey RP/origin checks, tracker links, or push subject; Blood uses only the env var (except account callbacks). Fix: read `settings.publicOrigin` in Blood’s access/passkey/tracker/push paths as old does.
- **machinePreviewDomain (missing):** remote browser preview through a custom domain is not available; Blood always uses `openchamber-preview.localhost` and returns `preview_not_local` away from the machine. Fix: add the domain preview listener and routing, reading `machinePreviewDomain` on the node preview route.
- **desktopLanAccessEnabled / desktopUiPassword (save differs):** in a normal web launch neither server uses the saved password/flag for access; Blood additionally refuses web saves with 403 “Desktop window required” where old accepts them. Fix: if web/desktop parity is wanted, allow the save only from the desktop shell and keep the runtime behaviour as is (or return the same success response old did).
- **isolatedSpacesEnabled (differs):** a saved `true` does not turn on isolated spaces; Blood returns 404/turns them off unless launched with `OPENCHAMBER_LOCAL_SPACES`. Fix: let the spaces host start from the saved setting at startup and on switch, as old `runtime.ts:2269` does.

## Left to other groups (checked 1 Jan 2027)

- Saved `outboundProxyUrl` acts for skill downloads, models.dev, usage and limits of the providers and the OpenChamber account. Pushes ignore it, as in the old server. Check account sync and share pages before you call them done.
- Saved `publicOrigin`: access and tunnels (`access.blood browser_proxy`, `access_image.blood local`), passkeys (`passkeys.blood`, `login.blood`: `public_origin` is always empty). Notifications, Linear and account callbacks already use it.

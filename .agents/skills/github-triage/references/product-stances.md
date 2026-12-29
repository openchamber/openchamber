# Product stances

Decisions the maintainer has made about what OpenChamber takes and what it leaves out. A request or change that matches a line here is decided: point at the line, with its reason. A stance changes only when the maintainer says so in the session; then edit the line in the same change.

Add a line when the maintainer decides something that will come up again: the stance, the reason in one clause, and the issue or pull request where it was decided.

Sections: Runtimes and backends, Platform scope, Localization, Composer, Chat, Sessions and sidebar, Source control and board, Agent tools, Extensions, Providers and quotas, Classification features, Releases, Contributions.

## Runtimes and backends

- OpenCode is the only agent runtime. No ACP, Pi, DeepSeek Harness or other backend: there is no gain now that OpenCode 2.x exists (#3654, #2010, #5700). A second backend doubles every session contract. Say that reason; OpenChamber is more than a UI for OpenCode.
- A feature idea is taken on its merits even where OpenCode owns the area. OpenCode is building blocks OpenChamber can rework or route around.
- OpenChamber features never change how OpenCode behaves for people using it outside OpenChamber: no account failover or other OpenChamber logic running inside plain OpenCode CLI or TUI use. A PR or idea that does is declined (decided in session, 2026-12-09).
- The supported remote setup runs OpenChamber and OpenCode on the same server. A local OpenChamber working on a remote OpenCode's filesystem is unsupported (#3113); small real bugs found in such reports still get fixed.
- Git is the only version control system. No jj, Lore or other backend (#5605).
- Sending a project to another machine is git-only: the machine clones the project's remote and takes the ignored files the person ticks. A folder that is not a git repository is not copied; Send explains that a project needs a git remote (decided in session).
- No live sync with other agent apps.
- External tools act on OpenChamber through files it watches, such as `settings.json`.
- The desktop window on its own local server never asks for the UI password: the password guards the server against browsers and other devices on the network, and the main process that starts the server already holds it. Remote hosts, the web and mobile keep the password and wait for it before showing cached data.
- Every secret card, a machine session's in the hub's window included, takes a typed secret only from a window that reaches its server over HTTPS, through the relay, or on localhost, so a secret never crosses the network in plain text. Anywhere else the card stays with its value fields locked, says what to do, and Decline still works ([#8962](https://github.com/openchamber/openchamber/pull/8962), [#9603](https://github.com/openchamber/openchamber/pull/9603)). A phone or desktop app on a plain-HTTP address whose saved connection has the relay sends the typed value over the relay alone, never over plain HTTP, and without a setting for it.
- An optional server capability never hardcodes a nonstandard endpoint, unless the maintainer names the path; the speech-server voice list is the one exception (#6482).
- A custom speech server's voices are read from `<base URL>/audio/voices` only, the path Kokoro-FastAPI, Speaches and LocalAI share; other servers keep the text field, and Custom… takes any voice. No speaker choice for now (#6482).
- The desktop server runs as its own process and keeps working after the app quits, by default and with no idle shutdown: defining idle while background jobs wake each other is a trap. Quitting never asks about it, not even the first time: the app just quits and the server follows the setting. Users stop it with Quit and Stop Server or Settings; administrators turn background off with `desktopBackgroundServer: false` in the policy file. Start at login starts only the server. Native notifications come from a separate notifier, on macOS for every notification. A user-started update restarts the server even while an agent works (decided in the server-process plan).
- **A plugin switch belongs to OpenChamber**: it covers every project of the OpenCode the app starts, and leaves the TUI, an external OpenCode and the user's config alone ([#6342](https://github.com/openchamber/openchamber/pull/6342)).
- **Desktop SSH on Linux asks before accepting an unknown host key**, the way SSH itself does ([#6822](https://github.com/openchamber/openchamber/pull/6822)).
- **Desktop on macOS declares Calendar and Reminders access**, so tools an agent runs can ask the user for it; macOS shows the prompt and the user decides ([#7384](https://github.com/openchamber/openchamber/issues/7384)).

## Platform scope

- Multi-tenancy, a second auth system and hosting infrastructure are built by the core maintainers only (#3438).
- Scheduled git sync of agents or dotfiles is a cron or launchd job on the user's side (#4323).
- A catalog of agents pulled from git repositories is declined as one company's need (#4501); it fits an extension. A bundle of agent, plugin and ready MCP server would be considered. Private skills catalogs exist (#4494).
- Several instances under one hub: later.
- The host Node.js floor does not follow Node security releases: patching Node is the host's job, and a hard gate in `install.sh` breaks installs on distros that ship the patch later. The desktop picks up patched Node through Electron updates (#8425).
- Isolated spaces are unfinished. Nothing else builds on them yet.
- **Mobile list sheets never raise the keyboard on open**, a tap on search does: the keyboard opens by itself only where text entry is the screen's main task ([#5345](https://github.com/openchamber/openchamber/pull/5345), `ThemeAppearancePicker.tsx`).
- **Server latency or heartbeat indicators belong on the Instances page**, never in Settings ([#6678](https://github.com/openchamber/openchamber/pull/6678)).
- **The dev-server preview on a phone is native-app only**: hosted mobile cannot reach the server's localhost, so the tab is not offered there ([#6884](https://github.com/openchamber/openchamber/pull/6884)).
- **Keep-awake "while working" holds the screen during a permission request**, and lets it sleep while a session waits on a PR, an extension or a background command ([#6913](https://github.com/openchamber/openchamber/pull/6913)).
- **Long lists in pickers scroll continuously with search**, rendering only visible rows; no page buttons ([#7072](https://github.com/openchamber/openchamber/pull/7072)).
- **An agent's keyboard action in the desktop browser may take real focus for that one action**, until the browser moves to its own `WebContentsView` ([#7074](https://github.com/openchamber/openchamber/pull/7074)).
- Notification vibration on Android is controlled by the system channel settings; the app links there and has no switch of its own ([#9332](https://github.com/openchamber/openchamber/pull/9332)).

## Localization

- Russian localization is declined because of Russia's war against Ukraine. The reply text is the *russian-locale* template in [PR templates](pull-requests.md#message-templates).

## Composer

- Up starts prompt history in an empty composer. Editing a recalled prompt returns the arrows to the editor. Skip entries with no text or restorable files. No toggle.
- **A composer action that rewrites the user's prompt** with a model is declined: mid-session the agent already sees more than an optimizer would. Say that, without pointing at extensions. The opt-in system-prompt optimizer in Behavior settings is a separate feature ([#3602](https://github.com/openchamber/openchamber/pull/3602)).
- Autocomplete: no resizing, no favorites, no word completion.
- The composer is moving off CodeMirror, so nothing new builds on CodeMirror.
- A quote is exactly what the user selected and is never widened implicitly.
- No usage timers that resend a prompt. Quota exhaustion is handled by a fallback provider or model and by switching accounts.
- Switching primary agents keeps each agent's own model and level by default. Keeping the model and level on screen instead is an opt-in setting (`keepModelOnAgentSwitch`); an agent that pins a model still brings it, and subagents keep their own ([#6058](https://github.com/openchamber/openchamber/issues/6058)).
- **Any file type can be attached; nothing is uploaded before Send.** A file the model can't read (a PDF for a model without PDF input, a ZIP, any other type) follows one rule: at Send it is saved where OpenCode runs and reaches the agent as a path. No per-type setting, no upload at pick time ([#7309](https://github.com/openchamber/openchamber/pull/7309)). `attachmentSaveMode` controls optional copies (`none`, `pasted-images`, `all`); unsupported input always takes the path fallback.
- Send goes to the model the composer shows. When the session's recorded model is gone from the live catalog (a disabled provider), Send uses the shown model and the session leaves Auto mode ([#7867](https://github.com/openchamber/openchamber/pull/7867)).
- **A Share from another app opens its new draft in the last-used project**, so the draft shows in the sidebar under that project and can be reopened; Chat only when there is no project ([#7323](https://github.com/openchamber/openchamber/pull/7323)).
- **Picking an agent or model writes nothing to the session until a message is sent**, and an unsent pick wins over a switch recorded on the session by a plugin, another client or a default change: per-pick writes litter the transcript with switch records ([#5901](https://github.com/openchamber/openchamber/pull/5901), `sync/selection-store.ts`). An unsent model pick also survives switching to an agent with a pinned model; a model restored from the session does not ([#5987](https://github.com/openchamber/openchamber/pull/5987)).
- **A send-time check against the server never blocks the send**: when the session read before `/compact` or a model-only form reply fails, the action still goes out with the picked model stated explicitly ([#6543](https://github.com/openchamber/openchamber/pull/6543)).
- **Shift+Enter on an empty list item ends the list** in the composer, removing the marker; a nested item outdents ([#6903](https://github.com/openchamber/openchamber/pull/6903), [#6900](https://github.com/openchamber/openchamber/issues/6900)).
- **A slash command sent while an agent's question is open waits for the answer**; the question is not cancelled ([#6960](https://github.com/openchamber/openchamber/pull/6960)).
- **Office files from outside the project offer "Attach as is" or "Convert to text"**; a file dragged from the Files panel stays an @-mention ([#7163](https://github.com/openchamber/openchamber/pull/7163)).
- **A slash command typed in another capitalization runs the command when exactly one matches**; an exact match wins, an ambiguous or unverifiable one is not run ([#8551](https://github.com/openchamber/openchamber/pull/8551)).
- **A queued message is retried automatically only when it provably never reached the server**; after an uncertain outcome it waits for the user ([#8537](https://github.com/openchamber/openchamber/pull/8537)).
- **Audio and video go to models that list them as input**, the rest as a saved path ([#8468](https://github.com/openchamber/openchamber/pull/8468)).
- **An attached video stays a chip in the composer**, with no thumbnail above the input; a click opens the player, and the sent message shows a poster ([#9454](https://github.com/openchamber/openchamber/pull/9454)).
- **Compressing a large video on the device is offered in the composer**: above the upload limit, and from 20 to 100 MB for models that take video directly ([#9457](https://github.com/openchamber/openchamber/pull/9457)).
- Attachments go up to 100 MiB and upload on Send with progress and Cancel ([#9326](https://github.com/openchamber/openchamber/pull/9326)).

## Chat

- In the focused transcript, plain Up/Down scroll and Alt+Up/Down step between prompts. No setting ([#4542](https://github.com/openchamber/openchamber/issues/4542)).
- An address written without a protocol becomes a link only as a lowercase host under `com`, `org`, `net`, `io`, `dev`, `ai` or `ua`, or as `localhost` or `127.0.0.1` with a port. Other endings stay text, because file names such as `README.md` and `main.rs` are valid domains; a new ending is added only when the maintainer names it (decided in session, 2026-12-10).
- Chat width has three values, Default, Wider and Full. Each re-wraps once per panel toggle.
- **The chat recap stays inline.** Keep the existing recap note without a separate overlay for its full text ([#8620](https://github.com/openchamber/openchamber/pull/8620)).
- **Subagent task labels stay focused on the task.** Keep agent identity in existing dedicated fields and avoid adding the agent name beside every task across chat and session surfaces ([#8712](https://github.com/openchamber/openchamber/pull/8712)).
- **A failed tool or subagent call stays failed** in the transcript; a new run of the child gives its own result. Core never parses a third-party plugin's private message format, because the plugin changes it without telling us ([#5548](https://github.com/openchamber/openchamber/pull/5548)).
- **Markdown export carries no tool calls**, and there is no multi-format export with its own viewer ([#5356](https://github.com/openchamber/openchamber/pull/5356)).
- **SVG in the Markdown preview draws on a white canvas in both themes** ([#6675](https://github.com/openchamber/openchamber/pull/6675)).
- **A saved turn image draws UI blocks as they appear on screen**; only extension frames keep their source ([#6799](https://github.com/openchamber/openchamber/pull/6799), [#6783](https://github.com/openchamber/openchamber/issues/6783)).
- **Activity stays open while its text is being commented on**, on the phone too ([#7250](https://github.com/openchamber/openchamber/pull/7250)).
- **No automatic "start Build?" prompt after a Plan turn**: a plan is rarely done in one turn, so the question after every turn is noise ([#6910](https://github.com/openchamber/openchamber/pull/6910)).
- Video generation gets status and Stop, inline playback, a shared Media gallery and a video model choice in settings ([#9325](https://github.com/openchamber/openchamber/pull/9325)).
- Rewinding only the conversation is allowed after a subagent ran: it changes that chat alone, keeps subagent conversations and files, and does not stop running subagents ([#9470](https://github.com/openchamber/openchamber/pull/9470)).

## Sessions and sidebar

- The chat follows a streaming reply with its spring glide. Landing each block at once was tried for CPU and looked broken in use; it and a setting to choose between the two are declined (`lib/scroll/DOCUMENTATION.md`).
- The chat has one activity view. What a turn hides can be brought back by a switch that is off by default (text between steps, all steps open); a selector of view modes (Compact, Show notes, Expanded) is declined ([#8251](https://github.com/openchamber/openchamber/issues/8251)).
- A send leaves the prompt above the composer with the previous answer in view, and the follow stops only where a reply taller than the screen starts. Placing the sent prompt at the top of the viewport with nothing following the reply shipped once and users read it as a bug; it and a setting to turn the follow off are declined, since scrolling up already releases it (`lib/scroll/DOCUMENTATION.md`).
- No cross-session message bus (#3757). Agents already send to and read other sessions through the `openchamber` tool.
- Chats are isolated sessions.
- Moving a session to another machine changes where the same work continues. The initiating window follows it, the source session is removed after confirmation, and old links point to the new place.
- Chats have their own defaults (Settings → Sessions → Chats: model, thinking level, agent) for every new chat, including chats an agent tool starts and chats from a scheduled task set to use session defaults. An empty field uses New sessions. VS Code reads the shared Chats values and has no Chats section of its own yet (a separate todo, #7226).
- No built-in Recent section. Users build their own sidebar sections, a Recent one included.
- In work rows show the project as an icon; the header and Work Status name it. Users give projects distinct icons.
- Cmd+P shows no session status dot; a separate overview view is the plan. No manual unread mark.
- The agent's todo list is not editable from the UI until OpenCode has an API for the current list.
- VS Code sessions enter In work only by hand.
- The pinned row above the chat is in the phone and tablet app only: no row on desktop, in a narrow desktop window, in VS Code, Mini Chat or a secondary chat column. It holds the chat's pinned messages and the notes and plans pinned to it. A note taken from another chat never shows in it, even when pinned here, and stays in Work status. A session on another machine shows pinned messages only, since its notes and plans are text copies (decided in session, 2026-12-19). An open chat search bar is drawn over the end of the row, as over the lead strip; the row neither hides nor moves for it (decided in session, 2026-12-20).
- In work lists only works that no shown section of the user's own lists (#6220); sections filtered by state and groups of projects take nothing, time filters do take. No per-section switch and no first-match order.
- A pinned work stays out of In work unless "Also in work" on Pinned is on, off by default and one value for all devices. Done on a pinned worktree never archives it.
- Notes and todos in project files are opt-in.
- A session an agent creates with `ownWork` is part of that agent's work: it nests under the agent's session in any folder, takes its done state from it, and nobody talks to it (no question tool, no secret cards, no waiting pages). The user takes one over only from the session's or worktree's menu; opening or writing in it changes nothing. Done on the agent while its workers run asks once: stop them or let them finish. Without `ownWork` a dispatched session stays the user's own root.
- A scheduled task's pre-run check ("Run only if") is a shell command, not a Code Mode script: it runs before any session exists, and the point is not to create one. Exit 0 with output runs the task with that output in the prompt; no output or exit 1 skips it; any other exit fails the run. Multi-step automations with code steps, approvals and triggers are durable workflows, a separate feature (decided 2026-12).
- The Workflows panel is a list (needs you, running, saved workflows, history grouped by workflow with the last 5 and "Show N more", no deletion besides keeping at most 500 finished runs per workflow) and a run with Progress, Result and Script; there is no Log tab. It shows in every project even with workflows off, as an empty state with Enable, except where enterprise policy forbids them. A finished run opens on Result, a failed one on Progress with the failed agent open; the wide panel's live-agents column shows only while the run goes. Run again uses the workflow file's current version; saved workflows declare args in meta for a form before a run (decided 2026-12).
- A workflow's `ask()` returns `{ choice, note }` always and pushes as soon as it is asked, even while other agents of the run still work. A question from a run started in the Workflows panel is answered in that panel (Needs you and the push open it); a run an agent proposed shows its question card in that agent's chat.
- The Scheduled Tasks target picker lists root sessions at rest and finds subagents only by search, each named as its parent's subagent; `ownWork` workers never appear (OPE-374, #6315).
- A hub never approves a synced loop on a machine: the loop's check and prompt run there, so it is approved only at that machine. A machine that does not advertise `node.schedule-approval.v1` would take a hub's enable as approval, so the hub refuses to turn on any of its tasks until it updates ([#8953](https://github.com/openchamber/openchamber/pull/8953)).
- The hub's Scheduled tasks page shows the paired machines' tasks and manages them fully, create and edit included, with phones as the main target (decided by the maintainer, 2026-12-17).
- Account sync carries a task deletion only as an explicit delete, recorded when OpenChamber deletes the task itself (the Scheduled Tasks UI or API, or a loop file taking it over). Deleting a task by hand from the config file no longer syncs its deletion: a task missing on disk cannot tell a person's delete from a removed checkout, and inferring it deleted tasks on every other device (Bohdan, 2026-12-18).
- A subsession in a folder outside every project (a removed worktree, a folder outside the projects) shows under its parent and opens through the parent's folder; its own folder is never registered. A root session there stays hidden, except one in a linked checkout that Git confirms belongs to a repository inside a registered folder: it shows and opens under that project in Projects, In work and search, unless the user declined its folder trust. A separate clone stays hidden ([#7343](https://github.com/openchamber/openchamber/pull/7343)).
- The agent's sidebar row shows no running/finished count of its `ownWork` sessions: they keep the row working and sit in its subtree.
- A child session's report or workflow report that a lead picks up while it works stays a row inside that turn's work, which folds once at the answer; a report that arrives after an answer opens a turn. Six small turns for one request with five reports read as noise (decided 2026-12).
- A lead decides what its `ownWork` sessions ask; it is never a proxy for their questions. Its digest's Needs you holds only the lead's own questions, never a count of its children's pending permissions or questions. A lead stays one session with a brief and a digest: no per-lead task tracker, groups of leads or lead workspaces.
- A lead's Chat shows only the conversation with the user: their messages, the lead's direct replies and what it published. Replies from background turns (after a child's report or a background command) stay in Activity, with no notice or row in Chat pointing at them; whoever wants the intermediate talk opens Activity. The lead's rules make it publish what the user needs from a background turn ([#8932](https://github.com/openchamber/openchamber/issues/8932), [#9052](https://github.com/openchamber/openchamber/issues/9052)).
- Between sessions, an idle session has answered: nothing an agent asked another session for waits on that session's subagents, workflow agents or `ownWork` sessions. Signals for the user and for review keep waiting on them, because the parent wakes again on each result: the "ready" notification, the extensions' `turn-finished` event and automatic review.
- Notification templates have a `{machine_name}` variable, so notices from two machines working in the same repository can be told apart ([#8956](https://github.com/openchamber/openchamber/pull/8956)).
- **Subagent error notifications are off by default.** They have their own setting, separate from subagent completion notifications, because the parent agent already sees the error ([#8967](https://github.com/openchamber/openchamber/pull/8967), replacing the rule from [#8792](https://github.com/openchamber/openchamber/pull/8792)).
- **A folder outside every project joins the projects only through OpenCode's folder trust**: an empty or already trusted config registers silently, anything else opens the trust dialog, and sessions of a declined folder never show in lists or open from notifications, links or launch restore. OpenCode runs plugin files and MCP servers from the folder ([#5809](https://github.com/openchamber/openchamber/pull/5809), `sync/session-admission.ts`).
- **Archiving or deleting a session takes its subagent and review sessions with it**; forks and promoted `/btw` sessions stay active, and a subsession restores on its own only while its parent is active ([#5665](https://github.com/openchamber/openchamber/pull/5665), `components/session/sidebar/DOCUMENTATION.md`).
- **Bulk Done covers the whole selection zone**, collapsed worktrees and runs included, and a complete work in the selection gets the ordinary work Done: archive-on-Done and the space stop apply ([#6545](https://github.com/openchamber/openchamber/pull/6545)).
- **A session may watch several pull requests at once**; Work Status lists them with Stop all ([#6684](https://github.com/openchamber/openchamber/pull/6684)).
- **Turning on repository storage for project notes and todos moves the existing entries there**; the user never lands on an empty list ([#6940](https://github.com/openchamber/openchamber/pull/6940)).
- **Workflow run data is not read while workflows are off** ([#6998](https://github.com/openchamber/openchamber/pull/6998)).
- **A tagged web notification that replaces an older one alerts again**, whatever its kind: a new question or permission request in the same session must not swap in silently ([#7151](https://github.com/openchamber/openchamber/pull/7151)).
- **A terminal tab started from a command in a reply never closes on its own**; the terminal auto-close setting is for project actions and plain terminals ([#7160](https://github.com/openchamber/openchamber/pull/7160)).
- **Marking a session read, or opening it, also clears its subagents' pushes**: their requests surface in the parent anyway ([#7274](https://github.com/openchamber/openchamber/pull/7274)).
- **Unsent answers in a question or form card survive a reload**, as long as a retried send can't answer twice ([#7182](https://github.com/openchamber/openchamber/pull/7182)).
- **Each notification switch means the same for every event**: "Enable notifications" controls only pop-ups in open OpenChamber windows; Web Push and phone delivery follow the push subscription and the per-event toggles, whoever sent the notification, an agent included ([#7381](https://github.com/openchamber/openchamber/pull/7381)).
- **Sessions in an external worktree that Git links to a repository inside a registered project show under that project** (Projects, In work, search); a separate clone and folders declined in folder trust stay hidden, as do other top-level sessions outside registered projects ([#7343](https://github.com/openchamber/openchamber/pull/7343)).
- Every manual session delete can be undone for 5 seconds, also after a confirmation ([#9301](https://github.com/openchamber/openchamber/pull/9301)).
- Moving a session to another machine offers a new worktree there, chosen by default when the existing checkout is busy ([#9230](https://github.com/openchamber/openchamber/pull/9230)).
- A session the classifier believes waits for the user shows in the sidebar section and in Overview, worded as a guess ("seems to wait for you") ([#9363](https://github.com/openchamber/openchamber/pull/9363)).
- Questions from agents are answered right on the Overview row; on phones every Overview row puts its details under the title ([#9328](https://github.com/openchamber/openchamber/pull/9328)).
- Whether open side panels are kept per directory or shared by all chats is one global setting for all panels, per directory by default; no per-panel pin ([#9367](https://github.com/openchamber/openchamber/pull/9367)).

## Source control and board

- Host text editors (an item's description, an edited comment) write at the body's type size and share one 12-line height cap; a 4-line comment box is too cramped ([#7726](https://github.com/openchamber/openchamber/pull/7726)).
- A board control that depends on the host's permission waits for the item's detail read instead of appearing and vanishing. A failed read keeps the controls, and only an explicit denial hides one; an issue's author without write access gets the single Close, without close reasons ([#7721](https://github.com/openchamber/openchamber/pull/7721)).
- The pull request picker filters on the host: status, people and up to 20 labels go to the host, with a hint at the cap. All stays the first status option ([#7722](https://github.com/openchamber/openchamber/pull/7722)).
- **Overview keeps its current scope.** Own PRs belong in Issues and PRs. Keep Needs you for items that require action, such as a PR awaiting your review ([#8664](https://github.com/openchamber/openchamber/pull/8664)).
- **"Last turn" in Changes always means the latest turn.** Opening an older turn's diff from a file chip marks that selection separately; it never relabels or recounts "Last turn" ([#7305](https://github.com/openchamber/openchamber/pull/7305)).
- **Gitea and Forgejo are first-class source-control providers** (`packages/web/server/lib/gitea`, `forgejo`); their PRs are reviewed like GitHub and GitLab ones.
- **Every Git network transfer gets its own audit entry** (kind, endpoint fingerprint, transport reference) before it starts, including endpoints found after planning such as nested submodules ([#6011](https://github.com/openchamber/openchamber/pull/6011), `lib/git/network-operations.ts`).
- **A Walkthrough base an extension opens with becomes the remembered base**, the same as a manual pick ([#7144](https://github.com/openchamber/openchamber/pull/7144)).
- The Merge button follows every GitHub branch rule: required reviews, checks and the merge queue, also for accounts allowed to bypass them. Bypassing is done on GitHub ([#9254](https://github.com/openchamber/openchamber/pull/9254)).
- Git blame for the current line in Files is off by default, with a switch in Git settings ([#9346](https://github.com/openchamber/openchamber/pull/9346)).
- The file menus in the tree and of an open file share their actions. Opening in the default app lives in the "Open in desktop app" submenu, and an open file can be revealed, renamed and deleted from its menu ([#8992](https://github.com/openchamber/openchamber/pull/8992), [#8993](https://github.com/openchamber/openchamber/pull/8993)).

## Agent tools

- Code Mode stays on for every model, with no setting to turn it off and no per-category toggles (#6608). Per-tool on and off settings stay. A model that struggles gets clearer session guidance.
- Agent tools are split by subject, with no per-action toggles.
- OpenChamber never reads, detects or writes another plugin's private state files, such as oh-my-openagent's. An extension can.
- No inference debug dump.
- One tool per job: while an OpenChamber tool is on, the OpenCode built-in that does the same job is disabled in the managed config (`opencode.tool.image-generate` for `openchamber_image`, `opencode.tool.automation` for `openchamber_schedule`).
- **Retry never reverts.** A revert restores every file that changed in the folder during the turn, whoever changed it, so a one-click retry built on revert silently undoes other sessions' and the user's edits ([#5997](https://github.com/openchamber/openchamber/pull/5997), [#6005](https://github.com/openchamber/openchamber/issues/6005)).
- **Inside an isolated space, secret.run offers only one-run and ten-minute keeping**; persistent saving is host-only ([#7101](https://github.com/openchamber/openchamber/pull/7101)).
- The short description an agent gives a shell command stays in the language of the conversation, not the interface language ([#9341](https://github.com/openchamber/openchamber/pull/9341)).

## Extensions

- A tool for one user's niche, such as a worktree scratchpad, is an extension.
- Extension contributions are declared independently of each other (#6313).
- **Usage and quota for third-party plugins and tools** (CLIProxyAPI, Antigravity) go to extensions; close with that pointer. Fixes to built-in providers (Copilot, Zen, Kimi) stay in core ([#4986](https://github.com/openchamber/openchamber/pull/4986), [#5674](https://github.com/openchamber/openchamber/pull/5674)).
- A theme editor is not built into core: it is an extension, Theme Studio, built in-house ([#3712](https://github.com/openchamber/openchamber/issues/3712)). A PR that adds a theme editor to core closes with a pointer to it ([#7816](https://github.com/openchamber/openchamber/pull/7816)).
- A custom theme is declarative data only: colors, one background picture (never a video) with its dim and fit, a corner scale, up to two font files, and a fixed, documented set of options per part. No CSS in themes and no selectors into the markup: the UI is moving to a renderer without CSS, and a theme must survive that unchanged. A new look a theme wants is a new part option, added to the format. The VS Code extension follows VS Code's theme and gets none of it. Agents make themes through the `/new-theme` command and its skill, writing the file directly, with no theme tool. Keep per-component geometry in components so layout changes preserve imported themes (#5305).
- A theme may declare values per app state (activity of the open session, the selected agent, time of day), and the app applies them; the root attributes behind this are internal, not a styling API. No animated backgrounds and no sounds in themes.
- No per-project themes. Themes style the sidebar's session rows through the `sessionRow` part options instead.
- The new-session screen gets no theme part of its own: it is one surface with the chat, which the composer moves down into on send.
- A theme with its image and fonts installs from one archive file, dropped into Settings or opened from an install button on the website through an `openchamber://` link.
- An extension's part of OpenChamber's own screens, such as its options on its Settings page, is declared by the extension (fields, switches, tabs) and drawn by the host with its own controls. No extra iframes there ([#7125](https://github.com/openchamber/openchamber/issues/7125)).
- A host capability over providers covers all of them; the extension filters to the ones it wants. No per-provider lists in the manifest for reading or switching accounts ([#7303](https://github.com/openchamber/openchamber/issues/7303)).
- Extensions do not write the user's model preferences, such as the order of favorites ([#6745](https://github.com/openchamber/openchamber/issues/6745)).
- `contributes.links.urls.origin` takes a subdomain wildcard (`https://*.example.com`) that matches subdomains at any depth but not the apex, with no public-suffix check; an exact origin wins over a wildcard. One extension can then serve a service whose tenants each get their own subdomain ([#7621](https://github.com/openchamber/openchamber/pull/7621)).
- A control that opens an extension's panel, such as a tool card's `card.open` button, shows only where that panel can open. On the phone it requires `panel.mobile`. For a rail panel it is hidden in Mini Chat, outside the extension's folders, without a chat or project in view, or when the card's session folder differs from the view. Dialog controls do not inherit those rail-only restrictions. A button that only explains why nothing opens is noise on every card ([#7994](https://github.com/openchamber/openchamber/pull/7994)).
- **A pending extension wait can change its label without waking the session.** A check can return the new label with `fired: false`; clients see the updated label while the wait stays pending ([#8784](https://github.com/openchamber/openchamber/pull/8784)).
- **Extension wait stop notices are opt-in and explicit.** Notify the opted-in provider once per removed wait after Stop or Stop All in chat or the agent's `wait.stop`. Automatic cleanup stays silent ([#8785](https://github.com/openchamber/openchamber/pull/8785)).
- **An extension reads the host OpenCode through a fixed list of routes**: writes, config, RPC and future routes are refused on the server, because a single permission must not hide full API access ([#6376](https://github.com/openchamber/openchamber/pull/6376), `guests/opencode-provider`).
- **Extension folder limits hide the extension's UI in other projects**; its service and agent tools stay global for now ([#7191](https://github.com/openchamber/openchamber/pull/7191)).
- An approved extension may draw a widget in place of a link in a reply, including one whose click runs the extension's action ([#9338](https://github.com/openchamber/openchamber/pull/9338)), and may color tool call labels with any theme tone ([#9302](https://github.com/openchamber/openchamber/pull/9302)). Without such an extension replies and labels stay as they are.

## Providers and quotas

- The model picker stays uncluttered: no thinking level on every row (the hovered row and the composer show it) and no account switching inside it ([#6181](https://github.com/openchamber/openchamber/issues/6181), [#7035](https://github.com/openchamber/openchamber/issues/7035)).
- A provider-requested retry wait is respected (OpenCode caps it at 15 minutes); no setting or button to retry sooner ([#6014](https://github.com/openchamber/openchamber/issues/6014), [#5224](https://github.com/openchamber/openchamber/issues/5224)). OpenChamber never shortens `Retry-After` or wakes the wait (#6024, #6029).
- An agent wrapped as a model provider (Hermes and the like) gets no special handling of its nonstandard stream events; its integration translates them into events OpenCode understands ([#5604](https://github.com/openchamber/openchamber/issues/5604)).
- Several accounts for search providers wait until OpenCode supports them ([#7034](https://github.com/openchamber/openchamber/issues/7034)).
- New custom providers default to Automatic on OpenCode 2.6+; existing manual providers stay Manual. Manual keeps one-time model prefill (#4193). Enterprise mode refuses both setup paths.
- OpenRouter OAuth goes directly through OpenChamber, without a wrapper service.
- Stats shows the cost OpenCode recorded. No estimated cost for subscriptions from catalog prices: real per-request prices differ per model, so an estimate would be invented ([#7152](https://github.com/openchamber/openchamber/issues/7152)).
- Stats periods: the fixed chips plus one custom from–to date picker. No billing-cycle presets, since every provider counts its cycle differently ([#6996](https://github.com/openchamber/openchamber/issues/6996), [#6184](https://github.com/openchamber/openchamber/issues/6184)).
- Model prices come from models.dev. A provider's wrong or temporary price is fixed upstream with a PR to models.dev, not with provider-specific code here ([#6559](https://github.com/openchamber/openchamber/issues/6559)).
- The Usage section in Work Status stays text-only; bars live in Settings → Usage ([#7600](https://github.com/openchamber/openchamber/issues/7600)). Session cost appears in the header next to context only when a cost is known, with no empty slot ([#5975](https://github.com/openchamber/openchamber/issues/5975)).
- The sidebar footer stays quiet: no version or stats indicators. Stats is under Pages, the version in Settings → About, and the footer's update badge covers updates ([#6242](https://github.com/openchamber/openchamber/issues/6242)).
- No built-in Google, Gemini or Antigravity quota. The numbers exist only behind Google's internal `cloudcode-pa` APIs, reached with the user's Antigravity or Gemini CLI sign-in, and section 6 of the [Google Antigravity Additional Terms of Service](https://antigravity.google/terms/) makes third-party software using that sign-in grounds for suspending the user's Antigravity and Gemini CLI accounts. Removed in 2026-11.
- **Usage estimates without an authoritative provider source** are declined: a guessed limit is wrong in ways users act on ([#5238](https://github.com/openchamber/openchamber/pull/5238)).

## Classification features

Features that send a question to a classification model.

- Wanted: a provider error mapped to one known class with one concrete action button.
- Declined: collapsing noisy tool output, semantic search in settings, skill or command chips, a stuck-agent detector, a "said done but wasn't" check, automatic review on completion, automatic pick of a pull request remote, and anything that sends diffs or code. Changed files are not a done signal, because agents share one checkout.
- One call per turn at most, with questions batched into it. Each feature has its own setting and is off until the user turns it on.
- Criteria are general common sense, never phrases taken from one user's messages.
- Safety net: a write to the agent's own pull request (open it for its branch, edit title, description or draft state, upload its screenshots to a secret gist) runs without a card when classified as `own_pull_request`. The server does not prove ownership, and a decision shared across sessions for the same write is fine: a PR write is easy to undo. Comments, merges, closes and other people's repositories still ask (decided by the maintainer, 2026-12-11).
- **Safety Net works the same whichever classifier provider is picked**: a provider that can only judge some requests does not get its own auto-approval mode ([#7611](https://github.com/openchamber/openchamber/pull/7611)).

## Releases

- 1.x is not maintained. Users of a plugin that only supports 1.x ask its author to port it to OpenCode 2.x.
- Update notes live in Settings > About.

## Contributions

- A pull request needs no accepted feature request to stay open. One with no issue, or linking a request that is not `accepted`, goes through the normal triage round, which judges the feature on its merits and brings the maintainer only a real product question. The only automatic close is an outside PR that links an `in-house` issue (decided in session, 2026-12-09).
- **Evidence files** (screenshots, logs, recordings) never land in the repo; evidence lives in the PR body, and `pr-checks.cjs` labels a branch that carries them `evidence-in-branch`.

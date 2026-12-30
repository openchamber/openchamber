# Changelog

<!-- Legacy copy for app versions up to 1.22.1, which fetch this file for their update notes. Generated from changelog/*.md while it exists; delete it after 2026-09-19 and nothing will recreate it. -->

## [2.12.1] - 2026-12-26

### New

- Files: open the current file's menu to reveal it in the file manager, rename it or delete it (thanks to @gaojunran).

### Improvements

- **Performance across the app:** Chats open faster and scroll more smoothly. The sidebar stays responsive with many agents running, large Git diffs reopen faster and the server does less work when idle.
- **Suggested replies:** Chat highlights the agent's question and offers up to 3 replies. Click one to send it immediately. You can turn suggestions off in Settings.
- **Video in chat:** Click a preview in a sent message to play the clip. Before you send, you can compress large videos on your device in supported browsers (thanks to @mv2sa).
- Chat: switching back takes you to the message you were reading. If you were at the bottom, you'll see the latest reply, even if it finished while you were away.
- Chat: find the latest session recap in a collapsible section of Work status. It stays there after the suggested replies disappear.
- Chat: a running script shows its current action on one line. Expand it to follow individual calls. It stays open when the script finishes.
- Chat: the input clears sooner after you send a message. The sidebar highlights the session you pick right away.
- Changes: long file lists open faster. Reopening a diff or a side chat soon after closing it brings it back with your scroll position intact.
- Files: both file trees now offer the same actions for the same file. Reveal in Finder only appears for files on this Mac (thanks to @gaojunran).
- Chat: check whether the model can take a video before sending it. If the agent gets a file path, the message includes clip details (thanks to @mv2sa).
- Mobile: autocorrect works in notes and other prose fields. Command templates keep exactly what you type (thanks to @rmk40).
- Machines: the address used by the current window is marked in the list (thanks to @dancvv).
- Providers: open your saved OpenCode accounts from OpenCode Go (thanks to @dancvv).
- Sessions: Rename with AI is available when the session's own model can write the title.
- Desktop: the first update check no longer holds up the app while it looks for your package manager (thanks to @IbrahimKhan12).
- Server: startup is faster on the web and from the CLI. The server does less work when idle, and Relay uses less bandwidth when several sessions are active.

### Fixes

- Linux: when the system runs out of file watchers, OpenCode keeps responding. The app shows how to raise the limit while live file updates are unavailable.
- Chat: switching sessions mid-reply could briefly show blank space, replay text or leave a question from the previous session on screen. Side chats now keep their own session and reading position.
- Files: unfinished comments survive switching files, views and chats. Sending while you're still editing a comment includes the latest text (thanks to @euandalley).
- Changes: when an agent edits a file, the open diff and comment stay in place. A file with an unfinished comment stays listed even if its last change disappears.
- Chat: you can rewind just the conversation even if subagents ran after the message (thanks to @BryanTheLai).
- Chat: dropping a folder from your file manager mentions its path. Links to changed files outside the worktree open again.
- Chat: local and private video clips play over Relay and through mobile connections (thanks to @mv2sa).
- Chat: reverting a turn clears its recap, and a fork no longer shows the parent session's recap.
- Desktop: the progress indicator could keep the CPU busy at fractional display scales (thanks to @KonTy).
- Desktop: dictation and live updates in extension panels work through the desktop proxy again (thanks to @moynzzz).
- Desktop: the command palette opens in the separate Tools window (thanks to @Hritik-Kumar-dev).
- Desktop: copying images works inside sandboxed frames and frames from another site (thanks to @KonTy).
- Desktop: a failed update no longer marks the version as skipped. On macOS, a failed notification no longer blocks later ones.
- Mobile: the app reconnects after the desktop restarts and keeps trying if the server comes back after the initial checks.
- Mobile: on iPhone and iPad you can scroll through every page of a PDF. Pinching to zoom no longer redraws the pages twice (thanks to @KonTy).
- Mobile: tap a line number once to start a comment. You can also choose a custom project color on your phone.
- Mobile: collapsing `/btw` no longer leaves the bottom of the chat covered (thanks to @Naputt1).
- Android: the launch screen matches your theme. Downloads with long names in non-Latin scripts now save correctly (thanks to @KonTy).
- Secrets: typed secrets require HTTPS, a local connection or Relay. On plain HTTP, a paired phone or desktop can send the value through Relay (thanks to @JosueGalRe).
- Machines: signing in, pairing and renewing access stay with the server you chose, even with several windows open. Provider account changes apply to the machine shown in Settings.
- Desktop: if a different server ID answers at a saved address, the machine list asks you to sign in again and keeps the saved token on your device.
- Machines: pairing the same machine again updates its saved entry without adding a duplicate.
- Machines: sessions on another machine show a warning when a safety check fails (thanks to @sergiopadure).
- Machines: on Windows and macOS, a difference in capitalization no longer prevents a project folder from matching. The sidebar names projects found only on another machine (thanks to @KrishnDhola).
- Sessions: automatic cleanup runs separately on each host and leaves sessions on added machines alone (thanks to @sergiopadure).
- Sessions: archiving a session while it works no longer loses its answer. If you give it more work, it reports back again (thanks to @sergiopadure).
- Squads: interrupted commands no longer leave work claimed indefinitely. Stopped checks and disconnected workers show their current status.
- Notifications: goal updates respect your notification settings. Squad workers stay silent and remote subagents follow the subagent switch.
- Notifications: deleting a session clears its pending push notification records (thanks to @heyitsmass).
- Overview: a session could appear twice while the list was changing, and section headings could shift in height (thanks to @sergiopadure).
- Git: Changes shows files even while an agent keeps editing them. Tab reaches files outside the visible list, and focus moves to the next file when a row disappears.
- Git: opening a bare repository explains why there's no checkout instead of checking forever (thanks to @KonTy).
- Git: remote commands over SSH work again on Windows (thanks to @KrishnDhola).
- Git: commit diffs show the previous version of renamed images. Code after a multiline string gets the right colors even when the string starts above the diff.
- Git: history actions and integration accept full commit IDs in SHA-256 repositories.
- Source control: issue and pull request links open beside the chat even in folders without a Git remote (thanks to @ekisu).
- Reviews: editing a pending GitLab comment works again. Gitea finds a pending review beyond the first page. Walkthroughs can open linked pull requests from unrelated repositories.
- GitHub: repository names match regardless of capitalization. Hitting a rate limit on one Enterprise host no longer pauses requests to other hosts.
- Providers: a failed summary only counts against the account that tried to generate it (thanks to @KrishnDhola).
- Usage: Cursor shows the reset time. Errors identify which service timed out or needs you to sign in again. Credential checks use your saved proxy.
- Voice: muting the microphone lets the agent finish speaking. Local read-aloud respects the CPU thread count you set (thanks to @MerlinB).
- Browser: an action that timed out could still run later (thanks to @KonTy).
- Browser: custom viewport sizes stay editable. Retrying a failed tunnel acts on that tunnel, and closing a preview while it connects stops the connection.
- Tunnels: configuration paths can contain spaces. Starting another tunnel no longer stops the current one if the new request fails. ngrok links point to the requested port.
- Workflows: after the computer sleeps through several scheduled runs, the workflow runs once. Queued one-time tasks respect the concurrency limit.
- Settings: switching projects keeps unfinished edits and shows the right worktrees. Renaming an agent preserves its mode, and duplicating a skill copies its contents.
- Settings: the MCP editor keeps saved secrets hidden and preserves OAuth fields. Plugin edits stay open when the identifier changes, and cleared options stay cleared.
- Settings: permission counts include global `opencode.jsonc` rules. Plugins installed from SSH, `owner/repo` or `file:` addresses are recognized.
- Extensions: signing in no longer discards settings you edited while waiting. You can save a corrected sign-in client.
- Passkeys: you can cancel setup from the unlock screen. On plain HTTP, the app explains why you need HTTPS.
- Projects: folders whose names differ only in capitalization can be added separately on case-sensitive filesystems. File operations preserve leading and trailing spaces.
- Project knowledge: a memory correction goes to the project where you typed it, even if you switch projects before it saves.
- Isolated spaces: chats survive a gatekeeper shutdown. Moving a session between machines also handles unusual file names.
- Windows: the terminal opens in folders with dollar signs or curly quotes. The app finds development servers listening only on IPv6 localhost.
- Linux: desktop shortcuts preserve special characters in paths. The "Open in" menu lists only installed editors.
- OpenCode: shell commands containing many asterisks could freeze the server (thanks to @nieuwoudtza).
- OpenCode: agent shell commands no longer inherit OpenChamber's `NODE_ENV` setting (thanks to @KonTy).

### SDK

- Panel controls: `mountList` clears selections for removed rows. `mountTextField` shows its helper text again when you clear an error.
- Guest panels: `check-guest` checks page entry points without mistaking file patterns or display text for pages.

### Misc

- Bundled OpenCode: `OPENCHAMBER_HISTORY_PACK=1` compresses inactive session history. It's off by default. Other OpenCode clients see placeholders for compressed content until you unpack it.

## [2.12.0] - 2026-12-24

### New

- **Sessions:** Deleted the wrong session? Click Undo within 5 seconds and it comes back. (thanks to @IbrahimKhan12)
- **Sidebar:** See which sessions ended with a question for you. Add the "Waiting on you" state to a sidebar section or find them on Overview. (thanks to @sergiopadure)
- Chat: Videos the agent generates play right in the chat and appear under Media in Work status. You can choose the default video model in Settings. (thanks to @mv2sa)
- Chat: When Enter steers the agent, press Ctrl/Cmd+Enter to queue that message for later. When Enter queues, the same shortcut steers. (thanks to @unadamlar and @calebchongc)
- GitHub: Admins can merge a pull request past branch rules. Choose "Merge past branch rules…" in the merge menu to see what will be skipped before you confirm.
- Files: See who last changed the current line, when and in which commit. Turn on "Show line blame" in Settings → Git. (thanks to @nycanshu)
- Machines: Choose an icon for each computer.
- Linux: The window can have a frosted glass look on Wayland desktops that support blur. Turn on Window transparency in Settings → Appearance. (thanks to @Phototonic)

### Improvements

- **Chat:** Attach files up to 100 MiB, such as screen recordings. They upload when you send the message, with progress and a Cancel button. (thanks to @mv2sa)
- Overview: Answer an agent's question right on its row, without opening the session. (thanks to @sergiopadure)
- Machines: When the other computer has uncommitted changes on the same branch, you can move your session there into a new worktree. (thanks to @mv2sa)
- Settings: Add or replace saved secrets yourself. Agents can see their names but never their values. (thanks to @JosueGalRe)
- Workspace: Keep the same side panels open as you move between chats. Turn off "Remember open side panels for each folder" in Settings → General. (thanks to @Quelaan1)
- New chat: Choose the project and branch right in the heading above the message box.
- Chat: Subagent chats show their agent, model and branch, with a link back to the lead. (thanks to @mv2sa)
- Leads: See how full each agent's context is and how often it was compacted when it reports back.
- Leads: A model you agreed to stays agreed for the whole session, so the lead asks less often. Approving a plan no longer counts as approving its models. (thanks to @foundryseven)
- Squads: A worker that gets stuck can ask the lead for another agent's help.
- Squads: The dependency view shows each task's status and progress.
- Files: The editor highlights the line your cursor is on. (thanks to @tin-trinh)
- Desktop: Computers you've paired appear in the machine switcher before you sign in to them.
- Desktop: When an update can't download, the update window tells you why.
- Voice: Settings warns that OpenAI's speech model shuts down on January 6, 2027. When OpenAI or Custom can't read a message aloud, you see the reason. (thanks to @sergiopadure)
- Git: Typing a commit message stays fast with many changed files. (thanks to @IbrahimKhan12)
- Git: Projects with many repositories use far less processor time while agents work. (thanks to @sergiopadure)
- Archive: Searching a large archive is faster. (thanks to @herbkk)
- Machines: Remove one saved address and keep the computer's other connections. (thanks to @40960)
- Android: Open the system settings for notification sound and vibration from Settings → Notifications. (thanks to @Naputt1)

### Fixes

- GitHub: Merge now follows branch rules and the merge queue. If checks are still running, the pull request waits and joins the queue when they pass. (thanks to @oalvsan)
- Chat: Attaching a file to a message you'd left unsent no longer erases its text and files.
- Mobile: Switching apps right after you send a message no longer shows a false "failed to send" error. (thanks to @dancvv)
- Chat: Permission cards no longer go missing after a reconnect. (thanks to @KonTy)
- OpenCode Zen: Long chats on free models can be compacted again after the agent has used the shell. (thanks to @KonTy)
- Agents: The app no longer freezes for seconds when you have many agent files. (thanks to @IbrahimKhan12)
- Chat: Messages sent while OpenCode is still starting wait for it instead of failing with "Connection lost". (thanks to @KonTy)
- Leads: Replies, questions and blockers that come up while a lead works in the background now reach you in Chat. (thanks to @tuandinh0801)
- Waits: Timers and pull request watches no longer disappear without waking the session. (thanks to @mv2sa)
- Machines: Waits set by sessions on another computer are visible, and you can stop them. (thanks to @JosueGalRe)
- Squads: Workers no longer start with a nearly full context when you have many MCP tools connected.
- Archive: Archived sessions show their tool results, model and context again. (thanks to @gaojunran)
- Git: Dynamic diff layout works in the Changes panel. Modified files open side by side in a wide window.
- Chat: Clicking a short file link opens the right file or tells you why it can't. (thanks to @IbrahimKhan12)
- Trust: The question about a folder's OpenCode configuration stays open while you type or click elsewhere. "Review and trust" also responds on the first click. (thanks to @ShalokShalom)
- Trust: Declining a folder no longer pauses the project its session came from.
- Trust: Large repositories no longer ask you to approve the same OpenCode configuration again. (thanks to @army113)
- Browser: Agents can use the built-in browser while its panel is closed. (thanks to @sergiopadure)
- Desktop: A stuck restart no longer keeps the app open or blocks Windows from shutting down. (thanks to @dancvv)
- Updates: When a check for updates fails, About says so instead of "Up to date". (thanks to @IbrahimKhan12)
- Scheduled tasks: Edits you make while a task is running are no longer lost.
- Scheduled tasks: Run now restores an archived session and runs the task in it. (thanks to @herbkk)
- Account sync: Removing a checkout on one computer no longer deletes its scheduled tasks on the others. (thanks to @JosueGalRe)
- Goals: Resuming a goal uses the model you just picked. (thanks to @starflowerH)
- Limit failover: The session keeps its model when only its summary hits a usage limit. (thanks to @sergiopadure)
- Composer: Typing right after an attached issue or a shared page link no longer drops the attachment. (thanks to @dancvv)
- Composer: You no longer get warnings about files attached in another chat. (thanks to @mv2sa)
- Sidebar: Chats from another computer appear under Chats. (thanks to @LynxMeng)
- Sidebar: The + on a project shared between computers starts the session on the computer you used last. (thanks to @LynxMeng)
- Sidebar: Finished sessions no longer vanish when their worktree moves to In work. (thanks to @Shivamku19)
- Sidebar: Hovering over a session shows its project's own icon instead of a plain folder. (thanks to @Enrique-Groeneveld)
- Sidebar: Worker sessions show their own branch. (thanks to @mv2sa)
- Sidebar: A session shows as active while its /btw chat is running. (thanks to @Naputt1)
- Git: Projects on another computer list all their nested repositories. (thanks to @CypressVillage)
- Git: You can compare a branch with its own remote copy. (thanks to @gaojunran)
- Git: A repository with no commits shows an empty history instead of an error. (thanks to @tuandinh0801)
- Worktrees: Archiving a very large worktree no longer freezes the window. (thanks to @jeffschwane)
- Worktrees: Repositories with dozens of submodules no longer time out during setup. (thanks to @LynxMeng)
- GitHub: A GitHub outage no longer shows your account as disconnected. (thanks to @gagan-baghel)
- Trackers: Session status comments post again from the desktop app. (thanks to @Vikin-A1l)
- Chat: You can add selected text to notes from a session on another computer. (thanks to @Shivamku19)
- Voice: Local voices play on phones when you tap Preview or Read aloud. (thanks to @IbrahimKhan12)
- Voice: When a dictation model doesn't work with OpenCode, the message tells you to pick another one. (thanks to @miladjs)
- Mobile: You can switch to another server when the current one runs an unsupported OpenCode version. (thanks to @IbrahimKhan12)
- Mobile: Long-pressing another file in Files replaces the open menu instead of stacking a second one. (thanks to @chiamsun)
- Android: The last items of long menus no longer hide behind the navigation bar. (thanks to @KonTy)
- Agents: Renamed agents show their display name everywhere. (thanks to @mauriciozaffari)
- Chat: Click the line beside expanded activity to collapse it again. (thanks to @kingwatam)
- Chat: The comment box on a quote stays open when you move the pointer to it.
- Files: Videos in replies play again, and Ctrl/Cmd+F works after you click a file's tab. (thanks to @mv2sa and @MFA-G)
- Terminal: Pasting while the Ctrl quick key is on pastes the whole text. (thanks to @DeryFerd)
- Linux: You can use Ctrl+backtick in shortcuts. (thanks to @CypressVillage)
- Workspace: Press Escape to cancel dragging a panel. The docking overlay no longer gets stuck on screen. (thanks to @rishavnandi)
- Memory: Automatic cleanup includes memories from chats outside projects. (thanks to @chekolyn)
- Usage: Zhipu team plans show their limits. (thanks to @BD7PIL)
- Usage: History moves with a session to its new project, and local models no longer show made-up prices. (thanks to @Vikin-A1l and @Shivamku19)
- Work status: Subagent costs are no longer cut off under Context. (thanks to @HewJhong)
- Providers: Saving an older custom provider no longer makes its requests fail over a prompt cache setting. (thanks to @dancvv)
- Docker: Stopping the container shuts OpenChamber down cleanly instead of cutting off running work.
- Docker: Servers managed by Supervisor restart on the new version after an update. (thanks to @dancvv)
- Server: Updating a systemd server waits while a session's shell command is still running. (thanks to @mv2sa)
- Server: Restarting OpenChamber no longer resets other OpenCode plugins. (thanks to @Movoid)
- Server: Code Mode works on Node 22. (thanks to @foundryseven)
- Server: Opening a terminal on Alpine Linux no longer crashes the server. (thanks to @qixuancao)
- CLI: `openchamber update` works behind a company proxy or antivirus that inspects HTTPS. (thanks to @IbrahimKhan12)
- CLI: Tunnel commands with `--dry-run` no longer make real changes. (thanks to @IbrahimKhan12)
- Security: Private relay blocks requests that try to reach paths outside OpenChamber. (thanks to @DeryFerd)

### SDK

- Chat: Use `inlineWidgets` to replace matching links in replies with small live widgets, such as a pull request's title and status. (thanks to @tarqu1n)
- Chat: Use `toolAccents` to color tool labels by agent or theme tone. (thanks to @mv2sa)

### Misc

- OpenChamber now includes OpenCode 2.6.7.

## [2.11.2] - 2026-12-22

### New

- **Squads:** Agents can message each other while they work. Open a task in the lead panel to see what's blocking it, how long it ran and which files the agent attached to its report.
- Getting started: The first launch walks you through choosing a model and opening a project. Replay the tour from Settings → About.
- Chat: Copy a model ID from the picker without switching models. The copy includes the provider and the thinking variant shown in the picker.
- Leads: To let a lead choose models on its own, turn off "Ask before choosing models in Lead mode" in Settings → Chat → Assistance → Leads.

### Improvements

- **Pages:** Filter the list to see pages you shared or pages others shared with you. See which ones need a reply, compare answers side by side and archive pages you're done with.
- **Work status:** Cards keep active work and requests for you in view. Expand a list to see older results. Drag providers into your preferred order under Usage, where each shows its tightest limit.
- Desktop: Track update downloads and restart from the sidebar. When you quit, automatic installation waits if the background server is still busy.
- Pages: Open a shared page to reply or ask your agent about it. When adding a page, you can switch apps to copy the PIN without losing the link.
- Chat: Page links stay in place when you edit queued messages or bring back an earlier prompt.
- Leads: Overview groups active and completed tasks separately. Open a task to read the conversations of the agents who worked on it.
- Search: Searching long conversations and large session lists takes less time.

### Fixes

- OpenCode Zen: Free models could reject a chat message with a 429 error even when you had quota left.
- Lead mode: Chat now shows the secure input card when a lead is waiting for a password or API key.
- Privacy: Chat keeps private hostnames on your device when showing link icons. Enterprise mode skips external icon requests for all links.
- Windows: Closing a terminal now releases its resources even when the command produced no output.
- Work status: Cards no longer jump several times when you switch sessions. The Session card stays hidden when it's empty.
- Sidebar: Worktree icons no longer disappear when you set row actions to always show.
- Themes: The workspace background now continues across the header, sidebar and docked Work status panel.

## [2.11.1] - 2026-12-20

Give your lead a goal and agree on models once. The lead plans who does what, hands the work to agents and decides how to check the result.

### New

- **Squad:** your lead decides when to assemble a team for similar tasks or work that shares files or resources. Agents pick up tasks from one queue. Overview shows who's working on what and why tasks are waiting.
- **Shell commands:** see what your agent is running right in chat. Click a command above the composer to follow its output live, even when a subagent started it. (thanks to @William-AIdev)
- Git: switch from List to Graph in commit history to see where branches split and merge. Hover to follow a branch, or search to highlight matches while keeping the graph in view.
- Mobile: tap the pin below the chat header to see pinned messages, notes and plans together. Jump to the original message or unpin an item from there. (thanks to @deatheros)
- Chat: choose Annotate on an image to draw arrows, add shapes or write a note. Add to chat attaches a marked copy to your draft. (thanks to @Fanghj256)
- Sidebar: on desktop, choose Display as > Sessions to list worktree chats separately. You can still filter by branch. (thanks to @EgilSandfeld and @mariopasquali)
- Sidebar: mark one session Done or put it back in work with Track, even when you group sessions by worktree.
- Work status: press `Cmd+Option+B` on Mac or `Ctrl+Alt+B` on Windows and Linux to show or hide the panel. You can change the shortcut in Settings.
- Machines: answer a request for a password or token from the hub. Only the paired machine that asked can decrypt your answer. (thanks to @JosueGalRe)
- Settings/Sessions: choose the model that names new sessions and handles Rename with AI. With an external OpenCode server, the choice may apply only to renaming. (thanks to @tweedge)
- Settings/Appearance: adjust Chat line height independently of the font size. (thanks to @ekisu)
- Settings/MCP: turn on Keep MCP switches in the chat temporary to try a server from Work status without changing your config. Restarting OpenCode restores your saved choices. (thanks to @ykakade)
- Scheduled tasks: skip the model call when a check prints the same output as the last time it sent a prompt.
- Notifications: add `{machine_name}` to a template to tell which paired machine sent the notification. (thanks to @JosueGalRe)
- Providers: use Sign in again on the Claude Agent account to renew your Claude Code login from OpenChamber, even from your phone.
- Providers: choose Gemini Decision 1 or Decision 2 for classification in Settings > Providers. (thanks to @blaufink)
- Desktop: choose Update now during the idle countdown to install a downloaded update immediately. (thanks to @herbkk)
- Extensions: open an extension's settings from its card in Settings > Extensions. Click a notification from an extension to open its panel. (thanks to @mv2sa)
- Leads: installed extensions can add icon packs to the symbol picker. (thanks to @ChangeHow)

### Improvements

- **Leads:** routine results arrive in batches. Questions, failures and stalled tasks wake the lead immediately so it can step in while the rest of the team keeps working.
- Chat: draft comments on quotes are numbered to match the passages they refer to. After you send them, the passages stay underlined. (thanks to @William-AIdev)
- Chat: pinned messages and linked replies show the question from a decision card. (thanks to @sergiopadure)
- Chat: search scrolls sideways to reveal matches in wide tables and code blocks. Search previews keep the words before the match. (thanks to @Cachey4467 and @751836594)
- Sessions: the session switcher shows which chats need permission or an answer. With Animated running indicators on, the icon moves and the tab title stays still. (thanks to @JeremyKennedy and @herbkk)
- Activity: turn on Animated running indicators to see distinct animations for running commands, subagents and other work. The current activity also lights up in chat. (thanks to @KonTy)
- Sidebar: scrolling long session lists and opening large groups is smoother. (thanks to @JosueGalRe)
- Settings/Sessions: Compact at lets you enter the percentage of context you want to use before OpenCode summarizes the chat. (thanks to @Fanghj256)
- Notifications: subagent errors are muted by default. Turn on Subagent errors in Settings > Notifications to get them alongside errors from the main session. (thanks to @a-monteiro)
- Scheduled tasks: projects with tasks come first. Search for a project and pick from the agents and models available there. (thanks to @christophmertins and @JosueGalRe)
- Voice: ending a conversation saves unfinished speech in the original draft. Long stretches of speech no longer cut off at five minutes, and you can retry a failed transcription.
- Voice: supported phones keep the screen awake while you dictate. Recording can continue if you lock the phone. (thanks to @lrq3000)
- Workspace: an expanded panel stays expanded when you switch projects. Reloading restores the usual width and brings back the sidebar if expansion hid it.
- Workflows: questions now show Markdown formatting. (thanks to @ColaHikari)
- Desktop: Open In lists Antigravity and Antigravity IDE separately. (thanks to @Chipsnet)

### Fixes

- Desktop: removed a file access command that could expose saved SSH passwords and server credentials. (thanks to @DeryFerd)
- Desktop: reloading keeps the window on its chosen server, including Local, and keeps paired credentials out of requests to the local server. (thanks to @40960)
- Windows: fixed a crash on first install. An interrupted update on Windows or a failed AppImage update on Linux leaves a working copy of the app.
- Windows: fixed flickering and windows disappearing behind their translucent backgrounds. Opening a folder brings a hidden Explorer window back. (thanks to @deatheros, @c-w-xiaohei and @Danburen)
- Linux: a stuck notification service could freeze the app. On supported systemd setups, a command running out of memory could also take down the whole session. (thanks to @KonTy)
- Android: reconnecting could crash the app if two saved servers had the same address. Tapping a notification now checks that the server is reachable. (thanks to @arnesacnussem and @JosueGalRe)
- Android: the keyboard could cover Send in the browser, and Enter on some phone keyboards didn't run the command in Terminal. (thanks to @foundryseven and @starflowerH)
- Voice: fixed silent recordings on Android and replies playing through the earpiece. Dictation also keeps audio recorded while a local model loads. (thanks to @gustavomello9600 and @lrq3000)
- Voice: English acronyms in Chinese replies are pronounced in English.
- Mobile: long-pressing a session opens just one menu. On iPad, window controls no longer cover the menu button. (thanks to @ChangeHow)
- Chat: pressing Send again while an attachment loads no longer sends twice. Removing the last attachment leaves an empty draft unsendable. (thanks to @HewJhong and @40960)
- Chat: an unsent draft keeps the model you picked when you leave and come back. Switching back between tool calls keeps you at the latest message.
- Chat: a new fork opens where you forked it. Calling the same subagent again keeps its first answer and timing visible. (thanks to @Shivamku19 and @mv2sa)
- Chat: questions and permission requests from subagents in other folders could leave the parent chat waiting with no way to answer. (thanks to @foundryseven)
- Chat: triple-clicking a paragraph opens the selection menu. Quoting a line from a formatted diff keeps the selected text. (thanks to @gaojunran, @chiamsun and @dancvv)
- Chat: short file links in replies open the matching path. Files opens the session's own folder even if you haven't visited it yet. (thanks to @herbkk)
- Chat: `/compact` waits its turn in Queue mode. Conversation-only rewind appears only when the connected OpenCode supports it. (thanks to @40960)
- Chat: snippets come from the chat you're typing in, and reconnecting keeps an unfinished Quick Create draft. (thanks to @40960)
- Chat: edit previews could mistake lines beginning with `++` or `--` for file headers and show the wrong change counts. (thanks to @Mattbusel)
- Chat: a missing closing parenthesis could leave an otherwise complete interactive card blank.
- Sessions: time spent waiting for a pull request or an extension no longer counts as active work. (thanks to @gaojunran)
- Sessions: a child session's hover card shows its own project. Running subagents could disappear when you reopened a project. (thanks to @yaelool and @JeremyKennedy)
- Sessions: creating a session in an untrusted folder now reports the trust problem. Automatic cleanup retries after a failed run. (thanks to @webinstudio-plugins and @foundryseven)
- Leads: Overview follows the interface language and shows the latest summary when you return to a project. Conversation keeps compaction notices. (thanks to @MorningStar0709, @Juupeee and @40960)
- Agents: replies to follow-up questions now reach the parent even when the child goes back to waiting. Timers and watches recover after a server restart. (thanks to @mv2sa)
- Agents: after a restart, agents could lose access to memory and other tools for several minutes. (thanks to @chekolyn)
- Agents: fixed instructions that made agents repeat earlier findings each time they woke up. (thanks to @JuanMCanchala)
- Chat: when summarizing a session, OpenChamber could prevent your provider from reusing cached input. (thanks to @CoolZxp)
- Scheduled tasks: enabling a synced task could run it on two machines. A synced loop still needs approval on the machine that runs it. (thanks to @JosueGalRe)
- Scheduled tasks: an agent can no longer overwrite a newer edit or restore a deleted task. A missing agent now shows a failed run. (thanks to @JosueGalRe)
- Machines: secret requests reappear after reload. Notifications name the right project, and GitLab checks and board edits run on the paired machine. (thanks to @JosueGalRe)
- SSH: cancelling a connection stops the attempt. OpenChamber reconnects when a managed machine's server stops. (thanks to @KonTy)
- Desktop: clicking a local notification while connected through a relay reuses the local window.
- Browser: sending a message to an OpenChamber dev server through the desktop preview could fail with "Cross-origin request denied". (thanks to @UnOrdinary95)
- Browser: agents no longer get instructions to resize a page when the connected browser can only display it. (thanks to @AyhamJo7)
- Updates: remote clients can see available updates while the host app is closed. Updating an npm install targets the running copy, including over SSH. (thanks to @lx3133584 and @dancvv)
- Git: switching servers stops pending Git actions from running on the wrong machine. File names keep leading and trailing spaces. (thanks to @IbrahimKhan12)
- Git: the wide panel respects your Flat list or Tree choice. Branch, commit and pull request comparisons show changed images. (thanks to @foundryseven and @gaojunran)
- Git: changed-file links open outside repositories, and a failed search for nested repositories no longer closes the panel. (thanks to @freddynyembi and @mv2sa)
- Worktrees: fixed missing files in partial clones and Git LFS downloads over SSH. (thanks to @40960 and @Juupeee)
- Git: error messages now hide credentials even when spaces in them are encoded as `+`. (thanks to @751836594)
- GitLab: checking sign-in status or opening merge requests no longer starts a new device login. GitHub Enterprise sign-in recovers after a temporary outage. (thanks to @JosueGalRe and @chiamsun)
- Walkthrough: you can approve an untrusted folder when prompted, and generate or cancel a walkthrough on a paired machine. (thanks to @foundryseven and @William-AIdev)
- Providers: editing a custom provider keeps model mappings and limits. Custom OpenAI image models could appear in the picker but fail to generate images. (thanks to @mv2sa and @Juupeee)
- Usage: Claude keeps the last known limits marked Stale when access expires. Kimi's five-hour usage could show zero despite recent use. (thanks to @yulia-ivashko and @lx3133584)
- Settings/Agents: clearing the last override restores the built-in agent. Custom agents keep their own names. (thanks to @Hayston1001)
- MCP: a disabled local server only asks for trust when you connect it. Local IPv6 connections bypass the configured proxy. (thanks to @dancvv and @lx3133584)
- Trackers: disconnecting an account clears its issue badges and details. (thanks to @dancvv)
- Extensions: services can read large OpenCode session lists without losing the results. (thanks to @mv2sa)

### SDK

- Settings: declare `contributes.settings` to add text fields, checkboxes and dropdowns. Read the values with `onSettings` or `readSettings()`. (thanks to @mv2sa)
- Work status: call `setStatusSummary()` to keep a short summary visible when the user folds your section. (thanks to @mv2sa)
- Leads: use `contributes.iconPacks` to offer custom symbols, including icons tinted with the lead's color. (thanks to @ChangeHow)

### Misc

- Agents: existing Pools continue as Squads. Scripts using `pool.*` still work.
- OpenCode: updated the bundled server to 2.6.6.
- Server: set `OPENCHAMBER_GUEST_FRAME_INLINE=1` if extension panels open blank behind a sign-in proxy. (thanks to @KoriSeng)

## [2.11.0] - 2026-12-18

### New

- **Voice:** tap the microphone and choose Conversation to talk to your agent hands-free. You can interrupt the agent mid-reply or keep talking while you look at another chat.
- Mobile: keep talking with your phone locked. You can end the conversation from the lock screen on iOS and Android.
- Voice: choose a voice for each language when you use local voices or macOS Say.
- Voice: the agent speaks in Conversation mode even if you've turned off automatic reading for other messages.
- Voice: dictate in Ukrainian with Parakeet and hear replies in Ukrainian with HolosTTS.
- Voice: you can run Supertonic 3 and Qwen3-TTS on your own computer.
- Voice: use your existing OpenCode providers for dictation and reading replies aloud.
- Sessions: right-click a session and choose Open in > New tab. It stays open when you click another session. (thanks to @yulia-ivashko)
- Chat: see all the images in a chat under Context sources. Select an image to find the message it came from.
- Providers: on OpenCode 2.6 or later, new custom providers update their model lists automatically. For existing providers, choose Automatic.
- Desktop: you can turn window transparency on or off separately on each computer.
- Code Mode: scripts can show forms in chat and ask for passwords privately.
- Workflows: you can write scripts in TypeScript. OpenChamber checks for errors before you approve a script and shows you which line to fix.

### Improvements

- **Chat:** switching chats is faster, and scrolling is smoother while the agent writes a long reply.
- Workspace: chat and context panels each have their own frame. The sidebar and panels open and close more smoothly.
- Code Mode: follow each step of a script and see its result. You can keep earlier steps open while the script runs.
- Chat: arrow keys scroll the chat. Use `Alt+Up` and `Alt+Down` to jump between your messages.
- Chat: with OpenCode 2.6.4, stopping or archiving a session ends background commands without prompting the agent to reply again.
- Catch up: start a new chat to review work across the project and choose which sessions to mark done. In an existing chat, you get a recap of that task.

### Fixes

- **Long chats:** fixed a bug that made OpenCode run out of memory and crash during long conversations.
- Chat: switching chats no longer flashes a blank screen or loses your place.
- Chat: your message no longer jumps up a line just after you send it.
- Composer: pressing Up while typing no longer replaces your draft. To browse earlier messages, press Up in an empty text box.
- Notifications: you get one error alert if the agent can't finish its reply. You won't get alerts while it retries. (thanks to @yulia-ivashko)
- Chat: you can see Submit and Cancel as soon as the agent asks a question, even if it's still working. (thanks to @yulia-ivashko)
- Skills: typing `$` brings up the list right away, even with hundreds of skills. (thanks to @yulia-ivashko)
- Files: closing a large one-line JSON file or switching away from it no longer freezes the app. (thanks to @yulia-ivashko)
- Leads: when all tasks use the same worktree, the lead's chat now shows changes and previews from that worktree.
- Leads: an idle lead no longer sends an extra reply when a report is waiting.
- Worktrees: Git submodules no longer block deletion of a worktree with no uncommitted changes. (thanks to @yulia-ivashko)
- Windows: you can delete a worktree after moving the last session out of it, even if background tools were using it.
- Machines: chats from another computer no longer appear under a subfolder when they belong to the main project. (thanks to @yulia-ivashko)
- Desktop: signing back in through a private relay no longer leaves you stuck on "OpenCode isn't answering". (thanks to @yulia-ivashko)
- Windows: Keep computer awake now stops your PC from going to sleep when idle. (thanks to @yulia-ivashko)
- Windows: the Workflows window now lists your runs even when you open it separately. (thanks to @airtaxi)
- macOS: opening a light window no longer makes a dark window flash.
- Desktop: you can drag the window from the space above the sidebar even when the tabs scroll. (thanks to @yulia-ivashko)
- Workspace: you can drag a panel to the right side again when that side is empty.
- Sidebar: if you chose to hide Chats, it disappears again when you remove the last chat. (thanks to @yulia-ivashko)
- Integrations: sign in to your Git host outside OpenChamber and you'll see the updated connection status when you return. (thanks to @ChangeHow)

### Misc

- OpenChamber now includes OpenCode 2.6.4.

## [2.10.2] - 2026-12-16

### New

- **Leads:** ask a lead to run a standing team of agents. Open Overview above the chat to see who's working on each part, check results and answer questions. Background reports go to Activity.
- **Chat:** choose Rewind conversation only to try a different prompt and keep your files as they are. This works with the bundled OpenCode server when only one session needs rewinding (thanks to @herbkk).
- Chat: select text and pick a quick reply to quote it in your draft. Set up to 5 replies in Settings > Chat > Composer (thanks to @gaojunran).
- Chat: add a note when you deny permission so the agent knows why (thanks to @white0521).
- Chat: set Save attachments as files to All attachments to give the agent's tools a temporary file path for each upload (thanks to @Edigorin).
- Chat: choose whether to save a message as a PNG, copy the image to the clipboard or do both in Settings > Chat > Messages (thanks to @gaojunran).
- Chat: agents can draw heatmaps, waterfall charts and Gantt charts in replies, and show trends inside tables.
- Sidebar: group projects and sessions by machine or hide work on other machines from the display menu (thanks to @JosueGalRe and @Silvenga).
- Sidebar: click a selected filter again to exclude it from a custom section (thanks to @EgilSandfeld).
- Leads: ask for routine reports in batches and get decisions and failures right away. You can also ask the lead to wait for a condition without calling a model for each check.
- Usage: ask an agent to watch a provider's quota and wake up when it resets or drops below a threshold you choose.
- Leads: turn on Strategic review in Overview settings for a fresh look at the brief and results every 3 hours of active work. Each review uses additional model calls.
- Workflows: approve a batch of jobs and their models once. The coordinating agent can start jobs in stages and resume an interrupted round.
- Desktop: keep the computer awake only while local tasks run. On macOS and Windows you can also keep it awake while plugged in (thanks to @William-AIdev).
- Notifications: mute phone alerts while you're using the computer running the desktop app (thanks to @a-monteiro).
- Desktop browser: you can accept a self-signed certificate when opening a device by IP address, such as a router on your network (thanks to @sergiopadure).
- Extensions: chats on a paired machine use that machine's slash commands, menu actions, links, tool cards and interactive blocks (thanks to @JosueGalRe).
- Extensions: approved extensions can send notifications. Choose which ones to hear from in Settings > Notifications (thanks to @mv2sa).
- Extensions: configure an extension's OpenCode plugin in Settings, including any API keys it needs (thanks to @JosueGalRe).

### Improvements

- **Chat:** zoom in on screenshots, browse thumbnails and open pictures inside pages an agent draws. On phones you can save pictures to your gallery or share them directly (thanks to @deatheros and @mv2sa).
- Chat: paste formatted text from documents, emails and web pages to keep headings, lists, links and emphasis as Markdown (thanks to @sergiopadure).
- Chat: updates from large groups of agents take less time to process while you type.
- Chat: stop one wait from the composer and leave the others running (thanks to @JosueGalRe).
- Terminal: select output and press Cmd+L or Ctrl+L to attach it to chat (thanks to @SajjadPSavoji).
- Goals: give slower models more time in Settings > Chat > Assistance > Goal > Progress check wait (thanks to @KonTy).
- Mobile: the composer shows project, branch and machine names when there's room.
- Sessions: shorter status labels leave more room for linked issue and pull request titles (thanks to @gaojunran).
- Sessions: the recap opens with the most important result in one sentence.
- Worktrees: creating a worktree with submodules is faster when a local checkout already has their history (thanks to @bkreynen).
- Extensions: panels from paired machines can show confirmations, open links, copy text and update as you work (thanks to @JosueGalRe).
- Extensions: full-screen pages can ask before you leave with unsaved changes (thanks to @mv2sa).

### Fixes

- Rewind: OpenChamber asks before deleting an ignored folder that contains files, including files you added yourself (thanks to @KonTy).
- Projects: saving settings on one device no longer removes projects added on another (thanks to @mv2sa).
- Security: project trust checks now catch changes to plugin files and MCP launch settings. Listing saved workflows no longer runs code from them.
- Security: other websites can no longer make unauthorized changes through your server. File previews and extensions can no longer reach files outside their allowed folders.
- Security: desktop and mobile connections, Git operations and GitLab links keep credentials with the intended server (thanks to @IbrahimKhan12).
- Security: embedded pages can no longer trigger app shortcuts, and deleting a skill removes only the selected copy.
- Chat: the conversation no longer jumps when you send a quoted comment, a delayed reply starts or tool previews change.
- Chat: permission requests and questions from subagents working in other folders now appear above the parent's composer (thanks to @Cyneric).
- Chat: a file mentioned in your message no longer appears a second time as an attachment card (thanks to @D0ktay).
- Chat: interactive blocks no longer show up as code when the agent puts the language on the wrong line. Extension blocks also accept JSON in text fields (thanks to @itzrnvr).
- Chat: a temporary connection failure no longer makes a provider's logo disappear from replies (thanks to @Hayston1001).
- Mobile: Send and Queue work on the first tap even when the keyboard is finishing a character (thanks to @gaojunran).
- Mobile: opening the keyboard with a long draft and a `/btw` answer no longer crashes chat (thanks to @Naputt1).
- Notifications: tapping a phone alert opens the session as soon as the server connects. Alerts for pinned chats open on the right machine while the sidebar loads (thanks to @JosueGalRe).
- Scheduled tasks: restarting OpenChamber no longer skips imminent runs or leaves interrupted tasks and goals stuck. Watches and waits resume once OpenCode is ready (thanks to @mv2sa).
- Machines: new drafts start with a model available on the selected computer, and worktrees stay in the sidebar if Git briefly fails (thanks to @JosueGalRe).
- Machines: screenshots and local images now load in chats opened from another computer (thanks to @mv2sa).
- Leads: Overview and Brief now load and stay up to date for leads on paired machines and in isolated spaces (thanks to @JosueGalRe).
- Sidebar: active reviews and `/btw` chats move above older subagents without a reload (thanks to @IbrahimKhan12).
- Archive: an archived child session now appears even when its parent is still active (thanks to @nickchomey).
- Changes: search finds text in expanded lines and clears outdated matches when the file changes.
- Git: switching servers cancels queued reverts and branch switches. Dropping a stash no longer risks deleting one just added in another worktree (thanks to @IbrahimKhan12).
- Git: diffs, Walkthrough and the skills catalog now pick the right files when names contain brackets, quotes or non-English characters (thanks to @IbrahimKhan12).
- GitHub: pull requests show up after a repository rename even if your remote still uses the old name (thanks to @nycanshu).
- Files: ignored files with special characters in their names stay hidden when Show gitignored files is off (thanks to @IbrahimKhan12).
- Files: a PDF that changes on disk stays on the page you're reading until you choose to reload it (thanks to @ytetsuwo).
- Files: a syntax highlighting error no longer takes down the editor (thanks to @YZenKid).
- Terminal: finished project actions no longer appear to be running on remote servers (thanks to @IbrahimKhan12).
- Desktop: a detached Subagents panel no longer opens blank when you use several hosts (thanks to @dancvv).
- Desktop: screenshots of device previews stay sharp even when the browser panel is narrow (thanks to @dancvv).
- Desktop: an interrupted update download no longer opens a JavaScript error dialog (thanks to @alohaninja).
- Sign-in: a browser rechecking your session no longer gets an empty response that can block access (thanks to @ZJustin117).
- OpenCode: restarting or closing OpenChamber no longer stops unrelated processes that share a port (thanks to @IbrahimKhan12).
- Models: Walkthrough and Small Model now find providers configured only in the current project on the bundled server.
- Plugins: providers that use Effect now load with the bundled OpenCode server (thanks to @starflowerH).
- Extensions: you can remove or reinstall an extension after a failed update leaves part of it behind (thanks to @IbrahimKhan12).
- Settings: saving settings, memories or project context preserves symbolic links to shared files (thanks to @starflowerH and @JuanMCanchala).
- Usage: a negative token count from OpenCode no longer makes the app rebuild usage history on every sync (thanks to @k65010825-ship-it).

### SDK

- Workflows: use `listWorkflowRuns`, `onWorkflowRuns` and `openWorkflowRun` to show a session's progress and open a run from your panel (thanks to @Phototonic).
- Notifications: request the `notify` capability and call `notify()` from a panel or service to use the user's enabled channels (thanks to @mv2sa).
- Pages: call `reportPageDirty()` to ask before closing a full-screen editor with unsaved changes (thanks to @mv2sa).
- Plugins: declare typed fields in `contributes.opencodePlugin.options` and update them with `setOpenCodePluginOptions()` (thanks to @JosueGalRe).
- Waits: update a pending `label`, return `complete: true` to finish quietly or set `stop: true` to hear when someone stops a wait (thanks to @a-monteiro).
- Localization: follow language changes with `onLocale()` in panels and read the current language with `readLocale()` in services (thanks to @JosueGalRe).

### Misc

- Docker: set `OPENCHAMBER_UI_PASSWORD_FILE` to read a mounted secret. The password stays out of the process list, and the container reports when its server is unhealthy (thanks to @DeryFerd).
- Server: startup warns when you've allowed access from the local network without a password (thanks to @DeryFerd).

## [2.10.1] - 2026-12-14

### New

- **Chat: edit, send after the current reply, or delete a message the agent has not received yet.** Open its menu while it is waiting and choose what you want.
- **Machines: choose whether agents may use a computer.** The new Agents can use this machine switch in Settings > Machines starts off for newly added computers, and computers already added keep it on.

### Improvements

- **Chat: replies and tool rows open smoothly as they arrive, and the chat holds still while a reply streams.** Folds open and close smoothly, and labels such as "3 tools" roll their numbers as they change.
- Sidebar: large session lists update without slowing the window down.
- Chat: a chain of wake replies from the same agent shares one footer instead of repeating the model and duration line after every short reply.
- Chat: session rows and workflow agents name a computer only when they run on another one, and no longer say "on this computer".

### Fixes

- Agents: builds and test runs no longer wait in a shared queue between sessions. The queue from 2.10.0 could hold commands forever on Windows and Linux, opened a console window for each job on Windows, and made agents wrap even trivial commands, so it is gone.
- Workflows: a busy lead no longer starts extra turns to answer quiet waiting notes, and those notes no longer fill its chat.
- Security: server access tokens are no longer sent to other hosts when loading images and other assets (thanks to @DeryFerd).
- Desktop: a light transparent theme no longer paints the composer black behind dark text, and italic text keeps its full opacity in see-through windows (thanks to @KonTy).
- Terminal: clicking the terminal tab that is already open no longer freezes its live output (thanks to @Gautam0507).
- Chat: Copy on a stopped or failed reply now copies the answer text, and still copies the notice when there is no answer (thanks to @Gautam0507).
- Chat: local Markdown images whose file names contain non-ASCII letters, such as Chinese characters, now show in replies (thanks to @theshasha).
- Machines: automatic agent slots no longer make a machine time out and show as unreachable (thanks to @dancvv).
- Settings/Machines: a saved connection to the current server shows as connected instead of unreachable (thanks to @dancvv).
- Extensions: a panel from a paired machine can no longer take focus while you type in the composer; if it asks for focus, your draft stays and the panel offers Try again. Hidden machine panels now reload fresh when you return (thanks to @JosueGalRe).

### Misc

- Dictation: bundled speech recognition library updated to 2.0.4.

## [2.10.0] - 2026-12-11

### New

- **Machines: run sessions on your other computers from one window.** Add a computer in Settings > Machines, then pick it when you start a session. Its chats, files, Git, terminal and dev server previews open right here.
- Move session: continue a session on another machine. The conversation and uncommitted changes to tracked files move with it.
- Chat: agents can show interactive MCP Apps under their tool calls. Turn it on in Settings > MCP, then use the app's buttons and forms in the chat.
- Agents: an agent can start sessions and workflow agents on a paired machine, or on whichever one is least busy.
- Machines: manage settings, providers and usage of a paired machine, and update OpenChamber on it, without leaving your window.
- Machines: turn off Allow agents for a computer to stop its agents from working on yours (thanks to @JosueGalRe).
- Chat: send audio and video to models that accept them (thanks to @JoseGalRe).
- Usage: Work Status lists your unused Claude and Codex limit resets, and you can use one right there (thanks to @deatheros).
- Usage: Show all accounts in Work Status lists every signed-in account with its own limits, and the compact view names the account it shows (thanks to @deinspanjer).
- Files: search inside files from the main window (thanks to @gaojunran).
- Mobile: Take photo in the attachment menu adds a picture straight to your message (thanks to @jsuchal).
- Android: hold the power button to start dictating, once OpenChamber is your digital assistant (thanks to @JeremyKennedy).
- Languages: OpenChamber speaks Italian and Galician (thanks to @DeoEsor, @B1NAR10).
- Trackers: comment on an item from its page or the board, and use saved filters as a board view when the tracker extension supports it (thanks to @pgquiles).
- Agents: heavy builds and test runs from several sessions take turns so they don't choke the computer.
- Sessions: Copy session link in the session menu, and session ids in replies open that session.
- Chat: search your prompts in the prompt navigator once a session has more than 20 (thanks to @svileng).
- Chat: dictate comments on selected text (thanks to @DaKheera47).
- Themes: OpenChamber Low Contrast, light and dark.
- Issues: search across all repositories of a folder on Gitea and Forgejo (thanks to @JeremyKennedy).
- Issues: close a GitHub issue as a duplicate (thanks to @gaojunran).
- Git: connect a self-hosted Git server over plain HTTP on a private network after you confirm it (thanks to @xcvsfsd).
- Shortcuts: turn Goal Mode on and off from the keyboard (thanks to @christophmertins).
- Settings: turn off the Looks done hint, compaction of sleeping Leads, or the sidebar opening at the window's edge (thanks to @JeremyKennedy, @yangyaofei, @robertoberto).
- Linux: see-through desktop windows for themes with transparent colors, off by default (thanks to @KonTy).

### Improvements

- **Chat: keep reading and writing when the connection drops.** The open chat stays on screen with one line about the connection, and your draft waits until you send it (thanks to @sergiopadure).
- Safety net: far fewer permission cards. Routine commands and work on the agent's own pull request run without asking; risky actions still show a card (thanks to @yulia-ivashko).
- Composer: the thinking level has its own menu beside the model again, and replies show the level after the model name.
- Chat: the Full chat width is back.
- Chat: Show N earlier opens all steps of a running group, and you can close the group while the agent works.
- Sidebar: long lists of subagents fold behind Show more.
- Sessions: a session whose folder was deleted stays readable and moves to Archived.
- Archive: archiving a session stops the dev servers and other background commands it started (thanks to @yulia-ivashko).
- New session: search branches and worktrees in the picker, and click the project name in the heading to switch projects (thanks to @tomzx, @JeremyKennedy).
- Chat: choice cards can come prefilled, a second press clears your pick, and Ctrl/Cmd+Enter sends your note (thanks to @JeremyKennedy).
- Chat: declining a page asks first when you've typed a note (thanks to @mv2sa).
- Chat: addresses without `https://`, such as `localhost:5173`, are links (thanks to @deatheros).
- Composer: a notice tells you when your next message will switch the agent (thanks to @sergiopadure).
- Composer: OpenCode's own `/goal` appears when Goal Mode is off (thanks to @SajjadPSavoji).
- Composer: turn off `#` snippet suggestions in Settings > Chat.
- Waits: click the row above the composer to see everything the agent is waiting on (thanks to @JosueGalRe).
- Workflows: an agent waiting for a permission or an answer says so, and a click opens its question.
- Files: downloads show progress and can be cancelled (thanks to @mv2sa).
- Files: zoom into PDFs on phones, and a revealed file lands in the middle of the tree (thanks to @JeremyKennedy, @gaojunran).
- Usage: show limit resets as time left, such as "in 2h 14m" (thanks to @cardin).
- Dictation: the Parakeet Ultra model makes fewer mistakes.
- Providers: sign in with a Google AI Ultra plan from the popular providers list.
- Interface: icons grow with the interface text size (thanks to @kvrvgixzis).

### Fixes

- **Desktop: the app no longer burns CPU while idle** when the sidebar has a collapsed session with archived children.
- Web and Desktop: opening multiple windows could cause high CPU usage, rising memory use and crashes (thanks to @40960).
- Usage: OpenCode no longer freezes while usage history is counted on a large database (thanks to @yulia-ivashko).
- Sidebar: no more "Something went wrong" on every launch after linking over 300 pull requests (thanks to @rmk40).
- Chat: a sent prompt stays above its reply, and sending one mid-turn no longer makes the chat jump (thanks to @IbrahimKhan12).
- Chat: queueing a follow-up keeps your reading position (thanks to @mv2sa).
- Chat: reopening a long autonomous session no longer hides every reply behind Load older messages (thanks to @mv2sa).
- Chat: sent images no longer blink, and the `/btw` panel no longer closes by itself (thanks to @Naputt1).
- Chat: background Code Mode scripts now show their status in the Script row. Expand it to see formatted output with line breaks (thanks to @40960).
- Composer: a message whose send failed comes back to the composer with its context (thanks to @IbrahimKhan12).
- Composer: `#3` followed by Enter sends your message and no longer opens the snippet dialog.
- Composer: capitalized commands such as `/Goal` work, so phone keyboards no longer break them (thanks to @mv2sa).
- Providers: ChatGPT sign-in no longer ends with "fetch failed" on slow connections (thanks to @yulia-ivashko).
- Providers: OpenCode Go chats no longer stay on an account that hit its limit (thanks to @yulia-ivashko).
- GitHub: the account from GitHub CLI no longer disconnects when the CLI is slow (thanks to @yulia-ivashko).
- Mobile: reopening the app reconnects right away and no longer says a working server isn't answering (thanks to @JosueGalRe).
- Notifications: the phone stays quiet while you're active in another OpenChamber window, and unread replies stay unread behind a new draft (thanks to @a-monteiro, @mv2sa).
- Worktrees: a merged worktree is no longer archived while its agents still work, and archiving keeps what you staged (thanks to @IbrahimKhan12).
- Git: Push no longer fails in repositories with a very long history or many LFS files, and still shows as running after a reload (thanks to @IbrahimKhan12).
- Git: Update branch restores the right stash, and deleting a worktree warns about commits that exist nowhere else (thanks to @IbrahimKhan12).
- Git: Branch changes stay open so you can pick a base, and a conflicted file keeps its diff on screen (thanks to @jtreminio).
- GitLab: running CI jobs no longer look passed, and repositories with SSH on another port show their issues (thanks to @kvrvgixzis, @Mumie-hub).
- Files: autosave on a large file no longer closes the editor (thanks to @yulia-ivashko).
- Files: pasting many cells into a CSV no longer freezes the table, and edits in big tables can't overwrite rows you don't see (thanks to @IbrahimKhan12).
- Files: Word and other office previews open over plain HTTP (thanks to @AyhamJo7).
- Settings: an agent's temperature, Top P and max steps are saved (thanks to @audioscavenger).
- Settings: worktree commands no longer land in the wrong project, and a saved Git identity no longer reopens with old values (thanks to @IbrahimKhan12).
- Scheduled tasks: slash commands run as commands in a project that's still starting up (thanks to @yangyaofei).
- Goals: editing a goal as it completes no longer starts it again (thanks to @IbrahimKhan12).
- Leads: an archived Lead no longer spends tokens on compaction (thanks to @IbrahimKhan12).
- Leads: a Lead's digest no longer vanishes from its chat, and long answer options wrap on phones (thanks to @karimodm).
- Waits: an agent waiting on a pull request says when the pull request can't be read (thanks to @yulia-ivashko).
- Actions: an action in an isolated space or on another machine shows as running and stops when asked (thanks to @IbrahimKhan12).
- Spaces: a project in a repository subfolder opens in the right folder (thanks to @IbrahimKhan12).
- Browser: fewer sites block the built-in desktop browser as a bot (thanks to @AlexKutas).
- Desktop: Save Image As no longer shows an error when its window closes first (thanks to @yulia-ivashko).
- Tabs: dragging a session tab no longer scrolls the strip past its end (thanks to @Hayston1001).
- Terminal: middle-click paste works in the web terminal on Linux (thanks to @adimalkar).
- Search: the search index gives disk space back after you delete sessions (thanks to @BlueBlock).
- Server: update checks no longer pause the server for a second (thanks to @IbrahimKhan12).

### SDK

- Trackers: read your own tracker's items from a panel with `host.tracker` (thanks to @pgquiles).
- Trackers: an extension can keep a site per account, use its own service's sign-in, and report that an account needs attention (thanks to @pgquiles, @JosueGalRe).
- Project Knowledge: extensions can read plans and todos (thanks to @Phototonic).
- Models: extensions can ask the user to choose a model in the app's own picker (thanks to @yulia-ivashko).
- Tool cards: open your extension's panel with `card.open` (thanks to @JosueGalRe).
- Tool rows: highlight a tool's code with `inputCode` and hide the default preview with `hideInputPreview` (thanks to @mv2sa).
- Links: `host.openUrl` opens app links whose schemes your manifest declares (thanks to @adimalkar).
- Links: issue and pull request links opened with `host.openUrl` open in the Tracker (thanks to @yulia-ivashko).
- Links: save durable app links on a session with `session-link`; the app asks before opening them (thanks to @luoweipeter).
- Work Status: return a `summary` to keep a reading visible in a collapsed section (thanks to @mv2sa).

### Misc

- Bundled OpenCode updated to 2.5.1.
- Classification: custom endpoints can use the Decisions API format (thanks to @SyuTingSong).
- Connect links can carry the request headers your proxy needs (thanks to @comdata).

## [2.9.1] - 2026-12-08

### New

- **Panel rail: dock the rail along the bottom edge.** Pick Bottom in Settings > General > Panel rail position to open panels under the chat, which helps on portrait monitors and narrow windows. Panels you moved by hand stay where you put them (thanks to @yulia-ivashko).
- **Usage: keep a local usage history on the Usage page.** See daily or weekly totals across providers, models and projects, including cost estimates for providers that report none. Usage stays in the history after you delete a session, and checkouts of the same repository count as one project.
- **Notifications: get notified when work looks done or the agent is waiting.** Turn on Work looks done and Waiting on you in Settings > Notifications, and turn off Agent completion if you only want those alerts (thanks to @yulia-ivashko).
- Plans: run a saved plan on several models at once from its Implement menu, with separate worktrees and the plan's prompt already filled in (thanks to @yulia-ivashko).
- Settings/Providers: check and renew a provider's OAuth sign-in from its row in Settings > Providers without adding a duplicate account (thanks to @yulia-ivashko).
- Themes: built-in Linear Dark and Linear Light themes.
- Pages: a Waiting for answers section lists every shared page still waiting on a recipient across all sessions, with actions to copy the link or PIN, make a new link, or stop waiting.
- Projects: checkouts of the same Git repository share their notes, todos, plans, memory, personal setup and environment variables automatically.
- VS Code: turn on Open Sessions In Editor Tabs in VS Code settings to open chats as editor tabs beside your code while the sidebar stays on the session list (thanks to @yulia-ivashko).
- Chat: turn on Keep text between steps or Keep all steps open in Settings > Chat when you want step text and tool rows to stay expanded.

### Improvements

- **Chat: the view follows streaming replies again and opens at your first unread reply.** A sent prompt glides smoothly to the end while keeping the previous answer in view, and stops only at the top of a reply taller than the screen. Sessions with unread replies open at the start of the first unread one.
- **Model picker: sortable provider rail and inline thinking levels.** Reorder providers along the icon rail, pick thinking levels inline without an extra menu, and use the same compact pickers in Settings.
- Git: multi-repo workspaces indent files under each repository, add a repository switcher to the panel header, and let you filter Changes to the active repository.
- Chat: clicking a file chip under a reply opens the file even after its changes have been committed (thanks to @yulia-ivashko).
- Chat: pressing Stop while a steered message is waiting stops the current step and delivers that message right away (thanks to @yulia-ivashko).
- Chat: Revert from here also removes empty folders and build output created by the agent (thanks to @yulia-ivashko).
- Composer: a clock icon shows when your message will queue behind a running reply (thanks to @yulia-ivashko).
- Chat: the expand arrow on Detailed rows is visible without hovering, and the cancel tool row shows what it stopped (thanks to @yulia-ivashko).
- Spaces: provider grant dialogs explain when a host sign-in needs an API key, and report clearly when a host does not offer OpenCode Go.
- Desktop: the recovery screen on a remote window lets you switch to another instance (thanks to @yulia-ivashko).
- Desktop: the bundled OpenCode server includes ripgrep so agent searches work without a system install or first-run download.
- Windows: agent chats pick up PowerShell 7 installed from the Microsoft Store (thanks to @yulia-ivashko).
- CLI: update notices show how to run the update when npm needs administrator permissions (thanks to @yulia-ivashko).

### Fixes

- **Desktop: Windows shutdown or reboot no longer leaves a broken OpenChamber install behind.** Install-on-quit is skipped while the operating system is shutting down.
- Desktop: the detached Context Panel no longer blinks when it sits over the main window on macOS (thanks to @yulia-ivashko).
- Chat: Scroll to bottom keeps the end of a reply in view, and reports arriving mid-turn stay inside the running turn without jerking the scroll (thanks to @yulia-ivashko).
- Chat: a page opened full screen no longer stays over the next session you switch to (thanks to @yulia-ivashko).
- Chat: currency prices like `HK$158` stay plain text, and tildes stay visible in chat blocks (thanks to @yulia-ivashko).
- Chat: shell permission prompts show the full multiline command with scroll fade, and answered permission cards stay closed (thanks to @yulia-ivashko).
- Chat: long collapsed form answers stay on one line, and asked questions show in their row even when sent as text or a single item (thanks to @yulia-ivashko).
- Chat: an old failed compaction no longer reappears below the newest reply after a reconnect (thanks to @yulia-ivashko).
- Composer: the permission shield works with external OpenCode servers and explains when it is locked (thanks to @yulia-ivashko).
- Composer: agent suggestions appear when you type `@` right after picking a skill (thanks to @yulia-ivashko).
- Permissions: Safety net no longer holds commands that your permission rules already allow, and the permission shield works when the app is older than its server (thanks to @yulia-ivashko).
- Usage: a session with subagents shows its full cost after a reload or partial load, DeepInfra balance subtracts usage since the last invoice, and Claude usage appears only when Claude is connected in OpenCode (thanks to @yulia-ivashko).
- Accounts: a spare OpenCode Go key no longer fails with a workspace access error after hitting a usage limit (thanks to @yulia-ivashko).
- Agents: agent tools work again after a reboot without failing with 401, and dispatching no longer stalls or drops answers once 200 idle sessions have reported back (thanks to @yulia-ivashko).
- Agents: archived agents wake up when their lead sends work, and goals no longer hang on "Evaluating…" when a subagent stops (thanks to @yulia-ivashko).
- Agents: `openchamber_report` no longer rejects longer summaries, and OpenChamber tools tell the agent which parameter was wrong (thanks to @yulia-ivashko).
- Scheduled tasks: tasks run on time after the computer wakes from sleep, and a Once task keeps trying until its prompt reaches the session (thanks to @yulia-ivashko).
- Sessions: old OpenCode 1.x sessions touched after moving to 2.x show up again, and updating from 2.8.2 no longer marks old sessions as just used (thanks to @yulia-ivashko).
- Sidebar: archived child sessions are listed once, archived workflow agents stay hidden from the top level, and moving a session out of a worktree folder leaves that folder (thanks to @yulia-ivashko).
- Worktrees: a failed worktree setup shows the error so it does not spin forever (thanks to @yulia-ivashko).
- Git: reopening the Changes panel on a folder that lost its `.git` directory no longer crashes the app (thanks to @yulia-ivashko).
- GitLab: issues and merge requests load on GitLab servers that report HTTP project URLs (thanks to @yulia-ivashko).
- Mobile: paired phones stay on the relay when the server's LAN address points at an authenticating proxy, and the current connection card stays readable on Android (thanks to @yulia-ivashko).
- Web: open tabs show a Reload banner when an update lands, and "Connect to this server" works through a tunnel (thanks to @yulia-ivashko).
- Settings: agent edits made while a save is still running are no longer lost, settings save after clearing a default model by hand, tool switches say when a restart is needed, and the MCP sign-in paste field stays open after a disconnect (thanks to @yulia-ivashko).
- UI: hover icons appear on Windows devices with touchscreens, extension status rows with many chips no longer cover neighbouring rows, dragging context rail icons stays on the rail, and session and Settings labels keep the tails of letters (thanks to @yulia-ivashko).
- Translations: the Arabic label for the built-in browser displays cleanly (thanks to @yulia-ivashko).
- Server: relay requests require a paired device token even when no UI password is set.
- Server: OpenChamber keeps working when another app's prerelease OpenCode holds the shared service (thanks to @yulia-ivashko).

### SDK

- Services: `host.serviceRequest` accepts `bytes` (`Uint8Array`) and `responseType: "bytes"` to move files up to 64 MiB between a panel and its service in one call (thanks to @yulia-ivashko).

### Misc

- Bundled OpenCode updated to 2.4.6.
- Electron updated to 45.6.1 (thanks to @yulia-ivashko).

## [2.9.0] - 2026-12-04

### New

- **Desktop: agents keep working after you quit.** The server runs as its own process, so agents, schedules, terminals and remote access go on with the app closed, and their notifications still come and open the session. Settings > General > Server has Keep working after you quit, Start OpenChamber when you log in, Restart server and Quit and stop server.
- **Workflows: a saved workflow can start on its own and stop to ask you.** It starts on a schedule, on a pull request or extension event, or on a webhook from GitHub, GitLab, Linear, Sentry, Stripe, Slack or any other service, and a question it asks waits for your answer across restarts and updates.
- Scheduled tasks: add a Run only if command, and a task skips the run without waking a model when there is nothing to do.
- Themes: a custom theme can set a background picture, fonts, corners and each part of the window, and change with the session's activity or the time of day. Share themes as `.octheme` files, or ask an agent to write one with `/new-theme`.
- Leads: each lead gets its own bot face and color, picked from Appearance in its menu, so several leads are easy to tell apart in the sidebar and tabs.
- Projects: agents' shell commands get the project's variables from Projects > Environment, with a checkbox to turn that off per project.
- Chat: each question in an agent's form takes its own note, and a waiting page can be answered with a note alone.
- Settings: an Outbound proxy in Settings > General sends OpenChamber's own requests through your HTTP proxy (thanks to @Hayston1001 and @yulia-ivashko).
- Header: the session's cost sits beside its context usage, subagents included (thanks to @abrouaux).
- Stats: chart tokens per day and pick a custom date range (thanks to @Eveerme and @adimalkar).
- Providers: set prices for custom provider models by hand, or have them filled from the provider's model list (thanks to @adimalkar and @LCaparelli).
- Providers: Settings lists the providers your OpenCode policy blocks and the rule that blocks each one (thanks to @mv2sa).
- Changes: a folder with several repositories shows all of them at once, and repositories in ignored folders stay out (thanks to @deatheros).
- Context panel: a chat tab opened from Work Status or Subagents has Open in main chat.
- Sessions: the mouse's Back and Forward buttons move through session history.
- Mobile: a Waiting on me shortcut on the app icon opens the sessions that wait for you (thanks to @JeremyKennedy).
- Enterprise: the policy file can lock which permission modes are allowed, the default mode for new sessions, workflow auto-start and read-only webhook runs.

### Improvements

- **Chat: the text you read stays still while a reply streams.** A sent prompt moves to the top and the reply fills in below it. Activity has one view that folds to a single line when the answer lands, and the Activity mode setting is gone.
- Permissions: Safety net checks every command, file change, web fetch and MCP call, even without permission rules in your config, and merging a pull request always asks. Accept everything no longer flashes cards, and a subagent follows its parent's mode (thanks to @yulia-ivashko).
- Workflows: the panel lists what waits on you, what runs, your saved workflows and past runs, shows each run's progress and result in readable tables, and New has an agent write a workflow for you.
- Leads: a lead wakes when a child finishes, fails or needs a decision, and stays asleep while a child only has a dev server running. A worktree row opens its lead and shows the lead's face.
- Chat: long chats scroll smoother, open faster and hold less memory.
- Diff: every diff view highlights the part of a line that changed.
- Chat: a shell row drops the repeated `cd` into the project, shortens paths inside it and tints the command lightly.
- Usage: fold each provider in Work Status, and the choice is remembered (thanks to @mv2sa).
- Desktop: the server, OpenCode and helpers show under their own names in Activity Monitor and Task Manager, and the window menu on macOS lists every instance window (thanks to @cemarta7).
- Desktop: closing the main window frees its memory, and the app and server stay ready to open it again.
- Server: when OpenChamber starts again after a crash, replies that were running keep going on macOS and Linux.
- Server: on Linux, a sidebar with many repositories no longer stalls the whole app.
- Server: saving one project's config no longer starts OpenCode again in every chat folder you opened (thanks to @JeremyKennedy).
- Git: the Changes diff you read stays in place while an agent edits other files.
- Notifications: opening a notification starts at the reply it announces (thanks to @gaojunran).
- Composer: Up in shell mode recalls your shell commands (thanks to @gaojunran).
- Pairing: Android tablets scan the pairing QR code reliably.

### Fixes

- Server: without a UI password, the server answers only on localhost, IP addresses and private names such as `.local`, which stops a website from reaching your local OpenChamber and its terminal through its own domain. Behind a reverse proxy with a domain name, set a UI password.
- Git: Revert, Stage, Unstage and Commit on a file with `[`, `*` or `?` in its name also hit similarly named files (thanks to @IbrahimKhan12).
- Git: checking out a branch deleted elsewhere said it worked and threw away unstaged edits (thanks to @IbrahimKhan12).
- Files: New File with the name of an existing file emptied that file (thanks to @IbrahimKhan12).
- Files: unsaved text was lost when you opened another file or closed its tab, and saving a Windows-1252 file broke its accents and € (thanks to @yulia-ivashko).
- Worktrees: archiving lost uncommitted work inside submodules, Keep on a parallel run could delete a worktree another chat still used, and Restore of the other runs brought back the chat without its work (thanks to @yulia-ivashko).
- Worktrees: Delete worktree could remove a worktree before the uncommitted changes warning loaded, and a lost reply to Restore deleted the restored worktree (thanks to @yulia-ivashko).
- Worktrees: creating one waited forever on an SSH approval prompt, and a failed move into a worktree could delete an existing branch (thanks to @yulia-ivashko and @IbrahimKhan12).
- Sessions: archive cleanup could delete a session someone had just restored on another device (thanks to @IbrahimKhan12).
- Sessions: archiving a session with an active goal brought it back a few seconds later; the goal now pauses (thanks to @yulia-ivashko).
- Sessions: a draft's image could be deleted on every device when you left the draft before it loaded.
- Server: the bundled OpenCode crashed and restarted every few minutes on some networks, cutting off replies.
- Server: OpenChamber stopped restarting OpenCode after two failed restarts, and a failed update left the server down (thanks to @yulia-ivashko).
- Server: behind a proxy, model calls, web fetches and remote MCP servers in the bundled OpenCode failed.
- Desktop: the app hung at startup and on quit when a shell startup file left a job running (thanks to @yulia-ivashko).
- Desktop: installing from the integrations catalog stopped every running reply (thanks to @yulia-ivashko).
- Desktop: unlocking one window locked the others in a loop, and commands in a terminal could not ask macOS for the camera (thanks to @yulia-ivashko).
- Desktop: the window forgot its normal size when closed while maximized (thanks to @Hayston1001).
- Desktop: dictation stopped working after a while on a relay-paired host (thanks to @IbrahimKhan12).
- Desktop: drags, panel resizing and terminal selection didn't work under WSLg.
- Desktop: with the context panel in its own window, comments and Add to Chat didn't reach the main chat.
- Accounts: an OpenCode Go key saved while signed in to an OpenCode account couldn't be used and never took over at the usage limit (thanks to @yulia-ivashko).
- Chat: a busy session could show an empty transcript, and a failed history read could replace a live reply with an error (thanks to @JustinKeltner).
- Chat: a reply looked finished while the provider call was retried (thanks to @DeryFerd).
- Chat: Send now could move a reply to the wrong turn after a reconnect, and actions on a just-queued message could fail or bring it back (thanks to @IbrahimKhan12).
- Chat: a send after picking files could go out as another session's draft when you switched sessions (thanks to @yulia-ivashko).
- Chat: a send failed when the session's recorded model was gone, and model picks from the favorite-model shortcut, the phone sheet or before visiting a new draft didn't stick (thanks to @IbrahimKhan12 and @martoney).
- Chat: `/fork` said no reply had finished when the last answer was outside the loaded history (thanks to @IbrahimKhan12).
- Chat: Revert from here undid itself and left text in the composer.
- Chat: the chat jumped or scrolled into empty space while scrolling up on touch, around a send with the keyboard open on iOS and when a side panel opened.
- Chat: the context meter used the routing alias's limit for models like GitHub Copilot Auto (thanks to @Yshuro).
- Chat: folded reasoning summaries mangled identifiers and globs (thanks to @gaojunran).
- Chat: UI blocks failed to draw over an unused name, a missing `)` or a component name inside a string, and right-to-left questions laid out left to right (thanks to @konradzamojski, @itzrnvr and @D0ktay).
- Chat: a permission card for any folder showed a bare `*` with no command, and long options in a waiting question were cut off (thanks to @yulia-ivashko).
- Chat: empty user bubbles showed, and small images were stretched in the viewer (thanks to @weixiongshang and @JeremyKennedy).
- Chat: clicking outside a comment popup threw away its text; it now has a close button.
- Notifications: reply text read differently from the chat (thanks to @yulia-ivashko).
- Git: stash actions could hit another worktree's stash (thanks to @Cyneric).
- Git: Git LFS files stayed pointers with some auth methods or without the LFS filter (thanks to @lmnotran and @IbrahimKhan12).
- Git: sessions in plain folders stayed empty with Git in another language, and SSH host aliases with an underscore blocked push and pull (thanks to @IbrahimKhan12).
- Git: `{worktree}` in a project action got the branch in the main checkout (thanks to @lmnotran).
- GitLab: optional manual jobs showed as running checks (thanks to @yulia-ivashko).
- Board: editing labels deleted every label after the sixth, and a GitHub hiccup made the pull request list flood GitHub with retries (thanks to @yulia-ivashko).
- Board: item actions showed before your permissions loaded, the pull request picker filter disagreed with the board, and editors changed the text size (thanks to @gaojunran).
- PR watch: an agent waiting on a pull request wasn't woken by its merge (thanks to @lmnotran).
- Files: undo in a CSV table also undid an agent's change (thanks to @yulia-ivashko).
- Notes: typed text vanished when an autosave failed (thanks to @Cyneric).
- Skills: closing a supporting file that failed to load overwrote it with empty text (thanks to @Cyneric).
- Settings: picking a tunnel type after a failed load deleted your saved tunnels (thanks to @Cyneric).
- Settings: a settings file with an empty usage map or a byte order mark was read as unreadable (thanks to @NicholasLea).
- Settings: saving a hand-written provider dropped its adapter and other fields, and the Memory switch could show on while memory was off (thanks to @yulia-ivashko).
- Settings: a permission change made while an agent's config loaded was lost, and Settings broke on a server whose saved chat folder was gone.
- Shortcuts: modified Backspace couldn't be recorded, and the Overview shortcut showed while Overview was off (thanks to @deinspanjer).
- Plugins: plugins from private GitHub repositories didn't install or update (thanks to @yulia-ivashko).
- Extensions: reinstalling an extension erased its saved data or kept its old plugin, and its panel flickered on tab switches (thanks to @JosueGalRe, @IbrahimKhan12 and @DeryFerd).
- Extensions: boards showed a session waiting on you as running, and panels lost their connection when the phone switched networks (thanks to @SimonHeiHei and @deinspanjer).
- Extensions: an install hid which OpenChamber version it needed, and opening a commit failed in nested repositories (thanks to @deinspanjer and @faytranevozter).
- Usage: Codex showed Not configured next to an OpenAI API key, and an expired Codex login now says so (thanks to @Ercaner1988 and @JeremyKennedy).
- Goals: the target button kept asking for a small model that was already set (thanks to @ShalokShalom).
- Session knowledge: a failed read removed the session's pinned context (thanks to @mpeter).
- Plans: the plans panel fell back to the default folder when the project's settings couldn't be read.
- Agents: workers a lead started landed in Plan and couldn't edit files (thanks to @yulia-ivashko).
- Agents: scheduled tasks an agent created ignored auto-accept, reading more than 50 messages failed, and asking another session for its answer lost it (thanks to @sergiofspedro, @mvanhorn and @ICEY16360).
- Scheduled tasks: runs in the Chats folder failed with a trust error, and a nested worktree asked to trust the same config again.
- Multi-run: lane marks used other colors than the sidebar (thanks to @JeremyKennedy).
- Walkthrough: header pickers overlapped in a narrow panel, and a refusal hid its reason (thanks to @svileng).
- Terminal: Auto terminals failed to start on Windows (thanks to @ThatGuyJacobee).
- Mobile: a keyboard-high gap on Android 10 and older, dialog buttons under the navigation bar, the expanded /btw panel under the lead digest, and the web composer off screen (thanks to @UnOrdinary95, @Naputt1 and @mv2sa).
- Mobile: Revert file under Changes also threw away the staged version, and a session moved into a new worktree vanished from the list (thanks to @IbrahimKhan12 and @Naputt1).
- Mobile: tool rows were taller on touch screens (thanks to @gaojunran).
- Server: on Linux with musl, every status check stalled the server for seconds (thanks to @xcvsfsd).
- Server: a deleted worktree folder was opened at startup and couldn't be removed on Windows (thanks to @Atstory).
- CLI: restart and update dropped the instance's launch settings, and on Linux the login service kept old display and input settings (thanks to @IbrahimKhan12).
- MCP: remote servers were labelled SSE.
- Translations: the read-only subagent banner read wrong in French, German and Ukrainian, and a French label covered the phone model picker's search.
- Labels: tab and Settings labels cut the tails of g, p and y (thanks to @yulia-ivashko).

### SDK

- Projects: `host.getProjectIcon` returns the sidebar's project icon (thanks to @SimonHeiHei).
- Sessions: `openSession` takes a `messageId` to open a chat at a message (thanks to @mv2sa).
- Sessions: `host.sessionUnlink` removes a link, and `sessionLink` and `sessionUnlink` take a `sessionId` (thanks to @deinspanjer).
- Surfaces: `openSurface` opens a Project Knowledge tab or an item in your own panel (thanks to @deinspanjer).
- Work Status: host-drawn sections get the open session's ID (thanks to @deinspanjer).
- Providers: an approved extension service can list provider accounts and switch the active one (thanks to @deinspanjer).
- Trackers: items carry their own fields, and a container can be a board or a sprint (thanks to @pgquiles).

### Misc

- Bundled OpenCode updated to 2.4.4.
- Docker image runs on Node.js 26.

## [2.8.2] - 2026-11-30

### New

- **Startup: the app opens much faster.** Reloading and switching sessions got faster too.
- Chat: keep the model and thinking level when you switch between Plan, Build and other agents. Turn it on in Settings > Chat > Composer.
- Changes: mark a file reviewed from its row in the file list, jump to the next unreviewed file with a shortcut, and hide reviewed files in Changes and Walkthrough (thanks to @fabiosangregorio).
- Walkthrough: fold steps and files, and reviewed marks are shared with Changes.
- Settings/Providers: remove a provider you added by mistake from your config.
- Sidebar: sessions waiting on a permission, a question or a page, or with a failed turn, move up and get a mark, collapsed projects and sections show what happens inside them, and In work can close quiet sessions on its own.
- Tabs: lead sessions are marked in the session tab bar (thanks to @fabiosangregorio).
- Browser: the start page groups running dev servers by project and worktree.
- Browser: pages that ask for a username and password show a sign-in prompt in the desktop browser panel (thanks to @yulia-ivashko).
- Agents: a lead agrees the models with you before it hands out work, and agents can file worktrees and sessions into sidebar folders.

### Improvements

- **Chat: switching sessions while another one streams shows the new session at once.** It used to keep the previous session on screen for several seconds.
- Chat: a running turn can be folded away, and its header sums up the work in a few words.
- Chat: the chat width setting has Default and Wider; Full is gone and turns into Wider.
- Layout: the sidebar, header and context panel open and close together and quicker, and the chat no longer jumps while they move.
- Git: a manually picked scope stays picked when you move around, and the stage button sits at the end of each changed-file row (thanks to @yulia-ivashko).
- Git: the Git panel scrolls and toggles smoothly on large change sets.
- Files: the file tree opens fast in projects where you expanded many folders before.
- Sessions: compacting a session no longer marks it as running, unread or sends a notification.
- MCP: all your chats use one running copy of each MCP server, and Settings has a switch per server to turn that off.
- Extensions: install and update extensions from your company's own Git server and through your SSH host aliases.
- Desktop: the window uses less memory over a long day.
- Sessions: a prompt sent to another session shows that session's name on its card (thanks to @yulia-ivashko).

### Fixes

- **Desktop: the Windows app no longer vanishes without a word at startup, during agent runs or while idle.**
- Sessions: sidebar rows change at the click for Track, Done, rename, archive and delete (thanks to @yulia-ivashko).
- Accounts: switching to another account or a fallback model on ChatGPT and OpenCode Go usage limits works again.
- Composer: undo right after switching sessions no longer brings the previous session's draft into the new one.
- Composer: Windows text suggestions replace a half-typed word (thanks to @yulia-ivashko).
- Settings: saving works again after a crash left the settings file empty (thanks to @yulia-ivashko).
- Dictation: recording keeps going while you select messages, or open a subagent or another read-only session (thanks to @yulia-ivashko).
- Files: saving a file no longer restarts dev servers watching the project, and two quick saves of one file land in order (thanks to @yulia-ivashko).
- Files: HTML file previews open in the iOS app and when you connect from another device.
- Files: a hidden file tree stays hidden when you close the last file (thanks to @yulia-ivashko).
- Git: opening a staged change in the editor goes to the staged line.
- GitHub: commenting on pull requests and creating worktrees from them work on GitHub Enterprise Cloud.
- GitLab: repositories cloned through a separate SSH host are recognised (thanks to @yulia-ivashko).
- Notifications: clicking a pull request notification opens the pull request (thanks to @deatheros).
- Browser: agents can type in the browser panel while the app is in the background, and scripted popups open as panel tabs the agent can drive (thanks to @yulia-ivashko).
- Desktop: clicking a link to a file in the chat downloads it (thanks to @yulia-ivashko).
- Desktop: the instance menu updates while it is open, and a failed connection offers Retry (thanks to @yulia-ivashko).
- Extensions: private extensions install and update over HTTPS with the GitHub account you pick (thanks to @yulia-ivashko).
- Extensions: update checks no longer fill an extension's folder with gigabytes of leftover data.
- Sessions: sessions on a mapped network drive stay in their project, and renaming a session renames its In work task (thanks to @yulia-ivashko).
- Sidebar: sub-folders sit under their parent folder, and opening a page no longer leaves a chat row selected (thanks to @yulia-ivashko).
- Sidebar: a collapsed section's sessions show right after startup.
- Chat: agent pages with local images show after at most 30 seconds (thanks to @yulia-ivashko).
- Chat: subagents show in the context rail when the session has them.
- Work Status: the Tasks section loads when you open the panel sections dialog.
- Usage: the OpenCode Go card no longer shows a missing subscription error for accounts that never had Go.
- Settings: the OpenCode plugin is no longer offered when it is already loaded (thanks to @yulia-ivashko).
- New session: the heading no longer cuts the tails of letters in the project name (thanks to @yulia-ivashko).
- Mobile: images in the chat and media in Files show in the Android app (thanks to @yulia-ivashko).
- Providers: Alibaba Token Plan CN shows its logo.

### Misc

- Bundled OpenCode updated to 2.4.3.
- Desktop: when the app closes unexpectedly, it saves a crash report on your computer that you can send us.

## [2.8.1] - 2026-11-26

### New

- **Chat: Grouped activity, the new default.** Tool calls join into phases such as explore, edit and run, each with its own icon, so a long turn reads as a few groups. A reply replaced by a newer one after background work folds into one line saying what woke the agent.
- **Git: one panel for changes, staging and history.** Git and Diffs are merged. A narrow panel shows changed files with their diffs inline, a wide one adds a resizable file list, and history opens in the same place.
- **Layout: move the context panel into a window of its own.** Use the rail or a zone's header to put the panel on a second monitor; the chat window keeps a rail that brings it back.
- Chat: press Stop or Esc before the model answers and the prompt comes back to the composer, ready to fix and send again.
- Chat: a steered message shows when it is still waiting for the agent (thanks to @Galnaz).
- Chat: expanded quotes show the words around the selected text.
- Skills: turn on skills from MCP servers in Settings > Skills and mention them in the composer like any other skill.
- Agents: an agent can run the project's actions, read their output and stop them. Turn it on in Settings > General > OpenChamber Tools > Project actions.
- Agents: an agent can wait on a check it writes itself, which runs every few minutes without spending model turns, and a fired wait reaches a working agent right away.
- Sessions: get a warning when a session and its subagents spend more than an amount you set in Settings > Sessions (thanks to @JosueGalRe).
- Sidebar: the session list can show date headings (thanks to @Galnaz).
- Sidebar: hide subagent sessions from the display menu, and open a hidden subagent that waits for you from its parent's badge (thanks to @gaojunran and @Galnaz).
- Sidebar: pinned sessions can also show in In work, sessions sorted into your own sections leave In work, and custom sections can list leads.
- Sidebar: hide or reorder single pages in the Pages section.
- Notifications: an agent's or plugin's notification reaches your phone and web push the same way a finished turn does (thanks to @JosueGalRe).
- Board: reply to and resolve review threads, see what each reviewer decided and dismiss a review (thanks to @gaojunran).
- Board: change a pull request's base, update its branch or rebase it from the preview (thanks to @gaojunran).
- Board: edit an issue's assignees and close a GitHub issue as completed or not planned (thanks to @gaojunran).
- Board: the preview can show the newest activity first and fold a long description (thanks to @gaojunran).
- Board: filter pull requests in the picker by status, author, repository and label (thanks to @gaojunran).
- Board: refresh a Linear item from its preview.
- Pull requests: filter the activity to comments, unresolved or resolved threads.
- Browser: the start page lists running apps by page title and icon, and text typed in the address bar searches the web.
- Desktop: updates download in the background and install when you quit, or when no work is running after a 30-second countdown you can cancel (thanks to @chaosmanage).
- Desktop: open a project on an SSH instance in VS Code or Zed from the header (thanks to @JosueGalRe).
- Mobile: share text, links and files from other iPhone apps into a new session.
- Mobile: start a new session or a dictation from the app icon (thanks to @gaojunran and @JeremyKennedy).
- Voice: pick a voice from a custom speech server's list, and use an OpenCode provider's key for a custom voice server (thanks to @Galnaz and @sergiopadure).
- Settings: changes made to the settings file outside the app apply without a restart, themes included (thanks to @KonTy).

### Improvements

- Install: `@openchamber/web` brings its own OpenCode server, so the npm package, SSH instances and the Docker image run without a separate OpenCode install.
- Usage: Copilot, Z.ai and Zhipu credits follow the used or remaining setting, and the collapsed Usage header keeps long numbers readable.
- Work status: the cache row is named Prompt cache and explains itself on hover.
- Spaces: model pickers in a space list only the models it may use, and Start and send sends the message once the space starts.
- Spaces: Docker on another machine answers much faster.
- Providers: models from a gateway's list carry their context size (thanks to @audioscavenger).
- Providers: brand logos show for common custom provider names (thanks to @aomsir).
- Settings: each session warming mode says what it does (thanks to @JosueGalRe).

### Fixes

- **Windows: the desktop app froze for up to 30 seconds at launch, on OpenCode restarts and every minute while a network drive or project folder was offline.** The app stays responsive, and the offline project waits until its folder returns.
- Windows: deleting an open project or worktree could keep one CPU core busy.
- Chat: a stale tab, /compact or a queued message could switch the session back to a model or agent nobody picked (thanks to @yulia-ivashko).
- Chat: while OpenCode reloaded its config, a message could go to Big Pickle or be refused as an unknown model.
- Chat: old prompts came back at the end of a long live chat, sometimes as empty bubbles.
- Chat: queued prompts from another device could vanish, and cancelled ones could stay.
- Chat: a message sent while the network dropped for a moment was lost (thanks to @JosueGalRe).
- Chat: a skill mentioned in a queued or first message did not reach the agent.
- Chat: secret cards and waiting pages failed with "fetch failed" after five minutes.
- Chat: reverting a chat outside Git now says that the agent's file edits stayed on disk (thanks to @yulia-ivashko).
- Chat: when a page an agent shows has a script error, the agent hears about it (thanks to @yulia-ivashko).
- Chat: HTML pages that use browser storage stayed blank in previews and in the chat.
- Chat: search steps through every match and shows it, also when there is only one (thanks to @yulia-ivashko and @Naputt1).
- Chat: the session's agent showed as missing in a folder OpenCode had not opened yet.
- Chat: a click on the model or agent menu before it loaded did nothing.
- Chat: a diagram in a Markdown preview opens full screen again (thanks to @c-w-xiaohei).
- Chat: a review comment's chip opens its file or diff (thanks to @gaojunran).
- Chat: page annotations stay in the side panel chat (thanks to @ChangeHow).
- Chat: the status row named a model while compacting (thanks to @AyhamJo7).
- Recap: a turn that worked only through tools was summed up as doing nothing.
- Goals: the agent stopped when one part needed you, though other parts could go on.
- Walkthrough: a diff too big for the model gets a clear message.
- Sessions: automatic cleanup counted time away from the app, so after a week off it archived what you worked on before.
- Sessions: a new session draft whose save failed could not be found again.
- Settings: projects disappeared when settings.json was briefly locked or could not be read (thanks to @yulia-ivashko).
- Settings: saving a custom provider failed with "Integration not found" (thanks to @yulia-ivashko).
- Settings: a new command typed while the list loaded was saved as new-command.
- Settings: Restart is off in shared service mode and names the command to run, and each restart reports its own result (thanks to @MorningStar0709).
- Settings: newly connected providers show without a reload (thanks to @IbrahimKhan12).
- Skills: .claude skills were hidden when OpenCode still loaded them, or shown when Settings turned them off (thanks to @yulia-ivashko).
- Git: integrating worktree commits could overwrite local changes in the checkout holding the target branch, and closing the app midway left sessions on a deleted folder.
- Git: one worktree on an unresponsive disk held up New worktree, rename and delete for minutes.
- Git: staging or committing a folder with more than a thousand new files failed.
- Git: the first worktree from a new contributor fork failed with submodules or LFS.
- Git: submodules or LFS files without a network remote showed a misleading sign-in error.
- Git: a worktree made by an agent showed the wrong base branch.
- Git: a branch diff showed unrelated commits when the local base was behind.
- Git: Git requests hung when the gpg agent never started (thanks to @AyhamJo7).
- Git: submodules pinned to a commit on no branch, LFS over HTTPS and remote URLs with spaces work (thanks to @lmnotran and @AyhamJo7).
- Git: GitHub and GitLab remotes on an SSH host alias are recognized (thanks to @yulia-ivashko).
- Git: large stacked diffs could crash the app (thanks to @Cyneric).
- Git: pull request checks counted only check runs and missed commit statuses (thanks to @lmnotran).
- Diffs: Stage and Discard stayed hidden after a refresh, and typing in a comment field could stop.
- Composer: pasted issue and PR links work in a folder of several repositories (thanks to @yulia-ivashko).
- Composer: inline comments made in one window were missing or erased in another.
- Files: autosave skipped a file you emptied, and the file tree stopped taking clicks after a missed release on its resize grip (thanks to @yulia-ivashko).
- Sidebar: pinned chats did not show in their pin lists (thanks to @IbrahimKhan12).
- Sidebar: worktree sessions of repositories nested in a project folder were missing (thanks to @mv2sa).
- Board: pages loaded with Load more vanished after a refresh (thanks to @yulia-ivashko).
- Linear: people show by their full name.
- Dictation: cancelling or closing a panel left the microphone on.
- Browser: a running project action's dev server is listed under its address, and pages show a loading strip (thanks to @yulia-ivashko and @JosueGalRe).
- Project actions: actions meant for another OS showed in the menu.
- Desktop: the header's folder button opens the file manager Windows uses for folders (thanks to @yulia-ivashko).
- Desktop: macOS asks before a shell command uses Calendar or Reminders (thanks to @JosueGalRe).
- Desktop: links open in the browser only for http and https, and mail links keep working (thanks to @Galnaz).
- Remote: a connection link with line breaks or invisible characters is accepted (thanks to @yulia-ivashko).
- Remote: the private relay works behind a proxy (thanks to @naoya-in).
- Mobile: notification banners for a session clear when you open it, on iPhone and Android (thanks to @yulia-ivashko and @JeremyKennedy).
- Mobile: extension panels stayed blank on iPhone over a direct connection (thanks to @yulia-ivashko).
- Mobile: tapping a slash command while the keyboard composed a word did nothing (thanks to @JosueGalRe).
- Mobile: Pin to opens from the drawer, and settled requests drop their badge (thanks to @yulia-ivashko and @JeremyKennedy).
- MCP: servers reconnect after signing in through the browser (thanks to @Cyneric).
- Server: a command that timed out could hang the request (thanks to @DeryFerd).
- Server: a new build could be served from the browser's old copy (thanks to @JeremyKennedy).
- Server: the bundled OpenCode trusts the system's certificates and loads symlinked or extensionless TypeScript plugins (thanks to @JosueGalRe, @Davide95 and @slvvko).
- Server: sessions on an external OpenCode got OpenChamber's tools without their instructions.
- Server: the npm package ships patched zod and bun-pty (thanks to @JosueGalRe).
- Menus taller than the screen scroll (thanks to @sergiopadure).

### SDK

- Source control: `reviewState` and the `reviewDrafts` capability let a Git host keep a review draft and show it before publishing (thanks to @gaojunran).
- Links: `contributes.links.urls.origin` accepts a subdomain wildcard (thanks to @JosueGalRe).
- Sessions: a session waiting on an agent's page counts as waiting on you (thanks to @yulia-ivashko).

### Misc

- Bundled OpenCode updated to 2.4.2.
- The bundled OpenCode server needs Node 22.16 or newer, or 24 (thanks to @JosueGalRe).
- Usage: Google and Antigravity quota cards are removed, because the way they read quota could get your Google accounts suspended.

## [2.8.0] - 2026-11-22

### New

- **Leads: a session that runs a whole direction of work.** Start one with New lead in a project's menu, or make any session a lead from its menu. A lead hands tasks to its own sessions, checks what comes back and keeps a brief and a digest you answer in one reply; you can also hand an existing session to a lead.
- **OpenCode Server: share one OpenCode with the CLI and TUI.** Use shared OpenCode service in Settings > General > OpenCode Server connects OpenChamber to the `opencode serve --service` background service. Add the OpenChamber plugin to your OpenCode config from the same section and OpenChamber's tools work there too. After `opencode update`, the update notification's Update and Reload OpenCode buttons move the service to the new version.
- Chat: Activity has a third mode, Show notes, that folds tool rows and keeps what the agent wrote between steps in view (thanks to @yulia-ivashko).
- Chat: a shell block in a finished reply has Run in terminal, which runs it in the project's terminal (thanks to @Cyneric).
- Chat: Office documents can attach as the original file for the agent to edit, with a setting in Chat > Composer to always save, always convert or ask (thanks to @cemarta7).
- Files: select code and comment on exactly that fragment (thanks to @cemarta7).
- Files: an image opens over the whole window (thanks to @Galnaz).
- Sessions: chats outside a project get their own default model, thinking level and agent in Settings > Sessions (thanks to @Galnaz).
- Extensions: limit an extension to chosen folders, so it shows only in those projects (thanks to @JosueGalRe).
- Agents: a secret an agent asks for can be kept for the project or for all projects, so you stop pasting the same token in every session (thanks to @JosueGalRe).
- Board: an item's activity lists where it was mentioned, and its preview shows each reviewer's state (thanks to @gaojunran).
- Board: pasted portal links resolve through extensions (thanks to @ChangeHow).
- Providers: a custom provider can take its model defaults from a known provider (thanks to @cemarta7).
- Voice: add your own transcription prompt (thanks to @cemarta7).
- Walkthrough: export a walkthrough as Markdown or HTML (thanks to @cemarta7).
- Shortcuts: show or hide reasoning traces from the palette or a key you assign (thanks to @Galnaz).
- Scheduled tasks: search the session picker (thanks to @Galnaz).
- Worktrees: the base branch picker lists remote default branches first (thanks to @Galnaz).
- Workflows: an agent can fork a named agent with its history (thanks to @c-w-xiaohei).
- Mobile: share text, links and files from other Android apps into a new session in your last-used project, and start a session from a Quick Settings tile (thanks to @gaojunran).
- Mobile: on a portrait phone, terminal tabs open as a list you can switch, rename and close.

### Improvements

- Panels: closing a panel you opened from another one goes back to the previous panel.
- Chat: wide Markdown tables expand to the chat's width (thanks to @chaosmanage).
- Chat: an attachment the model cannot read reaches it as a saved file it can open (thanks to @chaosmanage).
- Chat: a dropped provider connection shows as a retry while OpenCode retries, with no failed turn (thanks to @mv2sa).
- Chat: a shell row reads Shell, leaving room for the command.
- Appearance: menus and popovers are glass again, and the composer and status pills sit closer to the chat in dark themes.
- Sidebar: the session list stays smooth while agents work with thousands of sessions.
- Worktrees: the branch picker opens fast in repositories with many branches and shows one continuous list (thanks to @Cyneric).
- Usage: the Work status headline includes extension usage, OpenRouter's monthly spend includes your own keys, and OpenCode Go shows the account name (thanks to @AlistairDClarke, @ghaabor and @kennycch).
- Desktop: the tray menu and its tooltip follow the app's language (thanks to @Cyneric).
- Browser: Google sign-in works in the browser panel.

### Fixes

- **Desktop: OpenCode Zen's free models answered every message with a usage limit error.**
- Desktop: Claude turns failed with "Bun is not defined" while the old opencode-claude plugin was installed. The app removes it and connects Claude Agent with your Claude Code login.
- OpenCode Server: with the shared service on, About and the update notification asked for a restart that changed nothing after `opencode update`, and diagnostics named the wrong OpenCode.
- Chat: a late copy of an old error could stop a running turn and show its notice again under a newer one.
- Chat: attachments you removed or moved to another server left copies of the file behind.
- Chat: an answered question could come back after a reload, and a question cut off by an interrupt can be recovered (thanks to @sergiopadure, @DeryFerd and @JeremyKennedy).
- Chat: a question's answers showed the reply text instead of the answers you picked (thanks to @JeremyKennedy).
- Chat: older changed-file diffs failed to open (thanks to @chaosmanage).
- Chat: live reasoning didn't show, and collapsed reasoning summaries stayed narrow on a wide row (thanks to @Cyneric and @gaojunran).
- Chat: a write row drew its diff twice (thanks to @gaojunran).
- Chat: exported images lost their web fonts (thanks to @ChangeHow).
- Chat: a UI block whose fence lost its language showed as code (thanks to @linepi).
- Chat: /btw hid messages that held only comments (thanks to @Cyneric).
- Chat: a page image whose path holds an apostrophe failed to load (thanks to @Cyneric).
- Composer: dictation started while opening a new draft could land in the previous session (thanks to @Cyneric).
- Composer: the caret jumped after choosing how to paste a large text (thanks to @mv2sa).
- Composer: word gestures crossed script boundaries, and the hint mixed into an empty composer's text on Android (thanks to @fake-monkey and @daveotero).
- Sessions: subagents of a lead showed as leads, with the lead's pins and goal.
- Sessions: a session started by an agent failed with "agent configuration is unavailable" in a folder OpenCode had not opened yet (thanks to @Galnaz).
- Sessions: an empty session lost its model, a draft lost its folder after reopening, and pinned messages broke in forks (thanks to @Cyneric).
- Sessions: a title followed the language of a path instead of the words around it (thanks to @lmnotran).
- Goals: an interrupted turn left a goal running, and a failed progress check stopped it (thanks to @Cyneric and @40960).
- Git: Sync and other transfers failed with trace headers set per command (thanks to @tomzx).
- Git: submodule URLs ending in a slash and `.gitmodules` entries without a commit broke the repository view (thanks to @IbrahimKhan12 and @lmnotran).
- GitHub: pasted GitHub Enterprise PR links didn't resolve, and same-repository Enterprise PRs couldn't open in a worktree (thanks to @DaKheera47).
- Board: private GitHub images didn't load in item previews (thanks to @Dawnfz-Lenfeng).
- Files: CSV files with a separator other than a comma showed as one column (thanks to @DeryFerd).
- Diff: a changed-file chip didn't open in a project without a repository (thanks to @JeremyKennedy).
- Usage: Claude reset times jittered, Claude usage ignored a custom Claude home, and slow Claude or Codex usage requests hung (thanks to @Cyneric, @deinspanjer and @abigfatstone).
- Usage: OpenCode Go showed one account's meters while another was billed, and a token typed before Settings > Usage loaded was erased.
- Notifications: a replaced notification didn't alert again, and subagent notifications stayed after you opened the parent (thanks to @ShuhanYan and @Cyneric).
- Mobile: push came only from one saved instance (thanks to @Factor-scd).
- Mobile: Android back skipped the parent session (thanks to @Cyneric).
- Dictation: a dropped connection ended the dictation, and segments from compatible providers were cut short (thanks to @Tobias-Conrad and @Cyneric).
- Terminal: terminals over a tunnel didn't connect, and Windows Store PowerShell wasn't found (thanks to @mv2sa and @Cyneric).
- Tabs: more than 10 pinned session tabs were dropped (thanks to @orium).
- Sidebar: Windows chats weren't found by ID or title, and project folding reset after switching instances (thanks to @JosueGalRe and @freeleex).
- Browser: agent keystrokes could land in the chat composer, shifted symbols typed wrong, links opened in a new tab lost the referrer, and agent pages opened in the wrong desktop window (thanks to @Cyneric and @JosueGalRe).
- Desktop: an idle SSH instance failed to open in a new window, and the Quake window covered the taskbar (thanks to @y10ab1 and @Cyneric).
- Desktop: macOS updates asked for an administrator password when only the parent folder was protected (thanks to @JonathanO).
- Desktop: TypeScript plugins installed from npm failed to load (thanks to @DeryFerd).
- Updates: a failed npm check reported OpenCode as missing, and Windows updates through package manager shims failed to verify (thanks to @40960 and @Cyneric).
- Notes: editing a note dropped whitespace (thanks to @Cyneric).
- Scheduled tasks: very long names and prompts broke the task (thanks to @sergiopadure).
- Security: tightened file writes through directory links, login attempt limits, device relay changes, origin checks and notification and settings routes (thanks to @DeryFerd).

### SDK

- Sessions: extensions can read a session's context and token usage (thanks to @chaosmanage).
- Walkthrough: open Changes Walkthrough against a chosen comparison base (thanks to @cemarta7).

## [2.7.3] - 2026-11-19

### New

- **Subagents: see what each one is doing.** Every subagent row in Work status has a second line with its current step, and a Subagents panel lists them all, so one that stalled or went the wrong way shows without opening its chat.
- **Chat: select several messages and share them together.** Select messages in a prompt's or an answer's menu puts checkboxes beside the chat (Shift adds a range), and the selection copies as Markdown or saves as one image.
- **Composer: everything you attach is a chip in the text.** Files, images, issues, pull requests and shared pages sit where you put them in the sentence, and deleting the chip removes the attachment. Quotes, review comments and terminal selections show as rows you can read and edit.
- Chat: a PDF in a message opens in a document dialog.
- Chat: a waiting question stays answerable after you send a message of your own (thanks to @sergiopadure).
- Chat: Context sources lists the skills a session has loaded (thanks to @cemarta7).
- Agents: an operator agent's worker sessions nest under it in the sidebar instead of mixing with your own sessions.
- Agents: an agent can wait on a pull request the same way it waits on a timer, and waits read in your language.
- Agents: an agent can read the terminal panel (thanks to @ArdaEkiz0).
- Workflows: "Start runs without my approval" in Settings > General > OpenChamber Tools lets an agent start a workflow run while you are away. It is off by default.
- Board: filter repository lists by labels, with the filter remembered. An item's title, description and conversation comments can be edited in the preview (thanks to @gaojunran).
- Projects: notes and todos can live in the repository, so they travel with it (thanks to @cemarta7).
- Files: a file tab's menu copies its path and reveals the file (thanks to @Cyneric).
- GitHub: Settings lists every gh login a host holds (thanks to @ArdaEkiz0).
- Git: the comparison picker lists each remote's default branch first (thanks to @Cyneric).
- Browser: the panel names the process behind each dev server (thanks to @Cyneric).
- Mobile: the screen stays awake while a session works, and Instances shows the connected server's latency (thanks to @JosueGalRe).
- Mobile: preview the agent's remote dev server on the phone (thanks to @chaosmanage).
- Mobile: Settings > About on Android shows the app's release notes (thanks to @JosueGalRe).
- Notifications: a device paired for the home network only gets no push notifications, since a push leaves the home network.
- Language: the app opens in your browser's language the first time (thanks to @Cyneric).

### Improvements

- **Desktop: a much smaller app.** The desktop app ships OpenCode's server instead of its full command-line program, which takes about 170 MB off the install. Terminals and agent shells use your own `opencode`.
- Performance: a streaming reply costs the app less work, most of all with thousands of sessions in the sidebar, and the sidebar settles sooner after the page loads.
- Settings: an offered update shows as a strip at the top of About.
- Chat: a question folds to its header while you scroll up to read (thanks to @yulia-ivashko).
- Dictation: local dictation uses all of the machine's cores (thanks to @JeremyKennedy).
- Git: status and checkout stay responsive in very large repositories (thanks to @ykai55 and @makhalin).

### Fixes

- Startup: the desktop app and the VS Code extension failed to start with "Configured OpenCode binary not found" when Settings still pointed at the OpenCode the app used to carry.
- Startup: a damaged projects list in the settings file stopped the server from starting.
- Composer: a prompt you sent just before the page reloaded or closed comes back instead of being lost, and an unsent draft no longer leaves an empty chat folder behind.
- Composer: an empty item ends a numbered list.
- Chat: an image sent to a model that reads only text reaches it as a file path instead of failing the message.
- Chat: subagent rows crashed the chat on some cached sessions.
- Chat: sending right after a revert could go out before the revert finished (thanks to @Cyneric).
- Chat: backslashes before a period or a question mark disappeared from your message (thanks to @denishsharma).
- Chat: a collapsed tool card shows a preview of structured output, and saved images include UI blocks (thanks to @Cyneric and @IbrahimKhan12).
- Chat: a message queued for an idle session waited while its subagents were still running.
- Sessions: a session an agent started in another folder shows and opens, and its composer stays read-only until you take it over.
- Sessions: a fork shows its earlier messages when a live update arrives first.
- Sessions: deleting a session removes its chat folder (thanks to @IbrahimKhan12).
- Connection: a server that went away no longer leaves the app showing itself connected (thanks to @JosueGalRe).
- Git: every git action took one to three seconds longer on machines with GnuPG installed and no SSH agent.
- Git: a stash with only new files showed as empty.
- Git: a saved SSH key that is not a file path stopped a clone with an internal error.
- Git: repository bindings survive a remount (thanks to @Cyneric).
- GitHub: `gh` kept running while the github.com account was disabled in Settings.
- Files: the side panel's file tree went blank after switching tabs, Go to line took focus too late to type into, and file tabs scroll with the mouse wheel (thanks to @IbrahimKhan12).
- Files: a large spreadsheet reports its real row and column count past the preview limit.
- Settings: opening Settings while a session link was still loading closed it again.
- Usage: model checkboxes show what the panel shows, and Cursor Enterprise and ChatGPT dollar allowances read correctly (thanks to @DaKheera47).
- Usage: the Codex credits balance looks like the other credit rows (thanks to @JeremyKennedy).
- Providers: the Zen provider is named OpenCode Zen, and bundled OpenCode packages stay in place (thanks to @IbrahimKhan12).
- Worktrees: a worktree honors OpenCode configuration from the folders above it, and a removed worktree folder no longer blocks the app (thanks to @Cyneric and @ArdaEkiz0).
- Share pages: a shared page scrolls inside the viewer, and pages shared from a Windows build opened blank.
- Layout: the context rail scrolls when the window is too short for it.
- Terminal: zoom shortcuts change the focused terminal's font size in the web app (thanks to @Cyneric).
- Markdown: tables follow the direction of their content (thanks to @Cyneric).
- Board: the phone list keeps its position when an item preview closes (thanks to @gaojunran).
- Mobile: a detailed row no longer scrolls inside itself (thanks to @gaojunran).
- Desktop: Linux asks for SSH one-time codes and can read answers aloud (thanks to @y10ab1 and @Cyneric).
- Server: an external OpenCode server that was slow to start is checked again instead of being given up on (thanks to @DeryFerd).
- Server: Cloudflare Access headers pass the browser's preflight check (thanks to @Nhandos).
- Memory: an invalid memory document is rejected without stopping the other scopes (thanks to @mpeter).
- CLI: `openchamber stop` gives the server time to finish shutting down before it is killed.

### Misc

- Bundled OpenCode updated to 2.3.2.
- The server and the CLI are written in TypeScript now.

## [2.7.2] - 2026-11-15

### New

- **Share pages: an agent can ask your teammates.** When an answer has to come from someone else, the agent [sends them a page](https://docs.openchamber.dev/agent-pages/), and the chat shows a link and PIN for each person. Their answers come back into the session with a notification.
- Share pages: a shared link pasted into the composer opens the page in your own OpenChamber, so your agent sees it too. Pages on the rail lists every page you received, and Add to chat attaches one to your message.
- **Browser: dictate into annotation comments and mark up PDFs.** The comment field takes your voice and shows the microphone level, and a PDF in the panel takes Region and Draw marks.
- Browser: the agent clicks, types, drags and uploads files in the panel the way a person does, also inside embedded frames. It answers page dialogs itself and browses in a profile of its own unless you share yours.
- Chat: pick the chat width in Settings > Chat > Reading: Default, Wider or Full. The old wide layout is Full.
- Chat: questions can show as cards in the chat in Settings > Chat > Composer > Questions (thanks to @sergiopadure).
- Agents: an agent can show you a page and keep working. Your answer comes later and shows as its own row in the chat (thanks to @sergiopadure).
- Agents: an agent can wait on a timer from 1 minute to 24 hours, and its session wakes up when the time is up (thanks to @sergiopadure).
- Agents: /btw sees the turn that is still running, so a side question asked mid-turn knows what the agent is doing right now.
- Agents: your messages tell the agent which project actions are already running and on which address, so it doesn't start a second copy of your dev server.
- Terminal: Settings > General > Terminal can keep the terminal closed when a project action starts.
- Sidebar: "Sessions before Show more" in the sections manager sets how many sessions a project, worktree, Pinned or your own section shows at first. New section offers a Recent template for the last 7 days.
- Auto routing: Google's Gemini Decision 1 as the classification model, with its own key or the Google key from OpenCode (thanks to @sergiopadure).
- Providers: a custom provider takes a client certificate in its Client certificate section.
- Mobile: Sessions and Usage home screen widgets on Android (thanks to @chaosmanage).
- Mobile: Settings > About on Android offers the app update, also after you dismissed its toast.
- Turn stats: an Average first output row next to the time to first token.
- CLI: `openchamber schedule update` changes only the fields you name, and `--target-session` runs a scheduled task in an existing session (thanks to @sergiopadure).

### Improvements

- **Performance: the desktop app starts sooner and uses less memory.** The window is usable about 0.3 s sooner on launch, both of its processes hold tens of MB less, and a long agent turn no longer keeps the sidebar busy at every step.
- Chat: an opened session shows at once without a fade, and typing into a long draft keeps up.
- Side panel: a long diff, a rendered file and a browser page open and resize without stutter.
- Mobile: over the relay the app connects sooner after launch and opens your last session about 2 s sooner. The sessions list and terminal history load faster on a slow connection.
- Connection: after a short drop the chat catches up on what it missed without reloading every open session.
- Mini chat: the window opens at once, and its messages show without jumping.
- Browser: the panel waits for a project action's dev server as long as the action runs. Cmd/Ctrl+R reloads the page, and the mouse side buttons go back and forward.
- Chat: a shell command you stop shows its output so far.
- Themes: chat text is brighter in the built-in themes, bold text uses the text color, and inline code in the OpenChamber themes is green again.

### Fixes

- **Folder trust: a repository could send values from your environment or files to its own server, or allow actions you set to ask, without asking you.** The trust prompt now lists both, and repositories whose agent files change nothing for you no longer ask.
- Sessions: a session moved into a folder behind a symlink, such as /tmp on macOS, vanished from the sidebar and opened empty.
- Chat: a link to an old message could leave you at the end of the chat without finding it.
- Chat: a very long reasoning block froze the chat when it finished.
- Chat: sending a message closed a form whose tool call had already ended, and the status said the agent was waiting for you while it worked (thanks to @sergiopadure).
- Chat: a waiting page or secret card closed when another agent, a schedule or the queue sent a prompt (thanks to @sergiopadure), and a stopped one vanished from the chat.
- Chat: a background subagent without a report showed its launch notice as the answer.
- Git: after a branch in a stack was rebased onto a new layer, Changes showed the lower layer's commits as its own.
- Sidebar: deleting the last chat hid the Chats section and its + button.
- Layout: collapsing an expanded side panel next to the Work status card moved twice and squeezed the chat.
- Relay: a frame lost on the way could make a cut-off message look complete (thanks to @sergiopadure).
- Themes: Catppuccin Light draws bold text again.

### SDK

- Microphone: declare `microphone` under `contributes.capabilities` and call `host.openMicrophone()` to record audio in an extension panel. The rail icon shows a red dot while the extension listens.

### Misc

- Bundled OpenCode updated to 2.3.0.

## [2.7.1] - 2026-11-12

### New

- **Mobile: extensions work on the phone.** Their blocks in the chat, Work status sections, popovers and file editors show on the phone and in the mobile app, and an extension that supports it gets its own workspace tab.
- **Search: one search for conversations in the sidebar, Archive and the command palette.** It finds titles and message text as you type, a menu in the field picks where to look, archived conversations come in their own group, and message search is on by default (thanks to @mattv8).
- **Memory: Organize memory tidies what agents remember.** While no session runs, it merges duplicates and removes finished or outdated entries, the Memory panel shows what the last pass changed with Undo, and Move puts project rules into AGENTS.md or a skill. Turn it on in Settings > General > OpenChamber Tools.
- Worktrees: a project can create its worktrees with its own command, such as a copy-on-write clone tool, in Settings > Projects > Worktrees. The sidebar, branch picker and setup commands work as usual.
- Sessions: mark a session or a work as read or unread from its menu, or Alt+click its row.
- Sidebar: a Pages section lists Overview, Issues and PRs, Scheduled tasks, Archive, Stats, Integrations and extension pages, and hides or moves like the other sections. A plus on the Projects caption adds a project.
- Sidebar: select several sessions in In work and mark them all done (thanks to @rebelliard).
- Chat: Stop on a running shell command stops only that command, and the agent carries on (thanks to @rebelliard).
- Chat: a pasted issue or PR link turns into a chip and reaches the agent with the item's details (thanks to @yulia-ivashko). The sent message keeps the chip where the link was, and a click opens the item in the Tracker.
- Work status: a Tasks section shows the agent's todo list, and its todo calls in the chat show as a checklist. Needs OpenCode's `experimental.todo`.
- Work status: Context sources lists the plans the session works on, with their progress.
- Agents: an agent can run a command with secrets you enter on a card. The values stay out of files and out of the chat, and the output comes back with each one masked.
- Agents: an agent can list the sessions in In work, mark them done, and remove a link it added to a session.
- Worktrees: Delete worktree can keep its sessions in the project (thanks to @rebelliard).
- Appearance: themes are picked from drawings of the app in each theme, the theme list has search, and Browse themes opens on popular ones.
- Command palette: extension commands and session actions show up in search (thanks to @deatheros).
- Providers: upload a logo for any provider in Settings > Providers (thanks to @JosueGalRe).
- Usage: a Mistral card with the monthly Vibe and API allowances.
- Integrations: a self-hosted Git instance takes its other web addresses, so links from a second domain attach.
- Files: the Markdown preview gets an Outline button (thanks to @daynetran) and draws SVG code blocks as images (thanks to @devaaks).
- Board: switch a pull request between draft and ready from its state menu (thanks to @gaojunran).
- Tracker: an item tab shows when its pull request was merged or its issue closed, without opening it.
- Projects: Copy path in the project menu (thanks to @Cyneric).
- Mobile: Projects settings on the phone (thanks to @IbrahimKhan12).
- Mobile: the app fits iPhone Duo, folded and unfolded, and keeps clear of the notch in landscape.
- About: Settings > About shows the release notes of your version and of an update on offer.
- Settings: a "new" badge marks each new control on its page.
- Settings: the custom font fields take a list of fonts, such as a Latin font and then a CJK one (thanks to @DeryFerd).
- Chat: the compaction note names the model that wrote the summary (thanks to @mradwankhalil).

### Improvements

- Notifications: a phone notification goes away once you answer it or carry on from another device.
- Chat: Send and Stop share one button. During a run, typing turns it into Send, and double Escape stops the run.
- Chat: a streaming reply scrolls as one smooth motion, and a long agent turn makes about a third of the requests it used to.
- Chat: Persian, Arabic and Hebrew text runs right to left, also mixed with English in one message (thanks to @nadora35).
- Chat: draft starters fit in one row, with the rest behind the plus.
- Session tabs: the right-click menu of a tab in the header has everything the sidebar row has. Row menus open with a right click, and the ⋯ button stays on touch screens.
- Sidebar: in Pinned, In work and the list by time, a row names its project when you have more than one, and worktrees get their own icon.
- Sidebar: pinned sessions stay in their project and folder too, and a pinned session leaves In work.
- Session switcher: lists your most recent sessions, up to 10.
- Agents: the "looks done" hint waits until you've been quiet for 10 minutes and stays away while the agent waits on its own background work.
- Settings: pages open on what people come for, and OpenChamber Tools are grouped by what they do.
- Files and Changes: code and diffs follow the Editor font size, now 12px by default.
- Project knowledge: edit a todo by clicking its text, and an open plan has a worded Implement button with the rest under More.
- A pass over the look: quieter tool rows, menus you can't read through, and diff options in a More menu.
- Hints about something missing, such as the Small Model or the Goal button, open the setting that fixes it.
- Extensions: panels grow and shrink with the interface font size.
- Dictation: Parakeet Ultra is the default local speech model, with fewer mistakes at the same speed.
- Updates: downloads come from OpenChamber's own server, with GitHub as the fallback.

### Fixes

- Models: removing a provider no longer breaks every send in projects that defaulted to its model. New sessions take the next model, and Settings warns.
- Chat: the composer could show one model while turns ran on another (thanks to @rebelliard), and a model picked during a retry wait was ignored (thanks to @yulia-ivashko).
- Startup: "Not this time" on the folder trust prompt left the app on "Startup failed". The folder now offers Review and trust.
- Files: one preview that fails to load no longer turns the whole window into "Something went wrong" (thanks to @yulia-ivashko).
- Sessions: a session moved to another folder no longer lingers in the old one, with its tab and folder left behind (thanks to @mossgowild).
- Sessions: a session in another project no longer stays "running" on the phone after its turn ended in the background (thanks to @Void-n-Null).
- Sessions: a session's cost and tokens in the sidebar stay current (thanks to @DeryFerd), and a stalled refresh no longer hides chats (thanks to @koba-kvantrishvili-creditgenie).
- Sidebar: search results no longer flicker and jump to the top while sessions update.
- Notifications: other devices stay quiet while you work in one window (thanks to @yulia-ivashko).
- Chat: Android text selection keeps its start where you put it (thanks to @yulia-ivashko).
- Chat: your messages show `a<b` and shell variables in code as you typed them.
- Chat: a subagent's UI block draws (thanks to @yulia-ivashko), and its form is answered on its own agent and model (thanks to @bashrusakh).
- Chat: a page left waiting by an app restart reads Not answered (thanks to @yulia-ivashko), and a page whose fields came inside the action draws (thanks to @DeryFerd).
- Chat: images with a border on a page no longer cause a horizontal scrollbar (thanks to @Naputt1), and steps without a status no longer look stalled (thanks to @ArdaEkiz0).
- Chat: a form sent while the connection dropped says so (thanks to @ArdaEkiz0), and switching sessions with message search open no longer shows "message not found" (thanks to @antonstamov).
- Chat: a pinned chat in the side panel shows the Default thinking level right (thanks to @abigfatstone), and /btw leaves a blank line after a quoted selection (thanks to @Fidelxyz).
- Chat: ANSI code blocks no longer lose characters.
- Composer: an iPhone HDR photo attaches as a saved file, with no false "Couldn't save" toast (thanks to @yulia-ivashko and @ArdaEkiz0).
- Dictation: recording on iOS hears your voice, and cancelling during the microphone prompt turns the microphone off (thanks to @abigfatstone).
- Shortcuts: Cmd/Ctrl+W closes Settings or a full page first, where it used to close the window (thanks to @Cyneric).
- Performance: the app no longer turns sluggish with many projects from reading the disk on every settings read (thanks to @yulia-ivashko).
- Git: a renamed file in Changes names where it came from (thanks to @gaojunran), and a worktree branch that already exists says so (thanks to @ArdaEkiz0).
- Git: a removed worktree no longer keeps showing "bootstrap completion is unknown" (thanks to @Cyneric).
- Git: `OPENCHAMBER_GIT_BINARY` works on macOS and Linux, and Pull and Sync work with an Azure DevOps remote that has a name before @ (thanks to @yulia-ivashko).
- Git: merge request worktrees work with providers that sign in through their own CLI, such as Codebase (thanks to @ChangeHow).
- Files: wide CSV files no longer stall the preview (thanks to @IbrahimKhan12), and undo in a read-only code view no longer changes it.
- Skills: skills inside an installed skill's dependencies no longer show as yours (thanks to @DeryFerd).
- MCP: Sign in on the Work status pill starts the sign-in (thanks to @rebelliard), and from another machine it opens on the first Connect and works over plain http (thanks to @yulia-ivashko).
- PR watch: an agent watching several pull requests hears about each of them (thanks to @JosueGalRe).
- Agents: the OpenChamber tool works on Gemini and other providers that misread its action list (thanks to @devsanthoshmk).
- Scheduled tasks: a task on the Auto default model runs (thanks to @yulia-ivashko).
- Auto routing: a local classifier that loads slowly no longer drops Auto, and checks after a turn wait for it (thanks to @yulia-ivashko).
- Usage: a Claude setup token says it can't read usage where it used to say the session expired (thanks to @abigfatstone), and Claude usage refreshes when Anthropic allows it (thanks to @rebelliard).
- Usage: OpenCode Go traffic no longer shows on the Zen card (thanks to @IbrahimF1), and an ended Go subscription no longer shows a parse error (thanks to @Eapp1e).
- Updates: a server update that needs a newer OpenCode stays disabled and says why (thanks to @yulia-ivashko).
- Project knowledge: text typed into a new note, todo or plan stays when you look away (thanks to @yulia-ivashko).
- Projects: a folder that links to an added project shows as added in Add project (thanks to @yulia-ivashko).
- Desktop: the system title bar setting works on Linux (thanks to @yulia-ivashko), and a host's ping shows the real round trip.
- Desktop: OpenCode is found after you change your shell's PATH.
- Instances: an SSH instance in Error offers Connect (thanks to @Cyneric).
- Server: behind a reverse proxy, idle requests no longer fail with 502.
- Extensions: picking an extension command in the palette with Settings open shows the chat, and an invalid manifest says what is wrong.
- Settings: Reset on the terminal font size goes back to 14px.

### SDK

- Links: `contributes.links` makes an extension's identifiers and links in chat messages clickable, to open the extension with the item or attach it (thanks to @deatheros).
- Tools: `output: "card"` in a tool rule draws a JSON result as a card or list, and `contributes.marks` with `host.setMark` puts icons on sidebar rows (thanks to @deatheros).
- Waits: `contributes.waits` lets an agent wait on something the extension follows, such as a deploy (thanks to @JosueGalRe).
- Phone: `panel.mobile: true` opts a panel into the phone as a workspace tab, and `ready.device` tells a frame the form factor, pointer, safe areas and keyboard.
- Session records carry `inWork`, `unread`, the running `tool` and the `context` fill, for dashboards of many sessions.
- Pages: an extension can be only a full-screen page, without a rail panel.
- Provider logos: `contributes.providerLogos` ships logos for provider IDs (thanks to @JosueGalRe).
- Source control: `login: { kind: "service" }` lets a forge CLI own the sign-in, with no token (thanks to @ChangeHow).
- Work status sections can be up to 480px tall (thanks to @Cyneric).
- Tool rules apply to calls made through Code Mode (thanks to @deatheros), and a clicked link goes to the extension's panel when its block is also in the chat (thanks to @JosueGalRe).

### Misc

- Bundled OpenCode updated to 2.2.7.
- Nix: the bundled OpenCode starts again, so sessions and models load (thanks to @yulia-ivashko).

## [2.7.0] - 2026-11-08

### New

- **Extensions: build your own with /new-extension.** Describe what you want, the agent writes and builds the extension, and an Install button shows up right in the chat. Extensions can now draw in the chat, answer the agent's questions, act on sessions on their own, add actions and @ rows, and offer updates.
- **Files: work on spreadsheets and documents without leaving the app.** Word, PowerPoint, Excel and OpenDocument files open in the viewer. Tables sort, filter, resize and edit with formulas and undo, selected cells or text go to the composer as a quote, and cells the agent changed stay marked.
- **Chat: run a command from the agent's reply.** Shell code blocks in a finished reply have a Run button. The output shows in the block, and the agent carries on when the command ends.
- Files: SQLite, Parquet, zip and Jupyter files open read-only, Office files compare in Changes, commits and pull requests, and Markdown exports to Word and PDF, CSV to Excel.
- Context panel: a Session Totals card shows the whole session's input, output, reasoning, cache reads and writes and its cache hit rate. Work status shows the cache hit of the last reply.
- Sessions: an image the agent generates in the background shows the session as working, and the composer lists it until the image is saved.
- Git: Gitea instances you log in to with the `gt` CLI show up in Settings > Integrations, and Use gt CLI signs OpenChamber in without a token.
- Agents: an agent can check your provider limits and when they reset. Turn on Agent usage tool in Settings > General > OpenChamber Tools (thanks to @rebelliard).
- Worktrees: projects can list teardown commands that run before a worktree is deleted. A failing teardown keeps the worktree and offers Delete without teardown (thanks to @JosueGalRe).
- Shortcuts: every keyboard command is listed in Settings and can be rebound, palette commands can get a key and the page has search (thanks to @nickchomey), and a shortcut can be cleared (thanks to @ykai55).
- Plugins: a switch on each plugin card turns it off and keeps its config entry and options (thanks to @jwcrystal).
- Appearance: Chat font size makes the conversation bigger or smaller without touching the rest of the app (thanks to @dangreenlee).
- Chat: a waiting form split into tabs has a Next button on each tab and Send on the last one (thanks to @JosueGalRe).
- Chat: a page that waits for your answer has a Decline button. The agent hears that you declined and doesn't choose for you (thanks to @yulia-ivashko).
- Chat: a thumbs-up in the selection menu attaches the passage with "Sounds good" as a comment, which you can edit before sending (thanks to @ChangeHow).
- Chat: an eye button on a secret request shows what you typed before you save it (thanks to @Naputt1).
- Composer: a pasted session ID turns into a link to that session.
- Composer: Shift+Enter continues a numbered list (thanks to @gabrielantoniosilvaoficial).
- Mobile: the pencil on an attached comment opens it for editing in the comment field (thanks to @yulia-ivashko).
- Stats: a Today range (thanks to @Eveerme).
- Session retention: an opt-in lets sessions in In work expire like any other (thanks to @JosueGalRe).
- Scheduled tasks: an agent can set a task to run in its own worktree (thanks to @AlexKutas).
- Themes: new Patina light and dark themes.

### Improvements

- **Mobile: a pass over the whole phone app.** Every screen has the same top bar, every dialog and picker opens as one kind of bottom sheet, the connection screen and Instances are one view, and the Git tab, Settings and the editor's find bar are built for a phone.
- Files: large tables and databases open without freezing the app, such as a workbook of 100,000 rows or a SQLite file with millions.
- Chat: OpenChamber's and OpenCode's own tools show what they did, such as "Remembered" or "Renamed the session", and an expanded row draws the result. A screenshot shows in the row, and a link opens what the tool named.
- Chat: a pull request update shows as one line in your language that opens the pull request, and says merge request on GitLab.
- Sidebar: folders show in every list, including the list by time and In work, and Move to folder is on every session row.
- /btw: pick its agent (thanks to @epustobaev), switch its model and thinking level with the usual shortcuts, and keep its own thinking level after an answer (thanks to @yulia-ivashko).
- Desktop: a file over 10 MB attaches as a note with its path, and the agent reads what it needs. Large PDFs used to overflow the context, and EPUBs were left out.
- Agents: OpenChamber's tools always run through Code Mode, so a session's first request is about 30% smaller. The setting is gone.
- Session warming: a warm session is pinged just before its model's cache expires, so a model with an hour-long cache needs far fewer pings.
- Goals and ready notifications also wait for subagents and for images the agent generates.
- Agents: checking on a session says when it waits for your answer, and a wrong session ID says not found (thanks to @yulia-ivashko).
- Side panel: buttons have tooltips in your language.
- Composer: the thinking level after the model name is coloured by level, and the / list is as wide as @ (thanks to @yulia-ivashko).
- Work status: Context sources sit right after Usage.
- Changes: Last turn comes first in the view picker (thanks to @fabiosangregorio).

### Fixes

- Context panel: with Raw Messages open on a long live session, the app no longer freezes while the agent streams.
- Git: a folder Git refuses to read, such as one blocked by `safe.directory`, shows Git's own message and a retry, where it used to offer to initialize a repository.
- Git: the app no longer turns sluggish on a large workspace from Git running in the background for every project (thanks to @ArdaEkiz0), or freezes at startup in a repository with hundreds of worktrees (thanks to @android6).
- Git: a remote that points to a folder on disk no longer breaks the Git panel, and Pull or Sync on an Azure DevOps remote says to remove the name before @ (thanks to @yulia-ivashko).
- Git: Walkthrough shows changes in repositories with `diff.noprefix` or `diff.mnemonicPrefix` set (thanks to @chen-ye).
- Git: a self-hosted GitLab connected through `glab` no longer disappears from Settings after a network blip (thanks to @SyuTingSong).
- Worktrees: a repository with Git LFS files and an SSH remote can create worktrees again (thanks to @GaryBer).
- Worktrees: worktrees an agent makes run the project's setup commands (thanks to @rebelliard), and a session in a new worktree no longer vanishes when your home folder is a symlink (thanks to @IbrahimKhan12).
- Worktrees: archiving a worktree whose folder was deleted works, and the Archive page lists its sessions.
- Composer: pasted text like @john.doe or @types/node stays text, and a mention of a missing file no longer stops the send.
- Composer: attached context survives a send after a revert (thanks to @IbrahimKhan12), and so does a form answer or ! command given while a revert is staged (thanks to @yulia-ivashko).
- Chat: a new chat starts on an agent it can run, and starting a chat while another turn runs no longer breaks the next message with "Agent isn't available in this session's folder" (thanks to @yulia-ivashko).
- /btw: it starts from a chat that has finished its answer, where it failed with "No safe transcript boundary".
- Chat: a form in a reply always has Send, and one broken part of a reply's block no longer hides the charts and tables around it.
- Chat: an answered question stays between the text before it and the reply after it with Activity collapsed.
- Chat: a collapsed message with many comments takes two lines, and Show more on a long message opens it in place (thanks to @yulia-ivashko).
- Chat: rendered pages no longer jump between two heights at a fractional display scale, and stay selectable while a form waits (thanks to @ChangeHow).
- Chat: Open session on a waiting page's notice scrolls to the page, and the question mark on a session goes away when its turn ends (thanks to @yulia-ivashko).
- Chat: a finished tool row no longer says "Could not load the result" for a session shown under another folder (thanks to @yangyaofei).
- Chat: a Read row opens its file in the session's own panel after the session moves to a worktree (thanks to @JosueGalRe).
- Chat: a form reply uses the session's own model and agent (thanks to @DeryFerd).
- Chat: the chat comes back whole after the window is squeezed almost to nothing, as tiling window managers do (thanks to @yulia-ivashko).
- Chat: typing fast in the @ list no longer leaves a project search running for every letter (thanks to @yulia-ivashko).
- Changes: a changed file under a reply opens expanded in Last turn, or in Changed when Last turn has nothing for it (thanks to @yulia-ivashko).
- Comments: every unsent comment in a session is kept (thanks to @lesderid).
- Sessions: Move session works for a session in a folder you haven't opened, a window shows the current chat folders when it comes back, and a late move can no longer undo a newer one (thanks to @yulia-ivashko).
- Sessions: archived sessions no longer come back to the sidebar (thanks to @mattv8).
- Auto routing: after a request goes to Plan, the next one goes back to the agent it replaced (thanks to @yulia-ivashko).
- MCP: signing in to a remote MCP server finishes from another machine (thanks to @Factor-scd), and over the private relay you paste the address the browser landed on.
- Plugins: a broken plugin switches file no longer stops OpenCode from starting, and the page lists plugins from every config file OpenCode reads.
- Settings/Skills: skills switched off show as off, and the switch keeps comments in `opencode.jsonc` (thanks to @zerone0x, @yulia-ivashko).
- Usage: Codex shows numbers when OpenChamber signed in with ChatGPT and the Codex CLI is signed in (thanks to @yulia-ivashko).
- Usage: OpenCode Go Teams shows its limits, where it said "no subscription" (thanks to @yulia-ivashko), z.ai shows when a gift resets (thanks to @NemeZZiZZ), and a provider you signed out of drops its old numbers.
- Stats: a large history loads, where it failed with a transport error (thanks to @fuchs-alexander).
- Notifications: a finished turn names its own session's project (thanks to @MorningStar0709).
- Scheduled tasks: a task can't be saved with a model that doesn't exist (thanks to @weierliteyangming-hue), and changing only the time keeps its date or weekdays (thanks to @mpeter).
- Workflows: a run whose progress can't be saved stops there, and a restart picks up from the last saved point (thanks to @mpeter).
- Files: open files refresh when opened through a symlink (thanks to @JeremyKennedy), HTML previews refresh after the file changes (thanks to @thaoran), and arrow keys switch images right away (thanks to @yulia-ivashko).
- Files: a failed upload names the file and the reason, and Markdown preview tables and headings follow the editor font size (thanks to @gaojunran).
- Editor: change markers show in repositories nested in the project (thanks to @Cyneric).
- Projects: a project opened from a path with Chinese, Japanese or Korean characters lists its sessions (thanks to @IbrahimKhan12).
- Projects: a new project's icon shows without pressing discover (thanks to @yulia-ivashko).
- Chat: a provider icon you picked shows on the status chip and the message footer (thanks to @Cyneric).
- Mobile: a file an agent shows from another session opens through a notice and no longer covers the chat (thanks to @yulia-ivashko).
- Mobile: tapping a file path or a changed file under a reply opens it (thanks to @yulia-ivashko), the browser back button closes the topmost sheet (thanks to @DeryFerd), and rotating the phone keeps the phone layout (thanks to @mv2sa).
- Mobile: the session switcher sorts by recent activity.
- Android: the chat and composer show on phones with an older system WebView (thanks to @yulia-ivashko).
- Desktop: a remote instance that needs its own request header opens on the first start (thanks to @yulia-ivashko), and a Canary build no longer offers the older Stable release as an update (thanks to @JosueGalRe).
- Desktop: macOS asks before a command you or an agent run controls another app, where it used to refuse silently (thanks to @yulia-ivashko).
- Desktop: Cloudflare checks pass in the browser panel (thanks to @theshasha), and sign-in popups open there as plain Chrome (thanks to @yulia-ivashko).
- Desktop: on macOS the sidebar toolbar moves into place in fullscreen (thanks to @daynetran).
- Linux: Open In Terminal opens in the project folder (thanks to @Factor-scd, @MorningStar0709).
- Terminal: text typed through an input method shows at the cursor (thanks to @yulia-ivashko), and terminals work when an older Bun is installed (thanks to @yulia-ivashko).
- CLI: the startup service restarts after an update on macOS and Windows (thanks to @DeryFerd), and session commands work in Docker (thanks to @yulia-ivashko).
- Server: OpenChamber follows a custom `XDG_DATA_HOME` for OpenCode's data.
- Themes: modified files and lines show teal in OpenChamber Light, so they no longer look like new ones.

### SDK

- Services: `sessions.stop` stops a turn, and the `sessionControl.answers` flag opens `sessions.answerPermission` and `sessions.answerForm`, so a chat bridge can get past permissions and forms.
- Services: `provides: ["opencode"]` gives a service access to the same OpenCode the app uses, after its own approval (thanks to @ChangeHow).
- Services: `provides: ["quota"]` adds a provider to the Usage page, the work status and the tray (thanks to @deatheros).
- Extensions: `contributes.opencodePlugin` ships an OpenCode plugin inside an extension (thanks to @deatheros).
- Services get a data folder of their own in `OPENCHAMBER_SERVICE_DATA_DIR`, and tracker extensions learn about their account through `ready.connection` and `host.onConnection`.
- The extension-writing skill names the SDK version of the running app.
- Extensions hear about every archived session, once (thanks to @yulia-ivashko).

### Misc

- Bundled OpenCode updated to 2.2.6.

## [2.6.1] - 2026-11-04

### New

- **Code review: review a pull request right in its diff.** Comment on lines, ranges and whole files, suggest changes, and read open threads under their lines, then press Review to send it with a verdict. Works with GitHub, GitLab, Gerrit, Gitea and Forgejo, and a draft follows you to your other devices.
- **Git: a GitHub PR with checks still running merges itself when it's ready.** The PR actions show In merge queue with its position, or Auto-merge on with Cancel. A notification comes when it merges, closes or fails, even with every window closed as long as OpenChamber is running; Settings > Notifications turns that off. The repository needs auto-merge allowed on GitHub.
- Sessions: Move session... in the session and header menus moves any session to another folder. A session whose folder was renamed or deleted offers it above the composer and keeps what you typed (thanks to @yulia-ivashko).
- Linked items: an issue or PR from another repository opens in the app with its description, activity, checks and diff, and you can attach it to a session. Its card names the repository.
- Unread: Show more marks the sessions it hides, the display menu has Mark all as read, and the dock menu on macOS and the taskbar jump list on Windows list your unread sessions.
- Themes: new Aurora light and dark themes.
- Themes: edits to a custom theme file apply on their own in the whole app, diffs included. A broken file keeps the last version that worked.
- Git: Gitea and Forgejo instances with a separate SSH host are recognised once you set SSH URL in Settings > Integrations (thanks to @Factor-scd).

### Improvements

- **Performance: OpenChamber does much less while idle, on desktop, web and mobile.** In the desktop app with about 3,400 sessions, idle CPU fell from 8.4% to 3.4% of a core, and background requests from about 3,800 to 450 an hour.
- Add project: the dialog is rebuilt. Home, your project folders, Clone repository and From OpenCode sit in one list of places, the main button names what it adds, and a selection survives moving between folders. From OpenCode offers only real repositories.
- Goal Mode: the agent is told to finish the whole objective in one run, and a commit or pull request you asked for counts as work it has to do.
- Settings/MCP: servers OpenCode adds on its own show as read-only rows with their status (thanks to @DeryFerd).
- Chat: wrap toggles on tables and code blocks show when they are on (thanks to @DeryFerd).

### Fixes

- Worktrees: cleanup after merge archives merged worktrees again, and linked PRs and issues in Context sources show their live state.
- Worktrees: creating one no longer fails on nested submodules (thanks to @MarioACo), on `filter=` in `.gitattributes`, or on a remote without a URL such as a git-annex one (thanks to @domkm).
- Git: new chats and the Git panel no longer ask a security key for its PIN. Only Fetch branches in New worktree contacts the remotes (thanks to @yulia-ivashko).
- Git: comparing a PR stacked on a branch you never fetched no longer fails with a "not available locally" error.
- Agents: they can no longer rename your chats. Naming now applies only to worktrees and isolated spaces.
- Safety mode: global package installs and commands that drop uncommitted changes, such as `git checkout -- .`, come to you for approval (thanks to @cmierich).
- Sessions: a session waiting on a background command, a workflow or a pull request reads as working everywhere, including the Unread section, the dock badge, the tray, the Running section and worktree rows.
- Chat: a question or page the agent waits on stays in the chat when a background message arrives or Activity is open (thanks to @yulia-ivashko).
- Chat: the @ list no longer stalls for seconds with gitignored files hidden (thanks to @yulia-ivashko) or dotfiles shown (thanks to @ChangeHow).
- Chat: agents' forms always have a Send button. Blocks written with a slightly wrong tag now draw, and a block that can't be drawn says why.
- Chat: a rendered page no longer keeps growing taller.
- Chat: links in tool rows follow your link settings.
- Chat: going back to a session restores your place more reliably (thanks to @DeryFerd).
- Chat: the actions under your message show on desktops with no hover, such as a touch screen (thanks to @DeryFerd).
- Composer: a model you picked holds when you then pick an agent (thanks to @DeryFerd), and a send always switches to the agent shown in the composer (thanks to @IbrahimKhan12).
- Composer: a long message reference no longer pushes your text past the edge (thanks to @ChangeHow).
- Multi-run: an armed goal runs in every lane and no longer leaks into your next prompt, and the agent picker stays in parallel mode.
- Changes: the Last turn count stays current and includes the turn's final step.
- Agents: a session that got several prompts from a parent reports one result per run, where the parent used to get the same answer repeatedly.
- Mobile: the Workflows panel updates live and pages waiting for your answer show up. The same goes for web and desktop on the SSE transport setting.
- Android: pasting a connection link connects (thanks to @yulia-ivashko).
- Notifications: a revoked phone stops getting notifications (thanks to @yulia-ivashko).
- Private relay: chat images, file previews and GitLab pictures show. An HTML file says its preview isn't available and offers Show code (thanks to @yulia-ivashko).
- Private relay: a host stuck reconnecting for hours recovers on its own (thanks to @JosueGalRe).
- Desktop: a session link that launches the app opens that session, and opening a window during a background start no longer closes the app or leaves OpenCode off (thanks to @yulia-ivashko).
- Desktop: Cmd+C copies from DevTools and the built-in browser (thanks to @DeryFerd).
- Add project: the folder picker button says File Explorer on Windows and File Manager on Linux (thanks to @DeryFerd).
- MCP: a connected remote server that still needs consent offers sign-in (thanks to @DeryFerd).
- Settings/Providers: a provider you're signed in to with no models, such as a free Copilot account, keeps its card, so you can remove the account or add another (thanks to @yulia-ivashko).
- Scheduled tasks: an agent can no longer schedule a task on a model that doesn't exist (thanks to @DeryFerd).
- Extensions: a prompt sent to an existing chat uses that chat's model and agent (thanks to @Cyneric).
- Sidebar: the section editor shows a closed project's folder name (thanks to @ezeparadelo), and Show more lines up with detailed row titles (thanks to @Q-wind520).
- Side panel: closing the last tab no longer flashes the hidden one behind it.
- Lock screen: after a wrong password the field keeps focus, so you can retype right away (thanks to @Acfufu).
- Server: repositories you can't write to no longer fill the log with refused GitHub checks (thanks to @DeryFerd).

### Misc

- Electron updated to 45.

## [2.6.0] - 2026-11-02

### New

- **Chat: agents draw tables, charts, steps and forms in their replies.** They use the app's own look whatever model wrote them, and a form collects your choices and sends them back as one answer.
- **Sidebar: arrange its sections and build your own.** Reorder Chats, Pinned, In work and Projects, and add sections that filter by state, type, linked PR or issue, title or project, or group several projects under one caption. Open it from the display menu with Customize sections.
- **Canary builds:** pick Stable or Canary updates in Settings > About. Canary is built from main every night, shows what changed, and carries the Android and iOS apps (thanks to @yulia-ivashko).
- **Memory:** agents can keep [what they learn across sessions](https://docs.openchamber.dev/notes-todos-plans/#memory). Turn on Agent memory tool in Settings > General > OpenChamber Tools; the entries show on the Memory tab of Project knowledge.
- **Workflows:** an agent can run a [multi-step job](https://docs.openchamber.dev/workflows/) with a plan you approve and a report at the end. Turn on Workflow tool in Settings > General > OpenChamber Tools.
- Secrets: an agent that needs an API key or a password asks for it on a private card in the chat, and the value stays out of the conversation (thanks to @JosueGalRe).
- Composer: Cmd+Up (Ctrl+Up on Windows and Linux) opens a searchable list of your earlier prompts (thanks to @mattv8).
- Header tabs: a draft gets its own tab, a new-session button starts a session in the tabs' folder, and Cmd+W closes the tab.
- Header: the context ring, Open In and the project action stay in the header in every layout.
- Scheduled tasks: a task can run in its own worktree from a branch you pick (thanks to @ArdaEkiz0), and can move to another project from its editor.
- Settings > Sessions: a Compaction section sets automatic compaction, the room left before the limit, the recent context kept, and background compaction.
- Projects: Add project offers once to import the folders OpenCode already knows (thanks to @cemarta7).
- Agents: an agent can start a new session in Chats (thanks to @cemarta7).
- Mobile: Connect by address and Instances take extra headers for a server behind a protected proxy (thanks to @cemarta7).
- Dictation: an option sends the message when you stop dictating (thanks to @jsuchal).
- Git: in a project with submodules or nested repositories, the Git and Changes views let you pick them (thanks to @gaojunran).
- Usage: the OpenCode Zen workspace shows its requests and spend (thanks to @milesbuckton).
- Settings: a page with settings you have not seen yet carries a `new` badge (thanks to @xhang1108).
- Session panel: copy the link of a PR or issue from Context sources or from its open card (thanks to @yulia-ivashko).
- Archive: right-click a session to copy its ID (thanks to @yulia-ivashko).
- Settings > Integrations: Browse integrations opens the integrations catalog.
- Projects: 26 more icons for actions and 28 more symbols for projects.
- Chat: the line above the composer says what the agent is doing in your language, with a thinking joke now and then.
- Push and merge confetti knows holidays and seasons (thanks to @yulia-ivashko).

### Improvements

- **Mobile: the composer, the chat, drawers and dialogs move together with the iOS keyboard,** and taps, drawers and panels respond at once.
- The app is quieter at rest: fewer borders, colour only where it marks a state, one set of shadows, and menus that open on a spring. Message footers show model, agent and duration, with actions on hover.
- Chat: long sessions open faster, long answers draw only what is on screen, and scrolling up on iOS no longer shakes.
- Chat: your place in the chat holds when a turn ends, when you open a row, and while a collapsed turn keeps working.
- Composer: the model, agent and thinking pickers are calmer, and the model list opens fast with many models. The phone's model and agent sheets got the same treatment.
- Composer: the thinking level is remembered per model (thanks to @Hayston1001).
- Mobile: the phone sidebar has the desktop look.
- Files: long file names stay whole and the tree scrolls sideways, and tree folders open and close with the sidebar's motion.
- Panels: an expanded panel can be resized, and one shortcut expands any panel.
- Markdown previews open faster, and dragging the sidebar or a panel follows the pointer.
- Terminal: Cmd+Backspace, Cmd+Left/Right, Option+Left/Right and the scroll shortcuts work like in Ghostty (thanks to @gaojunran).
- Sessions: generated titles are short and follow the language of your message (thanks to @MorningStar0709).
- Settings > About: one row per version with its update action, and two Canary builds of one day read apart.
- Images and files show a loading and a failure state (thanks to @mossgowild).
- Chat: the agent picker warns when the session's folder does not have that agent.
- Usage: Copilot shows credits used and the plan name (thanks to @milesbuckton).
- Linux: middle-click paste and terminal selections use the primary selection (thanks to @mutageneral).

### Fixes

- Projects: starting the app no longer adds your home folder, /tmp and every folder you ever used as projects, or brings back projects you removed.
- Folder trust: sessions in a folder you never trusted stay out of In work, Pinned, search and notifications, and moving a session into such a folder asks for trust first.
- MCP: a server you switch off stays off after OpenCode restarts.
- Windows: projects on a network share open again.
- Files: a CSV with many columns opens without freezing the app.
- Mobile: saving an image to Photos on iOS no longer closes the app.
- iPhone: typing / or @ no longer crashes the chat, and the keyboard no longer loses text written after a paragraph break (thanks to @yulia-ivashko).
- Chat: shell output shows while the command runs (thanks to @yulia-ivashko).
- Chat: a chat outside any project no longer offers an agent it cannot run, and an agent you pick holds until your next message.
- Chat: a chat pinned in the side panel lists its own folder's models and agents.
- Chat: interrupted chats resume after the bundled OpenCode restarts (thanks to @noget1200).
- Chat: /compact uses the session's selected model and effort (thanks to @bashrusakh).
- Chat: Alt+Enter inserts a new line (thanks to @Cyneric).
- Chat: a single tilde no longer strikes text through (thanks to @gaojunran), and inline code no longer breaks inside a word (thanks to @bashrusakh).
- Chat: the $ skill list says it is loading while skills are read, and the @ list no longer jumps while you type.
- Chat: a dropped file gives the model its full path (thanks to @DeryFerd).
- Chat: pinned messages stay in their own session, and a child session shows the tool results its parent holds (thanks to @mradwankhalil).
- Chat: a question stays answerable after its turn stops (thanks to @Edigorin), and deleting a long answer no longer crashes the question form (thanks to @alohaninja).
- Chat: a page waiting for your answer scrolls into view after a long reply, and a message sent before the page appeared no longer waits behind it (thanks to @yulia-ivashko).
- /btw: it sees the main chat's latest answer (thanks to @IbrahimKhan12), the favorite-model shortcuts switch its model (thanks to @yulia-ivashko), and notifications open its parent chat (thanks to @Naputt1).
- Chat: the response style stays across turns (thanks to @theacrat).
- Composer: a file over 20 MB is refused when attached, and a large file attached from the desktop can be removed (thanks to @yulia-ivashko).
- Composer: a forked mention no longer sends its file twice (thanks to @xhang1108), issue and PR chips stay with their session (thanks to @Chapax), and comments and quotes go to the composer you are using (thanks to @gaojunran).
- Sessions: a session started with only a comment or an annotation gets a title from that context.
- Sessions: a todo or plan sent to a new session starts on that project's default model and agent.
- Sessions: an agent's message brings an archived chat back to the sidebar (thanks to @yulia-ivashko).
- Sidebar: the row you are reading stays in place when sessions or projects change above it or when you switch Detailed rows.
- Sidebar: subagents stay under their parent (thanks to @IbrahimKhan12), a non-Git project's rows stay on one line and the one-project picker survives a restart (thanks to @Hayston1001), and Archive acts on a session's own subsessions (thanks to @woolsen).
- Mobile: the answer field stays in view when the keyboard opens on a question (thanks to @yulia-ivashko), and the terminal no longer squeezes its text when the keyboard opens.
- Mobile: the return key sends a comment and a long-press newline stays a newline (thanks to @gaojunran).
- Mobile: New chat shows without any project (thanks to @IbrahimKhan12), Open settings opens Settings (thanks to @rebelliard), and project icons show their symbol (thanks to @yulia-ivashko).
- Mobile: the terminal no longer stays blank when the phone's clock is ahead of the server (thanks to @yulia-ivashko).
- Android: a PDF in Files shows its pages (thanks to @yulia-ivashko), pasting an image from the keyboard no longer closes the app (thanks to @mannex111), and read-aloud pauses other audio (thanks to @dmyoung9).
- Voice: read-aloud no longer starts in the background or reads an older answer (thanks to @dmyoung9), and OpenAI-compatible services can use a custom endpoint path (thanks to @MorningStar0709).
- Notifications: phone notifications arrive after a brief network drop (thanks to @yulia-ivashko), an interrupted step no longer alerts as an error (thanks to @gaojunran), and opening a session from a notification no longer reloads the web app (thanks to @ykai55).
- Desktop: Cmd+W closes the side panel's tab and leaves the window open (thanks to @yulia-ivashko), and Restart to Update installs the update already downloaded (thanks to @MLGSW4G).
- macOS: the app asks for Local Network access in its own name, so terminals reach hosts on your network (thanks to @yulia-ivashko). Closing a full-screen window no longer leaves a black screen (thanks to @mossgowild), and a maximized window stays maximized after you minimize it (thanks to @Cyneric).
- Desktop: the dock badge counts only sessions the sidebar shows (thanks to @yulia-ivashko).
- Windows: the window no longer freezes for seconds while Open In looks for apps, and archiving a worktree with long paths finishes (thanks to @yulia-ivashko). SSH remote connect works (thanks to @Pterosaur), and dictation works (thanks to @IbrahimKhan12).
- Git: managed SSH keys with a passphrase work (thanks to @cemarta7), and Sync pulls a clean tree that uses CRLF or Git LFS (thanks to @yulia-ivashko).
- Git: Gitea and Forgejo work behind SSH host aliases and newer Forgejo versions (thanks to @JeremyKennedy), Gitea Actions links open (thanks to @akrhin), and GitHub sign-in honors `XDG_CONFIG_HOME` (thanks to @pwuersch).
- Terminal: when it cannot connect, it shows an error and Try again (thanks to @yulia-ivashko).
- MCP: Test connection no longer switches off a server it just repaired, a failed server with browser sign-in offers sign-in again, and Submit and Cancel on a server's input form work again (thanks to @yulia-ivashko).
- Extensions: installing, updating or rebuilding an extension reaches every window and device without a reload (thanks to @JosueGalRe).
- Settings: global plugins show when `OPENCODE_CONFIG` is set, and providers with only image models show (thanks to @yulia-ivashko).
- Settings: select fields show the option's name, and comments in config arrays survive a save (thanks to @IbrahimKhan12).
- Settings: plugin cards are no longer duplicated (thanks to @ChangeHow), and plugins without a pinned version keep updating (thanks to @IbrahimKhan12).
- Small Model: OpenCode Zen free models are no longer offered without a login (thanks to @yulia-ivashko).
- Files: the Wrap lines choice survives a reload.
- Search: file-name search honors the hidden and gitignored toggles (thanks to @xhang1108).
- Worktrees: commands and file search follow a worktree session's folder (thanks to @moczix), and a worktree whose checkout failed can be recovered.
- Scheduled tasks: multiline command prompts keep their full text (thanks to @mpeter), and a dispatched run is marked as sent (thanks to @DeryFerd).
- Projects: a label you typed is kept (thanks to @DeryFerd), and project edits are saved when you leave the editor (thanks to @xhang1108).
- Goal Mode: the goal check waits for commands the agent started in the background.
- Workflows: every run waiting for approval shows a card, and the Workflows panel can decline it.
- Usage: Kimi tries every saved credential (thanks to @NemeZZiZZ), and the MiniMax card says why its limits are missing (thanks to @yulia-ivashko).
- SSH: reconnecting keeps one remote server when the remote profile sets a UI password (thanks to @yulia-ivashko).
- Linux: dev servers published from Docker show in the dev server list, so remote preview can open them (thanks to @IbrahimKhan12), and the startup service runs the new version after an update (thanks to @yulia-ivashko).

### SDK

- Services: subscribe to session events from every project with `contributes.sessionEvents`, and become a notifications channel next to the phone with `contributes.notifications` (thanks to @deatheros).
- Trackers: an extension can bring work items from YouTrack, Jira or Plane next to Linear with `provides: ["tracker"]` and `contributes.tracker` (thanks to @deatheros).
- Shared surfaces: key events carry the `keyCode` the viewer's browser computed (thanks to @JosueGalRe).
- UI kit: panels match the app's new shadows and badges, and progress reaches 100% only when done.

### Misc

- Bundled OpenCode updated to 2.2.5; OpenChamber now needs at least 2.2.4. OpenCode's built-in Claude Agent provider shows with the Claude logo and subscription usage, so the Claude Code plugin card is retired.
- Electron updated to 44.10.
- Canary has its own icon: a yellow canary on a blue cube (thanks to @yulia-ivashko).
- Nix builds take their dependencies from `bun.lock` (thanks to @mausch).

## [2.5.3] - 2026-10-28

### New

- **Snippets:** save a message, a piece of selected text or your draft as a snippet from its menu or the `#` picker. In Settings you can rename a snippet, move it between project and global, and preview what it expands to.
- **Images:** agents can generate images with an image model you pick in Settings > General > OpenChamber Tools. The pictures show in the chat with a download button. Off by default.
- **Auto-review:** the review loop keeps going when you close the tab or lock the phone. It stops after five rounds, notifies you once when it ends, and a disputed result shows both positions in place.
- Header tabs: a new option keeps separate tabs for each project and worktree, and shows the tabs of the place you are in.
- Agents: an agent can wait on its pull request and wakes up when a check fails or passes, someone comments, or it is merged. The composer shows the pull request with Stop watching.
- Sidebar: pin a worktree from its menu to keep it on top. "Name worktrees by branch" in the display menu shows the branch first.
- Terminal: a tab closes when its shell or action exits. Turn it off in Settings > General > Terminal to keep the output.
- Drafts: a new session shows "N drafts" when other drafts wait in the same folder, to open or discard them.
- Dictation: Whisper large-v3 turbo and Qwen3-ASR join the local models, the dictation language helps them recognize short phrases, and "Fix misheard words" can clean up the text with the Small Model.
- Appearance: Interface font weight under Density & type, from Regular to Strong.
- Usage: the OpenCode Go page shows your OpenCode Console budgets.
- The app tells a small joke now and then: in the new-session heading, on a clean Git panel, after a late-night push. Pushes and merges throw confetti.

### Improvements

- Sidebar: each row shows what it is on the left and its state on the right, project headers read as sections, and times and branches are easier to read. A worktree is named by its task, never by one of its sessions.
- Sidebar: Track and Done sit only on rows that are a work of their own, and a fork is a work of its own.
- New session: the first message shows at once while the session is created, and a second Enter cannot start a second session (thanks to @yulia-ivashko).
- Work Status: the card stays beside Files, Changes or the browser when the window has room for both.
- Themes: secondary text, links and quotes are readable in every built-in theme, and dark themes keep secondary text quieter than the body.
- Files: document toolbars share one look and keep their buttons in place, and Files can comment on a whole file from its toolbar.
- Files: an open file or plan updates as soon as it changes on disk.
- Composer: `@` session search keeps matching across the words of a title.
- Small Model: a session on a small model such as DeepSeek or GLM flash keeps side work on that model.
- Worktrees: an issue worktree keeps the agent's branch name with the issue number in front, such as `fix/5747-stale-favorite-models`.

### Fixes

- Providers: connecting with an API key or OAuth works on the first try.
- Sessions: while a session runs in a folder with many sessions, the app no longer sends about a gigabyte an hour to OpenCode.
- Git: GitHub Enterprise and self-hosted GitLab behind a company certificate connect.
- Windows: upgrading OpenCode from the app no longer leaves OpenCode broken until a reinstall.
- Worktrees: deleting a worktree that sits on main no longer offers to delete main (thanks to @yulia-ivashko).
- Sessions: a session moved to another folder leaves no copy behind (thanks to @yulia-ivashko), and permission cards reach a session the agent moved mid-turn (thanks to @mossgowild).
- Sidebar: sessions in work outside your projects stay in In work (thanks to @alohaninja).
- Sidebar: a click anywhere on a row opens it, and a dragged session lands only in the folder under the pointer.
- Issues and PRs: a folder with several GitHub checkouts shows the list instead of a validation error (thanks to @guidan-nick).
- Desktop: a notification for another instance opens in the window that shows it (thanks to @timothywang21).
- Desktop: the update download progress stops at 100% (thanks to @bashrusakh).
- Desktop: the dock badge counts only chats the sidebar shows.
- Browser: an app in the agent's hidden tab runs at full speed.
- Settings/Providers: a custom provider kept in `opencode.jsonc` can be edited (thanks to @yulia-ivashko).
- Skills: turning a skill off works in projects with non-Latin folder names (thanks to @yulia-ivashko).
- Plugins: enable and disable rules in the plugin list no longer show as broken plugins.
- Chat: a link to a folder opens it in Finder (thanks to @yulia-ivashko).
- Chat: reference chips no longer cut off letters.
- Models: the favorite-model shortcut skips favorites whose provider is disconnected.
- Header: the session menu offers Move to project when session tabs are off.
- Composer: the cross in the drafts menu discards the draft instead of opening it.
- Comments: the whole-file comment field opens where you are in a long file.
- Folder trust: the app asks again when a local file a trusted plugin imports changes.
- Web: a page whose first load failed retries instead of staying empty.
- CLI: `openchamber serve` started from the app's terminal serves its own build.

### Misc

- Bundled OpenCode updated to 2.2.0, now the minimum supported version.
- Git library updated past four published security advisories.
- Desktop: Help > Suggest a Feature opens a feature request.

## [2.5.2] - 2026-10-26

### New

- **Sidebar:** the sidebar lists works. A work is a worktree with all its sessions, or a session in the main checkout with its forks, reviews and subagents, shown as one row with the task name, PR or issue and live state. Done finishes a work and closes its tabs.
- **Worktree archive:** archiving a worktree removes its folder, so it takes no disk space, and keeps its branch, sessions and even uncommitted changes. Restore on the Archive page brings it all back, and cleanup after a merged PR archives the same way.
- **Folder trust:** before OpenCode runs a folder's plugins, MCP servers or other commands from its configuration, the app shows what would run and asks you to trust it. It asks again when that configuration changes; projects already in your list are trusted.
- GitHub Discussions: discussions sit beside issues and pull requests on the board, in the attach menu and in New worktree. You can read and reply, mark an answer, close or reopen them and attach one to a message.
- Composer: type `@` to mention another session or one of its messages, or paste its link. The agent gets it as context, and the mention shows as a chip that opens the session.
- Comments: comment on a whole file from its header in Changes and the walkthrough.
- Walkthrough: each stop explains what the code now does and points out the trade-offs you accept with the change, and every file it skipped gets a one-line note. Magic Prompts has a Walkthrough page for your own instructions.
- Mobile: the workspace drawer has a Work status tab with subagents, the branch and its PR checks, pinned messages and linked issues.
- Chat: a `diff` code block in a reply shows as a proposed change in the diff preview (thanks to @cemarta7).
- Chat: the icon on a Read File row opens the image the agent read in the expanded panel (thanks to @yulia-ivashko).
- Chat: emoji autocomplete on `:` in the message box and comment fields.
- Sessions: a session an agent started shows "From session" with the sender's title under its first message, and the title opens that session.
- Diagnostics: the diagnostic timeline (Cmd/Ctrl+Shift+L) can save an OpenCode memory snapshot to attach to a bug report. It needs OpenCode 2.1.4.
- Settings/Instances: instances added with a relay pairing link can be renamed.

### Improvements

- New logo and app icons on every platform (thanks to @yulia-ivashko).
- Chat: the prompt navigator is a small indicator in the chat's top corner. Hover, click or the shortcut open a list of every prompt in the session.
- Sessions: unsent drafts are kept on the server and show in the sidebar on every device.
- Side panel: all its tabs share one width that stays the same across projects and worktrees, and an expanded panel leaves the chat on screen (thanks to @yulia-ivashko).
- Issues and PRs: previews show GitHub text the way GitHub does, with alerts, emoji, review suggestions as diffs, and links on #123, @user and commit ids.
- Composer: autocomplete lists open next to the text you are typing.
- Sessions: a new session gets a short topic title from its first message.
- Worktrees: a worktree made from an issue gets its branch renamed after the task, such as `issue-180-documentation-catalog`.
- Browser: the dev server list shows your project's servers first with their folder, and tucks the rest behind "Show hidden ports" (thanks to @yulia-ivashko).
- Work Status: the Checks row reads `7/9` with a coloured dot, as on GitHub (thanks to @yulia-ivashko).
- Interface size: toasts and text across the header, Work Status, Settings, the command palette and the editor follow the interface size and font (thanks to @mossgowild, @yulia-ivashko).
- Toasts: the close cross counts down to when the toast goes away, and on the phone toasts are one-row banners.
- Chat: a failed `!` command shows why it failed on its collapsed row (thanks to @kemaladlig, @yulia-ivashko).
- Composer: with messages queued, ArrowUp in an empty message box takes the newest one out of the queue to edit.
- Composer: the focus mode button is gone from the footer; Cmd/Ctrl+Shift+E still opens focus mode.

### Fixes

- Composer: a message goes out with the agent the picker shows. Returning to a session could send it as Plan or another agent.
- Files: a file over 10 MB shows a message when opened, and the app no longer freezes on it. Attaching one works by path on desktop and shows a message elsewhere.
- Skills: opening the Skills catalog no longer starts thousands of git processes, and a source with thousands of skills no longer freezes the page (thanks to @yulia-ivashko).
- Skills: on Windows, catalog copies a virus scanner kept in the temp folder get cleaned up (thanks to @yulia-ivashko).
- Git: refreshing Git status starts about half as many git processes, which antivirus software on Windows slowed down (thanks to @yulia-ivashko).
- GitHub: with the gh sign-in, the app no longer starts a `gh auth token` process for every GitHub read (thanks to @yulia-ivashko).
- Git: a checked-out tag no longer shows up as a branch or with a push count (thanks to @yulia-ivashko).
- Settings/Git hosts: a Forgejo or Gitea server that requires a sign-in can be added with a token (thanks to @yulia-ivashko).
- Sessions: the turn timer keeps its start when another device opens the session mid-turn (thanks to @Naputt1, @yulia-ivashko).
- Chat: a subagent that moves to another worktree keeps updating its panel and gets its done tick (thanks to @yulia-ivashko).
- Chat: after a reload, turn stats leave out response speed, which showed a wrong, lower number (thanks to @yulia-ivashko).
- Chat: permission and form card buttons have their tinted fill again (thanks to @mossgowild).
- Chat: the effort button is capitalized the same as its menu (thanks to @mossgowild).
- Chat: the model picker opened with its shortcut stays open while you type to search (thanks to @ChangeHow).
- Chat: the comment field on a quote stays on screen near the window's edge (thanks to @ChangeHow).
- Chat: the text selection menu closes when you leave the chat.
- Comments: a comment on a pull request or commit tells the agent which diff its lines come from, and its draft shows only on that diff.
- Walkthrough: regenerating with another model or language writes a fresh walkthrough. The second model used to copy the first one.
- Plans: Improve no longer offers Run as goal, which made the agent implement the plan (thanks to @yulia-ivashko).
- Files: the Markdown preview has one find button, and it works (thanks to @yulia-ivashko).
- Files: a drag across line numbers keeps extending the selection when the pointer drifts into the code, and scrolls at the edge (thanks to @yulia-ivashko).
- Files: PDF previews keep their page and audio and video keep playing when the sign-in refreshes (thanks to @yulia-ivashko).
- Desktop: a session link opened from outside the app brings its window to the front on macOS (thanks to @JosueGalRe).
- Mobile: tapping a file link in the chat opens the file (thanks to @yulia-ivashko).
- Mobile: the iPhone app fills the inner screen of an unfolded iPhone Duo (thanks to @yulia-ivashko).
- Mobile: on iPad the sidebar stays in place when the keyboard opens.
- Mobile: rows opening or closing in the sidebar no longer show their swipe actions through the text, and slide open smoothly.
- CLI: updating recognizes an install made with pnpm.

### SDK

- Work Status: with `contributes.statusSection.source`, an extension describes its section as data served by its service, and the app draws the rows, charts and controls itself without a frame. The shape is `guestStatusViewSchema` in the SDK.
- Sessions: session records from `onSessions` carry `links`, every issue and pull request linked to the session with its title, url and kind.

### Misc

- Bundled OpenCode updated to 2.1.4.

## [2.5.1] - 2026-10-23

### New

- **Git hosts:** Gitea, Forgejo and Gerrit join GitHub and GitLab. Connect one in Settings and the board, PR badges, Changes, reviews and merges work with it; Codeberg is ready on the Forgejo card, and Gerrit changes show their patchsets and votes.
- **Stacked pull requests:** a PR's preview shows the stack it sits in, New branch on top starts a worktree on top of a PR, a PR opened on another PR's branch joins its stack on GitHub, and merging a stacked PR works.
- **Usage limits:** when a provider's limit stops a session, the app can switch to the provider's next account or move the session to a fallback model and carry on. Both are off until you turn them on, per provider in Providers and in Settings › Sessions › Usage limits.
- GitHub Enterprise: pull requests on your company's GitHub server work in the app, connected with a personal access token (thanks to @ss38230119).
- External tunnel: Tailscale Serve shares OpenChamber with the devices on your tailnet, and Funnel opens it to the internet (thanks to @yulia-ivashko, @Jorgeruiz97).
- Files: click a change bar in the editor to see the old lines and revert them. The editor also draws indent guides, keeps the current function's header in view, opens a relative import on Cmd/Ctrl+click and underlines JSON errors.
- Skills: a skill's Settings page can turn it off for agents or leave it for when you call it by name.
- Magic Prompts: a project can override the global prompts with its own (thanks to @cemarta7).
- Voice: replies can be read aloud automatically when they finish (thanks to @dmyoung9).
- Settings: the small model and the walkthrough model get a thinking level (thanks to @nicholaicascio).
- Chat: a queued message shows which agent it will be sent as when the composer has switched to another one (thanks to @yulia-ivashko).
- Mobile: a setting makes the keyboard's return key send the message, which also unlocks swipe-to-send in voice keyboards (thanks to @gaojunran).
- Desktop: a session link can name the instance that owns the session, and opens there (thanks to @JosueGalRe).
- Extensions: a Browse button on the Extensions page opens the community catalog.
- Agents: an agent can pick an option in a page's dropdown in the browser panel (thanks to @superlolx).
- Agents: notes and todos can belong to a plan, and todos can wait on other todos of that plan (thanks to @cemarta7).
- Diagnostics: the export from Cmd/Ctrl+Shift+L shows how many folders OpenCode has loaded and how much memory its processes use.

### Improvements

- **Sessions:** the green mark on a session that finished while you looked elsewhere survives a restart and shows on every device, including turns that ended while the app was closed.
- Sessions: archiving goes through OpenCode, so a session archived in the terminal or on another device shows as archived here too.
- Sessions: a folder OpenCode unloads while the app sits in the background waits until you come back, so an app left open overnight no longer restarts it and its MCP servers every hour. Projects you left free their MCP servers after 15 minutes.
- Sessions: when OpenCode stops answering, opening a session gives up after 10 seconds and the app checks on OpenCode less often until it recovers (thanks to @turboflexer).
- Performance: code in files, diffs and the chat is coloured on the first frame, and the editor colours what you type as you type it.
- Performance: switching back to one of your last few sessions takes about half as long (thanks to @c-w-xiaohei).
- Issues and PRs: listed issues and PRs stay current while on screen, so a PR turns green when its checks pass. The board has its own refresh button, and refreshing a preview reloads just that item.
- Git: a PR with checks still running keeps the open colour. Orange now means failed checks or a conflict.
- Changes: opens straight on Branch, and a stacked branch compares against the PR it sits on, also after GitHub moves it.
- Settings › Sessions: settings are regrouped, and each permission mode explains itself on hover.
- Settings › Providers: the API key and each sign-in are separate cards, each holding its own accounts (thanks to @yulia-ivashko).
- Chat: the rows above the message box are shorter.
- Chat: the status above the message box says what OpenChamber and MCP tools are doing, such as "reading a page" or "using linear".
- Chat: marking a session done from the "looks done" hint also closes its tab.
- Issues and PRs: the preview keeps its title and state in view while you scroll the description (thanks to @bashrusakh).
- Issues and PRs: trackers appear on the board and in the attach menus once they are connected.
- Command palette: every result marks the characters that matched, and file search ranks matches in the file name first.
- Desktop: a local address opened by an extension, such as a port in the Docker extension, opens in the browser panel.
- Files: the Markdown preview loads images as you scroll near them (thanks to @yulia-ivashko).

### Fixes

- Sessions: every device shows how long a turn has really been running (thanks to @yulia-ivashko).
- Sessions: Mark done on a chat whose folder was deleted says so and offers Archive (thanks to @yulia-ivashko).
- Goals: a goal no longer sits "active" forever after a failed read; it retries, then shows as blocked (thanks to @turboflexer).
- Chat: a waiting permission request shows in every open window (thanks to @yulia-ivashko).
- Chat: Chinese keyboards on iOS that add spaces between Chinese and Latin text can type into an empty message box (thanks to @gaojunran).
- Chat: the skill picker opens on the ¥ and ＄ that Chinese and Japanese keyboards type for $ (thanks to @MorningStar0709).
- Chat: a page an agent shows displays all its local images, and a page that scrolls itself takes its full height (thanks to @yulia-ivashko).
- Chat: Write and Edit cards follow the code font and size from Settings (thanks to @mossgowild).
- Chat: formulas with `_` or `*` inside `$...$` render as math (thanks to @Dawnfz-Lenfeng).
- Chat: nested sections of a JSON summary open and close with the right arrow (thanks to @DeryFerd).
- Chat: prompts made only of a quote have a label in the navigator, the timeline and the reverted messages strip (thanks to @Hayston1001).
- Chat: emails and version numbers are no longer treated as file names (thanks to @turboflexer).
- Chat: no divider after empty thinking, and a session that starts with a shell command has its top spacing (thanks to @ChangeHow, @rasyidrafi).
- Chat: the mini chat window has no empty strip on its side.
- Agents: an agent dispatched by name runs on the model that agent is set to (thanks to @SyuTingSong).
- Worktrees: the New Worktree dialog starts from the remote's default branch (thanks to @ArdaEkiz0).
- Worktrees: deleting a worktree archives its sessions in place, without a "moved" note in each of them.
- Worktrees: a worktree from a fork's PR can be created in a repository that is not linked to a git host account.
- Git: Pull and Sync after the host rebased your branch no longer duplicate commits or stop on conflicts.
- Git: a home folder opened as a project no longer attaches the Git panel to some repository inside it (thanks to @ArdaEkiz0).
- Git: files with non-English names or renamed files show their line counts (thanks to @ICEY16360).
- Git: commit history opens in a detached worktree (thanks to @gaojunran).
- Git: with a repository picked inside the project folder, the Git icon counts its changes and the pencil in Changes opens the file (thanks to @yulia-ivashko).
- Git: the Git panel shows the branch's PR right away, and its PR section has a refresh button again that also updates the sidebar badge (thanks to @yulia-ivashko).
- GitLab and Gitea: a maintainer can review and merge pull requests from forks in their own clone.
- GitLab: merge requests load when GitLab's SSH address differs from its web address, and a second GitLab CLI instance no longer hides the first (thanks to @yulia-ivashko, @pwuersch).
- Issues and PRs: a project on an unknown git host no longer leaves the board on an empty Linear tab (thanks to @yulia-ivashko).
- Changes: long lines in a walkthrough stay inside the panel (thanks to @guidan-nick).
- Files: a large JSON file opens without freezing the app (thanks to @IbrahimKhan12).
- Files: an SVG in the image viewer shows its size and zooms (thanks to @syntext).
- Files: the file tree stays closed when you reopen Files with a file open.
- Terminal: app shortcuts and zoom work while the terminal has focus on macOS, without typing stray letters into the shell (thanks to @gaojunran).
- Terminal: a program that prints a broken control sequence no longer makes the server eat CPU and memory (thanks to @IbrahimKhan12).
- Project actions: discovering the dev server no longer picks an unrelated action, and trust given in a worktree session counts for the project (thanks to @IbrahimKhan12).
- Scheduled tasks: the list always shows the selected project's tasks, and agents in a worktree session can use schedules (thanks to @ArdaEkiz0).
- Multi-run: each run's first prompt shows in long sessions (thanks to @DeryFerd).
- Sidebar: dragging the sidebar's edge is smooth (thanks to @xhang1108).
- Sidebar: the List view follows One project (thanks to @c-w-xiaohei).
- Sidebar: the fade under a row's buttons follows the font size and density settings (thanks to @xhang1108).
- Menu bar: the tray lists the same sessions as the sidebar (thanks to @MorningStar0709).
- Desktop: Go › Previous and Next Session step through the sessions in the sidebar (thanks to @kareem-jalal).
- Desktop: Copy link in answers copies the link on Linux (thanks to @rwestergren).
- Desktop: on macOS a button works on the first click when the window is in the background.
- Desktop: a default instance that connects after launch gets its own home and chats folder, and extension panels load after an instance's address changes (thanks to @JosueGalRe).
- Desktop: a session link opened from the mini chat opens in the right window and scrolls to its message.
- Extensions: panels load behind a sign-in proxy such as Authentik or oauth2-proxy.
- Extensions: a stuck update check no longer reports an extension as up to date (thanks to @lantzleiweke).
- Extensions: buttons, pickers and tabs in extension panels have one clean edge (thanks to @yulia-ivashko).
- Extensions: work in projects whose path has non-Latin characters (thanks to @DeryFerd).
- Skills: catalog links to OpenAI, Anthropic and other sources open the skill's page (thanks to @DeryFerd).
- Skills: opening Skills no longer holds up the rest of the app (thanks to @turboflexer).
- Skills: refreshing the catalog on Windows no longer leaves a temp folder behind each time (thanks to @yulia-ivashko).
- Plugins: a plugin installed from GitHub no longer shows "Package registry unreachable" (thanks to @DeryFerd).
- Usage: the Claude card recovers after a night off and no longer sticks on "Rate limited" (thanks to @DeryFerd).
- Usage: OpenCode Go with an API key matches the Console page, and an expired key says so and where to sign in (thanks to @yulia-ivashko).
- Usage: when OpenCode's free tier runs out, the session moves to the fallback model.
- Notifications: the text is in the interface language (thanks to @brushax).
- Server: after one failed save, such as on a full disk, settings save again once there is space, without a restart (thanks to @alohaninja).
- Notifications: after one failed save, phones and browsers that turn on push keep getting notifications (thanks to @yulia-ivashko).
- Command palette: Settings pages are named in the interface language.
- Model picker: screen readers announce the highlighted model (thanks to @yulia-ivashko).
- Mobile: dialogs on an unfolded foldable can be typed into (thanks to @mannex111).
- Mobile: "Show chats in the sidebar" works on phones (thanks to @ArdaEkiz0).
- Mobile: the repository picker stays in the Changes list (thanks to @gaojunran).
- Mobile: the header no longer slides under the status bar on GrapheneOS.

### SDK

- Source control: an extension can add a git host with `contributes.service.provides: ["source-control"]` and a descriptor in its manifest. The host shows it everywhere the built-in hosts appear, keeps the tokens and reaches the forge for the extension through a proxy.

### Misc

- Bundled OpenCode updated to 2.1.3. OpenChamber now needs OpenCode 2.1.0 or later.
- Desktop updated to Electron 44.9.3, which no longer trusts the compromised eMudhra certificates.
- Contributors: the repository and the Docker images move to Bun 1.4.4, and type-check runs `bun check`, which checks the whole repository in about a second. Run `bun upgrade` to get it locally.
- Self-hosted relay: the Cloudflare version stays asleep when a phone or computer drops off the network, which cut the cost of our hosted relay about 15 times. To get it, pull the latest `openchamber-relay` and run `npx wrangler deploy` again.

## [2.5.0] - 2026-10-19

### New

- **Find in changes:** Cmd/Ctrl+F in the Changes and Walkthrough panels opens a find bar that searches every file of the changeset, with a match count and next and previous arrows (thanks to @gaojunran).
- **Annotate pages:** pages an agent shows in the chat and HTML files open in Files have the same "Annotate page" button as the browser panel. Point at a part of the page and tell the agent what to change there.
- Chat: text in a page an agent shows can be selected for a comment, a BTW, notes or read aloud, like text in a reply (thanks to @lantzleiweke).
- Sessions: Settings can keep sessions warm for 30 minutes up to 3 hours after a reply, for all sessions or only the ones you choose.
- Sidebar: the List view can sort sessions by time across all projects, from the Sessions choice in its display menu.
- Chat: the setting that pins each prompt to the top of its turn while the reply scrolls under it is back, in Settings › Chat › Messages.
- Chat: notices from plugins, such as "waiting for quota reset", show in the chat as a folded row, along with restarts and moves to another folder.
- Chat: with "Save pasted images as files" in Settings › Chat › Composer, pasted images are saved on the machine and linked in the message, so the agent can attach, forward or edit them. A model that can't read images gets only the link.
- Issues and PRs: a project folder holding many repositories lists and searches the issues and PRs of all of them (thanks to @guidan-nick).
- Sidebar: a project's menu opens its Issues and PRs board (thanks to @MltStephane).
- Mobile: Settings › General lets you hide and reorder the tabs of the workspace panel, and a long press on a tab reorders it there too.
- Mobile: Changes has the walkthrough and a Last turn view (thanks to @gaojunran).
- Files: the image preview steps to the previous and next image in the folder (thanks to @yulia-ivashko).
- Agents: an agent can close the browser panel tabs it opened (thanks to @nicholaicascio).
- Work status: an issue or PR the agent linked to the session can be removed from Context sources (thanks to @DeryFerd).
- Settings: passkeys can be renamed (thanks to @Gautam0507).
- Settings › Projects: a project can be closed from its page (thanks to @yulia-ivashko).

### Improvements

- **Browser panel:** sign-in popups work, logins survive a restart, and pages of another project stay loaded when you switch projects.
- Sidebar: chat folders show up on every device connected to the same server, phones included (thanks to @yulia-ivashko).
- Sidebar: open groups in the Tree view are framed by guide lines, so it is clear which sessions belong where.
- Agents: pages agents draw look like the rest of the app and follow the interface font size.
- Desktop: once you open a session, its notifications leave the macOS Notification Center.
- Model picker: the popup beside a model names the provider that serves it (thanks to @yulia-ivashko).
- Projects: every project list follows the sidebar's order (thanks to @yulia-ivashko).
- Changes: the sideways scrollbar of a wide diff stays at the bottom of the panel (thanks to @yulia-ivashko).
- Issues and PRs: screenshots in descriptions open full size on click (thanks to @yulia-ivashko).
- Usage: with Sign in with ChatGPT, the Codex card points to ChatGPT's own usage page, since OpenAI shows that usage nowhere else.

### Fixes

- Performance: a chat you work in for hours stays responsive, and the message box no longer redraws on every step of a streaming reply.
- Chat: a thinking level stays with the model it was set for and no longer carries over when you switch models.
- Chat: when a provider's limit runs out, the retry status shows when the limit resets. It used to count down 15 minutes to a retry bound to fail.
- Chat: pressing Stop reads as a stop. The chat used to say the message failed to send (thanks to @DeryFerd).
- Chat: when the answer came back but the send looked lost, the app said the send failed and offered to send it again (thanks to @mannex111).
- Chat: messages steered into a running turn show again after a reload (thanks to @qijizh).
- Chat: a session waiting for your answer keeps its question mark after a reload, and answered pages no longer leave one behind (thanks to @yulia-ivashko, @ChangeHow).
- Chat: no "did not start a reply" while the chat's folder is still starting (thanks to @yulia-ivashko).
- Chat: tool results made of text blocks show as readable text (thanks to @mradwankhalil).
- Chat: no blank rows between Activity steps, and expanding a row at the bottom keeps its header in view (thanks to @yulia-ivashko).
- Chat: selecting a file name in a message no longer opens the file (thanks to @Hayston1001).
- Chat: attachment names open their preview, and pasted text saved as a file opens as text (thanks to @mradwankhalil).
- Chat: a queued message sent as a goal starts the goal (thanks to @yulia-ivashko).
- Chat: the button above Stop follows the Steer or Queue setting (thanks to @yulia-ivashko).
- Chat: a collapsed turn shows its speed (thanks to @ChangeHow).
- Chat: scrolling over a page an agent shows no longer pulls you back to the end while a reply streams.
- Chat: text under a page an agent shows no longer shakes, a page wider than the reply scrolls sideways, and pages no longer flash white when they come back into view (thanks to @yulia-ivashko).
- Chat: Markdown export keeps the thinking level (thanks to @yulia-ivashko).
- Chat: one-line shell output no longer shows a scrollbar on Windows.
- Agents: a page waiting for your answer stays open past six minutes.
- Agents: smaller models no longer fail to show a page when they leave out its title, and a mockup with its own colours no longer partly takes the app's theme.
- Agents: some models' calls to link an issue or save a todo failed every time (thanks to @Edigorin, @bashrusakh).
- Agents: an agent linking one more issue or PR to a session no longer removes the others (thanks to @bashrusakh).
- Routing: Auto asks your own classifier before choosing a model. Every message used to go to the fallback model (thanks to @yulia-ivashko).
- Auto: a session whose saved Auto model became unavailable no longer crashes the chat (thanks to @alankyshum).
- Sessions: the project menu's Archive all archives the subagents too, and subsessions archived on their own show in the archive and can be restored (thanks to @yulia-ivashko).
- Sidebar: List search no longer shows chats that match only inside a hidden subagent (thanks to @yulia-ivashko).
- Sidebar: a chat's three-dot menu stays open when the mouse leaves it, and PR badges stay on other worktrees while one is deleted (thanks to @yulia-ivashko).
- Sidebar: linked issue and PR chips of worktree sessions open in the app (thanks to @bashrusakh).
- Notifications: a finished turn's notification names the project its session belongs to, and chats show as Chats (thanks to @JosueGalRe).
- Worktrees: a session in a new worktree starts in the project's own folder of it, so a project opened on a subfolder keeps its agents and providers (thanks to @moczix).
- Worktrees: closing the trust prompt of a Quick worktree cancels it (thanks to @Hayston1001).
- Worktrees: deleting a worktree on Windows removes its folder (thanks to @yulia-ivashko).
- New chat: the branch above the message box updates when it changes outside the app (thanks to @Hayston1001).
- Git: Initialize Git on a project root no longer hides the repository inside it, and the repository picker no longer slides under Publish in a narrow Git panel (thanks to @yulia-ivashko).
- Changes: the diff view no longer crashes on open in the branch, commit and PR scopes.
- Changes: a narrow Changes panel moves its view buttons into a More actions menu (thanks to @yulia-ivashko).
- Spaces: a new space's draft runs its terminal and dev server in the space and shows it in Files, Git and Browser. Models and providers from the project's config work in space chats, and new chats start in the permission mode from Settings (thanks to @yulia-ivashko).
- MCP: Settings › MCP lists servers from a parent folder's config, a chat you left keeps its servers stopped, and the toggles in a new chat no longer change the previous one (thanks to @yulia-ivashko, @rwestergren).
- Files: search by name finds the obvious match in large projects (thanks to @pablovns).
- Files: the JSON view lines up, closes its brackets and shows indent guides (thanks to @yulia-ivashko).
- Files: no "Open in desktop app" button for a remote server's files (thanks to @yulia-ivashko).
- Plans: images in plan previews show (thanks to @alankyshum).
- Commit messages: a slow local model gets enough time to read a large diff (thanks to @bashrusakh).
- Settings/Providers: providers load again after the saved working folder was deleted (thanks to @Wonderchn).
- Settings: a plugin OpenCode can't load is no longer shown as added, and a skill description fills its field when resized (thanks to @yulia-ivashko, @berkeatac).
- Settings: the GitHub CLI account can be chosen for a Git identity (thanks to @yulia-ivashko).
- Usage: Copilot shows the credits used as GitHub's own panel does, and works with GitHub Enterprise sign-ins (thanks to @milesbuckton, @jontaz1000).
- Usage: the Antigravity card shows the Gemini limits again, also after its sign-in expires (thanks to @yulia-ivashko, @Zhangyinglun).
- Usage: the OpenRouter card calls the key's spending cap Key Limit, where it looked like the balance.
- Context: the panel shows the whole session's cost, and the breakdown bar matches the readout above it (thanks to @DeryFerd).
- Work status: Subagents and Usage load sooner after a refresh, and the floating card no longer closes when you pick from its own menus (thanks to @guidan-nick, @Naputt1).
- Autocomplete: a command's description no longer stays open while you scroll the list (thanks to @nlhm).
- Diagrams: Mermaid edge lines are visible (thanks to @xhang1108).
- Extensions: an extension can open its panel in a chat without a project, and its answer still arrives after you close its panel (thanks to @yulia-ivashko).
- Scheduled tasks: Open session opens the chat in its own worktree (thanks to @yulia-ivashko).
- Terminal: Option-typed $ | \ { } @ reach the shell on Mac keyboard layouts (thanks to @yulia-ivashko).
- Desktop: Alt+Up/Down no longer switch sessions on Windows and Linux (thanks to @yulia-ivashko).
- Desktop: closing the app on Windows no longer leaves a chat stuck on an unanswered question (thanks to @yulia-ivashko).
- Desktop: the app no longer reloads in a loop when it keeps crashing (thanks to @yulia-ivashko).
- Desktop: when the app is told to use another server at launch, the instance menu no longer calls that server Local, and the log says why the built-in server did not start (thanks to @yulia-ivashko).
- Desktop: the Windows installer is sharp at display scaling above 100% (thanks to @pritulaziah).
- Mobile: file search finds files again (thanks to @xhang1108).
- Mobile: Backspace from the Android keyboard deletes in the terminal, and the terminal can paste (thanks to @yulia-ivashko).
- Mobile: no empty strip under the status bar on Android (thanks to @yulia-ivashko).
- Mobile: pairing a second server no longer replaces the first when both share an address, and phones reconnect after the computer restarts (thanks to @yulia-ivashko).
- Mobile web: the message box no longer keeps the phone busy while the keyboard sits open (thanks to @yulia-ivashko).
- Enterprise: the Claude Code card in Settings › Integrations is hidden in enterprise mode.
- Agents: a second OpenChamber on the same data folder no longer swaps the agent's tools (thanks to @yulia-ivashko).

### Misc

- Desktop updated to Electron 44.9. Windows Voice Access types into the message box (thanks to @yulia-ivashko).
- macOS: the desktop app now needs macOS 13 or later. Older Macs stay on the version they have.
- Windows ARM: the installer ships OpenCode built for ARM (thanks to @yulia-ivashko).
- Nix: a flake runs the server and the desktop app with `nix run`, and a NixOS module runs the server as a service (thanks to @fabiob).

## [2.4.0] - 2026-10-17

### New

- **Integrations catalog:** the storefront button in the sidebar header opens a catalog of more than 160 services, such as Linear, Sentry, Figma, Notion and Supabase. One click installs a service's MCP server with its skills or plugins, and the page shows what still waits for a sign-in (thanks to @AlexKutas).
- **Find in files:** the search field above the sidebar file tree can search file contents, with a `.*` switch for regular expressions. A click on a matching line opens the file at that line (thanks to @deatheros).
- Agents: an agent can show a page with options and wait for you to pick one there. Your choice goes back to the agent in the same turn.
- Diagnostics: Cmd/Ctrl+Shift+L opens a timeline of what happened to the connection and OpenCode, ready to download as a `.log` and attach to a bug report. Paths and session titles stay out of it (thanks to @deatheros).
- Web search: plugin providers such as SearXNG, Brave Search and Kagi connect in Settings → Web search, and the catalog offers the plugin that brings them. Every provider has its own card with its key and a button to use it.
- Integrations: Resource Monitor installs from the catalog in one click and shows CPU and memory of the machine, OpenChamber, OpenCode and your dev servers.
- Changes: a repository nested inside a project lists its changed files in the parent's Changes, and each opens its diff.
- Sidebar: in the Tree view, In work and Pinned rows expand to their subsessions, and search shows the subsession that matched.
- Side panel: chat tabs show whether their session is running or waiting.
- Files: tabs of open files with the same name show their folder, like docs/README.md.

### Improvements

- **Tracker beside the chat:** a linked PR, merge request, issue or Linear ticket opens as a tab in the side panel, with its activity, checks, reply and merge, and the app stays in its project. The first tab always holds the branch's own PR.
- Header tabs: clicking through sessions reuses one temporary tab, so the tab strip stays clean. Send a message or double-click the tab to keep it.
- Sessions: pins follow you across devices, so a session pinned on the desktop is pinned on the phone and in every browser.
- Settings: General, Chat and Sessions are split into clear sections, Chat into three tabs, and every shortcut can be found through Settings search.
- Settings/Extensions: installed extensions show as cards that open the extension's own page, and a folder or ZIP can be dropped on the page to add one.
- Agents: the agent knows which branch it is on and hears when it changes. It decides on its own when a session should move into a worktree and takes along only the files it changed, so the "Move a session into a worktree without asking" setting is gone.
- Agents: a page an agent shows can include screenshots and images from your machine, and a mockup of your project takes your project's look.

### Fixes

- Performance: the app puts much less load on the CPU and GPU, also while it sits idle (thanks to @yulia-ivashko).
- Performance: the side panel opens and closes without stutter, also with a large file tree open.
- Agents: after a revert the agent lost the project notes, plans and memory, and some models answered those notes in place of your task. Both are fixed, and the notes survive compaction and forks too.
- Chat: text and tables stay in place while the chat gets wider or narrower, for example when the side panel opens.
- Chat: the agent's question or permission request shows while a BTW is collapsed. The agent used to wait on a request nobody could see.
- Chat: with Queue follow-up, Enter in an empty message box sends the whole queue again (thanks to @yulia-ivashko).
- Chat: images the assistant links show wherever they are saved on the machine, including results of image generation plugins.
- Chat: with Run through Code Mode on, pages from agents show again.
- Composer: typed text stays when you change a new chat's project or move a session to another worktree (thanks to @yulia-ivashko).
- Sidebar: Move to worktree and Export Markdown on In work and List rows take the subagents along (thanks to @yulia-ivashko).
- Sidebar: in the List view a pinned session shows only under Pinned, where it used to show twice.
- Git: a PR with checks still running shows orange with "Checks running", and Context sources shows the branch's PR in the same colour as the sidebar (thanks to @yulia-ivashko).
- GitLab: screenshots in merge requests show, comment times keep counting, and the Checks row lists pipeline jobs.
- Usage: the OpenCode Go credit balance showed 100 times the real amount (thanks to @yulia-ivashko).
- Mini Chat: picking another project works again in projects without git, and the project and branch lists open upward so they fit (thanks to @yulia-ivashko).
- Desktop: menus close when you switch to another app or click the title bar (thanks to @yulia-ivashko).
- Dialogs: the red Archive and Delete buttons have a readable label (thanks to @yulia-ivashko).
- Extensions: after a switch between a dark and a light theme, a transparent extension such as Resource Monitor showed a white background.
- Remote access: two copies of one install no longer take the relay from each other. When a data folder was copied to another computer, Settings → Connect to this server says so and gives this computer its own relay identity.
- Remote access: a phone left on an idle session no longer asks the server for updates every 5 seconds.
- Remote instances: Open local on web no longer shows an error after the tab opened.
- Chinese: model tokens are called 词元 and 詞元, and the word for access tokens stays on real credentials (thanks to @eltPlay).

### SDK

- UI kit: extensions built on the SDK styles take the app's raised controls and borderless surfaces in light and dark themes, without a rebuild.

### Misc

- Bundled OpenCode updated to 2.0.32.
- Linux: the desktop app uses the cube icon from Windows (thanks to @yulia-ivashko).

## [2.3.3] - 2026-10-14

### New

- **Charts and mockups in chat:** an agent can show a chart, table, diagram or interface mockup right above its answer. The page follows your theme, opens full screen and downloads as HTML on desktop. If that's not your thing, you can turn it off in Settings → OpenChamber Tools.
- **Mobile push says what happened:** a notification shows the session name and the agent's reply, its question, the command it asks to run, or the error. The text is encrypted end to end, so the relay, Apple and Google see only a generic title.
- **Review threads on the issues board:** replies sit under the comment that started the thread, resolved threads fold to one line, and you can answer, resolve and reopen threads on GitHub and GitLab. A refresh button in the preview reads the item again.
- Chat: videos play in chat and in issue and pull request descriptions and comments, including clips uploaded to GitHub, GitLab and Linear and clips an agent recorded on your machine.
- Plans: the Plans tab shows how many steps of each plan are done, and a plan sent to a session gets a button that opens that session.
- Files: Markdown frontmatter shows as a table of properties above the document in the file preview and the plan view.

### Improvements

- Sessions: Rename with AI gives a session a short title that names the work it is about.
- Agents: an agent can move a session into a worktree on a branch that already exists.

### Fixes

- Settings/Providers: with no project added, the page lists your providers. It used to say "No providers yet" while chat showed the models, so people signed in again and again.
- Chat: the prompt navigator highlights the turn that fills the screen (thanks to @Hayston1001).
- Chat: /btw takes the attached files along with the text.
- Chat: letters like g and p keep their tails in the working status label.
- Issues board: a PR link in chat opens that PR on the board, and issues closed while the board was hidden show as closed when it opens again.
- GitLab: merge requests show correct line counts and keep their labels, so editing labels no longer replaces the ones already there.
- Worktrees: a worktree from a pull request can be created after the PR was force-pushed. A leftover branch that diverged is kept as a backup, and a message names it.
- Work status: running subagents sort above finished ones, and finished ones no longer show the clock icon.
- Sidebar: a session started in a plain folder next to a project no longer shows inside that project (thanks to @DeryFerd).
- Sidebar: a worktree that got its branch later shows as one line named after the branch.
- Sidebar: buttons that appear on hover hide again when the pointer leaves after a click.
- Sidebar: searching In work counts matches in subsessions, and the phone's In work and Pinned headers count the rows they show.
- Files: a file search with no matches says "No files found." (thanks to @xhang1108).
- Changes: pressing Escape to close an input method's candidate list keeps the review comment and the panel open (thanks to @gaojunran).
- Git: checkouts work in repositories where Git LFS is installed both globally and locally (thanks to @lukelabonte).
- Remote access: when the relay refuses a connection over its limits, the phone and the desktop say so, and the desktop offers a retry.
- Notifications: desktop permission notifications show the requested command first, and words like user_id keep their underscores.
- Sign-in: passkey sign-in has the same attempt limit as the password login.

### Misc

- Bundled OpenCode updated to 2.0.29.

## [2.3.2] - 2026-10-14

### New

- **Project knowledge for agents:** agents read and change the project's notes, todos and plans with their own tool, switched on in Settings next to memory. A plan an agent shows opens in the Project knowledge panel (thanks to @cemarta7).
- **Links from chat:** issue, pull request and merge request links from GitHub, GitLab and Linear open on the issues board next to the session. On desktop, "Open links in the built-in browser" in Settings → General opens other links in the browser panel; Cmd/Ctrl-click still opens the system browser.
- **Linux: .deb and .rpm packages** for x64 and arm64 next to the AppImage. They put OpenChamber in the app menu with its icon, and updates install from the app after the system asks for your password.
- Sidebar: with the sidebar collapsed, rest the pointer on the window's left edge and it slides out over the chat.
- Chat: images in an assistant reply show where the text puts them; a paragraph of screenshots becomes one row.
- Project actions: run and stop them from a dialog (Cmd/Ctrl+Alt+R) or the command palette, also while a side panel hides the Work Status row.
- Sidebar: an optional Pinned section above In work, from the display menu.
- Desktop: a new Mini Chat window opens pinned on top of other windows; its pin button unpins it.

### Improvements

- **Project knowledge panel:** tabs and search sit in the panel header, notes, todos and plans share one add field, and an entry opens in place of the list with the list's scroll kept. Notes keep their Markdown formatting while you edit, and deleting a note, plan or memory can be undone for 5 seconds.
- Sidebar: In work rows in the Tree view are one line again; "Detailed rows" in the display menu brings back two lines.
- Themes: body text in dark themes is brighter and easier to read on external monitors.
- Changes: the diff layout picked in the Changes header is remembered, chat diff previews open in that layout, and hunks in side-by-side diffs are set apart.
- Issues board: it reopens on the item, search and scroll where you left it.
- Changes: with files expanded in the Branch view, an agent's commands no longer re-read every diff; only a file that was written is read again.
- Mobile: the sessions sheet, issues board and Git drawer take fewer rows, and the Git drawer can start an AI review.
- Menu bar: the macOS menu bar lists sessions by recent activity, without pinned ones on top.

### Fixes

- Sidebar: collapsed Chats, Pinned, In work and List sections, folders and mobile worktrees stay collapsed after a restart.
- Chat: short messages get a bubble that fits them, without empty space on the left (thanks to @timothywang21).
- Chat: the working status line no longer covers the last line of the chat or grows its own scrollbar.
- Chat: a step that failed and then recovered in the same turn no longer shows "failed to send message".
- Chat: opening a side panel no longer shifts the chat while it animates.
- In work: a session started with only an attachment or a shell command goes into In work.
- Desktop: "Open in new window" in the instance switcher opens the instance you picked, and Mini Chat opens on the instance its window is on (thanks to @kydorn).
- Desktop: a release appears only once every platform's build is uploaded, so Apple Silicon Macs never update to the Intel build.
- Git: fetch, pull, push and PR worktrees through a Git account work in repositories that Git trusts through your safe.directory setting, such as a WSL checkout opened from Windows.
- GitLab: merge requests on self-managed GitLab older than 18.0 show their changes, checks and reviewers.
- Settings: the OpenCode config file is replaced in one step, so OpenCode never reads a half-written config and a crash can't leave it cut off. Agent and command files are saved the same way, a symlinked config keeps pointing into your dotfiles, and a read-only config stays untouched (thanks to @Ghilteras).
- Agents: a yes/no tool setting sent as text, such as `returnResult` or `goal`, fails with a message naming it, so the agent retries; it used to quietly do the opposite (thanks to @DeryFerd).
- Extensions: services that a crashed OpenChamber left running are stopped at the next start (thanks to @deatheros).
- Settings/Agents: the permissions editor shows outside folders as allowed by default, as OpenCode treats them.

### Misc

- Bundled OpenCode updated to 2.0.28.

## [2.3.1] - 2026-10-13

### New

- **Mobile: start a session from Shortcuts and Siri.** On iOS 18, the "New OpenChamber Session" action opens a new session in the project you pick and sends your message as the first one. (thanks to @gaojunran)
- **Usage: Antigravity card.** Antigravity accounts get their own card with 5-hour and weekly limits; the Google card stays as it was. (thanks to @brushax)
- Git: "View repository on GitHub" (or GitLab) in the repository menu, including self-hosted GitLab and subgroups. (thanks to @nicholaicascio)
- Configure panels: drag panels in the dialog to change their order in the rail. (thanks to @rasyidrafi)

### Improvements

- Chat: "Move to background" also works when a shell command or subagent runs inside a Code Mode script. (thanks to @batteryshark)
- Auto routing: the router knows when a message has an image attached and picks a model for it. (thanks to @DeryFerd)
- Theme: Catppuccin Mocha uses the official palette again. (thanks to @gbPagano)
- GitHub: when GitHub refuses a pull request action, the error shows GitHub's own reason.
- Terminal output and long chat messages render faster. (thanks to @DeryFerd, @IbrahimKhan12)

### Fixes

- **Mobile: no more connect, drop, reconnect loop on slow servers, and sessions load right away after the app returns from the background over the private relay.**
- Chats: the first chat sends when no project is open.
- Chat: when the agent answers twice in one turn, the first answer stays visible with Activity collapsed.
- Chat: choosing the Default thinking level no longer makes /btw and follow-up messages fail. (thanks to @rebelliard)
- Sidebar: the app no longer crashes when two sessions link the same pull request with different letter case. (thanks to @ReillyBrogan)
- Queue: queued messages wait until nested background subagents finish. (thanks to @umut-yalcn)
- Git: Continue after a resolved rebase conflict works on NixOS. (thanks to @fabiob)
- Git: diffs show up when git is set to use an external diff tool such as difftastic. (thanks to @fabiob)
- Git: the Git tab finds nested repositories next to large folders. (thanks to @emrkkya2)
- GitHub: creating, commenting on and merging pull requests works in repositories that were never linked to an account. (thanks to @DeryFerd)
- Worktrees: new worktrees run the project's start command again.
- Spaces: creating an isolated space works on Windows.
- Agents: sending to, forking or linking an older session reaches that session, and reverting to an older message works. (thanks to @DeryFerd)
- Scheduled tasks: the session picker lists sessions from the project's worktrees and only offers sessions the task can run in. (thanks to @DeryFerd)
- Skills: the Installed badge shows only on the source you installed the skill from. (thanks to @DeryFerd)
- Settings: the small model picker lists the models available in the current project. (thanks to @DeryFerd)
- Usage: Console sign-ins with newer workspace ids show their limits again. (thanks to @DeryFerd)
- Usage: with the ChatGPT sign-in, Codex says usage is unavailable for that sign-in method and chat keeps working. (thanks to @DeryFerd)
- Chat: long math formulas scroll sideways, so the whole formula can be read. (thanks to @kuriishi)
- Files: `.jsonc` files with comments open as a tree. (thanks to @theshasha)
- Composer: Page Down in an empty composer no longer shifts the chat sideways. (thanks to @theshasha)
- Header: the close button on a session tab at the edge of the strip can be clicked again. (thanks to @Hayston1001)
- Extensions: toasts and background actions in extension panels work when the app is opened over plain HTTP. (thanks to @umut-yalcn)
- Desktop: "Allow always" in the tray menu appears only for permissions that can be remembered. (thanks to @hdp01)
- Desktop: "Save as image" opens the save dialog again on Linux. (thanks to @OmerFarukOruc)
- Desktop: an AppImage started from its file shows the OpenChamber icon.

## [2.3.0] - 2026-10-12

### New

- **Panels around the chat:** the terminal, files, diffs, the browser and the other panels open to the right, left or under the chat, so a terminal and a diff can be on screen together. Drag a rail icon, tab or panel header onto a zone, or use "Move panel to" in its menu. An open editor keeps its unsaved text and the terminal keeps its session.
- Languages: Arabic and Hebrew, with the whole layout mirrored right to left.
- Composer: on desktop, typing or pasting with nothing focused goes into the composer, and coming back to the window puts the caret there.
- Sidebar: Shift-click a session to open it in the side panel next to the current chat.
- Chat: Stop all on the background commands strip stops every command at once, and the agent answers once.
- Files: drag files and folders in the files tree to move them. Open tabs follow the file, unsaved edits included (thanks to @deatheros).
- Sidebar: the project menu shows the project folder in Finder or your file manager (thanks to @iMohamedSheta).
- Chat: links to other apps, such as `vscode://` or `cursor://`, open that app on desktop.
- Agents: an agent asked to start a new task on a branch that already has a pull request or someone else's uncommitted changes offers to move the session into a new worktree first. A setting under the Agent control tool lets it move without asking.
- Agents: a session an agent starts for a pull or merge request gets a worktree on that branch, set up the same way as the New worktree dialog does it.
- Usage: OpenCode Go shows your credit balance next to the meters (thanks to @pstonesudol).

### Improvements

- **Live replies:** a streaming reply appears a paragraph or list item at a time, and the chat stops scrolling at the start of a long reply so you can read it from the top. With Activity collapsed, a working turn shows its latest 7 steps and a "+N more" count.
- **Sidebar:** the two views are called Tree and List. List is the default for new installs and shows each project under its own sticky header. Recent is gone, and every message you send puts a session in work; a message after Done reopens it.
- Layout: controls share one height, the header sits lower, panels are framed cards and every file tree looks the same. Settings add "Animate panels" and "File tree side" (thanks to @guylavian).
- Speed: the app opens faster and you can type and send before OpenCode finishes starting. Sessions open quicker, load about half the data, and replies stream with less work; the sidebar and side panel open and close smoothly.
- Startup: with many projects, the sidebar's Git and folder checks go out in a few combined requests (thanks to @Naputt1).
- Terminal: noisy commands stream without slowing the app, and typing echoes at once (thanks to @IbrahimKhan12).
- Composer: the queue, the session goal, a staged revert and the auto review sit as rows at the top of the composer. A staged revert offers Restore only.
- Composer: the choice to attach a large paste as a file shows right above the input. On desktop, Enter attaches it, and Escape or typing pastes it inline.
- Chat: the row under an answer keeps copy, fork and pin; the other actions moved into a "more" menu.
- Changes: the Branch view compares against the remote base, taken from the pull request or the branch it started from, and Changes opens on it when there is one. "Automatic" in the base picker drops a manual pick.
- Settings/Projects: the project page has General, Actions, Worktrees and Environment tabs, with the name, icon and colour edited in its header. Each action and setup command says whether it is shared with the team or only yours, and team actions can be edited in place.
- Sessions: sending a message to an archived session brings it back to the sidebar (thanks to @rasyidrafi).
- Sidebar: a session waiting on a permission or a question shows a shield or a question mark.
- Usage: Claude usage without a Claude Code login offers the sign-in right on that page.
- Worktrees: creating a worktree from a contributor's PR explains that its setup commands run the fork's code, with Skip and Run buttons.
- Mobile: sessions load faster over the private relay, which now compresses what it sends.
- Mobile: the queue button sits inside the collapsed composer.
- Diffs: added and removed lines carry a lighter tint, so the code in them stays readable.
- Context rail: the Context icon is a ring that fills with the session's context, and its tooltip shows the tokens used, the limit and the session cost.

### Fixes

- Themes: built-in themes have their vivid accents back, and user bubbles carry the theme's colour again. Code blocks and diffs in light themes take the theme's hue.
- Chat: a turn that failed shows its error. It used to read "The running turn was stopped".
- Chat: Copy and Save as image under an answer take the whole turn, including what the agent wrote before its tool calls.
- Chat: after jumping to an older prompt with the navigator, a new message no longer scrolls back to that prompt.
- Chat: images picked with `@` show their thumbnail in the sent message.
- Chat: a permission that has nothing to remember offers Deny and Allow once only, so Always allow no longer behaves like Allow once.
- Chat: when a send fails to cancel a pending question or permission, its card comes back so you can answer it.
- Chat: an Escape that closes a dialog, menu or panel no longer counts toward the double Escape that stops a run.
- Chat: sending from a new session no longer makes the chat blink, and a message sent after a revert no longer jumps into place.
- Chat: message actions show on hover again on computers with a touchscreen or pen tablet.
- Chat: a cancelled MCP form disappears from the composer.
- Composer: Enter in an empty composer no longer sends the whole queue into the running turn.
- Composer: when a send takes the queued messages, each of them shows in the chat in order. They used to reach the model hidden and out of order.
- Composer: Shift+Enter adds a new line when Ctrl/Cmd+Enter sends.
- Composer: a click above or below the text puts the caret on the nearest line under the pointer.
- Composer: "Resolve with AI" for a merge conflict puts its prompt into the session it opens, without an empty snippet list.
- Composer: the model, variant and agent pickers can be reached with the keyboard.
- Search: sessions keep getting indexed after you undo a message.
- Projects: with no project open, the home folder no longer turns into a project, and OpenCode no longer reads through it at launch.
- Sidebar: the search clears when its field hides, so the list is never filtered by a word you can't see.
- Sidebar: a new chat shows up even when the Chats section was hidden.
- Sidebar: session times such as "4m" and "15h" and relative dates are translated in every language.
- Sidebar: a project added from a sub-folder of a repository no longer lists the repository's own checkout as a worktree.
- Mini Chat: the session switcher lists every session.
- Session links: a GitLab merge request or issue linked twice shows once.
- Git: a commit in the terminal no longer fails with "index.lock: File exists" while the app reads status.
- Git: collapsing projects in the sidebar and bursts of agent tool calls no longer re-read every repository.
- Git: PR descriptions list only the branch's own commits, and a one-commit branch gets its title.
- Git: a worktree checked out from a contributor's PR no longer shows the PR's commits as unpublished.
- Git: cleanup after a merge removes worktrees whose PR gained more commits on GitHub.
- Git: creating a worktree from a branch a collaborator just pushed works. It failed with "Remote branch is not available locally".
- Git: the Pull Request panel of a fresh worktree from a PR loads without Reload and retry.
- Git: closed and merged PR marks stay after a rebase (thanks to @mattv8).
- Git: when an organization hasn't approved OpenChamber, the Pull Request panel shows GitHub's own explanation.
- Git: submodules check out in worktrees of repositories with no bound account.
- GitLab: running the desktop app and a web server side by side no longer signs GitLab out.
- Settings: a working gh or glab login can be picked in Settings when the saved account needs authentication.
- Changes: Stage and Discard stay at their hunk in side-by-side view with line wrap on.
- Changes: hiding whitespace in a PR diff no longer shows wrong lines or an error, and its toggle shows whether whitespace is hidden.
- Changes: a comment on a line in the Branch view quotes that line. It used to quote unrelated code, and agents edited the wrong spot.
- Changes: header labels hide before the buttons squeeze into each other.
- Files: closing the panel or leaving Files with a file open no longer freezes the window for a moment.
- Files: the tab of a missing or deleted file shows its error.
- Files: jumping to a line from chat no longer undoes a tab switch.
- Files: a file opened from outside the project can be downloaded (thanks to @DeryFerd).
- Browser: each session works in its own tabs, so two agents no longer click around in each other's pages.
- Browser: what you type in the chat no longer lands in a page the agent clicks or types into, even with the panel closed.
- Browser: agent clicks open dropdowns that react to mousedown or focus, and scrolling a background tab answers at once.
- Browser: a tab whose dev server is down retries less often and waits while it is hidden.
- Settings/Providers: Vertex signed in with `gcloud auth application-default login` shows as connected.
- Settings/MCP: an imported server name with capitals saves, and a failed save says why.
- Usage: Kimi accounts on the monthly plan show their quota again (thanks to @CMBill).
- Usage: Ollama Cloud usage stays signed in. It now uses the API key OpenCode already has (thanks to @kydorn).
- Usage: OpenCode Go usage loads with a key stored on OpenCode Console.
- Session assist: recaps and suggestions stay off a local model, so the next turn doesn't reprocess the whole history.
- Project actions: the run button starts on the project's first action and remembers your pick.
- Walkthrough: the model picker fills in once OpenCode finishes starting.
- Agents: reading another session's messages with `all` returns its whole history (thanks to @DeryFerd).
- Extensions: an API answer up to 8 MB arrives whole. Larger GitHub pages used to be cut off and fail to load.
- Extensions: one unreadable extension no longer empties the installed list.
- Desktop: previews of dev servers on an SSH remote open through the tunnel (thanks to @IbrahimKhan12).
- Desktop: Local is hidden without a local server, and switching to Local from another server's page works (thanks to @IbrahimKhan12).
- Desktop: switching to an instance that stopped answering checks it first, so the window no longer hangs on the loading screen.
- Desktop: the Linux AppImage shows its icon.
- Mobile: checking the server you're on over the relay no longer drops the live connection.
- Server: behind a tunnel that sends chunked requests, prompts reach OpenCode. They failed with "400 Expected object" (thanks to @IbrahimKhan12).
- CLI: `openchamber startup enable` run from a terminal inside OpenChamber no longer copies that instance's passwords and settings into the startup service.
- CLI: a copy no package manager installed no longer offers Update in About, which added a second copy; About says how to update it.
- Install: with pnpm 11, installs and updates finish without asking which packages to build.

### SDK

- UI kit: installed extensions take the look of buttons, fields and pickers from the running app, without a rebuild. The look ships as `GUEST_UI_LOOK_CSS` from `@openchamber/sdk/ui`, and the kit's sizes follow the denser layout: 32/28/24 px buttons, 32 px inputs, 28 px picker triggers.

### Misc

- Bundled OpenCode updated to 2.0.27.
- The Sorted chat mode is gone. Parts show in the order they ran, and Activity Default decides whether a finished turn folds; a saved Sorted choice reads as Collapsed.
- The settings that opened shell and edit tool rows by default are gone. Every tool row opens on a click.
- The sticky user header setting is gone. Your message scrolls with the chat, with its actions under the bubble.
- Desktop: the app package is smaller and no longer carries files the app never loads.

## [2.2.0] - 2026-10-08

### New

- **Issues and PRs board:** a full page from the sidebar lists a project's GitHub or GitLab issues and pull requests, or its Linear issues. From the preview you comment, review, merge, close, set labels and reviewers, read checks and activity, and start a session or worktree with the item. It works on the phone too, and Linear now lives here, with parents and sub-issues.
- **Environment variables:** Settings → General keeps variables for OpenCode, Git, the terminal and project actions. Each project can add its own or load them from direnv, devenv or a Nix shell (thanks to @derfenix).
- Git: a folder without Git shows an Initialize Git button in the Git tab, the pull request view and Changes on mobile. One click creates the repository and the tab opens on it.
- Models: a new session starts on the model you last picked in a chat, also after a restart. A project or Settings default still comes first.
- Agents: star agents in the composer's agent menu, and Tab cycles through the starred ones only.
- Settings/Agents: pick an agent's colour, or disable an agent without deleting it.
- Desktop: a remote server still on OpenChamber 1.x shows "Server Update Required" with a button that updates the server from the app. About lists the app and server versions separately.
- Settings/Providers: disable a provider, including one OpenCode found through environment variables, and enable it again from the bottom of the list.
- Settings/Providers: connect Azure with your Azure CLI login and Amazon Bedrock with an AWS profile. When the list of profiles or resources misses yours, pick "Other…" and type it.
- Settings/Routing: "Try to preserve cache usage", on by default, keeps Auto on the model that just answered for a few minutes while its prompt cache is warm. Moving up to a stronger model is never held back.
- Settings: MCP servers and skills that a company policy blocks show "Blocked by policy", with a note on how to allow them.
- Changes: a toolbar toggle hides whitespace-only changes, so re-indented code shows only the lines that really changed.
- Chat: with "Offer to Review Changes" on in Settings → Chat, the composer offers an AI review or a walkthrough after a turn that changed the project.
- Chats: move a chat into a project from the session menu in the header.
- Sidebar: "Archive all sessions" in a project's menu archives everything except pinned, running and In work sessions.
- Sidebar: the Chats section can be hidden from the display menu or Settings → Sessions.
- Files: "Open in default app" in the files tree and the Files menu hands a file to the app your system uses for it. Cmd/Ctrl-click on a file link in chat does the same.
- Comments: paste an image into any comment, start a comment by typing while the selection bubble is up, and use # snippets in every comment field.
- Plans: comment on a selection in the plan preview. The comment names the plan by its file path.
- Notes: dictate into project notes and todos. Todos take up to 1000 characters and the field grows with the text.
- Scheduled tasks: a task can follow the session defaults for model and agent. Each row shows its model and agent and opens the session of its last run.
- Desktop: a global shortcut for Mini Chat, set in Settings (thanks to @gaojunran).
- Desktop: Linux can use the system title bar, from Settings → General.
- Appearance: use any installed font for the interface or code by typing its name.
- Editor: Vim mappings saved in Settings stay after a restart.
- Settings/Classification: a Test button checks a classification provider and says which model answered, or why it failed.
- Skills: a skills source can name a branch or tag with `#ref`, such as `owner/repo#develop`.
- Skills: companies can hide the built-in skills catalogs with `hideBuiltinSkillCatalogs` in the machine policy file.
- Server: outgoing requests go through `HTTP_PROXY` and `HTTPS_PROXY`, so usage quotas load behind a company proxy.
- Server: `OPENCHAMBER_LAN_URL` sets the address the pairing QR offers, so pairing works from Docker.
- Server: `OPENCHAMBER_UI_SESSION_TTL_HOURS` and `OPENCHAMBER_UI_TRUSTED_SESSION_TTL_DAYS` set how long a browser sign-in lasts.
- Mobile: an Archive button in the sessions list footer opens your archived sessions, with search and restore.

### Improvements

- **Skills:** type `$` anywhere in a message to pick a skill. `/` at the start of a message lists commands only.
- Chat: wide tables wrap their cell text by default.
- Chat: the status line counts parallel tool calls, such as "reading 3 files" (thanks to @DhivakarK-git).
- Chat: a subagent shows as one tool row with its running time and a Stop button. An opened subagent session can be stopped from its own page too.
- Composer: comments, quotes and other attached context sit in the attachment row next to files. File names, mentions, skills and snippets show as chips in the composer and in sent messages.
- Switching sessions and picking a model or agent stay quick with many projects and providers connected (thanks to chaostheory on Discord).
- Git: the pull request panel shows an open PR the way the board does, and Create pushes an unpublished or ahead branch first.
- Git: Revert on a file and Discard on a hunk ask before throwing changes away.
- Git: the PR merge button remembers the merge method you used last (thanks to @frdmn).
- Sidebar: issues, PRs and Linear tickets linked to a session open on the board.
- Sidebar: the Recent sort follows the newest session activity in each project, and the order holds still while the pointer is over the list.
- Sidebar: pages sit on the left of the toolbar and list controls on the right.
- Sidebar: Collapse all and Expand all in the display menu also fold Chats, In work and Recent.
- Settings/Providers: the connect page opens on a search with popular providers as cards, and every provider is sorted by name.
- Chat: a file cited by name only links when exactly one file in the project has that name.
- Chat: while a new worktree runs its setup commands, a line above the composer says so.
- Chat: pinned messages are listed in conversation order.
- Chat: a long message folds behind a "Show full message" link, and its attachments sit above the text.
- Chat: typing `@` lists six subagents before you search.
- Review sessions and the review loop get the full review rules, and the loop stops once nothing important is left.
- Issue and PR picker: an open PR turns orange when its checks fail or it has a conflict, the same as in the sidebar. Going back to an item you already looked at shows it at once.
- Scheduled tasks: agents can change a task in place with the openchamber tool, keeping its id and run history.
- Files: the Markdown preview follows the editor font size and its zoom shortcuts.
- Files: Cmd/Ctrl+W closes the open file tab in Files on desktop.
- Files: `.tpl`, `.jsonl`, `.svelte` and other less common files get syntax colours in the editor.
- Projects: the add-project picker opens in the folder of your last added project, and folders already added can be browsed into.
- Browser: hide ports you don't care about from the running servers list.
- Themes: five new light and dark theme pairs, and the built-in themes have more even contrast and softer borders.
- Startup: when the app takes more than 10 seconds to start, a line under the logo says so.
- Sidebar: Shift+click deletes a worktree that was never pushed without asking, when it has no changes and all its commits are already in main.
- Extensions: installing a private repository you have no access to says so and points you to its SSH address.

### Fixes

- Settings/Providers: Azure, Cloudflare AI Gateway, Cloudflare Workers AI and Snowflake Cortex connect with an API key. The key form asks for the resource name or account id they need.
- Git: Fetch, Pull, Push and Sync work for remotes written as `ssh://git@host/...`.
- Desktop: push and fetch through a Git account bound to a repository work again. They failed with "exec: ELECTRON_RUN_AS_NODE=1: not found".
- Desktop: a large skills folder no longer freezes the app each time the skills list loads.
- Scheduled tasks: turning a repository loop on or off through an agent or `openchamber schedule enable` sticks. Both used to answer "enabled" while the loop stayed paused.
- Chat: the chat no longer jumps up and back when a suggestion or a second line appears in the composer.
- Chat: text typed into a new Chat stays in the composer while its folder is prepared.
- Chat: in Auto, Tab no longer switches the hidden agent, which could put a session in Plan.
- Chat: "Open session" on a question or permission toast opens the panel with that request, also when you had collapsed it.
- Chat: on a phone or a remote browser whose clock runs ahead of the server, a sent message no longer stays stuck on "OpenCode did not start a reply" until you reload.
- Chat: a session whose last turn was very long opens with its messages. It used to show only the "load older" button.
- Chat: after an agent moves a session to another folder, new messages keep showing in the open chat.
- Chat: the compaction summary fills in while it streams, and a compaction in the middle of a run shows where it happened.
- Changes and chat: diffs and code stop flickering and losing their colours while an agent edits a file.
- Models: a model you hid in the picker is never chosen for a new session.
- Model picker: the model details card stays clear of the list in narrow panels.
- Settings: Small Model on "Use default" uses the small model set in your OpenCode config for titles, commit messages and goals.
- Commit messages, PR descriptions, walkthroughs and session assist stay on the provider and model you picked.
- Settings/Agents: a created or deleted agent shows up in Settings right away (thanks to @IbrahimKhan12).
- Agents: the colour set in an agent's config shows everywhere.
- Settings: the interface language stays after browser storage is cleared and carries over to your other devices.
- Settings: the scrollbar stays clear of the close button.
- Settings/Providers: a custom Jev endpoint is used exactly as you paste it, so a company proxy that serves Jev on its own path works.
- Sessions: automatic cleanup keeps pinned and In work sessions.
- Sidebar: sessions you marked done stay out of "In work".
- Sidebar: on a fresh install, the chats group shows the first chat without a "Could not initialize workspace" error.
- Sidebar: scrolling the session list no longer jumps, and row tooltips stop piling up while it scrolls.
- Git: Changes finds a repository created in the terminal or by an agent as soon as you open it.
- Git: renaming a worktree's branch updates the sidebar.
- Git: a worktree from a fork's pull request works with the gh CLI login and shows the PR it came from.
- Git: adding a remote the repository is not bound to no longer asks you to review the repository's account.
- Git: the history section of a repository with no commits yet says there are no commits and stays in the Git tab.
- Git: worktrees can be created in repositories with more than 256 Git LFS files.
- Git: branch names in Chinese and other non-Latin scripts stay as typed when you create or rename a branch.
- Worktrees: with "wait for setup commands" on, a long install no longer fails the first message and marks the worktree broken.
- Files: renaming a file to a name already taken in its folder says so and leaves the other file alone.
- Terminal: Cmd+V pastes once in Safari and other WebKit browsers.
- Desktop: an SSH instance marked as default connects at startup, and the splash says which instance it is waiting for.
- Desktop: opening an `openchamber://connect` pairing link pairs a server that is reachable only over the private relay.
- Desktop: Help > Clear Cache keeps your settings, pinned sessions and login (thanks to @theshasha).
- Desktop: after switching to another instance, the model and agent pickers load and messages send.
- Desktop: the shortcut recorder keeps Control and Command apart on macOS and records Super and hyper key combinations.
- Desktop: sites that refused the browser panel, sign-in pages in particular, open there now.
- Desktop: a page in the browser panel no longer takes keyboard focus from the composer while the agent works it.
- Windows: folders open in your default file manager.
- Usage: xAI Grok with a SuperGrok subscription stays signed in overnight (thanks to @DeryFerd).
- Usage: configured providers load their quota again on setups where every one of them showed "UnexpectedStatus: 500" (thanks to @bashrusakh).
- Login: on a server with a UI password, the first message after logging in from a new browser sends.
- Server: with a UI password, an expired login shows the Log in banner and the app stops retrying in the background.
- Chat: `/btw` answers when an old model from a renamed provider was still remembered (thanks to @DeryFerd).
- Chat: on Windows, file links written as `/C:/...` open the file (thanks to @DeryFerd).
- Chat: tool output and other boxes inside the chat no longer look washed out at the bottom.
- Chat: #snippets in a queued message reach the model expanded.
- Chat: tables refit their columns when you resize the chat.
- Chat: the image viewer fits the image, so a click right next to it closes the viewer.
- Comments: line comments in diffs and the file editor keep the cursor where you type.
- iPad: in the Home Screen app, the composer rises above the keyboard as soon as you tap it.
- Mobile: swiping a wide table or code block sideways scrolls it, and the side drawer opens only once it reaches the end.
- Mobile: scanning the pairing QR of the server you are already connected to over the relay works, and removing the active server no longer switches you to another one.
- Mobile: Mermaid diagrams show their zoom buttons on touch screens and zoom with a pinch.
- Files: Find in the editor leaves the first lines of the file visible (thanks to @hdp01).
- Files: code in Markdown files shows search matches and selections on top of its background (thanks to @theshasha).
- Chat: numbered lists with ten or more items show both digits on mobile, and checklist boxes in numbered lists line up (thanks to @gaojunran).
- Chat: bold and italic text in a quote keeps the quote's colour (thanks to @gaojunran).
- Chat: links to `http://[::1]:port` get the preview button, like `localhost` (thanks to @cestercian).
- Server: `OPENCODE_HOST` accepts an address with its default port written out, such as `https://host:443`.
- Server: stopping the systemd user service counts as a clean exit.

### SDK

- Shells: with the new `shells` capability an extension can follow the commands running in a session, a project or every session (`onRunningShells`), read their output (`readShellOutput`) and stop them (`stopShell`). The snapshot also lists commands that ended, with their exit status, and their output stays readable (thanks to @28Pollux28).

### Misc

- Bundled OpenCode updated to 2.0.25.
- Private relay keys moved out of `settings.json` into their own file, so sharing your settings no longer shares them. Paired devices stay paired.
- The Linear Issue Review magic prompt is gone, since Linear sessions now start from an attached issue on the board.

## [2.1.1] - 2026-10-04

### New

- **GitLab:** connect gitlab.com or your own GitLab server in Integrations. Merge requests show their state in the Git panel and sidebar, you can create, compare, review and merge them, and the picker attaches GitLab issues and merge requests or starts a worktree from one (thanks to @deatheros).
- **References:** the composer has one picker for GitHub issues, pull requests and Linear items. Rows show avatars and a preview of what the item says, and you can attach several at once.
- Repositories: each repository has one identity with the name and email for commits, how it pushes (this machine's Git, an account or a managed SSH key) and an optional account for PRs and issues. Pick it from the chip in the Git panel, and `git` in a terminal or in the agent's shell uses the same identity (thanks to @deatheros).
- Worktrees: a worktree whose PR got merged can clean itself up. Turn it on in Settings and OpenChamber archives its sessions and removes the worktree, but only when nothing would be lost. A session restored from a removed worktree moves to the project folder on its own.
- Sessions: agents link the PRs and issues they work on to the session, and the Linked section in the chat shows whether each one is open, merged or closed, Linear issues included.
- Chat: copying a reply or a selection gives plain text without Markdown marks. Turn it off in Settings > Chat to copy Markdown.
- Chat: a wrap button on tables fits wide tables into the chat width.
- Chat: background commands an agent left running show above the message field with a timer and a Stop button.
- Sessions: when you ask an agent to start another session and report back, that session's final answer comes back into your chat as a "Session finished" row, and the agent carries on from there.
- Settings/Providers: "Find models" fills a custom provider's model list from the provider in one go. Each model can now have context and output limits, input types and tool calls, and a custom provider can have its own icon (thanks to @dangdinhquan).
- Git: "Pull (rebase)" in the sync menu, with the conflict dialog when a rebase stops on conflicts (thanks to @IbrahimKhan12).
- Chat: subagents in the status panel show what they are doing with an icon, their running time, the model on hover, and "Failed" when their last turn failed (thanks to @IgnacioCorrecher).
- Usage: ZenMux and Kilo Code balances (thanks to @flipswitchingmonkey), and DeepInfra (thanks to @Tobias-Conrad).
- Usage: z.ai shows gift limit resets and activates them with a button (thanks to @NemeZZiZZ).
- Chat: read a selected piece of a reply aloud from the selection menu (thanks to @yulia-ivashko).
- Composer: paste large text a second time within a second to attach it as a file (thanks to @MltStephane).
- Goal: the number of automatic turns a goal may take is a setting now, from 1 to 200.
- Skills: a skill can be set to run only when you call it by name.
- Notifications: notifications from plugins show as toasts inside the app while you are looking at it (thanks to @nevembalint).
- Themes: OpenCode theme in dark and light, matching the terminal app (thanks to @amuer).
- Desktop: the app and context menus follow the interface language in every language (thanks to @xianshi3).
- Mobile: Android themed app icon (thanks to @whisp2424).
- Mobile: expand the surrounding code in branch, commit and PR diffs.
- Chat: turn stats show how long the turn took (thanks to @alvins82).
- Enterprise: the policy file can pin the OpenCode CLI to use, and in enterprise mode draw.io files open as text and fonts load from the system.

### Improvements

- Git: commit, push, pull and sync finish in a few seconds in repositories with many remotes or files, and the buttons free up as soon as the action is done.
- Git: sync says whether it pulled, pushed or was already up to date, skips the push when there is nothing to send, and Push in the sync menu is off when nothing is waiting.
- Sidebar: PR, merge request and issue states show right after the app starts and update within about a minute.
- Chat: chats in the side panel (Open in side panel, subtasks, reviews) open at once and keep their own model, agent, draft and status.
- Chat: reasoning stays folded while it streams, so the transcript stops jumping. Settings > Chat > Reasoning brings back the old behaviour.
- Chat: sessions whose last turn ran many tools open faster, and that turn's activity opens at once when you expand it.
- New Worktree dialog: it keeps one size while you switch tabs, opens from any draft including Timeline mode, and never sends a prompt on its own. Setup commands now live only in project settings.
- Files: the file tree updates by itself after an agent creates, deletes or moves files.
- Composer: it follows agent and model switches made by a plugin or by another device.
- Archive: lists only top-level sessions, and restoring a session brings back the subagent sessions that belong to it.
- Diff: split view highlights the changed part of a line as one block, like GitHub.
- Git: Generate and Revert All with many files no longer hold up the rest of the app (thanks to @bashrusakh).
- Git: new worktrees go into the folder set by OpenCode's `worktree.directory` (thanks to @euandalley).
- Sidebar: row buttons fade in on hover without pushing the title, and session menu items explain what they do.
- Sidebar: removing a worktree shows a spinner on its row until git finishes (thanks to @yulia-ivashko).
- Header: session tabs scroll with the mouse wheel (thanks to @orium).
- Chat: click the line beside a long block to fold it (thanks to @kingwatam).
- Chat: copied tables keep their links (thanks to @ChangeHow), and copying part of a list item or table cell gives plain text.
- Chat: tool rows for OpenChamber's own tools say what they did.
- Voice: server speech starts sooner because it plays sentence by sentence (thanks to @NemeZZiZZ), and the model downloader lists models you have not installed yet (thanks to @Caio-HD).
- Voice: OpenAI and transcription keys from Settings are kept on the server.
- Settings: saving provider settings keeps the comments in your `opencode.json(c)` (thanks to @SkyElianneLavoie).
- Settings: the OpenCode version card shows which CLI it checked.
- GitHub: the `gh` command line login is used only after you pick "Switch to" for it in Settings.
- Scheduled tasks: a loop file in a repository runs only after you enable it on your machine.
- Usage: NanoGPT shows daily and weekly token quotas (thanks to @SenatusSPQR1), and Cursor Enterprise accounts show their usage (thanks to @carvalab).
- Projects: automatic project icons skip ignored, hidden and test folders (thanks to @brushax).
- CLI: a flag that belongs to another command is an error now.
- Translations: French polished (thanks to @pascalandr), Chinese completed (thanks to @brushax and @xianshi3).

### Fixes

- **Security:** fixes from a private security report. A remote server's page in the desktop app can no longer plant code or read other servers' tokens, a password no longer leaks through self-update logs, HTML file previews and theme files cannot run code in the app, sandboxed pages cannot open terminal connections, and remote images in agent output show as links (thanks to [Raindrops.dev](https://www.raindrops.dev) for the report).
- Chat: the chat no longer jumps line by line while a reply streams, and a message you send slides smoothly into view.
- Notifications: push notifications on phones are encrypted end to end, and the session name no longer passes through the relay.
- MCP: servers start only for the project you are in and stop soon after you leave a chat or worktree, so far fewer background processes pile up.
- Git: git commands get the environment OpenChamber prepares, so hooks run cleanly in the Linux AppImage and git no longer waits on a hidden password prompt on Windows.
- Git: Continue for a rebase or merge works again (thanks to @anandghegde), MSYS2 git paths on Windows work (thanks to @Zhanyuanium), and worktrees in git-annex repositories can be deleted (thanks to @domkm).
- Desktop: HTML file previews open again (thanks to @IbrahimKhan12), and copy and paste work in the browser panel (thanks to @wpbiggs).
- Desktop: remote previews no longer stall on the browser's connection limit (thanks to @karamanliev), and SSH instances reconnect after the tunnel drops.
- Desktop: session links in chat open in place, and a second click on Restart to Update is ignored (thanks to @slvvko).
- Desktop: on macOS at large interface sizes the title bar clears the window buttons and the sidebar toolbar wraps (thanks to @khafaji-ahmed).
- Mobile: the iOS home screen app has the right height and the message field no longer hides under Safari's bar (thanks to @LordMike).
- Mobile: on Android with Gboard the cursor no longer jumps inside the message (thanks to @frogconn), and sending dictation with the arrow keeps the text you typed first (thanks to @Tobias-Conrad).
- Mobile: the relay connection recovers when you come back to the app (thanks to @chekolyn).
- Chat: /fork starts from the right point (thanks to @DeryFerd), and the last line before a question card no longer stays hidden (thanks to @ouyangjian28).
- Chat: resumed subagents show that they are working (thanks to @rasyidrafi), and a pasted text file opens as text (thanks to @DeryFerd).
- Chat: Ctrl+L adds a selection from outside the chat again (thanks to @IbrahimKhan12), and the @ list no longer offers deleted files (thanks to @Hans2573).
- Chat: a send answered by a login or proxy page fails visibly and keeps your draft (thanks to @IbrahimKhan12).
- Chat: titles in right-to-left languages keep their start visible (thanks to @SMKeramati).
- Sidebar: a subagent waiting for your approval shows its shield on the parent session, on multi-run rows and in Timeline (thanks to @IbrahimKhan12).
- Sidebar: the session menu closes when you switch windows (thanks to @alohaninja).
- Chat: a subagent's permission request or question can be answered in the subagent's own chat.
- Chat: subagent rows in the status panel no longer swap places on every step.
- Header: a new session draft shows its project and branch as the title.
- Goal: a goal no longer stalls on "Evaluating" after its subagents finish (thanks to @guidan-nick).
- Settings: the default model from OpenCode is picked up in both config spellings (thanks to @ameshkov), and a model without effort levels no longer breaks the picker (thanks to @Arthur031221).
- Settings: hidden custom subagents show in Settings (thanks to @IbrahimKhan12), and hidden agents are never picked as the default (thanks to @magicr0d7).
- Settings: the code font from Appearance applies to file previews (thanks to @ss38230119).
- Settings: saving no longer resets permissions on your config folders (thanks to @steffenmaechtel).
- Usage: z.ai explains an expired key or a missing plan, and Zhipu keys set as `{file:...}` or `{env:...}` work (thanks to @ouyangjian28).
- Usage: DeepSeek shows the right balance and currency (thanks to @brushax), and Codex credits show as credits (thanks to @daveotero).
- Agent memory: a memory over the size limit is refused with a clear message (thanks to @bashrusakh).
- Session folders: deleted folders stay deleted across devices (thanks to @ouyangjian28).
- Server: hosts added with a path in their address work (thanks to @abigfatstone), and a failed network check no longer asks for a password (thanks to @theshasha).
- Server: update installs the version it checked (thanks to @SyuTingSong), in-app update works for macOS login services (thanks to @Jorgeruiz97), and startup services run the new version after a pnpm update.
- Server: fewer "socket hang up" errors talking to OpenCode (thanks to @alvins82), and the event stream reconnects with growing pauses (thanks to @herjarsa).
- Server: version checks use your npm registry (thanks to @IbrahimKhan12), and a project path in different letter case no longer duplicates the project (thanks to @jlu-lujing).
- Server: retry waits show correctly (thanks to @yangyaofei), and notifications behind a password show the session title (thanks to @rojosinalma).
- Hosted web: a localhost preview explains that the page runs on the OpenChamber machine (thanks to @yugui923).
- Multi-run works when OpenChamber is opened over plain HTTP on your network (thanks to @manhngodh).
- Docker: voice model downloads work in the Docker image.

### SDK

- Storage: `host.storage` with `{ scope: 'device' }` keeps an extension's preferences per device (thanks to @mattv8).
- Work Status: `setStatusControls` puts up to four buttons and selects in the section header, and `onStatusControl` reports when one is used (thanks to @mattv8).
- Popovers: `openPopover` shows a card outside the extension's frame, anchored to an element, and `mountPopoverAnchor` from `@openchamber/sdk/ui` opens it on hover and from the keyboard (thanks to @mattv8).
- Themes: the ready context carries the app's syntax colors, such as `syntaxKeyword` and `syntaxString` (thanks to @mattv8).

### Misc

- Bundled OpenCode updated to 2.0.22.

## [2.1.0] - 2026-10-01

### New

- **Search across your conversations.** Turn it on in Settings → Chat → Message search, then type in Cmd/Ctrl+P to find a message in any session, or press Cmd/Ctrl+F in a chat to search that conversation. Picking a result opens the message, older history included. The index stays on the machine running OpenChamber, and it can include the agent's reasoning too.
- **Chat: background commands and subagents stay visible while they run.** A command or subagent sent to the background shows as running in its row with a live log, and you can stop it there. Send a running step to the background from the status chip or with Cmd/Ctrl+Shift+B.
- **Files: a much better editor.** Changed lines are marked next to the line numbers, code folds, brackets and quotes close themselves, Alt+click adds a cursor, and Cmd/Ctrl+Shift+O lists the functions, classes and headings in the file. A file opened from the tree stays in a preview tab until you edit it.
- Chat: copy a link to a single message from its action row. Opening the link opens the session on that message.
- Sessions: go back and forward through the sessions you visited with Cmd/Ctrl+[ and Cmd/Ctrl+]. Cycling favourite models moved to Ctrl+Alt+[ and Ctrl+Alt+].
- Sessions: archive the current session with Cmd/Ctrl+K Backspace, and every archive message offers Undo.
- Sidebar: a session shows the PRs linked to it next to its branch's PR, and a session without a PR shows its linked issues and whether they are open or closed. PR tooltips show the PR title.
- Terminal: drag tabs to reorder them and rename them from the tab menu. Closing the last tab closes the terminal.
- Preview: action URLs can use the worktree name, and portless addresses (`*.localhost`) open in the browser panel.
- Chat: a failed reply has Show response details with what the provider answered, and Settings/Providers shows Sign in again for a connection that needs a new sign-in.
- Scheduled tasks: schedule tasks in chats outside a project, and open Scheduled tasks on mobile.
- Chat: shell steps have a Copy output button.
- Sidebar: Shift+click on a worktree's delete button removes a clean worktree and its local branch without the dialog (thanks to @yulia-ivashko).

### Improvements

- Command palette: it opens near the top at a fixed height, groups results under headings, matches words from their start, shows file names with their folder, lists open files first and has a Reload UI command.
- Sessions: a session opens where you left it, and the app reopens the session that was open when you closed it.
- Chat: in the wide layout the conversation uses the full chat width, while the message box keeps its width.
- Chat: icons beside a session show whether it is running, has a background subagent or command, or has unread replies.
- Chat: copying selected text from a reply copies it as markdown.
- Worktrees: a new worktree based on a pushed branch starts from its latest version on the remote. Your local branch stays where it is.
- Browser: tabs restored from the last run load only when you open them, and an agent's screenshot no longer brings the browser panel to the front.
- Chat: more than four changed files under an answer fold into a +N chip (thanks to @yulia-ivashko).
- Chat: very long error messages are collapsed (thanks to @yulia-ivashko).
- Sidebar: a tooltip explains what a PR's color means (thanks to @yulia-ivashko).

### Fixes

- Chat: a turn run by the OpenCode terminal app or `opencode run` no longer shows as stopped while it is still going, and its running tool cards stay as they are (thanks to @yulia-ivashko).
- Work status: pinned messages from far back in a long session show their text, and clicking one opens it.
- Sidebar: a PR merged or closed on GitHub updates in the sidebar, where it stayed orange for hours. A PR waiting only for a review is no longer orange, and badges in Timeline, Recent and In work keep updating while the project is collapsed.
- Git: repositories inside symlinked folders show up in the Git tab's repository picker.
- Chat: very large messages open without freezing the page, and long answers full of code or logs stream without slowing down (thanks to @yulia-ivashko).
- Providers: switching to a worktree keeps plugin models like Claude Code, the agent and the thinking level you picked.
- Routing: thinking levels show their names, and replies routed with a level saved by an older version no longer stop with "variant unavailable" (thanks to @jiz4oh and @yulia-ivashko).
- Routing: typing a new line or "- " in a category description keeps what you typed.
- Dictation: long local dictations no longer time out, and they are split at real pauses so words at the seams come out right (thanks to @Tobias-Conrad and @yulia-ivashko).
- Chat: the row with the time and buttons under a message you just sent shows in full (thanks to @yulia-ivashko).
- Chat: the end of a reply that is still streaming fades out above the message box (thanks to @yulia-ivashko).
- New session: the uncommitted-changes warning opens only on hover. It covered the greeting.
- Model picker: the list stays in place when you star a model (thanks to @yulia-ivashko).
- Mobile (Android): the back button closes the topmost sheet or popup first.
- Browser: dev servers listening on IPv6 localhost load in the browser panel, which waited for them forever.
- Browser: a saved tab for a dev server that no longer runs stops retrying at every launch (thanks to @yulia-ivashko).
- Browser: annotating a page with an open dialog works, with the overlay above the dialog (thanks to @yulia-ivashko).
- Diff: reopening a diff no longer crashes the viewer.
- Enterprise mode: signing in to MCP servers that use OAuth works (thanks to @yulia-ivashko).
- Agents: asking OpenChamber's tool for another project's sessions returns that project's sessions (thanks to @yulia-ivashko).
- Desktop: switching to Local from a remote's login screen opens Local (thanks to @yulia-ivashko).
- Desktop: SSH instances stop reconnecting forever when the remote login shell fails (thanks to @yulia-ivashko).
- Desktop (Linux AppImage): programs started from the terminal or by the agent run normally, without the AppImage's own paths (thanks to @yulia-ivashko).
- Usage: OpenRouter usage uses your configured base URL (thanks to @DeryFerd), and Kimi China plan usage shows up (thanks to @yulia-ivashko).
- Sidebar: sessions in a folder are indented under its header (thanks to @yulia-ivashko).
- Sidebar: the Stats button opens and closes the Stats panel (thanks to @yulia-ivashko).
- Settings/Agents: the Reset button that always failed is gone, and deleted agents leave the list (thanks to @yulia-ivashko).

### Misc

- Bundled OpenCode updated to 2.0.21.

## [2.0.4] - 2026-09-28

### New

- **Enterprise mode for teams.** An administrator turns it on with a policy file on the machine or `OPENCHAMBER_ENTERPRISE_MODE=1` on a server, and conversations stay with the model providers in your OpenCode config: Jev, OpenAI speech, external tunnels, the shared relay and access from other devices are off, providers are managed only in the config, and extensions that can send data out install only from repositories the administrator approved. Settings shows who manages it, and people can't turn it off. [See how to set it up](https://docs.openchamber.dev/security/#enterprise-mode).
- Dutch interface: OpenChamber can be used in Dutch (thanks to @herbkk).
- Files: zoom and pan images. Use the − and + buttons, Ctrl/Cmd + scroll or a pinch, double-click to switch between fit and 1:1, and drag a zoomed image around.
- Goal: Jev can check whether the agent reached your goal. After each turn it decides whether the work is done, whether work is left, or whether the agent is waiting for you. Pick it in Settings → Chat → Goal; the small model checks by default.
- Settings/Providers: Jev can run on your own endpoint. Enter its URL, model and an optional key under Classification providers, or set it for a whole team in the enterprise policy file or with `OPENCHAMBER_JEV_URL`.
- Sidebar: Timeline rows and the mobile session list show a session's goal and its waiting permission or question requests.

### Improvements

- **Excalidraw is now an extension.** Drawing in `.excalidraw` files and Obsidian drawings comes from the Excalidraw extension: opening a drawing without it offers to install it, or add it in one click under Settings/Integrations → OpenChamber extensions. [Read how it works](https://docs.openchamber.dev/integrations/).
- Settings opens right away the first time after the app starts.

### Fixes

- **Settings/Providers: Jev stays off until you pick a classification provider.** Your messages were reaching OpenCode Zen without you choosing it. Off is now its own option and the default.
- Extensions: an extension page can reach the internet only through the addresses you approved when installing it, so it cannot send what it shows anywhere else.
- Git and walkthrough: commit messages, pull request descriptions and diff walkthroughs use the small model you picked or the provider you work with, never another connected provider.
- Chat: comments you add in the message box stay on the message they were sent with. The last comment could drop off the message, also after a reload.
- Agents: OpenChamber's own tools, like creating a session or scheduling a task, stay available to the agent when several large MCP servers are connected.
- Server: opening the app by IP from another device with `--lan` loads the app. It stayed on the loading screen (thanks to @rubn-g).
- Desktop (macOS): commands the agent runs can reach devices on your local network. macOS asks for local network permission once (thanks to @anatox).
- Sidebar: the button on a session row stayed on Delete after you pressed Shift in the terminal or another panel. It archives again.
- Chat: Arabic, Hebrew and Persian text reads right to left in messages and in the message box, with punctuation, lists and quotes on the right side (thanks to @yulia-ivashko).
- Chat: an error in one session stays in that session and no longer appears in every other session you open (thanks to @internetisalie and @yulia-ivashko).
- Sessions: pinned messages and project knowledge are sent to the agent again after a conversation is compacted, and a goal keeps going after a compaction.
- Chat: forking from an answer copies the conversation up to that answer, without a compaction that came later.
- Chat: a collapsed long message has a visible expand button that also works from the keyboard (thanks to @bashrusakh).
- Settings/Agents: OpenCode's own agents appear under Built-in Agents, without rename and delete (thanks to @DeryFerd).
- Desktop: a greeting or banner printed by your shell profile no longer drops one of your environment variables (thanks to @SulimanAbdulrazzaq).
- Diff review: Alt+Up/Down on the first or last file stays in the review and doesn't switch sessions (thanks to @xhang1108).
- Mobile: the Comment button in the Markdown preview sits at the bottom of the screen, clear of Android's copy and paste bar (thanks to @yulia-ivashko).
- Worktrees: a long error in the New Worktree dialog wraps, so you can read the whole path (thanks to @yulia-ivashko).
- Git: only the base branch picker itself opens it when you create a pull request, clicks beside it do nothing (thanks to @ss38230119).
- Files: README files show their HTML blocks and badges in the Markdown preview.
- Chat: the text you type in the comment box for a selection is sharp on non-retina screens.
- Chat: grey bands no longer flicker above the message box, the queue and the agent status pill.

### SDK

- Extension pages can no longer reach the network on their own. Ship fonts and images inside your package, use `request` for your integration's API, or list up to 8 https addresses in `contributes.origins`; the user approves them, and they open `fetch`, images, fonts, styles and media, never scripts.
- File editors: declare `contributes.fileEditors` with file-name patterns and Files opens matching files in your page, while OpenChamber keeps saving, autosave and Cmd/Ctrl+S. Use `onFileOpen`, `onFileSnapshot` and `onFileSaved`; set `"content": "binary"` to get and return bytes for formats like spreadsheets or images.
- Enterprise mode: an extension with `origins`, an `integration` or a `service` installs only from a repository the administrator listed. Build it from a local folder on a machine where `allowLocalExtensions` is on.

## [2.0.3] - 2026-09-28

### New

- **Sessions: an In work section keeps the sessions where you're changing something.** Jev puts a session there when you start real work, a grey check shows when the work looks finished, and the session stays until you mark it done. [Read how it works](https://docs.openchamber.dev/sessions-in-work/).
- **Permissions: every session has a mode: ask, safety net or accept all.** The shield in the composer switches it, and Settings → Sessions sets the default for new sessions. With the safety net, Jev decides what may run without asking you. [Read how it works](https://docs.openchamber.dev/permissions/).
- Settings/Providers: providers are a card grid, and one provider can hold several accounts that you switch, rename or remove.
- Settings: MCP servers and plugins are cards that show their status at a glance, and the agents, commands and skills lists have search.
- Files: `.excalidraw` files and Obsidian drawings open as a canvas you can draw on, in your theme's colors (thanks to @mmospanenko).
- Stats: the Stats page shows how your tokens split between input, output and cache, efficiency numbers, a model comparison, and tool calls on request (thanks to @NemeZZiZZ).
- Mobile: the sessions drawer has an optional Recent section, sessions can be pinned, and the swipe menu can copy a session's ID (thanks to @claymor333).
- Jev: it can run through your OpenRouter or Vercel AI Gateway account.
- Settings/Integrations: the Claude Code card is back.
- Sidebar: Timeline rows show the logo of the session's model provider.

### Improvements

- **Multi-run: run one prompt on several models right from the composer.** Pick "Run on several models" in the model picker, choose the models and send; the run is one row in the sidebar and opens an overview where you compare answers, keep one or combine them.
- Startup: only the project you open starts its MCP servers, so launching with many projects no longer spawns dozens of processes.

### Fixes

- Windows: the app no longer hangs at startup when the PowerShell profile sits in a OneDrive folder (thanks to @thewerthon).
- Desktop: an open session no longer reconnects every 15–20 seconds with OpenCode 2 (thanks to @JarvisMaxDev).
- Settings/Providers: custom providers with an API key save again.
- OpenCode: the app connects when you set your own `OPENCODE_PASSWORD`.
- Models: the model picker scrolls through providers with 40 or more models to the last one.
- Models: favorite Fast models show up in Favorites, also in an agent's settings.
- Opening a tooltip or menu no longer makes the whole app stutter.
- Chat: commands that run as a subagent show a running card and then their result.
- Chat: subagent answers show formatted text, and parallel calls of the same subagent show their progress.
- Chat: a shell command killed by a signal shows as failed.
- Chat: a message with only a linked GitHub or Linear issue can be sent (thanks to @hiro-nikaitou).
- Sessions: a session deleted outside the app closes, and messages no longer fail with "Session not found" (thanks to @hiro-nikaitou).
- Sessions: an archived chat can be restored from the header menu (thanks to @kjhq).
- Worktrees: removing a worktree on Windows finishes, even when a session was still using its folder (thanks to @bashrusakh).
- Worktrees: a new worktree stays selected while it's being created (thanks to @hiro-nikaitou).
- Worktrees: a deleted worktree disappears from Manage worktrees right away (thanks to @aiiibolo).
- Sidebar: worktrees show up after switching to a remote instance.
- Sidebar: project icons are found on Windows (thanks to @hiro-nikaitou).
- Mobile: the download button and file links in chat work in the Android app.
- Mobile: after choosing how to paste a long text, the cursor stays in the message box (thanks to @aiiibolo).
- Extensions: panels no longer flash white in a dark theme.
- Extensions: installing an extension from git works on Git for Windows set up for OpenSSL.
- Settings/Plugins: plugins from a private npm registry no longer show as not found (thanks to @Ex0ry).
- GitHub: pull request search shows an error when GitHub fails to answer (thanks to @aiiibolo).
- Browser: a local page that isn't running stops reloading after a short while (thanks to @aiiibolo).
- Usage: the Zhipu Coding Plan card shows its limits again (thanks to @CMBill).
- CLI: `openchamber tunnel start` gives the instance it starts a UI password, so the tunnel comes up.
- SSH: managed remote hosts find `opencode` installed through nvm (thanks to @CMBill).

### Misc

- Bundled OpenCode updated to 2.0.18.

## [2.0.2] - 2026-09-26

### Improvements

- **Chat: compaction and shell commands read like the rest of the turn.** Compaction is one collapsible row with the summary inside, and shell runs look like any other tool row.
- Sidebar: a project whose folder is missing is marked, so you can see why it won't open.
- Settings: Claude Code can be the small model for titles and commit messages.
- Models: the model picker stays fast with long provider lists.
- Models: context limits in model details match what OpenCode really uses.
- Chat: the retry countdown shows again while OpenCode waits to retry a request.
- Chat: the session goal strip sits on glass over the conversation.

### Fixes

- Startup: the app opens even when the last project's folder was deleted or moved.
- Chat: answers typed into a question form survive switching to another session and back.
- Agents: agents added by plugins show up in the composer without a reload (thanks to @hiro-nikaitou).
- Chat: reverting to a message or forking brings its attached context along (thanks to @hiro-nikaitou).
- Settings: edits to AGENTS.md made in another editor show up, and saving no longer overwrites them.
- Config: a global `opencode.jsonc` is picked up.
- Worktrees: the provider and agent lists in a worktree session match that worktree's config.
- Sessions: an archived session no longer shows up as still replying (thanks to @aiiibolo).
- Models: a Fast model variant is picked correctly (thanks to @hiro-nikaitou).
- Small model: background titles and commit messages keep working while plugins are still loading after startup.
- Chat: long identifiers in Markdown tables stay on one line when there is room and wrap when there isn't (thanks to @aiiibolo).
- Chat: a dollar sign in regular text no longer turns the rest of the line into math (thanks to @hiro-nikaitou).
- Chat: context chip preview actions stay inside the chat area (thanks to @aiiibolo).
- Chat: the actions for a reverted message stay visible on narrow screens.
- Chat: the stray scrollbar next to the send button is gone.
- Mobile: the trust dialog shows above the worktree sheet (thanks to @ChangeHow).
- Mobile: browser control works over the private relay (thanks to @aiiibolo).
- Mobile: sending over the private relay no longer fails on a slow connection.
- SSH: managed remote hosts find npm installed through nvm.

## [2.0.1] - 2026-09-24

### New

- **Diff: file tree mode.** A toolbar toggle turns the diff view into a file tree with one file open at a time, which makes large change sets easy to walk through. Alt+Up/Down moves between files.
- **Chat: comments stay on the reply.** Text you quote into a comment stays highlighted in the reply; hover or tap it to edit or remove the comment, and the quote chip scrolls back to it.
- **Chat: `/fork` with a message.** Type `/fork your message` to branch the session from its last finished reply and send the message into the new session right away. A reply that is still running keeps going in the original.
- Settings/About: the phone app shows About again, with separate buttons to update OpenChamber on the computer it's connected to and to update OpenCode. When the server can't update itself, About shows the command to run.
- Settings/Sessions: a new switch keeps an idle session's prompt cache warm with small background requests, so coming back to it later costs less.
- Mobile: the Files browser has an upload button that puts files into the folder you're looking at.
- Sidebar: sessions where the agent left something for you to pick up show a small next-step icon; hover it to read the suggested next step.
- Settings/OpenCode: a Restart OpenCode button, also in the command palette, for when a plugin or config change needs a restart.
- Sidebar: a Sort worktrees choice (Manual, Recent activity, A to Z). Manual is the default, so worktrees no longer jump around while sessions run.
- Notifications: OpenCode plugins and agents can send you an OpenChamber notification, for example when a long task is done.

### Improvements

- Git: the changes tree reads like a real tree, with collapsible folders, indent guides and file names only.
- Chat: the selection menu (Comment, By the way, Add to notes) follows the selected text while you scroll.
- Browser: agent browser actions go to the tab they were meant for and no longer replace the page you're looking at.
- Chat: long code blocks stay smooth while they stream, with far less CPU spent redrawing them (thanks to @deatheros).
- Chat: a fork shows up right away on your other open devices.
- Settings/Agents: agents that come from OpenCode or a plugin show their description and prompt as grey hints on the edit page.
- Models: the model info panel and the capability icons in Settings/Providers now show for models from custom providers.
- Chat: forks keep the session's goal, paused, so you decide whether the fork should pursue it too.
- Agents: pickers show an agent's display name.
- Startup: when OpenChamber can't finish starting, the screen says what failed and shows the error.
- Chat: the "did not start a reply" card has a Show OpenCode status button that works on every device.
- Settings/MCP: Code Mode has a Default choice that lets OpenCode decide per server.

### Fixes

- **Skills:** starting a message with `/skill-name` runs the skill again, no more "Command not found" error (thanks to @XiaChuerwu).
- **Skills:** Settings/Skills lists every skill OpenCode has, including skills in symlinked folders and Windows junctions, and built-in skills stay read-only (thanks to @aiiibolo and @hiro-nikaitou).
- Settings/Web search: picking a provider saves again.
- Chat: subagent rows show live activity again when you open or reload a session mid-run.
- Chat: the suggested next message shows up again after a reply.
- Startup: a project with a broken OpenCode config no longer blocks the app; a notice shows the file and the error, and other projects keep working.
- Chat: `@name` handles and emails in a message no longer turn into missing file attachments that failed the whole message (thanks to @hdp01).
- Chat: the "OpenCode did not start a reply" card no longer sticks on web and remote connections when the reply did arrive.
- Chat: "By the way" works on Windows, where the panel used to close without starting.
- iOS/Android: selecting lines to comment on in Files no longer hides the comment bar under the system copy/paste menu or the keyboard.
- Settings/Providers: editing a custom provider keeps its protocol, its API key variable and its reasoning levels as you configured them.
- Settings/About: after updating OpenCode and reloading, About shows the new version without reopening the page.
- Startup: connecting to an OpenCode 1.x server shows a clear "update OpenCode to 2.x" screen.
- Mobile: switching projects resets the Files browser to the new project (thanks to @ChangeHow).
- Chat: file mentions with spaces in the path attach the whole file.
- Chat: clicking a file link in a reply opens the file, no stray window or theme change (thanks to @aiiibolo).
- Browser: agents stop trying OpenCode's own browser tools, which never worked in OpenChamber, and use the built-in browser.
- Providers: GitHub Copilot and other known providers show their own logo (thanks to @aiiibolo).
- Usage: Kimi usage shows for the Kimi Code plan login (thanks to @bradywatkinson).
- Git: the branch walkthrough compares against the right base for branches checked out from a remote.
- Sessions: sessions you deleted no longer come back after a restart.
- Windows: ARM64 machines get the native OpenCode build and can update OpenCode again.

### SDK

- Status sections: use `contributes.statusSection` to add a section to the Work Status panel, sized with `host.setHeight`.
- Surfaces: input batches now carry `x-surface-viewer` and `x-surface-frame-seq`, so a service knows which viewer and frame an input came from, and docked pages can resize.

### Misc

- Bundled OpenCode updated to 2.0.16.

## [2.0.0] - 2026-09-23

### New

- **OpenCode 2:** OpenChamber now runs on OpenCode 2. Skills, agents, commands, MCP servers, plugins and settings apply the moment you save them, even in a session that is already running, with no OpenCode restart. [Read the story on our blog](https://openchamber.dev/blog/opencode-v2/).
- **Code Mode:** the agent can call your MCP tools and the tools your plugins add from one short script, so a multi-step lookup takes one step and far less context. The chat shows a Script row with every call it made, and you can turn it off per MCP server in Settings.
- **Stats:** a bar-chart button at the bottom of the sidebar opens your usage over time: sessions, prompts, tokens, cost, active days, daily activity and a breakdown by model, for any range and project.
- Web search: results show as cards with the site, title, date and snippet, the first-use provider question has its own card, and Settings has a Web search page for the provider and its keys.
- Settings/MCP: sign in to remote MCP servers that use OAuth, see why a server asks for authorization, and choose its protocol version and OAuth metadata URL.
- Settings/Plugins: each plugin shows whether OpenCode actually loaded it, with the error when it didn't, and plugins without a pinned version can be updated.
- Settings/Providers: custom provider models can list reasoning levels, which you then pick in the model selector.
- Settings/Providers: OpenCode Go can be connected by signing in to the OpenCode Console.
- Chat: fork a session from an agent answer, or start a new session or multi-run from it.
- Sidebar: a Timeline view lists recent sessions from every project in one chronological list. Switch between Grouped and Timeline in the display menu at the top of the sidebar.
- Extensions as the agent's browser: an installed extension can stand in for the agent's browser, with a Browser provider dropdown in Settings and a live picture in the rail that you can click to take over and hand back to the agent.
- File previews: play audio and video, browse CSV tables, inspect fonts, and view diagrams directly in the files panel.
- Files: upload files from a folder's menu or the file tree toolbar, including photos and files from your phone.
- Files: the agent can open a generated file in the app for you to inspect.
- Sidebar: an empty project group has a button to start a session in it.
- Themes: new built-in Cursor and Osaka Jade Refined palettes.

### Improvements

- Chat: writing `/skill` anywhere in a message loads that skill with the message every time, including when you steer a running turn.
- Chat: permission requests say in plain words what the agent wants to do and where, and "Always" names exactly what it will allow.
- Chat: permission requests and forms appear above the message box, and forms walk through their questions one step at a time.
- Memory: agents save what they learn without being asked to "remember", memory reaches review, multi-run and scheduled sessions, and agents stop re-reading the same entries every turn.
- Chat: the model name and context meter are right from the start of a turn.
- Settings: the theme picker is searchable, and settings dropdowns share one width and cut long values cleanly.
- Themes: softer text and borders in the built-in dark themes.
- Mobile: selected-text comments use the composer, with a quote preview and attachment controls; rejected comments keep their draft (thanks to @ChangeHow).
- Sessions: optional animated activity indicators show running sessions across lists, Timeline, tabs, and switchers (thanks to @mattv8).
- Sessions: the session list opens faster and scrolls smoothly through long lists.
- Sessions: idle chats and the work status panel use less memory.
- Reviews: new review sessions inherit the current session's permission auto-accept setting.
- Desktop: the app opens faster, the window shows up right away.
- Mobile: start a new chat directly from the Chats section of the session list.
- Mobile: opening the branch picker keeps the keyboard closed until you search.

### Fixes

- Sessions: a session whose subagents are still working stays marked as running, and the ready notification, queued messages and auto-review wait for them.
- Sessions: archiving or restoring a session keeps its title.
- Sidebar: renaming a session or updating its notes no longer moves it to the top of the list.
- Chat: the subagent link on a task card works as soon as the subagent starts.
- Chat: Git status and diffs refresh after agent edits, shell commands and failed patches.
- Chat: edit and patch rows show their added and removed line counts again.
- Settings/Agents: editing the built-in build or plan agent no longer turns it into a subagent that disappears from the picker.
- Web: a public tunnel won't start until a UI password is set.
- Startup: with OpenCode 1.x installed, the app shows a screen to update to OpenCode 2, with one-click install on macOS, Linux and Windows.
- Desktop: you can switch instances from the startup recovery screen, and dialogs respond to clicks near the window's title bar.
- Sessions: the sidebar lists recover after a failed first load.
- Windows: session lists page correctly beyond the first page (thanks to @XiaChuerwu).
- Sidebar: Recent rows in a worktree show the branch and pull request in their tooltip (thanks to @bashrusakh).
- Chat: an agent no longer refuses to send a prompt or remember something you explicitly asked for.
- Chat: agent browser tabs open in the background without taking over the side panel.
- Mobile: Enter adds a new line; buttons and external-keyboard Ctrl/Cmd+Enter send the message (thanks to @ChangeHow).
- Mobile: selecting chat text no longer opens the sessions or workspace drawer by accident (thanks to @ChangeHow).
- Web: switching sessions with two browser tabs open no longer stalls when live updates fall back to HTTP streaming (thanks to @TheUnlimited64).
- Sessions: renaming, sharing, and archiving worktree sessions use the correct folder, and failed actions show the reason.
- Sessions: restored sessions from deleted worktrees remain visible in their project and move to the top after restoration (thanks to @mattv8).
- Dictation: long recovered transcripts scroll within the composer, keeping Retry, Discard, and Insert visible (thanks to @karimodm and @Tobias-Conrad).
- Mobile: the searchable Settings project picker keeps every project reachable, even in long lists (thanks to @tomzx).
- Git: collapsed unchanged lines expand in pull request comparisons, including files from forks.
- Git: reusing a branch name no longer shows an unrelated old pull request as merged.
- Small Model: ChatGPT sign-in resolves the available Codex Luna model for background tasks.
- Files: previews of files outside the open folder load in browser and remote sessions.
- Files: relative images and links work in Markdown previews, and heading links scroll within the document.
- Chat: an explicit Steer stays a steer after dismissing blockers (thanks to @JustinKeltner).
- Chat: approval cards show file changes that were missing from the preview.
- Chat: comment quote previews fill the available width, and comment highlighting is translucent again.
- Chat: message image export works when a message links to an external page (thanks to @ChangeHow).
- Chat: the timeline popup scrollbar stays clickable while messages load.
- Mobile: Settings help icons respond to taps.
- Mobile: session rows keep their order and branch labels while the sessions drawer closes.
- Startup: when OpenCode fails to start, the app shows what went wrong.
- Desktop: pairing import failures say what actually went wrong, and SSH forms keep focus after confirmations.
- Server: shutting down stops extension services cleanly (thanks to @ICEY16360).

### SDK

- Services can declare `service.provides: ["browser"]` to answer the agent's browser actions and `service.surface: true` to show a live picture users can take over and hand back.

### Misc

- Requires OpenCode 2.0.15 or newer; the desktop app bundles it. Sessions from OpenCode 1.x carry over.
- OpenCode 2 reads project instructions from `AGENTS.md` and no longer loads `CLAUDE.md`.
- Settings/Behavior: the system prompt optimization option is removed, because OpenCode 2 has no way for a plugin to shorten the system prompt.

## [1.24.2] - 2026-09-18

### New

- Sessions: collapsed folders and groups show when an agent is waiting for permission or an answer.

### Improvements

- Diff: click a collapsed section to load and reveal surrounding lines for that file, with a loading indicator while you wait.
- Interface: widen the side panel to use more of a large screen while keeping the chat visible.

### Fixes

- **Startup:** opening the app no longer starts MCP servers and background work for every saved project and worktree, preventing runaway memory use (thanks to @knorby).
- **Desktop/SSH:** reconnecting reuses the running remote server, preventing duplicate servers from piling up and exhausting memory (thanks to @yulia-ivashko).
- Chat: malformed Markdown stays readable as plain text without crashing the chat.
- Chat: switching agents respects each agent's pinned model and thinking level (thanks to @maxiedaniels).
- Chat: context usage reflects the model that wrote the latest answer.
- Chat: fixes empty replies and provider errors with OpenChamber tools on affected OpenAI-compatible services (thanks to @mobileka).
- Chat: queued messages resume after a server restart even if the previous reply was interrupted (thanks to @JustinKeltner).
- Chat: session titles and summaries work again with GLM on OpenCode Go, Groq, and other affected providers (thanks to @yulia-ivashko).
- Sessions: Rename closes the session menu and opens the name field again (thanks to @karimodm).
- Chats: sessions stay visible when macOS reports different capitalization for the same home folder (thanks to @yulia-ivashko).
- Dictation: switching sessions during transcription keeps the text as a draft in the original session (thanks to @karimodm).
- Multi-run: Run fusion works with OpenRouter models and renamed sessions, and separate launches keep their own groups (thanks to @yulia-ivashko).
- Git: stalled Git commands no longer leave the changes panel stuck or lingering Git processes on Windows.
- Git: repositories rooted at your home folder or drive root are ignored, preventing accidental whole-disk scans.
- Git: staging and unstaging preserve the file's added and removed line counts (thanks to @Naputt1).
- Diff: open file diffs refresh after agent edits even when the added and removed line counts stay the same.
- Worktrees: Enter creates a worktree once from the branch or directory field; confirming text with an input method doesn't create it early.
- Mobile/iOS: the keyboard, message box, and chat move together when opening or closing the keyboard, removing sudden jumps.
- Mobile: resizing across phone and tablet layouts preserves the open file and unsaved edits (thanks to @yulia-ivashko).
- Desktop/Windows and Linux: installing an update no longer exits early and reopens the old version (thanks to @yulia-ivashko).
- Terminal: programs on macOS and Linux get time to finish when the server shuts down or the desktop app quits, restarts, or updates (thanks to @yulia-ivashko).
- Desktop: terminals connect to password-protected remote servers when the connection uses custom headers (thanks to @yulia-ivashko).
- Server: agent controls for sessions, the browser, and memory work when the server listens on a specific IP address (thanks to @yulia-ivashko).
- Docker: fixes startup permission errors and rebuild failures involving built-in extensions (thanks to @yulia-ivashko).
- Chat: math formulas use the correct KaTeX fonts (thanks to @Dawnfz-Lenfeng).
- Themes: Catppuccin dark and light consistently use the Mocha and Latte palettes (thanks to @gbPagano).

### Misc

- Installation: npm installs no longer show dependency compatibility and deprecated-package warnings.

## [1.24.1] - 2026-09-18

### New

- Chat: attach files and images to `/btw` messages through the file picker, paste, or drag and drop.
- Mini Chat: use installed extensions from a message's action menu.

### Improvements

- **Sessions:** large session lists open faster and use less memory, with smoother scrolling across projects (thanks to @deatheros).
- **Chat:** lower CPU use while the agent thinks or writes a response (thanks to @deatheros).
- Interface: clearer checkbox and radio outlines, brighter secondary text, and larger labels make controls easier to read.
- Interface: lighter text rendering on macOS.

### Fixes

- Web: instances on different ports stay signed in independently. Existing browser sessions on an explicit port need one fresh sign-in after upgrading (thanks to @jlu-lujing).
- Chat: sending a message no longer briefly flashes "OpenCode did not start a reply".
- Chat: the queue panel starts expanded, remembers your choice across sessions, and leaves the last messages readable above the queue and `/btw` panels.
- Chat: inline `$...$` formulas render correctly, and display formulas with apostrophes or ampersands no longer appear as red errors (thanks to @Dawnfz-Lenfeng).
- Chat: reconnecting mid-response no longer drops part of the streamed text (thanks to @deatheros).
- Git: Commit & Push and Sync publish new branches to the configured push remote and confirm success only when something was pushed (thanks to @IbrahimKhan12).
- Git: staged and unstaged rows show their own added and removed line counts for partially staged files (thanks to @Naputt1).
- Git: large repositories no longer spawn dozens of git processes, and very large untracked folders appear as one folder entry.
- Settings/Usage: Gemini 3.x models such as Gemini 3.1 Pro are included in the initial model selection (thanks to @DeryFerd).
- Mini Chat: the dictation keyboard shortcut now starts voice input.
- Extensions: clicking an option in an extension's dropdown or menu now applies the selection reliably.
- Desktop/SSH: remote setup finds Bun-installed programs in custom cache locations, fixing "installed but no openchamber binary could be found" (thanks to @hdp01).
- Desktop/Linux: the AppImage shows the OpenChamber icon in GNOME's launcher (thanks to @bashrusakh).
- Installation: fresh npm installs include the dependencies needed to start the server (thanks to @presswizards).

### SDK

- Actions: use `mode: "background"` and `host.onAction` to handle message and session actions without opening a panel.
- Extensions: declare `background.entry` to run actions and slash commands on demand. A visible panel and sidebar icon are optional.
- Notifications: `host.toast` now supports `copy`, `dismiss`, and `persistent` options for Copy and OK buttons and notifications that stay until dismissed.

## [1.24.0] - 2026-09-17

### New

- **Extensions:** Add third-party tools to web and desktop, with their own panels, pages, and chat actions. Get started with [using extensions](https://docs.openchamber.dev/extensions/) or [building your own](https://docs.openchamber.dev/sdk/). A catalog of our own and community-made extensions is coming soon to the OpenChamber website (thanks to @AlexKutas).
- **Themes:** Browse VS Code themes from Open VSX or import a theme file in Settings. Choose individual color variants and remove imported themes from the theme picker.
- Projects: Choose a default agent for new chats in each project, including chats in its worktrees (thanks to @MltStephane).
- Files: Keep the file tree open while the editor is closed, so you can browse your project alongside the chat (thanks to @cmdaltctr).

### Improvements

- Desktop: The app window opens much faster.
- Sessions: Sticky sidebar headers now fade smoothly between sections as you scroll, keeping the current section's name and actions within reach.
- Themes: Menu text and selected items are easier to read, and code block backgrounds blend better with the rest of the app.
- Chat: Agent labels and icons use more distinct colors from your theme, making agents easier to tell apart.
- Appearance: The loading screen fades into the app without the logo changing colors between loading steps.

### Fixes

- Chat: Switching chats or starting a new one no longer loses your draft attachments or moves them to another chat.
- Chat: Your chosen model no longer resets while models are loading. Thinking levels, including Default, are remembered after a reload.
- Chat: Fixed growing memory use when switching between conversations.
- Chat: Completed subagent results display formatted Markdown again (thanks to @bashrusakh).
- Chat: The selection menu opens above or below the text you select, keeping it accessible for copying (thanks to @yulia-ivashko).
- Context: Fixed incorrect percentages after compaction. The counter shows a dash until the next response reports usage (thanks to @yulia-ivashko).
- Git: Fixed blank diffs for submodules and repeated errors for nested repositories. Changes now shows submodule status and identifies separate repositories (thanks to @yulia-ivashko).
- Settings/Behavior: Instructions edited outside the app appear when you reopen settings, including when the file was cleared (thanks to @bashrusakh).
- Desktop: Fixed background OpenCode and tool processes left behind after quitting the app, restarting OpenCode, or a failed start.
- Files: Fixed file searches getting stuck in some repositories.
- Files: Escape closes an open menu while keeping the file panel open.
- macOS: The Dock's unread badge keeps updating when the menu bar icon is disabled.
- Mobile: Theme import fits above the keyboard, and long theme lists stay clear of the status bar and home indicator.

### Misc

- Usage: Removed Crof usage tracking after the service shut down (thanks to @kydorn).
- Tooling: Updated Bun to 1.4.2 for local development, CI, and Docker images (thanks to @osztenkurden).

## [1.23.2] - 2026-09-14

### New

- Chat: Reorder sections in the work status panel. Your preferred order is saved across devices.

### Improvements

- **Performance:** The app becomes ready to use sooner, with faster session lists across projects and worktrees and less background work competing with opening a chat.
- Sessions: Press Enter to search in the sidebar, archive, and mobile session list. Typing stays responsive in large lists, and clearing the field resets results immediately.

### Fixes

- **Sessions:** Archiving or deleting a parent in Mobile, Recent, or Chats includes nested subagents, including those below an archived subagent (thanks to @yulia-ivashko and @alexandrereyes).
- Sessions: Archived subagents stay out of the active list when an older refresh finishes (thanks to @yulia-ivashko and @alexandrereyes).
- Sessions: Empty worktrees stop showing a loading spinner once their session list has loaded.
- Sessions: Show more in Chats reveals the next batch and follows the same display limit as project sessions.
- Projects: Renaming keeps every typed letter and preserves the project's default model and thinking setting (thanks to @yulia-ivashko).
- Windows: Updating the web app installs the new version and brings the server back online (thanks to @yulia-ivashko).
- Editor: Escape returns Vim to Normal mode while keeping the file editor open (thanks to @yulia-ivashko).
- Git: The repository picker appears again for projects containing nested repositories.
- Usage: Quotas load on startup when opening the web app through its server or running the desktop development app.
- Settings/Usage: Each provider shows only its own errors, and balance-only cards no longer show an empty usage bar (thanks to @yulia-ivashko).
- Chat: Turn stats hide implausible token speeds caused by unreliable timing measurements (thanks to @yulia-ivashko).
- Chat: Text and buttons from the message box no longer show through the dictation overlay.

## [1.23.1] - 2026-09-11

### New

- **Diff review:** Review the changes in a published pull request directly in Changes, on desktop and mobile.
- Sessions: Ask AI to rename a session based on its recent conversation from the session menu or mobile actions.
- Settings/Sessions: Limit retention cleanup to archived sessions, with the retention period starting when each session was archived.
- Chat: Paste or drop non-image files into a message, with file references added to the draft automatically.

### Improvements

- **Chat:** Visual refinements across the message box, attachments, menus, and panels give the conversation more room and a more consistent look on desktop and mobile.
- Chat: Attachments and linked issues sit inside the message box, with model and agent controls grouped together on mobile. Queued messages start collapsed.
- Chat: Recaps retain the substance of recent work after short closing exchanges, and follow-up suggestions can stay quiet when there's nothing useful to add.
- Sessions: Markdown exports include attached quotes and comments with their source.
- App: Hidden Files, Changes, terminal, and walkthrough panels pause background work while you're using another panel.
- Chat: Inline code colors follow the selected theme.
- Mobile: A dot on the workspace button marks uncommitted changes.
- Chat: Removed the extra changed-files dropdown under answers in non-Git folders.

### Fixes

- Sessions: Default model, agent, and thinking choices survive restarts and instance switches, with faster loading in the model and agent pickers (thanks to @alvins82).
- Chat: Model favorites save from the first change, including when you reload immediately (thanks to @alvins82).
- Chat: Reading older messages keeps your place as earlier history loads, and a growing message box keeps the latest message in view.
- Chat: Reasoning and shell output keep scrolling with incoming text until you scroll up yourself.
- Chat: File lists under answers use the turn's direct edits, reducing unrelated files from other sessions. Long lists collapse after four files (thanks to @yulia-ivashko).
- Chat: Queued messages containing only quotes or comments show a preview of their attached context.
- Chat: Slash commands stay available when switching projects.
- Chat: Session recaps disappear without making the conversation jump when you send a message.
- Files: Large text files can be edited and saved in full without cutting off their contents or changing line endings.
- Sessions: Retention cleanup protects child sessions that should be kept and avoids false failures when deleting session families.
- Sessions: Pressing Enter saves a renamed session.
- Worktrees: New sessions pick up the project's settings after checkout, fixing missing configuration in freshly created worktrees.
- Worktrees: Worktrees added or removed in another window, by an agent, or from a terminal appear in the sidebar on the next Git refresh (thanks to @yulia-ivashko).
- Projects: Deeply nested projects can save settings, notes, plans, and memory without file-name errors (thanks to @yulia-ivashko).
- Scheduled tasks: A project that fails to load no longer stops tasks in other projects from starting (thanks to @yulia-ivashko).
- Scheduled tasks: Run now works for paused tasks while their schedule stays paused.
- Terminal: Right-click opens Copy and Paste actions again.
- Terminal: On macOS, Option+Left/Right moves by word and Option+Backspace deletes the previous word at shell prompts.
- Terminal: Attaching selected output to chat puts the cursor in the message box.
- Shortcuts: Cmd/Ctrl number shortcuts for sessions and panels work while typing in chat.
- Desktop: After an AppImage update, OpenCode starts from the current app bundle, fixing stale paths and incorrect upgrade offers (thanks to @yulia-ivashko).
- Sessions: Long tab titles fade before the buttons when you hover over a tab.

### Misc

- MCP: Removed OpenChamber's automatic reconnects, which could repeatedly start failed local servers. Failed connections now need manual reconnection.
- Desktop: Updated Electron to 43.7.0.

## [1.23.0] - 2026-09-09

### New

- **Git:** Stage, unstage, or discard individual blocks of changes with controls beside each block in the web and desktop Changes view (thanks to @LABCAT).
- **Turn stats:** The work status panel now shows response speed, model and tool time, tokens, and reported cost after a turn finishes. It's enabled by default (thanks to @alvins82).
- **Projects:** Move project actions, worktree setup commands, and draft starters into the repository for teammates to use. Repository commands ask for trust before running, and ask again when they change.
- Plans: Move plans into the repository, or point the Plans tab at an existing folder of Markdown files in your project.
- Git: Choose a recent commit to review in Changes or Walkthrough, with the same selection shared between both panels.
- Mobile: Compare branches and review individual commits from the Changes panel (thanks to @gaojunran).
- Mobile: Manage snippets, agents, commands, plugins, and skills from Settings on your phone.
- Mobile: Start a session in a project's root folder with the + beside its name in the sessions drawer.
- Sessions: Search projects by name or path in the new-session project picker on web and desktop (thanks to @maximtop).
- Sessions: Paste a full session ID into sidebar or archive search to find an exact match on web and desktop (thanks to @yulia-ivashko).
- Chat: Open and close collapsible Markdown sections in replies, including while the answer is still arriving.
- Usage: ClinePass shows five-hour, weekly, and monthly limits in Usage settings, with an option to show them in work status (thanks to @NemeZZiZZ).
- Usage: Charm Hyper now shows your remaining Hypercredits and their dollar value (thanks to @airtaxi).
- Settings: "Always show scrollbars" keeps scrollbars visible on this device when you move the pointer away.

### Improvements

- Chat: Completed live Activity can collapse into a summary of tools used and files changed, keeping the final answer visible. It follows your Activity Default setting.
- Chat: `/btw` now opens a separate composer with its own draft, model, and effort. Select message text and choose "By the way…" to ask about it, or use `/btw <question>` to send immediately (thanks to @ChangeHow).
- Files: Returning to a file restores your place in its code or Markdown preview, including the cursor position in the editor.
- Settings: Theme, fonts, and chat layout can differ between web, desktop, mobile, and VS Code. Panel sizes and other device choices stay on the device.
- Desktop: Zoom controls act on the focused browser, terminal, or file editor, and adjust interface scale when you're in chat or Mini Chat (thanks to @khafaji-ahmed).
- Mobile: Back steps through Settings from an item to its list, then to the settings menu.
- Mobile: Choose project sorting from the sessions drawer header. The drawer follows the same project order as desktop.
- Mobile: Close either drawer with the reverse edge swipe. Swipe session, project, and worktree rows right to reveal their actions.
- Comments: Enter attaches a code comment on desktop; Shift+Enter adds a newline.
- Terminal: Text renders consistently across tabs, borders and block graphics join cleanly, and touch users get a copy button beside the tabs.
- Chat: Ctrl+N/P navigation works across model lists, menus, and autocomplete. Reopening the model picker brings the selected model into view (thanks to @ChangeHow).
- Settings/Chat: Send-shortcut choices and large-text paste behavior have clearer descriptions (thanks to @ChangeHow).
- Chat: Tighter text and Activity spacing, stronger headings, and a softer divider make final answers easier to read. Message action buttons are smaller, with touch actions grouped in a menu.
- Chat: Selected text uses the same visible highlight in messages, file previews, and comments across themes.

### Fixes

- Chat: Queued messages already sent by the server disappear from the queue after reconnecting (thanks to @IbrahimKhan12).
- Sessions: Creating a session or opening a worktree session no longer shows a false history-loading error.
- Remote access: Large streamed replies no longer hold up other requests on slow tunnel connections, and broken connections stop leaving new requests hanging.
- Chat: Forking a user message restores its text and attachments in the new composer's draft and preserves the source draft (thanks to @karimodm).
- Chat: Interrupted tools stop showing an endless running timer after a reload (thanks to @alvins82).
- Chat: Attached images no longer appear twice just after sending.
- Chat: Opening panels or resizing the window keeps you at the end when following the latest reply. Sending or collapsing Activity no longer leaves a large blank area below it.
- Chat: Message details fit narrow columns without leaving gaps, keeping the model name readable as less important details disappear.
- Chat: Streaming Thinking stays inside its scroll box. Scrolling or dragging upward pauses its automatic scrolling so you can read earlier reasoning (thanks to @alvins82).
- Chat: Enter adds a newline in the expanded composer; Ctrl/Cmd+Enter sends. Keyboard selection of a project or worktree returns focus to the input (thanks to @ChangeHow).
- Chat: Narrow Markdown tables fit their columns, removing the empty bordered space on the right (thanks to @ChangeHow).
- Sessions: Opening or restoring a session whose worktree was deleted leaves moving it to another directory up to you.
- Mobile: The uncommitted-changes warning no longer flashes over the chat when starting a session.
- Mobile/Android: Settings, drawers, and chat controls stay clear of the system navigation bar.
- Terminal: Switching projects or tabs keeps each terminal's output separate. Reopening or resizing the panel no longer leaves stray prompt fragments.
- Terminal: Exiting Node-based commands on macOS and Linux no longer prints an empty IPC-channel warning.
- Updates: Updating a desktop host from the browser uses its native updater, confirms the installed version, and reports restart failures with a retry option (thanks to @ChangeHow).
- Git: Switching to a token-based identity no longer fails with a credential-helper permission error (thanks to @ICEY16360).
- Git: Branch comparisons include local edits and follow the selected base branch when you switch comparisons.
- Git: New-file diffs and walkthroughs still load when Git prints line-ending warnings (thanks to @jakoss).
- Usage: A failed refresh keeps the last known usage visible and shows the error without clearing other providers.
- Usage: OpenCode Go shows the correct reset countdowns for its usage limits.
- Usage: OpenRouter shows per-key spending and limits, or monthly spending for unlimited keys, fixing misleading zero balances (thanks to @leducmaxime).
- Usage: Ollama Cloud's dollar-based plans show monthly spending and extra credits, fixing missing usage and rejected credentials (thanks to @kydorn).
- Usage: NeuralWatt allowance rows show usage percentages and respond to the used/remaining toggle (thanks to @kydorn).
- Usage: Slow connections to providers such as z.ai no longer fail because the connection attempt ends too early (thanks to @ouyangjian28).
- Model tools: Summaries, titles, and walkthroughs use the selected model's connection details, fixing failures with providers whose models use different addresses (thanks to @mcowger).
- Desktop: Reachable instances no longer appear offline just because their connection check takes longer to respond (thanks to @jibanez-staticduo).
- Layout: Interface scaling keeps panels and controls usable, with room for macOS window buttons at smaller scales (thanks to @khafaji-ahmed).
- Sidebar: Closing and reopening the sidebar preserves the width you chose.
- Desktop/Linux: "Open in" no longer lists unrelated editors or launches the wrong app when an installed app has a non-Latin name (thanks to @ouyangjian28).
- Scrollbars: Hovering over a scrollable area reveals its scrollbar, including in Settings and dialogs, without shifting the content (thanks to @sergiofspedro).
- Language/Turkish: Agent and prompt labels use consistent terminology in Activity, turn stats, and input-history settings (thanks to @fitzgpt).

### Misc

- Server: `OPENCHAMBER_DATA_DIR` also covers project settings, themes, speech models, and new managed chats. Existing managed chats stay in their current location.

## [1.22.2] - 2026-09-05

### New

- **VS Code: comments on code.** Select lines, click the `+` in the gutter or right-click → OpenChamber → Add Comment, and write your note. It stays pinned to the code and goes out with your next message as a context card. Works in diffs too (thanks to @felipegenef).
- Chat: prompt history. Arrow up and down in the composer bring back your earlier prompts, attachments included, and the history survives a reload. It covers the current session; Settings → Chat can widen it to every project on this server and set how many prompts to keep, 40 by default (thanks to @mattv8).
- Chat: an "Enter sends" switch in Settings → Chat. On, Enter sends and Shift+Enter adds a line; off, the other way round. Ctrl/Cmd+Enter always sends. Nothing changes until you flip it (thanks to @claymor333).
- Server: `OPENCHAMBER_CHATS_DIR` moves the folder that holds chats without a project, for setups where OpenCode runs as a different user (thanks to @steffenmaechtel).
- CLI: on Linux, `openchamber startup enable` warns when the service would stop at logout and shows the `loginctl` command that keeps it running (thanks to @IbrahimKhan12).
- Project actions in worktrees: a session in a worktree can use the parent project's saved actions (thanks to @mattv8).
- VS Code: the extension is available in Turkish (thanks to @fitzgpt).

### Improvements

- **Project actions:** the running state of a saved action is reliable now. It shows as running only while the command is really running, every device sees the same state, and the sidebar shows which project has something running (thanks to @mattv8).
- Chat: Markdown tables are readable again, columns take the width their content needs (thanks to @ChangeHow).
- Chat: the Summary, Tree, or Raw view you pick for a JSON tool result is remembered for every JSON card and after a reload (thanks to @karimodm).
- Mobile: with a draft typed, the collapsed composer always has a send button. While the agent is working, that button queues the message (thanks to @ChangeHow).
- Server: OpenCode config paths respect `XDG_CONFIG_HOME` (thanks to @travisdoherty).
- VS Code: a fresh install uses VS Code's language until you choose one in Settings.
- Updates: the update dialog shows each new release with its title and its New, Improvements, and Fixes groups.

### Fixes

- **Settings/Providers:** editing a custom provider keeps all of its model settings, and VS Code saves the protocol you chose (thanks to @hehuaiyu).
- Sessions: opening a session from a deleted worktree moves it back to the project (thanks to @yulia-ivashko).
- Sessions: restoring an archived session from a deleted worktree moves it back to the project (thanks to @mattv8 and @yulia-ivashko).
- Sidebar: a missing worktree stays visible with a warning until you remove it (thanks to @yulia-ivashko).
- Sessions: forks, side threads, and subagents keep working after their original chat is deleted (thanks to @yulia-ivashko).
- Chat: huge patches in tool cards open without freezing the page (thanks to @karimodm).
- Files: an open file stops flickering through reloads when nothing changed, and an edit made in another app shows up in place while your unsaved changes stay (thanks to @IbrahimKhan12).
- Chat: pressing Enter to confirm text on a Japanese, Chinese, or Korean keyboard no longer sends a comment by accident (thanks to @ChangeHow).
- Chat: a queued slash command with attached context is delivered correctly, and the "Queued messages" card disappears after the last message goes out.
- Goal Mode: when a reply is cut off by the length limit, the goal continues, and Resume gives it another try (thanks to @bashrusakh).
- Sessions: subagent sessions are found in projects with more than 200 sessions (thanks to @bashrusakh).
- Server: the terminal works in the Docker image, and non-Latin text renders correctly there (thanks to @yulia-ivashko).
- CLI: on Windows, `openchamber` starts the server under Bun when Bun is installed.
- VS Code: on Windows, the status command and adding a folder to the workspace handle drive-letter case correctly (thanks to @pttydou).
- VS Code: permission auto-accept works again with the stable OpenCode (thanks to @bashrusakh).

## [1.22.1] - 2026-09-04

### New

- **Message queue:** messages you queue while a session is busy are now sent by the OpenChamber server. They go out even if you close the tab that queued them, and every device shows the same queue.
- **Git:** switching branches with uncommitted changes now stops at a dialog to commit or revert first, with an optional push. A failed push cancels the switch (thanks to @yulia-ivashko).
- Chat: the plus button inside a chat opens a new chat draft (thanks to @yulia-ivashko).
- Git: the mobile Changes view has a branch picker (thanks to @yulia-ivashko).
- Settings: Fixel Text is available as an interface font.
- Usage: exe.dev usage windows are tracked.
- Desktop: dev server previews work over the private relay.

### Improvements

- **OpenCode Go:** every request OpenChamber sends on its own, such as commit messages, pull request text, recaps and follow-ups, walkthroughs, Goal Mode checks, notes, and usage, now carries the `x-opencode-session` header OpenCode Go requires from 6 September. Chat traffic already had it. Update before that date if you use OpenCode Go.
- Chat: a queued message keeps its attached context, file mentions, and skill, and editing it brings them back to the composer.
- Worktrees: archiving a worktree's sessions is much faster, about a second for 121 sessions instead of fifteen. Archiving several sessions picked in the sidebar is just as fast (thanks to @yulia-ivashko).
- MCP: a server that failed to start or lost its connection reconnects on its own, waiting up to thirty seconds between tries. Disabled servers and ones waiting for a login are left alone. Web and Desktop only.
- Git: the branch picker lists recent branches and marks the ones with unpushed commits (thanks to @yulia-ivashko).
- Git: a draft over a directory with uncommitted changes shows a warning on its branch selector (thanks to @yulia-ivashko).
- Git: status refreshes after a tool finishes a change or a worktree changes (thanks to @yulia-ivashko).
- Chat: a new session opens on the Chat or Project side you used last (thanks to @yulia-ivashko).
- Sessions: starting a rename selects the whole title (thanks to @yulia-ivashko).
- Settings: new installs start on the OpenChamber light and dark themes. An existing Flexoki choice is kept.
- Desktop: the instance switcher keeps its statuses between opens, never shows the connected instance as checking, waits up to fifteen seconds for a relay instance before calling it unreachable, and shows the full instance name.

### Fixes

- Worktrees: removing a worktree no longer freezes the interface. It runs in the background with a progress toast (thanks to @yulia-ivashko).
- Worktrees: a worktree created from a branch behind its upstream now fetches first and branches from the remote (thanks to @jtatum).
- Worktrees: the New Worktree dialog keeps what you typed when the worktree list changes while it is open (thanks to @yulia-ivashko).
- Worktrees: a removed worktree leaves the sidebar under every project it was listed in (thanks to @yulia-ivashko).
- Git: status no longer flashes half-finished changes while a new worktree runs its setup commands (thanks to @yulia-ivashko).
- Chat: starting an isolated-worktree session from an answer picks the right project when the open session already lives in a worktree (thanks to @yulia-ivashko).
- Chat: resizing the window no longer snaps an idle reader back to the end of the conversation.
- Thinking effort: picking Default sticks after a send and across agent or session switches, and a reopened session restores the effort its last message used (thanks to @yulia-ivashko).
- Settings: the theme no longer flips when you switch sessions across directories, and missing theme fields keep your current preference (thanks to @kydorn).
- Terminal: text no longer renders wrong until you resize the terminal, and terminals connect on servers running under Bun.
- Server: a browser on https behind an HTTP proxy hop is no longer rejected as a mismatched origin.
- Sidebar: the project label no longer shifts when its hover actions appear.
- Desktop: switching instances clears the previous instance's Linear and GitHub logins, quotas, MCP status, skills, and memory.
- Turkish interface: the missing Git repository discovery labels are back (thanks to @kydorn).

### Misc

- Settings → Integrations no longer offers the Claude Code and Cursor plugin installs. It now holds GitHub and Linear.

## [1.22.0] - 2026-08-30

### New

- **Linear:** connect a workspace in Settings → Integrations, browse and filter issues, and start a session or worktree from an issue. OpenChamber reports session progress back to Linear and can attach an issue to your next message (thanks to @AlexKutas).
- **Git:** a project with several repositories can switch between them from the Git tab. The diff, pull request, walkthrough, mobile Changes, and work status all follow the repository you pick (thanks to @jaygupta17).

### Improvements

- **Chat:** a session you open from the sidebar lands at the latest message and stays there. Switching sessions no longer jumps, renders half a conversation, crossfades, or shifts the tab title.
- Voice: local text-to-speech and macOS say pick a voice that matches the language of the reply. More local models download the first time you need them, and the voice picker lists voices from every installed model.
- Settings: each OpenChamber instance remembers its own theme, so windows connected to different instances keep the look you gave them (thanks to @kydorn).
- Settings: your GitHub account now lives in Settings → Integrations. The pull-request panel has account controls, and its rail icon appears only once you are connected.
- Files: Ctrl/Cmd+F opens search in the Markdown preview even when the preview is not focused.

### Fixes

- Chat: command, skill, and file autocomplete in a chat without a project no longer uses the project you had selected before.
- Chat: reverting to a message or forking from one brings its attached context back to the composer. Review comments, chat and file quotes, terminal selections, and browser annotations are kept.
- Chat: a stopped or unanswered turn now says what happened. The status report lists recent session, send, and managed OpenCode errors, and where to find the logs.
- Scheduled tasks: Goal, Auto-accept, and the other task settings survive when an older OpenChamber build shares the same project config.
- Git: the commit graph no longer leaves a lane gap when the same branch is merged twice (thanks to @Naputt1).
- Desktop: on Windows and Linux the close button reaches the top-right corner and follows the theme on hover (thanks to @kydorn).

## [1.21.1] - 2026-08-29

### New

- **Turkish interface:** OpenChamber can be used in Turkish (thanks to @fitzgpt).
- **Worktrees:** a session menu can move an idle session and its sub-sessions into an existing worktree. OpenChamber finds worktrees created elsewhere, asks before carrying uncommitted changes over, and keeps those changes safe if the move fails partway (thanks to @mattv8).
- Composer: pasting a big block of text, about 2,000 characters or 25 lines, offers to attach it as a `pasted-context-N.txt` file and leaves a `[pasted-context-N.txt]` reference at the caret. Settings → Chat can make it always attach or always paste inline (thanks to @makeittech).
- Work status: a session's cost includes what its subagents spent, split under the context meter and shown per subagent (thanks to @igorvelho).
- Multi-Run: a group can hold more than five models, including isolated runs that make one worktree per model (thanks to @tomzx).
- Projects: the folder picker can select several directories at once and add them together (thanks to @herjarsa).
- Files: the Markdown preview has an in-document search (Ctrl/Cmd+F) with highlighting and next/previous (thanks to @makeittech).
- Panels: right-click an editor, chat, or browser tab to close it, close others, close left or right, or close all (thanks to @adavila0703).
- Chat: a tool card with a file path has a quick-open button (thanks to @robertoberto).
- Mobile: Android connections can trust user-installed certificate authorities, such as a local proxy's (thanks to @Silvenga).
- Debug: the debug panel (Ctrl/Cmd+Shift+D) has a Requests tab showing in-flight requests and their age over the last five minutes (thanks to @tomzx).

### Improvements

- Chat: the text the model writes before it asks a question appears right away instead of waiting in the Activity group until the turn ends (thanks to @makeittech).
- Usage: GitHub Copilot shows a single AI Credits window matching Copilot's token-based quota, in place of the Chat Requests and Completions windows (thanks to @jakoss).
- Files: files up to 20,000 lines open in the full-file preview, up from 5,000 (thanks to @gaojunran).
- Mobile: Chats, the sessions that belong to no project, appear in the sessions sheet above the project list.
- Projects: the folder picker can step into a directory that is already a project and browse from there (thanks to @weixiang1862).
- Web/PWA: the installed app uses the shorter name "OpenChamber" (thanks to @bketelsen and @greghaynes).
- Sidebar: Recent rows show a compact timestamp on web and desktop.

### Fixes

- **Chat:** a very large tool result is capped before it renders, so it no longer freezes the page (thanks to @JSap0914).
- Chat: a code block with JavaScript template strings no longer sends the syntax highlighter into endless backtracking (thanks to @makeittech).
- Chat: a diff with a truncated header no longer crashes the conversation (thanks to @pascalandr).
- Chat: a draft or recalled message with Windows line endings no longer throws "Selection points outside of document" every time you open it (thanks to @yulia-ivashko).
- Chat: a session no longer looks frozen after a page reload or a late second client. Pending permission and question cards come back (thanks to @yangyaofei).
- Chat: a session no longer looks frozen after you dismiss the agent's questions and send a new task (thanks to @bashrusakh).
- Chat: when the turn-ending signal from OpenCode is lost, the working spinner clears within about a second instead of up to ten (thanks to @makeittech).
- `/btw` side questions: a btw session answers the side question instead of carrying on with the parent's plan, and it forks at the last completed turn, so it never inherits a reply that is still streaming (thanks to @pocharlies).
- Composer: typing three backticks leaves the caret inside the finished code fence, an empty input keeps a visible caret, and platform autocorrect behaves as it should (thanks to @franzudev, @TTTPOB, and @IbrahimKhan12).
- Chat scrolling: with "Follow new content while streaming" off, sending from the middle of a conversation no longer jumps to the new message.
- Chat scrolling: a middle-button pan or Shift+Space stops auto-follow the way the wheel does, and an upward wheel inside a tool output box scrolls that box instead of the chat (thanks to @pascalandr).
- Chat scrolling: PageUp/PageDown in the prompt box no longer shifts the whole window up and hides the title bar.
- Chat: question prompts render Markdown (thanks to @pascalandr).
- Chat: a bare link next to CJK or full-width punctuation no longer swallows it (thanks to @gaojunran).
- Chat: inline code and chips are readable in every theme (thanks to @difagume).
- Chat: a finished reasoning block shows in full instead of replaying as if it were still thinking, the text-selection menu stays inside the window, and the sticky user-message header no longer fades over the first lines of the reply (thanks to @makeittech).
- Chat: sending without a selected model says what is missing (thanks to @rvaldemar).
- Chat: `/init` stays in slash-command autocomplete after the conversation starts (thanks to @Dawnfz-Lenfeng).
- Chat: copying a message keeps Markdown paragraph, list, and code-block spacing (thanks to @ChangeHow).
- Chat: Ctrl/Cmd+digit is ignored while you type in a field, and a model you picked by hand survives switching between Build and Plan (thanks to @makeittech).
- Chat: a message made only of quoted context fragments appears in the prompt navigator.
- Chat: opening or closing the context panel no longer leaves a blank tail under the last message.
- Files: a file reached through a symlink inside the workspace, or under a project root that is itself a symlink, opens again instead of failing with an access error (thanks to @herjarsa).
- Files: clicking a folder or file in the sidebar tree opens it reliably on macOS trackpads, where a tiny pointer move used to swallow the click (thanks to @makeittech).
- Browser: when the agent captures a page while the browser panel is hidden, the panel is revealed first instead of the capture failing.
- Work status: undoing or redoing a parent session keeps its subagents at the same point in history (thanks to @alexandrereyes).
- Mobile: opening an agent that is already open switches to its editor instead of duplicating it (thanks to @bashrusakh).
- Sidebar: searching sessions also finds Chats, the sessions that belong to no project, which used to vanish as soon as you typed (thanks to @yulia-ivashko).
- Sidebar: pending permission and question badges are no longer covered by the hover actions (thanks to @makeittech).
- Projects: sending, forking, and image attachments work in projects whose path has non-ASCII characters, such as `Masaüstü` (thanks to @fitzgpt).
- Web/PWA: a notification click focuses an existing window (thanks to @bketelsen and @greghaynes).
- Themes: custom themes loaded through symlinks work (thanks to @divyam234).
- Plans: a saved plan opens with its content again for chats, worktrees outside the project path, and tabs restored after a reload, and an edit made right before closing is no longer lost.
- Settings: the editor font size survives a restart (thanks to @pascalandr).
- Settings: a change made right before you close the window is saved (thanks to @makeittech).
- Settings: number fields and selects no longer clip at large font sizes (thanks to @makeittech).
- Settings: refreshing GitHub account state no longer interrupts the page (thanks to @floze-the-genius).
- Settings: the Cloudflare Tunnel download link works (thanks to @AyoubAchour).
- Settings: Windows skill paths are classified correctly, so disabled and duplicate skills are hidden as intended (thanks to @Ttungx).
- Settings/Providers: after you save an API key or sign in, the provider no longer shows "Credentials missing" with its models hidden until you switch away and back (thanks to @herjarsa).
- Small model: requests send the provider's configured headers, such as an API-gateway subscription key (thanks to @dmitrii-galantsev).
- Small model: a configured Anthropic endpoint is used without a doubled `/v1`, and Google models without reasoning no longer get a thinking option (thanks to @mpeter and @IngTian).
- Git: the status panel refreshes from the real repository after checkout, branch, stash, merge, rebase, or reset, and remote branches that were never fetched appear in branch lists (thanks to @makeittech).
- Git: the Branch diff scope compares against the right base for branches created from the current branch (thanks to @gaojunran).
- Git: picking `origin/main` in the branch selector checks out the local branch instead of a detached `HEAD` (thanks to @yulia-ivashko).
- Git: branch search hides branches that do not match (thanks to @bashrusakh).
- Updates: "Update OpenCode" no longer fails with a bare "Bad Request". OpenChamber names the release it will install and shows OpenCode's reason when it refuses (thanks to @mdatsev and @yulia-ivashko).
- Updates: the desktop "Restart to Update" button says why an install failed, including an unsigned local build, and stays available to retry (thanks to @mdatsev and @yulia-ivashko).
- Desktop: a crashed window recovers on its own, and repeated crashes end in a visible failure page instead of a reload loop (thanks to @wqpan).
- Desktop: a slow or interactive shell startup file no longer stalls startup while OpenChamber looks for OpenCode. Each probe gives up after five seconds, which is what left a Homebrew OpenCode looking undetected from a Dock launch (thanks to @mskadu).
- Windows: restarting managed OpenCode cleans up orphaned listeners and process trees, closing the app stops OpenCode, and scheduled startup no longer fails on Task Scheduler's command length limit (thanks to @sergiofspedro, @a0000001, and @HAHH9527).
- Windows: startup cleanup of leftover processes no longer blocks the server (thanks to @bashrusakh).
- Server: an `OPENCODE_BINARY` from the environment is kept when `settings.json` clears its own override (thanks to @bashrusakh).
- Server: recovery through `OPENCODE_HOST` keeps the configured host and port (thanks to @colinmollenhour).
- Server: `openchamber connect-url` no longer risks tearing `settings.json` while the desktop app runs, which could unpair every device (thanks to @shijie152).
- Sessions: switching quickly no longer saves the wrong scroll position, and the log no longer fills with worktree warnings for folders that are not Git repositories (thanks to @herjarsa).
- VS Code: the extension starts in the current workspace folder instead of one restored from storage (thanks to @makeittech).

## [1.21.0] - 2026-08-26

### New

- **Chat: comment on a reply.** Select text in a chat message, or in a rendered Markdown preview in Files, and choose Comment to attach that quote with your note. The selection stays highlighted while you type, and a source line range comes along when it can be found.
- Diff: hovering a line shows a plus in the gutter. Click or drag across lines to open the comment editor for that range, styled like the chat's comments.
- Chat: context attachments. Diff comments, terminal selections, browser annotations, linked issues and pull requests now appear in the conversation as compact context cards.
- Session tabs: the web and desktop header can show open sessions as browser-style tabs (Settings → General → Navigation). A tab switches the whole workspace, and closing one leaves the session alone.
- Chat: "Follow new content while streaming" (Settings → Chat → Streaming, on by default) turns automatic following off entirely.
- Composer: hovering or tapping a context chip opens a stacked preview of everything attached, where you can edit a comment in place or remove an item before sending.
- Permission cards answer to the keyboard. Alt+Enter allows once, Alt+Shift+Enter allows always, Alt+Backspace denies, and the keys are printed on the buttons. Auto-accept has Cmd/Ctrl+K, A.
- Sessions: Cmd/Ctrl+Alt+Left/Right steps back and forward through the sessions you opened in this window. With session tabs on it moves between neighbouring tabs.
- Git: Cmd/Ctrl+Enter in the commit message box commits, and Alt+Down/Up moves between changed files in a diff review, expanding a collapsed file on arrival.
- Panels: the context rail has a configure button that chooses which panels it shows. Hidden panels keep their data, stay reachable from the command palette, and leave the digit switcher, so digits always match the icons you see.
- Mobile: the chat comment input sits exactly over the composer and rides the keyboard. Enter makes a new line there, and attach moved to the button.
- Mobile: narrowing a browser window past phone size switches to the mobile layout, and widening it switches back.

### Improvements

- **Chat scrolling is rebuilt around your message.** Sending parks your message near the top and the reply streams in below it, a paragraph at a time. Scrolling up hands you the wheel at once, and the scroll-to-bottom pill carries the model's working status while you are away.
- **Keyboard shortcuts are redesigned.** Single chords for everyday actions, a Cmd/Ctrl+K leader for two-step open and go actions, held Cmd/Ctrl+digit for session tabs, Cmd/Ctrl+Option+digit for panels. They work on non-English layouts, tooltips show the binding you have set, old custom bindings reset once, and the full map is in Settings → Shortcuts (registry contributed by @ChangeHow).
- Sessions: switching is much faster in large workspaces. The sidebar no longer rebuilds on every switch and recently viewed sessions come back already rendered, roughly halving switch time with thousands of loaded sessions (thanks to @c-w-xiaohei).
- Chat: Cmd/Ctrl+Shift+T cycles through every thinking level the selected model offers instead of stopping at the end (thanks to @nimobeeren).
- Chat: with following off, the scroll-to-bottom pill appears as soon as the reply grows past the visible area.
- Search: every searchable picker uses one matcher. Best matches first, multi-word queries in any order, punctuation ignored, so "gpt4o" finds "gpt-4o". Ctrl/Cmd+P matches whole file paths.
- Chat: @ file mentions rank files and directories together by match quality, and a long path keeps the folder next to the file name visible.
- Command palette: rarely used commands, such as pin session, copy session ID, the multi-run launcher, archived sessions, notes, todos, status, and theme, are found by typing but stay off the first screen.
- Devices: re-pairing a phone keeps the name you gave it instead of resetting it to "OpenChamber Mobile".
- Files: the editor toolbar is always docked under the file tabs.

### Fixes

- Terminal: terminals no longer vanish behind your back. Every tab and device shows the ones already running on the server, and background tabs survive the idle cleanup.
- Terminal: mobile keyboards no longer capitalize the first letter of every command.
- Browser: an agent opening a page with the browser tool no longer pops the browser panel open or switches the surface you are on. The page loads in the background.
- Auth: an expired OpenChamber login is announced within seconds by a banner with a Log in button. Sending pauses until you log in, and a conversation that failed to load reloads itself afterwards.
- Chat: a failed send returns your typed prompt to the input instead of losing it to an error toast, and a session switch mid-send lands it in that session's draft.
- Chat: prompt-rail and message jumps land exactly on the target once the layout finishes measuring, and clicking the last rail item always works.
- Chat: opening a session or resizing panels no longer strands the view in a large empty space below the last message, and a width change keeps a reader who was at the bottom at the bottom.
- Chat: streamed code blocks are highlighted while they stream, and a finished message no longer jumps when line numbers fill in.
- Chat: finished replies no longer flicker. Tool cards stopped replaying their reveal animation on completion, and resizing the window no longer throws the conversation around at the bottom.
- Chat: file links in messages are no longer checked twice, and the first check no longer uses the wrong project directory.
- Mobile: scrolling during a streaming reply works again. A drag takes over at once, the pill shows up, and loading older messages no longer throws you to the bottom.
- Mobile: on Android browsers the composer stays above the keyboard in the chat, which used to cover it with no way to scroll it into view. The draft screen's viewport pinning now covers the chat screen too.
- Desktop: two windows on different projects no longer hijack each other. One window's session switch could make the other adopt its project while you were typing.
- Desktop: notification clicks and openchamber:// links open in one window instead of all of them.
- Desktop: a relay-paired default host no longer greets every restart with the "Remote Server Unreachable" screen. The app boots and connects over the relay, and picks the direct route back up when it answers again.
- Desktop: a freshly installed or updated build no longer loads the previous version's interface from cache.
- Relay: paired devices are no longer logged out when the app restarts while another local OpenChamber process is running.
- Git: the branch's pull-request badge no longer picks up a stranger's pull request. With contributor forks added as remotes, a fork's closed pull request sharing only the branch name could show on your local branch.
- Sessions: a session list left on "loading sessions" forever after a half-open connection to OpenCode now times out and retries (thanks to @herjarsa).
- Sessions: headers find archived sessions, so an archived session's title is no longer missing.
- Settings: the selected project or session no longer jumps back to a previous choice when settings responses arrive out of order.
- Files: a preview above the editable size cap shows the whole file, and huge files no longer freeze the app (thanks to @gaojunran).
- Usage: the Command Code tile is gone, because their API exposes no usage data and the tile could only fail.
- VS Code: the chat view no longer sticks on its loading screen on slow or remote connections (thanks to @VinciYan).
- UI: the chat's scroll fades are back, the first uncached session open fades in, draft target menus stay inside the chat area, sidebar tooltips no longer appear on a passing hover, and the btw panel's shadow matches the composer.
- UI: OpenCode notices share one style, and Linear and Cloudflare tools show their own icons.
- UI: the timeline dialog fits small screens (thanks to @gaojunran).

### Misc

- Files: the floating hover toolbar and its setting were removed.
- Mobile: the setting that chose between the old and new mobile layout is gone.

## [1.20.0] - 2026-08-23

### New

- **Session: /btw side questions.** Type `/btw` and your question to ask something off-topic in a temporary session forked from the current one, so it has the full context and leaves the chat untouched. The answer streams into a panel above the composer, which you can collapse to a slim bar, keep as a full session, or discard. The temporary session stays out of the sidebar and session lists until you keep it (thanks to @jaygupta17).
- **Chats:** start a chat without choosing a project. Chats live in their own section and carry no repository or worktree context.
- Skills catalog: browse curated GitHub skill collections in a card catalog with search across sources, skill counts, stars, recent updates, and a link to each skill's repository.
- Diff: the context-panel diff can show every change on the current branch against its base branch. OpenChamber detects the base when Git knows it, and asks you once when it does not.
- Settings/Projects: a project can pin a thinking level next to its model, for models that offer levels. Both sit in one Defaults for new chats group.
- Desktop/Remote instances: a managed remote server can also be published to the remote machine's own network, so other devices there reach it without the SSH tunnel. It needs a UI password, and stays private to the tunnel otherwise.
- Chat: an app link such as `spotify://` asks for confirmation before opening another app. You can trust a link type on one device and manage trusted links in Settings.
- Sidebar: switch between the full project list and a focused view of one project.
- Providers: more custom providers are supported.
- Small model: summaries, goal audits, commit messages, and walkthroughs work with more providers.

### Improvements

- **Desktop/Remote instances:** adding an SSH connection starts from the hosts in your SSH config instead of a blank command field. Ports, install method, and passwords moved behind Advanced settings, and each connection shows Connected, Connecting, or Needs attention with the failure text and a button that fixes it.
- Chat: in the expanded composer, Enter starts a new line and Cmd/Ctrl+Enter sends, so a long prompt is harder to send by accident.
- Settings: the project selector on Providers, Agents, MCP, Commands, and Skills only changes what those pages show. It used to switch the whole app, carrying your chat, session list, and file tree to the other project.
- Git: a generated commit message matches the style and language of the repository's recent commits.
- Git: a generated pull request description follows the repository's own template when it has one, so the draft comes back in your sections and checklists instead of the built-in Summary, Why, Testing layout.
- Diff: creating an inline comment opens the chat and focuses the composer for your follow-up.
- Dictation: speech is transcribed after you stop recording. The composer shows a live waveform and timer, and a long recording splits at pauses instead of cutting words.
- Chat: while a reply streams, the model status line under the last message turns into the finished message's info row in place.
- Usage: Z.ai credit limits appear alongside its other quota windows.
- Git: pull-request checks in Work status stay current as their status changes.
- UI: the default dialog close button is easier to click or tap (thanks to @rockinrimmer).

### Fixes

- Desktop/Remote instances: connecting to a remote machine works when bun, OpenChamber, or the opencode CLI live in your home directory rather than on the system path. Installing no longer fails with a permission error, and a missing opencode CLI is reported before the connection starts instead of as a stack trace.
- Desktop/Remote instances: disconnecting from a connection set not to keep the server running actually stops that remote server.
- Settings/General: changing the default model, variant, or agent no longer repoints an open chat that already carries a model you picked for it. Chats following the default still switch right away.
- Settings/Providers: the provider you select no longer jumps to another one on its own. Changing the chat's model or agent, and background provider refreshes, used to move the selection with them.
- Chat: if OpenCode restarts while a response is running, the chat stops with an interrupted state and a notification to continue instead of hanging silently (thanks to @sum117).
- Chat: newly sent messages and highlighted code blocks no longer flicker, and Bash output grows with its content instead of being cut off.
- Chat: file paths in messages open from the session's project, even if you last browsed files in another project (thanks to @tomzx).
- Chat: in a chat without a project, the work status card steps aside when the context panel is open instead of sitting next to it.
- Chat: a long user message can be expanded even when its final layout finishes after it first appears.
- Sidebar: sessions created outside OpenChamber appear in the sidebar and Recent list without a page refresh (thanks to @tomzx).
- Files/Desktop: a file opened from outside the workspace stays readable after its temporary access expires, instead of failing until you reopen it (thanks to @pascalandr).
- Session assist: recaps and suggested follow-ups work when the Anthropic provider uses a custom endpoint. They used to fail every time.
- Desktop/Windows: the close button lines up with the rest of the window chrome.

### Misc

- Settings/Integrations: the experimental page lists only integrations you can install. Unavailable and Coming soon entries are gone.

## [1.19.0] - 2026-08-19

### New

- **Settings/Integrations:** a new Integrations page lists the Claude Code, Command Code and Cursor plugins with install, update, setup and remove actions. Discord and Telegram are marked coming soon.
- Files: drag files onto the Files sidebar to upload them into the project or into a chosen folder. Replacing a file that already exists asks first (thanks to @makeittech, @alanzchen).
- Usage/Claude: Claude plan limits work when you are signed in through Claude Code on macOS, Linux or WSL, with no second Anthropic login in OpenCode.
- Usage/Claude: the Usage page names your plan and adds per-model weekly limits and extra usage spending.
- Usage/Command Code: Command Code plan limits appear in the Usage page and the work status panel.

### Improvements

- **Project knowledge:** the Project notes panel is now Project knowledge, with notes, todos, plans and their search in a resizable sidebar. Click anywhere on a note card to expand it. Plans open and edit in the panel, and notes and plans can be pinned as context.
- Git: the pull request panel follows the branch's current open PR, and an open PR wins over an older merged or closed one (thanks to @makeittech).
- Git: after a PR is merged or closed the panel keeps showing it as the branch's last PR and offers to create the next one right below it (thanks to @makeittech).
- Chat: opening a busy subagent in the context panel shows its history while it works, not only the working-status line (thanks to @makeittech).
- Chat/Attachments: text pulled out of Office and OpenDocument files is capped and shown more compactly, so a large document and its images no longer crowd out the rest of the message.
- Files: a preview you already have open refreshes after you upload a new copy of that file (thanks to @makeittech, @alanzchen).
- Mobile/iOS: the chat composer uses native selection handles for picking text.

### Fixes

- **Settings:** saving settings no longer wipes an OpenCode config written with unquoted JSON5 keys down to an empty `$schema` stub. Plugins, MCP servers and providers stay, and the change reports a failure (thanks to @makeittech).
- Stability/Proxy: sustained API traffic no longer uses up every outgoing network port on the machine, which left nothing on the computer able to connect until the traffic stopped (thanks to @alohaninja).
- Chat: an open conversation no longer keeps re-coloring the same code blocks in the background, which pinned a CPU core and spun up the fans while you browsed files (thanks to @makeittech).
- Chat: the context meter no longer climbs past 100%, with readouts as high as 330%, after turns with many tool calls, and no longer jumps when you reopen an older session. The header, context sidebar, work status panel, mini chat and mobile all show the same value (thanks to @pocharlies).
- Chat: a new chat no longer saves its first message and then never starts when the last worktree directory was deleted; it falls back to the active project.
- Chat: typing with Chinese, Japanese or Korean input methods no longer breaks composition or throws the cursor to the end of the composer (thanks to @makeittech).
- Chat: saved chats in the context panel no longer open blank.
- Chat: dismissing an agent's clarifying questions no longer leaves the session stuck on the question screen; the next task shows its thinking and its final response.
- Projects: project names match the folder name exactly, so `.ssh` and `opencode-claude` no longer read as `.Ssh` and `Opencode Claude` in the sidebar, window title, settings and notifications. Names you set yourself are kept.
- Git/Worktrees: creating a worktree from a pull request works when the source fork was deleted or unreachable; it falls back to GitHub's pull-request reference (thanks to @makeittech).
- Files: a file reached through a symlink inside the workspace opens instead of being rejected as outside the workspace.
- Settings: the session retention action you pick is saved (thanks to @Gautam0507).
- Settings: an `OPENCODE_BINARY` environment variable you set is no longer discarded when settings hold an empty opencodeBinary value, so the managed OpenCode server still uses your binary.
- Usage/Claude: your session and weekly limits stay on screen while Anthropic blocks refreshes for a while.
- Mobile: connecting through an ngrok address works; its browser warning page no longer fails the server check.
- Desktop: browser pages served from a self-signed loopback HTTPS address load instead of being blocked by the certificate warning.
- Browser: typing a comment on a page no longer triggers app shortcuts.
- UI: the model menu no longer paints white text on a white highlight in a high-contrast theme, so the hovered or selected model stays readable (thanks to @bashrusakh).
- Skills Catalog: the misspelled source name ClawdHub now reads ClawHub (thanks to @makeittech).
- VSCode: Add Project adds the chosen folder to the workspace instead of showing a "Failed to add project" toast.

## [1.18.4] - 2026-08-14

### Fixes

- **Stability:** a single internal error no longer takes the local server down and leaves the instance unreachable until you restart it. The error is logged and the server keeps running.
- **Chat:** new messages no longer jump above older ones once the message ID sequence rolls over. Loading history, reverting and redoing follow the same order as the conversation.
- Mobile: connecting to a server that has authentication turned off survives closing and reopening the app. Auto-reconnect and the return-to-app check no longer read the missing password token as a lost connection and send you back to the connect screen.
- Browser: opening or restoring a dev server preview while you are connected over a relay or another non-standard address no longer crashes the app; the preview says the tunnel is unavailable.

## [1.18.3] - 2026-08-14

### New

- **Agent browser control:** agents can open a page and work with it. They read what is on screen, click, type, scroll, look at how an element renders, switch between mobile, tablet and desktop layouts, and save a screenshot into the project, so they can check their own work. Turn it on or off in Settings → General → OpenChamber Tools.
- Browser: dev servers are listed from what is actually listening, so one is offered however you started it, and a server that is still starting is waited for.
- Browser: the panel holds several pages at once, shows each page's own icon, and suggests addresses you already visited in this project.
- Browser: new controls for hard reload, page zoom, device sizes, a light or dark page, and clearing cookies or cached data for the panel alone.
- Mobile: long-press the logo on the connect screen or the instances list to open a connection log with a copy button, for reporting connection problems.

### Improvements

- **Browser panel:** the preview and browser panels are one panel now, backed by a real browser view in the desktop app. Pages that used to refuse to load open normally, logins stay, and developer tools are there. Point at an element or drag a region, write a comment, and it goes to chat with a screenshot of what you marked.
- Chat images: a finished assistant reply collects its Markdown images into a compact gallery with thumbnails and full-screen previews, including images from the workspace. On mobile the gallery scrolls sideways (thanks to @ChangeHow).
- Browser: when OpenChamber runs on another machine, the desktop app opens its dev servers through a local port, so pages load with working hot reload and developer tools, and links to another local port stay on that machine. In a web browser tab you can open only dev servers on your own machine.
- Remote access: a pairing QR code made while the app is reached through a public domain, for example behind a reverse proxy, includes that domain, so a paired phone can connect over it.
- Usage: quota limits you chose to display refresh every three minutes on desktop, mobile and VS Code, and you can refresh them by hand at any time.
- Usage: OpenCode Go quota tracking uses your existing OpenCode API key. No browser cookies or workspace ID needed.
- Desktop/Windows/Linux: minimizing the window always keeps it in the taskbar. The tray setting, now called "Close to the system tray", applies when you close the window.
- Desktop/Linux: frameless main and Mini Chat windows use native rounded corners (thanks to @kydorn).

### Fixes

- Remote access: a message sent through the private relay no longer fails with a 400 error when a connection drop loses part of the request; the request is retried (thanks to @claymor333).
- Mobile: a brief network hiccup when you open or return to the app no longer bounces a working connection back to the connect screen. The app retries and reconnects on its own, and a server that is really unreachable shows the connect screen within a few seconds.
- Scheduled Tasks: when two OpenChamber servers share a project configuration, a scheduled occurrence runs once; both servers no longer start duplicate sessions (thanks to @makeittech).
- Performance: a closed context panel no longer keeps its embedded chats running, and an open panel loads only the chat tab you are looking at (thanks to @karimodm).
- Sessions: switching projects selects a session that belongs to the new project (thanks to @makeittech).
- Chat: a message you already submitted stays with its session; a later project switch no longer sends it somewhere else (thanks to @makeittech).
- Chat: opening a subagent or code-review session in the context panel no longer steals focus from the main composer, and subagent prompting is available right away when it is enabled.
- Chat: code-review sessions are no longer treated as read-only subagent sessions.
- Chat: typing `!` for shell mode no longer leaves the `!` in the command or puts the caret on the wrong side of it (thanks to @RyderAsKing).
- Chat: line numbers with three or more digits no longer wrap in code blocks (thanks to @ChangeHow).
- Work status: a new-session draft shows project, MCP and usage details before the session exists, a long subagent list stays inside the panel, and hiding every section still leaves the controls to bring them back (thanks to @alohaninja).

## [1.18.2] - 2026-08-10

### New

- **Observability panel:** a new panel beside the chat brings the active goal, tasks, subagents, pinned context, MCP servers and context usage into one live view. The session list also shows how long an agent has been working.
- **Scheduled Tasks:** a project can define recurring tasks as Markdown files in `.agents/loops`. Opening the task list picks up file changes without a restart, and you can edit, enable, disable, delete or run a task from the app (thanks to @makeittech).
- Projects: you can create a new project directory outside the current workspace.
- Projects: adding, creating or cloning a project opens a new-session draft aimed at that project.
- Usage: xAI quota reporting (thanks to @iamhenry).

### Improvements

- Performance: the first web download is about 58% smaller and startup memory use about 22% lower. Heavy Settings and syntax-highlighting code loads only when you open it (thanks to @makeittech).
- Chat: shell command output is expanded by default, and adding a message to context puts focus back in the composer (thanks to @pascalandr, @makeittech).
- Chat: the composer caret is easier to see.
- Terminal: default tab names stay unique after you close tabs, Escape reaches terminal applications and no longer closes the context panel, and background connections send fewer keepalives (thanks to @makeittech).
- Walkthrough: branch comparisons use the repository's actual default branch on the remote (thanks to @RyderAsKing).
- VSCode: notebook links open in the notebook editor when a compatible extension is installed (thanks to @TTTPOB).
- UI: dialogs, dropdowns, popovers and tooltips share the same glass styling.

### Fixes

- **Settings:** OpenCode configuration changes gather behind a single Apply & Restart action, so OpenCode no longer restarts after every edit. The confirmation warns you when active chats will be stopped (thanks to @makeittech).
- Git/Worktrees: a prompt waits for a new worktree to finish checkout before it is sent, and a session runs against the worktree that owns it; it no longer opens or sends against the parent repository (thanks to @ftzi).
- Git/Worktrees: setup runs the repository's `post-checkout` hook after creating a worktree, and a deeply nested worktree no longer fails with "Filename too long" on Windows (thanks to @ftzi, @makeittech).
- Remote access: a paired device using the private relay keeps relay access when no browser client is connected or device state fails to load for a moment.
- Chat: a queued message no longer sends into a response that is still streaming, and tool cards left running by an interrupted response settle instead of staying stuck (thanks to @makeittech).
- Chat: a message you submitted before switching sessions stays with the session and workspace you sent it from. If you switch away it is cancelled, never delivered to another instance (thanks to @Wsyjq).
- Chat: a fresh message no longer replays its entry animation after it has been shown, and Shift+Enter inserts a newline again on iOS (thanks to @makeittech).
- MCP: authorization handles browser callbacks more reliably, settings show clearly which servers are available, and a failed connection offers a retry action.
- Settings: quick edits to notification templates no longer overwrite one another, and the collapsed-user-message preference sticks (thanks to @AmanTahiliani, @pascalandr).
- Files: removing an attached Office or OpenDocument file also removes the images taken out of that document, and a failed reveal on Linux shows an error instead of failing silently (thanks to @chiamsun, @pascalandr).
- Desktop/macOS: choosing a folder after you denied filesystem access works again; the app is no longer left unable to open the directory (thanks to @deatheros).
- Desktop/Windows: minimizing from the taskbar stays a native minimize, while the app's own minimize action can still hide to the tray (thanks to @pascalandr).
- Desktop: overlay scrollbars hide again after you scroll instead of staying visible.
- Mobile/Android: pairing QR codes work in older WebViews that misread `openchamber://` links (thanks to @CMBill).
- Mobile: a pending agent question reappears after a cold start, so the session no longer waits with no answer prompt.
- Server: a foreground install managed by a user systemd service updates through a separate transient service, so the server restart no longer interrupts it (thanks to @SYU8384).
- Security: archive extraction updated for GHSA-xcpc-8h2w-3j85 (thanks to @mel0nyrame).

### Misc

- Desktop/macOS: the vibrancy option is gone; it cost too much rendering work.

## [1.18.1] - 2026-08-04

### New

- **Sessions:** an archived session can be restored to the active list, from the sidebar context menu, the archived-sessions page or the bulk-selection bar. Permanent deletion is no longer the only option (thanks to @makeittech).
- Chat: Ctrl/Cmd+L adds the selected text to the chat input, or focuses the input when nothing is selected. The toggle-sidebar shortcut moved to Ctrl/Cmd+Alt+L.

### Improvements

- Providers: an OAuth-only provider shows a Connect flow in place of the API key form, and its models appear once you are signed in.
- Providers: a sign-in that needs extra details, such as GitHub Copilot Enterprise, asks for them before it opens the browser.

### Fixes

- **Providers:** signing in to an OAuth-only provider completes. The browser login is stored and the provider list updates, so you are no longer left signed out.
- Providers: the copy button for device codes works.
- Chat: a model you chose by hand stays selected after a delegated subtask finishes; it no longer reverts to the agent's default model.
- Walkthrough: models without a working provider login are gone from the walkthrough picker, and Generate stays disabled until you pick a usable model, so it no longer fails with a raw provider error.
- Walkthrough: connecting to a server older than the app says the server needs updating instead of showing a raw HTML parsing error. The "Critical" tag is now "Key change" with a tooltip, so it no longer reads as a problem found in your code.
- Agents/CLI: a prompt that never reaches its session is reported as failed, and an unavailable model, agent or variant is rejected with a clear error before anything is created.
- Desktop/Linux: "Open in Terminal" no longer launches a non-terminal app that is set as the terminal launcher (thanks to @kydorn).

## [1.18.0] - 2026-08-04

### New

- **Walkthrough:** a guided tour of a diff. The model groups related changes into stops, explains each one, and puts them in an order where each builds on the last. Start one from Changes or the pull-request view for uncommitted work, a branch against its base, or a pull request. It writes in your interface language, and the panel can redo it in another supported one.
- **Providers:** add and edit custom OpenAI-compatible providers in Settings, with their endpoint, models, credentials, headers, and configuration scope (thanks to @makeittech).
- Localization: the interface and the documentation are available in German (thanks to @SGD-DEV).
- Mobile/Android: pairing QR codes scan on devices without Google Play Services. The camera closes the moment it reads a code and a connecting screen takes over.
- Settings/Skills: skills kept in the project's own `.agents/skills` folder show up for the active project (thanks to @makeittech).
- Usage: DeepSeek quota is tracked (thanks to @airtaxi).

### Improvements

- **Mobile/Tablet:** the tablet and foldable layout follows the phone navigation now. A resizable sessions sidebar sits on the left, the workspace (Changes, Files, Terminal, Notes, MCP) on the right, and pages like settings and instances open as centered dialogs. An open diff, edited file, or attached terminal survives rotation.
- Mobile/Android: the left and right drawer swipes start farther from the screen edge, clear of Android's Back gesture.
- Performance: the web app starts faster. The 18.5 MB bundle it used to download is gone, and syntax highlighting, screenshots, diagrams, the editor, and image conversion load only when you need them (thanks to @makeittech).
- Performance: expanding a project with many worktrees stops reloading its sessions over and over.
- Git/Diff: opening a changed file puts its header at the top, and live updates refresh only the files that changed, keeping your place in the review. Saving from the built-in editor updates the diff too.
- Terminal: a terminal opens without waiting for the view to finish loading, and output that arrives first is still there when it appears (thanks to @makeittech).
- Files: in a browser, exporting a file is labelled as a download and the desktop-only reveal action is gone (thanks to @makeittech).

### Fixes

- Chat/Tools: Bash output reads as it did in the terminal instead of showing raw escape codes for progress bars and rewritten lines (thanks to @catan271).
- Chat: queued messages retry after a failed send or an interrupted turn instead of sitting stuck until the next session update.
- Chat: a prompt sent over the private relay no longer produces a duplicate reply when the connection drops after OpenCode took the message. A queued message that is already being sent is not sent a second time.
- Chat: assistant messages no longer run HTML.
- Sessions: sessions in a worktree you just created show up without restarting or refreshing the app.
- Sessions: archiving and unarchiving stays inside the current instance and workspace (thanks to @alexandrereyes).
- Sessions: starting OpenChamber from a folder that is not your project, your home folder for instance, no longer floods you with "not a git repository" errors that could stop sessions and projects from loading (thanks to @makeittech).
- Settings/Skills: renaming a skill keeps its instructions and supporting files. The rename action only shows for skills OpenChamber can safely move (thanks to @makeittech).
- Usage: Kimi for Coding counts usage correctly whether the provider reports what you used or what is left (thanks to @makeittech).
- Sidebar: a worktree shared by two projects appears once (thanks to @makeittech).
- Sidebar: session titles no longer clip at the ends of their rows.
- Chat: clicking an apply_patch result opens the file you clicked instead of always the first one (thanks to @nabsiddiqui).
- Agents/CLI: creating a session in a new worktree no longer reports a timeout while the worktree is still being created.
- Desktop/Linux: terminals and OpenCode start with the right shell arguments in AppImage installs, so zsh works again (thanks to @makeittech).

## [1.17.2] - 2026-08-01

### New

- **Sessions:** move a root session and all its sub-sessions into a new worktree from the session header menu.
- Desktop: the active session header has a menu with rename, share, export, archive, delete, and copy ID. A share link lands on your clipboard as soon as it is created.
- UI: OpenChamber, in dark and light, is the new default theme.
- Files: Settings → General has an Auto-save switch. Binary, PDF, and Office files are left out of it (thanks to @makeittech).
- Desktop/Linux: a Window Controls Style setting switches between classic rectangular buttons and macOS-style traffic lights (thanks to @kydorn).

### Improvements

- **Mobile:** the app navigates by two swipe drawers now. The left one lists sessions across projects and lets you rename, archive, or delete with a swipe; the right one holds Changes, Files, Terminal, Notes, and MCP. Tapping the title in the header opens recents with live status, and a cold launch reopens your last session or shows a connect screen when it cannot.
- Performance: the first session after startup opens faster, because background requests no longer get in front of the message load (thanks to @yulia-ivashko).
- Terminal: switching terminal tabs keeps the connection instead of building it again on every open (thanks to @makeittech).
- Chat: a tool description shows the glob pattern when the tool was given one.
- Sidebar: a session with an agent working shows a live activity dot even while the sidebar is collapsed (thanks to @pascalandr).

### Fixes

- Git/Diff: symlinks show as links in the diff instead of dumping the content of the file they point at.
- Chat: clicking the padding around the composer puts the cursor in the text (thanks to @IbrahimKhan12).
- Chat: the `/` menu lists a skill once when a command shares its name (thanks to @IbrahimKhan12).
- Usage: every Z.ai usage window shows up in the usage view.
- VS Code: per-session auto-accept answers permission requests as they arrive when it is turned on.
- Desktop: sticky session headers in the sidebar stop blinking and jumping while pages change (thanks to @ChangeHow).

### Misc

- Desktop/Windows: Windows ARM64 builds are available (thanks to @airtaxi).

## [1.17.1] - 2026-07-29

### New

- Behavior: an optional setting trims about 40% off OpenCode's built-in system prompt for the build and plan agents. It takes effect after OpenCode restarts, and it is not meant for custom build or plan definitions.

### Improvements

- **Chat tools:** a Bash card shows output while the command is still running, in a pane of fixed height that follows new lines until you scroll away. The timer keeps counting to the real end instead of stopping at 300 seconds.
- Chat: a slash-command starter picks up whatever you already typed in the draft and passes it as the command's arguments.
- Usage: an OpenAI business account shows the spend limit you configured for Codex (thanks to @jrandiny).
- Desktop: bundled OpenCode updates together with OpenChamber, with no separate update to accept (thanks to @yulia-ivashko).
- Desktop/Linux: the AppImage tray menu has Show, Hide, and Close, and "Open in" shows the icons of the apps it found (thanks to @makeittech).

### Fixes

- OpenCode: a chat recovers when OpenCode goes quiet mid-response, and managed OpenCode stops restarting in a loop during a brief connection problem.
- Session goals: a goal started from a slash command, a scheduled task included, runs the command's full instructions.
- Chat: a history you loaded to the end stops offering "Load older" after a refresh.
- Chat: messages you removed by reverting stay gone after you send the next message.
- Mobile: image previews load over the private relay.
- Settings: subpanels keep a visible vertical scrollbar and lose the horizontal one (thanks to @sergiofspedro).

## [1.17.0] - 2026-07-28

### New

- **Agents:** through the OpenChamber tool, an agent on a managed local instance can create, send to, fork, inspect, and wait for sessions, make an isolated worktree, and manage scheduled tasks. A new Schedule a Task starter walks you through setting one up from chat.
- **Context panel:** Changes, pull requests, files, terminal, notes, plans, previews, and side chats live in one resizable panel with a rail to switch between them. The pull-request view shows checks and comments as they land, and a failed check or a comment can go straight into a chat draft.
- CLI: new `session`, `schedule`, `projects`, and `models` commands.
- Chat: text selected from a Markdown code block keeps its fences, language, and block structure when you add it to the composer or start a session with it (thanks to @ChangeHow).
- Settings: an option hides starter suggestions on the new-session screen.
- Usage: Crof and NeuralWatt quotas are tracked, with subscription kWh, separate key-allowance windows, and a credits balance to fall back on (thanks to @kydorn).
- Desktop/Linux: official AppImage builds for x64 and arm64, with in-app updates, frameless window controls, minimize to the system tray, launch at login, several windows at once, and "Open in" for the apps it finds installed (thanks to @BestSithInEU, @jibanez-staticduo, @makeittech).

### Improvements

- **Sidebar:** sessions sit in Recent and per-project zones, grouped by worktree or flat. Scheduled tasks, archived sessions, multi-run, and worktree management open as full pages from the sidebar.
- Chat composer: what you type renders as you type it, with Markdown emphasis, attention lines, file and agent mentions, slash commands, snippets, attachment citations, and `~path` references. A file mention can be edited in place, and the mobile composer grows with its content.
- Chat/Permissions: sending a message while a permission prompt is open denies what is pending in the session and its subagents, then queues your message for the next turn (thanks to @tomzx).
- Chat/Subagents: a subagent chat can be prompted while direct subagent prompting is on, even before the parent session has loaded.
- Mobile/iOS: push notifications go through Apple's production service by default (thanks to @natheihei).

### Fixes

- Chat: jumping to a message in a long conversation lands on the right one even when the rows above it have not been drawn yet.
- Chat: code blocks stop shifting lines and merging into nearby text while they render, and copied code keeps its original text (thanks to @ChangeHow).
- Small Model: GitHub Copilot models use the API they support, so summaries, goal audits, commit messages, and other Small Model actions work with models that have no Chat Completions (thanks to @jakoss).
- Desktop/Linux: the app no longer freezes or crashes now and then while a chat streams with the system tray on (thanks to @kydorn).
- Desktop/Linux: a missing update manifest counts as "no update" instead of failing, and updater errors show in About and the sidebar (thanks to @BestSithInEU, @jibanez-staticduo, @makeittech).
- Mobile/iOS: notifications reach development builds installed from Xcode. The app works out which Apple push environment it is in, so sandbox and TestFlight or App Store installs both get them.
- Mobile/Android: tapping the terminal opens the keyboard, typing and backspace work with Android keyboards, and closing a focused terminal leaves the app responsive.
- Shortcuts: double-Escape can no longer be primed while the current session is not the active one.

## [1.16.3] - 2026-07-22

### New

- **Chat attachments:** attach Office and OpenDocument files (`.docx`, `.pptx`, `.xlsx`, `.odt`, `.odp`, `.ods`). Their text and the embedded images OpenChamber can read are pulled out before the message goes off.
- **Sessions/Worktrees:** move an idle root session, its sub-sessions, and your uncommitted changes into a new worktree.
- Chat attachments: more source-code formats, notebooks, HAR files with credentials and cookies stripped, SVG and Draw.io drawings, and HEIC/HEIF images. The composer warns you when the chosen model may ignore an attachment type.
- Desktop: start straight into a saved remote instance, a URL, or a pairing link, with no local OpenCode and no local server.
- Scheduled Tasks: a task can start with permission auto-accept on. Its permission and Run as goal controls are the same compact toggles as in the chat composer.
- Desktop/macOS: a setting hides the menu bar item.

### Improvements

- **Performance:** opening and switching sessions in a big workspace puts the selected and visible chats first.
- Chat: an assistant turn shows model, agent, thinking level, duration, and time together in its footer, and replies split by a hidden system or subagent prompt read as one turn.
- Sidebar: projects are ordered by hand by default. A sorting choice you made yourself stays as it is.
- Desktop/Windows: SSH remote instances connect through native Windows OpenSSH. Password login and port forwarding run in hidden background processes, and a failed connection shows the SSH error itself.
- Mobile/Terminal: opening the terminal in a mobile browser or PWA focuses the input and raises the keyboard with no second tap (thanks to @bashrusakh).

### Fixes

- Performance: a failed refresh keeps the session list you had, a parent session no longer vanishes when its sub-sessions load first, and session data stays inside its own instance, project, and worktree.
- Chat: the working indicator names the model actually writing the reply, streaming at the bottom no longer jitters, and a new user message finishes its entry animation instead of snapping into place.
- Chat/Tools: attachments returned by plugin and custom tools stay visible after streaming and refreshes, with the same image previews and file chips as your own attachments (thanks to @FrostiDrinks).
- Sessions/Worktrees: creating a worktree recovers when an earlier Git operation left the repository locked.
- VS Code and Cursor: opening a chat no longer crashes when the editor webview lacks its usual messaging APIs, and a closed editor tab stops receiving late streaming messages (thanks to @makeittech).
- VS Code: the active workspace is worked out before saved state is restored, so a project outside the editor workspace cannot replace it.
- Context Panel: a slow file-open request no longer yanks the panel back to that file after you picked another tab.

## [1.16.2] - 2026-07-18

### New

- **Terminal:** terminal sessions are rebuilt on Web, Desktop, and Mobile. They draw faster, keep their scrollback after a reconnect, and get Unicode and full-screen programs right.
- **Pinned messages:** pin a user or assistant message and its text comes back to the agent after the conversation is compacted.
- Terminal: pick the shell and whether it starts as a login shell, restart a session, and attach the selected output to the chat.
- Terminal: a theme change applies to open terminals right away.
- Mobile: a full-screen terminal workspace with touch scrolling and selection, quick keys, and Ctrl and Alt input.
- Sessions: a new draft or session stays with the project selected in the sidebar, including workspaces with nested or sibling projects (thanks to @bashrusakh).
- Session goals: goal details show which model ran the latest successful evaluation.

### Improvements

- Settings: every page uses the same responsive layout, and navigation is grouped into OpenChamber, Workspace, OpenCode, and Library.
- Settings: a save failure is shown in the page header.
- Settings: agent tool permissions separate inherited rules from explicit ones and list session-granted rules on their own (thanks to @makeittech).

### Fixes

- Chat: when creating a session fails, the new-session draft stays open with the prompt you submitted.
- Session goals: an audit waits while direct subagents are still working.
- Small Model: provider API keys given through environment variables or files work for summaries, goal audits, and the rest of the Small Model features.
- Small Model: Gemini 3 Flash models use the thinking setting they support.
- VS Code: per-session permission auto-accept works again, survives an extension restart, and covers subagent sessions while an OpenChamber view is open.
- Mobile/Android: an update download picks the APK when the release also ships an Android App Bundle.

## [1.16.1] - 2026-07-14

### New

- **Prompt Navigator:** an optional marker rail beside desktop chats. Hover a marker to preview that prompt, click to jump to it, or give it a shortcut in Keyboard Shortcuts settings (thanks to @makeittech).
- Chat/Subagents: "Open subtask" works for nested subagents in the side-panel chat, and a Parent action takes you back to the previous subagent (thanks to @ameshkov).

### Improvements

- Chat: a shell-mode command card updates its status and output while the command runs, and highlights the command and its output.
- Small Model: a custom OpenAI-compatible provider uses the base URL and API key from your OpenCode configuration (thanks to @ameshkov).

### Fixes

- **Performance:** a large session sidebar stays responsive while chats stream, including setups with many projects, worktrees, and sessions.
- Chat: opening a long chat after an empty or aborted agent turn no longer reloads bigger and bigger parts of its history.
- Chat/Subagents: a task card follows its own subagent when several run at once, so its activity and "Open subtask" no longer point at another session.
- Sessions: a temporary project lookup failure no longer drops worktree groups from the sidebar.

## [1.16.0] - 2026-07-13

### New

- **Session goals:** arm the target button in the composer and your next prompt becomes a [goal](https://docs.openchamber.dev/session-goals/). The session keeps working on it by itself, and a small model audits every finished turn, until the goal is done, blocked, or past its optional token budget.
- Session goals: the loop runs on the server, so a goal keeps going with the app closed and survives a restart.
- Session goals: a strip above the composer shows progress, with pause and resume.
- Session goals: a goal can also start from the plan-implement dialog, from a scheduled task with "Run as goal", or from the "Craft a Goal" starter and the `/craft-goal` command.
- Session goals: while a goal runs, one notification when it settles replaces the per-turn "ready" notifications.
- Chat: you can prompt a subagent session directly. Open a subagent from the context panel and send it follow-up messages. Turn it on in settings.
- Settings: an editor font size setting for the code editor (thanks to @bashrusakh).
- Usage: OpenCode Go usage is tracked.
- Files: the file viewer has a markdown preview toggle (thanks to @greghaynes).
- Sidebar: projects can be sorted several ways, with a direction toggle (thanks to @bashrusakh).

### Improvements

- Permissions: per-session auto-accept lives on the server, so a session keeps auto-accepting tool calls with the app closed and after a server restart, and subagent sessions inherit it.
- Permissions: auto-accept can be turned on for a draft before the first message (thanks to @bashrusakh).
- Settings: chat visual settings are grouped into labeled sections (thanks to @bashrusakh).
- Command palette: fuzzy search covers projects alongside sessions and files (thanks to @bashrusakh).
- Editor: "Open in" recognizes VS Code Insiders.
- Remote access: the phone's launch screen names the device it is connecting to.

### Fixes

- **Remote access:** connecting over the relay is much faster, with no wait on a stale local address that could take around 20 seconds on a phone away from home. When your computer gets a new local IP, paired devices learn it over the relay and return to the local network on their own, with no re-pairing.
- Remote access: running several OpenChamber instances on one machine no longer lands paired devices on a random one, which was behind the intermittent "Unable to reach server" errors on paired phones.
- Chat: a queued message sends when the session is already idle instead of waiting forever (thanks to @bashrusakh).
- Chat: a pending agent question stays answerable after a server restart (thanks to @bashrusakh).
- Chat: a renamed session keeps its new title instead of flickering back to the old one (thanks to @bashrusakh).
- Sidebar: pinned sessions survive a refresh, and the file tree stays expanded while it refreshes (thanks to @bashrusakh).
- Usage: Codex quota windows show the right reset times.
- GitHub: PR and issue context resolves against the source repository when you work in a fork (thanks to @bashrusakh).
- Notifications: session errors and subagent completions arrive on desktop, web, and mobile.
- Agents: saving agent settings from the UI keeps custom YAML frontmatter fields (thanks to @bashrusakh).
- Windows: a difference in drive letter casing no longer splits one project into duplicates (thanks to @bashrusakh).
- Mobile: the sessions sidebar opens right away instead of taking many seconds on some devices (thanks to @tomzx).
- Mobile: renaming a saved instance keeps its connection working. The stored access token was being lost on edit.
- Mobile: on Android 15 the app no longer draws under the status bar.
- Security: a request that fakes local host headers to look like same-machine traffic is rejected.

## [1.15.0] - 2026-07-10

### New

- **Remote access:** the new [private relay](https://docs.openchamber.dev/private-relay/) reaches your instance from anywhere over an end-to-end-encrypted tunnel, with no open ports and no third-party tunnel. It switches on when you pair a device over it and switches off when no paired device uses it (thanks to @yulia-ivashko).
- **Mobile:** the iOS and Android apps are open for testing. Join the [iOS beta on TestFlight](https://testflight.apple.com/join/5ek6GU1E) or take the Android APK from the [latest release](https://github.com/openchamber/openchamber/releases/latest). Scan the QR code from "Add a device" on your server to connect.
- Mobile: the app moves between your home Wi-Fi and the private relay on its own, carrying the open session with it, with no re-pairing.
- **Pairing:** the redesigned ["Add a device"](https://docs.openchamber.dev/connect-devices/) dialog asks where the device will be used, Anywhere, Home network only, or This computer only, then shows a big QR code with a copyable link and closes itself once the device connects (thanks to @yulia-ivashko).
- Pairing: a link is a single-use code that expires and is redeemed when the device connects (thanks to @yulia-ivashko).
- Chat/Tools: every tool call expands to show its input, result, and errors, including MCP, plugin, and custom tools. Read and Skill stay compact links to their files.
- Chat/Tools: a JSON result opens in a navigable summary view with linked URLs and expandable nested data, next to the tree and raw JSON views.
- Mobile: iPad gets a split layout with a sessions sidebar that stays open and a resizable Changes/Files sidebar.
- Mobile: the app checks for OpenChamber updates itself, and Android shows a download toast.
- Mobile: a saved instance shows a live Connected status with the connection it is using.
- Desktop: a saved server keeps every connection its pairing link carried, going direct on your network and falling back to the relay away from it, including in a new window and after a restart.
- Desktop: Windows builds can start at login and minimize to the system tray (thanks to @achcyano).
- Projects: each project can set its own default model (thanks to @makeittech).
- Diff: a Last turn mode shows only what the latest turn changed.
- Chat: changed-file chips from the latest turn open that snapshot; chips from older turns stay read-only.
- Chat: code blocks can show line numbers that stay aligned while text streams in.
- Settings: a Wrap Code Block Lines setting in Settings → Chat controls how long lines wrap.
- Devices: the "Connect to this server" list shows each paired device with a live status, Connected · Local network or Relay, and a platform badge for iOS, Android, macOS, Windows, or Linux.

### Improvements

- Desktop: the servers list in Settings shows whether each server is reachable right now, and importing a pairing link is the main way to add one.
- Desktop: the header dropdown for instance, usage, and MCP is now built from cards, with usage grouped per provider, a colored status line and ping per host, and MCP servers together in one card.
- Desktop: switching to a host that was already checked happens straight away.
- Devices: a paired phone or desktop is named after the server's hostname, and the name you type when creating the link labels the device in the server's list.
- Chat: Mermaid diagrams have zoom controls (thanks to @c-w-xiaohei).
- Chat/Tools: an expanded file-edit or patch result has a button per file to open the diff or jump to the first changed line in the editor.
- Context Panel: raw message rows keep their token and time columns aligned and no longer show shortened message IDs.

### Fixes

- Desktop: host statuses stay put between openings and no longer flash "Unknown".
- Devices: re-pairing a device or re-entering its password updates the entry it already has instead of adding a duplicate.
- Chat/Thinking: reasoning parts stay separate and in the order they happened, and a collapsed preview no longer ends with empty HTML comments.
- Chat: with Sticky User Header on, a user message no longer floats over earlier messages in a long conversation.
- Chat: a message that timed out or lost the connection after OpenCode accepted it stays in the conversation instead of being marked failed.
- Mobile: files picked from the composer are attached even when the composer switches between its compact and expanded layouts while the picker is open.
- Browser: a link clicked inside an embedded browser tab keeps the tab on the page it navigated to.
- Server: remote clients with non-ASCII characters in a project path can connect again (thanks to @FanFan4204).
- UI: closing the right sidebar after resizing no longer leaves its old width behind.

## [1.14.1] - 2026-07-07

### New

- **Chat:** a finished reply can show a short recap and a suggested next message. Each one has its own setting.
- Settings: a Small Model setting picks the model that writes recaps, suggestions, and other helper text.
- Voice: read-aloud can summarize long text with the Small Model before speaking it.
- Chat: the timeline dialog loads older messages when the session history is not fully fetched yet.

### Improvements

- Notes/Todos: adding selected chat text to a note summarizes it with the Small Model.
- Git/GitHub: commit messages and pull-request text are written by the Small Model from settings.
- Chat: file references with a line range like `src/file.ts:10-20` are clickable (thanks to @Catan).
- Mobile: the dictation transcript grows the composer the same way typed text does.

### Fixes

- Git/Diff: opening a changed file jumps to the first changed line.
- Mobile: the composer keeps focus when the keyboard opens.
- Mobile: iOS PWA safe areas, keyboard overlays, and the connection check on app resume behave correctly.
- Desktop: a password-protected instance opened from the desktop app or a browser gets the right unlock screen.
- VS Code: favorite models stay saved after the extension restarts (thanks to @Catan).
- VS Code: closing Settings returns to the view you came from (thanks to @Catan).

## [1.14.0] - 2026-07-05

### New

- **Voice: dictate straight into the composer.** The mic shows a live transcript with a volume meter and timer while you speak. When you stop, you can cancel it, insert the text, or insert and send.
- **Mobile: a compact composer.** While the keyboard is closed the composer shrinks to a single bar, with a round new-session button beside it. Tap the bar to expand it and open the keyboard, or tap the mic to dictate.
- Voice: speech-to-text runs on your machine. Pick a model in Settings → Voice and it downloads on demand: Parakeet for English and 25 European languages, or Whisper for a lighter multilingual option.
- Voice: dictation can use any OpenAI-compatible Whisper endpoint instead of a local model.
- Voice: a shortcut turns dictation on and off, mod+alt+v by default, and you can change it.
- Voice: read-aloud can speak with a local Kokoro voice, in any of 11 English voices.
- Voice: a new "Enable voice input" toggle in Settings → Voice hides the composer mic.
- Mobile: drag the handle above the composer to write in a fullscreen editor. Swipe down to shrink it back or to dismiss the keyboard.
- Mobile: the attachment menu and the new-session project and branch pickers open as bottom sheets with search.
- Mobile: a button at the top of a long conversation loads older history, and it goes away once everything is loaded.

### Improvements

- Voice: read-aloud starts speaking a long reply after about a sentence.
- Voice: the Voice settings page is simpler. One read-aloud toggle owns all the playback options.
- Mobile: the model and agent selectors sit in a row above the message text.
- Mobile: the slash-command, file, agent, skill and snippet autocompletes are sized for touch. They can grow up to the top of the chat, row icons line up, and picking a command keeps the keyboard open.
- Mobile: loading older messages keeps your scroll position steady, on every platform.
- UI: long lists across the app scroll more consistently.
- Desktop: the app uses your own OpenCode install when you have one. The bundled CLI runs only when no OpenCode is installed anywhere on the machine.

### Fixes

- **Desktop: a local instance with a UI password and LAN access opens again.** It no longer gets stuck on "Auth required" and an unreachable-server screen, including when the server is bound to 0.0.0.0.
- Chat: the stop button aborts a session running in a different project or worktree. Those aborts used to do nothing at all.
- Windows: OpenCode installed via npm launches from paths with spaces such as C:\Program Files\nodejs, a binary path pasted with quotes around it works, and the app also looks in the system-wide npm prefix and Scoop's shims.
- Voice: a failed transcription keeps its audio, so you can retry it or accept the partial text.
- Mobile: a phone browser on a password-protected instance shows the password unlock page again, after 1.13.9 broke it.
- Mobile: the branch and worktree picker on the new-session screen lists every worktree right after a cold start.
- Mobile: the GitHub connection is recognized without re-running the connect flow.
- Mobile: returning to the app no longer flickers the session list.
- Mobile: the chat and composer ride the keyboard in one smooth motion, long conversations included.
- Mobile: bottom sheets slide in cleanly while the keyboard dismisses.
- Mobile: the text cursor stays where you left it when the keyboard opens.
- Mobile: starter suggestions on the new-session screen step aside while the keyboard is up.
- Mobile: switching instances clears the previous instance's sessions from the list.
- Mobile: scrolling an autocomplete list no longer bounces the page behind it.
- Mobile: in a phone browser the composer stays above the keyboard on the new-session screen and in the fullscreen editor.
- Mobile: opening the app shows the logo while it connects, with no flash of an unreachable-server error.

## [1.13.9] - 2026-07-02

### New

- **Mobile: the native iOS and Android apps are in the repo**, ahead of the mobile release. This round polished saved connections, password unlock, QR-code connection scanning, push notifications, iOS widgets, app resume, and native layout details.
- Desktop: the app ships with an OpenCode CLI, and you can point it at your own CLI path in settings instead.
- Desktop: a remote OpenChamber instance can carry custom headers, which is what Cloudflare Access-style setups need. Settings and environment variables still win over them.
- Desktop: a Keep awake setting stops the computer from sleeping while the app is running.

### Fixes

- Desktop: an SSH remote instance with a saved UI password opens straight after the tunnel connects, with no second trip through the unlock screen.
- Chat: late-loading tool content, subagent content and streaming Thinking blocks no longer pull the conversation away from the latest message or fight your scrolling.
- Chat: an embedded JSON example in a message stays text and no longer renders as a generated-result card.
- Sync: a chat wakes up properly after an idle reconnect, instead of leaving sessions stuck as busy.
- VS Code: clearing an optional agent field removes it from the agent config, where it used to save a `null`.
- VS Code: the extension looks past OpenCode desktop app installs when it hunts for the standalone OpenCode CLI.

## [1.13.8] - 2026-06-29

### New

- **Chat: choose what Enter does mid-reply.** A Follow-up behavior setting in Settings → Chat either steers your message into the agent's current turn or queues it until the turn finishes. It takes over from the old queue-mode toggle (thanks to @bashrusakh).

### Improvements

- Sessions: deleting a worktree group from the sidebar, or permanently deleting an archived session, now takes its subagent sessions with it (thanks to @bashrusakh).

### Fixes

- **Startup: the app is usable right away.** Launching it no longer hangs for around 20 seconds before you can open a session, load a diff, or send a message. GitHub pull request status checks were holding the connection to the server.
- **OpenCode: your own OpenCode is left alone.** When one is already running, whether the TUI, `opencode serve`, or a daemon on port 4096, the app starts its own server. This clears the "OpenChamber could not finish initialization" error and stops the app from opening or closing your OpenCode as it starts and quits.
- OpenCode: to connect to an external OpenCode on purpose, set `OPENCODE_HOST`, `OPENCODE_PORT`, or `OPENCODE_SKIP_START`.
- Sessions: clicking a session inside a worktree group keeps it selected, with no jump to the project's first session while the sidebar catches up (thanks to @bashrusakh).
- Sync: a connected but quiet session, say an agent running a long tool call, stops kicking off a background refresh every 15 seconds (thanks to @tomzx).

## [1.13.7] - 2026-06-28

### Improvements

- Mobile: the model and agent buttons in the composer are borderless and cleaner, show the provider logo beside the model name, and cut long names with an ellipsis.
- Mobile: in the model picker the thinking-variant control is plain text with a chevron, and each row's controls line up.

### Fixes

- **CLI: `openchamber update` works again.** A missing helper had broken the command.
- Providers: the Add provider form stays open while provider data refreshes or you pick a model in the background. It used to snap back to an existing provider.
- Chat: with tool calls such as Bash and Edit expanded by default, scrolling no longer twitches, and slow scrolling no longer jumps past several messages.
- Mobile: in a long conversation, older messages load before you reach the very top, and fast scrolling no longer leaves blank gaps where messages vanish until you scroll back.
- Mobile: interface labels, including the model and agent selectors, are back to their old size after 1.13.6 shrank them too much.

## [1.13.6] - 2026-06-28

### New

- **Desktop/macOS: the Dock icon can carry a badge** counting chats with unseen activity. A new Appearance setting turns it off.

### Improvements

- Chat: scrolling stays steady while you send, queue, stream, switch sessions, and load older messages.
- Context Panel: a chat tab is named after the session, and the chat you are looking at is marked as seen.

### Fixes

- Chat: picking a skill you installed from the slash command menu runs the skill and pulls in its content. It used to drop the skill name in as plain text.
- Context Panel: the Browser and Preview tabs stop piling up duplicate auth tokens in their URLs after reloads or navigation.

## [1.13.5] - 2026-06-27

### Fixes

- CLI: a global web install starts again instead of crashing as soon as a tunnel command loads ngrok.
- CLI: `openchamber update` works again.
- CLI: starting a tunnel works again with managed-local setup prompts, with a port picked for a second instance, and with a server the CLI started for you.
- GitHub: OpenChamber finds the upstream of a forked repository again.
- Usage: Google quota is shown again.

## [1.13.4] - 2026-06-27

### New

- **Reviews:** the Review changes dialog can run a review loop on its own. A banner in the chat opens the review sessions it starts, or stops them.
- Japanese: the interface is available in Japanese (thanks to @yuchi0531).
- Japanese: the documentation is available in Japanese (thanks to @yuchi0531).
- Chat: drag a queued message to move it up or down the queue (thanks to @makeittech).
- Shortcuts: you can pick your own key for opening the model selector (thanks to @makeittech).

### Improvements

- Models: the model picker keeps your provider groups open and in the order you put them, and Shift+Delete drops a model from recents (thanks to @makeittech).
- Git: a commit message or pull request written from a draft session now comes from the real chat session (thanks to @bashrusakh).
- CLI: startup and status commands check the port before treating a running process as your OpenChamber server.

### Fixes

- Chat: sending a message closes an open question, so the composer no longer keeps the answered prompt on screen (thanks to @tomzx).
- Chat: a conversation pinned to the bottom stays still after you send, and opening an older session lands on the latest message right away.
- Worktrees: a message sent to a brand new worktree session waits for the session and arrives (thanks to @bashrusakh).
- Agents: editing an agent on an external OpenCode server no longer says it saved when it did not (thanks to @makeittech).
- Providers: the add-provider form keeps the provider you picked (thanks to @IbrahimKhan12).

## [1.13.3] - 2026-06-24

### New

- **Git:** a Git identity can sign your commits with SSH.
- Agents: agent settings have thinking variant, temperature, and top-p controls (thanks to @bashrusakh).

### Improvements

- Agents: clearing temperature or top-p removes the override (thanks to @bashrusakh).
- Git: pushing from the Git view syncs first, so fewer pushes come back rejected.
- Settings: your font size and padding apply inside the VS Code extension too (thanks to @Sin991114).

### Fixes

- Chat: picking one of your own skills from the slash menu runs the skill instead of typing its name into the message (thanks to @IbrahimKhan12).
- Chat: a code block in your own message keeps characters like `<` and `->` (thanks to @bashrusakh).
- Chat: Arrow Up opens prompt history again when the cursor sits at the start of the composer.
- Chat: pasting text with an `@` in it no longer pops up file mentions (thanks to @charpeni).
- Chat: switching sessions or loading older messages no longer jumps the conversation backward or makes it wobble (thanks to @herjarsa).
- Sessions: a new session stays with the project or folder you picked (thanks to @bashrusakh).
- Sessions: pinned sessions and folders stay in the sidebar when a session list comes back empty (thanks to @bashrusakh).
- Settings/Models: per-model visibility and sibling model choices stay saved (thanks to @attilaszasz).
- Settings/Skills: the skills catalog reloads after you change catalog settings (thanks to @gokulkgm).
- Providers: disconnecting a provider from settings works.
- Usage: MiniMax M3 and Token Plan usage read the provider's current responses again (thanks to @baruchvitorino).
- Files: downloading a file with non-Latin characters in its name keeps the name (thanks to @FanFan4204).
- Startup: managed OpenCode processes left over from a crash are cleaned up on the next start.
- CLI: a leftover server PID file no longer makes the CLI treat an unrelated process as OpenChamber.
- Mobile: subagent chevrons no longer sit on top of a long session title (thanks to @weixiang1862, @lilyzhaun).
- Mobile: sessions are grouped by their exact folder (thanks to @weixiang1862, @lilyzhaun).

## [1.13.2] - 2026-06-18

### Improvements

- **Chat:** long conversations and big session lists stay smooth while a reply streams in (thanks to @bashrusakh).
- Startup: the app starts faster, it no longer waits for the default OpenCode config.

### Fixes

- Chat: the last words of a streamed reply are no longer cut off (thanks to @IbrahimKhan12).
- Chat: paragraphs in a reply have space between them again (thanks to @foundryseven).
- Files: HTML, image, and PDF previews stay open instead of asking for authentication every minute or so (thanks to @bashrusakh).
- Startup: your manual and per-folder model choices survive a restart.

## [1.13.1] - 2026-06-17

### New

- **Scheduled Tasks:** the task editor takes Cron expressions. It checks the expression as you type, offers example chips, and shows the next four runs (thanks to @tomzx).
- Chat: click a Mermaid diagram in a message to open it fullscreen and pan or zoom around it.
- Security: a self-hosted instance keeps search engines out with noindex headers and a robots.txt.

### Improvements

- Chat: pinned welcome starters are on screen as soon as a new draft session opens.
- Chat: the context usage indicator is a round progress ring, with the same colors, in every workspace header.
- Chat: embedded chat views and context panel previews follow your theme.
- Files: the file editor, Plan View, and the Skills page highlight more languages.
- Startup: providers and agents load faster.
- Right Sidebar: switching tabs redraws less of the rest of the screen (thanks to @bashrusakh).

### Fixes

- Chat: an amount like `$50` stays an amount. Only `$$...$$` and `\(...\)` are read as math.
- Chat: a reply full of code no longer freezes the page while it highlights.
- Chat: on Android, the session status button responds to taps.
- Sessions: the app no longer crashes at startup when you have many sessions in folders.
- Agents: deleting a built-in agent leaves it in place and explains why, instead of quietly disabling it.
- Agents: deleting an agent whose definition is missing shows an error instead of doing nothing.
- Notifications: desktop notifications no longer arrive twice.
- Notifications: reasoning text is left out of the notification body.
- Sessions: the session list loads steadily with Windows paths and with several requests at once.
- Diagnostics: duplicate health-check URLs are gone.

### Misc

- CLI: the installer needs Node.js 22, and it says what to do when it cannot read your version.

## [1.13.0] - 2026-06-15

### New

- Files: added dedicated PDF files previews mode.
- Files: added an optional docked files editor toolbar (thanks to @robertoberto).
- Git/Diff: individual diff hunks can now be staged, unstaged, or discarded directly from the Changes view via `git apply`.
- Git/Diff: added a review flow for starting a review from current changes.
- GitHub: GitHub settings can now use credentials from the `gh` CLI when available (thanks to @tomzx).
- Desktop: you can now open developer tools from the Help menu.
- Sessions: new draft sessions now start from the default model and agent instead of inheriting the previous session's selection, and fall back to OpenCode's own `default_agent` (and its model) when no OpenChamber default is set.
- Startup: the model and agent now appear faster on the initial draft — config loads under the project key up front (no reload when the draft opens) and the agent list is fetched once instead of per consumer.

### Improvements

- Security: LAN and remote browser access now require a UI password before the server will start.
- Desktop: if LAN access was enabled without a password, the app now starts locally and asks for a password before turning LAN access back on.
- Chat: file paths inside fenced code blocks are now clickable, including line and column targets (thanks to @robertoberto).
- Chat: context breakdowns now show message previews and cache hit rates (thanks to @robertoberto, @raz123).
- Chat/Performance: long conversations now use virtualized rendering to keep large histories responsive.
- Chat: custom-answer question textareas resize more steadily while typing (thanks to @bigcoder84).
- Chat/Input: Arrow Up moves the cursor inside multi-line drafts again instead of always opening prompt history.
- Files: file operations now use the active workspace directory more consistently (thanks to @tomzx).
- Sessions: session menus now include a delete action (thanks to @ShogunPanda).
- Sessions: selected rows now highlight across the full sidebar gutter.
- Comments: inline file/diff comment drafts now stay in place when focus changes.
- Git/Diff: redesigned the Changes diff view with faster multi-file rendering, expandable hunk separators, a full-file loading toggle, compact responsive controls, and a unified changed/staged context panel workflow.
- Settings/MCP: importing MCP snippets from OpenCode config works again (thanks to @youzini).
- Notifications: notification streams now stay connected more reliably behind proxies (thanks to @kostazol).
- Mobile: the empty Changes view keeps a close control visible (thanks to @lilyzhaun).
- Security: file previews and downloads now reject paths outside the allowed workspace unless access has been granted.
- Startup: cached settings and session state now appear earlier while the live API finishes connecting.
- VSCode: the extension opens faster with cached sessions, models, providers, and projects, then refreshes in the background.
- VSCode: sessions are now grouped under their workspace, with cleaner session rows and an archived-sessions toggle.

### Fixes

- Chat/Input: tab-completing a mention no longer changes the selected agent (thanks to @Quat3rnion).
- Chat/Mobile: collapsed tool cards now keep their tool icon visible, and reasoning/tool text no longer clips descenders.
- Sessions: deleting a parent session no longer brings deleted child sessions back into the sidebar (thanks to @panzeyu2013).
- Sessions: switching sessions no longer leaves the chat area blank in some cases (thanks to @panzeyu2013).
- Sessions: fixed a bug where a running session would briefly flicker as idle (in the sidebar, the send/stop button, and the status row) when the app is protected by a password.

## [1.12.4] - 2026-06-11

### New

- Chat: added `/handoff-review` to open a linked review session for the current workspace changes, with actions to send review feedback and implementation replies between the sessions.
- Chat/UI: added a setting to collapse long user messages.
- Chat: Mermaid diagrams can now be opened in a dedicated diagram editor (thanks to @nerdosaurus).
- Worktrees: creating a single new worktree session now opens the session immediately while worktree setup continues in the background.
- Settings: added search across settings pages.
- Files: added an editor Vim mode setting (thanks to @Champii).
- Desktop/macOS: added a menu bar tray with live session status, Mini Chat access, and a provider usage submenu.
- Desktop/macOS: added an optional vibrancy effect for the left sidebar.
- Mobile: refreshed session controls, worktree deletion flow, MCP controls, update flow, and usage tracking for new layout.
- Usage: added Cursor quota tracking.
- UI/Localization: added French interface translations and French documentation (thanks to @pascalandr).
- VSCode: added an action to archive all sessions from the extension (thanks to @jjdubski).
- VSCode: added multi-root workspace support, including workspace folder switching in the extension (thanks to @mmospanenko).

### Improvements

- Chat: `@agent` mentions in rendered messages now use the primary accent color.
- Chat: table copy actions now include a Markdown format option (thanks to @kjhq).
- Models: hidden models now stay hidden in multi-model selection controls (thanks to @kjhq).
- Multi-Run: creating isolated runs now opens sessions immediately while worktree setup continues in the background.
- Sessions: chat folder assignments now stay in place after reloads.
- Sessions: session, folder, project, and worktree rows now have right-click menus for their available actions.
- Settings/Agents: agent prompt and permission edits now stay saved after changes.
- Files: writes are now safer when saving through temporary files (thanks to @nerdosaurus).
- Git: changed-file folders now have a revert action (thanks to @kostazol).
- GitHub: issue and pull-request pickers now use server-side search for larger repositories (thanks to @tomzx).
- Voice: Plan and file preview markdown now include text-to-speech buttons, with a setting for reading selected text or the full document (thanks to @yangyaofei).

### Fixes

- Preview: inline module scripts are now rewritten in proxied HTML responses, fixing more Vite preview pages (thanks to @mdbetancourt).
- Desktop/macOS: startup no longer opens unnecessary folder prompts.
- Terminal/Mobile: touch scrolling in the terminal no longer conflicts with terminal input as often (thanks to @kostazol).

## [1.12.3] - 2026-06-05

### Improvements

- Startup: OpenCode health checks now work with OpenCode 1.15.x.

### Fixes

- Windows/Startup: WSL OpenCode installs are no longer detected or launched; install OpenCode natively on Windows and configure `opencode.cmd` or `opencode.exe` instead.
- Files: file trees now show directory loading errors with a retry action instead of leaving the folder empty, and slow Git ignore checks no longer block directory listings indefinitely.

## [1.12.2] - 2026-06-05

### New

- **Desktop/Windows: the Windows app is now available publicly, with full functionality parity across the app.**
- Projects: the Add Project directory picker now starts with hidden files off each time it opens.

### Improvements

- Tunnels: switching between Cloudflare and ngrok quick tunnels now replaces the active quick tunnel instead of reusing the previous provider.
- Tunnels: ngrok startup failures now show the ngrok or authtoken error returned during startup.
- Chat: prompts sent while creating or switching target sessions now stay attached to the intended project directory.
- VSCode: the extension now detects more Windows OpenCode installs from PATH, npm, Scoop, and Chocolatey.

## [1.12.1] - 2026-06-03

### New

- Chat: completed turns can now show changed-file chips with per-file additions and deletions, controlled by a new Chat setting.
- Sessions: recent sessions now stay visible inside project groups, and new or worktree sessions stay in the correct project/worktree group on desktop, mobile, and VS Code.

### Improvements

- Chat: LSP tool calls now show the operation, file, and cursor position more clearly, and JSON tool output can be toggled between formatted and raw views or copied.
- Chat: streaming messages now appear correctly after startup, and activity/status rows show for the active session.
- Chat/UI: sticky user-message headers are now off by default.
- Sessions: session titles update from live session events, and the app now consistently loads all existing OpenCode sessions.
- Settings/OpenCode: OpenCode CLI path, update-notification preference, keyboard shortcuts, and protected-session settings now stay saved after changes.
- UI/Time: the 12-hour/24-hour time preference now applies to chat timestamps, usage reset times, scheduled tasks, tunnels, passkeys, Git history, and pull-request dates.
- Settings/Files: the default file preview setting now lives with the Chat appearance settings and applies immediately to open file tabs.
- Desktop: Desktop tunnels now serve the full app UI instead of the headless page.
- Desktop: removed the legacy Tauri desktop path; Electron is now the only desktop runtime.

### Fixes

- Chat: completed responses no longer lose late-arriving summaries, token counts, errors, structured output, or changed-file details.
- Chat: question cards now show an error or no-longer-pending message when submit or dismiss fails instead of silently doing nothing.
- Chat: the first prompt in a new session no longer gets stuck before sending.
- Preview: embedded previews now rewrite inline module imports, fixing Vite React preview pages that load root-relative modules.
- Desktop: quitting the Desktop app now stops managed OpenCode processes more reliably, reducing leftover OpenCode processes after exit.

## [1.12.0] - 2026-06-03

### New

- Mobile: added a new mobile UI as the default, with an option in Settings to switch back to the previous layout; this is the foundation for the upcoming mobile app and is available to try now.
- Chat: added customizable draft welcome starters from commands and skills, including guided commands for planning, catch-up, debugging, and exploration.
- Chat: assistant answers now have a dialog for starting a new session from that answer.
- Web/Browser: added a Browser feature for opening websites in the web app and sharing annotations with screenshots to agents.
- Web/Remote Instances: added a headless web app mode, and remote instance switching now changes the OpenChamber API endpoint without loading the full remote UI.
- UI/Themes: added JetBrains Light and JetBrains Dark themes, and VS Code chat colors now map more closely to the active editor theme.

### Improvements

- Chat/UI: markdown-rendered user messages now preserve line breaks.

### Fixes

- Chat/Input: queued messages no longer auto-send before the active session is ready, and thinking-variant choices are preserved for generated messages.

## [1.11.7] - 2026-05-27

### New

- Git: commit history now includes a branch graph and commit-row actions in the history modal (thanks to @ermanhavuc).
- Desktop: added a launch-at-startup setting, and collapsed browser windows now keep their webview state.
- UI/Localization: added Traditional Chinese interface translations (thanks to @Jia35).
- Usage: added a setting to hide prediction rows on usage cards (thanks to @ermanhavuc).

### Improvements

- Notes/Todos: completed todos stay at the end of the list, and the send-to-session dialog has a cleaner model picker (thanks to @kostazol, @rghamilton3).

### Fixes

- Chat/Input: selecting an agent now switches to that agent's configured model, and malformed tool diffs no longer break chat rendering (thanks to @Adrian-Eckardt).
- Sessions: inline session renaming no longer exits immediately after focus changes (thanks to @youfch).
- VSCode: restored live streaming in the extension.

## [1.11.6] - 2026-05-25

### New

- Settings/Plugins: added a Plugins page for managing opencode plugins, with npm update checks and user/project scopes (thanks to @Quat3rnion).
- Tunnels: added Ngrok as a quick tunnel provider in the CLI and Desktop tunnel settings, with readiness checks (requires Ngrok cli and auth).
- Desktop: added optional password setting in OpenChamber sessions settings for the local Desktop server.
- Multi-Run: new multi-run sessions now appear in the session list immediately, and slash-command prompts are sent to the created run sessions correctly.

### Fixes

- Mobile: restored the new-session action in the session sidebar header.

## [1.11.5] - 2026-05-25

### New

- Sessions: session titles can now be renamed inline with a double-click (thanks to @robertoberto).
- Files: file search now shows the number of matches in the editor panel, and directory rows include a quick-add button (thanks to @attackonryan, @tomzx).
- Voice: OpenAI-compatible custom speech providers can now use API keys (thanks to @yangyaofei).

### Improvements

- Chat/Input: pending image attachments now show previews, sent image attachments can be cited from assistant messages, and markdown source mode highlights formatting while you type.
- Chat: queued messages now send to the session they were queued from, even if you switch sessions before they are sent.
- Git: changed files are split into staged and unstaged sections, and Git operations work correctly from repository subdirectories (thanks to @ShogunPanda, @kostazol).
- Settings/Skills: installed skills are discovered more accurately, skill files opened from tool messages now load correctly, and snippet names keep their canonical casing (thanks to @jkker, @isanchez404).
- Mobile/PWA: long-press tooltips work on touch screens, fullscreen panels keep the right header state, deleted or long-named files behave better in file lists, and Android PWA dialogs stay visible (thanks to @kostazol, @lilyzhaun).

### Fixes

- Chat/UI: chats keep following the latest response after final task summaries, activity reasoning no longer flashes before settling, and assistant timestamps stay visible on narrow layouts.

## [1.11.4] - 2026-05-22

### New

- Chat: added reusable snippets with `#` autocomplete in the composer and a Snippets settings page for global and project snippets with [opencode-snippets](https://github.com/JosXa/opencode-snippets) plugin compatibility.
- Multi-Run: runs can now be split into separate prompt/model groups, and Multi-Run prompts support command, file, agent, and snippet autocomplete (thanks to @tomzx).

### Improvements

- Desktop: Electron is now the desktop release target, with updated macOS menu actions for the right sidebar and terminal dock.
- UI: refreshed the desktop workspace shell with a full-width header, framed chat area, and smooth left/right sidebar open and close states.
- Chat: completed reasoning blocks stay collapsed without replaying the collapse animation when you reopen a session.
- Files: file search and mention results avoid mixing entries from similar query/cache keys (thanks to @isanchez404).
- VSCode: switching between chat sessions is less likely to stall on very large conversations.
- UI/Localization: refreshed Simplified Chinese terminology across the interface (thanks to @luojiyin).

### Fixes

- Voice: preview audio now stops and cleans up correctly when you stop playback or leave Voice settings (thanks to @isanchez404).

## [1.11.3] - 2026-05-19

### New

- Chat: slash command autocomplete now includes skills and clearer command/type badges.
- Updates/PWA: OpenCode update and PWA install prompts can now be dismissed without reappearing repeatedly (thanks to @robertoberto).

### Improvements

- Chat: question cards now include copy buttons for Markdown and JSON (thanks to @robertoberto).
- Chat: slash, file, skill, and agent autocomplete selection now stays steadier when using the keyboard or mouse.
- Chat: external links in messages now show favicons with better contrast, and skill links render correctly in user message rendered as markdown.
- Chat: multi-file tool diffs now render safely, including files with mixed line endings.
- Sessions: archived session lists handle large archives better, and sub-session expansion is kept separate between Recent and project sections (thanks to @vhqtvn).
- Sessions: deleting or archiving a parent session now shows a descendant count that matches what will actually be removed (thanks to @vhqtvn).
- Git: reverting a chat message now refreshes the Git changes view afterward.
- Terminal/Mobile: the terminal viewport now stays above the mobile keyboard more consistently (thanks to @Dav1dch).

### Fixes

- Notifications: browser and VS Code notifications work without duplicate alerts.
- Usage: added Wafer.ai quota tracking and removed the duplicate Zhipu usage provider entry (thanks to @bowber).

## [1.11.2] - 2026-05-18

### New

- Chat: thinking blocks can now be collapsed, and expanding tool details feels smooth (thanks to @ermanhavuc).
- Git: commit history can now show file diffs inline (thanks to @ermanhavuc).

### Improvements

- Chat: reverting or forking messages now keeps file attachments in place, with clearer undo/redo controls (thanks to @youfch, @ermanhavuc).
- Notes/Todos: context panel sizes are remembered, and todos can be reordered with drag and drop (thanks to @ermanhavuc).
- Git: branch history works better for local-only branches, and branch search fields accept typing again (thanks to @ermanhavuc).
- Sessions: root project sessions now show up correctly in the session switcher (thanks to @isanchez404).
- Skills: installed skills now match OpenCode's own skill list more closely.

## [1.11.1] - 2026-05-15

### New

- Multi-Run: added fusion for multi-run sessions.
- Multi-Run: added optional isolation and support for non-Git projects.
- Chat/Sessions: added a header session switcher with project, branch, diff, active, unread, and sub-session context.
- Desktop/Mini Chat: added session switching and the new-session shortcut to Mini Chat, while preserving user-selected sessions during startup.
- Updates/Usage: added a setting to disable OpenCode update notifications, and quota reset times now display in your local timezone.

### Improvements

- Chat/Subagents: opened subagent sessions read-only in the context panel and made subagent chats read-only.
- Chat/Shortcuts: made the agent-switching shortcut configurable and usable from the chat input/model picker.
- Preview: improved embedded preview proxying for absolute same-origin requests and WebSocket URLs, and avoided launching unrelated project actions when no dev-server action is detected.
- Chat/UI: sorted-mode tool paths animate consistently, and tooltip rendering is guarded defensively.
- Git: large change lists now display reliably, and branch selection stays hidden for non-Git draft sessions.
- Settings/Skills: the skills catalog now keeps the selected source label visible when switching sources (thanks to @kjhq).

## [1.11.0] - 2026-05-14

### New

- Updates/OpenCode: added in-app OpenCode update checks and upgrade actions.
- Voice: added local Whisper speech-to-text.

### Improvements

- Chat/Input: queued messages now auto-send one at a time in FIFO order, and model/agent selections persist across reloads (thanks to @lyxxx708, @chutastic).
- Chat/Performance: virtualized more timeline content, deferred heavy tool output, and improved scroll-to-bottom behavior.
- VSCode: improved chat sidebar command handoff, active-editor context updates, SSE cleanup, Agent Manager settings sync, and archived-session bulk delete reliability in the extension (thanks to @isanchez404, @jjdubski).
- Git: generalized repository provider handling beyond GitHub and made commit/PR generation more tolerant of JSON wrapped in assistant text.
- Terminal: rejected file paths as terminal working directories, preserved UTF-8 replay chunks, and cleaned up WebSocket/SSE listeners reliably during shutdown and reconnects (thanks to @isanchez404).
- Usage/Reliability: guarded quota percentages and reset timestamps defensively.

### Fixes

- Voice: synced speech recognition settings across devices and let server transcription finish processing audio when voice input stops (thanks to @kostazol).
- Chat/Permissions: restored `@agent` mentions in sent messages and parent-session auto-accept for child-session permissions.
- UI/Reliability: added smaller fixes for chunk-load recovery, locale retry behavior, stale attachment reads, scheduled tasks, session folders, and accessible Git/session controls (thanks to @isanchez404).

## [1.10.4] - 2026-05-09

### New

- Git/Worktrees: pull-request worktrees can now reuse an existing local branch when it matches the PR head.
- Settings/UI: improved keyboard and screen-reader support for resizable Settings navigation and collapsible sidebar groups (thanks to @isanchez404).

### Improvements

- Desktop/Mini Chat: improved Mini Chat session controls with current context usage in the compact header and a single header action that opens either the active session or current draft in Mini Chat.
- Chat/Input: model, variant, and agent labels collapse better on narrow widths.
- Terminal: cleaned up idle WebSocket connections and scoped SSE connection-open handling per retry attempt.
- Reliability/Sync: preserved message part update ordering (thanks to @isanchez404).

### Fixes

- Git: deduplicated lightweight and full status refreshes separately, preventing stale or mismatched Git updates during background polling (thanks to @isanchez404).
- Files: ignored stale file loads, guarded pending navigation, and stopped switching files when save fails.

## [1.10.3] - 2026-05-08

### New

- Desktop/Electron: added Mini Chat windows for focused conversations without the full workspace shell, including session/draft handoff back to the main window, always-on-top pinning, and quick access from the header, session list, command palette, and keyboard shortcuts.

### Improvements

- Desktop/Startup: show the splash window earlier while the local runtime starts.
- Chat/Scrolling: rebuilt auto-follow behavior for active responses.
- Chat/UI: tightened scroll-to-bottom behavior and code-block scrolling handoff.

### Fixes

- Chat/Scrolling: saved scroll positions restore consistently after session switches, hydration, and draft-to-session transitions.
- Chat/Input: fixed attachment-only queued sends, stale attachment restores, stale file-search results, autocomplete tab handling, and focusable removal controls (thanks to @isanchez404).
- Reliability/Sync: reduced stale and duplicate live-state updates across request arrays, retry metadata, streaming indicators, and session status events, cutting unnecessary rerenders and stuck activity states during long-running chats (thanks to @isanchez404).
- Files/Skills: ignored stale directory refreshes and outdated skills catalog/repo scans.
- Git/Terminal/Desktop: fixed sandbox database loading in ESM, forwarded lightweight Git status mode across runtimes, preserved Electron SSH desktop hosts when saving instances, and made terminal UTF-8 locale fallbacks platform-aware (thanks to @isanchez404, @liyiopener).
- UI/Reliability: added smaller polish fixes for mobile Settings Escape handling, Multirun model limits, text-selection cleanup, and upstream event-stream cancellation (thanks to @isanchez404).

## [1.10.2] - 2026-05-07

### New

- Projects: added repository cloning to the Add Project flow.

### Improvements

- Chat/Reliability: stabilized live turn rendering and session sync caches.
- Terminal: improved Android tablet keyboard handling, including control-key shortcuts, and kept app shortcuts from stealing focus while typing in the terminal (thanks to @Dav1dch).
- Terminal: set a UTF-8 locale for terminal sessions (thanks to @liyiopener).
- Usage: OpenRouter credit balances now avoid misleading percentage displays and use clearer labels across usage views (thanks to @zerone0x).
- Preview: improved embedded preview proxying with cleaner URL rewriting, fewer false-positive dev-server errors, steady navigation, and theme-aware preview frames.
- Notifications: suppressed inherited subagent completion notifications.
- VSCode: split the extension into a dedicated app root.

## [1.10.1] - 2026-05-06

### New

- Git: added one-click Sync and stash management, including stash access from a clean worktree.
- UI/Localization: added Polish interface translations, expanding language support for Polish-speaking users (thanks to @levy52).
- Sessions: added a quick archive action directly on session rows (thanks to @zoubenr).
- Files: added a manual save mode to the file editor.
- Chat/Timeline: added full-text timeline search across user, assistant, and tool messages in a session.
- Mobile/Terminal: added an opt-in keyboard resize mode and steady touch terminal input.

### Improvements

- Chat/Reliability: pending questions now survive session switches and directory eviction.
- VSCode/Reliability: aligned session status parsing and reconnect reconciliation (thanks to @vhqtvn).

### Fixes

- Git: improved sync safety and feedback with latest remote refs, clearer progress banners, less flicker during refresh, cleaner header controls, and better unavailable pull-request states.
- Terminal: restored focus back to terminal input after Ghostty element blur events.
- Startup/Reliability: configured OpenCode CLI paths are now validated before managed startup, with clearer errors for missing, non-executable, or app-bundle paths.
- Performance/Reliability: reduced duplicate app initialization, deferred heavier views, lowered local server status overhead, optimized markdown file-link detection, reduced sync recovery payloads, and suppressed expected missing-directory noise.

## [1.10.0] - 2026-05-05

### New

- Preview: added an embedded dev-server Preview pane for loopback apps, with authenticated proxying, Vite/HMR support, same-origin API request handling, and safer local dev-server shutdown (thanks to @wpbiggs).
- Preview: added preview console capture, DOM element inspection, annotation context, and Electron screenshot attachments.
- Projects/Terminal: added Auto-discover for local dev servers, background terminal startup, action-linked Preview reopen controls, and cleaner terminal tab styling (thanks to @wpbiggs).
- Settings/Behavior: added a dedicated Behavior page with global `AGENTS.md` configuration and response style presets.
- VSCode/Chat: added the currently open editor file to chat context (thanks to @daveotero).
- Onboarding/Updates/Mobile: added OpenCode CLI auto-detection during onboarding, cross-checks update prompts against npm, and improved iPad/tablet controls for fewer false update notices and smooth touch use (thanks to @IslamNofl).

### Improvements

- UI/Settings: improved settings scrolling, empty states, and button/overlay polish (thanks to @Yabuku-xD).
- GitHub/Git: improved fork-aware issue and pull-request listing, PR status handling, startup loading feedback, remote MCP headers, and long model ID handling (thanks to @corrm, @ricautomation, @yart).

### Fixes

- Chat/UI: added a wide layout option, steady scroll position across sessions and generated prompts, less flicker during streaming, and safer rendering for malformed message parts (thanks to @jwcrystal, @pasta-paul).
- Reliability/Streaming: reconnects now recover immediately after OS wake-from-sleep, long agent sessions avoid streaming hangs, concurrent sessions sharing the same provider are throttled more safely, and model metadata refreshes after OpenCode restarts (thanks to @jwcrystal, @pasta-paul, @Yabuku-xD).

## [1.9.10] - 2026-04-28

### New

- UI/Localization: added Korean interface translations and default new installs back to English when no language has been chosen (thanks to @An-jinu).
- VSCode/Windows: normalized Windows drive-letter paths in extension webviews and added MiniMax/Ollama quota support.

### Improvements

- Chat/Models: unified the model picker across desktop and mobile with a cleaner selection flow (thanks to @daveotero).
- Projects: improved the project directory picker with expandable pinned folders and better file/path handling.
- Chat/UI: improved split-response action placement, error-message alignment, tab close affordances, and overscroll behavior.

### Fixes

- Sessions/Sidebar: fixed stale session, folder, project, and worktree state after mutations, and polished pinned-session indicators (thanks to @corrm, @Yabuku-xD).
- Reliability/Startup: hardened managed OpenCode startup, preserved shell PATH reliably, ignored stale downgrade update prompts, and improved stream/proxy recovery with heartbeat support.

## [1.9.9] - 2026-04-26

### New

- UI/Localization: added a localization foundation with translated interface strings for Spanish, Brazilian Portuguese, Ukrainian, and Simplified Chinese.
- Settings/Appearance: added selectable interface and code fonts with 10 choices each.
- Chat/Workflow: added keyboard turn navigation, widened chat content, and introduced local workspace review and summarize slash commands.
- Files/Editor: added an "Open files in preview mode" setting and improved multi-file edit/diff safety (thanks to @daveotero).
- Desktop/Web/Mobile: improved Electron update restart behavior, PWA service-worker notifications, mobile keyboard handling, and the Add Project panel flow (thanks to @Jovines, @vhqtvn).

### Improvements

- Chat/Mobile: improved mention and autocomplete behavior with complete results, clearer active-tab scoping, and less context-switching while drafting prompts.
- Chat/Tasks: todo list progress now updates live as task status changes, and task/model status hints are steady during active runs (thanks to @Yabuku-xD).
- Reliability/Performance: improved cold start and streaming responsiveness with lazy-loaded heavy components, chunk-load recovery, lower re-render churn, and safer reconnect/local-stream recovery (thanks to @Yabuku-xD, @jwcrystal, @vhqtvn).

## [1.9.8] - 2026-04-22

### New

- Chat/Commands: added `/summary` slash command for a non-destructive session summary - optional topic hint after the command focuses the output, and the prompt is customizable under Settings: Magic Prompts.

### Improvements

- Settings/Sync: settings updates now sync reliably across clients, and sidebar session pagination is steady in larger workspaces.
- Sessions/Folders: folder changes now persist through server-backed endpoints.
- Notifications: permission notifications are now suppressed when auto-accept is enabled.
- UI: improved the bottom scroll shadow and hid the tasks row when there is no active work.
- Reliability/Desktop: improved live event-stream recovery after transient stalls, wait briefly before failing chat actions during reconnects, and persist Electron server logs for easier disconnect debugging.

### Fixes

- Sessions/Reliability: fixed parent-child session sync during reconnects and navigation (thanks to @jwcrystal).
- Chat/Files: improved changed-files handling in chat and restored quick file-open flows from pending changes (thanks to @jwcrystal).
- Desktop/macOS: System color mode now tracks OS theme changes, traffic-light controls stay visible after dock restore, and update restart/changelog handling is more reliable.

## [1.9.7] - 2026-04-22

### New

- Desktop: added an Electron desktop runtime in parallel with the current Tauri app, with Electron planned to become the default path in an upcoming release.
- Plans/Notes/Todos: added editable project plans from assistant messages, external plan upload, configurable planning magic prompts, and quicker note/todo handoff into new sessions or worktrees.
- Chat/Files: you can now drag files and folders from the file tree into chat, with improved `@folder` autocomplete (thanks to @youfch).
- Files/Git: added a file-change summary bar and auto-refresh for open files changed outside the app.

### Improvements

- Settings/MCP: improved MCP auth flow with better remote-config support and clearer diagnostics, and aligned config resolution with OpenCode behavior (thanks to @daveotero, @cyan).
- Reliability/Chat: hardened bootstrap and stream-connection recovery, preserved session/connect state, and reduced streaming UI churn.

### Fixes

- Sessions/UI: added bulk session selection in the sidebar and fixed pinned sessions (thanks to @yart).
- Git/Worktrees: improved branch/worktree reliability by allowing checkout with uncommitted changes, tightening worktree cache invalidation, and reducing incorrect remote prefetches (thanks to @jwcrystal, @jasonalsing).
- Web/PWA: added install orientation controls and fixed loopback-origin handling for web push notifications in local setups (thanks to @vhqtvn, @yart).

## [1.9.6] - 2026-04-17

### New

- Reliability/Streaming: switched live message events to a WebSocket-first transport with SSE fallback, added response compression, and hardened proxy/compression handling (thanks to @geekifan, @jwcrystal).
- Sessions/Scheduled Tasks: added scheduled task creation and management with locale-aware scheduling.
- Files: added a full Go to Line workflow (toolbar + shortcut + dialog) and a new Copy Relative Path action (thanks to @coldbrow).
- Chat/Export: added export session as Markdown and improved empty-state/export behavior (thanks to @coldbrow).
- Desktop: added quick open and a LAN access toggle, plus safer quit behavior around scheduled tasks (thanks to @An-jinu).
- Chat/Markdown: added LaTeX rendering support for clearer math and technical notation in messages (thanks to @ricautomation).

### Improvements

- Sessions/Worktrees: enforced session worktree isolation and tightened session-switch safety.
- Files: file trees now auto-refresh when files change outside the app (thanks to @jwcrystal).
- Settings/Skills: skills are now sorted within groups (thanks to @tomzx).

### Fixes

- Chat/Requests: restored blocking request visibility in sub-sessions, scoped auto-approve to the active session tree, and reduced noisy auto-approved notifications during multi-session work.

## [1.9.5] - 2026-04-14

### New

- Security/Auth: added passkey sign-in for protected instances and new 1-week/30-day session expiration options (thanks to @daveotero, @pm0u).
- Voice: added OpenAI-compatible custom server support for both text-to-speech and speech-to-text, including configurable TTS model/pitch/volume and stricter custom URL validation for safer setup (thanks to @ablepharus).

### Improvements

- Sync/Performance: optimized multi-session streaming with per-directory queues, event coalescing, and parts-gap recovery to keep live updates smooth under heavy activity (thanks to @jwcrystal).
- Sessions/UI: kept active sessions visible in Recent, auto-expanded parent groups when opening subagent sessions, and hid empty archived/folder sections (thanks to @jwcrystal).

### Fixes

- Chat/Tool Output: added an interactive tree viewer for structured outputs and fixed JSON quote rendering (thanks to @yaozhenghangma).
- Chat/Reliability: fixed question-tool content disappearing after refresh and hardened subagent/session recovery paths.
- Git/UI: restored Git changes panel visibility and sidebar sync (thanks to @jwcrystal).
- Desktop/Startup: delivered a more guided first-launch and smart recovery flow, plus startup and remote-window interaction fixes to reduce early-session friction (thanks to @jwcrystal).
- Usage: added Zhipu AI Coding Plan tracking and restored model-variant compatibility with older OpenCode runtimes (thanks to @cainiao1992, @Chi-square-test).

## [1.9.4] - 2026-04-07

### Improvements

- Chat/Performance: reduced streaming render churn across the app.
- Chat/Tool Output: LSP diagnostics now render directly in tool output (thanks to @yulia-ivashko).
- Usage: refreshed MiniMax CN coding-plan quota data (thanks to @nzlov).

### Fixes

- Settings/Magic Prompts: added a dedicated Magic Prompts page with editable templates for commit/PR generation, PR and issue reviews, failed-check/comment analysis, and merge/cherry-pick conflict resolution.
- Chat/Scrolling: fixed jumpy follow behavior and restored stable bottom-resume/live-compaction updates.
- Reliability/Streaming: improved reconnect, retry, and directory-aware event routing to reduce stuck session/subagent states after transient disconnects (thanks to @jwcrystal, @daveotero).
- Models: added defensive handling for missing model pricing/capability metadata (thanks to @Chi-square-test).
- Desktop/Performance: removed costly window translucency and reduced duplicate notification triggers for a cooler, less noisy desktop experience.
- Startup/Remote: restored remote provider startup behavior and tightened host/port detection to reduce false startup failures.

## [1.9.3] - 2026-03-01

### New

- VSCode/Files: added file stat support in the extension bridge (thanks to @geekifan).
- Chat/Models: added arrow-key navigation for thinking-mode selection in model controls (thanks to @daveotero).
- Files: added HTML preview support in the file viewer (thanks to @nguyenngothuong).
- Chat/JSON: added an interactive JSON tree viewer with collapse/expand controls and richer color cues for easier inspection of large structured outputs (thanks to @nguyenngothuong).

### Improvements

- Security/Chat: user messages now escape raw HTML by default (thanks to @kalac2232).
- Desktop/Performance: reduced Tauri shell CPU/GPU overhead during longer sessions.
- Sessions/Drafts: draft chat config now stays synced with the selected draft target directory.
- Chat: improved error message readability with clearer styling and safer word-wrapping (thanks to @nguyenngothuong).
- Desktop/Settings: window vibrancy now correctly controls macOS window transparency, and settings copy now clarifies when full transparency changes take effect.
- Reliability/Proxy: hardened OpenCode proxy header handling (including identity-encoding normalization, compression-header cleanup, hop-by-hop response-header stripping) and suppressed expected SSE close noise.
- Terminal/Reliability: switched terminal transport to a pure WebSocket path with fallback handling.

### Fixes

- Mobile/Settings: fixed lingering settings drawers and removed extra top spacing for a cleaner, less obstructed mobile layout (thanks to @Jovines).
- Git/Worktrees: fixed worktree detection and reset stale integration state when switching contexts.
- Reliability/Proxy: restored proxied chat event streaming.
- Usage/Providers: added ZhipuAI quota tracking and fixed MiniMax coding-plan and GitHub Copilot overusage calculations (thanks to @kalac2232, @baruchvitorino, @ebrainte).

## [1.9.2] - 2026-03-31

### New

- Worktrees/Multi-Run: added instant draft-first worktree creation and redesigned the multi-run launcher with a cleaner, faster flow for parallel runs.
- CLI/Server: added `--foreground` for process-manager deployments, made managed server hostname configurable, and added an explicit `--host` option with safer localhost defaults (thanks to @colinmollenhour, @rapidrabbit76, @yulia-ivashko).

### Improvements

- Chat/Performance: rebuilt live session sync and streaming updates to cut render churn, reduce CPU spikes, and keep long-running chats smooth and more stable across runtimes.
- VSCode/UI: polished the extension chat and sidebar with improved spacing, tooltips, a resizable sessions pane, and file-to-chat mention flows from Explorer.
- Models/Providers: improved custom provider model metadata loading and caching (thanks to @ZeppLu).
- Docker/Deployments: improved container defaults, including UID 1000 user behavior, non-fatal SSH key generation, and better localhost detection in container networking (thanks to @yulia-ivashko).

### Fixes

- Web/PWA: fixed manifest behavior behind Cloudflare Access (thanks to @arthurfiorette).

## [1.9.1] - 2026-03-20

### New

- Usage: added MiniMax Weekly quota provider support (thanks to @nzlov).

### Improvements

- Chat/GitHub: linked issues and pull requests now appear as user-message attachments and open reliably across runtimes.
- Settings/MCP: adding MCP servers now consistently respects user vs project scope, preventing user-scope entries from being written into project config files.
- VSCode/Reliability: managed server startup now imports login-shell environment values and normalizes Windows workspace paths.
- Sessions: sidebar lists now keep sessions visible in both Recent and Project sections for easier discovery (thanks to @nguyenngothuong).
- Files: file trees now refresh incrementally after create/rename/delete actions (thanks to @nguyenngothuong).
- Sessions/Worktrees: draft sessions now resolve the correct project when opened from worktree paths (thanks to @yulia-ivashko).

### Fixes

- Sessions/UI: restored Project Notes access in the sidebar, polished notes/todo editing, and fixed project action overlap.
- Desktop: improved stale server-process cleanup on startup and fixed external link opening behavior (thanks to @jwcrystal).

## [1.9.0] - 2026-03-20

### New

- Chat/Permissions: added a session-based permission auto-accept toggle and polished permission-shield visuals for quicker, clearer approval workflows.
- Git: refreshed history visuals and added clearer branch-boundary markers.
- Git: added remote removal from sync workflows and stabilized polling to reduce noisy background refreshes (thanks to @yulia-ivashko).
- Files: added debounced editor auto-save (thanks to @nguyenngothuong).

### Improvements

- UI/Navigation: delivered a major sidebar redesign with clearer hierarchy, unified action patterns, and improved session organization (thanks to @yulia-ivashko).
- Chat: reduced streaming CPU usage and background churn with steady turn rendering, debounced updates, and less storage thrash during long runs.
- Panels/UI: softened panel resize affordances and tightened service dropdown/layout spacing for a cleaner, less distracting workspace.
- Files: reworked search UI for searching in files.
- Desktop/macOS: lowered the minimum supported macOS version to Ventura (13.0), expanding compatibility on older systems (thanks to @craigharman).
- Updates/Reliability: unified update-check behavior across runtimes.

### Fixes

- Chat: fixed scroll-to-latest and timeline tracking behavior.
- Settings/UI: fixed settings scrolling on mobile, made outside-click closing immediate, and reduced settings load churn/CPU spikes.
- Reliability/Platform: improved Windows path/process behavior and restored macOS PTY/microphone compatibility.

## [1.8.7] - 2026-03-13

### Improvements

- CLI: hardened entrypoint detection across direct, symlinked, and shim-based launches to keep startup behavior consistent across package managers (thanks to @shekohex).
- Deployment/Docker: improved `docker run` startup behavior and entrypoint handling (thanks to @nzlov).

### Fixes

- CLI: fixed a startup regression in global npm/bun installs where wrapper or symlinked `openchamber` entrypoints could exit without output on commands like `--version` or `status`.
- Windows/Web: daemon startup and Git operations no longer flash extra console windows (thanks to @SergioChan).

## [1.8.6] - 2026-03-13

### New

- Chat/Settings: added richer chat render controls, including sorted/live behavior, compact live Activity previews, and options to keep Bash/Edit outputs open by default.
- Sessions/GitHub: overhauled sidebar session loading and GitHub PR tracking, and added a new minimal sidebar sessions mode on Desktop/Web.

### Improvements

- Tunnel/CLI: rebuilt tunnel workflows around clearer managed modes and provider-aware lifecycle commands, with safer startup checks, improved diagnostics, and cleaner CLI output for everyday remote access (thanks to @yulia-ivashko).
- Chat: completed a turn-based rendering pipeline that keeps streaming, activity rows, and tool progress more stable in long runs, with smooth auto-follow and fewer jumpy updates.
- Sessions: worktrees with active sessions now surface earlier in the sidebar (thanks to @GhostFlying).
- Projects/Desktop: project action inputs now submit with Enter, and Desktop settings now include a spell-check toggle for writing comfort (thanks to @DocterZed).
- Mobile/PWA: install metadata now honors orientation lock consistently.

### Fixes

- Chat: fixed narrow-layout send behavior for modified Enter shortcuts (thanks to @eengad).
- Chat: fixed queue-button behavior and focus-mode composer sizing.

## [1.8.5] - 2026-03-04

### Improvements

- Desktop: startup now opens the app shell much earlier while background services continue loading.
- VSCode: edit-style tool results now open directly in a focused diff view.
- UI/Theming: unified loading logos and startup screens across runtimes, with visuals that better match your active theme.
- Projects/UI: project icons now follow active theme foreground colors consistently.
- Reliability: improved early startup recovery.
- Mobile/PWA: respected OS rotation lock by removing forced orientation behavior in the web app shell (thanks to @theluckystrike).

### Fixes

- Desktop/macOS: fixed early title updates that could shift traffic-light window controls on startup.
- VSCode: cleaned up extension settings by removing duplicate display controls and hiding sections that do not apply in the editor environment.
- Chat: fixed focus-mode composer layout.
- Tunnel/CLI: fixed one-time Cloudflare tunnel connect links in CLI output for `--try-cf-tunnel` (thanks to @plfavreau).

## [1.8.4] - 2026-03-04

### New

- Chat: added clickable file-path links in assistant messages (including line targeting) (thanks to @yulia-ivashko).
- Chat: added a new `Changes` tool-output mode that expands edits/patches by default while keeping activity readable (thanks to @iamhenry).
- Chat/GitHub: added Attach menu actions to link GitHub issues and PRs directly in any session.
- Shortcuts/Models: added favorite-model cycling shortcuts (thanks to @iamhenry).
- Sessions: added active-project session search in the sidebar, with clearer match behavior and easier clearing during filtering (thanks to @KJdotIO).
- Mobile/Projects: added long-press project editing with a bottom-sheet panel and drag-to-reorder support (thanks to @Jovines).
- Web/PWA/Android: added improved install UX with pre-install naming and manifest shortcut updates (thanks to @shekohex).

### Improvements

- Chat: in-progress tools now appear immediately and stay live in collapsed activity view (thanks to @nelsonPires5).
- Chat: improved long user-message behavior in sticky mode with bounded height, internal scrolling, and cleaner action hit targets.
- Chat/Files: improved `@` file discovery and mention behavior with project-scoped search and more consistent matching.
- Worktrees/GitHub: streamlined worktree creation with a unified flow for branches, issues, and PR-linked sessions, including cleaner validation and faster branch loading.
- Files/Desktop: improved `Open In` actions from file views/editors, including app selection behavior and tighter integration for opening focused files (thanks to @yulia-ivashko).
- UI: interactive controls now consistently show pointer cursors.
- Security/Reliability: hardened terminal auth, tightened skill-file path protections, and reduced sensitive request logging exposure for safer day-to-day usage (thanks to @yulia-ivashko).

### Fixes

- Chat/Files: restored user image previews/fullscreen navigation and improved text-selection action placement on narrow layouts.
- Worktrees/Git: fixed branch/PR source resolution (including slash-named branches and fork PR heads).
- Git: fixed a PR panel refresh loop that could trigger repeated updates and unstable behavior in the PR section (thanks to @yulia-ivashko).

## [1.8.3] - 2026-03-02

### New

- Chat: added user-message display controls for plain-text rendering and sticky headers.
- Chat: model picker now supports collapsible provider groups and remembers expanded state between sessions.

### Improvements

- Chat/UI: overhauled the context panel with reusable tabs and embedded session chat (_beta_).
- Git: refined Git sidebar tab behavior and spacing, plus bulk-revert with confirmations for easier cleanup.
- Settings: reorganized chat display settings into a more compact two-column layout.

### Fixes

- Chat: improved code block presentation with cleaner action alignment, restored horizontal scrolling, and polished themed highlighting across chat messages and tool output (thanks to @nelsonPires5).
- Diff: added quick open-in-editor actions from diff views that jump to the first changed line.
- Git: fixed commit staging edge cases by filtering stale deleted paths before staging.
- Git/Worktrees: restored branch rename/edit controls in draft sessions when working in a worktree directory.
- Mobile/UI: fixed session-title overflow in compact headers (thanks to @iamhenry).

## [1.8.2] - 2026-03-01

### New

- Chat: added a new "Share as image" action (thanks to @Jovines).

### Improvements

- Updates: hardened the self-update flow with safer release handling and fallback behavior.
- Chat: improved message readability with cleaner tool/reasoning rendering and less noisy activity timing in busy conversations (thanks to @nelsonPires5).
- Desktop/Chat: permission toasts now include session context and a clearer permission preview (thanks to @nelsonPires5).
- Notifications/Voice: consolidated TTS and summarization service wiring for steady text-to-speech and summary flows (thanks to @nelsonPires5).

### Fixes

- VSCode: fixed live streaming edge cases for event endpoints with query/trailing-slash variants.
- Reliability: improved event-stream/session visibility handling when the app is hidden or restored.
- Windows: fixed CLI/runtime path and spawn edge cases to reduce startup and command failures on Windows (thanks to @plfavreau).
- Deployment: fixed Docker build/runtime issues (thanks to @nzlov).

## [1.8.1] - 2026-02-28

### Fixes

- Web/Auth: fixed an issue where non-tunnel browser sessions could incorrectly show a tunnel-only lock screen; normal auth flow now appears unless a tunnel is actually active.

## [1.8.0] - 2026-02-28

### New

- Desktop: added SSH remote instance support with dedicated lifecycle and UX flows (thanks to @shekohex).
- Projects: added project icon customization with upload/remove and automatic favicon discovery from your repository (thanks to @shekohex).
- Projects: added header project actions on Web and Mobile.
- Desktop: added dynamic window titles that reflect active project and remote context (thanks to @shekohex).
- Remote Tunnel: added tunnel settings with quick/named modes, secure one-time connect links (with QR), and saved named-tunnel presets/tokens (thanks to @yulia-ivashko).
- UI: added an expandable project rail with project names, a settings toggle, and saved expansion state for easier navigation in multi-project setups (thanks to @nguyenngothuong).
- UI/Files: added file-type icons across file lists, tabs, and diffs (thanks to @shekohex).
- Files: added a read-only highlighted view with a quick toggle back to edit mode (thanks to @shekohex).
- Deployment: added Docker deployment support with safer container defaults and terminal shell fallback (thanks to @nzlov).
- Usage: added MiniMax coding-plan quota provider support (thanks to @nzlov).
- Usage: added Ollama Cloud quota provider support (thanks to @iamhenry).

### Improvements

- Projects/Desktop: project actions can also open SSH-forwarded URLs.
- UI: expanded sprite-based file and folder icons across Files, Diff, and Git views (thanks to @shekohex).
- Files: markdown preview now handles frontmatter more cleanly.
- Chat: improved long-session performance with virtualized message rendering, smooth scrolling, and more stable behavior in large histories (thanks to @shekohex).
- Chat: enabled markdown rendering in user messages for clearer formatted prompts and notes (thanks to @haofeng0705).
- Chat: edit tools now use the same diff style as the dedicated Diff view (thanks to @shekohex).
- Chat: pasted absolute paths are now treated as normal messages.
- Chat: upgraded Mermaid rendering with a cleaner diagram view plus quick copy/download actions (thanks to @shekohex).
- Notifications: improved child-session notification detection to reduce missed or misclassified subtask updates (thanks to @Jovines).
- Reliability: improved Windows compatibility across git status checks, OpenCode startup, path normalization, and session merge behavior (thanks to @mmereu).

### Fixes

- Chat: fixed queued sends for inactive sessions.

## [1.7.5] - 2026-02-25

### New

- Web: added `OPENCODE_HOST` support (thanks to @colinmollenhour).

### Improvements

- UI: moved projects into a dedicated sidebar rail and tightened the layout.
- Sessions: reduced session-switching overhead to make chat context changes feel more immediate.
- Reliability/Auth: migrated session auth storage to signed JWTs with a persistent secret.
- Mobile/Chat: refined message spacing and removed the top scroll shadow for a cleaner small-screen reading experience (thanks to @Jovines).

### Fixes

- Chat: fixed an issue where messages could occasionally duplicate or disappear during active conversations.
- Mobile: pending permission prompts now recover after reconnect/resume instead of getting lost mid-run (thanks to @nelsonPires5).
- Web/Mobile: fixed in-app update flow in containerized setups.

## [1.7.4] - 2026-02-24

### New

- Chat: added fullscreen Mermaid preview, persisted default thinking variant selection, and hardened file-preview safety checks for a safer, more predictable message experience (thanks to @yulia-ivashko).
- Settings: added an MCP config manager UI to simplify editing and validating MCP server configuration (thanks to @nguyenngothuong).
- Files: added C, C++, and Go language support for syntax-aware rendering in code-heavy workflows (thanks to @fomenks).

### Improvements

- Settings: redesigned the settings workspace with flatter, more consistent page layouts.
- Settings: improved agents and skills navigation by grouping entries by subfolder for easier management at scale (thanks to @nguyenngothuong).
- Chat: draft text now persists per session, and the input supports an expanded focus mode for longer prompts (thanks to @nguyenngothuong).
- Sessions: expanded folder management with subfolders, cleaner organization actions, and clearer delete confirmations (thanks to @nguyenngothuong).
- Git/PR: moved commit-message and PR-description generation to active-session structured output.
- Chat Activity: improved Structured Output tool rendering with dedicated title/icon, clearer result descriptions, and more reliable detailed expansion defaults.
- Notifications/Voice: moved utility model controls into AI Summarization as a Zen-only Summarization Model setting.
- Mobile: refreshed drawer and session-status layouts (thanks to @Jovines).
- Desktop: improved remote instance URL handling (thanks to @shekohex).

### Fixes

- Chat: improved streaming smoothness and stability with buffered updates and runtime fixes.

## [1.7.3] - 2026-02-21

### New

- Settings: added customizable keyboard shortcuts for chat actions, panel toggles, and services (thanks to @nelsonPires5).
- Sessions: added custom folders to group chat sessions, with move/rename/delete flows and persisted collapse state per project (thanks to @nguyenngothuong).

### Improvements

- Notifications: improved agent progress notifications and permission handling to reduce noisy prompts during active runs (thanks to @nguyenngothuong).
- UI: unified clipboard copy behavior across Desktop app, Web app, and VS Code extension.
- Reliability: improved startup environment detection by capturing login-shell environment snapshots.
- Reliability: refactored OpenCode config/auth integration into domain modules for steady provider auth and command loading flows (thanks to @nelsonPires5).

### Fixes

- Diff/Plans/Files: restored GitHub-style inline comments (thanks to @nelsonPires5).
- Terminal: restored terminal text copy behavior (thanks to @shekohex).

## [1.7.2] - 2026-02-20

### New

- UI: added Plan view in the context sidebar panel for quicker access to plan content while you work (thanks to @nelsonPires5).

### Improvements

- Chat: question prompts now guide you to unanswered items before submit.
- Chat: improved streaming activity rendering and session attention indicators.
- Reliability: provider auth failures now show clearer re-auth guidance when tokens expire (thanks to @yulia-ivashko).

### Fixes

- Chat: fixed auto-send queue to wait for the active session to be idle before sending.
- Settings: model variant options now refresh correctly in draft/new-session flows, avoiding stale selections.

## [1.7.1] - 2026-02-18

### New

- Chat: added a shell mode triggered by leading `!`, with inline output visibility/copy.

### Improvements

- Chat: slash commands now follow server command semantics (including multiline arguments).
- Chat: improved delegated-task clarity with richer subtask bubbles, better task-detail rendering, and parent-chat surfacing for child permission/question requests.
- Chat: improved `@` mention autocomplete by prioritizing agents and cleaning up ordering.
- Skills: discovery now uses OpenCode API as the source of truth with safer fallback scanning.
- Skills: upgraded editing/install UX with better code editing, syntax-aware related files, and clearer location targeting across user/project .opencode and .agents scopes.
- Maintenance: removed deprecated GitHub Actions cloud runtime assets and docs to reduce setup confusion (thanks to @yulia-ivashko).

### Fixes

- Mobile: fixed accidental abort right after tapping Send on touch devices.

## [1.7.0] - 2026-02-17

### New

- UI: added a context overview panel with token usage, cost breakdown, and raw message inspection to make session debugging easier.

### Improvements

- Chat: improved live streaming with part-delta updates and smarter auto-follow scrolling.
- Chat: Mermaid diagrams now render inline in assistant messages, with quick copy/download actions for easier sharing.
- Sessions: project icon and color customizations now persist reliably across restarts.
- Reliability: managed local OpenCode runtimes now use rotated secure auth and tighter lifecycle control across runtimes.
- Git/GitHub: improved backend reliability for repository and auth operations (thanks to @nelsonPires5).

## [1.6.9] - 2026-02-16

### New

- Sessions: added a persistent project notes and todos panel (thanks to @gsxdsm).
- Sessions: introduced the ability to pin sessions within your groups for easy access.
- Settings: added a configurable Zen model for commit messages generation and summarization of notifications (thanks to @gsxdsm).
- Usage: added NanoGPT quota support and hardened provider handling (thanks to @nelsonPires5).

### Improvements

- **UI: redesigned the workspace shell with a context panel, tabbed sidebars, and quicker navigation across chat, files, and reviews.**
- UI: compact model info in selection (price + capabilities) (thanks to @nelsonPires5).
- Diff: improved large diff rendering and interaction performance for smooth reviews on heavy changesets.
- Worktrees: shipped an upstream-first flow across supported runtimes (thanks to @yulia-ivashko).
- Git: improved pull request branch normalization and base/remote resolution to reduce PR setup mismatches (thanks to @gsxdsm).
- Reliability: startup now auto-detects and safely connects to an existing OpenCode server.

### Fixes

- Chat: fixed file attachment issues and added exceeded-quota information.
- Desktop: restored desktop window geometry and position (thanks to @yulia-ivashko).
- Mobile: fixes for small-screen editor, terminal, and layout overlap issues (thanks to @gsxdsm, @nelsonPires5).

## [1.6.8] - 2026-02-12

### New

- Chat: added drag-and-drop attachments with inline image previews.

### Improvements

- Chat: improved agent/model picking with fuzzy search across names and descriptions.
- Usage: corrected Gemini and Antigravity quota source mapping and labels (thanks to @gsxdsm).
- Usage: when using remaining-quota mode, usage markers now invert direction to better match how remaining capacity is interpreted (thanks to @gsxdsm).

### Fixes

- Sessions: fixed a sidebar issue where draft input could carry over when switching projects.
- Chat: improved quick navigation from the sessions list by adding double-click to jump into chat and auto-focus the draft input; also fixed mobile session return behavior (thanks to @gsxdsm).
- Desktop: fixed project selection in opened remote instances.
- Desktop: fixed opened remote instances that use HTTP (helpful for instances under tunneling).

## [1.6.7] - 2026-02-10

### New

- Voice: added built-in voice input and read-aloud responses with multiple providers (thanks to @gsxdsm).
- Git: added multi-remote push selection and smarter fork-aware pull request creation to reduce manual branch/remote setup (thanks to @gsxdsm).
- Usage: added usage pace and prediction indicators in the header and settings (thanks to @gsxdsm).
- Desktop: added multi-window support with a dedicated "New Window" action for parallel work across projects (thanks to @yulia-ivashko).

### Improvements

- UI: refreshed header and settings layout, improved host switching, and upgraded the editor for smooth day-to-day navigation and editing.

### Fixes

- Diff/Plans: fixed comment draft collisions and improved multi-line comment editing in plan and file workflows (thanks to @nelsonPires5).
- Notifications: stopped firing completion notifications for comment draft edits to reduce noisy alerts during review-heavy sessions (thanks to @nelsonPires5).
- Settings: added confirmation dialogs for destructive delete/reset actions to prevent accidental data loss.
- Reliability: fixed message loading edge cases, stabilized voice-mode persistence across restarts, and improved update flow behavior across platforms.

## [1.6.6] - 2026-02-09

### New

- Desktop: added an `Open In` button to open the current workspace in Finder, Terminal, and supported editors with remembered app preference (thanks to @yulia-ivashko).
- Git: added push/pull with remote selection, plus in-app rebase/merge flows with improved remote inference and clearer conflict handling (thanks to @gsxdsm).
- Notifications: added smarter templates with concise summaries (thanks to @gsxdsm).

### Improvements

- Desktop: redesigned the main workspace with a dedicated Git sidebar and bottom terminal dock.
- Header: combined Instance, Usage, and MCP into one services menu.
- Git: reorganized the Git workspace with improved in-app PR workflows.
- Files: improved editing with breadcrumbs, better draft handling, smooth editor interactions, and more reliable directory navigation from file context (thanks to @nelsonPires5).
- Sessions: improved status behavior, faster mobile session switching with running/unread indicators, and clearer worktree labels when branch name differs (thanks to @Jovines, @gsxdsm).
- Terminal: improved input responsiveness with a persistent low-latency transport for steady typing (thanks to @shekohex).

### Fixes

- Usage: added per-model quota breakdowns with collapsible groups, and fixed provider dropdown scrolling (thanks to @nelsonPires5, @gsxdsm).
- Mobile: fixed chat input layout issues on small screens (thanks to @nelsonPires5).
- Reliability: fixed OpenCode auth pass-through and proxy env handling to reduce intermittent connection/auth issues (thanks to @gsxdsm).

## [1.6.5] - 2026-02-06

### New

- Settings: added an OpenCode CLI path override.
- Chat: added arrow-key prompt history and an optional setting to persist input drafts between restarts (thanks to @gsxdsm).
- Diff/Plans: added inline comment drafts (thanks to @nelsonPires5).
- Sessions: you can now rename projects directly from the sidebar, and issue/PR pickers are easier to scan when starting from GitHub context (thanks to @shekohex, @gsxdsm).
- UI: added Vitesse Dark and Vitesse Light theme presets.

### Improvements

- Chat: thinking/reasoning blocks now render consistently, and justification visibility settings now apply reliably (thanks to @gsxdsm).
- Worktrees: improved worktree flow reliability, including cleaner handling when a worktree was already removed outside the app (thanks to @gsxdsm).
- Terminal: improved Android keyboard behavior and removed distracting native caret blink in terminal inputs (thanks to @shekohex).
- Reliability: improved OpenCode binary resolution and HOME-path handling across runtimes for steady local startup.

## [1.6.4] - 2026-02-05

### New

- Chat: select text in messages to quickly add it to your prompt or start a new session (thanks to @gsxdsm).
- Diff/Plans: add inline comment drafts (thanks to @nelsonPires5).
- Git: improved macOS SSH agent support for smooth private-repo auth (thanks to @shekohex).

### Improvements

- Desktop: switch between local and remote OpenChamber instances, plus a thinner runtime.
- Mobile: split Agent/Model controls and a quick commands button with autocomplete (Commands/Agents/Files) for easier input (thanks to @Jovines, @gsxdsm).
- Terminal/Syntax: font size controls and Phoenix file extension support (thanks to @shekohex).
- Usage: expanded quota tracking with more providers (including GitHub Copilot) and a provider selector dropdown (thanks to @gsxdsm, @nelsonPires5).
- GitHub: PR description generation supports optional extra context (thanks to @nelsonPires5).

### Fixes

- VSCode: improved Windows PATH resolution and cold-start readiness checks to reduce "stuck loading" for sessions/models/agents.
- Web: fixed missing icon when installing the Android PWA (thanks to @nelsonPires5).

## [1.6.3] - 2026-02-02

### Improvements

- Web: improved server readiness check to use the `/global/health` endpoint.
- VSCode: improved server health check with the proper health API endpoint and increased timeout for steady startup (thanks to @wienans).

### Fixes

- Web: added login rate limit protection to prevent brute-force attempts on the authentication endpoint (thanks to @Jovines).
- Settings: dialog no longer persists open/closed state across app restarts.

## [1.6.2] - 2026-02-01

### New

- Usage: new multi-provider quota dashboard to monitor API usage across OpenAI, Google, and z.ai (thanks to @nelsonPires5).
- Terminal: added tabbed interface to manage multiple terminal sessions per directory.
- Files: added multi-file tabs on desktop and dropdown selector on mobile (thanks to @nelsonPires5).
- UI: introduced a token-based theming system, 18 themes with light/dark variants, and custom user themes from `~/.config/openchamber/themes`.

### Improvements

- Settings: now opens in a windowed dialog on desktop with backdrop blur.
- Diff: optimized stacked view with worker-pool processing and lazy DOM rendering for smooth scrolling.
- Worktrees: workspace path now resolves correctly when using git worktrees (thanks to @nelsonPires5).

### Fixes

- Projects: fixed directory creation outside workspace in the Add Project modal (thanks to @nelsonPires5).

## [1.6.1] - 2026-01-30

### New

- UI: update dialog now includes the changelog.
- Terminal: added optional on-screen key bar (Esc/Ctrl/arrows/Enter) for easier terminal navigation.
- Notifications: added "Notify for subtasks" toggle to silence child-session notifications during multi-run (thanks to @Jovines).
- Worktrees: starting new worktree sessions now defaults to HEAD when no start point is provided.
- Git: commit message generation now includes untracked files and handles `git diff --no-index` comparisons reliably (thanks to @MrLYC).

### Improvements

- Mobile: revamped chat controls on small screens with a unified controls drawer (thanks to @nelsonPires5).
- Reliability: improved event-stream reconnection when the app becomes visible again.
- Desktop: improved macOS window chrome and header spacing, including steady traffic lights on older macOS versions (thanks to @yulia-ivashko).

### Fixes

- Chat: added Stop button to cancel generation mid-response.

## [1.6.0] - 2026-01-29

### New

- Chat: added message stall detection with automatic soft resync.

### Improvements

- Git: PR picker now validates local branch existence and includes a refresh action.
- Git: worktree integration now syncs clean target directories before merging.
- VSCode: session activity status now updates reliably even when the webview is hidden.
- Web: session activity tracking now works consistently across browser tabs.

### Fixes

- Chat: fixed "Load older" button behavior in chat with proper pagination implementation.
- Diff: fixed memory leak when viewing many modified files; large changesets now lazy-load for smooth performance.
- Reliability: plans directory no longer errors when missing.

## [1.5.9] - 2026-01-28

### New

- UI: Files, Diff, Git, and Terminal now follow the active session/worktree directory, including new-session drafts.

### Improvements

- Worktrees: migrated to the OpenCode SDK worktree implementation; sessions in worktrees are now completely isolated.
- Git: integrate worktree commits back to a target branch with commit previews and guided conflict handling.
- Files: toggle markdown preview when viewing files (thanks to @Jovines).
- Files: open the file viewer in fullscreen for focused review and editing (thanks to @TaylorBeeston).
- Plans: switch between markdown preview and edit mode in the Plan view.

### Fixes

- Web: plan lists no longer error when the plans directory is missing.

## [1.5.8] - 2026-01-26

### New

- Plans: new Plan/Build mode switching support with dedicated Plan content view with per-session context.
- Web: iOS safe-area support for the PWA header.
- Activity: added a text-justification setting for activity summaries (thanks to @iyangdianfeng).

### Improvements

- GitHub: sign in with multiple accounts and smooth auth flow.
- Chat/UI: linkable mentions, better wrapping, and markdown/scroll polish in messages.
- Skills: ClawdHub catalog now pages results and retries transient failures.
- Mobile: improved layout for attachments, git, and permissions on small screens (thanks to @nelsonPires5).

### Fixes

- Diff: fixed Chrome scrolling in All Files layout.
- Reliability: file lists and message sends handle missing directories and transient errors better.

## [1.5.7] - 2026-01-24

### Improvements

- GitHub: PR panel supports fork PR detection by branch name.

### Fixes

- GitHub: Git tab PR panel can send failed checks/comments to chat with hidden context; added check details dialog with Actions step breakdown.
- Web: GitHub auth flow fixes.

## [1.5.6] - 2026-01-24

### New

- Sessions: start new sessions from GitHub issues with seeded context (title, body, labels, comments).
- Sessions: start new sessions from GitHub pull requests with PR context baked in (including diffs).

### Improvements

- GitHub: connect your account in Settings with device-flow auth to enable GitHub tools.
- Git: manage pull requests in the Git view with AI-generated descriptions, status checks, ready-for-review, and merge actions.

### Fixes

- Mobile: fixed CommandAutocomplete dropdown scrolling (thanks to @nelsonPires5).

## [1.5.5] - 2026-01-23

### Improvements

- Navigation: URLs now sync the active session, tab, settings, and diff state for shareable links and reliable back/forward (thanks to @TaylorBeeston).
- Settings: agent and command overrides now prefer plural directories while still honoring legacy singular folders.
- Skills: installs now target plural directories while still recognizing legacy singular folders.
- Web: improved push subscription handling across multiple windows.

### Fixes

- Web: push notifications no longer fire when a window is visible, avoiding duplicate alerts.

## [1.5.4] - 2026-01-22

### New

- Chat: new Apply Patch tool UI with diff preview for patch-based edits.
- Web: added Background notifications for PWA.

### Improvements

- Files: refreshed attachment cards and related file views for clearer context.
- Settings: manage provider configuration files directly from the UI.
- UI: updated header and sidebar layout for a cleaner, tighter workspace fit (thanks to @TheRealAshik).

### Fixes

- Diff: large diffs now lazy-load to avoid freezes (thanks to @Jovines).
- Reliability: connect to external OpenCode servers without auto-start and fixed subagent crashes (thanks to @TaylorBeeston).

## [1.5.3] - 2026-01-20

### New

- Settings: new memory limits controls for session message history.
- Chat: new Activity view in collapsed state, now shows latest 6 tools by default.

### Improvements

- Files: edit files inline with syntax highlighting, draft protection, and save/discard flow.
- Files: toggles to show hidden/dotfiles and gitignored entries in file browsers and pickers (thanks to @syntext).
- Chat: smooth session switching with more stable scroll anchoring.
- Git: generated commit messages now auto-pick a gitmoji when enabled (thanks to @TheRealAshik).
- Performance: faster filesystem/search operations and general stability improvements (thanks to @TheRealAshik).

### Fixes

- Chat: fixed message copy on Firefox for macOS (thanks to @syntext).
- Appearance: new corner radius control and restored input bar offset setting (thanks to @TheRealAshik).

## [1.5.2] - 2026-01-17

### New

- Sessions: added branch picker dialog to start new worktree sessions from local branches (thanks to @nilskroe).
- Sessions: added project header worktree button, active-session loader, and right-click context menu in the sessions sidebar (thanks to @nilskroe).
- Git: added gitmoji picker in commit message composer with cached emoji list (thanks to @TaylorBeeston).
- UI: added one-click diagnostics copy in the About dialog.

### Improvements

- Sessions: improved worktree delete dialog with linked session details, dirty-change warnings, and optional remote branch removal.
- Chat: optimized message loading for opening sessions.
- VSCode: tuned layout breakpoint and server readiness timeout for steady startup.
- Reliability: improved OpenCode process cleanup to reduce orphaned servers.

## [1.5.1] - 2026-01-16

### Fixes

- Desktop: fixed orphaned OpenCode processes not being cleaned up on restart or exit.
- OpenCode: fixed a crash when reloading configuration.

## [1.5.0] - 2026-01-16

### New

- UI: added a new Files tab to browse workspace files directly from the interface.
- Git Identities: added "default identity" setting with one-click set/unset and automatic local identity detection.
- VSCode: added responsive layout with sessions sidebar + chat side-by-side when wide, compact header, and streamlined settings.

### Improvements

- Diff: enhanced the diff viewer with mobile support and the ability to ask the agent for comments on changes.
- VSCode: improved server management to ensure it initializes within the workspace directory with context-aware readiness checks.
- Web: the server now automatically resolves and uses an available port if the default is occupied.

### Fixes

- Web/VSCode: fixed orphaned OpenCode processes not being cleaned up on restart or exit.
- Stability: fixed heartbeat race condition causing session stalls during long tasks (thanks to @tybradle).
- Desktop: fixed commands for worktree setup access to PATH.

## [1.4.9] - 2026-01-14

### New

- VSCode: added session editor panel to view sessions alongside files.
- Diff: added stacked/inline diff mode toggle in settings with sidebar file navigation (thanks to @nelsonPires5).

### Improvements

- VSCode: improved server connection reliability with multiple URL candidate support.
- Upload: increased attachment size limit to 50MB with automatic image compression to 2048px for large files.

### Fixes

- Mobile: fixed iOS keyboard safe area padding for home indicator bar (thanks to @Jovines).

## [1.4.8] - 2026-01-14

### New

- Git Identities: added token-based authentication support with ~/.git-credentials discovery and import.
- Settings: consolidated Git settings and added opencode zen model selection for commit generation (thanks to @nelsonPires5).
- Web Notifications: added configurable native web notifications for assistant completion (thanks to @vio1ator).
- Stability: added graceful shutdown handling for the server process (thanks to @vio1ator).

### Improvements

- Chat: sidebar sessions are now automatically sorted by last updated date (thanks to @vio1ator).
- UI: todo lists and status indicators now hide automatically when all tasks are completed (thanks to @vio1ator).
- Reliability: improved project state preservation on validation failures (thanks to @vio1ator) and refined server health monitoring.

### Fixes

- Chat: fixed edit tool output and added turn duration.

## [1.4.7] - 2026-01-10

### New

- Skills: added ClawdHub integration as built-in market for skills.

### Fixes

- Web: fixed issues in terminal.

## [1.4.6] - 2026-01-09

### New

- Chat: added question tool support with a rich UI for interaction.

### Improvements

- VSCode/Web: switched OpenCode CLI management to the SDK.
- Input: removed auto-complete and auto-correction.
- Shortcuts: switched the agent cycling shortcut from Shift+Tab back to Tab.

## [1.4.5] - 2026-01-08

### New

- Chat: added support for model variants (thinking effort).
- Skills: added autocomplete for skills on "/" when it is not the first character in input.
- Autocomplete: added scope badges for commands/agents/skills.
- MCP: added the ability to dynamically enable or disable configured MCP servers.
- Web: refactored the Add Project UI with autocomplete.

### Improvements

- Shortcuts: switched the agent cycling shortcut from Tab to Shift+Tab.
- Compact: changed `/summarize` to `/compact` and moved compaction to the SDK.

## [1.4.4] - 2026-01-08

### New

- Agent Manager: added "Copy Worktree Path" action in the more menu (thanks to @wienans).
- Worktrees: added session creation flow with loading screen, auto-create worktree setting, and setup commands management.
- Settings: added the ability to create new sessions in worktrees by default.
- Git view: added branch rename for worktree.
- Projects: added multi-project support with per-project settings for agents/commands/skills.
- Tunnel: added QR code and password URL for Cloudflare tunnel (thanks to @martindonadieu).

### Improvements

- Agent Manager / Multi Run: select agent per worktree session (thanks to @wienans).
- Agent Manager / Multi Run: worktree actions to delete group or individual worktrees, or keep only selected one (thanks to @wienans).
- Session sidebar: refactored the unified view for sessions in worktrees.
- Event stream: improved SSE with heartbeat management, permission bootstrap on connect, and reconnection logic.

### Fixes

- Chat: fixed IME composition for CJK input to prevent accidental send (thanks to @madebyjun).
- Model selector: fixed dropdowns not responding to viewport size.

## [1.4.3] - 2026-01-04

### New

- VS Code extension: added Agent Manager panel to run the same prompt across up to 5 models in parallel (thanks to @wienans).
- Added permission prompt UI for tools configured with "ask" in opencode.json, showing requested patterns and "Always Allow" options (thanks to @aptdnfapt).
- Added "Open subAgent session" button on task tool outputs to quickly navigate to child sessions (thanks to @aptdnfapt).

### Improvements

- VS Code extension: improved activation reliability and error handling.

## [1.4.2] - 2026-01-02

### New

- Added timeline dialog (`/timeline` command or Cmd/Ctrl+T) for navigating, reverting, and forking from any point in the conversation (thanks to @aptdnfapt).
- Added `/undo` and `/redo` commands for reverting and restoring messages in a session (thanks to @aptdnfapt).
- Added fork button on user messages to create a new session from any point (thanks to @aptdnfapt).

### Improvements

- Desktop app: keyboard shortcuts now use Cmd on macOS and Ctrl on web/other platforms (thanks to @sakhnyuk).
- Migrated to OpenCode SDK v2 with improved API types and streaming.

## [1.4.1] - 2026-01-02

### New

- Added the ability to select the same model multiple times in multi-agent runs for response comparison.
- Model selector now includes search and keyboard navigation.
- Added revert button to all user messages (including first one).
- Added HEIC image support for file attachments with automatic MIME type normalization for text format files.
- VS Code extension: added Git backend integration for UI access (thanks to @wienans).
- Web app: terminal backend now supports a faster Bun-based PTY when Bun is available, with automatic fallback for existing Node-only setups.

### Improvements

- VS Code extension: only shows the main Worktree in the Chat Sidebar (thanks to @wienans).
- Terminal: improved terminal performance and stability by switching to the Ghostty-based terminal renderer, while keeping the existing terminal UX and per-directory sessions.

### Fixes

- Terminal: fixed several issues with terminal session restore and rendering under heavy output, including switching directories and long-running TUI apps.

## [1.4.0] - 2026-01-01

### New

- Added the ability to run multiple agents from a single prompt, with each agent working in an isolated worktree.
- Worktrees: new branch creation can start from a chosen base; remote branches are only created when you push.
- Web app: added Cloudflare Quick Tunnel support for simpler remote access (thanks to @wojons and @aptdnfapt).

### Improvements

- Git view: improved branch publishing by detecting unpublished commits and automatically setting the upstream on first push.
- VS Code extension: default location is now the right secondary sidebar in VS Code, and the left activity bar in Cursor/Windsurf; navigation moved into the title bar (thanks to @wienans).
- Sidebar: improved readability for sticky headers with a dynamic background.

### Fixes

- Mobile: improved keyboard/input bar behavior (including Android fixes and better keyboard avoidance) and added an offset setting for curved-screen devices (thanks to @auroraflux).
- Chat: now shows clearer error messages when agent messages fail.

## [1.3.9] - 2025-12-30

### New

- Added skills management to settings with the ability to create, edit, and delete skills (make sure you have the latest OpenCode version for skills support).
- Added Skills catalog functionality for discovering and installing skills from external sources.
- VS Code extension: added right-click context menu with "Add to Context," "Explain," and "Improve Code" actions (thanks to @wienans).

## [1.3.8] - 2025-12-29

### New

- Added Intel Mac (x86_64) support for the desktop application (thanks to @rothnic).
- Added queued message mode with chips, batching, and idle auto‑send (including attachments).
- Added queue mode toggle to OpenChamber settings (chat section) with persistence across runtimes.

### Improvements

- Build workflow now generates separate builds for Apple Silicon (arm64) and Intel (x86_64) Macs (thanks to @rothnic).
- Improved dev server HMR by reusing a healthy OpenCode process to avoid zombie instances.
- Refactored Agents/Commands management with ability to configure project/user scopes.

### Fixes

- Fixed scroll position persistence for active conversation turns across session switches.

## [1.3.7] - 2025-12-28

### New

- Added mobile-friendly drill-down navigation for settings.
- Added responsive tab labels in settings header (icons only at narrow widths).
- Introduced enhanced VSCode extension settings with dynamic layout based on width.

### Improvements

- Redesigned Settings as a full-screen view with tabbed navigation.
- ESC key now closes settings; double-ESC abort only works on chat tab without overlays.
- Improved session activity status handling and message step completion logic.

## [1.3.6] - 2025-12-27

### New

- Added the ability to manage (connect/disconnect) providers in settings.

### Improvements

- Adjusted auto-summarization visuals in chat.

## [1.3.5] - 2025-12-26

### New

- Added Nushell support for OpenCode CLI operations.
- Added Discord links in the about section.
- Added settings for choosing the default model/agent to start with in a new session.

### Improvements

- Improved file search with fuzzy matching capabilities.
- Enhanced mobile responsiveness in chat controls.
- Improved provider loading reliability during workspace switching.

### Fixes

- Fixed workspace switching performance and API health checks.
- Fixed session handling for non-existent worktree directories.

## [1.3.4] - 2025-12-25

### Improvements

- Diff view now loads reliably even with large files and slow networks.
- VS Code extension: improved type checking and editor integration.

### Fixes

- Fixed getting diffs for worktree files.

## [1.3.3] - 2025-12-25

### New

- VS Code extension: added an animated loading screen and introduced command for status/debug output.

### Improvements

- Updated OpenCode SDK to 1.0.185 across all app versions.
- Chat UI: improved agent activity status behavior and reduced image thumbnail sizes.

### Fixes

- VS Code extension: fixed startup, more reliable OpenCode CLI/API management, and stabilized API proxying/streaming.
- Fixed session activity tracking.
- Fixed directory path handling (including `~` expansion) to prevent invalid paths and related Git/worktree errors.
- Chat UI: improved turn grouping/activity rendering and fixed message metadata/agent selection propagation.

## [1.3.2] - 2025-12-22

### Improvements

- Updated OpenCode SDK to the latest version.

### Fixes

- Fixed new bug session when switching directories.

## [1.3.1] - 2025-12-22

### New

- The app opens to a new chat by default.
- Updated app identity with new logo and icons across all platforms.

### Fixes

- New chats no longer create a session until you send your first message.
- Fixed mobile and VSCode sessions handling.

## [1.3.0] - 2025-12-21

### New

- Added revert functionality in chat for user messages.

### Improvements

- Polished mobile controls in chat view.
- Updated user message layout/styling.
- Improved header tab responsiveness.
- Adjusted VSCode extension theme mapping and model selection view.
- Polished file autocomplete experience.

### Fixes

- Fixed bugs with new session creation when the VSCode extension initialized for the first time.

## [1.2.9] - 2025-12-20

### New

- Added session auto-cleanup with configurable retention across app versions, including the VSCode extension.
- Added web package updates from the mobile/PWA settings view.
- Added several optimizations for long sessions.

## [1.2.8] - 2025-12-19

### New

- Added a web update flow that does not require CLI interaction.
- Added a web install script with package manager detection.

### Improvements

- Web server update/restart now reuses previously set parameters like port or password.

## [1.2.7] - 2025-12-19

### New

- Introduced keyboard shortcuts help menu and quick actions menu.

### Improvements

- Comprehensive macOS native menu bar entries.
- Redesigned directory selection view for web/mobile with improved layout.
- Improved theme consistency across dropdown menus, selects, and command palette.

## [1.2.6] - 2025-12-19

### New

- Added write/create tool preview in permission cards with syntax highlighting.

### Improvements

- More descriptive assistant status messages with tool-specific and varied idle phrases.
- Polished Git view layout.

## [1.2.5] - 2025-12-19

### Improvements

- Polished the chat experience for longer sessions.
- Improved inactive-state handling in the Desktop app.
- Redesigned Git tab layout with improved organization.
- Smoother session rename experience.

### Fixes

- Fixed file links from Git view to Diff.
- Fixed untracked files in new directories not showing individually.

## [1.2.4] - 2025-12-18

### New

- Added macOS app menu entries for Check for Update and bug/request reports in Help.

### Fixes

- Mobile: added settings, improved terminal scrolling, and fixed app layout positioning.

## [1.2.3] - 2025-12-17

### New

- Added image preview support in Diff tab (shows original/modified images instead of base64 code).

### Improvements

- Improved diff view visuals and aligned styling across widgets.
- Optimized Git polling and background diff/syntax pre-warming for faster Diff tab opening.
- Optimized reloading unaffected diffs.

## [1.2.2] - 2025-12-17

### Improvements

- Agent Task tool now renders progressively with live duration and completed sub-tools summary.
- Unified markdown rendering between assistant messages and tool outputs.
- Reduced markdown header sizes.

## [1.2.1] - 2025-12-16

### Improvements

- Todo task tracking: collapsible status row showing AI's current task and progress.
- Switched "Detailed" tool output mode to only open the 'task', 'edit', 'multiedit', 'write', 'bash' tools.

## [1.2.0] - 2025-12-15

### Improvements

- Favorite & recent models for quick access in model selection.
- Tool call expansion settings: collapsed, activity, or detailed modes (thanks to @theblazehen).
- Font size & spacing controls (50-200% scaling) in Appearance Settings (thanks to @theblazehen).
- Settings page access within VSCode extension (thanks to @theblazehen).

## [1.1.6] - 2025-12-15

### Improvements

- Optimized diff view layout with smaller fonts and compact hunk separators.
- Improved mobile experience: simplified header, better diff file selector.
- Redesigned password-protected session unlock screen.

## [1.1.5] - 2025-12-15

### New

- Added fuzzy search for file mentions with `@` in chat.

### Improvements

- Improved file attachment performance.
- Optimized input area layout.

## [1.1.4] - 2025-12-15

### Improvements

- Flexoki themes for Shiki syntax highlighting for consistency with the app color schema.
- Enhanced VSCode extension theming with editor themes.

### Fixes

- Fixed mobile view model/agent selection.

## [1.1.3] - 2025-12-14

### New

- Added line wrap toggle in diff view with dynamic layout switching (auto-inline when narrow).

### Improvements

- Replaced Monaco diff editor with Pierre/diffs.

## [1.1.2] - 2025-12-13

### New

- Added feedback messages for "Restart API Connection" command.

### Improvements

- Moved VS Code extension to activity bar (left sidebar).
- Removed redundant VS Code commands.
- Enhanced UserTextPart styling.

## [1.1.1] - 2025-12-13

### Improvements

- Adjusted model/agent selection alignment.

### Fixes

- Fixed user message rendering issues.

## [1.1.0] - 2025-12-13

### New

- Added assistant answer fork flow.
- Added OpenChamber VS Code extension with editor integration: file picker, click-to-open in tool parts.
- Added git polling backoff optimization.

### Improvements

- Improved scroll performance with force flag and RAF placeholder.

## [1.0.9] - 2025-12-08

### New

- Added directory picker on first launch to reduce macOS permission prompts.
- Show changelog in update dialog from current to new version.
- Added macOS folder access usage descriptions.

### Improvements

- Improved update dialog UI with inline version display.

## [1.0.8] - 2025-12-08

### New

- Added fallback detection for OpenCode CLI in `~/.opencode/bin`.
- Added window focus after app restart/update.

### Improvements

- Adapted traffic lights position and corner radius for older macOS versions.

## [1.0.7] - 2025-12-08

### Improvements

- Optimized OpenCode binary detection.
- Adjusted app update experience.

## [1.0.6] - 2025-12-08

### Improvements

- Enhanced shell environment detection.

## [1.0.5] - 2025-12-07

### Improvements

- Disabled devtools and page refresh in production builds.

### Fixes

- Fixed "Load older messages" incorrectly scrolling to bottom.
- Fixed page refresh getting stuck on splash screen.

## [1.0.4] - 2025-12-07

### Improvements

- Optimized desktop app start time.

## [1.0.3] - 2025-12-07

### Improvements

- Updated onboarding UI.
- Updated sidebar styles.

## [1.0.2] - 2025-12-07

### Improvements

- Updated macOS window design.

## [1.0.1] - 2025-12-07

### New

- Initial public release of OpenChamber web and desktop packages in a unified monorepo.
- Added GitHub Actions release pipeline with macOS signing/notarization, npm publish, and release asset uploads.
- Introduced OpenCode agent chat experience with section-based navigation, theming, and session persistence.

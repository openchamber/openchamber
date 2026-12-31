## [2.12.1] - 2026-12-26

### Improvements

- The chat panel loads only the language you're using at startup.
- Running scripts show the current action on one line. Expand the row to follow individual calls.

### Fixes

- **Worktrees:** Project setup commands can run longer than 30 seconds. Git reports conflicts and unfinished merges in linked worktrees and shows the branch in an empty repository.
- Chat: `.jpg` files arrive as images. A mention of a folder that doesn't exist no longer prevents you from sending the message.
- Git: dollar signs in commit prompts reach the model unchanged.
- Notifications: the extension could announce that a session had finished while it was still working. Goal notifications follow your settings.
- Sessions: activity updates work when the OpenCode address has no explicit port.
- Updates: the extension displays the result of an update check again (thanks to @IbrahimKhan12).
- Usage: Cursor shows the reset time. Timeout messages identify Wafer and NeuralWatt.
- Settings: permission counts include global `opencode.jsonc` rules. The plugin editor recognizes `file:` paths, and the skill catalog rejects URLs without a repository.

## [2.12.0] - 2026-12-24

### New

- **Sessions:** Deleted the wrong session? Click Undo within 5 seconds and it comes back. (thanks to @IbrahimKhan12)
- Chat: When Enter steers the agent, press Ctrl/Cmd+Enter to queue that message for later. When Enter queues, the same shortcut steers. (thanks to @unadamlar and @calebchongc)

### Improvements

- Chat: Subagent chats show their agent, model and branch. (thanks to @mv2sa)

### Fixes

- **Agents:** Loading many agent files no longer blocks the extension for seconds. (thanks to @IbrahimKhan12)
- Chat: Attaching a file to a message you'd left unsent no longer erases its text and files.
- Chat: Permission cards no longer go missing after a reconnect. (thanks to @KonTy)
- OpenCode Zen: Long chats on free models can be compacted again after the agent has used the shell. (thanks to @KonTy)
- Chat: Messages sent while OpenCode is still starting wait for it instead of failing with "Connection lost". (thanks to @KonTy)
- Chat: Clicking a short file link opens the right file or tells you why it can't. (thanks to @IbrahimKhan12)
- Sessions: Archived sessions show their tool results, model and context again. (thanks to @gaojunran)
- OpenCode: A custom OpenCode path can start with `~`. If OpenCode can't start, exported diagnostics include the reason.
- Goals: Resuming a goal uses the model you just picked. (thanks to @starflowerH)
- Composer: Typing right after an attached issue no longer drops the attachment. (thanks to @dancvv)
- Composer: You no longer get warnings about files attached in another chat. (thanks to @mv2sa)
- Usage: Zhipu team plans show their limits. (thanks to @BD7PIL)
- Work status: Subagent costs are no longer cut off under Context. (thanks to @HewJhong)
- Providers: Saving an older custom provider no longer makes its requests fail over a prompt cache setting. (thanks to @dancvv)

## [2.11.2] - 2026-12-22

### New

- Model picker: Copy the provider, model ID and visible thinking variant without changing the model for your chat.

### Improvements

- **Work status:** Expand cards to see finished subagents and inactive MCP servers. Drag providers to reorder them in Usage and see each provider's tightest limit at a glance.
- Chat: Searching a long conversation takes less time.

### Fixes

- Privacy: Chat no longer sends private hostnames to Google to fetch link icons.
- Work status: Switching sessions no longer makes the cards jump as image counts load. Opening the panel beside chat also keeps messages from wrapping repeatedly.
- Sidebar: Worktrees keep their icons when row actions are always visible.

## [2.11.1] - 2026-12-20

### New

- **Shell commands:** see what your agent is running in chat. Expand a command above the composer to follow live output from the agent or its subagents. (thanks to @William-AIdev)
- Chat: choose Annotate in an image preview to draw arrows, add text or outline a problem. Add to chat puts a marked copy in the composer. (thanks to @Fanghj256)
- Work status: toggle the panel with `Cmd+Option+B` on Mac or `Ctrl+Alt+B` on Windows and Linux.
- Settings/Appearance: adjust Chat line height without changing the font size. (thanks to @ekisu)
- Settings/MCP: make switches in Work status temporary. Restarting OpenCode restores the servers enabled in your config. (thanks to @ykakade)

### Improvements

- Chat: numbered comments match the passages you quoted. Sent comments leave the original passages underlined. (thanks to @William-AIdev)
- Settings/Sessions: use Compact at to choose how full the context window gets before OpenCode summarizes the chat. (thanks to @Fanghj256)
- Sessions: the switcher shows pending questions and permissions. Animated running indicators give different kinds of work their own icons. (thanks to @JeremyKennedy and @KonTy)
- Notifications: subagent errors are muted by default. You can enable them separately in Settings > Notifications. (thanks to @a-monteiro)

### Fixes

- Usage: Claude limits now work with your Claude Code login. If access expires, the last reading stays visible and is marked Stale. (thanks to @yulia-ivashko)
- Usage: Kimi's five-hour usage could incorrectly show zero. (thanks to @lx3133584)
- Chat: pressing Send twice while a file loads sends one message. Removing the last attachment disables Send on an empty draft. (thanks to @HewJhong and @40960)
- Chat: the parent session shows questions and permission requests from subagents working in other folders. (thanks to @foundryseven)
- Chat: a fork opens at the fork point. Switching back to a running session between tool calls keeps the latest message in view. (thanks to @Shivamku19)
- Chat: unsent drafts remember the selected model. Snippets follow the active chat, and Quick Create keeps your draft across reconnects. (thanks to @40960)
- Chat: `/compact` respects Queue mode, and conversation-only rewind is hidden on servers that don't support it. (thanks to @40960)
- Chat: search reveals matches inside wide code blocks and tables. Triple-clicking a paragraph brings up the selection menu. (thanks to @Cachey4467 and @gaojunran)
- Chat: quoted diffs keep the selected text. Edit previews count lines starting with `++` or `--` correctly. (thanks to @dancvv and @Mattbusel)
- Providers: editing a custom provider preserves model mappings and limits. Saving a custom OpenAI image model now lets it generate images. (thanks to @mv2sa and @Juupeee)
- Settings/Agents: removing the last customization restores the built-in agent and leaves custom agents' names intact. (thanks to @Hayston1001)
- Settings: hid the session recap and next-message suggestion switches, which had no effect in the extension. (thanks to @dancvv)

## [2.11.0] - 2026-12-18

### New

- Settings: when adding or editing a custom provider, choose Automatic to keep its model list up to date. Requires OpenCode 2.6 or later.

### Improvements

- **Chat:** switching chats is faster, and scrolling is smoother while the agent writes a long reply.
- Code Mode: see the result of each step as a script runs. Earlier steps stay open while you read them.
- Chat: arrow keys scroll the chat. Use `Alt+Up` and `Alt+Down` to jump between your messages.

### Fixes

- Chat: switching chats no longer flashes a blank screen or loses your place.
- Composer: pressing Up while typing no longer replaces your draft. To browse earlier messages, press Up in an empty text box.
- Chat: Submit and Cancel stay visible when the agent asks a question while working. (thanks to @yulia-ivashko)
- Skills: typing `$` opens the skill list faster in a new chat or worktree. (thanks to @yulia-ivashko)
- Windows: you can delete a worktree even if tools opened the same folder as both `Repo` and `repo`.

## [2.10.2] - 2026-12-16

### New

- **Chat:** select text and pick a quick reply to quote it in your draft. Customize up to 5 replies in Settings > Chat > Composer (thanks to @gaojunran).
- Chat: include a reason when you deny an agent permission (thanks to @white0521).
- Chat: choose All attachments under Save attachments as files to give agent tools a path to each upload (thanks to @Edigorin).
- Chat: save a message as a PNG, copy it to the clipboard or do both in one step (thanks to @gaojunran).
- Chat: replies can include heatmaps, waterfall charts, Gantt charts and trends in table cells.
- Chat: when connected to OpenChamber's bundled OpenCode server, choose Rewind conversation only to keep your files. The standard OpenCode CLI doesn't support this option (thanks to @herbkk).
- Sidebar: click a selected filter again to exclude it from a custom section (thanks to @EgilSandfeld).

### Improvements

- Chat: zoom pictures in the sidebar or an editor tab, browse thumbnails and open images from pages an agent draws (thanks to @deatheros and @mv2sa).
- Composer: paste formatted text as Markdown. Code copied from the editor stays plain text (thanks to @sergiopadure).

### Fixes

- **OpenCode:** the extension now tells you when the server it started stops responding and reconnects after a restart (thanks to @IbrahimKhan12).
- Rewind: the extension asks before deleting an ignored folder that contains files (thanks to @KonTy).
- Security: embedded pages can't issue editor commands or trigger app shortcuts. Removing a skill deletes only the copy you selected.
- Chat: questions and permission requests from subagents in other folders appear in the parent chat (thanks to @Cyneric).
- Chat: quoted comments, delayed replies and changing tool previews no longer make the conversation jump.
- Chat: a file linked in a sent message no longer appears twice (thanks to @D0ktay).
- Chat: interactive blocks render even when the agent puts the language label inside the code block (thanks to @itzrnvr).
- Chat: provider logos stay visible after a temporary connection failure (thanks to @Hayston1001).
- Git: generating a commit message or installing a skill no longer picks up the wrong files when names contain brackets (thanks to @IbrahimKhan12).
- Files: the extension refuses file reads over 50 MiB that could freeze the extension host (thanks to @DeryFerd).
- OpenCode: startup cleanup leaves unrelated server processes running (thanks to @IbrahimKhan12).

## [2.10.1] - 2026-12-14

### New

- Chat: edit, send after the current reply, or delete a message the agent has not received yet from its menu.

### Improvements

- **Chat: replies and tool rows open smoothly as they arrive, and folds open and close smoothly.** Labels such as "3 tools" roll their numbers as they change.

### Fixes

- Chat: Copy on a stopped or failed reply now copies the answer text, and still copies the notice when there is no answer (thanks to @Gautam0507).

## [2.10.0] - 2026-12-11

### New

- **Share one OpenCode between windows.** Turn on `openchamber.useSharedOpenCodeService` in VS Code settings and reload to share it with Desktop and other VS Code windows (thanks to @catan271).
- Languages: OpenChamber speaks Italian and Galician (thanks to @DeoEsor, @B1NAR10).
- Chat: search your prompts in the prompt navigator once a session has more than 20 (thanks to @svileng).
- Themes: OpenChamber Low Contrast, light and dark.

### Improvements

- **Chat: keep reading and writing when the connection drops.** The open chat stays on screen with one line about the connection, and your draft waits until you send it (thanks to @sergiopadure).
- Composer: the thinking level has its own menu beside the model again, and replies show the level after the model name.
- Chat: Show N earlier opens all steps of a running group, and you can close the group while the agent works.
- Archive: archiving a session stops the background commands it started (thanks to @yulia-ivashko).
- Chat: addresses without `https://`, such as `localhost:5173`, are links (thanks to @deatheros).

### Fixes

- Chat: a queued message is sent once when two editor tabs are open (thanks to @IbrahimKhan12).
- Connection: password-protected OpenCode services connect again when the OpenCode CLI starts slowly (thanks to @yulia-ivashko).
- Chat: a file dropped from the Explorer on Windows is added once (thanks to @yulia-ivashko).
- Chat: background Code Mode scripts now show their status in the Script row. Expand it to see formatted output with line breaks (thanks to @40960).
- Chat: a sent prompt stays above its reply, and sending one mid-turn no longer makes the chat jump (thanks to @IbrahimKhan12).
- Chat: queueing a follow-up keeps your reading position (thanks to @mv2sa).
- Composer: `#3` followed by Enter sends your message and no longer opens the snippet dialog.
- Composer: capitalized slash commands such as `/Init` work (thanks to @mv2sa).
- Settings: an agent's temperature, Top P and max steps are saved (thanks to @audioscavenger).

## [2.9.1] - 2026-12-08

### New

- **Sessions: open chats in editor tabs.** Turn on Open Sessions In Editor Tabs in VS Code settings and reload the window to open chats beside your code while the sidebar stays on the session list (thanks to @yulia-ivashko).
- Chat: turn on Keep text between steps or Keep all steps open in Settings > Chat when you want step text and tool rows to stay expanded.

### Improvements

- **Chat: the view follows streaming replies again and opens at your first unread reply.** A sent prompt glides smoothly to the end while keeping the previous answer in view, and stops only at the top of a reply taller than the screen.
- Model picker: sortable provider rail and inline thinking levels.
- Source Control: the folder trust warning now has a Review and Trust button that opens the trust dialog in the OpenChamber sidebar (thanks to @yulia-ivashko).
- Connection: outages on an external OpenCode server are shown directly in VS Code (thanks to @yulia-ivashko).
- Chat: pressing Stop while a steered message is waiting stops the current step and delivers that message right away (thanks to @yulia-ivashko).
- Composer: a clock icon shows when your message will queue behind a running reply (thanks to @yulia-ivashko).
- Chat: the expand arrow on Detailed rows is visible without hovering (thanks to @yulia-ivashko).

### Fixes

- Chat: Scroll to bottom keeps the end of a reply in view, and currency prices like `HK$158` and tildes stay plain text (thanks to @yulia-ivashko).
- Chat: shell permission prompts show the full multiline command with scroll fade, answered permission cards stay closed, and asked questions show in their row when sent as text or one item (thanks to @yulia-ivashko).
- Chat: an old failed compaction no longer reappears below the newest reply after a reconnect (thanks to @yulia-ivashko).
- Composer: agent suggestions appear when you type `@` right after picking a skill (thanks to @yulia-ivashko).
- Usage: DeepInfra balance subtracts usage since the last invoice, and Claude usage appears only when Claude is connected in OpenCode (thanks to @yulia-ivashko).
- Settings: agent edits made while a save is still running are no longer lost, and settings save after clearing a default model by hand (thanks to @yulia-ivashko).
- UI: hover icons appear on Windows devices with touchscreens, and session and Settings labels keep the tails of letters (thanks to @yulia-ivashko).

## [2.9.0] - 2026-12-04

### Improvements

- **Chat: the text you read stays still while a reply streams.** A sent prompt moves to the top and the reply fills in below it. Activity has one view that folds to a single line when the answer lands, and the Activity mode setting is gone.
- Chat: long chats scroll smoother and open faster.
- Chat: each question in an agent's form takes its own note.
- Diff: tool diffs highlight the part of a line that changed.
- Chat: a shell row drops the repeated `cd` into the project, shortens paths inside it and tints the command lightly.
- Usage: fold each provider in Work Status, and the choice is remembered (thanks to @mv2sa).

### Fixes

- Skills: a supporting file path with `..` could write outside the skill's folder (thanks to @DeryFerd).
- Chat: a reply looked finished while the provider call was retried (thanks to @DeryFerd).
- Chat: a send after picking files could go out as another session's draft when you switched sessions (thanks to @yulia-ivashko).
- Chat: Send now could move a reply to the wrong turn after a reconnect, and actions on a just-queued message could fail (thanks to @IbrahimKhan12).
- Chat: the context meter used the routing alias's limit for models like GitHub Copilot Auto (thanks to @Yshuro).
- Chat: UI blocks failed to draw over an unused name, a missing `)` or a component name inside a string, and right-to-left questions laid out left to right (thanks to @konradzamojski, @itzrnvr and @D0ktay).
- Chat: a permission card for any folder showed a bare `*` with no command, and long options in a waiting question were cut off (thanks to @yulia-ivashko).
- Chat: folded reasoning summaries mangled identifiers and globs, and empty user bubbles showed (thanks to @gaojunran and @weixiongshang).
- Settings: a settings file saved with a byte order mark was read as unreadable.

## [2.8.2] - 2026-11-30

### New

- Chat: keep the model and thinking level when you switch between Plan, Build and other agents. Turn it on in Settings > Chat > Composer.

### Improvements

- Chat: a running turn can be folded away, and its header sums up the work in a few words.
- Chat: the chat width setting has Default and Wider; Full is gone and turns into Wider.

### Fixes

- Composer: undo right after switching sessions no longer brings the previous session's draft into the new one.
- Composer: Windows text suggestions replace a half-typed word (thanks to @yulia-ivashko).

## [2.8.1] - 2026-11-26

### New

- **Grouped activity, the new default.** Tool calls join into phases such as explore, edit and run, so a long turn reads as a few groups.
- Press Stop or Esc before the model answers and the prompt comes back to the composer.
- A steered message shows when it is still waiting for the agent (thanks to @Galnaz).
- Expanded quotes show the words around the selected text.
- Turn on skills from MCP servers in Settings > Skills.
- Get a warning when a session spends more than an amount you set (thanks to @JosueGalRe).
- The session list can show date headings and hide subagent sessions (thanks to @Galnaz and @gaojunran).

### Improvements

- Copilot, Z.ai and Zhipu credits follow the used or remaining setting.

### Fixes

- The panel stayed blank after an extension update (thanks to @yulia-ivashko).
- Queuing a message in one panel erased another panel's queued messages.
- A permission already accepted in another window showed an "Input needed" notification.
- Commit message generation sent the diff to a fallback model when the chosen one was off.
- A stale panel or a queued message could switch the session back to a model or agent nobody picked (thanks to @yulia-ivashko).
- The chat lost the editor theme when VS Code was slow to send it (thanks to @HansG89).
- OpenCode folder trust and link opening follow VS Code's rules (thanks to @Galnaz).

## [2.8.0] - 2026-11-22

### New

- Line comments can be written in the chat composer with `openchamber.lineCommentPlacement` set to `chat` (thanks to @gaojunran).
- Chat: Activity has a third mode, Show notes, that folds tool rows and keeps what the agent wrote between steps in view (thanks to @yulia-ivashko).
- Sessions: leads started in the app show in the sidebar.

### Improvements

- Chat: wide Markdown tables expand to the chat's width (thanks to @chaosmanage).
- Chat: a dropped provider connection shows as a retry while OpenCode retries, with no failed turn (thanks to @mv2sa).

### Fixes

- Sidebar: the wide sessions sidebar forgot its width (thanks to @fake-monkey).
- Chat: an answered question could come back after a reload (thanks to @sergiopadure and @DeryFerd).
- Chat: live reasoning didn't show (thanks to @Cyneric).

## [2.7.3] - 2026-11-19

### New

- Chat: rename the session from the chat header (thanks to @cemarta7).
- Chat: a waiting question stays answerable after you send a message of your own (thanks to @sergiopadure).

### Improvements

- Chat: a question folds to its header while you scroll up to read (thanks to @yulia-ivashko).

### Fixes

- Startup: the extension failed to start with "Configured OpenCode binary not found" when OpenChamber's settings still pointed at the OpenCode the desktop app used to carry.
- Settings: opening Settings from a command without context failed (thanks to @Cyneric).
- Chat: subagent rows crashed the chat on some cached sessions.
- Chat: backslashes before a period or a question mark disappeared from your message (thanks to @denishsharma).
- Chat: a collapsed tool card shows a preview of structured output (thanks to @Cyneric).

## [2.7.2] - 2026-11-15

### New

- Chat: pick the chat width in Settings > Chat > Reading: Default, Wider or Full. The old wide layout is Full.
- Chat: questions can show as cards in the chat in Settings > Chat > Composer > Questions (thanks to @sergiopadure).
- Agents: an agent can show you a page and keep working. Your answer comes later and shows as its own row in the chat (thanks to @sergiopadure).

### Improvements

- Chat: typing into a long draft keeps up, and an opened session shows its messages without jumping.
- Chat: a shell command you stop shows its output so far.

### Fixes

- Chat: a very long reasoning block froze the chat when it finished.
- Chat: sending a message closed a form whose tool call had already ended (thanks to @sergiopadure).
- Chat: a background subagent without a report showed its launch notice as the answer.

## [2.7.1] - 2026-11-12

### New

- Sessions: a button in the chat header folds the sessions list, so the chat takes the whole width.
- Sessions: mark a session as read or unread from its menu, or Alt+click its row.
- Work status: one button in the chat header opens the Work status panel with MCP servers and Usage (thanks to @gaojunran).
- Usage: a Mistral card with the monthly Vibe and API allowances.
- Settings: themes are picked from drawings of the app in each theme, and the theme list has search.

### Improvements

- Work status: the panel docks beside the chat when the editor is wide enough.
- Sessions: the sessions list has a tidier layout (thanks to @gaojunran), and the session switcher lists your most recent sessions.
- Chat: Send and Stop share one button, and a streaming reply scrolls as one smooth motion.
- Chat: Persian, Arabic and Hebrew text runs right to left, also mixed with English in one message (thanks to @nadora35).

### Fixes

- Work status: Usage lists your providers again.
- Chat: the changed-file chip under a reply opens the diff in the editor (thanks to @yulia-ivashko).
- Chat: file paths in replies are clickable on Windows (thanks to @catan271).
- Models: removing a provider no longer breaks every send in projects that defaulted to its model.
- Chat: the composer could show one model while turns ran on another (thanks to @rebelliard).
- Chat: your messages show `a<b` and shell variables in code as you typed them.
- Usage: a Claude setup token says it can't read usage where it used to say the session expired (thanks to @abigfatstone), and an ended Go subscription no longer shows a parse error (thanks to @Eapp1e).

## [2.7.0] - 2026-11-08

### New

- Chat: a waiting form split into tabs has a Next button on each tab and Send on the last one (thanks to @JosueGalRe).
- Chat: a page that waits for your answer has a Decline button. The agent hears that you declined and doesn't choose for you (thanks to @yulia-ivashko).
- Chat: an eye button on a secret request shows what you typed before you save it (thanks to @Naputt1).
- Composer: Shift+Enter continues a numbered list (thanks to @gabrielantoniosilvaoficial).
- Plugins: a switch on each plugin card turns it off and keeps its config entry and options (thanks to @jwcrystal).
- Stats: a Today range (thanks to @Eveerme).

### Improvements

- Composer: the thinking level after the model name is coloured by level, and the / list is as wide as @ (thanks to @yulia-ivashko).

### Fixes

- Remote-SSH: an OpenCode path set on your own computer no longer stops OpenChamber from starting on the server (thanks to @yulia-ivashko).
- Composer: pasted text like @john.doe or @types/node stays text, and a mention of a missing file no longer stops the send.
- Composer: attached context survives a send after a revert (thanks to @IbrahimKhan12), and so does a form answer or ! command given while a revert is staged (thanks to @yulia-ivashko).
- Chat: a form in a reply always has Send, and one broken part of a reply's block no longer hides the charts and tables around it.
- Chat: an answered question stays between the text before it and the reply after it with Activity collapsed.
- Chat: a collapsed message with many comments takes two lines, and Show more on a long message opens it in place (thanks to @yulia-ivashko).
- Chat: rendered pages no longer jump between two heights at a fractional display scale, and stay selectable while a form waits (thanks to @ChangeHow).
- Chat: a finished tool row no longer says "Could not load the result" for a session shown under another folder (thanks to @yangyaofei).
- Plugins: the page lists plugins from every config file OpenCode reads.
- Usage: Codex shows numbers when OpenChamber signed in with ChatGPT and the Codex CLI is signed in, and OpenCode Go Teams shows its limits, where it said "no subscription" (thanks to @yulia-ivashko).

## [2.6.1] - 2026-11-04

### New

- Sessions: a session whose folder was renamed or deleted offers Move session above the composer and keeps what you typed (thanks to @yulia-ivashko).

### Improvements

- Performance: the extension asks for less in the background. It refreshes only recent sessions while idle, and usage limits only while they are on screen.
- Settings/MCP: servers OpenCode adds on its own show as read-only rows with their status (thanks to @DeryFerd).
- Chat: wrap toggles on tables and code blocks show when they are on (thanks to @DeryFerd).

### Fixes

- Shortcuts: Cmd/Ctrl+P, Cmd/Ctrl+J and Cmd/Ctrl+Shift+F stay with VS Code (thanks to @AlexKutas).
- Chat: going back to a session restores your place more reliably (thanks to @DeryFerd).
- Chat: the actions under your message show on machines with no hover, such as a touch screen (thanks to @DeryFerd).
- Composer: a model you picked holds when you then pick an agent (thanks to @DeryFerd), and a send always switches to the agent shown in the composer (thanks to @IbrahimKhan12).
- Composer: a long message reference no longer pushes your text past the edge (thanks to @ChangeHow).
- Multi-run: an armed goal runs in every lane and no longer leaks into your next prompt, and the agent picker stays in parallel mode.
- MCP: a connected remote server that still needs consent offers sign-in (thanks to @DeryFerd).
- Settings/Providers: a provider you're signed in to with no models, such as a free Copilot account, keeps its card, so you can remove the account or add another (thanks to @yulia-ivashko).

## [2.6.0] - 2026-11-02

### New

- Composer: Cmd+Up (Ctrl+Up on Windows and Linux) opens a searchable list of your earlier prompts (thanks to @mattv8).

### Improvements

- Chat: long sessions open faster and long answers draw only what is on screen.
- Composer: the model, agent and thinking pickers are calmer, the model list opens fast with many models, and the thinking level is remembered per model (thanks to @Hayston1001).
- Chat: the line above the composer says what the agent is doing in your language.

### Fixes

- Chats work without an open workspace (thanks to @cemarta7).
- Providers: saving a custom model keeps its limits, image input and reasoning levels (thanks to @yulia-ivashko).
- Chat: Alt+Enter inserts a new line (thanks to @Cyneric).
- Chat: a single tilde no longer strikes text through (thanks to @gaojunran), and inline code no longer breaks inside a word (thanks to @bashrusakh).
- Chat: the $ skill list says it is loading while skills are read, and the @ list no longer jumps while you type.
- Composer: a forked mention no longer sends its file twice (thanks to @xhang1108).

## [2.5.3] - 2026-10-28

### New

- Snippets: rename a snippet, move it between project and global, and preview what it expands to.
- Appearance: Interface font weight under Density & type, from Regular to Strong.
- Usage: the OpenCode Go page shows your OpenCode Console budgets.

### Fixes

- Settings/Providers: a custom provider kept in `opencode.jsonc` can be edited (thanks to @yulia-ivashko).
- Plugins: enable and disable rules in the plugin list no longer show as broken plugins.
- Chat: reference chips no longer cut off letters.

### Misc

- OpenCode 2.2.0 is now the minimum supported version.

## [2.5.2] - 2026-10-26

### New

- **Folder trust:** before OpenCode runs a folder's plugins, MCP servers or other commands from its configuration, the extension shows what would run and asks you to trust it. It asks again when that configuration changes.
- Chat: a `diff` code block in a reply shows as a proposed change in the diff preview (thanks to @cemarta7).
- Chat: emoji autocomplete on `:` in the message box.

### Improvements

- Chat: the prompt navigator is a small indicator in the chat's top corner. Hover, click or the shortcut open a list of every prompt in the session.
- Composer: autocomplete lists open next to the text you are typing.
- Chat: a failed `!` command shows why it failed on its collapsed row (thanks to @kemaladlig, @yulia-ivashko).
- Interface size: toasts and fixed-size text follow the interface size and font (thanks to @mossgowild, @yulia-ivashko).
- Composer: with messages queued, ArrowUp in an empty message box takes the newest one out of the queue to edit.

### Fixes

- Skills: the Skills catalog opens without timing out, and no longer starts thousands of git processes (thanks to @yulia-ivashko).
- Skills: on Windows, catalog copies a virus scanner kept in the temp folder get cleaned up, and one that can't be deleted is named in the OpenChamber output (thanks to @yulia-ivashko).
- Composer: a message goes out with the agent the picker shows. Returning to a session could send it as Plan or another agent.
- Sessions: the turn timer keeps its start after the view reloads (thanks to @Naputt1, @yulia-ivashko).
- Chat: permission and form card buttons have their tinted fill again (thanks to @mossgowild).
- Chat: the effort button is capitalized the same as its menu (thanks to @mossgowild).
- Chat: the model picker opened with its shortcut stays open while you type to search (thanks to @ChangeHow).

## [2.5.1] - 2026-10-23

### New

- Settings open in an editor tab, and the sidebar keeps the chat (thanks to @IbrahimKhan12).
- Skills: a skill's Settings page can turn it off for agents or leave it for when you call it by name.
- Magic Prompts: a project can override the global prompts with its own (thanks to @cemarta7).
- Settings: the small model gets a thinking level (thanks to @nicholaicascio).
- Chat: a queued message shows which agent it will be sent as when the composer has switched to another one (thanks to @yulia-ivashko).

### Improvements

- Sessions: the green mark on a session that finished while you looked elsewhere survives a restart, including turns that ended while VS Code was closed.
- Sessions: archiving goes through OpenCode, so a session archived in the terminal or in the app shows as archived here too.
- Performance: code in the chat is coloured on the first frame.

### Fixes

- Chat: the message box placeholder uses the editor's placeholder colour.
- Chat: Write and Edit cards follow the code font and size from Settings (thanks to @mossgowild).
- Chat: formulas with `_` or `*` inside `$...$` render as math (thanks to @Dawnfz-Lenfeng).
- Chat: nested sections of a JSON summary open and close with the right arrow (thanks to @DeryFerd).
- Chat: prompts made only of a quote have a label in the navigator and the timeline (thanks to @Hayston1001).
- Chat: emails and version numbers are no longer treated as file names (thanks to @turboflexer).
- Chat: the skill picker opens on the ¥ and ＄ that Chinese and Japanese keyboards type for $ (thanks to @MorningStar0709).
- Chat: no divider after empty thinking, and a session that starts with a shell command has its top spacing (thanks to @ChangeHow, @rasyidrafi).
- Plugins: a plugin installed from GitHub no longer shows "Package registry unreachable" (thanks to @DeryFerd).
- Usage: the Claude card shows an expired login as expired (thanks to @DeryFerd).
- Usage: an expired OpenCode Go key says so and where to sign in (thanks to @yulia-ivashko).

## [2.5.0] - 2026-10-19

### New

- Chat: the setting that pins each prompt to the top of its turn while the reply scrolls under it is back, in Settings › Chat › Messages.

### Improvements

- Composer: the full hint with @, $ and / shows whenever it fits on one line, also in a narrow sidebar.
- Model picker: the popup beside a model names the provider that serves it (thanks to @yulia-ivashko).

### Fixes

- Performance: a chat you work in for hours stays responsive, and the message box no longer redraws on every step of a streaming reply.
- Chat: a thinking level stays with the model it was set for and no longer carries over when you switch models.
- Chat: closing VS Code on Windows no longer leaves a chat stuck on an unanswered question (thanks to @yulia-ivashko).
- Chat: pressing Stop reads as a stop. The chat used to say the message failed to send (thanks to @DeryFerd).
- Chat: messages steered into a running turn show again after a reload (thanks to @qijizh).
- Chat: tool results made of text blocks show as readable text (thanks to @mradwankhalil).
- Chat: no blank rows between Activity steps, and expanding a row at the bottom keeps its header in view (thanks to @yulia-ivashko).
- Chat: selecting a file name in a message no longer opens the file (thanks to @Hayston1001).
- Chat: the button above Stop follows the Steer or Queue setting (thanks to @yulia-ivashko).
- Auto: a session whose saved Auto model became unavailable no longer crashes the chat (thanks to @alankyshum).
- Commit messages: the first Generate Commit Message uses the small model from Settings (thanks to @DeryFerd).
- Usage: the OpenRouter card calls the key's spending cap Key Limit, where it looked like the balance.

## [2.4.0] - 2026-10-17

### Improvements

- Settings: Chat is split into three tabs and Sessions into clear sections.

### Fixes

- Performance: the extension puts much less load on the CPU and GPU, also while it sits idle (thanks to @yulia-ivashko).
- Chat: text and tables stay in place while the panel gets wider or narrower.
- Chat: the agent's question or permission request shows while a BTW is collapsed.
- Chat: with Queue follow-up, Enter in an empty message box sends the whole queue again (thanks to @yulia-ivashko).
- Usage: the OpenCode Go credit balance showed 100 times the real amount (thanks to @yulia-ivashko).
- Dialogs: the red Archive and Delete buttons have a readable label (thanks to @yulia-ivashko).
- Chinese: model tokens are called 词元 and 詞元 (thanks to @eltPlay).

## [2.3.3] - 2026-10-14

### New

- Chat: a video link in a reply plays in place.

### Fixes

- Settings: the Small model list and the model picker in the Changes walkthrough show your models again, so commit messages use the model you picked.
- Chat: letters like g and p keep their tails in the working status label.

## [2.3.2] - 2026-10-14

### New

- Chat: images in an assistant reply show where the text puts them; a paragraph of screenshots becomes one row.

### Improvements

- Chat: diff previews open in the diff layout set in Appearance, and hunks in side-by-side diffs are set apart.

### Fixes

- Chat: short messages get a bubble that fits them, without empty space on the left (thanks to @timothywang21).
- Chat: the working status line no longer covers the last line of the chat or grows its own scrollbar.
- Chat: a step that failed and then recovered in the same turn no longer shows "failed to send message".
- Settings: the OpenCode config file and agent and command files are replaced in one step, so OpenCode never reads a half-written file. A symlinked config keeps pointing into your dotfiles, and a read-only config stays untouched (thanks to @Ghilteras).
- Settings/Agents: the permissions editor shows outside folders as allowed by default, as OpenCode treats them.

## [2.3.1] - 2026-10-13

### New

- **Usage: Antigravity card.** Antigravity accounts get their own card with 5-hour and weekly limits. (thanks to @brushax)

### Improvements

- Commit messages and pull request text use the model of OpenCode's title agent when one is configured. (thanks to @DeryFerd)
- Chat: "Move to background" also works when a shell command or subagent runs inside a Code Mode script. (thanks to @batteryshark)

### Fixes

- Chat: when the agent answers twice in one turn, the first answer stays visible with Activity collapsed.
- Chat: choosing the Default thinking level no longer makes /btw and follow-up messages fail. (thanks to @rebelliard)
- Chat: long math formulas scroll sideways, so the whole formula can be read. (thanks to @kuriishi)
- Skills: the Installed badge shows only on the source you installed the skill from. (thanks to @DeryFerd)
- Usage: Console sign-ins with newer workspace ids show their limits again. (thanks to @DeryFerd)
- Usage: with the ChatGPT sign-in, Codex says usage is unavailable for that sign-in method and chat keeps working. (thanks to @DeryFerd)

## [2.3.0] - 2026-10-12

### New

- Languages: Arabic and Hebrew, with the whole layout mirrored right to left.
- Chat: Stop all on the background commands strip stops every command at once, and the agent answers once.
- Usage: OpenCode Go shows your credit balance next to the meters (thanks to @pstonesudol).

### Improvements

- **Live replies:** a streaming reply appears a paragraph or list item at a time, and the chat stops scrolling at the start of a long reply so you can read it from the top. With Activity collapsed, a working turn shows its latest 7 steps and a "+N more" count.
- Composer: the queue, the session goal, a staged revert and the auto review sit as rows at the top of the composer. A staged revert offers Restore only.
- Composer: the choice to attach a large paste as a file shows right above the input.
- Chat: the row under an answer keeps copy, fork and pin; the other actions moved into a "more" menu.
- Settings/Projects: the project page has General, Actions, Worktrees and Environment tabs, with the name, icon and colour edited in its header. Each action and setup command says whether it is shared with the team or only yours.
- Sessions: sending a message to an archived session brings it back to the sidebar (thanks to @rasyidrafi).
- Usage: Claude usage without a Claude Code login offers the sign-in right on that page.

### Fixes

- **Notifications:** finished turns, errors and questions show as VS Code notifications with an Open Session button. They used to notify nobody.
- Settings/MCP: servers from both global OpenCode config files show up (thanks to @IbrahimKhan12).
- Chat: a turn that failed shows its error. It used to read "The running turn was stopped".
- Chat: Copy and Save as image under an answer take the whole turn, including what the agent wrote before its tool calls.
- Chat: a permission that has nothing to remember offers Deny and Allow once only, so Always allow no longer behaves like Allow once.
- Chat: when a send fails to cancel a pending question or permission, its card comes back so you can answer it.
- Chat: an Escape that closes a dialog or menu no longer counts toward the double Escape that stops a run.
- Chat: a cancelled MCP form disappears from the composer.
- Composer: Enter in an empty composer no longer sends the whole queue into the running turn.
- Composer: when a send takes the queued messages, each of them shows in the chat in order. They used to reach the model hidden and out of order.
- Composer: Shift+Enter adds a new line when Ctrl/Cmd+Enter sends.
- Composer: a click above or below the text puts the caret on the nearest line under the pointer.
- Settings/Providers: Vertex signed in with `gcloud auth application-default login` shows as connected.
- Settings/MCP: an imported server name with capitals saves, and a failed save says why.
- Usage: Kimi accounts on the monthly plan show their quota again (thanks to @CMBill).
- Usage: Ollama Cloud usage stays signed in. It now uses the API key OpenCode already has (thanks to @kydorn).
- Usage: OpenCode Go usage loads with a key stored on OpenCode Console.
- Sidebar: session times such as "4m" and "15h" and relative dates are translated in every language.

### Misc

- The Sorted chat mode is gone. Parts show in the order they ran, and Activity Default decides whether a finished turn folds; a saved Sorted choice reads as Collapsed.
- The settings that opened shell and edit tool rows by default are gone. Every tool row opens on a click.
- The sticky user header setting is gone. Your message scrolls with the chat, with its actions under the bubble.

## [2.2.0] - 2026-10-08

### New

- **Models:** a new session starts on the model you last picked in a chat, also after a restart. A project or Settings default still comes first.
- Agents: star agents in the composer's agent menu, and Tab cycles through the starred ones only.
- Settings/Agents: pick an agent's colour, or disable an agent without deleting it.
- Settings/Providers: connect Azure with your Azure CLI login and Amazon Bedrock with an AWS profile. When the list of profiles or resources misses yours, pick "Other…" and type it.
- Settings: MCP servers and skills that a company policy blocks show "Blocked by policy", with a note on how to allow them.

### Improvements

- **Skills:** type `$` anywhere in a message to pick a skill. `/` at the start of a message lists commands only.
- Chat: wide tables wrap their cell text by default.
- Chat: the status line counts parallel tool calls, such as "reading 3 files" (thanks to @DhivakarK-git).
- Chat: a subagent shows as one tool row with its running time and a Stop button.
- Composer: comments, quotes and other attached context sit in the attachment row next to files. File names, mentions, skills and snippets show as chips in the composer and in sent messages.
- Settings/Providers: the connect page opens on a search with popular providers as cards, and every provider is sorted by name.
- Chat: a long message folds behind a "Show full message" link, and its attachments sit above the text.
- Chat: typing `@` lists six subagents before you search.
- Review sessions and the review loop get the full review rules, and the loop stops once nothing important is left.

### Fixes

- Settings/Providers: Azure, Cloudflare AI Gateway, Cloudflare Workers AI and Snowflake Cortex connect with an API key. The key form asks for the resource name or account id they need.
- OpenChamber no longer turns grey in every VS Code window at once when several windows are open (thanks to chaostheory on Discord).
- Chat: a session whose last turn was very long opens with its messages. It used to show only the "load older" button.
- Chat: the compaction summary fills in while it streams, and a compaction in the middle of a run shows where it happened.
- Chat: the chat no longer jumps up and back when a suggestion or a second line appears in the composer.
- Chat: #snippets in a queued message reach the model expanded.
- Chat: tables refit their columns when you resize the panel.
- Chat: the image viewer fits the image, so a click right next to it closes the viewer.
- Model picker: the model details card stays clear of the list in the sidebar.
- The interface language stays when VS Code restores the panel without its storage.
- A model you hid in the picker is never chosen for a new session.
- Agents: the colour set in an agent's config shows everywhere.
- Chat: numbered lists with ten or more items show both digits, and checklist boxes in numbered lists line up (thanks to @gaojunran).
- Chat: bold and italic text in a quote keeps the quote's colour (thanks to @gaojunran).

## [2.1.1] - 2026-10-04

### New

- **Git:** generate a commit message from the Source Control title bar, and the Generate button in the Git panel fills the message (thanks to @hd-o).
- Sessions: search the sessions list (thanks to @franzudev).
- Composer: paste large text a second time within a second to attach it as a file (thanks to @MltStephane).

### Improvements

- New session in an editor tab asks which workspace folder to use when you have several (thanks to @mmospanenko).
- Settings in a global `opencode.jsonc` apply in VS Code too.
- Git: upstream tracking matches the web app (thanks to @bashrusakh).
- Chat: reasoning stays folded while it streams, so the transcript stops jumping. Settings > Chat > Reasoning brings back the old behaviour.
- Chat: sessions whose last turn ran many tools open faster, and that turn's activity opens at once when you expand it.

### Fixes

- Chat: the chat no longer jumps line by line while a reply streams, and a message you send slides smoothly into view.

## [2.1.0] - 2026-10-01

### New

- Chat: shell steps have a Copy output button.
- Chat: a failed reply has Show response details with what the provider answered.

### Improvements

- Chat: copying selected text from a reply copies it as markdown.
- Chat: more than four changed files under an answer fold into a +N chip (thanks to @yulia-ivashko).
- Chat: very long error messages are collapsed (thanks to @yulia-ivashko).

### Fixes

- Chat: very large messages open without freezing, and long answers full of code or logs stream without slowing down (thanks to @yulia-ivashko).
- Chat: the row with the time and buttons under a message you just sent shows in full (thanks to @yulia-ivashko).
- Chat: the end of a reply that is still streaming fades out above the message box (thanks to @yulia-ivashko).
- Model picker: the list stays in place when you star a model (thanks to @yulia-ivashko).

## [2.0.4] - 2026-09-28

### New

- **Dutch interface:** OpenChamber can be used in Dutch (thanks to @herbkk).
- Enterprise mode: when an administrator turns it on with the policy file on the machine, connecting providers is off and update checks don't report usage.

### Improvements

- Settings opens right away the first time.

### Fixes

- Chat: comments you add in the message box stay on the message they were sent with. The last comment could drop off the message, also after a reload.
- Chat: Arabic, Hebrew and Persian text reads right to left in messages and in the message box, with punctuation, lists and quotes on the right side (thanks to @yulia-ivashko).
- Chat: an error in one session stays in that session and no longer appears in every other session you open (thanks to @internetisalie and @yulia-ivashko).
- Chat: a collapsed long message has a visible expand button that also works from the keyboard (thanks to @bashrusakh).
- Settings/Agents: OpenCode's own agents appear under Built-in Agents, without rename and delete (thanks to @DeryFerd).
- Worktrees: a long error in the New Worktree dialog wraps, so you can read the whole path (thanks to @yulia-ivashko).

## [2.0.3] - 2026-09-28

### New

- **Permissions: every session has a mode: ask, safety net or accept all.** The shield in the composer switches it.
- Settings/Providers: providers are a card grid, and one provider can hold several accounts.
- Settings: MCP servers and plugins are cards that show their status at a glance.

### Improvements

- **Run on several models replaces the Agent Manager.** The composer runs one prompt on several models, each run is one row in the sessions list, and its overview compares the answers.

### Fixes

- The extension no longer hangs at startup on Windows when the PowerShell profile sits in a OneDrive folder (thanks to @thewerthon).
- Settings/Providers: custom providers with an API key save again.
- OpenCode: the extension connects when you set your own `OPENCODE_PASSWORD`.
- Models: the model picker scrolls through providers with 40 or more models to the last one.
- Chat: commands that run as a subagent show a running card and then their result.
- Chat: subagent answers show formatted text.
- Chat: a message with only a linked GitHub issue can be sent (thanks to @hiro-nikaitou).
- Sessions: a session deleted outside the extension closes, and messages no longer fail with "Session not found" (thanks to @hiro-nikaitou).
- Worktrees: removing a worktree on Windows finishes, even when a session was still using its folder (thanks to @bashrusakh).
- Settings/Plugins: plugins from a private npm registry no longer show as not found (thanks to @Ex0ry).
- Usage: the Zhipu Coding Plan card shows its limits again (thanks to @CMBill).

## [2.0.2] - 2026-09-26

### Fixes

- The extension connects to OpenCode running as a background service.
- Chat: answers typed into a question form survive switching sessions.
- Agents: agents added by plugins show up in the composer without a reload (thanks to @hiro-nikaitou).
- Chat: the retry countdown shows again while OpenCode waits to retry.
- Chat: a dollar sign in regular text no longer turns the rest of the line into math (thanks to @hiro-nikaitou).
- Chat: long identifiers in Markdown tables wrap properly (thanks to @aiiibolo).
- Small model: commit messages keep working while plugins are still loading.

## [2.0.1] - 2026-09-24

### New

- **Diff: file tree mode.** A toolbar toggle turns the diff view into a file tree with one file open at a time.
- **Chat: comments stay on the reply.** Quoted text stays highlighted in the reply, and you can edit or remove its comment from there.
- Chat: the prompt navigator is available in the extension.
- **Chat: `/fork` with a message.** Type `/fork your message` to branch the session from its last finished reply and send the message into the new session right away.

### Improvements

- Git: the changes tree reads like a real tree, with collapsible folders and file names only.
- Chat: long code blocks stay smooth while they stream (thanks to @deatheros).
- Models: the model info panel shows for models from custom providers.
- Agents: pickers show an agent's display name.
- Settings/MCP: Code Mode has a Default choice that lets OpenCode decide per server.

### Fixes

- **Skills:** starting a message with `/skill-name` runs the skill again, no more "Command not found" error (thanks to @XiaChuerwu).
- **Diff view:** the left side of an edit diff keeps the file's indentation.
- Skills: Settings/Skills lists every skill OpenCode has, and built-in skills stay read-only (thanks to @aiiibolo and @hiro-nikaitou).
- Chat: `@name` handles and emails in a message no longer turn into missing file attachments that failed the whole message (thanks to @hdp01).
- Settings/Providers: editing a custom provider keeps its protocol, its API key variable and its reasoning levels as you configured them.
- Chat: subagent rows show live activity again when you open a session mid-run.
- Chat: the suggested next message shows up again after a reply.
- Chat: file mentions with spaces in the path attach the whole file.
- Chat: clicking a file link in a reply opens the file (thanks to @aiiibolo).
- Providers: GitHub Copilot and other known providers show their own logo (thanks to @aiiibolo).

## [2.0.0] - 2026-09-23

### New

- **OpenCode 2:** the extension now runs on OpenCode 2, so skills, agents, commands, MCP servers and plugins apply as soon as you save them. With OpenCode 1.x installed, it shows a screen to update, with one-click install. [Read the story on our blog](https://openchamber.dev/blog/opencode-v2/).
- **Code Mode:** the agent can call your MCP tools and plugin tools from one short script, and the chat shows a Script row with every call it made.
- Chat: fork a session from an agent answer.

### Improvements

- Chat: writing `/skill` anywhere in a message loads that skill with the message every time.
- Chat: permission requests say in plain words what the agent wants to do and where, and "Always" names exactly what it will allow.
- Chat: permission requests and forms appear above the message box, and forms walk through their questions one step at a time.
- Chat: web search results show as cards with the site, title, date and snippet.
- Sessions: optional animated activity indicators show running sessions in the sidebar and switcher (thanks to @mattv8).
- Reviews: new review sessions inherit the current session's permission auto-accept setting.

### Fixes

- Sessions: queued messages and auto-review wait until a session's subagents finish.
- Chat: edit and patch rows show their added and removed line counts again.
- Chat: an explicit Steer stays a steer after dismissing blockers (thanks to @JustinKeltner).
- Chat: approval cards show file changes that were missing from the preview.
- Chat: comment quote previews fill the available width, and comment highlighting is translucent again.
- Chat: message image export works when a message links to an external page (thanks to @ChangeHow).

### Misc

- Requires OpenCode 2.0.15 or newer.

## [1.24.2] - 2026-09-18

### Fixes

- **Startup:** opening OpenChamber no longer starts MCP servers and background work for every saved project and worktree, preventing runaway memory use (thanks to @knorby).
- Chat: malformed Markdown stays readable as plain text without crashing the chat.
- Chat: switching agents respects each agent's pinned model and thinking level (thanks to @maxiedaniels).
- Chat: context usage reflects the model that wrote the latest answer.
- Sessions: Rename closes the session menu and opens the name field again (thanks to @karimodm).
- Agent Manager: renamed multi-run sessions keep their group, and separate launches with the same label stay separate (thanks to @yulia-ivashko).
- Worktrees: Enter creates a worktree once from the branch or directory field; confirming text with an input method doesn't create it early.
- Chat: math formulas use the correct KaTeX fonts (thanks to @Dawnfz-Lenfeng).
- Themes: Catppuccin dark and light consistently use the Mocha and Latte palettes (thanks to @gbPagano).

## [1.24.1] - 2026-09-18

### New

- Chat: attach files and images to `/btw` messages through the file picker, paste, or drag and drop.

### Improvements

- **Sessions:** large session lists open faster and use less memory, with smoother scrolling across projects (thanks to @deatheros).
- Chat: lower CPU use while the agent thinks or writes a response (thanks to @deatheros).
- Interface: clearer checkbox and radio outlines, brighter secondary text, and larger labels make controls easier to read.

### Fixes

- Chat: sending a message no longer briefly flashes "OpenCode did not start a reply".
- Chat: the queue panel starts expanded, remembers your choice across sessions, and leaves the last messages readable above the queue and `/btw` panels.
- Chat: inline `$...$` formulas render correctly, and display formulas with apostrophes or ampersands no longer appear as red errors (thanks to @Dawnfz-Lenfeng).
- Settings/Usage: Gemini 3.x models such as Gemini 3.1 Pro are included in the initial model selection (thanks to @DeryFerd).

## [1.24.0] - 2026-09-17

### Improvements

- Chat: Agent labels and icons use more distinct colors from your VS Code theme.
- Appearance: Chat backgrounds, menus, and selected items match the corresponding colors in your VS Code theme more closely.
- Sessions: Sticky headers fade between sections as you scroll the session list, keeping the current section's controls at the top.

### Fixes

- **Sessions:** Reading a response beside your code no longer leaves a false unread dot when you switch to another chat (thanks to @yulia-ivashko).
- Sessions: Open New Session in Editor starts in the current workspace folder (thanks to @bashrusakh).
- Chat: Loading models no longer resets your choice, and reloading the extension remembers your selected thinking level, including Default.
- Chat: Switching sessions no longer loses attachments or carries them into another draft.
- Chat: Fixed memory use growing as you switch between sessions.
- Chat: Completed subagent responses render headings, lists, and code blocks correctly (thanks to @bashrusakh).
- Chat: The selection menu appears above or below your selection so you can still reach the text to copy it (thanks to @yulia-ivashko).
- Context: After compaction, the counter shows a dash until the next response reports usage, fixing the misleading percentage (thanks to @yulia-ivashko).
- Settings/Behavior: Changes made to your instructions outside OpenChamber appear when you reopen the page (thanks to @bashrusakh).
- OpenCode: Restarting OpenCode or closing the extension no longer leaves its old tools running in the background.

### Misc

- Usage: Removed the retired Crof service from usage tracking (thanks to @kydorn).

## [1.23.2] - 2026-09-14

### New

- Chat: Arrange work status sections in your preferred order.

### Improvements

- **Performance:** The extension becomes ready to use sooner, with faster project and worktree session lists and less background work competing with opening a chat.
- Sessions: Sidebar search runs when you press Enter, keeping typing responsive in large lists. Clearing the field resets results immediately.

### Fixes

- Sessions: Empty worktrees finish loading even when workspace setup is still running.
- Sessions: Archived subagents no longer reappear as active after an older refresh completes (thanks to @yulia-ivashko and @alexandrereyes).
- Settings/Projects: Project names keep the letters you type, and renaming preserves the default model and thinking setting (thanks to @yulia-ivashko).
- Settings/Usage: A failing provider no longer puts its error on another provider's page. Balance-only cards show their value without an empty usage bar (thanks to @yulia-ivashko).
- Chat: Turn stats no longer display implausibly high token speeds from unreliable timing measurements (thanks to @yulia-ivashko).
- Chat: The dictation overlay hides the message box's text and buttons underneath it.

## [1.23.1] - 2026-09-11

### New

- Settings/Sessions: Retention cleanup can target archived sessions only, counting their age from the archive date.
- Chat: Pasted and dropped files get references in the message draft automatically.

### Improvements

- **Chat:** Visual refinements to the message box, attachments, and menus make better use of the space in the sidebar and editor tabs.
- Chat: Attachments sit inside the message box, and queued messages start collapsed.
- Sessions: Markdown exports preserve attached quotes and comments with their source.
- Chat: Removed the changed-files bar above the message box and the extra file dropdown under answers in non-Git folders.
- Chat: Inline code uses colors from your VS Code theme.

### Fixes

- Sessions: Saved model, agent, and thinking defaults survive reloads and temporary provider unavailability, and their pickers display saved choices sooner (thanks to @alvins82).
- Chat: The first model you add to favorites stays saved after reloading the panel (thanks to @alvins82).
- Chat: Reloading panels or moving them between windows now closes old background connections, fixing a connection leak.
- Chat: Loading older history keeps your reading position, and the latest message stays in view as the message box grows.
- Chat: Reasoning and shell output continue following incoming text until you scroll up.
- Chat: File lists under answers use the turn's direct edits, reducing unrelated files from other sessions. Show more reveals files beyond the first four (thanks to @yulia-ivashko).
- Chat: Queued quotes and comments show their context in the message preview.
- Chat: Switching projects preserves the available slash commands.
- Sessions: Retention cleanup keeps protected child sessions and avoids false deletion failures for session families.
- Sessions: Enter saves a session rename from the sidebar.
- Projects: Settings save correctly for deeply nested workspace paths (thanks to @yulia-ivashko).

## [1.23.0] - 2026-09-09

### New

- Chat: Replies can contain collapsible Markdown sections that stay open as the answer streams.
- Projects: Store worktree setup commands and draft starters in the repository from Project settings. Repository commands require trust before running and after changes.
- Usage: ClinePass now shows five-hour, weekly, and monthly usage limits (thanks to @NemeZZiZZ).
- Usage: Charm Hyper shows your remaining Hypercredits and their dollar value (thanks to @airtaxi).
- Settings: "Always show scrollbars" keeps scrollbars visible when the pointer leaves a scrollable area.

### Improvements

- **Chat:** `/btw` now has a separate composer with its own draft, model, and effort. The "By the way…" text-selection action prefills a question with the selected passage (thanks to @ChangeHow).
- Chat: Completed live Activity can collapse into a tool and file-change summary while the final answer stays visible, following your Activity Default setting.
- Settings: VS Code keeps its own appearance and chat layout preferences, separate from web, desktop, and mobile.
- Settings: In narrow panels, Back returns from an item to its list before returning to the settings menu.
- Chat: Ctrl+N/P navigation works across model lists, menus, and autocomplete. The model picker reopens with your selected model in view (thanks to @ChangeHow).
- Settings/Chat: Send-shortcut and large-text paste options have clearer descriptions (thanks to @ChangeHow).
- Chat: More compact Markdown, smaller action buttons, and a softer final-answer divider make replies easier to scan.
- Chat: Text selection and comment highlights use a consistent, readable accent tint across themes.

### Fixes

- Sessions: New sessions and worktree sessions open without false history-loading errors.
- Settings: A failed screen load no longer triggers a broken reload of the chat.
- Chat: Forking a user message fills the destination composer with its prompt and attachments while keeping the original session's draft intact (thanks to @karimodm).
- Chat: Tools interrupted before a reload no longer keep a running timer indefinitely (thanks to @alvins82).
- Chat: Images attached to a sent message appear only once.
- Chat: Resizing the chat keeps the latest reply in view when following the end. Sending or collapsing Activity no longer creates a large blank space below it.
- Chat: Message details adapt to narrow panels without leaving gaps between the model, effort, and duration.
- Chat: Long Thinking output stays in a capped scroll box while streaming; scrolling upward pauses its automatic scrolling (thanks to @alvins82).
- Chat: Narrow tables keep their border and toolbar close to the columns (thanks to @ChangeHow).
- Usage: Failed refreshes keep the last known figures visible with an error, while other providers continue to load.
- Usage: OpenRouter reports key spending and limits accurately, including monthly spending for unlimited keys (thanks to @leducmaxime).
- Usage: Ollama Cloud dollar-based plans show monthly spending and extra credits; credential checks reject unreadable usage pages (thanks to @kydorn).
- Usage: NeuralWatt shows allowance percentages correctly in both used and remaining modes (thanks to @kydorn).
- Usage: Provider requests have enough time to connect on slower networks, fixing premature "fetch failed" errors (thanks to @ouyangjian28).
- Scrollbars: Hover reveals scrollbars in chat, Settings, and shared dialogs without moving the content sideways (thanks to @sergiofspedro).
- Language/Turkish: Activity and input-history settings use consistent agent and prompt terminology (thanks to @fitzgpt).

## [1.22.2] - 2026-09-05

### New

- **Comments on code.** Select lines, click the `+` in the gutter or right-click → OpenChamber → Add Comment, and write your note. It stays pinned to the code and goes out with your next message as a context card. Works in diffs too (thanks to @felipegenef).
- The extension is available in Turkish (thanks to @fitzgpt).
- Chat: prompt history. Arrow up and down in the composer bring back your earlier prompts, attachments included, and the history survives a reload. It covers the current session; Settings → Chat can widen it to every project and set how many prompts to keep, 40 by default (thanks to @mattv8).
- Chat: an "Enter sends" switch in Settings → Chat. On, Enter sends and Shift+Enter adds a line; off, the other way round. Ctrl/Cmd+Enter always sends. Nothing changes until you flip it (thanks to @claymor333).

### Improvements

- Chat: Markdown tables are readable again, columns take the width their content needs (thanks to @ChangeHow).
- Chat: the Summary, Tree, or Raw view you pick for a JSON tool result is remembered for every JSON card and after a reload (thanks to @karimodm).
- A fresh install uses VS Code's display language until you choose one in Settings.

### Fixes

- Settings/Providers: editing a custom provider keeps all of its model settings, and the protocol you chose is saved (thanks to @hehuaiyu).
- Chat: huge patches in tool cards open without freezing the page (thanks to @karimodm).
- Chat: pressing Enter to confirm text on a Japanese, Chinese, or Korean keyboard no longer sends a comment by accident (thanks to @ChangeHow).
- Goal Mode: when a reply is cut off by the length limit, the goal continues, and Resume gives it another try (thanks to @bashrusakh).
- Sessions: subagent sessions are found in projects with more than 200 sessions (thanks to @bashrusakh).
- Permission auto-accept works again with the stable OpenCode (thanks to @bashrusakh).
- On Windows, the status command and adding a folder to the workspace handle drive-letter case correctly (thanks to @pttydou).

## [1.22.1] - 2026-09-04

### New

- Settings: Fixel Text is available as an interface font.
- Usage: exe.dev usage windows are tracked.

### Improvements

- **OpenCode Go:** the usage request the extension sends now carries the `x-opencode-session` header OpenCode Go requires from 6 September. Chat traffic already had it.
- Chat: a queued message keeps its attached context, file mentions, and skill, and editing it brings them back to the composer.
- Sessions: starting a rename selects the whole title (thanks to @yulia-ivashko).

### Fixes

- Worktrees: removing a worktree no longer freezes the interface. It runs in the background with a progress toast (thanks to @yulia-ivashko).
- Worktrees: a worktree created from a branch behind its upstream now fetches first and branches from the remote (thanks to @jtatum).
- Worktrees: the New Worktree dialog keeps what you typed when the worktree list changes while it is open (thanks to @yulia-ivashko).
- Worktrees: a removed worktree leaves the sidebar under every project it was listed in (thanks to @yulia-ivashko).
- Thinking effort: picking Default sticks after a send and across agent or session switches, and a reopened session restores the effort its last message used (thanks to @yulia-ivashko).
- Settings: the theme no longer flips when you switch sessions across directories, and a theme the extension cannot fully report keeps your current preference (thanks to @kydorn).

### Misc

- The Settings Integrations page, which offered the Claude Code and Cursor plugin installs, is gone.

## [1.22.0] - 2026-08-30

### Improvements

- **Chat:** a session you open from the sidebar lands at its end and stays there. Switching sessions no longer jumps or renders half a conversation.

### Fixes

- Chat: a turn that OpenCode stopped no longer ends with nothing on screen. What OpenCode reported shows under the last message, and a message an idle session left unanswered is named as such.
- Chat: the status report (Ctrl/Cmd+Shift+L) lists the last session errors and rejected sends.

## [1.21.1] - 2026-08-29

### New

- **Turkish interface:** OpenChamber can be used in Turkish (thanks to @fitzgpt).
- Composer: pasting a big block of text offers to attach it as a `pasted-context-N.txt` file and leaves a reference at the caret. Settings → Chat can make it always attach or always paste inline (thanks to @makeittech).
- Multi-Run: a group can hold more than five models (thanks to @tomzx).
- Chat: a tool card with a file path has a quick-open button that opens the file in the editor (thanks to @robertoberto).

### Improvements

- Context usage reports a session's cost including everything its subagents spent (thanks to @igorvelho).
- Chat: the text the model writes before it asks a question appears right away instead of waiting until the turn ends (thanks to @makeittech).
- Usage: GitHub Copilot shows a single AI Credits window matching Copilot's token-based quota (thanks to @jakoss).
- The extension reuses its OpenCode output channel across managed-server restarts instead of making duplicates (thanks to @TTTPOB).

### Fixes

- **Chat:** a very large tool result is capped before it renders, so it no longer freezes the panel (thanks to @JSap0914).
- Chat: a code block with JavaScript template strings no longer sends the highlighter into endless backtracking (thanks to @makeittech).
- Chat: a diff with a truncated header no longer crashes the conversation (thanks to @pascalandr).
- Chat: a draft or recalled message with Windows line endings no longer throws "Selection points outside of document" every time you open it (thanks to @yulia-ivashko).
- Chat: a session no longer looks frozen after the webview reloads or opens late. Pending permission and question cards come back (thanks to @yangyaofei).
- Chat: a session no longer looks frozen after you dismiss the agent's questions and send a new task (thanks to @bashrusakh).
- Chat: when the turn-ending signal from OpenCode is lost, the working spinner clears within about a second instead of up to ten (thanks to @makeittech).
- `/btw` side questions: a btw session answers the side question instead of carrying on with the parent's plan, and it forks at the last completed turn, so it never inherits a reply that is still streaming (thanks to @pocharlies).
- Composer: typing three backticks leaves the caret inside the finished code fence, an empty input keeps a visible caret, and platform autocorrect behaves as it should (thanks to @franzudev, @TTTPOB, and @IbrahimKhan12).
- Chat scrolling: with "Follow new content while streaming" off, sending while scrolled up leaves the view where it is, and a middle-button pan or Shift+Space stops auto-follow the way the wheel does (thanks to @pascalandr).
- Chat scrolling: PageUp/PageDown in the prompt box no longer shifts the whole panel up.
- Chat: question prompts render Markdown (thanks to @pascalandr).
- Chat: a bare link next to CJK or full-width punctuation no longer swallows it (thanks to @gaojunran).
- Chat: inline code, chips, and model-picker highlights stay readable in high-contrast themes (thanks to @difagume and @bashrusakh).
- Chat: a finished reasoning block shows in full instead of replaying, the text-selection menu stays inside the window, and the sticky user-message header no longer fades over the reply (thanks to @makeittech).
- Chat: sending without a selected model says what is missing (thanks to @rvaldemar).
- Chat: `/init` stays in slash-command autocomplete after the conversation starts (thanks to @Dawnfz-Lenfeng).
- Chat: copying a message keeps Markdown spacing (thanks to @ChangeHow).
- Chat: a model you picked by hand survives switching between Build and Plan (thanks to @makeittech).
- Updates: updating OpenCode no longer fails with a bare "Bad Request". The extension names the release it will install and shows OpenCode's reason when it refuses (thanks to @mdatsev and @yulia-ivashko).
- "Add Project" adds the folder you chose to the workspace instead of failing (thanks to @bashrusakh).
- The extension starts in the current workspace folder instead of one restored from storage (thanks to @makeittech).
- Sidebar: pending permission and question badges are no longer covered by the hover actions (thanks to @makeittech).
- Sidebar: worktree branch search hides branches that do not match (thanks to @bashrusakh).
- Settings/Providers: after you save an API key or sign in, the provider no longer shows "Credentials missing" with its models hidden until you switch away and back (thanks to @herjarsa).
- Settings: number fields and selects no longer clip at large font sizes (thanks to @makeittech).
- Settings: Windows skill paths are classified correctly, so disabled and duplicate skills are hidden as intended (thanks to @Ttungx).
- Windows: closing VS Code stops the managed OpenCode process instead of leaving it running (thanks to @a0000001).
- Work status: undoing or redoing a parent session keeps its subagents at the same point in history (thanks to @alexandrereyes).

## [1.21.0] - 2026-08-26

### New

- **Chat: comment on a reply.** Select text in a chat message and choose Comment to attach that quote with your note to the next message. The selection stays highlighted while you type.
- Chat: context attachments. Diff and file comments, terminal selections, and linked issues and pull requests show as compact context cards, with a source header, the captured content behind an expander, and your comment below.
- Composer: hovering a context chip above the input opens a stacked preview of everything attached, where you can edit comments in place or remove items before sending.
- Permission cards answer to the keyboard. Alt+Enter allows once, Alt+Shift+Enter allows always, Alt+Backspace denies, and the keys are printed on the buttons.

### Improvements

- Chat: @ file mentions rank files and directories together by how well they match, so the file you typed is at the top. Multi-word queries match in any order, and a long path keeps the folder next to the file name visible.
- Search: Ctrl/Cmd+P matches the whole file path, so searching a folder name finds the files inside it.
- Search: pickers for agents, models, providers, and branches put the best matches first, match multi-word queries in any order, and ignore punctuation, so "gpt4o" finds "gpt-4o".
- Keyboard: dropdowns and pickers answer Ctrl+N and Ctrl+P for down and up, the session switcher opens focused on your current session, and shortcut labels show the binding you have set (thanks to @ChangeHow).
- Chat: Cmd/Ctrl+Shift+T cycles through every thinking level the selected model offers instead of stopping at the end (thanks to @nimobeeren).
- Chat: OpenCode notices share one style.

### Fixes

- Chat: the view no longer sticks on its loading screen on slow or remote connections, including code-server behind a reverse proxy (thanks to @VinciYan).
- Chat: the timeline dialog fits small windows instead of squeezing the message list to a couple of rows (thanks to @gaojunran).

## [1.20.0] - 2026-08-23

### New

- **/btw side questions:** type `/btw` and your question to ask something off-topic in a temporary session forked from the current one. The answer streams into a panel above the composer, which you can collapse, keep as a full session, or discard without touching the chat (thanks to @jaygupta17).
- Skills catalog: browse curated GitHub skill collections in a card catalog with search across sources and a link to each skill's repository.
- Settings/Projects: a project can pin a thinking level next to its model, for models that offer levels.
- Chat: an app link such as `spotify://` asks for confirmation before opening another app. You can trust a link type on one device and manage trusted links in Settings.
- Providers: more custom providers are supported.

### Improvements

- Settings: the workspace selector on Providers, Agents, MCP, Commands, and Skills only changes what those pages show, instead of moving the chat, session list, and file tree to another workspace.
- Chat: while a reply streams, the model status line under the last message turns into the finished message's info row in place.
- Usage: Z.ai credit limits appear alongside its other quota windows.
- UI: the default dialog close button is easier to click or tap (thanks to @rockinrimmer).

### Fixes

- Settings/General: changing the default model, variant, or agent no longer repoints an open chat that already carries a model you picked for it. Chats following the default still switch right away.
- Settings/Providers: the provider you select no longer jumps to another one when the chat selection or provider data changes.
- Chat: if OpenCode restarts while a response is running, the chat stops with an interrupted state and a notification to continue instead of hanging silently (thanks to @sum117).
- Chat: newly sent messages and highlighted code blocks no longer flicker, and Bash output grows with its content instead of being cut off.
- Chat: file paths in messages open from the session's workspace, even if you last browsed files in another workspace (thanks to @tomzx).
- Chat: a long user message can be expanded even when its final layout finishes after it first appears.
- Sidebar: sessions created outside OpenChamber appear in the sidebar and Recent list without a page refresh (thanks to @tomzx).

### Misc

- Settings/Integrations: the experimental page lists only integrations you can install. Unavailable and Coming soon entries are gone.

## [1.19.0] - 2026-08-19

### New

- **Settings/Integrations:** a new Integrations page lists the Claude Code, Command Code and Cursor plugins with install, update, setup and remove actions. Discord and Telegram are marked coming soon.
- Usage: Command Code plan limits appear in the Usage page and the work status panel.

### Improvements

- Usage: the context readout in the chat header shows the session's cost in its tooltip (thanks to @YunFeng0817).
- Attachments: text pulled out of Office and OpenDocument files is capped and shown more compactly, so a large document and its images no longer crowd out the rest of the message.

### Fixes

- **Chat:** an open conversation no longer keeps re-coloring the same code blocks in the background, which drove CPU use up while the chat sat idle (thanks to @makeittech).
- Settings: saving settings no longer wipes an OpenCode config written with unquoted JSON5 keys down to an empty `$schema` stub. Plugins, MCP servers and providers stay, and the change reports a failure (thanks to @makeittech).
- Chat: a new chat no longer saves its first message and then never starts when the last worktree directory was deleted; it falls back to the active project.
- Chat: typing with Chinese, Japanese or Korean input methods no longer breaks composition or throws the cursor to the end of the composer (thanks to @makeittech).
- Chat: the context readout no longer climbs past 100% after turns with many tool calls, and no longer jumps when you reopen an older session (thanks to @pocharlies).
- Projects: project names match the folder name exactly, so `.ssh` and `opencode-claude` no longer read as `.Ssh` and `Opencode Claude`. Names you set yourself are kept.
- Add Project adds the chosen folder to the workspace instead of showing a "Failed to add project" toast.
- The model menu no longer paints white text on a white highlight in a high-contrast theme, so the hovered or selected model stays readable (thanks to @bashrusakh).
- Skills Catalog: the misspelled source name ClawdHub now reads ClawHub (thanks to @makeittech).

## [1.18.4] - 2026-08-14

### Fixes

- **Chat:** new messages no longer jump above older ones once the message ID sequence rolls over. Loading history, reverting and redoing follow the same order as the conversation.

## [1.18.3] - 2026-08-14

### Improvements

- Chat images: a finished assistant reply collects its Markdown images into a compact gallery with thumbnails and full-screen previews, including workspace images across multi-root workspaces (thanks to @ChangeHow).
- Chat: the Focus Chat command and the Add to Context action put the cursor in the chat input, so you can keep typing.
- Usage: quota limits you chose to display refresh every three minutes, and you can refresh them by hand at any time.
- Usage: OpenCode Go quota tracking uses your existing OpenCode API key. No browser cookies or workspace ID needed.

### Fixes

- Sessions: switching projects selects a session that belongs to the new workspace (thanks to @makeittech).
- Chat: a message you already submitted stays with its session; a later project switch no longer sends it somewhere else (thanks to @makeittech).
- Chat: typing `!` for shell mode no longer leaves the `!` in the command or puts the caret on the wrong side of it (thanks to @RyderAsKing).
- Chat: line numbers with three or more digits no longer wrap in code blocks (thanks to @ChangeHow).

## [1.18.2] - 2026-08-10

### New

- Usage: xAI quota reporting (thanks to @iamhenry).

### Improvements

- Chat: shell command output is expanded by default, and adding a message to context puts focus back in the composer (thanks to @pascalandr, @makeittech).
- Chat: the composer caret is easier to see.
- Notebooks: notebook links open in the notebook editor when a compatible extension is installed (thanks to @TTTPOB).
- UI: dialogs, dropdowns, popovers and tooltips share the same glass styling.

### Fixes

- **Settings:** OpenCode configuration changes gather behind a single Apply & Restart action, so OpenCode no longer restarts after every edit. The confirmation warns you when active chats will be stopped (thanks to @makeittech).
- Chat: a queued message no longer sends into a response that is still streaming, and tool cards left running by an interrupted response settle instead of staying stuck (thanks to @makeittech).
- Chat: a message you submitted before switching sessions stays with the session and workspace you sent it from. If you switch away it is cancelled, never delivered to another runtime (thanks to @Wsyjq).
- Chat: a fresh message no longer replays its entry animation after it has been shown (thanks to @makeittech).
- MCP: authorization handles browser callbacks more reliably, settings show clearly which servers are available, and a failed connection offers a retry action.
- Settings: quick edits to notification templates no longer overwrite one another, and the collapsed-user-message preference sticks (thanks to @AmanTahiliani, @pascalandr).
- Attachments: removing an attached Office or OpenDocument file also removes the images taken out of that document (thanks to @chiamsun).
- Security: archive extraction updated for GHSA-xcpc-8h2w-3j85 (thanks to @mel0nyrame).

## [1.18.1] - 2026-08-04

### New

- **Sessions:** an archived session can be restored to the active list, from the sidebar context menu, the archived-sessions page or the bulk-selection bar (thanks to @makeittech).
- Chat: Ctrl/Cmd+L adds the selected text to the chat input, or focuses the input when nothing is selected.

### Improvements

- Providers: an OAuth-only provider shows a Connect flow in place of the API key form, and its models appear once you are signed in.
- Providers: a sign-in that needs extra details, such as GitHub Copilot Enterprise, asks for them before it opens the browser.

### Fixes

- **Providers:** signing in to an OAuth-only provider, such as Cursor, completes in the browser. The login is stored and the provider updates, so you are no longer left signed out.
- Providers: the copy button for device codes works.
- Chat: a model you chose by hand stays selected after a delegated subtask finishes; it no longer reverts to the agent's default model.

## [1.18.0] - 2026-08-04

### New

- **Providers:** add and edit custom OpenAI-compatible providers in Settings, with their endpoint, models, credentials, headers, and configuration scope (thanks to @makeittech).
- Localization: the interface is available in German (thanks to @SGD-DEV).
- Settings/Skills: skills kept in the workspace's own `.agents/skills` folder show up for the active workspace (thanks to @makeittech).
- Usage: DeepSeek quota is tracked (thanks to @airtaxi).

### Fixes

- Chat/Tools: Bash output reads as it did in the terminal instead of showing raw escape codes for progress bars and rewritten lines (thanks to @catan271).
- Chat: queued messages retry after a failed send or an interrupted turn instead of sitting stuck until the next session update.
- Chat: assistant messages no longer run HTML.
- Chat: clicking an apply_patch result opens the file you clicked instead of always the first one (thanks to @nabsiddiqui).
- Settings/Skills: renaming a skill keeps its instructions and supporting files. The rename action only shows for skills OpenChamber can safely move (thanks to @makeittech).
- Usage: Kimi for Coding counts usage correctly whether the provider reports what you used or what is left (thanks to @makeittech).
- Sessions: archiving and unarchiving stays inside the current workspace.
- Sidebar: a worktree shared by two projects appears once.
- Sidebar: session titles no longer clip at the ends of their rows.

## [1.17.2] - 2026-08-01

### Improvements

- Chat: a tool description shows the glob pattern when the tool was given one.
- Sessions: a session with an agent working shows a live activity dot even while the sidebar is collapsed (thanks to @pascalandr).

### Fixes

- Permissions: per-session auto-accept answers permission requests as they arrive when it is turned on.
- Chat: messages that arrive right after the connection opens no longer disappear.
- Chat: clicking the padding around the composer puts the cursor in the text (thanks to @IbrahimKhan12).
- Chat: the `/` menu lists a skill once when a command shares its name (thanks to @IbrahimKhan12).
- Usage: every Z.ai usage window shows up in the usage view.

## [1.17.1] - 2026-07-29

### New

- **OpenCode updates:** the extension can update a managed OpenCode installation and restart it for you. A server you manage yourself is left alone (thanks to @yulia-ivashko).

### Improvements

- **Chat tools:** a Bash card shows output while the command is still running, in a pane of fixed height that follows new lines until you scroll away. The timer keeps counting to the real end instead of stopping at 300 seconds.
- Chat: a slash-command starter picks up whatever you already typed in the draft and passes it as the command's arguments.
- Usage: an OpenAI business account shows the spend limit you configured for Codex (thanks to @jrandiny).

### Fixes

- Chat: a stalled response reconnects instead of hanging in the extension.
- Chat: a history you loaded to the end stops offering "Load older" after a refresh.
- Chat: messages you removed by reverting stay gone after you send the next message.
- Settings: subpanels keep a visible vertical scrollbar and lose the horizontal one (thanks to @sergiofspedro).

## [1.17.0] - 2026-07-28

### New

- **Context panel:** Changes, pull requests, files, terminal, notes, plans, previews, and side chats live in one resizable panel with a rail to switch between them. The pull-request view shows checks and comments as they land, and a failed check or a comment can go straight into a chat draft.
- Chat: text selected from a Markdown code block keeps its fences, language, and block structure when you add it to the composer or start a session with it (thanks to @ChangeHow).
- Settings: an option hides starter suggestions on the new-session screen.
- Usage: Crof and NeuralWatt quotas are tracked (thanks to @kydorn).

### Improvements

- **Chat composer:** what you type renders as you type it, with Markdown emphasis, attention lines, file and agent mentions, slash commands, snippets, attachment citations, and `~path` references. A file mention can be edited in place.
- Sessions: the sidebar uses clearer project zones and single-line rows, with folders after ungrouped sessions and archived sessions kept in their workspace sections.
- Chat/Permissions: sending a message while a permission prompt is open denies what is pending in the session and its subagents, then queues your message for the next turn (thanks to @tomzx).
- Chat/Subagents: a subagent chat can be prompted while direct subagent prompting is on, even before the parent session has loaded.

### Fixes

- Sessions: chats sort by activity again. A chat moves in the list when it starts or finishes, and stops reshuffling while a response streams.
- Chat: jumping to a message in a long conversation lands on the right one even when the rows above it have not been drawn yet.
- Chat: code blocks stop shifting lines and merging into nearby text while they render, and copied code keeps its original text (thanks to @ChangeHow).
- Usage: Crof no longer reports "Unsupported provider" (thanks to @kydorn).
- Shortcuts: double-Escape can no longer be primed while the current session is not the active one.

## [1.16.3] - 2026-07-22

### New

- **Chat attachments:** attach Office and OpenDocument files (`.docx`, `.pptx`, `.xlsx`, `.odt`, `.odp`, `.ods`). Their text and the embedded images OpenChamber can read are pulled out before the message goes off.
- Chat attachments: more source-code formats, notebooks, HAR files with credentials and cookies stripped, SVG and Draw.io drawings, and HEIC/HEIF images. The composer warns you when the chosen model may ignore an attachment type.

### Improvements

- **Performance:** opening and switching sessions in a big workspace puts the selected and visible chats first.
- Chat: an assistant turn shows model, agent, thinking level, duration, and time together in its footer, and replies split by a hidden system or subagent prompt read as one turn.
- Sessions: workspace groups are ordered by hand by default. A sorting choice you made yourself stays as it is.

### Fixes

- Performance: a failed refresh keeps the session list you had, a parent session no longer vanishes when its sub-sessions load first, and session data stays inside its own workspace and view.
- Chat: the working indicator names the model actually writing the reply, streaming at the bottom no longer jitters, and a new user message finishes its entry animation instead of snapping into place.
- Chat/Tools: attachments returned by plugin and custom tools stay visible after streaming and refreshes, with the same image previews and file chips as your own attachments (thanks to @FrostiDrinks).
- Cursor: opening a chat no longer crashes when the editor webview lacks its usual messaging APIs, and a closed editor tab stops receiving late streaming messages (thanks to @makeittech).
- Startup: the active workspace is worked out before saved state is restored, so a project outside the editor workspace cannot replace it.
- Agent Manager: creating a worktree recovers when an earlier Git operation left the repository locked, and removing a worktree while its setup is still running no longer brings it back.

## [1.16.2] - 2026-07-18

### New

- Sessions: a new draft or session stays with the workspace selected in the sidebar, including multi-root and nested workspaces (thanks to @bashrusakh).

### Improvements

- **Settings:** every page uses the same responsive layout, navigation is grouped by area, and a save failure is shown in the page header.
- Settings: agent tool permissions separate inherited rules from explicit ones and list session-granted rules on their own (thanks to @makeittech).

### Fixes

- Permissions: per-session auto-accept works again, survives an extension restart, and covers subagent sessions while an OpenChamber view is open.
- Chat: when creating a session fails, the new-session draft stays open with the prompt you submitted.

## [1.16.1] - 2026-07-14

### Improvements

- Chat: a shell-mode command card updates its status and output while the command runs, and highlights the command and its output.

### Fixes

- **Performance:** a large workspace session list no longer regroups every session while chats stream.
- Chat: opening a long chat after an empty or aborted agent turn no longer reloads bigger and bigger parts of its history.
- Chat: a task card follows its own subagent when several run at once, so its activity and "Open subtask" no longer point at another session.

## [1.16.0] - 2026-07-13

### New

- Settings: an editor font size setting for the code editor (thanks to @bashrusakh).
- Usage: OpenCode Go usage is tracked.

### Improvements

- Chat: a session with an active [goal](https://docs.openchamber.dev/session-goals/), started from the web or desktop app, shows the goal strip and its live status above the composer.
- Notifications: subagent completion notifications follow the same settings as the main app.

### Fixes

- Chat: code blocks are highlighted again. The webview's security policy was blocking the syntax highlighter (thanks to @bashrusakh).
- Chat: a queued message sends when the session is already idle instead of waiting forever (thanks to @bashrusakh).
- Chat: a pending agent question stays answerable after a restart, and a renamed session keeps its new title (thanks to @bashrusakh).
- Chat: tool output renders for tools that return something other than text (thanks to @bashrusakh).
- Sessions: pinned sessions survive a refresh (thanks to @bashrusakh).
- Agents: saving agent settings from the UI keeps custom YAML frontmatter fields (thanks to @bashrusakh).
- Windows: a difference in drive letter casing no longer splits one project into duplicates (thanks to @bashrusakh).

## [1.15.0] - 2026-07-10

### New

- Chat/Tools: every tool call expands to show its input, result, and errors, including MCP, plugin, and custom tools. Read and Skill stay compact links to their files.
- Chat/Tools: a JSON result opens in navigable summary, tree, and raw views.
- Chat: code blocks can show line numbers that stay aligned while text streams in.
- Chat: a Wrap Code Block Lines setting controls how long lines wrap.
- Editor Integration: "Add to Context" and the active-editor pin selection use workspace-relative filenames, so the model reads the right file when two files share a name (thanks to @Catan).

### Improvements

- Chat: Mermaid diagrams have zoom controls (thanks to @c-w-xiaohei).
- Chat/Tools: an expanded file-edit or patch result has a button per file to open the diff or jump to the first changed line in the editor.

### Fixes

- Chat/Thinking: reasoning parts stay separate and in the order they happened, and a collapsed preview no longer ends with empty HTML comments.
- Chat: with Sticky User Header on, a user message no longer floats over earlier messages in a long conversation.
- Chat: a message that timed out or lost the connection after OpenCode accepted it stays in the conversation instead of being marked failed.

## [1.14.1] - 2026-07-07

### New

- Chat: the timeline dialog loads older messages when the session history is not fully fetched yet.

### Improvements

- Chat: file references with a line range like `src/file.ts:10-20` are clickable (thanks to @Catan).

### Fixes

- Chat: favorite models stay saved after the extension restarts (thanks to @Catan).
- Settings: closing Settings returns to the view you came from (thanks to @Catan).

## [1.14.0] - 2026-07-05

### Improvements

- Chat: loading older messages keeps your scroll position steady.

### Fixes

- Chat: the stop button aborts a session running in a different project or worktree. Those aborts used to do nothing at all.
- Startup: on Windows, OpenCode installed via npm launches from paths with spaces such as C:\Program Files\nodejs, a binary path pasted with quotes into the Opencode Binary setting works, and the extension also looks in the system-wide npm prefix and Scoop's shims.

## [1.13.9] - 2026-07-02

### Fixes

- Agents: clearing an optional agent field removes it from the agent config, where it used to save a `null`.
- Startup: the extension looks past OpenCode desktop app installs when it hunts for the standalone OpenCode CLI.
- Chat: late-loading tool content, subagent content and streaming Thinking blocks no longer pull the conversation away from the latest message or fight your scrolling.
- Chat: an embedded JSON example in a message stays text and no longer renders as a generated-result card.
- Sync: a chat wakes up properly after an idle reconnect, instead of leaving sessions stuck as busy.

## [1.13.8] - 2026-06-29

### New

- **Chat: choose what Enter does mid-reply.** A Follow-up behavior setting either steers your message into the agent's current turn or queues it until the turn finishes. It takes over from the old queue-mode toggle (thanks to @bashrusakh).

### Fixes

- Sync: a connected but quiet session, say an agent running a long tool call, stops kicking off a background refresh every 15 seconds (thanks to @tomzx).

## [1.13.7] - 2026-06-28

### Fixes

- Providers: the Add provider form stays open while provider data refreshes or you pick a model in the background. It used to snap back to an existing provider.
- Chat: with tool calls such as Bash and Edit expanded by default, scrolling no longer twitches, and slow scrolling no longer jumps past several messages.

## [1.13.6] - 2026-06-28

### Improvements

- Chat: scrolling stays steady while you send, queue, stream, switch sessions, and load older messages.

## [1.13.5] - 2026-06-27

### Misc

- No notable changes.

## [1.13.4] - 2026-06-27

### New

- Japanese: the interface is available in Japanese (thanks to @yuchi0531).
- Chat: drag a queued message to move it up or down the queue (thanks to @makeittech).

### Improvements

- Models: the model picker keeps your provider groups open and in the order you put them, and Shift+Delete drops a model from recents (thanks to @makeittech).

### Fixes

- Chat: sending a message closes an open question, so the composer no longer keeps the answered prompt on screen (thanks to @tomzx).
- Chat: a conversation pinned to the bottom stays still after you send, and opening an older session lands on the latest message right away.
- Agents: editing an agent on an external OpenCode server no longer says it saved when it did not (thanks to @makeittech).
- Providers: the add-provider form keeps the provider you picked (thanks to @IbrahimKhan12).

## [1.13.3] - 2026-06-24

### New

- Agents: agent settings have thinking variant, temperature, and top-p controls (thanks to @bashrusakh).

### Improvements

- Agents: clearing temperature or top-p removes the override (thanks to @bashrusakh).
- Settings: your font size and padding apply inside the extension (thanks to @Sin991114).

### Fixes

- Chat: picking one of your own skills from the slash menu runs the skill instead of typing its name into the message (thanks to @IbrahimKhan12).
- Chat: a code block in your own message keeps characters like `<` and `->` (thanks to @bashrusakh).
- Chat: Arrow Up opens prompt history again when the cursor sits at the start of the composer.
- Chat: pasting text with an `@` in it no longer pops up file mentions (thanks to @charpeni).
- Chat: switching sessions or loading older messages no longer jumps the conversation backward or makes it wobble (thanks to @herjarsa).
- Sessions: a new session stays with the folder you picked (thanks to @bashrusakh).
- Sessions: pinned sessions and folders stay in the sidebar when a session list comes back empty (thanks to @bashrusakh).
- Settings/Models: per-model visibility and sibling model choices stay saved (thanks to @attilaszasz).
- Settings/Skills: the skills catalog reloads after you change catalog settings (thanks to @gokulkgm).
- Usage: MiniMax M3 and Token Plan usage read the provider's current responses again (thanks to @baruchvitorino).
- Startup: managed OpenCode processes left over from a crash are cleaned up on the next start.

## [1.13.2] - 2026-06-18

### Improvements

- **Chat:** long conversations and big session lists stay smooth while a reply streams in (thanks to @bashrusakh).
- Startup: the extension starts faster, it no longer waits for the default OpenCode config.

### Fixes

- Chat: the last words of a streamed reply are no longer cut off (thanks to @IbrahimKhan12).
- Chat: paragraphs in a reply have space between them again (thanks to @foundryseven).
- Startup: your manual and per-folder model choices survive a restart.

## [1.13.1] - 2026-06-17

### Improvements

- Chat: pinned welcome starters are on screen as soon as a new draft session opens.
- Chat: the context usage indicator is a round progress ring.
- Startup: providers and agents load faster.

### Fixes

- Chat: a reply full of code no longer freezes the page while it highlights.
- Chat: an amount like `$50` stays an amount instead of being read as math.
- Agents: deleting a built-in agent leaves it in place instead of quietly disabling it.
- Agents: deleting an agent whose definition is missing shows an error instead of doing nothing.

## [1.13.0] - 2026-06-15

### New

- Sessions: session rows now use a cleaner single-line layout, and a new control next to "archive all" toggles archived sessions on or off.

### Improvements

- Sessions: the list now groups sessions under their workspace, so pinning sessions and moving them into folders work as expected.
- Chat: custom-answer question textareas resize more steadily while typing (thanks to @bigcoder84).
- Chat/Performance: long conversations now use virtualized rendering to keep large histories responsive.
- Chat/Input: Arrow Up moves the cursor inside multi-line drafts again instead of always opening prompt history.
- Sessions: session menus now include a delete action (thanks to @ShogunPanda).
- Settings/MCP: importing MCP snippets from OpenCode config works again (thanks to @youzini).

### Fixes

- Startup: the extension opens faster — recent sessions, models, providers, and projects appear instantly from cache and refresh in the background, and the loading screen no longer lingers after the interface is ready.
- Startup: requests made while OpenCode is still starting now wait briefly for it to become ready instead of failing, and if OpenCode fails to start the error now includes what it reported.
- Chat/Input: tab-completing a mention no longer changes the selected agent (thanks to @Quat3rnion).
- Sessions: deleting a parent session no longer brings deleted child sessions back into the sidebar (thanks to @panzeyu2013).
- Sessions: switching sessions no longer leaves the chat area blank in some cases (thanks to @panzeyu2013).

## [1.12.4] - 2026-06-11

### New

- Sessions: added an action to archive all sessions (thanks to @jjdubski).
- Workspaces: added multi-root workspace support, including workspace folder switching in the extension (thanks to @mmospanenko).
- Settings: added search across settings pages.
- Chat/UI: added a setting to collapse long user messages.
- Usage: added Cursor quota tracking.
- UI/Localization: added French extension translations (thanks to @pascalandr).

### Improvements

- Agent Manager: creating isolated runs now opens sessions immediately while worktree setup continues in the background.
- Agent Manager: hidden models now stay hidden in multi-model selection controls (thanks to @kjhq).
- Sessions: chat folder assignments now stay in place after reloads.
- Sessions: session and folder rows now have right-click menus for their available actions.
- Chat: table copy actions now include a Markdown format option (thanks to @kjhq).
- Chat: `@agent` mentions in rendered messages now use the primary accent color.

## [1.12.3] - 2026-06-05

### Improvements

- Startup: OpenCode health checks now work with OpenCode 1.15.x.

## [1.12.2] - 2026-06-05

### Improvements

- Startup/Windows: the extension now detects more OpenCode installs from PATH, npm, Scoop, and Chocolatey.
- Chat: prompts sent while creating or switching target sessions now stay attached to the intended workspace directory.
- Files: chat and tool links now handle Windows drive-letter and backslash paths.

## [1.12.1] - 2026-06-03

### New

- Chat: completed turns can now show changed-file chips with per-file additions and deletions, controlled by a new Chat setting.
- Sessions: recent sessions now stay visible inside project groups, and new or worktree sessions stay in the correct project/worktree group.

### Improvements

- Chat: LSP tool calls now show the operation, file, and cursor position more clearly, and JSON tool output can be toggled between formatted and raw views or copied.
- Chat: streaming messages now appear correctly after startup, and activity/status rows show for the active session.
- Sessions: session titles update from live session events, and the extension now consistently loads all existing OpenCode sessions.
- Settings/OpenCode: OpenCode CLI path, update-notification preference, keyboard shortcuts, and protected-session settings now stay saved after changes.
- UI/Time: the time-format preference now applies to chat timestamps, usage reset times, scheduled tasks, passkeys, and usage last-updated times.

### Fixes

- Chat: completed responses no longer lose late-arriving summaries, token counts, errors, structured output, or changed-file details.
- Chat: question cards now show an error or no-longer-pending message when submit or dismiss fails instead of silently doing nothing.
- Chat: the first prompt in a new session no longer gets stuck before sending.

## [1.12.0] - 2026-06-03

### New

- Chat: added customizable draft welcome starters from commands and skills, including guided commands for catch-up, debugging, exploration, and approach comparison.
- Chat: assistant answers now have a dialog for starting a new session from that answer.

### Improvements

- Chat/UI: markdown-rendered user messages now preserve line breaks.
- UI/Theming: chat colors now map more closely to the active editor theme, and the session UI has been refined.
- Reliability/Startup: Restart API Connection now uses the same loading and reload flow as startup.

### Fixes

- Chat/Input: queued messages no longer auto-send before the active session is ready, and thinking-variant choices are preserved for generated messages.

## [1.11.7] - 2026-05-27

### New

- Usage: added a setting to hide prediction rows on usage cards (thanks to @ermanhavuc).

### Fixes

- Chat/Input: selecting an agent now switches to that agent's configured model, and malformed tool diffs no longer break chat rendering (thanks to @Adrian-Eckardt).
- Reliability/Streaming: restored live streaming in the extension.

## [1.11.6] - 2026-05-25

### New

- Settings/Plugins: added a Plugins page for managing opencode plugins, with npm update checks and user/project scopes (thanks to @Quat3rnion).

### Improvements

- Perf: Git repository lookups in the extension now avoid repeating the same Git read commands during refreshes.

## [1.11.5] - 2026-05-25

### New

- Voice: OpenAI-compatible custom speech providers can now use API keys (thanks to @yangyaofei).

### Improvements

- Chat/Input: pending image attachments now show previews, sent image attachments can be cited from assistant messages, and markdown source mode highlights formatting while you type.
- Chat: queued messages now send to the session they were queued from, even if you switch sessions before they are sent.
- Settings/Skills: installed skills are discovered more accurately, skill files opened from tool messages now load correctly, and snippet names keep their canonical casing (thanks to @jkker, @isanchez404).

### Fixes

- Chat/UI: chats keep following the latest response after final task summaries, activity reasoning no longer flashes before settling, and assistant timestamps stay visible on narrow layouts.

## [1.11.4] - 2026-05-22

### New

- Sessions: opening a session now fetches a smaller initial message page, while still expanding enough to show the latest user turn when needed.

### Improvements

- Sessions: switching between chat sessions now keeps less inactive message history in the webview, especially after opening large conversations.
- Chat: task tool results use final task summaries when available instead of repeatedly loading child-session messages.
- Chat: task tool polling in the extension now uses smaller message fetches while subtasks are active or idle.
- Chat: markdown file links now cap path checks in the extension, reducing stalls in messages with many inline paths.
- Chat: the extension header reads only the active session title and latest usage data instead of reacting to the full session list.

## [1.11.3] - 2026-05-19

### New

- Editor Integration: Add to Context now attaches the selected code as context instead of pasting a formatted block into the input.
- Editor Integration: Add File to Chat now attaches selected files instead of inserting file mentions.
- Editor Integration: Add to Context, Add File to Chat, Explain, and Improve Code now target the active session editor when one is open.
- Chat: slash command autocomplete now includes skills and clearer command/type badges.
- Usage: added Wafer.ai quota tracking (thanks to @bowber).

### Improvements

- Chat: session editor tabs now update their title to match the session title.
- Sessions: session rows now include an action to open a chat as editor tab.
- Notifications: completion, question, and permission notifications now use the extension notification settings and shows as multi-platforn native notifications.
- Chat: question cards now include copy buttons for Markdown and JSON (thanks to @robertoberto).

## [1.11.2] - 2026-05-18

### New

- Chat: thinking blocks can now be collapsed, and expanding tool details feels smooth (thanks to @ermanhavuc).

### Improvements

- Chat: reverting or forking messages now keeps file attachments in place, with clearer undo/redo controls (thanks to @youfch, @ermanhavuc).
- Sessions: root project sessions now show up correctly in the session switcher (thanks to @isanchez404).
- Skills: installed skills now match OpenCode's own skill list more closely.

## [1.11.1] - 2026-05-15

### New

- Chat/Sessions: added a session switcher to the chat header.

### Improvements

- Chat/Subagents: opened subagent sessions read-only in the context panel and made subagent chats read-only.
- Usage: quota reset times now display in your local timezone.
- Skills: the skills catalog now keeps the selected source label visible when switching sources (thanks to @kjhq).

### Fixes

- Chat/UI: sorted-mode tool paths animate consistently, and tooltip crashes are guarded defensively.

## [1.11.0] - 2026-05-14

### Improvements

- Chat/Input: queued messages now auto-send one at a time in FIFO order, and model/agent selections persist across reloads (thanks to @lyxxx708, @chutastic).
- Chat/Performance: virtualized more timeline content, deferred heavy tool output, and improved scroll-to-bottom behavior.
- Editor Integration: chat commands now wait for the sidebar webview before sending selections, file mentions, explain prompts, or improve prompts.
- Reliability/Streaming: extension SSE reconnect delays now abort cleanly and disposed chat webviews clean up their live streams.
- Agent Manager: settings changes now sync into Agent Manager views immediately.
- Sessions: archived-session bulk delete now works reliably from the extension sidebar (thanks to @jjdubski).

### Fixes

- Chat/Permissions: restored `@agent` mentions in sent messages and parent-session auto-accept for child-session permissions.
- Editor Integration: active-editor context updates now ignore stale broadcasts.
- UI/Reliability: added smaller fixes for chunk-load recovery, locale retry behavior, stale attachment reads, and accessible session controls (thanks to @isanchez404).

## [1.10.4] - 2026-05-09

### New

- Git/Worktrees: pull-request worktrees can now reuse an existing local branch when it matches the PR head.

### Improvements

- Chat/Input: model, variant, and agent labels collapse better on narrow widths.
- Reliability/Sync: preserved message part update ordering (thanks to @isanchez404).

### Fixes

- Git: deduplicated lightweight and full status refreshes separately, preventing stale or mismatched Git updates during background polling (thanks to @isanchez404).

## [1.10.3] - 2026-05-08

### Improvements

- Chat/Scrolling: rebuilt auto-follow behavior for active responses.
- Chat/UI: tightened scroll-to-bottom behavior and code-block scrolling handoff.
- Skills/Reliability: ignored outdated skills catalog and repo scans.

### Fixes

- Chat/Scrolling: saved scroll positions restore consistently after session switches, hydration, and draft-to-session transitions.
- Chat/Input: fixed attachment-only queued sends, stale attachment restores, stale file-search results, autocomplete tab handling, and focusable removal controls (thanks to @isanchez404).
- Reliability/Sync: reduced stale and duplicate live-state updates across request arrays, retry metadata, streaming indicators, and session status events, cutting unnecessary rerenders and stuck activity states during long-running chats (thanks to @isanchez404).
- Chat/Reliability: added smaller polish fixes for text-selection cleanup (thanks to @isanchez404).

## [1.10.2] - 2026-05-07

### Improvements

- Chat/Reliability: stabilized live turn rendering and session sync caches.
- Terminal: improved Android tablet keyboard handling, including control-key shortcuts, and kept app shortcuts from stealing focus while typing in the terminal (thanks to @Dav1dch).
- Terminal: set a UTF-8 locale for terminal sessions (thanks to @liyiopener).
- Usage: OpenRouter credit balances now avoid misleading percentage displays and use clearer labels across usage views (thanks to @zerone0x).
- Reliability: split the extension into a dedicated app root.

## [1.10.1] - 2026-05-06

### New

- UI/Localization: added Polish interface translations, expanding language support for Polish-speaking users (thanks to @levy52).
- Sessions: added a quick archive action directly on session rows (thanks to @zoubenr).
- Chat/Timeline: added full-text timeline search across user, assistant, and tool messages in a session.

### Improvements

- Chat/Reliability: pending questions now survive session switches and directory eviction.
- Reliability/Sync: aligned session status parsing and reconnect reconciliation (thanks to @vhqtvn).

### Fixes

- Startup/Reliability: configured OpenCode CLI paths are now validated before managed startup, with clearer errors for missing, non-executable, or app-bundle paths.
- Performance/Reliability: reduced duplicate extension initialization, deferred heavier views, lowered managed runtime status overhead, optimized markdown file-link detection, reduced sync recovery payloads, and suppressed expected missing-directory noise.

## [1.10.0] - 2026-05-05

### New

- Chat/UI: added the currently open editor file to chat context (thanks to @daveotero).
- Settings/Behavior: added a dedicated Behavior page with global `AGENTS.md` configuration and response style presets.
- Chat/UI: added a wide layout option.

### Improvements

- Chat/Scrolling: preserved per-session scroll position and kept generated prompts scrolled into view (thanks to @jwcrystal).
- Settings/UI: improved settings scrolling and empty states (thanks to @Yabuku-xD).
- GitHub/MCP: improved fork-aware issue and pull-request listing, PR status handling, and remote MCP header handling (thanks to @corrm, @ricautomation).

### Fixes

- Chat/Streaming: reduced text flicker, preserved first chunks reliably, and kept long agent sessions from hanging during active responses (thanks to @pasta-paul).
- Models/Providers: fixed slash-containing model IDs, refreshed model metadata after OpenCode restarts, and added safer concurrency controls for sessions sharing the same provider (thanks to @yart, @Yabuku-xD).

## [1.9.10] - 2026-04-28

### New

- UI/Localization: added Korean interface translations and default new installs back to English when no language has been chosen (thanks to @An-jinu).
- Usage: added MiniMax and Ollama quota support.

### Improvements

- Chat/Models: unified the model picker with a cleaner selection flow (thanks to @daveotero).
- Chat/UI: improved split-response action placement, error-message alignment, tab close affordances, and overscroll behavior.
- Windows: normalized drive-letter paths in extension webviews (thanks to @sdunfeng).
- Reliability/Startup: hardened managed OpenCode startup, preserved shell PATH reliably, and improved stream/proxy recovery with heartbeat support (thanks to @An-jinu).

### Fixes

- Sessions/Sidebar: fixed stale session, folder, project, and worktree state after mutations, and polished pinned-session indicators (thanks to @corrm, @Yabuku-xD).

## [1.9.9] - 2026-04-26

### New

- UI/Localization: added translated interface strings for Spanish, Brazilian Portuguese, Ukrainian, and Simplified Chinese, with language selection available in extension settings.
- Settings/Appearance: added selectable interface and code fonts with 10 choices each, and reorganized appearance sections.
- Chat/Workflow: added keyboard turn navigation, widened chat content, and introduced a local workspace review slash command.

### Improvements

- Chat/Context: autocomplete and mention results are now easier to scan, with fuller results and clearer active-tab behavior while drafting.
- Chat/Tasks: todo list progress now updates live as task status changes, and task/model status hints are steady during active runs (thanks to @Yabuku-xD).
- Chat/Performance: improved cold start and streaming smoothness with lazy-loaded heavy components, chunk-load recovery, and lower re-render churn in long sessions (thanks to @Yabuku-xD).
- Reliability/Sync: improved reconnect recovery (thanks to @jwcrystal, @vhqtvn).

### Fixes

- Chat/Header: restored context usage in the chat header, kept it tooltip-only, and kept rate-limit usage available in expanded layouts.
- Reliability/Startup: improved managed runtime startup by preserving user PATH and skipping stale session directories.

## [1.9.8] - 2026-04-22

### New

- Chat/Commands: added `/summary` slash command for a non-destructive session summary - optional topic hint after the command focuses the output, and the prompt is customizable under Settings: Magic Prompts.

### Improvements

- Settings/Sync: settings changes now sync reliably with other clients, and sidebar session pagination is steady in larger workspaces.
- Sessions/Folders: folder updates now persist through server-backed APIs.
- UI: refined chat chrome with a cleaner bottom scroll fade and hidden idle tasks row.

### Fixes

- Sessions/Reliability: fixed parent-child session sync during reconnects and navigation (thanks to @jwcrystal).

## [1.9.7] - 2026-04-22

### New

- Chat/Files: you can now drag files and folders from the file tree into chat, with improved `@folder` autocomplete when building prompt context (thanks to @youfch).

### Improvements

- Files: open editors now refresh file content after external changes.
- Settings/MCP: improved MCP auth flow with remote config support and clearer diagnostics (thanks to @daveotero).
- Chat/Questions: single-choice questions now use radio selection.
- Reliability: config resolution now matches OpenCode behavior more closely.
- Reliability/Streaming: strengthened bootstrap and connection recovery paths.

### Fixes

- Sessions/UI: added bulk selection in the sessions sidebar and fixed pinned sessions (thanks to @yart).

## [1.9.6] - 2026-04-17

### New

- Reliability/Streaming: moved to a WebSocket-first message stream with SSE fallback and added safer compression handling.
- Chat/Export: added export session as Markdown and improved empty-state/export behavior (thanks to @coldbrow).
- Chat/Markdown: added LaTeX rendering support for clearer math and technical notation in rendered messages (thanks to @ricautomation).

### Improvements

- Reliability: improved startup shell detection to avoid false OpenCode discovery on POSIX login shells.
- Sessions/Worktrees: enforced worktree isolation for session and Git flows.

## [1.9.5] - 2026-04-14

### New

- Usage: added Zhipu AI Coding Plan tracking (thanks to @cainiao1992).

### Improvements

- Sync/Performance: optimized multi-session streaming with per-directory queues, event coalescing, and parts-gap recovery for steady live updates in busy workspaces (thanks to @jwcrystal).
- Task/Reliability: hardened subagent session resolution and polling lifecycle handling to reduce silent task failures (thanks to @jwcrystal).
- Sessions/UI: kept active sessions visible in Recent, auto-expanded parent groups for subagent sessions, and hid empty archived/folder sections (thanks to @jwcrystal).

### Fixes

- Chat/Tool Output: added an interactive tree viewer for structured outputs and fixed JSON quote rendering (thanks to @yaozhenghangma).
- Chat/Reliability: fixed question-tool content disappearing after refresh (thanks to @jwcrystal).
- Models: restored model-variant compatibility with newer OpenCode runtimes (thanks to @Chi-square-test).

## [1.9.4] - 2026-04-07

### New

- Reliability/Streaming: added loading timeouts, automatic SSE reconnect, and message retry behavior (thanks to @jwcrystal).

### Improvements

- Reliability/Windows: normalized workspace path handling in SSE event lookup to keep live session updates working consistently on Windows (thanks to @widipa).
- Chat/Performance: reduced streaming re-render fanout and status-row churn for smooth long responses in the editor panel.
- Chat/Tool Output: LSP diagnostics now render directly in tool output (thanks to @yulia-ivashko).

### Fixes

- Sessions/Streaming: fixed directory-aware event routing and post-reconnect session resync (thanks to @daveotero, @jwcrystal).
- Chat/Scrolling: fixed scroll jumps and stabilized follow-to-latest behavior.
- Models: added defensive fallbacks for missing model cost/capability metadata (thanks to @Chi-square-test).

## [1.9.3] - 2026-03-01

### New

- Files/Markdown: added filesystem stat support in the extension bridge to validate markdown targets reliably before file handling flows (thanks to @geekifan).
- Chat/Models: added arrow-key navigation for thinking-mode selection in model controls (thanks to @daveotero).
- Chat/JSON: added an interactive JSON tree viewer with collapse/expand controls and richer color cues for easier inspection of large structured outputs (thanks to @nguyenngothuong).

### Improvements

- Security/Chat: user messages now escape raw HTML by default (thanks to @kalac2232).
- Sessions/Drafts: draft chat config now stays aligned with the active draft target directory.
- Chat: improved error message readability with clearer styling and safer word-wrapping (thanks to @nguyenngothuong).
- Reliability/Streaming: proxy handling now normalizes identity encoding, strips conflicting compression headers and hop-by-hop response headers, and suppresses expected upstream SSE close errors to reduce noisy disconnect failures (thanks to @jwcrystal, @Jovines, @JiwaniZakir, @shekohex).

### Fixes

- Usage: added ZhipuAI quota tracking and fixed MiniMax coding-plan plus GitHub Copilot overusage calculations (thanks to @kalac2232, @baruchvitorino, @ebrainte).

## [1.9.2] - 2026-03-31

### Improvements

- Chat/Performance: overhauled live sync and streaming updates to reduce re-render churn and keep long-running chats smooth in the extension.
- Sessions/UI: refined sidebar behavior with cleaner spacing, better truncation/tooltips, and a resizable sessions pane for tighter workspace control.
- Chat/Editor integration: improved Explorer file insertion.
- Reliability: startup now queues bridge and stream requests until the API is ready.
- Chat: reasoning content now renders through the markdown pipeline.

## [1.9.1] - 2026-03-20

### New

- Usage: added MiniMax Weekly quota provider support (thanks to @nzlov).

### Improvements

- Sessions: sidebar lists now keep sessions visible in both Recent and Project sections for easier session discovery (thanks to @nguyenngothuong).
- Chat/GitHub: linked issues and pull requests now show as user-message attachments and open reliably through extension-safe external link handling.
- Settings/MCP: adding MCP servers now correctly respects user scope.
- Reliability: managed server startup now imports login-shell environment values and normalizes Windows paths to reduce session-loading mismatches and proxy-related connection issues.

## [1.9.0] - 2026-03-20

### New

- Chat/Permissions: added per-session permission auto-accept controls to reduce repetitive approval prompts in iterative workflows.

### Improvements

- Navigation/UI: refreshed the extension shell with a redesigned sidebar, clearer hierarchy, and cleaner session grouping.
- Chat/Performance: reduced streaming overhead and update churn for smooth long responses, steady activity rendering, and fewer UI stalls in heavy sessions.
- Chat: improved follow-to-latest behavior and timeline stability.
- Reliability/Windows: normalized workspace drive-letter handling and hid background process windows to reduce startup/session mismatches (thanks to @zerone0x).

### Fixes

- Sessions: improved sidebar organization and interaction stability, including fixes for drag/rename edge cases during quick session management.

## [1.8.7] - 2026-03-13

### Improvements

- No notable changes.

## [1.8.6] - 2026-03-13

### New

- Chat/Settings: added richer render controls with sorted/live modes, compact Activity previews, and default-open Bash/Edit options.

### Improvements

- Chat: completed a turn-based render pipeline with steady streaming, smooth auto-follow, and more stable activity/tool progress behavior during long responses.
- Reliability: switched extension event streaming to an SDK-based SSE proxy path.
- Settings: chat display changes now sync across sidebar and session editor views right away.
- Sessions: worktrees with active chats are now prioritized in the sidebar (thanks to @GhostFlying).
- Sessions: archived-session behavior in the extension is now scoped to the active workspace with cleaner sidebar presentation.
- Diff: edit result comparisons now preserve original file extensions in virtual "before" files.

### Fixes

- Chat: fixed modified Enter send shortcuts in narrow layouts (thanks to @eengad).
- Chat: fixed queue button behavior and focus-mode composer sizing (thanks to @shekohex).

## [1.8.5] - 2026-03-04

### Improvements

- Chat/Files: edit-style tool results now open in a VS Code diff editor with focus on the first changed line.
- Chat: improved focus-mode input layout.
- UI/Theming: aligned startup/loading branding with the active theme for a more consistent look during connection and auth states.
- Reliability: improved startup recovery for provider/model/agent loading.

### Fixes

- Settings: removed duplicate chat display options from Appearance and hid extension-irrelevant sections.

## [1.8.4] - 2026-03-04

### New

- Chat: added Save as image support for assistant messages.
- Chat: added a new `Changes` tool-output mode that opens edit/write/patch results by default while keeping activity easier to scan.
- Chat/GitHub: added Attach menu support for linking pull requests into your draft with picker-based selection and attached PR context.
- Shortcuts/Models: added favorite-model cycling shortcuts (thanks to @iamhenry).

### Improvements

- Chat Activity: active tools now appear immediately and continue updating in collapsed view (thanks to @nelsonPires5).
- Chat: file references in assistant responses are now clickable (including line targets).
- Chat/Files: improved `@` file mentions with active-project scoping and more consistent search behavior.
- Chat: simplified attachment actions with a direct Attach files flow.
- Chat: improved sticky user-message behavior with bounded height and internal scrolling.
- UI: interactive controls now consistently use pointer cursors.

## [1.8.3] - 2026-03-02

### New

- Chat: added user-message display options for plain-text rendering and sticky headers, with preferences persisted in settings.

### Improvements

- Chat: model picker provider groups are now collapsible, with expanded/collapsed state remembered.

### Fixes

- Chat: improved code block readability with cleaner header actions, restored horizontal scrolling, and themed highlighting in markdown and tool output (thanks to @nelsonPires5).

## [1.8.2] - 2026-03-01

### Improvements

- Chat: improved message readability with cleaner tool/reasoning rendering and more polished markdown presentation in long responses.
- Chat Activity: timing display is now less noisy, with detailed end timestamps shown on hover when you need them (thanks to @nelsonPires5).
- Reliability: improved panel visibility/reconnect handling.

### Fixes

- Reliability: fixed live-streaming edge cases for event endpoints with query/trailing-slash variants.

## [1.8.1] - 2026-02-28

### Improvements

- No notable changes.

## [1.8.0] - 2026-02-28

### New

- Chat: added drag-and-drop file attachments (thanks to @Asuta).
- Usage: added MiniMax coding-plan quota provider support (thanks to @nzlov).
- Usage: added Ollama Cloud quota provider support (thanks to @iamhenry).

### Improvements

- Chat: improved long-session performance with virtualized message rendering, smooth scrolling, and more stable behavior in large histories (thanks to @shekohex).
- Chat: enabled markdown rendering in user messages for clearer formatted prompts and notes (thanks to @haofeng0705).
- Chat: pasted absolute paths are now treated as normal messages.
- Chat: edit tools now use improved diffs (thanks to @shekohex).
- UI: improved long filename handling in file-mention autocomplete (thanks to @haofeng0705).

### Fixes

- Chat: fixed queued send behavior for inactive sessions to reduce accidental sends to the wrong conversation.

## [1.7.5] - 2026-02-25

### Improvements

- Sessions: improved switching performance.

### Fixes

- Chat: fixed cases where messages could duplicate or disappear during active conversations.

## [1.7.4] - 2026-02-24

### New

- Chat: added fullscreen Mermaid preview, improved default thinking-variant persistence, and hardened file-preview safety checks for a more predictable message experience (thanks to @yulia-ivashko).
- Settings: added an MCP config manager UI to simplify editing and validating MCP server configuration (thanks to @nguyenngothuong).
- Chat: added C, C++, and Go language support for syntax-aware rendering in code-heavy workflows (thanks to @fomenks).

### Improvements

- Settings: redesigned the settings workspace with flatter, more consistent layouts.
- Settings: grouped agents/skills navigation by subfolder to make larger setups easier to manage (thanks to @nguyenngothuong).
- Chat: draft text now persists per session, and the input supports an expanded focus mode for longer prompts (thanks to @nguyenngothuong).
- Sessions: expanded folder management with subfolders, cleaner organization controls, and clearer delete confirmations (thanks to @nguyenngothuong).
- Chat Activity: improved Structured Output tool rendering with dedicated title/icon, clearer result descriptions, and more reliable detailed expansion defaults.
- Reliability: aligned file read/raw endpoint safety checks with other runtimes (thanks to @yulia-ivashko).

### Fixes

- Chat: improved streaming smoothness and runtime stability with buffered updates and reliability fixes.

## [1.7.3] - 2026-02-21

### New

- Sessions: added custom folders to group chat sessions, with move/rename/delete flows and persisted collapse state per project (thanks to @nguyenngothuong).
- Settings: added customizable keyboard shortcuts for chat actions, panel toggles, and services (thanks to @nelsonPires5).

### Improvements

- Notifications: improved agent progress notifications and permission handling to reduce noisy prompts during active runs (thanks to @nguyenngothuong).
- UI: unified clipboard copy behavior.
- Reliability: improved startup environment detection by capturing login-shell environment snapshots.
- Reliability: refactored OpenCode config/auth integration into domain modules for steady provider auth and command loading flows (thanks to @nelsonPires5).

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

## [1.7.0] - 2026-02-17

### Improvements

- Chat: improved live streaming responsiveness with part-delta updates and smarter auto-follow scrolling during generation.
- Chat: Mermaid diagrams now render directly in messages, with quick copy/download actions for easier reuse.
- Reliability: managed runtime startup now rotates secure auth credentials and hardens API proxy auth forwarding for safer local connections (thanks to @yulia-ivashko).
- Reliability: extension startup/shutdown handling is more predictable.

## [1.6.9] - 2026-02-16

### New

- Usage: added NanoGPT quota provider support and improved provider wiring for steady usage reporting (thanks to @nelsonPires5).

### Improvements

- Agent Manager / Worktrees: switched to an upstream-first worktree flow with stronger branch tracking (thanks to @yulia-ivashko).
- UI: compact model info in selection (price + capabilities) (thanks to @nelsonPires5).

## [1.6.8] - 2026-02-12

### New

- Chat: added drag-and-drop attachments with inline image previews.

### Improvements

- Chat: improved picker search with fuzzy matching on names and descriptions to speed up finding the right agent/model.
- Usage: corrected Gemini and Antigravity quota source mapping and labels (thanks to @gsxdsm).
- Usage: remaining-quota mode now inverts usage markers (thanks to @gsxdsm).

### Fixes

- Sessions: fixed previously selected session carry-over when navigating from chat / session draft and list of sessions.

## [1.6.7] - 2026-02-10

### New

- Added usage pace and prediction indicators in the header and settings to make quota usage trends easier to track (thanks to @gsxdsm).
- Added confirmation dialogs for destructive delete/reset actions to reduce accidental mistakes in settings and management flows.

### Improvements

- Improved reliability for message loading.

## [1.6.6] - 2026-02-09

### Fixes

- Usage: added per-model quota groups in the header and fixed provider dropdown scrolling for easier usage tracking (thanks to @nelsonPires5, @gsxdsm).
- Reliability: fixed OpenCode auth pass-through/proxy behavior to reduce failed extension requests (thanks to @gsxdsm).

## [1.6.5] - 2026-02-06

### New

- Settings: added an OpenCode CLI path override.
- Chat: added arrow-key prompt history and an optional setting to persist input drafts between restarts (thanks to @gsxdsm).

### Improvements

- Chat: thinking/reasoning blocks now render consistently, and justification visibility settings now apply reliably (thanks to @gsxdsm).
- Reliability: improved OpenCode binary resolution and HOME-path handling for steady local startup.

## [1.6.4] - 2026-02-05

### New

- Chat: select text in messages to quickly add it to your prompt or start a new session (thanks to @gsxdsm).

### Improvements

- Usage: expanded quota tracking with more providers (including GitHub Copilot) and a provider selector dropdown (thanks to @gsxdsm, @nelsonPires5).

### Fixes

- Improved Windows PATH resolution and cold-start readiness checks to reduce "stuck loading" sessions.

## [1.6.3] - 2026-02-02

### Improvements

- Improved server health check with the proper health API endpoint and increased timeout for steady startup (thanks to @wienans).

### Fixes

- Settings dialog no longer persists open/closed state across extension restarts.

## [1.6.2] - 2026-02-01

### New

- Added multi-provider quota dashboard in settings to monitor API usage across OpenAI, Google, and z.ai with auto-refresh support (thanks to @nelsonPires5).

### Improvements

- Enhanced token-based theming system.

## [1.6.1] - 2026-01-30

### New

- Chat: added Apply Patch tool support for opening files in editor.

### Improvements

- Chat: improved compact controls on narrow panels with a unified drawer for model and tool options.
- Reliability: improved event stream reconnection when the panel is hidden/shown or VS Code regains focus.

### Fixes

- Chat: added Stop button to cancel generation mid-response.

## [1.6.0] - 2026-01-29

### New

- Added message stall detection with automatic soft resync.

### Improvements

- Session activity status now updates reliably even when the extension panel is hidden or collapsed.

### Fixes

- Fixed "Load older" button in long sessions with proper progressive pagination.

## [1.5.9] - 2026-01-28

### Improvements

- Agent Manager: migrated to the OpenCode SDK worktree implementation; sessions in worktrees are now completely isolated.

### Fixes

- Agent Manager: worktree setup commands are now persistent per project and automatically saved/restored.

## [1.5.8] - 2026-01-26

### New

- Plans: added new Plan/Build mode switching support.
- Activity: added a text-justification setting for activity summaries (thanks to @iyangdianfeng).

### Improvements

- Chat: linkable mentions, better wrapping, and markdown/scroll polish in messages.
- Skills: ClawdHub catalog now pages results and retries transient failures.
- Performance: faster chat rendering for busy sessions.

### Fixes

- Diff: fixed Chrome scrolling in All Files layout.
- Reliability: file lists and message sends handle missing directories and transient errors better.

## [1.5.7] - 2026-01-24

### Improvements

- No notable changes.

## [1.5.6] - 2026-01-24

### New

- GitHub: added backend support for PRs/issues workflows; UI comes later.

## [1.5.5] - 2026-01-23

### Improvements

- Settings: agent and command overrides now prefer plural directories while still honoring legacy singular folders.
- Skills: installs now target plural directories while still recognizing legacy singular folders.

## [1.5.4] - 2026-01-22

### Improvements

- Apply Patch tool now shows a diff preview.
- Settings: manage provider configuration files directly from the extension.

## [1.5.3] - 2026-01-20

### Improvements

- Chat: improved session switching with more stable scroll anchoring.
- Chat: the collapsed Activity view now shows the latest 6 tools by default.
- Chat: updated accent color derivation to better match editor themes.
- Performance: improved filesystem/search speed and general stability (thanks to @TheRealAshik).
- Files: adjusted default visibility for hidden/dotfiles to be visible and gitignored entries to be hidden.

## [1.5.2] - 2026-01-17

### Improvements

- Chat: optimized message loading for opening sessions.
- Layout: tuned responsive breakpoint and server readiness timeout for steady startup.
- Reliability: improved OpenCode process cleanup to reduce orphaned servers.

## [1.5.1] - 2026-01-16

### Improvements

- No notable changes.

## [1.5.0] - 2026-01-16

### New

- Layout: added responsive expanded layout showing sessions sidebar + chat side-by-side when extension is wide enough (≥700px).
- Layout: extension now opens to sessions list instead of new session draft.

### Improvements

- Improved OpenCode server management to ensure it initializes within the workspace directory.
- Enhanced extension startup with context-aware readiness checks for the current workspace.
- Layout: compact header with reduced padding.
- Settings: hidden Git Identities tab, Git section, and Diff view settings (not applicable to VS Code).
- Settings: hidden project switcher dropdown (VS Code uses workspace).
- Shortcuts: disabled worktree session creation with shortcuts (Ctrl+Shift+N now opens standard session).

### Fixes

- Fixed orphaned OpenCode processes not being cleaned up on restart or exit.
- Session tabs: fixed opening new session in editor tab; title bar button now opens new session tab, sidebar button opens current or new session.

## [1.4.9] - 2026-01-14

### New

- Added session editor panel to view sessions alongside files.

### Improvements

- Improved server connection reliability with multiple URL candidate support.
- Upload: increased attachment size limit to 50MB with automatic image compression to 2048px for large files.

## [1.4.8] - 2026-01-14

### New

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

## [1.4.6] - 2026-01-09

### New

- Chat: added question tool support with a rich UI for interaction.

### Improvements

- Switched OpenCode CLI management to the SDK.
- Input: removed auto-complete and auto-correction.
- Shortcuts: switched the agent cycling shortcut from Shift+Tab back to Tab.

## [1.4.5] - 2026-01-08

### New

- Chat: added support for model variants (thinking effort).
- Skills: added autocomplete for skills on "/" when it is not the first character in input.
- Autocomplete: added scope badges for commands/agents/skills.
- MCP: added the ability to dynamically enable or disable configured MCP servers.

### Improvements

- Shortcuts: switched the agent cycling shortcut from Tab to Shift+Tab.
- Compact: changed `/summarize` to `/compact` and moved compaction to the SDK.

## [1.4.4] - 2026-01-08

### New

- Agent Manager: added "Copy Worktree Path" action in the more menu (thanks to @wienans).
- Worktrees: added session creation flow with loading screen, auto-create worktree setting, and setup commands management.
- Settings: added ability to create new session in worktree by default.
- Projects: added multi-project support with per-project settings for agents/commands/skills.

### Improvements

- Agent Manager / Multi Run: select agent per worktree session (thanks to @wienans).
- Agent Manager / Multi Run: worktree actions to delete group or individual worktrees, or keep only selected one (thanks to @wienans).
- Session sidebar: refactoring with unified view for sessions in worktrees.
- Event stream: improved SSE with heartbeat management, permission bootstrap on connect, and reconnection logic.

### Fixes

- Chat: fixed IME composition for CJK input to prevent accidental send (thanks to @madebyjun).
- Model selector: fixed dropdowns not responding to viewport size.

## [1.4.3] - 2026-01-04

### New

- Added Agent Manager panel to run the same prompt across up to 5 models in parallel (thanks to @wienans).
- Added permission prompt UI for tools configured with "ask" in opencode.json, showing requested patterns and "Always Allow" options (thanks to @aptdnfapt).
- Added "Open subAgent session" button on task tool outputs to quickly navigate to child sessions (thanks to @aptdnfapt).

### Improvements

- Improved activation reliability and error handling.

## [1.4.2] - 2026-01-02

### New

- Added timeline dialog (`/timeline` command or Cmd/Ctrl+T) for navigating, reverting, and forking from any point in the conversation (thanks to @aptdnfapt).
- Added `/undo` and `/redo` commands for reverting and restoring messages in a session (thanks to @aptdnfapt).
- Added fork button on user messages to create a new session from any point (thanks to @aptdnfapt).

### Improvements

- Migrated to OpenCode SDK v2 with improved API types and streaming.

## [1.4.1] - 2026-01-02

### New

- Added the ability to select the same model multiple times in multi-agent runs for response comparison.
- Model selector now includes search and keyboard navigation.
- Added revert button to all user messages (including first one).
- Added HEIC image support for file attachments with automatic MIME type normalization for text format files.

### Improvements

- Only show the main Worktree in the Chat Sidebar (thanks to @wienans).
- Terminal: improved terminal performance and stability by switching to the Ghostty-based terminal renderer.

## [1.4.0] - 2026-01-01

### New

- Added the ability to run multiple agents from a single prompt, with each agent working in an isolated worktree.
- Worktrees: new branch creation can start from a chosen base; remote branches are only created when you push.

### Improvements

- Default location is now the right secondary sidebar in VS Code, and the left activity bar in Cursor/Windsurf; navigation moved into the title bar (thanks to @wienans).
- Sidebar: improved readability for sticky headers with a dynamic background.

### Fixes

- Chat: now shows clearer error messages when agent messages fail.

## [1.3.9] - 2025-12-30

### New

- Added skills management to settings with the ability to create, edit, and delete skills.
- Added Skills catalog functionality for discovering and installing skills from external sources.
- Added right-click context menu with "Add to Context," "Explain," and "Improve Code" actions (thanks to @wienans).

## [1.3.8] - 2025-12-29

### New

- Added queued message mode with chips, batching, and idle auto‑send (including attachments).
- Added queue mode toggle to settings (chat section).

### Improvements

- Refactored Agents/Commands management with ability to configure project/user scopes.

### Fixes

- Fixed scroll position persistence for active conversation turns across session switches.

## [1.3.7] - 2025-12-28

### New

- Added responsive tab labels in settings header (icons only at narrow widths).
- Introduced enhanced extension settings with dynamic layout based on width.

### Improvements

- Redesigned Settings as a full-screen view with tabbed navigation.
- ESC key now closes settings.
- Improved session activity status handling and message step completion logic.

## [1.3.6] - 2025-12-27

### New

- Added the ability to manage (connect/disconnect) providers in settings.

### Improvements

- Adjusted auto-summarization visuals in chat.

## [1.3.5] - 2025-12-26

### New

- Added settings for choosing the default model/agent to start with in a new session.

### Improvements

- Improved file search with fuzzy matching capabilities.
- Improved provider loading reliability during workspace switching.

### Fixes

- Fixed workspace switching performance and API health checks.
- Fixed session handling for non-existent worktree directories.

## [1.3.4] - 2025-12-25

### Improvements

- Improved type checking and editor integration.

## [1.3.3] - 2025-12-25

### New

- Added an animated loading screen and introduced command for status/debug output.

### Improvements

- Chat UI: improved agent activity status behavior and reduced image thumbnail sizes.

### Fixes

- Fixed startup, more reliable OpenCode CLI/API management, and stabilized API proxying/streaming.
- Fixed session activity tracking.
- Fixed directory path handling (including `~` expansion) to prevent invalid paths and related Git/worktree errors.
- Chat UI: improved turn grouping/activity rendering and fixed message metadata/agent selection propagation.

## [1.3.0] - 2025-12-21

### New

- Added revert functionality in chat for user messages.

### Improvements

- Updated user message layout/styling.
- Improved header tab responsiveness.
- Adjusted extension theme mapping and model selection view.
- Polished file autocomplete experience.

### Fixes

- Fixed bugs with new session creation when the extension initialized for the first time.

## [1.2.9] - 2025-12-20

### Improvements

- Session auto‑cleanup feature with configurable retention.
- Optimization for long sessions.

## [1.2.6] - 2025-12-19

### New

- Added write/create tool preview in permission cards with syntax highlighting.

### Improvements

- More descriptive assistant status messages with tool-specific and varied idle phrases.

## [1.2.5] - 2025-12-19

### Improvements

- Polished chat experience for longer sessions.
- Smoother session rename experience.

## [1.2.2] - 2025-12-17

### Improvements

- Agent Task tool now renders progressively with live duration and completed sub-tools summary.
- Unified markdown rendering between assistant messages and tool outputs.
- Reduced markdown header sizes.

## [1.2.1] - 2025-12-16

### Improvements

- Todo task tracking: collapsible status row showing AI's current task and progress.
- Switched "Detailed" tool output mode to only open critical tools (task, edit, write, etc.).

## [1.2.0] - 2025-12-15

### Improvements

- Favorite & recent models for quick access in model selection.
- Tool call expansion settings: collapsed, activity, or detailed modes.
- Font size & spacing controls (50-200% scaling) in Appearance Settings.
- Settings page access within extension.

## [1.1.6] - 2025-12-15

### Improvements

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
- Enhanced extension theming with editor themes.

## [1.1.2] - 2025-12-13

### New

- Added feedback messages for "Restart API Connection" command.

### Improvements

- Moved extension to activity bar (left sidebar).
- Removed redundant commands.
- Enhanced UserTextPart styling.

## [1.1.0] - 2025-12-13

### New

- Added assistant answer fork flow to start new sessions with inherited context.
- Initial VS Code extension release with editor integration: file picker, click-to-open in tool parts.

### Improvements

- Improved scroll performance.

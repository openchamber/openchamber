# Lead Overview

What a lead session shows over its chat and in the agents place of the context panel, after React's `components/chat/column/LeadDigestRow.tsx` and the `Lead*` files beside it.

- `LeadStrip` (`lead-strip.tsx`) is the line over a lead's chat: it opens the Overview and counts the questions that wait. It opens the context panel on desktop and web, the `lead` tab of the workspace drawer on the phone (`openMobileWorkspace`), and a dialog in the Mini Chat and in a window whose panel is detached, where no panel is beside the chat.
- `LeadSurface` (`lead-panel.tsx`) is what the `subagents` mode of the context panel and the drawer's `lead` tab mount: `LeadPanel` for a lead, `SubagentsSurface` for any other session. `LeadPanel` puts its Overview and Agents tabs and the settings in the panel's header slot. Which of the two shows is kept per lead in `agentsShownFor` (`lead-view.ts`), so the strip brings the Overview back from Agents.
- `LeadOverview` holds the questions, suggestions and tracks of the lead's digest and sends the answers; `LeadScope` lays the page out (a sidebar of directions from 680 pt, a back button below) and picks its scope; `LeadResults`, `LeadPool`, `LeadBrief` and the units `ui/lead-section`, `ui/lead-sources`, `ui/lead-footer` draw it.

The reads, the draft rules, the cooldown and the presentation are React's own (`useOverview`, `useDirection`, `useLeadDraft`, `useLeadReads`, `usePoolDetails`, `useAgentWaits`, `leadPresentation`), run through `useHook`. The draft lives in their store, so the strip and the panel share one.

## Where NSH differs

- The lead's mark and digest come from `useGlobalSessionsStore`: the directory stores NSH fills from its native rows carry no metadata.
- React folds the answers already sent and the user's last prompt out of the loaded messages. NSH keeps messages in Rust, so `lead-replies.ts` reads them from OpenCode: the latest prompts, and the notes back to the oldest open question. It reads again when the digest changes, a turn starts or ends, or an answer goes out. That read can run before the server lists the answer, so a successful send also marks the news of the answered digest as seen. The strip and the panel share one read. Until a first read succeeds, suggestions cannot be decided, because an accepted one is recorded only in those messages; a failed read repeats after 2 to 30 seconds. A failed read keeps what was known; an answer another client recorded is hidden by `lead.answered` in any case.
- For the same reason a new message alone does not refresh the Overview, as React's `latest` does; the server's `lead-overview-changed` event, a digest change and the turn's end do.
- The strip has no Chat / Activity switch: the native transcript has no lead conversation view yet (`lib/leadConversation.ts`), so it always shows React's Activity.
- React writes English dates here as `en-GB` ("3 Sept 2026"). NSH's date data has no such locale, so `lead-date.ts` puts the day first itself.
- React preloads its Markdown renderer at start. `AppRoot` does the same with `loadMarkdownRenderer` once the window is drawn; loaded on first use, it made the question cards grow after the panel opened.

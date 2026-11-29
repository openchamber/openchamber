# Native assistant message

## Ownership

The native row owns the message and answer wrappers, slice attributes, live
reply text, reasoning disclosure, tool ordering, final activity, session notices, error content,
attachment tiles, footer layout, and changed-file pills. The row input carries the timeline's slice and activity
state. Notice rows outside an assistant message still route through
`TimelineNotice`. The fold itself stays React and passes its trimming and
hoisting state to the same native assistant view.

React mounts into the slots for selection menus and checkboxes, expanded
reasoning bodies, expanded notice details, shown cards, attachment thumbnails, and
the footer's facts, actions, and sheets. The existing assistant action hooks
still own fork, plan, read-aloud, and copy feedback. Tool bodies, attachments,
and Markdown send preview requests through the message's list overlay.

## Invariants

- A live part reveals at most once per 400 ms. Its displayed source does not
  get shorter before settlement. A part end, message finish, or completed
  phase releases the full text immediately. A slice boundary change resets
  the view to the new range.
- Stable part keys keep text, tool rows, and their disclosure state in place.
  Plain token growth does not write outside the streaming text part. Expanded
  reasoning uses its own 100 ms body throttle, shared with the React renderer.
- An explicit reasoning choice outlasts live auto-expansion while the part is
  built. Search opens the matching message's reasoning once per request, including
  a request that was already active when the part was built. Clearing search
  leaves it open.
- The answer selection mark is a direct child of the export source; the
  selection tint and export code look for that relationship.
- Final activity is removed while collapsed, just as in the React row. The
  native expanded-tools cache still restores each tool's own open state.
- A cached assistant answer keeps the same action availability as a loaded
  assistant answer. The pending-steer and cached history action restrictions
  belong to prompt rows.
- Error disclosures use row-local state, as in the React message. Long text
  expands for the exact error string. Response details stay open when their
  body changes and reset when the response disappears.
- The attachment grid appears on the last slice. A refreshed file part with
  the same id and attachment data keeps its tile, focus and thumbnail state.

## Decisions

### Why controls render into native slots

The footer shell and pill order are native, while tooltip measurement and
the mobile sheet use the same components and callbacks as the React
transcript. The controller mounts only when it has a visible action strip.
The selection menu has its own island so a streaming row keeps text selection
without mounting the footer controller.

### Why some island hosts use `display: contents`

The engine needs a stable portal target for a component that owns its root
element, such as a reasoning body, a page, an attachment
thumbnail, or the changed-files overflow button. These hosts add no layout box.
The facts, selection checkboxes, and desktop actions can
render directly into their native containers.

### Why only expanded session notice details mount React

Plain lines, repository links, and disclosure headers are native. The assistant
environment supplies the repository matcher and the chat link opener so notice
links follow provider terminology and the same effective-directory routing as
the React notice. Opening details mounts the shared measured scroller and its
Markdown body. The body stays mounted through the closing animation, then the
row drops the island. The header stays in place, including keyboard focus.
`SessionNoticeBlock` remains the parity oracle and the timeline notice caller
continues to use it until that caller is ported.

### Why error scrollbars mount only for expanded content

The long-error preview has no height cap. It keeps the scroller's gutter and
hidden thumb markup without mounting an observer. Expanded text and an open
response body keep the shared measured scrollbar for scrolling and dragging.
The disclosure buttons and the text remain native throughout.

### Why only the expanded reasoning body mounts React

The native header uses the same summary, ARIA and shared busy-dot clock as the
React header. The body needs `ScrollableOverlay`, height motion and stream
following, so both renderers share it. The native island stays through the
200 ms closing motion, then unmounts. Unlike the React transcript, a folded
live trace does not keep a hidden Markdown body mounted. Reopening a live
trace starts with the latest text and restores the reader's scroll position
when they had left the end.

### Why there is no assistant header element

The current React assistant body does not render a header. The native view
keeps the model, provider, and agent display values sticky for the footer.

### Why only attachment thumbnails mount React

`StatusImage` keeps lazy loading, the shared loading blink, and localized
failure feedback. The image tile remains display-only, as in the React grid.
File buttons use the existing message overlay and keep the same preview
payload, including the fallback for other URL-backed files. Diagram and
tracker buttons still route through their existing actions.

File buttons carry `data-row-tooltip` for the list singleton. The attachment
parity test compares the rest of the DOM with the React grid and checks the
delegated labels separately. The singleton uses its list offset and supports
mouse and keyboard focus; the React triggers use a zero offset and also
support touch and pen long press.

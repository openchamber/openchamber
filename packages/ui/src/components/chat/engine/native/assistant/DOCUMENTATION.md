# Native assistant message

## Ownership

The native row owns the message and answer wrappers, slice attributes, live
reply text, tool ordering, final activity, error layout, footer layout, and
changed-file pills. The row input carries the timeline's slice and activity
state. Notice rows outside an assistant message still route through
`TimelineNotice`. The fold itself stays React and passes its trimming and
hoisting state to the same native assistant view.

React mounts into the slots for selection menus and checkboxes, measured
reasoning, notice and shown-card bodies, attachments, error disclosures, and
the footer's facts, actions, and sheets. The existing assistant action hooks
still own fork, plan, read-aloud, and copy feedback. The output dialog mounts
on first use.

## Invariants

- A live part reveals at most once per 400 ms. Its displayed source does not
  get shorter before settlement. A part end, message finish, or completed
  phase releases the full text immediately. A slice boundary change resets
  the view to the new range.
- Stable part keys keep text, tool rows, and their disclosure state in place.
  Plain token growth does not write outside the streaming text part.
- The answer selection mark is a direct child of the export source; the
  selection tint and export code look for that relationship.
- Final activity is removed while collapsed, just as in the React row. The
  native expanded-tools cache still restores each tool's own open state.
- A cached assistant answer keeps the same action availability as a loaded
  assistant answer. The pending-steer and cached history action restrictions
  belong to prompt rows.

## Decisions

### Why controls render into native slots

The footer shell and pill order are native, while tooltip measurement and
the mobile sheet use the same components and callbacks as the React
transcript. The controller mounts only when it has a visible action strip.
The selection menu has its own island so a streaming row keeps text selection
without mounting the footer controller.

### Why some island hosts use `display: contents`

The engine needs a stable portal target for a component that owns its root
element, such as a reasoning disclosure, a notice, a page, an attachment
strip, or the changed-files overflow button. These hosts add no layout box.
The facts, error disclosures, selection checkboxes, and desktop actions can
render directly into their native containers.

### Why there is no assistant header element

The current React assistant body does not render a header. The native view
keeps the model, provider, and agent display values sticky for the footer.

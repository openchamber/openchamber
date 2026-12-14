# contextPanelHeaderSlotContext

`src/ported/components/layout/contextPanelHeaderSlotContext.ts` replaces the DOM portal target with the accessor for the native header slot signal. `useInContextPanelHeader()` reads the nearest provider. A provider that supplies `null` keeps its toolbar inline even when nested inside a header provider.

When integrating `context-panel-header-slot`, replace its private `HeaderSlot` context with this module's `ContextPanelHeaderSlotContext`, and re-export `useInContextPanelHeader` from this module. Both toolbar placement and consumers must read the same context instance. Replace the `components/layout/contextPanelHeaderSlotContext.ts` mapping in the slot unit's registration with the entry below.

## packages/nsh/ui-units.json

```json
    "components/layout/contextPanelHeaderSlotContext.ts": {
      "module": "src/ported/components/layout/contextPanelHeaderSlotContext.ts",
      "exports": {},
      "values": {
        "ContextPanelHeaderSlotContext": "ContextPanelHeaderSlotContext",
        "useInContextPanelHeader": "useInContextPanelHeader"
      }
    },
```

Consumers include `context-sidebar-tab`, `project-notes-todo-panel`, `terminal-view`, `git-header`, `plan-view`, `diff-view-toolbar`, and `walkthrough-view`. The original module has no colocated tests. The native test covers the default, nested null provider, sibling isolation, and a live replacement of the slot.

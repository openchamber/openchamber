# hand-to-lead-menu registration

## packages/nsh/harness/Harness.tsx

```tsx
import { HandToLeadMenuBehaviorFixture, HandToLeadMenuFixture } from "./fixtures/hand-to-lead-menu";
```

```tsx
  ["hand-to-lead-menu", HandToLeadMenuFixture],
  ["hand-to-lead-menu-behavior", HandToLeadMenuBehaviorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { HandToLeadMenuFixture } from "./hand-to-lead-menu";
```

```ts
  ["hand-to-lead-menu", HandToLeadMenuFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/HandToLeadMenu.tsx": {
      "module": "src/ui/hand-to-lead-menu.tsx",
      "exports": {
        "HandToLeadMenu": "HandToLeadMenu",
        "LeadAppearanceMenuItem": "LeadAppearanceMenuItem"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| HandToLeadMenu, LeadAppearanceMenuItem | `components/session/sidebar/sessions/HandToLeadMenu.tsx` | `src/ui/hand-to-lead-menu.tsx`: the session menu's "Hand to lead" submenu (the project's leads with their avatar and title, the untitled label for an empty title; nothing without a project or leads; a failed hand-off shows an error toast) with its hover hint, and the lead appearance item with its hint; the lead rows get React's 200–320 pt submenu popup as a 192–312 pt box inside NSH's popup | Slots are NSH menu components: `SessionMenuSlots` is `{ Item, Sub }` (`DropdownMenuItem` / `DropdownMenuSub`) and defaults to the dropdown ones, since NSH's submenu has its trigger and its content in one component. The submenu trigger shows no `lead` icon and no `w-full` / `svg` margins (the landed `DropdownMenuSub` takes a label only), and it exposes no `menuitem` role (see the unit's registration.md). The hint wraps the whole submenu row. The `data-session-*` / `data-hand-to-lead-target` attributes (DOM hooks) are not ported. The lead list, the hand-off and opening the appearance editor are lifted props |
```

## States

`src/ui/hand-to-lead-menu.states.ts` lists six states, shared by both fixtures:

| State | What it holds |
|---|---|
| `hand-to-lead-menu-open` | the session menu open, the submenu open: three leads (a stored avatar, an empty title, a long title that truncates) and the appearance item |
| `hand-to-lead-menu-closed` | the same menu with the submenu closed: the "Hand to a lead" row and the appearance item |
| `hand-to-lead-menu-no-leads` | a project without leads: the component draws nothing, the menu shows only the appearance item |
| `hand-to-lead-menu-no-project` | no project (a lead list is passed and ignored): the component draws nothing |
| `hand-to-lead-menu-narrow` | the submenu open in a 160 pt frame |
| `hand-to-lead-menu-rtl` | the submenu open with an RTL direction |

The real component renders `<Sub>` with no open prop, so both fixtures open the submenu through the `Sub` slot: React passes a `DropdownMenuSub` with `defaultOpen`, NSH a `DropdownMenuSub` whose `open` starts true and follows `onOpenChange`. `harness/fixtures/hand-to-lead-menu.tsx` also exports `HandToLeadMenuBehaviorFixture`, one closed menu for the behavior tests (keyboard chords would otherwise reach every open menu at once).

The React fixture drives the real hook, not a prop, for the lead list: `useProjectLeads` reads the sessions store (`activeSessions`), the projects store and the worktrees map; the fixture sets the first two. The empty project is a second registered project with no lead session. `HandToLeadMenu`'s `data-*` hooks are tagged through the `Item` and `SubTrigger` slots instead of `Tagger`, because popups are portaled and lose their frame.

## Lifted props

| Prop | Stands for |
|---|---|
| `leads?: readonly Session[]` (default none: no submenu) | `useProjectLeads(projectId, session.id)` (`components/session/sidebar/sessions/useProjectLeads`: the project's lead sessions from the global sessions, projects and worktrees stores) |
| `onHandToLead?: (sessionId, leadId) => Promise<void>` | `handSessionToLead` (`sync/session-lead`) |
| `onOpenLeadAppearance?: (session) => void` on `LeadAppearanceMenuItem` | `openLeadAppearance(session, event)` (`components/session/leadAppearanceRequest`; it anchors the editor at the click, which NSH passes as the session only, the caller placing the editor) |

`slots` and `Item` are optional and default to the dropdown menu's components.

## React tests

`HandToLeadMenu.tsx` has no test file of its own. `components/session/leadAppearanceRequest.test.ts` tests the lifted `openLeadAppearance` module (pointer and keyboard anchors, the row and tab anchors), not this unit; those cases stay with that module, and the behavior test covers what the item does here: its label, and that a press reports its session once. A press on a lead cannot be an interaction: the React fixture calls the real `handSessionToLead` through the runtime, while NSH injects the probe; `tests/ui/hand-to-lead-menu.test.tsx` covers the arguments, the single call, the closing menu and the error toast.

## Needs from other units

- `dropdown-menu` (`src/ui/dropdown-menu/dropdown-menu.tsx`): a leading element and trigger classes on `DropdownMenuSub`, for React's `lead` icon, `w-full` and `[&>svg]:me-1`; a popup/content class for the submenu, for React's `min-w-[200px] max-w-[320px]` (the port puts the 192–312 pt content box inside the popup instead); a `menuitem` role for the trigger View, which React's `SubmenuTrigger` has and the behavior test therefore cannot assert.
- `lead-avatar-icon` (not written yet): `LeadAvatarIcon` with `sessionId`, `avatar` and `class`.

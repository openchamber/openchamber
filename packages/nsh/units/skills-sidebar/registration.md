# Skills sidebar

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SkillsSidebarFixture } from "./fixtures/skills-sidebar";
  ["skills-sidebar", SkillsSidebarFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SkillsSidebarFixture } from "./skills-sidebar";
  ["skills-sidebar", SkillsSidebarFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/skills/SkillsSidebar.tsx": {
      "module": "src/ui/skills-sidebar.tsx",
      "exports": {
        "SkillsSidebar": "SkillsSidebar"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "edit",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_edit from "./edit.svg";
  "edit": icon_edit,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Skills sidebar | `components/sections/skills/SkillsSidebar.tsx` | `src/ui/skills-sidebar.tsx` | The host supplies directory-scoped skill data, policy results and the skill store operations. |
```

## Lifted props

- `settingsDirectory`: `useSettingsDirectory`; no directory by default.
- `skills`, `selectedSkillName`, `setSelectedSkill`, `setSkillDraft`, `loadSkills`, `invalidateSkillsLoadCache`, `deleteSkill`, `renameSkill` and `getSkillDetail`: `useSkillsStore` and the directory cache helpers. Missing data draws the empty sidebar. Rename and duplicate use the captured directory. Delete sends the exact installation from `skillDeletionTarget`, and closes without deleting when that installation is no longer listed.
- `skillOffReason`: `getSkillSwitchState` plus the policy read. Missing policy results render no off or blocked marker.
- `isMobile` and `hasFinePointer`: both follow the kind of device, not the window width. The desktop variant uses a context menu; the touch variant exposes the overflow button.

## Integration notes

- `settings-project-selector`, `settings-sidebar-search`, `mcp-skills-checkbox`, `sidebar-group` and `settings-section` are other units. Scope selection and MCP setting states are owned by those units; the sidebar passes the MCP change back to the cache invalidation and reload operations. `SettingsAnchorGate` shows the MCP checkbox only while `skills.mcp` is available, as in React; the NSH fixture turns it on with `mcpSkills=true`.
- Native buttons do not carry DOM `data-settings-item`; the create control exposes a localized role/name and a test ID. Settings search anchoring needs the settings host's native equivalent.
- The touch context-menu fixture requires a touch-pointer browser viewport for the React control to be visible. The native fixture supplies pointer capability explicitly.
- No React behavior test is adjacent to this module. The native tests cover directory, draft and callback arguments and exercise menus, empty/search states and dialog state.

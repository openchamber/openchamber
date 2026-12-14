# integrations-catalog-view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { IntegrationsCatalogViewFixture } from "./fixtures/integrations-catalog-view";
  ["integrations-catalog-view", IntegrationsCatalogViewFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { IntegrationsCatalogViewFixture } from "./integrations-catalog-view";
  ["integrations-catalog-view", IntegrationsCatalogViewFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/IntegrationsCatalogView.tsx": {
      "module": "src/ui/integrations-catalog-view.tsx",
      "exports": {
        "IntegrationsCatalogView": "IntegrationsCatalogView"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Integrations catalog | `views/IntegrationsCatalogView.tsx` | `src/ui/integrations-catalog-view.tsx`: discover, search, filter, manage and install catalog entries | Host supplies the current directory, MCP, plugin and skill stores, extension operations, skill settings navigation and vendor logos. The OAuth editor is the `mcp-o-auth-sign-in` unit. |
```

## Lifted props

| Prop | React source |
|---|---|
| `directory` | `useDirectoryStore.currentDirectory` |
| `mcp.servers`, `mcp.load`, `mcp.create`, `mcp.remove`, `mcp.select` | `useMcpConfigStore` |
| `mcp.statuses`, `mcp.refresh`, `mcp.connect` | `useMcpStore.getStatusForDirectory`, `refresh`, `connect` |
| `plugins` | `usePluginsStore.entries`, `registryInfo`, `loadPlugins`, `createEntry`, `deleteEntry`, `setSelected` |
| `skills.installed`, `skills.load`, `skills.remove` | `useSkillsStore.skills`, `loadSkills`, `deleteSkill` |
| `skills.install` | `useSkillsCatalogStore.installSkills` |
| `extensions` | `loadGuestCatalog`, `installGuest`, `uninstallGuest` |
| `openSkillSettings` | `components/sections/skills/openSkillSettings.ts` |
| `vendorLogo` | `lib/integrations-catalog/vendor-logos.ts` returns the selected asset for the entry; NSH accepts a bundled image or URL. The fixture stages the same WebP assets because the shared-module checker does not admit React's Vite asset glob. |

## Keyboard and focus

| Control | React behavior carried by the port |
|---|---|
| Browse and installed entries, category buttons, breadcrumb | Tab reaches an enabled button; Enter or Space activates it, while interacting with a row's Install button activates only Install. Navigating replaces the detail or browse contents and moves the scroll viewport to the detail top or the saved browse offset. |
| Search and setup controls | Tab reaches the textbox under its translated label. Typing filters the grid or edits the draft in place. The API token is a masked field and starts empty. |
| Install and Manage | Buttons carry their translated names; Install is disabled while busy or while required input is missing. Manage opens the existing settings page with the matching entry selected. |
| Detail links | Tab reaches each link; activation opens its destination. |
| More actions and confirmation dialog | More actions opens the shared menu; arrows move between actions and Enter selects. The shared dialog takes focus and Escape dismisses without mutation. Confirm is disabled while busy. |

## Needs from other units

- `mcp-o-auth-sign-in`: the catalog forwards the React `serverName`, `directory`, `autoStart`, `connectLabel`, `onConnected`, and `onActiveChange` contract. The existing OAuth pending-reconnect test also needs this unit's offline transport seam to start an attempt and keep it mounted while the catalog status becomes pending.
- `integration-catalog-card`: the React catalog imports only its status-tone type. It draws the browse rows itself.

## Reference states

The fixtures share the same viewport sizes, directory, install outcomes and initial catalog data. The React fixture seeds the real stores and renders the real catalog. The interaction captures drive both fixtures through browse, locale and direction, filtering, search, setup, connection states, install results, and confirmation dialogs.

## packages/nsh/src/ui/icons/names.json

```json
  "alarm-warning",
  "apps",
  "arrow-left-right",
  "bank",
  "bank-card",
  "booklet",
  "box-3",
  "braces",
  "briefcase",
  "bug",
  "calendar-event",
  "cloudflare",
  "contacts-book",
  "customer-service-2",
  "file-paper-2",
  "file-pdf",
  "film",
  "flag",
  "folder-shared",
  "git-repository",
  "github",
  "gitlab",
  "hard-drive-2",
  "layout",
  "leaf",
  "lightbulb",
  "line-chart",
  "linear",
  "list-check-2",
  "loop-right",
  "mail",
  "money-dollar-circle",
  "quill-pen",
  "rocket",
  "scales-3",
  "send-plane",
  "shield-check",
  "smartphone",
  "survey",
  "table-2",
  "task",
  "team",
  "tools",
  "user-search",
  "verified-badge",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alarm_warning from "./alarm-warning.svg";
import icon_apps from "./apps.svg";
import icon_arrow_left_right from "./arrow-left-right.svg";
import icon_bank from "./bank.svg";
import icon_bank_card from "./bank-card.svg";
import icon_booklet from "./booklet.svg";
import icon_box_3 from "./box-3.svg";
import icon_braces from "./braces.svg";
import icon_briefcase from "./briefcase.svg";
import icon_bug from "./bug.svg";
import icon_calendar_event from "./calendar-event.svg";
import icon_cloudflare from "./cloudflare.svg";
import icon_contacts_book from "./contacts-book.svg";
import icon_customer_service_2 from "./customer-service-2.svg";
import icon_file_paper_2 from "./file-paper-2.svg";
import icon_file_pdf from "./file-pdf.svg";
import icon_film from "./film.svg";
import icon_flag from "./flag.svg";
import icon_folder_shared from "./folder-shared.svg";
import icon_git_repository from "./git-repository.svg";
import icon_github from "./github.svg";
import icon_gitlab from "./gitlab.svg";
import icon_hard_drive_2 from "./hard-drive-2.svg";
import icon_layout from "./layout.svg";
import icon_leaf from "./leaf.svg";
import icon_lightbulb from "./lightbulb.svg";
import icon_line_chart from "./line-chart.svg";
import icon_linear from "./linear.svg";
import icon_list_check_2 from "./list-check-2.svg";
import icon_loop_right from "./loop-right.svg";
import icon_mail from "./mail.svg";
import icon_money_dollar_circle from "./money-dollar-circle.svg";
import icon_quill_pen from "./quill-pen.svg";
import icon_rocket from "./rocket.svg";
import icon_scales_3 from "./scales-3.svg";
import icon_send_plane from "./send-plane.svg";
import icon_shield_check from "./shield-check.svg";
import icon_smartphone from "./smartphone.svg";
import icon_survey from "./survey.svg";
import icon_table_2 from "./table-2.svg";
import icon_task from "./task.svg";
import icon_team from "./team.svg";
import icon_tools from "./tools.svg";
import icon_user_search from "./user-search.svg";
import icon_verified_badge from "./verified-badge.svg";
  "alarm-warning": icon_alarm_warning,
  "apps": icon_apps,
  "arrow-left-right": icon_arrow_left_right,
  "bank": icon_bank,
  "bank-card": icon_bank_card,
  "booklet": icon_booklet,
  "box-3": icon_box_3,
  "braces": icon_braces,
  "briefcase": icon_briefcase,
  "bug": icon_bug,
  "calendar-event": icon_calendar_event,
  "cloudflare": icon_cloudflare,
  "contacts-book": icon_contacts_book,
  "customer-service-2": icon_customer_service_2,
  "file-paper-2": icon_file_paper_2,
  "file-pdf": icon_file_pdf,
  "film": icon_film,
  "flag": icon_flag,
  "folder-shared": icon_folder_shared,
  "git-repository": icon_git_repository,
  "github": icon_github,
  "gitlab": icon_gitlab,
  "hard-drive-2": icon_hard_drive_2,
  "layout": icon_layout,
  "leaf": icon_leaf,
  "lightbulb": icon_lightbulb,
  "line-chart": icon_line_chart,
  "linear": icon_linear,
  "list-check-2": icon_list_check_2,
  "loop-right": icon_loop_right,
  "mail": icon_mail,
  "money-dollar-circle": icon_money_dollar_circle,
  "quill-pen": icon_quill_pen,
  "rocket": icon_rocket,
  "scales-3": icon_scales_3,
  "send-plane": icon_send_plane,
  "shield-check": icon_shield_check,
  "smartphone": icon_smartphone,
  "survey": icon_survey,
  "table-2": icon_table_2,
  "task": icon_task,
  "team": icon_team,
  "tools": icon_tools,
  "user-search": icon_user_search,
  "verified-badge": icon_verified_badge,
```

# Custom themes

Create a theme by copying the JSON example below or a built-in palette from
[`packages/ui/src/lib/theme/themes/`](../packages/ui/src/lib/theme/themes/).
Give your copy a unique `metadata.id` and a name, then edit its colors.

## Import a VS Code theme

Open **Settings → Appearance → Import VS Code theme** to search Open VSX.
Choose a package, compare the variant previews, and select the variants to import.
Batch import keeps your current theme active. Open VSX is a separate catalog;
themes published only in Microsoft Marketplace may not appear.

**Choose JSON file** imports a self-contained `.json` or `.jsonc` file. Desktop
starts its native picker in the local `~/.vscode/extensions` folder when it exists,
even when connected to a remote server. Browsers and mobile use their own picker.
UI colors use the same
surface mapping as the VS Code runtime adapter; general TextMate and semantic
token colors populate the syntax palette, and diff colors remain separate.
Regular imports soften borders and selected rows, adjust text for readability,
and adapt backgrounds and status colors to OpenChamber. Syntax colors retain
the source palette. High-contrast themes keep stronger contrast.
The theme is saved on the connected server and selected in its light/dark mode.
Package imports resolve JSON `include` and token files inside the downloaded VSIX.
For individual files with those references, export the active theme with
**Developer: Generate Color Theme From Current Settings** in VS Code first.

Delete a custom theme using the trash icon beside it in the theme dropdown.
This includes valid themes you added directly to the server's `themes` folder.
Deleting a selected theme restores the standard OpenChamber theme for that mode.
Built-in themes cannot be deleted. Delete and reimport a theme to update it.

## Create your own theme

Save the example below as `~/.config/openchamber/themes/my-theme-dark.json` on
the machine running your OpenChamber server. Create the `themes` directory if
it does not exist. A custom OpenChamber data directory uses its own `themes`
folder. When connected to a remote server, put the file on that server.

OpenChamber picks up the file within a couple of seconds. Select your theme in
the dark theme dropdown under **Settings → Appearance**. Saved edits apply the
same way in every open window.

For a light companion, create another file with a different ID, such as
`my-theme-light`, and set `metadata.variant` to `light`. Both files can share
the same display name. Choose each variant in its matching dropdown.

### Start with the base colors

This is a complete theme. OpenChamber supplies omitted states, foregrounds, syntax aliases and diff backgrounds.

```json
{
  "metadata": { "id": "my-theme", "name": "My theme", "variant": "dark" },
  "colors": {
    "primary": { "base": "#da7c47" },
    "surface": {
      "background": "#120f0e",
      "foreground": "#c9c5ba",
      "muted": "#0e0c0b",
      "mutedForeground": "#8f8b81",
      "elevated": "#181715"
    },
    "interactive": { "border": "#242323" },
    "status": {
      "error": "#da5b4a",
      "warning": "#c67f13",
      "success": "#76ad4f",
      "info": "#479fe6"
    },
    "syntax": {
      "base": {
        "comment": "#728772",
        "keyword": "#34983a",
        "string": "#d58373",
        "number": "#279e93",
        "function": "#78a952",
        "variable": "#c69457",
        "type": "#479cb1",
        "operator": "#da6b6d"
      }
    }
  }
}
```

Use hex or `rgb()`/`rgba()` colors for automatic contrast adjustment. Hex alpha is supported, such as `#ffffff20`. Surfaces can be opaque or translucent; there is no required alpha value.

Custom OpenChamber JSON files use your explicit colors as written. The VS Code
import adjustments do not run on these files. OpenChamber fills in omitted
roles, but you should check the contrast of colors you override yourself.

## Color roles

- `surface.background` is the main canvas, `muted` is the secondary area, and `elevated` is for cards, inputs, dropdowns and dialogs. Components may adjust opacity while using the same role.
- `surface.foreground` and `mutedForeground` are primary and secondary text. `surface.elevatedForeground` controls text in dialogs, menus, cards and fields; it defaults to `foreground`.
- `primary.base` is the main action. `interactive.selection` is the selected state. They are independent.
- Fields keep their elevated background during hover, with `interactive.hover` layered over it. Focus uses `interactive.focusRing`; separators use `interactive.border`. `surface.subtle` is a quiet background, not a hover or focus color.
- Status colors represent feedback. Solid fills get a contrasting foreground; tinted buttons and alerts get separate computed text colors. Those computed colors are not extra authoring fields.
- Syntax controls code in chat, files and diffs. It uses your palette rather than a fixed third-party highlighting theme.

## Optional overrides

Add an override only when the default relationship does not fit your palette.

| Group | Optional fields |
|---|---|
| `primary` | `foreground`, `hover`, `active`, `muted` |
| `surface` | `elevatedForeground`, `overlay`, `subtle`, `edge` |
| `interactive` | `selection`, `selectionForeground`, `hover`, `active`, `borderHover`, `borderFocus`, `focus`, `focusRing`, `cursor` |
| `status` | Each status accepts `Foreground`, `Background` and `Border` suffixes |
| `pr` | `open`, `draft`, `blocked`, `merged`, `closed` |
| `chat` | `userMessageBackground`, `divider`, legacy `background` used as the inline-code background fallback |
| `markdown` | `link`, `linkHover`, `inlineCode`, `inlineCodeBackground`, `blockquote`, `blockquoteBorder`, `listMarker`, `bold`, `italic`, `strikethrough`, `hr` |
| `tools` | `border`, `icon`, `title`, `description`; `edit` accepts `addedBackground`, `removedBackground`, `modifiedBackground`, `lineNumber` |

`syntax.base.background` and `foreground` inherit the main canvas and text. Choose a code background close to `surface.background` for a subtle separation. Code surfaces render that color directly, without an automatic blend with the canvas. `syntax.highlights` accepts `diffAdded`, `diffRemoved`, `diffModified`, their `Background` variants, `lineNumber` and `lineNumberActive`. Diff backgrounds inherit their corresponding diff color at a low opacity.

`syntax.tokens` contains exceptions to the shared mapping. `method` and `functionCall` inherit `base.function`; `class`, `struct` and `enum` inherit `className`, which defaults to `base.type`; `key` and `tagAttribute` inherit `variableProperty`. For distinct class and property colors, only those two overrides are needed.

Built-in JSON files in `packages/ui/src/lib/theme/themes/` show the supported overrides. The full syntax mapping is in `packages/ui/src/lib/theme/syntax.ts`.

Optional `config.fonts` accepts `sans`, `mono` and `heading`. Optional `config.transitions` accepts `fast`, `normal` and `slow` CSS transition values.

## Background, corners and parts

Beyond colors, a theme describes its look as values that OpenChamber applies itself. There is no CSS in a theme and no way to target the app's markup: the options below are the whole list, and they keep working as the app's interface changes. They apply on web, desktop and mobile. The VS Code extension follows VS Code's theme and ignores them.

A value OpenChamber cannot use (a misspelled option, a number out of range, something that is not a color) is skipped with a warning in the browser console, and the rest of the theme still applies. Colors in `colors` work as before: an invalid one skips the whole theme.

### Background

`background` describes what lies behind the chat and the panels beside it. Its layers stay still while the sidebar and panels open and close.

```json
{
  "background": {
    "image": "forest.jpg",
    "fit": "cover",
    "position": "center",
    "dim": 0.6,
    "dimColor": "#0b0f0d",
    "pattern": { "kind": "grid", "color": "rgb(0 229 255 / 0.04)", "size": 32 }
  }
}
```

| Field | Value |
|---|---|
| `image` | A PNG, JPEG or WebP file of at most 16 MB next to the theme file; a file name without folders |
| `fit` | `cover` (default) fills the window, `contain` shows the whole picture, `tile` repeats it at its own size |
| `position` | `center` (default), `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left` or `bottom-right` |
| `dim` | 0 to 1: how strongly `dimColor` covers the picture. Keeps text readable over a bright picture |
| `dimColor` | The color of that layer; `surface.background` when left out |
| `pattern` | `kind` `grid` (lines) or `dots`, a `color`, and `size` in pixels between them, 8 to 128 (default 32). Drawn over the picture |

Replacing the image file updates open windows. While a background is drawn, the chat drops its top and bottom edge fades, which are painted in the flat background color.

### Corners

`corners` scales every corner in the app: `0` is square, `1` the app's own corners, `2` twice as round.

The icon rail shares the window background. Older themes still load, but OpenChamber ignores `parts.iconRail.background`.

Set `"windowTint": "#18406080"` at the top level to tint the header, sidebar, icon rail and gaps between panels blue at 50% opacity. The last two hex digits set opacity: `00` leaves the blur clear, `ff` hides it. Without blur, the tint goes over the solid window background. You can also use `rgba(24, 64, 96, 0.5)` or `transparent`, or override `windowTint` in a state. Omit it for the automatic tint. OpenChamber ignores separate header, sidebar and icon rail fills in older themes.

`parts.sidebar.gradient` and `parts.header.gradient` paint a gradient behind the sidebar or header instead of a flat fill:

```json
{
  "parts": {
    "sidebar": {
      "gradient": {
        "kind": "linear",
        "angle": 180,
        "stops": [
          { "color": "#f59e0b33", "position": 0 },
          { "color": "#f59e0b00", "position": 90 }
        ]
      }
    },
    "header": {
      "gradient": {
        "kind": "linear",
        "angle": 90,
        "stops": [
          { "color": "#f59e0b26", "position": 0 },
          { "color": "#f59e0b00", "position": 35 }
        ]
      }
    }
  }
}
```

| Field | Value |
|---|---|
| `kind` | `linear` or `radial` |
| `angle` | Linear only: 0 to 360 degrees, default 180 (top to bottom) |
| `geometry` | Radial only: `circle` or `ellipse` (default `ellipse`) |
| `position` | Radial only: `center` (default), `top`, `bottom`, `left`, `right` or a corner such as `top-left` |
| `stops` | 2 to 16 `{ "color": "...", "position": 0 }` entries; `position` is 0 to 100 percent and optional |

Stop colours may be translucent: they fade to the window background behind the part, while the chat, cards and composer keep their own colors. The sidebar's section headers inherit the painted gradient. `parts.sidebar` and `parts.header` accept only `gradient`; older solid `background` fills on those parts and `parts.iconRail.background` are still ignored.

### The hairline edge

Panels, cards, the composer and menus have a hairline edge. `colors.surface.edge` colors it everywhere at once.

### Parts

`parts` sets options on individual parts of the app. Every option is optional; a part without options keeps its look. An edge is `{ "color": "...", "width": 1 }`, with a width from 0 to 4 pixels (default 1). A shadow is `{ "color": "...", "x": 0, "y": 0, "blur": 0, "spread": 0 }` in pixels: `x` and `y` from -32 to 32, `blur` from 0 to 64, `spread` from -16 to 16.

| Part | Options |
|---|---|
| `chat` | `background`: the chat column behind the messages and the composer |
| `contextPanel` | `background`: the open side or bottom card, excluding the gaps around it |
| `workStatus` | `background` of the floating panel and mobile pane. The docked column stays transparent between cards. |
| `sidebar` | `gradient`: a linear or radial gradient behind the sidebar |
| `header` | `gradient`: a linear or radial gradient behind the header |
| `userMessage` | `background`, `foreground` (its text), `border`, `accentEdge` (a stronger edge where the text starts), `corners`: `round` or `square` |
| `composer` | `background`, `border`, `shadow`; `focusBorderColor` and `focusShadow` while you type in it |
| `sessionRow` | `selectedBackground`, `selectedForeground`, `selectedEdge` (an edge where the open session's row starts); `busy`, `waiting` and `failed`, each with `background` and `foreground`, for rows whose session is in that state |

```json
{
  "parts": {
    "composer": {
      "border": { "color": "rgb(0 229 255 / 0.4)" },
      "shadow": { "color": "rgb(0 229 255 / 0.12)", "blur": 20 },
      "focusBorderColor": "#fcee0a"
    },
    "userMessage": { "accentEdge": { "color": "#fcee0a", "width": 3 }, "corners": "square" }
  }
}
```

The composer, panels, cards and menus already draw a hairline edge in `colors.surface.edge`; a `border` on the composer adds a second line beside it, which reads as one thick line. Recolor the edge instead, and give the composer a `border` only for a deliberately heavy frame.

Keep what floats over the scrolling chat opaque, such as the composer and the work status panel: messages scrolling behind a translucent panel show through it. Message bubbles sit over the background only, so they can be translucent.

### Change with what the app is doing

`states` changes the theme while something holds. Each state takes `colors` (any color role except `syntax`, merged over the theme's own; states fill in the derived colors the same way), `background` (`dim`, `dimColor`, `pattern`), `windowTint` and `parts` (including sidebar and header gradients), all optional.

| Group | States |
|---|---|
| `activity` | The open session: `busy` while the agent works, `waiting` while a permission or a question waits on you, `failed` after a run that ended in an error, `idle` otherwise |
| `agent` | The agent selected in the composer, by name, such as `build` or `plan` |
| `daypart` | `morning` from 5:00, `day` from 12:00, `evening` from 17:00, `night` from 22:00, local time |

```json
{
  "states": {
    "activity": {
      "busy": { "parts": { "composer": { "border": { "color": "#fcee0a", "width": 2 } } } },
      "failed": { "colors": { "primary": { "base": "#ff2a6d" } } }
    },
    "agent": { "plan": { "windowTint": "#003a40" } },
    "daypart": { "night": { "background": { "dim": 0.85 } } }
  }
}
```

When states from different groups hold at once and set the same value, `activity` wins over `agent`, and `agent` over `daypart`. A state's `background` keeps the theme's picture and changes only the fields it names.

### Fonts

A theme can bring up to two font files: put WOFF2, WOFF, TTF or OTF files of at most 8 MB next to the theme file and name them in `fontFiles`, `ui` for the interface and `code` for code. They become the interface and code fonts, unless you picked a font in **Settings → Appearance**, which wins:

```json
{
  "fontFiles": { "ui": "space-grotesk.woff2", "code": "iosevka.woff2" }
}
```

### Share a theme as one file

A `.octheme` file is a zip archive with one theme JSON at its top level and the picture and font files that JSON names next to it. Other files in the archive are ignored. In **Settings → Appearance**, the download button beside a custom theme saves its `.octheme` file. To install one, drop it on the theme list or choose it with **Browse themes → Choose theme file**; OpenChamber switches to the theme. Installing a theme whose ID is already installed asks before replacing it.

The installed files take names owned by the theme: `<id>.json` and `<id>-background|ui|code-<hash>.<ext>`, where the hash comes from the file's contents. Deleting the theme in Settings deletes those files too, unless another theme names one of them. A file is at most 48 MB, the picture at most 16 MB and each font at most 8 MB.

A web page can offer an install button for the desktop app: `openchamber://themes/install?url=<encoded https URL of the .octheme file>`. OpenChamber asks before installing, and downloads theme files by link only from `openchamber.dev` and its subdomains.

### Make a theme with an agent

Type `/new-theme` and what you want in a chat, for example `/new-theme a dark forest theme with my photo ~/Pictures/forest.jpg as the background`. The agent writes the file into the themes folder; select the theme in **Settings → Appearance**, and its later edits apply live.

### See-through windows on Linux

On Linux, start the desktop app with `OPENCHAMBER_TRANSPARENT_WINDOW=1` and keep the default title bar (not the native one in Settings) to let the desktop show through the window. The amount comes from the theme's own colors: give `colors.surface.background`, `colors.surface.muted` or `colors.surface.elevated` an alpha, such as `#101418cc` or `rgb(16 20 24 / 0.8)`, and those surfaces show that much of the desktop. Docked panels are cards on the `surface.background` canvas, so the canvas behind a panel adds to its fill. A theme whose surface colors are opaque, or whose alpha OpenChamber cannot read (a `var()` or `color-mix()`), stays opaque.

Without the environment variable, with the native title bar, and on other platforms and runtimes, the window stays opaque and the theme renders as it always has. In a see-through window text and icons drop their alpha so they stay readable, and the composer and the sidebar while it peeks over the chat keep opaque fills, because messages scroll under them.

## Tune the theme in the app

- Start with the backgrounds. Keep `surface.muted`, used by the sidebar, a little
  darker than the chat. Make `surface.elevated` slightly lighter in dark themes
  and slightly darker in light themes. A black canvas can share the sidebar color.
- Keep body text comfortable to read and secondary text visibly quieter. Aim
  for at least 4.5:1 text contrast against the backgrounds where it appears.
  `surface.mutedForeground` also colors the unchecked switch thumb, so check it
  against the switch track, which uses `interactive.border`.
- Use a quiet `interactive.border`. Check it on the sidebar, chat and menus,
  especially if you use alpha. The same translucent border looks different on
  each background.
- Give selected rows a subtle fill with `interactive.selection`. Leave
  `selectionForeground` out to derive readable text from your body color.
  A selected row does not need the same bright fill as a primary button.
- Set `markdown.inlineCode` to a distinct, readable accent and use
  `markdown.inlineCodeBackground` for its quiet background. Leave
  `markdown.bold` out: bold then uses the body text color and stands out
  through weight. Retired heading-color
  fields do not affect the theme.
- Add a little of your accent to `chat.userMessageBackground`. Keep the tint
  faint enough that messages do not compete with buttons and selected rows.
- Use blue for info, green for success, red for errors and amber for warnings.
  PR open and closed colors inherit success and error. Set `pr.blocked` to orange
  if you want it distinct from warnings; merged defaults to purple and draft to
  secondary text. A monochrome theme can use neutral equivalents.

Before sharing, check a chat with Markdown and code, a selected autocomplete
row, settings with switches both on and off, and a diff. Test both variants if
you made a light/dark pair. Share the JSON files; recipients can place them in
their server's `themes` folder and reload.

## Existing themes

Expanded theme files still load. Explicit supported overrides win over defaults. Retired fields, including Markdown heading colors, unused chat text colors and unused component sections, are ignored. Markdown headings in the file editor use the syntax foreground.

Malformed themes are skipped without dropping valid siblings. A file must be no larger than 512 KiB. Duplicate IDs in the custom directory are skipped; a custom theme may override a built-in theme with the same ID.

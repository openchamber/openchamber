# Adding themes

User JSON in `~/.config/openchamber/themes/` loads without a rebuild. Follow `docs/CUSTOM_THEMES.md`. The format and consumer contract lives in `packages/ui/src/lib/theme/DOCUMENTATION.md`.

Keep themes values-only so a renderer without CSS can use them. Exclude selectors, CSS and markup references. If existing values can't express a look, add a part option to the schema in `definition.ts` and draw it in `themeLook.ts`.

In the same change, document the option in `docs/CUSTOM_THEMES.md`, the `/new-theme` instructions in `packages/web/server/lib/appearance/authoring/theme-skill.txt` and every locale of the Themes page in `packages/docs`.

## Built-ins

Add `<id>-light.json` and `<id>-dark.json` beside `packages/ui/src/lib/theme/themes/flexoki-dark.json`. Store authored colours and exceptions. Register both via `presets.ts` and `requireTheme`. Keep syntax inheritance in `syntax.ts`. Check the consuming build for new imports because missing files can escape type checks.

- `node scripts/convert-vscode-theme.cjs <vscode-theme.json>` converts and registers VS Code or Zed input through the Settings importer.
- `node scripts/harmonize-theme.mjs <theme.json> [--write]` aligns accent chroma and lightness in OKLCH.

## Palette checks

Keep success green, info blue, error red and warning amber in both variants. Adjust shade within the family so a theme switch preserves the meaning of each signal.

Built-ins target body contrast about 15.4:1 in dark themes and 13:1 in light themes. Aim for about 6:1 for secondary text. Adjust OKLab lightness alone to preserve hue. Omit `markdown.bold` so bold uses body colour. Catppuccin keeps its official palette.

Judge body text, bold chat text and borders on the actual canvas, sidebar and elevated surfaces. Ratios only flag candidates.

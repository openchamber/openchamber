# Keep the whole font list of a theme's `font-*` token

A theme file's `"font-mono": "\"SFMono-Regular\", \"Menlo\", monospace"` became a token of its first name alone. A machine without that font then drew code in the system's proportional font, because the web host appends only the system stack. Every `font-*` token of `setTheme` was cut the same way.

The token now keeps every family in order, in the form `fontFamily` already takes on each platform. Names lose quotes they do not need: the `font-*` utilities strip quotes from the ends of a value, which broke a list that starts with a quoted name. A list whose first family is generic sans or serif still means the system's font.

Tests: `a_font_list_keeps_its_fallbacks` in `nsh-base`, and `token_reads_the_apps_theme_in_the_appearance_shown` in `nsh-engine` reads the whole list through `token`.

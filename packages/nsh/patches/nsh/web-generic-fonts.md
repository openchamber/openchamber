# Resolve generic web text fonts like the native hosts

The web text host used to prepend a bare `sans-serif` to its system stack. Chromium then selected its generic sans face, while native hosts interpreted the same name as the system UI font.

Classify standalone text families with `nsh_core::font_families`. `system-ui`, `sans-serif`, `ui-sans-serif`, `-apple-system` and `BlinkMacSystemFont` use the system stack, which includes the browser's `system-ui` before the legacy fallbacks. `ui-rounded` keeps its CSS keyword and uses the system stack as its fallback. Explicit names, quoted keywords and authored fallback lists retain their existing CSS order and escaping.

Both monospace aliases use `ui-monospace`, then SF Mono and Menlo for Apple hosts, Cascadia Mono and Consolas for Windows, and DejaVu Sans Mono for Linux, followed by `monospace`. Both serif aliases use `ui-serif`, then New York, Noto Serif and Times New Roman before `serif`. Noto Serif comes before Times New Roman because Chromium on Linux can substitute Liberation Serif for Times New Roman even when the named face is absent.

DirectWrite resolves these NSH aliases to Consolas and Times New Roman. GTK delegates to Fontconfig, which resolves them to DejaVu Sans Mono and Noto Serif on the proof machine.

The same font shorthand is used for both measuring and drawing text. Canvas family list serialization is independent of this change.

# Upstream PR: input: Style ranges of an input's text with `decorations`

Ready to open against `longbridge/nsh` (`main`); the patch applies to `v0.9.0` (`git apply 0001-input-decorations.patch`
at the repository root). Before opening: rebase onto `main`, add the arms the GPUI and terminal backends need for
`MountItem::InputDecorations` (not in the published crates this patch was written against), add the prop to
`website/elements/input.md` and `website/docs/forms-and-keyboard.md`, and run the Windows, Linux and Android checks
on their machines (written without them; each is one ignored mount item).

---

**Title:** input: Style ranges of an input's text with `decorations`

A chat composer shows mentions, skills and attached files as chips inside the text and colors code, links and
Markdown marks as the user types, while the prompt it sends stays plain text. With `Input` holding only plain text,
an app has to leave the native text view for a custom-drawn editor and lose the system's input methods, dictation,
spell checking and accessibility, or show none of it.

This adds `decorations` to `Input`: ranges of the text (UTF-16 offsets) drawn in styles of their own. They change how
the text looks and never the text itself: the value, `onChange`, copy and undo stay as typed.

```tsx
<Input
  multiline
  value={draft()}
  onChange={({ value }) => draft.set(value)}
  decorations={[
    { start: 4, end: 16, backgroundColor: "#f7f6f4", borderRadius: 6 },               // inline code
    { start: 20, end: 37, label: "retry.ts", collapsed: true, atomic: true,            // @src/api/retry.ts as a chip
      backgroundColor: "#fdfcfa80", borderColor: "#e4e1df86", borderRadius: 6, height: 18,
      icon: fileSvg, iconInset: 6, iconSize: 15, labelInset: 25, spaceAfter: 6, fontScale: 0.875 },
  ]}
/>
```

What a decoration can do: color, underline, strikethrough, hide (keeping room); a fill with a border, corners, a
height and an icon; font weight, slant and scale; room after it; take no room and show a label in its place; be
atomic, so the caret steps over it and an edit that reaches into it replaces all of it.

**How:** the core keeps the list beside the value and sends `MountItem::InputDecorations` when it changes. macOS
draws it: TextKit 2 rendering attributes through a `renderingAttributesValidator` for colors (never in the text
storage, so no undo step and nothing inherited by typed text, and only the fragments shown pay), font and kern
attributes of the storage for what changes widths (reset where the previous list set them, kept out of the typing
attributes), fills, icons and labels drawn by the text view under its text from TextKit 2's segments, and the text
view delegate's selection and change hooks for atomic ranges. Until the app sends the next list, an edit moves the
ranges after it, so typing never repaints a style one character off. Nothing is applied over marked text; the list
applies when the composition ends. The other backends receive the item and draw the text undecorated;
`docs/dev/input-decorations.md` designs each of them (iOS shares the macOS code through TextKit 2, Android spans
with a `ReplacementSpan` for chips, Windows `CHARFORMAT2` with protected ranges, Linux text tags, the web the Custom
Highlight API and a mirror for chips).

**Testing:** OpenChamber's headless and AppKit suites cover the input value, chips the caret steps over, Backspace
and undo, suggestion picks, and input methods. The light and dark AppKit screenshots show inline chips for files,
skills and attachments alongside the React composer. Typing latency is measured separately with an empty and a
50k-character prompt.

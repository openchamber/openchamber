# Token roles

- Use `surface.*` for background and text. `surface.subtle` is a quiet static accent. Use `interactive.border` for dividers, `interactive.hover` only on interactive elements and `interactive.active` for a press. Overlay hover on the existing field base.
- `primary.*` supplies the accent, including the text caret. The main `Button` uses the theme's text colour with canvas ink. For a selected item pair `bg-interactive-selection` and `text-interactive-selection-foreground`. Follow `openchamber-ui-guidance` for focus and surface styles.
- Reserve `status.*` for feedback. `status.*Foreground` reads on solid fills. On a tint use the computed `--status-error-text`, `--status-warning-text`, `--status-success-text` or `--status-info-text`. Shared tinted buttons adjust label contrast separately.
- `syntax.*` colours code and diffs. Use `oc-surface-code` for text and `colors.syntax.base.background` via `--syntax-background` for the painted body.
- Agent and Git identity marks may borrow syntax colours without implying status. The Build agent intentionally keeps `status.success`. Reserve its visible colour when assigning other agents.

For example, the foreground intended for a solid red button can disappear on a pale error banner. Pair the tint with its computed text colour:

```tsx
<div className="bg-[var(--status-error-background)] text-[var(--status-error-text)]" />
```

For a tab, keep the selected label readable on the selection fill even when the theme changes:

```tsx
<button className={isActive
  ? 'bg-interactive-selection text-interactive-selection-foreground'
  : 'hover:bg-interactive-hover'
} />
```

`oc-surface-elevated` sets the text context for `text-foreground`. Glass popovers, tooltips, composers, `bg-surface-elevated`, `bg-card` and `bg-popover` already set it. Opaque `bg-background` or `bg-surface-background` restores canvas text. Keep input footers transparent over their parent. Adjust surface strength with component opacity only where readable contrast survives.

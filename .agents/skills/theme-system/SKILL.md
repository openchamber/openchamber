---
name: theme-system
description: "Style components, change themes or icons, build buttons and pickers, handle menu keyboard navigation, animate UI or show waiting indicators."
---

# Theme system

Start with a shared control. Its states should still read correctly when a user changes themes. Use semantic CSS classes or variables so the theme can supply the colours. Keep hex values and generic Tailwind colours out of components. Use `useThemeSystem()` only for APIs needing resolved colours, such as a chart that takes a colour value.

Choose by meaning. A primary button says where to act. A selected tab says which view is open. A press lasts only while the user presses the control. Reserve status colours for feedback and hover for things the user can interact with.

References by task:

- [Token roles](references/tokens-and-examples.md) for colour choices or reviewing styles. Use `openchamber-ui-guidance` for screen design and surface classes.
- [Icons](references/icons.md) for adding, storing, converting or generating icons and provider marks. Render existing names with `<Icon name="check" className="size-4" />` from `@/components/icon/Icon`. No `size` prop or direct Remixicon imports. Directional icons follow `rtl-layout`.
- [Adding themes](references/adding-themes.md) for palettes, imports and theme format changes.
- [Picker navigation](references/navigation.md) for menus, selects, autocomplete and custom lists with arrow navigation.

## Button Contract

Use `Button` from `components/ui/button.tsx` with shared variants and sizes. Avoid size wrappers, hand-set padding or height and custom selection or destructive styles.

| Action | Variant |
|---|---|
| Local primary action | `default` |
| Visible secondary action | `outline` |
| Softer secondary action | `secondary` |
| Quiet row or toolbar action | `ghost` |
| Opening or offering a destructive action | `destructive` |
| Final irreversible confirmation | `destructive-confirm` |
| Selectable option | `chip` with `aria-pressed` |
| Occasional inline text action | `link` |

A button opening a page, panel or search field toggles it. Show `aria-pressed` and selection colours while open. The next click closes it. Clear the query when closing search so invisible text can't keep filtering the list.

Use `SelectTrigger` or `dropdownTriggerVariants()` for value pickers. Limit local overrides to layout so a picker has the same edge and states everywhere. Intentionally bare composer and header pickers are exceptions.

### Matching heights

- Desktop dropdowns use the 28px default even in forms. Form inputs and buttons keep their 32px defaults.
- Toolbars, filter rows and context panel headers use 28px throughout. Pair default triggers and active-pill tabs with `Button size="sm"` and `Input inputSize="compact"`.
- Use `xs` in dense lists, `lg` for prominent actions and `icon` for square icon buttons. Keep larger mobile and touch variants where provided.

### Extension controls

Extensions draw controls from their own copy of the UI kit. When changing a shared button, field, picker, checkbox, tab or badge size, radius or states, update its twin in `packages/sdk/src/ui/style.ts` in the same change. Installed extensions receive appearance in `GUEST_UI_LOOK_CSS` from the server. Sizes in `UI_SIZE_CSS` reach them on the author's rebuild. For changed SDK output verify the examples per `packages/sdk/DOCUMENTATION.md`.

## Animation Contract

See [motion](references/motion.md) for animation, changing picker or popup sizes, waiting indicators and live counters. Choose motion by how long it can stay on screen. A quick button refresh can spin for a moment. A session load can last minutes, so use the shared clock. A steady connection state needs only a static icon.

## Checks

Check changed visual states in the UI. For shared controls and transitions, use the [detail review](../openchamber-ui-guidance/references/detail-review.md) to check real callers and feedback. Include high contrast for contrast risks and long text for sizing risks. Verify affected generated assets.

# Picker navigation

Menus, selects and autocomplete with Up/Down also support Ctrl+N/P, including submenus and searchable lists. Map both pairs through `packages/ui/src/components/ui/dropdown-navigation.ts` in shared components. A list owning its active option or stopping propagation must call that helper at its own event boundary. Wrapping it in a dropdown can miss events.

Use one selection path for both pairs. Skip disabled items and preserve wrapping or boundary behaviour, highlight and scroll visibility. Consume each event once while active. Leave IME and other chords alone.

For navigation changes try both key pairs in the component, including closed state and any search field or submenu that intercepts keys. Mapping tests miss focus and propagation errors.

# press-ends-focus-hint

A press anywhere outside a tooltip hides the one that the keyboard focus shows, as Base UI's do.

The core hid such a tooltip only for a press on its own trigger, or when the focus left. A button that keeps the focus where it is (the composer's footer buttons do, so that typing goes on) moves nothing, and the tooltip stayed over the field. To see it, open the composer's + menu, close it with Escape, which gives the focus back to the + button, and press the goal button.

A press inside the tooltip keeps it. The tooltip does not come back while the focus stays on its trigger.

Only touches that reach the core count: those on a view that listens to them, a trigger of another tooltip included. A press on anything else that takes the focus already ended the tooltip.

The page layer has the same rule in `src/web/page/components/tooltip.ts`.

Run `loop engine-test nsh-core --features shader,declarations --lib a_press_elsewhere_hides`.

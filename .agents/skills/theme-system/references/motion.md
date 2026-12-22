# Motion

Animate live changes with `transform` and `opacity`. Use `transform: rotate(...)`. Individual `rotate` can recalculate style continuously. Geometry also triggers layout.

## Springs and size changes

Use `oc-popup-motion` for menus, selects and tooltips. Avoid `transition-all`. Use the layout spring for these accepted size transitions once per content change:

- Small controls following their value use `useWidthMorph(ref)` in `lib/motion/useSizeMorph.ts` to clip text and retarget late changes from the current width.
- Open popups use `useHeightMorph(ref)` on the box. `DropdownMenuContent` already does. Keep the trigger edge fixed every frame with the Base UI positioner or `bottom-full`. The hook handles size alone.

Tune via `Cmd+Alt+M` in development. Change duration and bounce in `MOTION_SPRINGS` in `lib/motion/springs.ts`, then copy generated `--oc-motion-<name>-duration` and `-easing` values into `design-system.css`. Check the spring test.

For a new technique with recurring frame cost, measure it in the affected interaction. `bun run profile:animation` isolates a technique with a fixture variant. See `performance-engineering` and `scripts/perf/DOCUMENTATION.md` for compositor measurements.

## Persistent indicators

- Steady states use static icons in state colours. This includes connection problems, unavailable states, provider logos during work and read-aloud playback (`--primary-text`).
- Use `Spinner` for potentially long waits such as CI, setup or loading sessions. Reserve `animate-spin` for waits bounded to seconds like quick button feedback.
- Dots (`size-1.5`), recording marks and skeletons use `useWaitingBlink(active)`. Splash roof tiers step via `useWaitingPhase`. End waiting labels with `BusyDots` and remove the textual ellipsis.
- Keep shared clock hooks including `useDurationTickerNow` inside the indicator. Each tick rerenders the caller. Wrap mounted hidden content in `PauseClock`. `inert` pauses CSS animations.
- No persistent infinite CSS animations beyond the opt-in activity glyphs under Animated running indicators. Keep that CPU cost off by default. Check `lib/infiniteAnimations.test.ts`.

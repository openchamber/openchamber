# testing: `open` resolves once the app has drawn a view

`open` of `nsh/test` promises an app that rendered. It took the app's first batch for that, and the first batch may hold no view: an app that sets up its theme before it mounts sends that on its own, and a desktop app has its window before anything is in it. `open` then settled for 2 s at most. On a busy machine the rest of the app's script takes longer, so the test got an app with an empty screen and its first press failed with `no pressable view matches ...; on screen: []`.

After the first batch `Headless::first_render` now waits until a view is on screen, for another 5 s at most. A window or dialog without content is no view. An empty container with a size is one.

What happens to an app that shows nothing:

- It has nothing more to do: `open` resolves at once, as before.
- It still waits at the limit for an answer (a request, a call) or a timer: `open` resolves with the empty screen. The test can go on, but such an app opens up to 5 s later than before.
- Its script still runs at the limit, plus a moment for the engine to answer: `open` fails with the message for a slow start, `the app rendered nothing in 5 s`.

On a manual clock `open` waits for what comes in real time: running code, host and native calls, a route's function. Timers, frames and answers with a `delay` wait for the test to move the clock, so an app that draws only after one of these opens empty.

As before, `open` does not resolve while a route's or call's function in the test holds its answer.

This changes only the headless host of `nsh test`; nothing in the app contains it. Tests on a real platform (`nsh test --target`) go through `Agent::ready`, which is unchanged and still takes the first batch for the first render.

`tests/support/first-view.test.tsx` and two tests in `headless/mod.rs` cover this.

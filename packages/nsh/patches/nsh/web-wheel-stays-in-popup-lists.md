# web: Keep the wheel in a scroll view that does not bounce

On the web a wheel that a scroll view could not take went to the scroll view around it: at the view's end after a pause of 200 ms, and at once when its content fits. The runtime scrolls the outer view itself in these cases, so the `overscroll-behavior: contain` every scroll view has could not stop it. A list open inside a scrolling form moved the form.

`bounces={false}` reached the web and did nothing there. It now means what `overscroll-behavior: none` means in CSS. The view keeps every wheel along its axis. At its end, or with nothing to scroll, the wheel moves nothing. A wheel across its axis still goes to the views around it. A swipe follows the same rule, because such a view no longer gets `nsh-fits` when its content fits, unless it is disabled. With content that fits this relies on the browser applying `overscroll-behavior` to a view that has no overflow, which Safari is reported not to do. React behaves the same there.

The root's `wheel` listener is passive ([`web-wheel-waits-only-where-taken`](web-wheel-waits-only-where-taken.md)), so such a view gets a blocking one while its content fits. With something to scroll it needs none: the browser keeps the wheel at its end itself.

Views that bounce, which is the default, pass the wheel on as before. NSH's own menus and selects already set `bounces(false)`.

`scroll.test.mjs` turns the wheel over a list that does not bounce: in the middle, at both ends and with content that fits. It also turns it across the list's axis, beside the list and over a list that bounces. Another test checks which views get the blocking listener.

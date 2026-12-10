# web: Allow a scrolling view to use the browser's scrollbar

The desktop-style web scrollbar updates a sticky DOM thumb on every scroll event. Moving the thumb with a transform removed its forced layout but kept the style and compositing work. For long virtualized transcripts, let the browser draw and drag the scrollbar while NSH keeps the scroll view, list virtualization and scroll events.

The local patch selects the chat transcript only, which keeps its default indicator settings. For upstream, expose the same opt-in as a web scroll-view option so apps choose the platform scrollbar explicitly. Keep the custom thumb as the default, and refresh the browser indicator when a view changes its visibility, replacement, enabled or zoom setting. The browser owns the thumb's appearance and placement for opted-in views.

On an M5 in headed Chrome, two alternating pairs over the same 41,550 px path and 956×756 List viewport dropped NSH renderer CPU from 16.3% to 11.7% and from 17.2% to 13.1%. GPU process CPU moved from 6.4% to 4.1% and from 6.7% to 4.3%. The WASM, row content, scroll path and virtualizer were the same in both variants.

Against React in five subsequent headed pairs, the guarded variant used less renderer CPU in every pair. On the first M5 the median was 11.3% vs 14.2%; on the second M5 it was 14.1% vs 18.45%. Each pair used the same 910-record replay, 956×756 scroll viewport and measured 41,550 px traversal on both sides.

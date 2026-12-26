# web-scroll-views-paint-apart

A scroll view is a stacking context on the web (`isolation: isolate`).

Chromium reuses what it painted last time in one piece only for stacking contexts. Most of nsh's views are none, so each frame in which anything was painted again walked every view of the page. In OpenChamber with a chat open (1,480 elements) painting took 1.2 to 2.8 ms after each letter typed in the composer, and React's page takes about 0.3 ms. With the rule it takes 0.4 to 0.6 ms (trace events `Paint` of the document, 24 keys in each of 3 plays; without the rule again in the same page, 1.0 to 2.3 ms).

Nothing changes places. `zIndex` orders views by their place in the document (`op_i`), not with CSS, and what a scroll view holds is clipped to it. What the engine itself gives a CSS `z-index` in a scroll view, its scroll bar and the pull-to-refresh spinner, now stays under views drawn over the scroll view.

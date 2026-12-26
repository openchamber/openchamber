# The app's modules load from the moment its frame exists

The app runs in a hidden iframe, which has a module list of its own. It asked
for the app's files one wave after another: the entry, what the entry waits
for, and only then the rest. All of them were in the browser's cache already.

The page names those files with `<link data-app-module>`, and the frame asks
for each as `modulepreload` as soon as it exists. They are parsed beside the
rest of the start and run when they are imported, in the same order as before.
Only a published app (`linked`) does so: another one gets an import map, which
some browsers ignore once a module was asked for.

Only a start before the engine (`web-start-before-engine.patch`) does so, which
shows here as `player.wasm` not being set. Otherwise the app has waited for the
engine already: over two timings of 9 rounds the first session row came
later than before in 11 of 18, against sooner in 12 of 18 with it.

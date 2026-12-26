# The app's code is parsed in its frame from the first moment

The app runs in a hidden iframe, which has a module list of its own. It asked
for the app's files only when the facade was set up and the entry was
imported, so a reload waited for the parse of a file that was in the cache.

The page names those files with `<link data-app-module>`. The frame asks for
each as `modulepreload` as soon as it exists, and the browser parses them
beside the engine's start. Only a published app (`linked`) does so: another
one gets an import map, which some browsers ignore once a module was asked for.

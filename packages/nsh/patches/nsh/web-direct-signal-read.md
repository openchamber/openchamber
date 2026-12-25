# A browser reads a signal without an argument array

Every read of a signal or memo in the browser went through the call that all
operations share. The engine unpacked its handle from a JavaScript array, piece
by piece, each piece a call back into the browser.

A read now has an entry of its own, `nsh_browser_read`, which takes the two
numbers of the handle. It does the same and fails the same way.

Drop this patch when NSH's `web/browser/reactive.js` does the same.

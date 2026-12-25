# A view without touches gets no touch classes written

The browser host toggled eight classes on every view whenever its props or
events came, though most views take no touches.

A view that takes none and never did is now left alone.

Drop this patch when NSH's `web/nsh.js` does the same.

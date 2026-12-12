# Keep editor syntax highlighting after a layout change

Changing the font size of an open editor rebuilds its layout and resets the syntax tokens. The editor now schedules a highlighting pass once the state borrow has ended. The same reset happens when the tab size changes or folding is turned off, so those effects schedule a pass too. The document edit path already schedules highlighting after a change.

The Rust regression test opens a highlighted document, changes the font size through a live prop, and waits for the larger text to show its comment styling again.

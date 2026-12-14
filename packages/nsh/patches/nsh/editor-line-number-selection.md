# Select whole lines in the editor gutter

Passing `lineNumberSelection` enables a controlled, inclusive 1-based range for line actions such as comments. The app owns the range, including its presentation and clearing it when the document changes. The editor keeps its caret and text selection separate.

A primary mouse press starts the range. Shift extends the existing range. Dragging uses the press as its anchor and the line at the pointer's height as its other edge, even outside the gutter. The editor scrolls vertically while the pointer is held near or beyond an edge. A touch tap extends the range without taking over touch scrolling. Pressing the only selected row again clears the range.

The callback reports `start`, `drag`, `end` and `clear`. A tap reports `end` or `clear`. Releasing a gutter drag cancels the pointer press and the corresponding browser click. Omitting the prop preserves `onLineNumberPress`. Fold markers still own their lane.

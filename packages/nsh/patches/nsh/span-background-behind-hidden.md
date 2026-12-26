# span-background-behind-hidden

The background of a text span goes on behind a hidden span in it, as CSS paints an inline box.

A run has one background, and hiding a span cleared it. `TextView` puts a hidden word joiner after each space of inline code that may not break (`unbroken_code`), so `git diff --stat` was drawn with one box per word.

A hidden span's own background is still not drawn, and nothing is drawn when the span around it is hidden too.

Run `loop engine-test nsh-core --features shader,declarations --lib hidden_span`.

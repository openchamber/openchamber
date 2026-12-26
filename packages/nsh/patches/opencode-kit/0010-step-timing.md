# kit: time a reply's steps by the server's clock

The kit stamps the start and end of a live step with the clock of the machine that shows the chat, while the question carries the server's time. When the two clocks differ, the time a turn took is wrong, or missing when this clock is behind, until the chat is read again.

The events carry the server's time in `created`. It now reaches the app as `eventCreated` for steps, shells, texts, reasoning and compactions (one opens a turn) too, as it already does for tools, and `src/sync/streamed_text.rs` applies the event at that time.

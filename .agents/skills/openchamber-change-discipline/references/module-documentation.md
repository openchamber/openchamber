# Module Documentation

A module's `DOCUMENTATION.md` lives in its folder and holds what the code cannot show the next agent: what the module owns, what must stay true, and why it is built this way. A module gets its own document when it owns a contract other code relies on, an invariant, or a non-obvious design choice; a folder without any of these is covered by its parent's document.

Cover the parts that apply:

- **Ownership.** What the module owns and where its boundary is: what belongs here and which neighbouring module owns the rest.
- **Invariants.** What must stay true, each stated so a change can be checked against it.
- **Decisions.** For each non-obvious choice explain the chosen approach, the alternative it was weighed against or replaced, and the reason briefly. A choice is non-obvious when a later reader could reasonably "fix" it back: a simpler design that was rejected, a deliberate workaround, a measured trade-off.

The document describes the module as it is now. When a decision changes, rewrite its entry around the new choice and keep the old approach as the rejected alternative, so the file stays current and carries no history to unwind. Spend its lines on reasons and contracts; file listings and function-by-function walkthroughs restate the code and go stale first.

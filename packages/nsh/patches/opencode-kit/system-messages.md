# kit: say which record is a system message

Not for upstream: the kit's own apps read the notice, not the record.

`synthetic_record` holds both synthetic and system messages, but not which of the two one is, and nothing for a system message that comes as `session.instructions.updated`. React draws a system message only when it tells of a move to another folder; without the role NSH drew each one as a plugin's note ("Instructions updated: core/date").

The record gets `role`, and the event makes the record React makes of it (`packages/ui/src/lib/opencode/events.ts`).

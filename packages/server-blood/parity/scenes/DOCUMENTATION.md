# The player of scenes

`../scenes.ts` plays the files of this folder, `../scene-json.ts` checks what it reads from outside.

    bun scenes.ts <scenes file> <old|blood> <out.json> <state.json ...>
    bun scenes.ts <scenes file,...> <record|replay> <cases.jsonl> <state.json ...>    the daily check

A scene is a small world: what OpenCode and the providers answer, which files exist and which requests are sent. Random requests hardly ever meet a login, a provider and its answer at once. The requests go to two old servers as well: what those two disagree about is noise. The stand has to run with `--world`.

## Fields that are not obvious

- `take` keeps values of an answer for later steps as `{{name}}`. They are compared as `<name>`, those after `=` as they are.
- `events` go out from OpenCode before the request, and `settle` is how long the server may work afterwards.
- A chat tells `idle` two seconds after its turn. A scene that listens ends well before that moment or well after it:
  at 1.9 s the event came only on a busy machine.
- `while` asks an address until its answer no longer holds the text: how long work takes is no difference.
- `together` holds requests sent at once. They are one step, compared in the order given.
- `loose` is for a read that fails halfway: how many of the requests beside it still go out is a race. A write never is. A GraphQL question is a POST that changes nothing.
- `whole` keeps what was asked before a step that changes the answers of the service.
- `mine` names the sessions of the scene, `skip` and `hush` what neighbours and earlier scenes still do meanwhile.

## What is masked, and why

- Times of a recording move with the clock. Both sides name them by seconds from now, the moment itself and seconds from midnight, and one of them has to match. Older recordings marked a date twice.
- `asked` and `core` are sorted, because requests that run at once arrive in any order. They are sorted again after the times are masked, since the times were part of the text.
- The order of keys is compared only in the maps the interface draws in their own order, `windows` and `models`.
- How often a server asks the sign-in broker is chance, and so are `state`, `claimSecret` and `code_verifier`.
- Blood's client sends a GET once more when the line is cut, so in scenes with `drop` a repeated GET counts once. Blood also reads logins again after an answer to see whose it is, so only the first read counts.
- The names of the old HTTP library and of the computer are left out for speech services and raw downloads.
- Error pages of Express hold lines of its source, so only the title is compared. Sound is compared by length and hash.
- Phones in a push may come in any order. A notice of a plugin without a tag gets a random one.
- Empty locks below `turns/` and locks that vanish while they are read belong to the servers, not to the scene. A lock with content counts.

## The daily check

- `PARITY_PART=1/3` is the second of three shares. Neighbours stay in one share, because a scene may see what the one before it left.
- A scene is known by its name, so new ones may stand before it.
- `SCENE` is a pattern for `file/number name`. Recording with it keeps all other lines. A scene played without the ones before it may differ for that reason alone.
- `shaky` lists the places where the two old servers disagreed while recording.

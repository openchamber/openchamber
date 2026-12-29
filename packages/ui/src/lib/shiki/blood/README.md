`highlights.json` is the standalone build of [hyperpuncher's Blood lexer](https://github.com/pierrecomputer/pierre/pull/1450)
under Apache-2.0. `scripts/generate-blood-highlights.mjs` records the revision
and adapts the entry point for the standalone emitter. Once Pierre ships Blood,
remove this build and its registrations. Keep the `.blood` file mapping.

`blood.tmLanguage.json` is the [Blood TextMate grammar](https://github.com/anomalyco/blood/blob/b834134105379987514955195bc19143b2fcd19a/editors/textmate/blood.tmLanguage.json)
under MIT. Shiki loads it for diffs without WebAssembly.

# zod: a schema is built when something first uses it

zod builds a schema where it is written. The modules the app loads at start declare about 19,700 of them (extension manifests, stored state, events, Git answers), and a start used 186. Each built schema holds a set, an internals object and several functions.

With this patch `new ZodString(def)` and the other schema constructors keep only `def`. The first use (`parse(value)`, `_zod`, `options`, `instanceof`) builds the schema in place. `def` and `type` are known without building, and so is a method that is only read or that makes another schema (`min`, `optional`).

- The first schema of each kind is built at once. It installs the kind's members on the prototype and shows which members the initializers assign to the instance. Accessors for those go on the prototype.
- `clone` leaves its result unbuilt too, so `z.string().min(1)` builds neither schema. It keeps the parent it came from (`_zod.parent`) only when that one or one before it has an entry in a registry (`describe`, `meta`, `register`). The middle schemas of all chains took 2.7 MB. Registries read the parent only for its entry. `toJSONSchema` also counts it as a use of the schema, so without it a refined recursive schema is written out at the root instead of as a `$ref`, `reused: "ref"` finds fewer shared schemas and `override` is not called for middle ones. The JSON schema of the chat's UI blocks, the only one the app makes, stays the same. A schema registered after others were made from it passes nothing on to those.
- Building one schema can build another in the middle. `apart` keeps the record of which members the outer one is installing.
- Subclasses, `ZodError` and schemas made while `zod/compile` is active are built as before.
- An array handed to `z.literal` or `z.union` is read on first use too, so a value pushed into it before that counts.
- A definition that zod refuses while it builds the schema throws on first use, not where it is written.

JS heap of the headless app with the shell loaded and no server: 97.9 MB before, 62.7 MB after.

`scripts/nsh-zod.sh` copies the installed zod to `.nsh/zod` and applies the patch there, and `nsh.json` points `zod`, `zod/v4` and `zod/v4/core` at the copy, so the packages that import zod by those names (`@openuidev/lang-core`) share it. A package that imports another entry of zod needs an alias too, or the app carries zod twice. React and the server keep the installed one. The files in the patch are the ES modules of zod 4.6.7 with `bun-patches/zod@4.6.7.patch`. After a new zod version, run zod's own tests (`src/v4/*/tests`) against the plain and the patched copy: both have to give the same result, except `string factory checks`, which expects the dropped parent, and `validate preserves live pattern accessor reads`. `tests/state/zod.test.tsx` covers the behavior in QuickJS.

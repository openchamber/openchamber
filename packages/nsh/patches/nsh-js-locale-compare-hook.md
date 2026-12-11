# js: a collator hook for `String.prototype.localeCompare`

Patch: `nsh-js-locale-compare-hook.patch`, against the published `nsh-js` 0.9.0 laid out as `crates/nsh-js` (the tree `scripts/nsh-patches.sh` builds). OpenChamber enables it in `patches/nsh/series`.

## What turning it on takes

The packages/ui modules the sweep holds back for `localeCompare` (most of the 34 held back for collation, 22 of them through the directory sort in `useGlobalSessionsStore`) can be admitted only once all three are in place on the sweep base:

1. `nsh-js-locale-compare-hook.patch` in `patches/nsh/series`, and `nsh-js` with the published crate checksum in `patches/nsh/crates`, so `nsh-patches.sh` patches that crate too.
2. `ext/openchamber-native`'s `locale-compare-hook` feature defaults to on and registers the platform collator (`src/collation`) with `nsh_js::set_collator`. Keep the feature, patch and `nsh-rust.lock` dependency in sync.
3. A sweep run. `tools/shared-ts/record.ts` lets `.localeCompare(` through with the host install only when both of the above are true (it reads `patches/nsh/series` and the ext's `Cargo.toml`).

## What it does

- `nsh_js::set_collator(Option<Collator>)`: a process-wide hook, `Arc<dyn Fn(&str, &str, Option<&str>, Sensitivity, bool) -> Option<Ordering> + Send + Sync>`. It is read at each call, so a collator set after a runtime started serves that runtime's later calls.
- `web::format::install`, which already replaces the engine's `toLocaleString`s with the host's globals before hardening freezes the prototypes, also replaces `String.prototype.localeCompare` with a native method. It takes its arguments as ECMA-402 does: `RequireObjectCoercible(this)`, `ToString` of both strings, `locales` canonicalized and `options` read in `Intl.Collator`'s order, so a malformed tag or an out-of-range option throws a `RangeError`, as in a browser. The collator gets the first requested locale without its Unicode extension (else the device's), `sensitivity` and `numeric`.
- It fails closed to the engine: with no collator set, with a collator that returns `None`, or with options the hook does not carry (`usage: "search"`, `caseFirst: "upper"`/`"lower"`, `ignorePunctuation: true`, a `collation`), the method calls the engine's own `localeCompare`, kept as the function's data value, with the two strings. So does an app on a platform where the host registers nothing (Linux without ICU, Android before 12, the web build). The one change without a collator: malformed `locales` and out-of-range `options` now throw, where the engine ignored them.
- `Intl.Collator` is not added: NSH's `Intl` has no collator class, and a `Spec` for one is a larger change. OpenChamber defines it in JS on the same platform collator (`src/host/collator.ts`).

## PR text

**js: let the host provide a collator for `localeCompare`**

QuickJS has no ICU, so `String.prototype.localeCompare` compares code units: `"a".localeCompare("B")` is 1 where every browser says -1, `_x` sorts after `Z`, and `{ numeric: true }` is ignored, so `file10` sorts before `file2`. Apps that sort names (files, projects, people) with it order differently than on the web, and in a hardened bundle they cannot replace it, since hardening freezes `String.prototype`.

Hosts usually have a collator at hand: Core Foundation on Apple platforms, `CompareStringEx` on Windows, the system ICU on Linux and Android. This adds `nsh_js::set_collator`, a process-wide hook taking the two strings, the locale, `sensitivity` and `numeric`, and a native `localeCompare`, installed with the other locale-aware methods before hardening, that reads its arguments as ECMA-402 specifies and asks the hook. With no hook, or when the hook returns `None` or the options ask for what it does not take (`usage: "search"`, `caseFirst`, `ignorePunctuation`, `collation`), it calls the engine's comparison as before. The one visible change without a hook is that malformed `locales` and out-of-range `options` throw `RangeError`, as they do in browsers.

The hook is read at call time, so a host may set it before or after starting runtimes. `tests/web.rs` covers the engine fallback, the hook's arguments (locale, sensitivity, numeric), a declining hook, the options that bypass it, `length` and `name`, the errors, and that the method survives hardening.

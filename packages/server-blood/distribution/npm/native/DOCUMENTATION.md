# Node bindings

The npm platform component carries `bin/openchamber.node`. The shared
`subpaths/native.ts` loader preserves strict `this` and caches one wrapper
per name in the Node module cache. Always use `binding<T>(name)` rather
than loading the binary directly. The raw receiver is a private tuple.

Each family defines methods in `namespace core` with unique function names
and registers them in a matching `.txt` file, one line per binding:

```
family.name blood_function call
```

`call` takes a `Call` and returns a Node handle (`u64`) with
`needs { core.napi.Napi } fails { core.napi.Thrown }`. Propagate exceptions
with `?`. `async` has the same signature but turns a synchronous exception
into a rejection and adopts the returned promise. Neither mode moves work
off the JS thread. Use the actual Node async operation, pass its signal or
stream unchanged, and attach a `c.closure` continuation for later Blood
work. `text` is for pure `str -> str` functions only.

All handles, including `c.env`, belong to this callback frame. Don't persist
them. A `c.closure(name, captures)` binds a Node value as `c.receiver()`;
V8 traces this reference and collects cycles. Store mutable state in the
captured object. The imported Node-API service is the same one used by the
Core integration. No runtime registry of external handles is needed.

From `distribution/npm` with Blood 0.0.30 and Node 24, build the production
component with `node build-native.mjs /absolute/output/openchamber.node`.
Add `--target darwin-arm64` or `--target win32-x64` to cross-build. `BLOOD_CC`
selects the compiler with the system headers and libraries of the target.
`--std DIR` builds with that standard library, as the Windows kit requires.

The program that loads the addon defines the functions of Node-API. On
Windows an import names `node.exe`, but that program may be `bun.exe` or an
Electron app, so the import is delayed and its hook returns the running
program. The link wrapper must be called `clang`: for macOS, Blood 0.0.30 links
with the system compiler unless `BLOOD_CC` has that name. `BLOOD_CPU=generic` keeps the addon off AVX2 and ARMv8.2, which the
compiler would choose by itself. Every Apple silicon runs the default.

To exercise the additional test-only bindings in a clean environment:

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  bin="$work/@openchamber/web-$(node -p 'process.platform+"-"+process.arch')/bin"
  mkdir -p "$bin"
  node build-native.mjs "$bin/openchamber.node" --test
  NODE_PATH="$work" node --expose-gc check-native.mjs
)
```

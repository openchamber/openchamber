# Built-in extensions

App-owned extensions live here and use the public `@openchamber/sdk` contract. This directory is not a Bun workspace and adds no runtime dependencies. The build resolves SDK entrypoints from the SDK workspace.

From the repository root:

```bash
bun run extensions:build
```

`registry.json` is the allowlist. Each entry names a package directory, explicit files to ship, and browser or Node build entries. Browser entries must produce a single IIFE; embed imported images rather than relying on runtime-relative URLs. The build stamps package versions with the app version and validates the finished packages with the same parser as user installs.

Root installation and `bun run extensions:build` write to `packages/web/server/built-in-extensions/` when the web workspace is present. Web builds and packaging also refresh that directory. Rebuild after editing a built-in, then reopen its panel. Registry changes require a server restart.

Without the web workspace, local output goes to `packages/extensions/dist/built-in-extensions/`. Blood builds its own copy from the registry during packaging. Rebuild the Blood distribution to use changed extensions.

Packaged Electron unpacks these resources from ASAR so future service entries can run as ordinary files. The backend selects its app-owned registry; user extensions and user data are stored separately.

The registry is currently empty. Builds still ship an empty registry and remove resources from previously bundled extensions. Build tests create temporary fixtures instead of shipping a demo.

Implementation and trust rules: [DOCUMENTATION.md](./DOCUMENTATION.md).

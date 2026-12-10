import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { checkImports, type HotAllowance, type Registry } from "./check-imports";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tree(files: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), "check-imports-"));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return { packageDir: path.join(root, "nsh"), uiSource: path.join(root, "ui/src") };
}

const registry: Registry = {
  modules: { "stores/store.ts": { tests: [], cases: 1 }, "stores/cycle.ts": { tests: [], cases: 1 } },
  known: {},
  hot: { "sync/optimistic.ts": "per event in React" },
};

const ui = {
  "ui/src/stores/store.ts": `import { apply } from "../sync/loader";\nexport const store = apply;\n`,
  "ui/src/sync/loader.ts": `import { optimistic } from "./optimistic";\nexport const apply = optimistic;\n`,
  "ui/src/sync/optimistic.ts": `export const optimistic = 1;\n`,
};

const bridge = { "nsh/src/state/bridge.ts": `import { store } from "@/stores/store";\nexport const bridged = store;\n` };

const proof = { "nsh/tools/hot-idle/proofs/bridge.prove.ts": `await assertHotModulesIdle({ entry: "x", hot: ["sync/optimistic.ts"] });\n` };

const allowance: HotAllowance = {
  from: "src/state/bridge.ts",
  hot: "sync/optimistic.ts",
  chain: ["stores/store.ts", "sync/loader.ts", "sync/optimistic.ts"],
  reason: "runs once at start",
  proof: "tools/hot-idle/proofs/bridge.prove.ts",
};

describe("hot modules reached from shipped code", () => {
  test("an unlisted reach fails and names its chain", () => {
    const dirs = tree({ ...ui, ...bridge });
    const problems = checkImports({ ...dirs, registry, allowances: [] });
    expect(problems).toEqual([
      expect.stringContaining("src/state/bridge.ts: reaches sync/optimistic.ts through stores/store.ts -> sync/loader.ts -> sync/optimistic.ts"),
    ]);
  });

  test("a listed reach with a real chain and a proof passes", () => {
    const dirs = tree({ ...ui, ...bridge, ...proof });
    expect(checkImports({ ...dirs, registry, allowances: [allowance] })).toEqual([]);
  });

  test("a listed reach without its proof file fails", () => {
    const dirs = tree({ ...ui, ...bridge });
    expect(checkImports({ ...dirs, registry, allowances: [allowance] })).toEqual([
      expect.stringContaining("its proof tools/hot-idle/proofs/bridge.prove.ts does not exist"),
    ]);
  });

  test("a proof that does not call the assertion or name the module fails", () => {
    const dirs = tree({ ...ui, ...bridge, "nsh/tools/hot-idle/proofs/bridge.prove.ts": `test("x", () => {});\n` });
    const problems = checkImports({ ...dirs, registry, allowances: [allowance] });
    expect(problems).toContainEqual(expect.stringContaining("does not call assertHotModulesIdle"));
    expect(problems).toContainEqual(expect.stringContaining(`does not name "sync/optimistic.ts"`));
  });

  test("a chain with an edge that does not exist fails", () => {
    const dirs = tree({ ...ui, ...bridge, ...proof });
    const problems = checkImports({ ...dirs, registry, allowances: [{ ...allowance, chain: ["stores/store.ts", "sync/optimistic.ts"] }] });
    expect(problems).toEqual([expect.stringContaining("stores/store.ts does not import sync/optimistic.ts")]);
  });

  test("an allowance for a reach that is gone fails", () => {
    const dirs = tree({ ...ui, ...proof, "nsh/src/state/bridge.ts": `export const bridged = 1;\n` });
    expect(checkImports({ ...dirs, registry, allowances: [allowance] })).toEqual([
      expect.stringContaining("no longer reaches sync/optimistic.ts"),
    ]);
  });

  test("a reach through an import cycle is still found", () => {
    const dirs = tree({
      "ui/src/stores/cycle.ts": `import { back } from "./back";\nexport const cycle = back;\n`,
      "ui/src/stores/back.ts": `import { cycle } from "./cycle";\nimport { optimistic } from "../sync/optimistic";\nexport const back = [cycle, optimistic];\n`,
      "ui/src/sync/optimistic.ts": `export const optimistic = 1;\n`,
      "nsh/src/a.ts": `import { cycle } from "@/stores/cycle";\nexport const a = cycle;\n`,
    });
    expect(checkImports({ ...dirs, registry, allowances: [] })).toEqual([
      expect.stringContaining("src/a.ts: reaches sync/optimistic.ts through stores/cycle.ts -> stores/back.ts -> sync/optimistic.ts"),
    ]);
  });

  test("an erased type-only import is no reach, a value import beside it is", () => {
    const typeOnly = tree({
      ...ui,
      "ui/src/stores/store.ts": `import type { Apply } from "../sync/loader";\nexport type { Loaded } from "../sync/loader";\nexport const store: Apply | null = null;\n`,
      ...bridge,
    });
    expect(checkImports({ ...typeOnly, registry, allowances: [] })).toEqual([]);
    const mixed = tree({
      ...ui,
      "ui/src/stores/store.ts": `import type { Apply } from "../sync/loader";\nimport { type Shape, apply } from "../sync/loader";\nexport const store: Apply | Shape = apply;\n`,
      ...bridge,
    });
    expect(checkImports({ ...mixed, registry, allowances: [] })).toEqual([expect.stringContaining("reaches sync/optimistic.ts")]);
  });

  test("a type-only import needs no registry entry, but keeps the @/ form", () => {
    const typeOnly = tree({ ...ui, "nsh/src/state/bridge.ts": `import type { Loader } from "@/sync/loader";\nexport const bridged: Loader | null = null;\n` });
    expect(checkImports({ ...typeOnly, registry, allowances: [] })).toEqual([]);
    const value = tree({ ...ui, "nsh/src/state/bridge.ts": `import { apply } from "@/sync/loader";\nexport const bridged = apply;\n` });
    expect(checkImports({ ...value, registry, allowances: [] })).toContainEqual(expect.stringContaining("sync/loader.ts is not in shared-modules.json"));
    const relative = tree({ ...ui, "nsh/src/state/bridge.ts": `import type { Loader } from "../../../ui/src/sync/loader";\nexport const bridged: Loader | null = null;\n` });
    expect(checkImports({ ...relative, registry, allowances: [] })).toEqual([expect.stringContaining(`import packages/ui as "@/sync/loader", not by a relative path`)]);
  });

  test("tests may reach hot modules", () => {
    const dirs = tree({ ...ui, "nsh/tests/state/bridge.test.tsx": bridge["nsh/src/state/bridge.ts"] });
    expect(checkImports({ ...dirs, registry, allowances: [] })).toEqual([]);
  });
});

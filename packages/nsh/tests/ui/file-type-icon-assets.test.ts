import { describe, expect, test } from "nsh/test";

import { fileTypeIconName } from "@/lib/fileTypeIconName";

import { fileTypeIconAsset } from "../../src/ui/file-type-icon";
import { fileTypeIconAssets } from "../../src/ui/file-type-icon-assets";

describe("file type icon assets", () => {
  test("a file gets the icon React's sprite names for it, by file name, language and extension", () => {
    expect(fileTypeIconAsset("/work/app/tsconfig.json", undefined, "dark")).toBe(fileTypeIconAssets.tsconfig);
    expect(fileTypeIconAsset("/work/app/Dockerfile", undefined, "dark")).toBe(fileTypeIconAssets.docker);
    expect(fileTypeIconAsset("/work/app/.gitignore", undefined, "dark")).toBe(fileTypeIconAssets.git);
    expect(fileTypeIconAsset("/work/app/src/retry.ts", undefined, "dark")).toBe(fileTypeIconAssets.typescript);
    expect(fileTypeIconAsset("/work/app/README.md", undefined, "dark")).toBe(fileTypeIconAssets.markdown);
  });

  test("a light theme takes the light variant where React's sprite has one", () => {
    for (const path of ["/work/app/tsconfig.json", "/work/app/README.md", "/work/app/Cargo.lock", "/work/app/src/main.rs"]) {
      const name = fileTypeIconName(path, { themeVariant: "light" });
      expect({ path, asset: fileTypeIconAsset(path, undefined, "light") }).toEqual({ path, asset: fileTypeIconAssets[name] ?? fileTypeIconAssets[name.replace(/_light$/, "")] });
    }
  });

  test("every name React resolves through its maps has an asset", () => {
    const samples = ["a.js", "a.jsx", "a.tsx", "a.py", "a.go", "a.rs", "a.css", "a.scss", "a.html", "a.yaml", "a.toml", "a.sql", "a.sh", "a.png", "a.svg", "a.pdf", "a.zip", "package-lock.json", "yarn.lock", "bun.lock", ".env.local", "a.excalidraw.md"];
    for (const file of samples) {
      for (const themeVariant of ["light", "dark"] as const) {
        const name = fileTypeIconName(`/work/app/${file}`, { themeVariant });
        expect({ file, themeVariant, name, has: name in fileTypeIconAssets || name.replace(/_light$/, "") in fileTypeIconAssets }).toEqual({ file, themeVariant, name, has: true });
      }
    }
  });

  test("an extension without an icon falls back to React's document icon", () => {
    expect(fileTypeIconAsset("/work/app/notes.unknownext", undefined, "dark")).toBe(fileTypeIconAssets.document);
    expect(fileTypeIconAsset("/work/app/notes.unknownext", undefined, "light")).toBe(fileTypeIconAssets.document_light ?? fileTypeIconAssets.document);
  });
});

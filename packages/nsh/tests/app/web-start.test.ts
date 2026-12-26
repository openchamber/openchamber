import { expect, test } from "nsh/test";
import { requestStart } from "../../scripts/web-start.mjs";

const files = new Map([
  ["r1/app.1a.js", 'import{a}from"./runtime.2b.js";import("./Shell.js");'],
  ["r1/runtime.2b.js", 'export const a=1;'],
  ["r1/Shell.3c.js", 'import"./start.4d.js";'],
  ["r1/start.4d.js", 'import{a as b}from"./runtime.2b.js";import*as c from"../facades/nsh.5e.js";import("./Lazy.js");'],
  ["facades/nsh.5e.js", "export const c=1;"],
]);
const read = (file: string) => {
  const code = files.get(file);
  if (code === undefined) throw new Error(`${file} is not at the start`);
  return code;
};
const page = (nativeExports: string[]) => {
  const app = {
    code: "r1/app.1a.js",
    chunks: { "runtime.js": "r1/runtime.2b.js", "Shell.js": "r1/Shell.3c.js", "start.js": "r1/start.4d.js", "Lazy.js": "r1/Lazy.6f.js" },
    sides: {
      nsh_part_menu: { url: "nsh-menu.wasm", needs: ["shared"] }, shared: { url: "nsh-shared.wasm" }, nsh_part_plot: { url: "nsh-plot.wasm" },
      nsh_std_crypto: { url: "nsh-crypto.wasm" }, nsh_feature_shader: { url: "nsh-shader.wasm" },
    },
    chunkSides: { "start.js": ["nsh_part_menu", "nsh_feature_shader"], "Lazy.js": ["nsh_part_plot", "nsh_feature_shader"] },
    entrySides: ["nsh_std_crypto"],
    nativeExports: { nsh: nativeExports },
  };
  return `<html><head><script id="nsh-app">${JSON.stringify(app)}</script><script id="nsh-fetch">["nsh.wasm","r1/app.1a.js","nsh-plot.wasm"]</script>\n</head></html>`;
};
const host = { page: ["browser.7a/runtime.js"], app: ["browser.7a/bootstrap.js"], modules: ["browser.7a/realm.js"] };
const start = (html: string) => requestStart(html, { roots: ["Shell.js"], read, host });
const early = (html: string): string[] => JSON.parse(html.match(/id="nsh-fetch">([^<]*)/)?.[1] ?? "[]");
const links = (html: string, kind: string) => [...html.matchAll(new RegExp(`<link rel="${kind}" [^>]*href="([^"]+)"`, "g"))].map((match) => match[1]).sort();

test("the page requests every file and engine part of the start beside the engine, and no lazy one", () => {
  const html = start(page(["Canvas"]));
  expect(links(html, "preload")).toEqual(["browser.7a/bootstrap.js", "browser.7a/realm.js", "facades/nsh.5e.js", "r1/Shell.3c.js", "r1/app.1a.js", "r1/runtime.2b.js", "r1/start.4d.js"]);
  expect([...html.matchAll(/data-app-module[^>]*href="([^"]+)"/g)].map((match) => match[1]).sort()).toEqual(["browser.7a/realm.js", "facades/nsh.5e.js", "r1/Shell.3c.js", "r1/app.1a.js", "r1/runtime.2b.js", "r1/start.4d.js"]);
  expect(links(html, "modulepreload")).toEqual(["browser.7a/runtime.js"]);
  expect(early(html)).toEqual(["nsh.wasm", "nsh-crypto.wasm", "nsh-menu.wasm", "nsh-shared.wasm"]);
});

test("the shader part stays away until the app draws with shaders", () => {
  expect(start(page(["Canvas"]))).not.toContain('"nsh_feature_shader"]');
  expect(early(start(page(["Shader"])))).toContain("nsh-shader.wasm");
});

test("a page listed again for another bundle keeps no request of the first", () => {
  const once = start(page(["Canvas"]));
  expect(start(once)).toBe(once);
});

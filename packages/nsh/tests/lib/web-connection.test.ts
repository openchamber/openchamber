import { expect, test } from "nsh/test";
import { resolveWebConnection } from "../../src/lib/web-connection";

for (const url of [null, "", "%20", "http://["]) {
  test(`falls back when the page address is ${JSON.stringify(url)}`, () => {
    expect(resolveWebConnection(url)).toEqual({ server: "http://localhost", project: undefined });
  });
}

test("uses the page origin when the server query is empty", () => {
  expect(resolveWebConnection("https://page.example/?server=")).toEqual({ server: "https://page.example", project: undefined });
});

test("keeps a nonempty server query", () => {
  expect(resolveWebConnection("https://page.example/?server=x")).toEqual({ server: "x", project: undefined });
});

test("ignores an empty project query", () => {
  expect(resolveWebConnection("https://page.example/?project=")).toEqual({ server: "https://page.example", project: undefined });
});

test("decodes a nonempty project query", () => {
  expect(resolveWebConnection("https://page.example/?project=%2Fsome%20folder")).toEqual({ server: "https://page.example", project: "/some folder" });
});

import "../../src/host/install";

import { describe, expect, test } from "nsh/test";

import { receivedPageShell, receivedPageShellHtml } from "../../src/app/surfaces/received-page-shell";

const html = receivedPageShellHtml("dark", "Not </script> sent", "secret");

describe("the web view's document around a received page", () => {
  test("is HTML with React's policy ahead of every script and the page's frame without an origin", () => {
    expect(html.startsWith("<!doctype html><html><head>")).toBe(true);
    expect(html.indexOf("default-src 'none'")).toBeGreaterThan(0);
    expect(html.indexOf("default-src 'none'")).toBeLessThan(html.indexOf("<script>"));
    expect(html).toContain("frame-src 'none'");
    expect(html).toContain('<iframe sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe>');
    expect(html).toContain("color-scheme:dark");
  });

  test("gives React's script the app's bridge as its window and keeps one script element", () => {
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).toContain("<script>(function(window){(function(){var f=document.querySelector(\"iframe\")");
    expect(html).toContain("bridge.postMessage(JSON.stringify({ ...message, token: \"secret\" }))");
    expect(html).toContain("navigator.userActivation.isActive");
  });

  test("does not tell the page the app's address", () => {
    expect(html.indexOf('<base href="https://received-page.invalid/">')).toBeLessThan(html.indexOf("<iframe"));
    expect(html).toContain('<base href="https://received-page.invalid/">');
  });

  test("hands the page over untouched beside the policy and answer React would put in its head", () => {
    const page = "<b>x<i>y</b>z</i>";
    const shell = receivedPageShell(html, "secret", page, { pick: "</script>b" });
    expect(shell).toMatchObject({ html, token: "secret", page, hostSource: "openchamber-share-host" });
    expect(shell.locked.startsWith('<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'')).toBe(true);
    expect(shell.locked).toContain('<script type="application/json" id="oc-share-answer">{"pick":"\\u003c/script>b"}</script>');
    expect(receivedPageShell(html, "secret", page, null).locked).not.toContain("oc-share-answer");
  });
});

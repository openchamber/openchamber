import { expect, test } from "nsh/test";

import { pluginPaneWebViewProps } from "../../src/ui/plugin-pane-host";

test("a guest's web view keeps no website data, runs scripts and navigates only to its own host", () => {
  expect(pluginPaneWebViewProps({ src: "http://127.0.0.1:3000/api/guest-files/grant/index.html" })).toEqual({
    src: "http://127.0.0.1:3000/api/guest-files/grant/index.html",
    html: undefined,
    allowNavigation: ["127.0.0.1"],
    incognito: true,
    javaScriptEnabled: true,
  });
  expect(pluginPaneWebViewProps({ src: "", srcDoc: "<!doctype html><p>relay</p>" })).toEqual({
    src: undefined,
    html: "<!doctype html><p>relay</p>",
    allowNavigation: [],
    incognito: true,
    javaScriptEnabled: true,
  });
  expect(pluginPaneWebViewProps({ src: "file:///etc/passwd" }).allowNavigation).toEqual([]);
});

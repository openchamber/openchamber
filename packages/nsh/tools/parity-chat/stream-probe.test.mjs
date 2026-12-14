import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

test("the probe subscribes to a direct array and shows completion once the replay is idle and its part settled", async () => {
  let root;
  let subscriber;
  let part;
  let replays = 0;
  const modules = {
    "nsh:rt": {
      element: () => ({ children: [] }),
      prop: (node, name, value) => { node[name] = value; },
      append: (node, child) => node.children.push(child),
      insert: (node, child) => node.children.push(child),
      component: (render, props) => render(props),
    },
    nsh: {
      cleanup: () => {},
      host: { params: { fixtures: "/fixture" } },
      mount: (render) => { root = render(); },
      signal(value) {
        return Object.assign(() => value, { set: (next) => { value = next; } });
      },
    },
    "nsh/desktop": { Window: (props) => props },
    "openchamber-native": {
      PartText: () => null,
      Transcript: {
        openFixture: () => {},
        subscribe(listener) {
          subscriber = listener;
          return () => {};
        },
        startStream: () => { replays += 1; },
        messages: () => [{ parts: [part] }],
      },
    },
  };
  globalThis.probeModules = modules;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (!Object.hasOwn(modules, specifier)) return next(specifier, context);
      const names = Object.keys(modules[specifier]);
      const body = names.map((name) => `export const ${name} = globalThis.probeModules[${JSON.stringify(specifier)}].${name};`).join("\n");
      return { url: `data:text/javascript,${encodeURIComponent(body)}`, shortCircuit: true };
    },
  });
  try {
    await import("./stream-probe.js");
  } finally {
    hooks.deregister();
  }

  assert.equal(root.id, "main");
  const [start, status] = root.children().children;
  const marker = status.children[0];
  const busy = (value) => subscriber([{ kind: "busy", busy: value }]);
  assert.equal(start.testID, "probe-start");
  assert.equal(marker(), "Ready");
  part = { id: "code", live: false };
  busy(true);
  busy(false);
  assert.equal(marker(), "Ready");

  start.onPress();
  start.onPress();
  assert.equal(replays, 1);
  busy(false);
  assert.equal(marker(), "Replaying");
  busy(true);
  part.live = true;
  busy(false);
  assert.equal(marker(), "Replaying");
  part.live = false;
  busy(false);
  assert.equal(marker(), "Replay complete");
});

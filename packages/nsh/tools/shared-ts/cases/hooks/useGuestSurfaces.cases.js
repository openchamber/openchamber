import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as guestSurfaces from "@/hooks/useGuestSurfaces";
import { useGuestsStore } from "@/lib/guests/store";

const render = (hook) => {
  let out;
  const Probe = () => {
    out = hook();
    return null;
  };
  try {
    renderToString(React.createElement(Probe));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  return out;
};

describe("useGuestSurfaces without guests", () => {
  test("exports", () => {
    expect(Object.keys(guestSurfaces).sort());
  });
  test("each hook on an empty catalog", () => {
    useGuestsStore.setState({ guests: [] });
    expect(render(() => guestSurfaces.useGuestSurfaces()));
    expect(render(() => guestSurfaces.useGuestPages()));
    expect(render(() => guestSurfaces.usePhoneGuestPanelModes()));
    expect(render(() => guestSurfaces.useGuestStatusSections()));
    expect(render(() => guestSurfaces.useGuestActions()));
    expect(render(() => guestSurfaces.useGuestActions(["/repo"])));
    expect(render(() => guestSurfaces.useGuestCommands(new Set(["help"]))));
    expect(render(() => guestSurfaces.useGuestAttachItems()));
  });
  test("tabs in scope", () => {
    expect(render(() => guestSurfaces.useGuestTabsInScope(undefined)));
    const panel = { tabs: [{ id: "t1", mode: "files" }, { id: "t2", mode: "plugin:missing" }], activeTabId: "t1" };
    const kept = render(() => guestSurfaces.useGuestTabsInScope(panel));
    expect(kept);
    expect(kept === panel);
  });
});

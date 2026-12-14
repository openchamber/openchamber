import { useLayoutEffect, useState } from "react";

import { HeaderPlaceMark } from "@/components/session/spaces/HeaderPlaceMark";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as uk } from "@/lib/i18n/messages/uk";
import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { useNodesStore } from "@/lib/locations/nodes-store";
import type { NodeMark } from "@/lib/locations/nodes-store";
import { spaceIdOfDirectory } from "@/lib/spaces/space-route";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";

import { headerPlaceMarkStates } from "../../../src/ui/header-place-mark.states";
import { Tagger } from "./tag";

const parts = {
  "oc-instance": "space",
  "oc-server": "machine",
  "oc-git-branch": "branch",
  "oc-alert": "gone",
};

function tagMarks(root: HTMLElement) {
  for (const { id } of headerPlaceMarkStates) {
    const row = root.querySelector(`[data-testid="${id}"]`);
    if (!row) continue;
    for (const mark of row.children) {
      const icon = mark.querySelector(":scope > svg");
      const href = icon?.querySelector("use")?.getAttribute("href");
      for (const [symbol, part] of Object.entries(parts)) {
        if (href !== `#${symbol}`) continue;
        mark.setAttribute("data-testid", `${id}-${part}`);
        icon?.setAttribute("data-testid", `${id}-${part}-icon`);
      }
    }
  }
}

function seedReference() {
  const previousNodes = useNodesStore.getState().nodes;
  const previousJourney = useSpacesStore.getState().journey;
  const previousMissing = useFolderPresenceStore.getState().missing;
  const { locale, dictionary } = useI18nStore.getState();
  const nodes = new Map<string, NodeMark>();
  const journey = new Map<string, SpaceEntry>();
  const missing = new Set<string>();
  for (const { props } of headerPlaceMarkStates) {
    const { directory, nodeId, nodeMark, spaceName, folderGone } = props;
    if (nodeId && nodeMark) {
      nodes.set(nodeId, {
        id: nodeId, name: nodeMark.name, serverId: null, state: "complete", conflicts: 0,
        reach: "online", route: "direct", slots: null, projects: [],
      });
    }
    const spaceId = spaceIdOfDirectory(directory);
    if (spaceId && spaceName != null) {
      journey.set(spaceId, {
        id: spaceId, name: spaceName, placeId: "docker", machine: null, projectDirectory: null, directory,
        projectFolder: { path: null, found: null }, state: "running", stoppedIdle: false, step: null,
        failure: null, network: null, grants: [], access: null, needsAccess: [], accessFailures: [], damage: null, setup: null,
      });
    }
    if (directory && folderGone) missing.add(directory);
  }
  useNodesStore.setState({ nodes });
  useSpacesStore.setState({ journey });
  useFolderPresenceStore.setState({ missing });
  useI18nStore.setState({ locale: "uk", dictionary: uk });

  const originalFetch = window.fetch;
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.href);
    if (url.pathname === "/api/fs/directory-stats") return Promise.resolve(Response.json({ results: [] }));
    return originalFetch.call(window, input, init);
  };
  return () => {
    window.fetch = originalFetch;
    useNodesStore.setState({ nodes: previousNodes });
    useSpacesStore.setState({ journey: previousJourney });
    useFolderPresenceStore.setState({ missing: previousMissing });
    useI18nStore.setState({ locale, dictionary });
  };
}

export function HeaderPlaceMarkFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const restore = seedReference();
    setReady(true);
    return restore;
  }, []);
  if (!ready) return null;

  return (
    <I18nProvider>
      <Tagger apply={tagMarks} />
      <div className="flex flex-col items-start gap-3 p-4 antialiased">
        {headerPlaceMarkStates.map(({ id, width, direction, props: { directory, branch, draft } }) => (
          <div key={id} dir={direction} data-testid={id} className="flex items-center gap-1.5 text-base leading-6 font-normal" style={{ width }}>
            <HeaderPlaceMark directory={directory} branch={branch} draft={draft} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

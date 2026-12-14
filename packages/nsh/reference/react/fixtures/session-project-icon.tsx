import { useLayoutEffect, useState } from "react";
import { SessionProjectIcon } from "@/components/layout/SessionProjectIcon";
import type { ProjectEntry } from "@/lib/api/types";
import { applyNodeMarks, parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { getRuntimeUrlResolver, setRuntimeUrlResolver } from "@/lib/runtime-url";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { iconCheckout, iconHome, iconMachineId, iconProjects, sessionProjectIconStates } from "../../../src/ui/session-project-icon.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const iconImage: ProjectEntry["iconImage"] = { mime: "image/png", updatedAt: 1, source: "custom" };
const projects: ProjectEntry[] = [
  { id: "alt", path: iconProjects.checkout, icon: "code" },
  { id: "notes", path: iconProjects.folder },
  { id: "studio", path: iconProjects.colored, icon: "palette", color: "keyword" },
  { id: "reference-logo", path: iconProjects.image, iconImage, iconBackground: "#547495" },
  { id: "reference-camera", path: iconProjects.failed, iconImage, icon: "camera", color: "#ac653d" },
];

function tagIcons(root: HTMLElement) {
  for (const { id } of sessionProjectIconStates) {
    const icon = root.querySelector(`[data-icon-state="${id}"] > :first-child`);
    icon?.setAttribute("data-testid", id);
    icon?.querySelector("img, svg")?.setAttribute("data-testid", `${id}-content`);
  }
}

export function SessionProjectIconFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { projects: previousProjects } = useProjectsStore.getState();
    const { homeDirectory } = useDirectoryStore.getState();
    const nodes = useNodesStore.getState();
    const resolver = getRuntimeUrlResolver();
    setRuntimeUrlResolver({
      ...resolver,
      api(path, query) {
        if (path === "/api/projects/reference-logo/icon") {
          return new URL("../../../../web/public/pwa-192.png", import.meta.url).href;
        }
        if (path === "/api/projects/reference-camera/icon") return "data:image/png;base64,AA==";
        return resolver.api(path, query);
      },
    });
    useDirectoryStore.setState({ homeDirectory: iconHome });
    useProjectsStore.setState({ projects });
    applyNodeMarks(parseNodeMarks([{
      id: iconMachineId, name: "island", state: "complete", reach: "online", route: "ssh",
      projects: [{
        directory: iconCheckout, path: "/home/me/app", name: "app",
        hubProjectDirectory: `${iconHome}/app-closed`, hubProjectDirectories: [iconProjects.checkout],
      }],
    }]));
    setReady(true);
    return () => {
      setRuntimeUrlResolver(resolver);
      useDirectoryStore.setState({ homeDirectory });
      useProjectsStore.setState({ projects: previousProjects });
      useNodesStore.setState(nodes, true);
    };
  }, []);

  if (!ready) return null;
  return (
    <LogoProviders>
      <div style={{ display: "flex", gap: 12, padding: 16 }}>
        {sessionProjectIconStates.map(({ id, directory }) => (
          <div key={id} data-icon-state={id} style={{ display: "flex" }}
            onErrorCapture={(event) => {
              if (event.target instanceof HTMLImageElement) event.currentTarget.dataset.imageFailed = "true";
            }}>
            <SessionProjectIcon directory={directory} />
          </div>
        ))}
      </div>
      <Tagger apply={tagIcons} />
    </LogoProviders>
  );
}

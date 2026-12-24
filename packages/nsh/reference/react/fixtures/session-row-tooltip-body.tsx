import { useLayoutEffect, useState } from "react";

import { SessionRowTooltipBody } from "@/components/session/sidebar/sessions/SessionRowTooltipBody";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import { useGitStore } from "@/stores/useGitStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import { sessionRowTooltipBodyStates } from "../../../src/ui/session-row-tooltip-body.states";
import { Tag, Tagger } from "./tag";

const PARTS = ["title", "updated"];

function tagParts(root: HTMLElement) {
  for (const { id, props } of sessionRowTooltipBodyStates) {
    const body = root.querySelector(`[data-testid="${id}"]`);
    if (!body) continue;
    body.firstElementChild?.querySelectorAll(":scope > span").forEach((span, index) => {
      const name = PARTS[index];
      if (name) span.setAttribute("data-testid", `${id}-${name}`);
    });
    const lines = [...body.querySelectorAll(":scope > div:not([data-guest-mark-line])")].slice(1);
    const names = [props.projectLabel ? "project" : null, props.branchLabel ? "branch" : null, props.branchPlace === "machine" && props.machineName ? "machine" : null].filter(Boolean);
    lines.forEach((line, index) => {
      const name = names[index];
      if (name) line.setAttribute("data-testid", `${id}-${name}`);
    });
    body.querySelector(":scope > p")?.setAttribute("data-testid", `${id}-recap`);

  }
}

export function SessionRowTooltipBodyFixture() {
  const [api] = useState(createWebAPIs);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { ensureStatus, ensureNestedRepos } = useGitStore.getState();
    useGitStore.setState({ ensureStatus: async () => {}, ensureNestedRepos: async () => {} });
    setReady(true);
    return () => useGitStore.setState({ ensureStatus, ensureNestedRepos });
  }, []);
  if (!ready) return null;
  return (
    <RuntimeAPIContext.Provider value={api}><I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sessionRowTooltipBodyStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <SessionRowTooltipBody {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider></RuntimeAPIContext.Provider>
  );
}

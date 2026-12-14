import { useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";
import { OpenCode } from "@opencode/client";

import { HeaderContextUsage } from "@/components/layout/HeaderContextUsage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import type { Message, Session } from "@/lib/opencode/model";
import { useDirectoryStore as useAppDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider, useDirectoryStore } from "@/sync/sync-context";

import {
  HEADER_BUTTON_CLASS_REACT,
  HEADER_CONTEXT_COST,
  HEADER_CONTEXT_DIRECTORY,
  HEADER_CONTEXT_SESSION,
  HEADER_CONTEXT_TOKENS,
  headerContextUsageStates,
} from "../../../src/ui/header-context-usage.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://header.test", fetch: () => new Promise<Response>(() => undefined) });

const session: Session = {
  id: HEADER_CONTEXT_SESSION,
  projectID: "prj",
  directory: HEADER_CONTEXT_DIRECTORY,
  title: "Header context",
  cost: HEADER_CONTEXT_COST,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 },
};

const message: Message = {
  id: "msg_header_context",
  sessionID: HEADER_CONTEXT_SESSION,
  role: "assistant",
  time: { created: 10 },
  agent: "build",
  providerID: "anthropic",
  modelID: "claude",
  tokens: { input: HEADER_CONTEXT_TOKENS, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
};

function Seed({ children }: { children: ReactNode }) {
  const store = useDirectoryStore(HEADER_CONTEXT_DIRECTORY, { bootstrap: false });
  const [seeded, setSeeded] = useState(false);
  useLayoutEffect(() => {
    store.setState({ session: [session], message: { [HEADER_CONTEXT_SESSION]: [message] }, part: {} });
    setSeeded(true);
  }, [store]);
  return seeded ? <>{children}</> : null;
}

const tagAll = (fixture: HTMLElement) => {
  for (const { id } of headerContextUsageStates) {
    const button = fixture.querySelector(`[data-testid="${id}-frame"] button`);
    button?.setAttribute("data-testid", id);
    button?.querySelector("span")?.setAttribute("data-testid", `${id}-value`);
  }
};

export function HeaderContextUsageFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useAppDirectoryStore.setState({ currentDirectory: HEADER_CONTEXT_DIRECTORY });
    useSessionUIStore.setState({ currentSessionId: HEADER_CONTEXT_SESSION, currentSessionDirectory: HEADER_CONTEXT_DIRECTORY });
    useUIStore.setState({ workStatusPanelVisible: false, workStatusHiddenSections: [] });
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <SyncProvider sdk={sdk} directory={HEADER_CONTEXT_DIRECTORY}>
      <I18nProvider>
        <TooltipProvider>
          <Seed>
            <Tagger apply={tagAll} />
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {headerContextUsageStates.map(({ id, width, direction }) => (
                <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, display: "flex" }}>
                  <HeaderContextUsage buttonClassName={HEADER_BUTTON_CLASS_REACT} />
                </div>
              ))}
            </div>
          </Seed>
        </TooltipProvider>
      </I18nProvider>
    </SyncProvider>
  );
}

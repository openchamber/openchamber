import { useState } from "react";

import { ManagedSshCredentials } from "@/components/sections/openchamber/ManagedSshCredentials";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { GitManagedSshIntent, GitManagedSshResult } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { createWebAPIs } from "../../../../web/src/api/index";

import { managedSshCredentialsStates, managedSshReplyAt, type ManagedSshCredentialsState, type ManagedSshReplies, type ManagedSshReply } from "../../../src/ui/managed-ssh-credentials.states";
import { Tag, Tagger } from "./tag";

const answer = (reply: ManagedSshReply | undefined): Promise<GitManagedSshResult> => {
  if (reply === undefined || reply === "pending") return new Promise<GitManagedSshResult>(() => {});
  if (reply === "fail") return Promise.reject(new Error("offline"));
  return Promise.resolve(reply);
};

const replier = (replies: ManagedSshReplies) => {
  const calls = { inventory: 0, discover: 0, import: 0 };
  return (intent: GitManagedSshIntent) => answer(managedSshReplyAt(replies[intent.operation], calls[intent.operation]++));
};

function apisFor(state: ManagedSshCredentialsState) {
  const web = createWebAPIs();
  const replies = state.replies;
  return {
    ...web,
    git: {
      ...web.git,
      managedSshCredentials: replies ? replier(replies) : undefined,
    },
  };
}

const tagParts = (root: HTMLElement) => {
  for (const { id } of managedSshCredentialsStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    const children = [...unit.children];
    tag(children[0], "passphrase-field");
    tag(unit.querySelector('[data-slot="input"]'), "passphrase");
    const row = children[1];
    tag(row?.querySelector('[data-slot="select-trigger"]'), "picker");
    const rowButtons = [...(row?.querySelectorAll(":scope > button") ?? [])];
    if (rowButtons.length === 2) tag(rowButtons[0], "load");
    tag(rowButtons.at(-1), "discover");
    const candidates = children.length === 4 ? children[2] : undefined;
    tag(candidates, "candidates");
    [...(candidates?.children ?? [])].forEach((candidate, index) => {
      tag(candidate, `candidate-${index}`);
      if (candidate.tagName !== "DIV") return;
      const [label, fingerprint] = candidate.querySelectorAll(":scope > p");
      tag(label, `candidate-${index}-label`);
      tag(fingerprint, `candidate-${index}-fingerprint`);
      tag(candidate.querySelector('[role="button"][aria-pressed]'), `candidate-${index}-confirm`);
      tag(candidate.querySelector(":scope > button"), `candidate-${index}-import`);
    });
    tag(children.at(-1), "status");
  }
};

function StateFixture({ state }: { state: ManagedSshCredentialsState }) {
  const [apis] = useState(() => apisFor(state));
  const [value, onChange] = useState(state.selection);
  return (
    <RuntimeAPIContext.Provider value={apis}>
      <ManagedSshCredentials selection={{ value, onChange }} {...state.props} />
    </RuntimeAPIContext.Provider>
  );
}

export function ManagedSshCredentialsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {managedSshCredentialsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex" }}>
              <Tag id={state.id}>
                <StateFixture state={state} />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}

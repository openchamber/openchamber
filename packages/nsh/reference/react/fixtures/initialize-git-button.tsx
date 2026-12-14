import { useLayoutEffect, useRef, useState } from "react";

import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { InitializeGitButton } from "@/components/views/git/InitializeGitButton";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/pt-BR";
import { OpencodeApiError, opencodeClient } from "@/lib/opencode/client";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGitStore } from "@/stores/useGitStore";

import { createWebAPIs } from "../../../../web/src/api";
import {
  INITIALIZE_GIT_ERROR_TOAST,
  INITIALIZE_GIT_FAILURE_DETAIL,
  INITIALIZE_GIT_FIXTURE_LOCALE,
  INITIALIZE_GIT_HOME,
  initializeGitButtonStates,
  type InitializeGitButtonState,
} from "../../../src/ui/initialize-git-button.states";
import { Tag, Tagger } from "./tag";

function Frame({ state: { id, width, direction, props }, detected }: { state: InitializeGitButtonState; detected: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (props.busy) frame.current?.querySelector("button")?.click();
  }, [props.busy]);
  return (
    <div
      ref={frame}
      dir={direction}
      data-testid={`${id}-frame`}
      style={{ width, display: "flex", flexDirection: "column", alignItems: "flex-start" }}
    >
      {detected ? null : (
        <Tag id={id}>
          <InitializeGitButton directory={props.directory} />
        </Tag>
      )}
    </div>
  );
}

function tagToast(root: HTMLElement) {
  const item = root.querySelector("[data-sonner-toast]");
  if (!item) return;
  item.setAttribute("data-testid", INITIALIZE_GIT_ERROR_TOAST);
  for (const [part, selector] of [
    ["icon", "[data-icon]"],
    ["title", "[data-title]"],
    ["description", "[data-description]"],
    ["action", "[data-button]:not([data-cancel])"],
    ["close", "[data-close-button]"],
  ]) {
    item.querySelector(selector)?.setAttribute("data-testid", `${INITIALIZE_GIT_ERROR_TOAST}-${part}`);
  }
}

export function InitializeGitButtonFixture() {
  const [ready, setReady] = useState(false);
  const [detected, setDetected] = useState<string | null>(null);
  const [apis] = useState(createWebAPIs);
  useLayoutEffect(() => {
    const initializeGit = opencodeClient.initializeGit;
    const { recheckRepository } = useGitStore.getState();
    const { homeDirectory } = useDirectoryStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    const resultFor = (directory: string) => initializeGitButtonStates.find(({ props }) => props.directory === directory)?.result;
    opencodeClient.initializeGit = async (directory) => {
      const result = resultFor(directory);
      if (result === "missing-route") throw new OpencodeApiError("vcs.init", "Not found", { status: 404 });
      if (result === "failed") {
        throw new OpencodeApiError("vcs.init", INITIALIZE_GIT_FAILURE_DETAIL, { status: 404, tag: "LocationNotFoundError" });
      }
      if (result === undefined) await new Promise<never>(() => {});
    };
    useGitStore.setState({
      recheckRepository: async (directory) => {
        if (resultFor(directory) !== "success") return false;
        setDetected(directory);
        return true;
      },
    });
    useDirectoryStore.setState({ homeDirectory: INITIALIZE_GIT_HOME });
    useI18nStore.setState({ locale: INITIALIZE_GIT_FIXTURE_LOCALE, dictionary: dict });
    setReady(true);
    return () => {
      opencodeClient.initializeGit = initializeGit;
      useGitStore.setState({ recheckRepository });
      useDirectoryStore.setState({ homeDirectory });
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <RuntimeAPIContext.Provider value={apis}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {initializeGitButtonStates.map((state) => <Frame key={state.id} state={state} detected={state.props.directory === detected} />)}
        </div>
        <Toaster />
        <Tagger apply={tagToast} />
      </RuntimeAPIContext.Provider>
    </I18nProvider>
  );
}

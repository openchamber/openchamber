import { useEffect, useLayoutEffect, useState } from "react";

import { GitIdentityEditorDialog } from "@/components/sections/git-identities/GitIdentityEditorDialog";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useGitIdentitiesStore } from "@/stores/useGitIdentitiesStore";
import { createWebAPIs } from "../../../../web/src/api/index";

import { gitGlobalIdentity, gitIdentityEditorDialogStates, gitIdentityProfiles } from "../../../src/ui/git-identity-editor-dialog.states";
import type { GitIdentityEditorDialogState } from "../../../src/ui/git-identity-editor-dialog.states";
import { Tagger } from "./tag";

useGitIdentitiesStore.setState({
  profiles: gitIdentityProfiles,
  globalIdentity: gitGlobalIdentity,
  updateProfile: async (id, update) => {
    useGitIdentitiesStore.setState(({ profiles }) => ({
      profiles: profiles.map((profile) => profile.id === id ? { ...profile, ...update, id } : profile),
    }));
    return true;
  },
  createProfile: async (profile) => {
    useGitIdentitiesStore.setState(({ profiles }) => ({ profiles: [...profiles, { ...profile, id: "fixture-created" }] }));
    return true;
  },
  deleteProfile: async (id) => {
    useGitIdentitiesStore.setState(({ profiles }) => ({ profiles: profiles.filter((profile) => profile.id !== id) }));
    return true;
  },
});

const pending = () => new Promise<never>(() => {});

function EditorFrame({ state }: { state: GitIdentityEditorDialogState }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const replaceAccount = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.code !== "KeyY") return;
      event.preventDefault();
      useGitIdentitiesStore.setState(({ profiles }) => ({
        profiles: profiles.map((profile) => profile.id === state.profileId && profile.account
          ? { ...profile, account: { ...profile.account, accountId: "bob" } }
          : profile),
      }));
    };
    window.addEventListener("keydown", replaceAccount);
    return () => window.removeEventListener("keydown", replaceAccount);
  }, [open, state.profileId]);
  return (
    <>
      <Button data-testid={`${state.id}-trigger`} size="sm" variant="outline" onClick={() => setOpen(true)}>
        {t("settings.gitIdentities.editor.title.editIdentity")}
      </Button>
      <GitIdentityEditorDialog open={open} onOpenChange={setOpen} profileId={state.profileId} />
    </>
  );
}

const buttonByText = (scope: ParentNode, text: string) =>
  [...scope.querySelectorAll("button")].find((button) => button.textContent?.trim() === text);

const tagAll = (root: HTMLElement) => {
  const dialogs = [...root.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
  for (const dialog of dialogs) {
    const owner = dialog.getAttribute("data-owner");
    if (!owner) continue;
    const set = (element: Element | null | undefined, testID: string) => element?.setAttribute("data-testid", testID);
    const isDelete = dialog.querySelector("h2")?.textContent === "Delete profile";
    if (isDelete) {
      set(dialog, `${owner}-delete-dialog`);
      set(buttonByText(dialog, "Cancel"), `${owner}-delete-cancel`);
      set(buttonByText(dialog, "Delete"), `${owner}-delete-confirm`);
      continue;
    }
    set(dialog, `${owner}-dialog`);
    set(dialog.querySelector("h2"), `${owner}-title`);
    set(dialog.querySelector("h2 + p"), `${owner}-description`);
    const input = (label: string) => dialog.querySelector(`input[aria-label="${label}"]`);
    set(input("Profile name"), `${owner}-name`);
    set(input("User name"), `${owner}-user-name`);
    set(input("Email address"), `${owner}-email`);
    set(input("Signing key"), `${owner}-signing-key`);
    set(dialog.querySelector('[role="checkbox"][aria-label="Sign commits"]'), `${owner}-sign`);
    set(dialog.querySelector('[aria-label="Icon and color"]'), `${owner}-appearance`);
    set(buttonByText(dialog, "Delete"), `${owner}-delete`);
    set(buttonByText(dialog, "Cancel") ?? buttonByText(dialog, "Close"), `${owner}-cancel`);
    set(buttonByText(dialog, "Save") ?? buttonByText(dialog, "Create"), `${owner}-save`);
  }
};

function AdoptDialogs() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const adopt = () => {
      for (const child of [...document.body.children]) {
        if (child === fixture || !child.querySelector('[role="dialog"], [role="alertdialog"]')) continue;
        for (const dialog of child.querySelectorAll('[role="dialog"], [role="alertdialog"]')) {
          if (!dialog.hasAttribute("data-owner")) dialog.setAttribute("data-owner", fixture.dataset.lastTrigger ?? "");
        }
        fixture.append(child);
      }
    };
    adopt();
    const observer = new MutationObserver(adopt);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function GitIdentityEditorDialogFixture() {
  const [api] = useState(() => {
    const web = createWebAPIs();
    return { ...web, sourceControl: { ...web.sourceControl, authInstances: pending, authStatus: pending } };
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <div
            style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}
            onClickCapture={(event) => {
              const trigger = event.target instanceof Element ? event.target.closest("[data-testid$='-trigger']") : null;
              const fixture = document.getElementById("fixture");
              if (trigger && fixture) fixture.dataset.lastTrigger = trigger.getAttribute("data-testid")?.replace(/-trigger$/, "");
            }}
          >
            {gitIdentityEditorDialogStates.map((state) => (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                <EditorFrame state={state} />
              </div>
            ))}
            <AdoptDialogs />
            <Tagger apply={tagAll} />
          </div>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}

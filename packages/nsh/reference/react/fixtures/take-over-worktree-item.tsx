import { useLayoutEffect, useRef, useState } from "react";
import type { MouseEventHandler, ReactNode } from "react";

import { TakeOverWorktreeItem } from "@/components/session/sidebar/works/TakeOverWorktreeItem";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";
import { useI18nStore } from "@/lib/i18n/store";
import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { fixtureLocale, takeOverWorktreeItemStates, triggerID, triggerKey } from "../../../src/ui/take-over-worktree-item.states";
import { PortalsInFixture } from "./portals";

function MenuFixture() {
  const { t } = useI18n();
  const trigger = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(true);
  useLayoutEffect(() => {
    const element = trigger.current;
    if (!element) return;
    element.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    setAnchor(element);
  }, []);
  return (
    <div data-slot="dialog-content" style={{ width: 400, height: 360, padding: 16 }}>
      <PortalsInFixture />
      <DropdownMenu open={open && anchor !== null} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} data-testid={triggerID} variant="ghost" size="sm">{t(triggerKey)}</Button>
        </DropdownMenuTrigger>
        {anchor ? (
          <DropdownMenuContent anchor={anchor} align="start" sideOffset={4}>
            {takeOverWorktreeItemStates.map(({ id, path, width, direction, iconClassName, disabled }) => {
              function Item(props: { className?: string; onClick?: MouseEventHandler; children?: ReactNode }) {
                return <DropdownMenuItem {...props} data-testid={id} disabled={disabled} />;
              }
              return (
                <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                  <TakeOverWorktreeItem path={path} Item={Item} iconClassName={iconClassName} />
                </div>
              );
            })}
          </DropdownMenuContent>
        ) : null}
      </DropdownMenu>
      <Toaster position="bottom-right" />
    </div>
  );
}

export function TakeOverWorktreeItemFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { activeSessions } = useGlobalSessionsStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    const originalGetSession = opencodeClient.getSession;
    const sessions = takeOverWorktreeItemStates.flatMap((state) => state.sessions);
    const byId = new Map(sessions.map((session) => [session.id, session]));
    const failingId = takeOverWorktreeItemStates.find((state) => state.failed)?.sessions[0]?.id;
    opencodeClient.getSession = async (id) => {
      const record = byId.get(id);
      if (!record || id === failingId) throw new Error(`Fixture read failed: ${id}`);
      return { ...record, metadata: undefined };
    };
    useGlobalSessionsStore.setState({ activeSessions: sessions });
    useI18nStore.setState({ locale: fixtureLocale, dictionary: dict });
    setReady(true);
    return () => {
      opencodeClient.getSession = originalGetSession;
      useGlobalSessionsStore.setState({ activeSessions });
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);
  return ready ? <I18nProvider><MenuFixture /></I18nProvider> : null;
}

import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { PreviewDomainField } from "@/components/sections/machines/PreviewDomainField";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { invalidateSettingsCache } from "@/lib/persistence";

import {
  failingDomain, invalidDomain, previewDomainFieldStates, previewDomainLocale, retryDomain, savingDomain,
  type PreviewDomainFieldState,
} from "../../../src/ui/preview-domain-field.states";
import { Tagger } from "./tag";

const pending = () => new Promise<Response>(() => {});

function enterDraft(input: HTMLInputElement, value: string) {
  input.focus({ preventScroll: true });
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  input.blur();
}

function tag(root: HTMLElement) {
  for (const { id } of previewDomainFieldStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const input = frame?.querySelector("input");
    const statuses = frame?.querySelectorAll('[role="status"]');
    input?.setAttribute("data-testid", id);
    if (input?.getAttribute("aria-invalid") === "true") {
      statuses?.[0]?.setAttribute("data-testid", `${id}-invalid`);
      statuses?.[1]?.setAttribute("data-testid", `${id}-failed`);
    } else {
      statuses?.[0]?.setAttribute("data-testid", `${id}-failed`);
    }
  }
}

type SettingsRead = { current: () => Promise<Response> };

function PreviewDomainRow({ state, read, advance, tagged }: {
  state: PreviewDomainFieldState;
  read: SettingsRead;
  advance: () => void;
  tagged: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const { id, width, direction, phase, storedValue } = state;

  useLayoutEffect(() => {
    const row = frame.current;
    const input = row?.querySelector("input");
    if (!row || !input) return;
    invalidateSettingsCache();

    read.current = () => {
      if (phase === "load-failed") return Promise.resolve(new Response(null, { status: 503 }));
      if (storedValue !== undefined) return Promise.resolve(Response.json({ machinePreviewDomain: storedValue }));
      queueMicrotask(advance);
      return pending();
    };

    let edits = 0;
    const finish = () => {
      observer.disconnect();
      advance();
    };
    const observer = new MutationObserver(() => {
      const statuses = row.querySelectorAll('[role="status"]').length;
      if (phase === "load-failed") {
        if (statuses === 1) finish();
        return;
      }
      if (storedValue === undefined) return;
      if (input.disabled) {
        if ((phase === "saving" && edits === 1) || (phase === "retrying" && edits === 2)) finish();
        return;
      }
      if (edits === 0) {
        if (!phase) {
          finish();
          return;
        }
        edits++;
        enterDraft(input, phase === "invalid" ? invalidDomain : phase === "saving" ? savingDomain : failingDomain);
        return;
      }
      if (edits === 1 && statuses === 1 && (phase === "save-failed-invalid" || phase === "retrying")) {
        edits++;
        enterDraft(input, phase === "retrying" ? retryDomain : invalidDomain);
        return;
      }
      if (
        (phase === "invalid" && statuses === 1) ||
        (phase === "save-failed" && statuses === 1) ||
        (phase === "save-failed-invalid" && statuses === 2)
      ) finish();
    });
    observer.observe(row, { subtree: true, childList: true, attributes: true });
    return () => observer.disconnect();
  }, [advance, phase, read, storedValue]);

  return (
    <div ref={frame} data-testid={tagged ? `${id}-frame` : undefined} dir={direction} style={{ width }}>
      <PreviewDomainField />
    </div>
  );
}

export function PreviewDomainFieldFixture() {
  const [count, setCount] = useState(0);
  const read = useRef(pending);
  const advance = useRef(() => setCount((current) => current + 1)).current;

  useLayoutEffect(() => {
    const original = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname !== "/api/config/settings") return original(input, init);
      if (init?.method !== "PUT") return read.current();
      const changes = JSON.parse(String(init.body));
      const draft = changes.machinePreviewDomain;
      if (draft === savingDomain || draft === retryDomain) return pending();
      if (draft === failingDomain) return Promise.resolve(new Response(null, { status: 503 }));
      return Promise.resolve(Response.json(changes));
    };
    let active = true;
    void useI18nStore.getState().setLocale(previewDomainLocale).then((loaded) => {
      if (active && loaded) advance();
    });
    return () => {
      active = false;
      window.fetch = original;
      invalidateSettingsCache();
    };
  }, [advance]);

  const ready = count > previewDomainFieldStates.length;
  return (
    <I18nProvider>
      {ready && <Tagger apply={tag} />}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
        {previewDomainFieldStates.slice(0, count).map((state) => (
          <PreviewDomainRow key={state.id} state={state} advance={advance} read={read} tagged={ready} />
        ))}
      </div>
    </I18nProvider>
  );
}

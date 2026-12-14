import { useLayoutEffect, useState } from "react";
import type { MouseEvent } from "react";

import { ProviderLogoImageControl } from "@/components/sections/providers/ProviderLogoImageControl";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";

import {
  providerLogoFixtureImage,
  providerLogoImageControlStates,
} from "../../../src/ui/provider-logo-image-control.states";
import type { ProviderLogoImageControlState } from "../../../src/ui/provider-logo-image-control.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of providerLogoImageControlStates) {
    const row = root.querySelector(`[data-testid="${id}-frame"] > div`);
    row?.setAttribute("data-testid", id);
    row?.querySelector(":scope > span")?.setAttribute("data-testid", `${id}-preview`);
    const [upload, remove] = row?.querySelectorAll(":scope > button") ?? [];
    upload?.setAttribute("data-testid", `${id}-upload`);
    remove?.setAttribute("data-testid", `${id}-remove`);
  }
}

function chooseFixtureFile(event: MouseEvent) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== "file") return;
  event.preventDefault();
  const bytes = Uint8Array.from(atob(providerLogoFixtureImage.split(",")[1]), (char) => char.charCodeAt(0));
  const files = new DataTransfer();
  files.items.add(new File([bytes], "logo.png", { type: "image/png" }));
  input.files = files.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function FixtureRow({ state }: { state: ProviderLogoImageControlState }) {
  const { id, width, direction, props } = state;
  const [preview, setPreview] = useState(props.preview);
  const [exists, setExists] = useState(props.exists);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }} onClickCapture={chooseFixtureFile}>
      <ProviderLogoImageControl
        preview={preview ? <img data-testid={`${id}-image`} src={providerLogoFixtureImage} alt="" className="size-5 object-contain" /> : null}
        exists={exists}
        busy={props.busy}
        onPick={() => { setPreview(true); setExists(true); }}
        onRemove={() => { setPreview(false); setExists(false); }}
      />
    </div>
  );
}

export function ProviderLogoImageControlFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: "uk", dictionary: dict });
  }, []);
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {providerLogoImageControlStates.map((state) => <FixtureRow key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}

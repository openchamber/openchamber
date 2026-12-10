import { StatusImage } from "@/components/ui/status-image";
import { I18nProvider } from "@/lib/i18n";

import { statusImageStates } from "../../../src/ui/status-image.states";
import { Tagger } from "./tag";

const tag = (root: HTMLElement) => {
  root.querySelectorAll<HTMLElement>("[data-state-id]").forEach((cell) => {
    const id = cell.dataset.stateId;
    const frame = cell.firstElementChild;
    const set = (el: Element | null | undefined, name: string) => {
      if (el && el.getAttribute("data-testid") !== name) el.setAttribute("data-testid", name);
    };
    set(frame, `${id}`);
    set(frame?.querySelector("img"), `${id}-img`);
    set(frame?.querySelector('[role="img"]'), `${id}-failed`);
    set(frame?.querySelector("button"), `${id}-retry`);
  });
};

export function StatusImageFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 16, padding: 16 }}>
        {statusImageStates.map((state) => (
          <div key={state.id} data-state-id={state.id} style={{ display: "contents" }}>
            <StatusImage src={state.src} alt="Screenshot" variant={state.variant} className={state.class} imgClassName="size-full object-cover" />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

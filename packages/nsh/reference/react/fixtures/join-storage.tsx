import { EnrolmentCodePanel, JoinStorage } from "@/components/sections/account/storage/JoinStorage";
import { I18nProvider } from "@/lib/i18n";

import { joinStorageJoinStorageStates, joinStorageStates } from "../../../src/ui/join-storage.states";
import { Tagger } from "./tag";

const tag = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const tagPanel = (root: Element, id: string) => {
  const [body, footer] = [...root.children];
  if (!body) return;
  const match = body.querySelector("[aria-live]");
  if (match) {
    const [title, description, code, seen] = [...body.children];
    tag(title, `${id}-title`);
    tag(description, `${id}-description`);
    tag(code, `${id}-match`);
    tag(seen, `${id}-match-seen`);
  } else {
    const [heading, ...rest] = [...body.children];
    tag(heading?.children[0], `${id}-title`);
    tag(heading?.children[1], `${id}-description`);
    for (const element of rest) {
      if (element.tagName === "IMG") tag(element, `${id}-qr`);
      else if (element.tagName === "P") tag(element, `${id}-check`);
      else if (element.tagName === "CODE") tag(element, `${id}-code`);
      else if (element.tagName === "BUTTON") tag(element, `${id}-show-typed`);
    }
  }
  tag(footer?.children[0], `${id}-waiting`);
  tag(footer?.children[1], `${id}-cancel`);
};

const tagJoin = (root: Element, id: string, canScan: boolean) => {
  const children = [...root.children];
  tag(children[0], `${id}-description`);
  const buttons = [...(children[1]?.children ?? [])];
  tag(buttons[0], `${id}-with-code`);
  if (canScan) tag(buttons[1], `${id}-scan`);
  tag(buttons[canScan ? 2 : 1], `${id}-with-kit`);
  const form = children.find((element) => element.tagName === "FORM");
  if (form) {
    tag(form.querySelector("label"), `${id}-kit-label`);
    tag(form.querySelector("input"), `${id}-kit`);
    tag(form.querySelector("button"), `${id}-restore`);
  }
  tag(children[children.length - 1], `${id}-ended`);
};

const tagAll = (fixture: HTMLElement) => {
  for (const { id } of joinStorageStates) {
    const root = fixture.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    tag(root, id);
    tagPanel(root, id);
  }
  for (const { id, props } of joinStorageJoinStorageStates) {
    const root = fixture.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    tag(root, id);
    tagJoin(root, id, props.canScan);
  }
};

export function EnrolmentCodePanelFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagAll} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {joinStorageStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <EnrolmentCodePanel {...props} onCancel={() => undefined} onMatchSeen={() => undefined} />
          </div>
        ))}
        {joinStorageJoinStorageStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <JoinStorage {...props} onStartEnrolment={() => undefined} onScan={() => undefined} onRestore={() => Promise.resolve(false)} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

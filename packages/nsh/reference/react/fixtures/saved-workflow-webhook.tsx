import { SavedWorkflowWebhook, WebhookTriggerLine, WebhookWarning } from "@/components/chat/workflows/SavedWorkflowWebhook";
import { I18nProvider } from "@/lib/i18n";

import {
  savedWorkflowWebhookStates,
  webhookTriggerLineStates,
  webhookWarningStates,
} from "../../../src/ui/saved-workflow-webhook.states";
import { Tagger } from "./tag";

const set = (element: Element | null | undefined, testID: string) => element?.setAttribute("data-testid", testID);

const tagLine = (root: Element, id: string) => {
  set(root, id);
  set(root.querySelector(":scope > span[title], :scope > span.min-w-0"), `${id}-text`);
  if (root.querySelectorAll(":scope > span").length > 2) set(root.lastElementChild, `${id}-read-only`);
};

const tagWebhook = (root: Element, id: string, relayUrl: string | null, directPath: string) => {
  set(root, id);
  if (root.tagName !== "DIV") return;
  const fieldOf = (code: Element | null) => code?.parentElement?.parentElement ?? null;
  const codes = [...root.querySelectorAll("code")];
  const relay = relayUrl ? codes.find((code) => code.getAttribute("title") === relayUrl) ?? null : null;
  const direct = codes.find((code) => code.getAttribute("title") === directPath) ?? null;
  if (relay) {
    set(fieldOf(relay), `${id}-address`);
    set(fieldOf(relay)?.querySelector("button"), `${id}-address-copy`);
  }
  set(fieldOf(direct), `${id}-direct`);
  set(fieldOf(direct)?.querySelector("button"), `${id}-direct-copy`);
  const spans = [...root.querySelectorAll(":scope > span")];
  set(spans[0], `${id}-hint`);
  set(root.querySelector(':scope > span[style*="status-error"]'), `${id}-relay-error`);
  const input = root.querySelector("input");
  if (input) {
    const field = fieldOf(input);
    set(field?.parentElement, `${id}-secret`);
    set(input, `${id}-secret-input`);
    set(field?.querySelector("button"), `${id}-secret-save`);
    set(field?.parentElement?.lastElementChild, `${id}-secret-hint`);
  } else {
    const secret = codes.find((code) => code !== relay && code !== direct);
    if (secret) {
      const field = fieldOf(secret);
      set(field, `${id}-secret`);
      set(secret, `${id}-secret-value`);
      const buttons = [...(field?.querySelectorAll("button") ?? [])];
      set(buttons[0], `${id}-secret-toggle`);
      set(buttons[1], `${id}-secret-copy`);
      set(buttons[2], `${id}-secret-replace`);
    }
  }
  const actions = [...root.querySelectorAll(":scope > .flex-wrap > button")];
  if (actions.length === 2) set(actions[0], `${id}-github`);
  set(actions[actions.length - 1], `${id}-rotate`);
  const log = root.lastElementChild;
  set(log, `${id}-log`);
  set(log?.querySelector(":scope > button"), `${id}-log-toggle`);
  set(log?.querySelector("ul"), `${id}-log-list`);
  log?.querySelectorAll("li").forEach((entry, index) => {
    set(entry, `${id}-log-entry-${index}`);
    set(entry.children[1], `${id}-log-entry-${index}-outcome`);
  });
};

const tagAll = (root: HTMLElement) => {
  const frameChild = (id: string) => root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild ?? null;
  for (const { id } of [...webhookTriggerLineStates, ...webhookWarningStates]) {
    const element = frameChild(id);
    if (element) tagLine(element, id);
  }
  for (const { id, webhook } of savedWorkflowWebhookStates) {
    const element = frameChild(id);
    if (element) tagWebhook(element, id, webhook?.relayUrl ?? null, webhook?.directPath ?? "");
  }
};

export function SavedWorkflowWebhookFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {webhookTriggerLineStates.map(({ id, width, direction, trigger }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <WebhookTriggerLine trigger={trigger} />
          </div>
        ))}
        {webhookWarningStates.map(({ id, width, direction, trigger }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <WebhookWarning trigger={trigger} />
          </div>
        ))}
        {savedWorkflowWebhookStates.map(({ id, width, direction, name, trigger, webhook }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <SavedWorkflowWebhook directory="/work/openchamber" name={name} trigger={trigger} webhook={webhook} />
          </div>
        ))}
        <Tagger apply={tagAll} />
      </div>
    </I18nProvider>
  );
}

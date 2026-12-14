import { AccountSignIn } from "@/components/auth/AccountSignIn";
import { I18nProvider } from "@/lib/i18n";

import { accountSignInStates } from "../../../src/ui/account-sign-in.states";
import { Tag, Tagger } from "./tag";

const tagAll = (root: HTMLElement) => {
  for (const state of accountSignInStates) {
    const panel = root.querySelector(`[data-testid="${state.id}"]`);
    if (!panel) continue;
    const button = panel.querySelector("button");
    if (button && !button.getAttribute("data-testid")) button.setAttribute("data-testid", `${state.id}-sign-in`);
    const alert = panel.querySelector('[role="alert"]');
    if (alert && !alert.getAttribute("data-testid")) alert.setAttribute("data-testid", `${state.id}-message`);
  }
};

export function AccountSignInFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {accountSignInStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <Tag id={state.id}>
              <AccountSignIn reported={state.reported} tunnel={state.tunnel} />
            </Tag>
          </div>
        ))}
        <Tagger apply={tagAll} />
      </div>
    </I18nProvider>
  );
}

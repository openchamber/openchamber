import { MobileCommentComposer } from "@/components/chat/composer/comment/MobileCommentComposer";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider } from "@/lib/i18n";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useUIStore } from "@/stores/useUIStore";

import { mobileCommentComposerStates } from "../../../src/ui/mobile-comment-composer.states";
import { Tagger } from "./tag";

const noop = () => {};
const handlers = {
  onTextChange: noop,
  onCancel: noop,
  onAttach: noop,
  onDictationInsert: noop,
  onDictationInsertAndSend: noop,
  onEditorFocus: noop,
  onEditorBlur: noop,
  onDictationActiveChange: noop,
};

const isDark = () => document.documentElement.classList.contains("dark") || window.matchMedia("(prefers-color-scheme: dark)").matches;

function tag(root: HTMLElement) {
  for (const { id } of mobileCommentComposerStates) {
    const composer = root.querySelector(`[data-testid="${id}-frame"] [data-mobile-comment-composer]`);
    if (!composer) continue;
    composer.setAttribute("data-testid", id);
    const [header, body] = [composer.children[0], composer.children[1]];
    header?.querySelector(":scope > span")?.setAttribute("data-testid", `${id}-quote`);
    header?.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-close`);
    const buttons = body?.querySelectorAll(":scope > button");
    buttons?.[buttons.length - 1]?.setAttribute("data-testid", `${id}-primary`);
    body?.querySelector('[data-testid="mobile-comment-input"]')?.setAttribute("data-testid", `${id}-input`);
  }
}

let prepared = false;

export function MobileCommentComposerFixture() {
  if (!prepared) {
    prepared = true;
    useUIStore.setState({ isMobile: true });
  }
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {mobileCommentComposerStates.map(({ id, width, direction, draft }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <MobileCommentComposer draft={draft} theme={getDefaultTheme(isDark())} handlers={handlers} />
            </div>
          ))}
        </div>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}

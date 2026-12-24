import { useLayoutEffect } from "react";

const PHONE_WIDTH = "(max-width: 1024px)";

function applyPhoneRules(rules: CSSRuleList) {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule && rule.conditionText === PHONE_WIDTH) rule.media.mediaText = "all";
    if (rule instanceof CSSGroupingRule) applyPhoneRules(rule.cssRules);
  }
}

export function usePhoneStyles() {
  useLayoutEffect(() => {
    document.documentElement.classList.add("mobile-pointer");
    for (const sheet of document.styleSheets) applyPhoneRules(sheet.cssRules);
  }, []);
}

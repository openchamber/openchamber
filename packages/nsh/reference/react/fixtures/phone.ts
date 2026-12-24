import { useLayoutEffect } from "react";

const PHONE_WIDTH = "(max-width: 1024px)";

function applyPhoneRules(rules: CSSRuleList) {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule && rule.conditionText === PHONE_WIDTH) rule.media.mediaText = "all";
    if (rule instanceof CSSGroupingRule) applyPhoneRules(rule.cssRules);
  }
}

const INSIDE_PHONE = ":root.mobile-pointer:not(.desktop-runtime) ";

export const PHONE_FRAME = "phone-frame";

function phoneRulesFor(selector: string, rules: CSSRuleList, inPhone = false): string {
  return Array.from(rules, (rule) => {
    if (rule instanceof CSSMediaRule) return phoneRulesFor(selector, rule.cssRules, rule.conditionText === PHONE_WIDTH);
    if (rule instanceof CSSStyleRule) return inPhone && rule.selectorText.includes(INSIDE_PHONE) ? rule.cssText.replaceAll(INSIDE_PHONE, `${selector} `) : "";
    return rule instanceof CSSGroupingRule ? phoneRulesFor(selector, rule.cssRules, inPhone) : "";
  }).join("\n");
}

export function usePhoneFrames() {
  useLayoutEffect(() => {
    const style = document.createElement("style");
    style.textContent = Array.from(document.styleSheets, (sheet) => phoneRulesFor(`.${PHONE_FRAME}`.repeat(3), sheet.cssRules)).join("\n");
    document.head.append(style);
    return () => style.remove();
  }, []);
}

export function usePhoneStyles() {
  useLayoutEffect(() => {
    document.documentElement.classList.add("mobile-pointer");
    for (const sheet of document.styleSheets) applyPhoneRules(sheet.cssRules);
  }, []);
}

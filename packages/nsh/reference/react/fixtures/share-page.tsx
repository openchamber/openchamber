import { useEffect } from "react";

import type { Locale } from "@/lib/i18n/runtime";
import type { JsonValue } from "@/lib/opencode/model";
import { SharePage } from "@/share-document/SharePage";
import { SHARE_DOCUMENT_MESSAGES } from "@/share-document/messages.generated";

import { sharePageStateOf } from "../../../src/ui/share-page.states";
import { Tagger } from "./tag";

const state = sharePageStateOf(new URLSearchParams(window.location.search).get("state"));
const locales = new Set<(locale: Locale) => void>();
const answers = new Set<(answer: JsonValue) => void>();
const subscribeLocale = (callback: (locale: Locale) => void) => {
  locales.add(callback);
  return () => { locales.delete(callback); };
};
const subscribeAnswer = (callback: (answer: JsonValue) => void) => {
  answers.add(callback);
  if (state.sent !== undefined) callback(state.sent);
  return () => { answers.delete(callback); };
};

function tags(root: HTMLElement) {
  const frame = root.querySelector("[data-share-page-frame]");
  const content = frame?.firstElementChild;
  if (!content) return;
  content.setAttribute("data-testid", state.id);
  content.querySelector("h1, h2")?.setAttribute("data-testid", `${state.id}-title`);
  if ("format" in state.page && state.page.format === "message") content.querySelector("textarea")?.closest(".oc-field")?.setAttribute("data-testid", `${state.id}-field`);
  const dictionary = SHARE_DOCUMENT_MESSAGES[state.locale];
  const sendNames = [dictionary["chat.uiBlock.send"], dictionary["shareDocument.plan.looksGood"], dictionary["shareDocument.plan.sendFeedback"]];
  const send = [...content.querySelectorAll("button")].find((button) => sendNames.includes(button.textContent?.trim() ?? ""));
  send?.setAttribute("data-testid", `${state.id}-send`);
  const step = content.querySelector("ol > li");
  step?.querySelector("button")?.setAttribute("data-testid", `${state.id}-step-check-add`);
  step?.querySelector("textarea")?.setAttribute("data-testid", `${state.id}-step-check-comment`);
}

export function SharePageFixture() {
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (!event.ctrlKey) return;
      if (event.key === "l") { event.preventDefault(); for (const listener of locales) listener("uk"); }
      if (event.key === "r") { event.preventDefault(); for (const listener of answers) listener({ reply: "Answer from the viewer." }); }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, []);
  return (
    <div data-share-page-frame="" style={{ width: state.width }}>
      <Tagger apply={tags} />
      <SharePage page={state.page} initialLocale={state.locale} subscribeLocale={subscribeLocale} subscribeAnswer={subscribeAnswer} submit={async () => {
        if (state.failure) throw new Error("Send failed.");
      }} />
    </div>
  );
}

import { useEffect, useLayoutEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { OpenCode } from "@opencode/client";

import { AnsweredQuestionCard, LeadQuestionCard } from "@/components/chat/column/LeadQuestionCard";
import { isDecided, type QuestionDraft } from "@/components/chat/column/leadDigestDraft";
import { loadMarkdownRendererModule } from "@/components/chat/markdownRendererLoader";
import { dropdownMenuPopupClass } from "@/components/ui/dropdown-menu.styles";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n } from "@/lib/i18n";
import type { LeadQuestion } from "@/lib/sessionLead";
import { cn } from "@/lib/utils";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import {
  leadQuestionCardFixture as fixture,
  leadQuestionCardItems as items,
  leadQuestionCardPart as part,
  leadQuestionCardUnits as units,
  type LeadQuestionCardAction,
  type LeadQuestionCardItem,
} from "../../../src/ui/lead-question-card.states";
import { LogoProviders } from "./openchamber-logo";

const sdk = OpenCode.make({ baseUrl: "http://lead-question-card.test", fetch: () => new Promise<Response>(() => {}) });

type Drafts = ReadonlyMap<string, QuestionDraft>;

const initialDrafts = (): Drafts => new Map(items.flatMap((item) => (item.draft ? [[item.id, item.draft] as const] : [])));

const toQuestion = (item: LeadQuestionCardItem): LeadQuestion => ({
  id: item.id,
  title: item.title,
  about: item.about,
  question: item.question,
  options: item.options.map(({ label, effect }) => ({ label, effect })),
  recommended: item.recommended,
  sessionId: item.origin ? `ses_${item.id}` : undefined,
  at: item.at,
});

const setId = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

function tagOpenCard(card: Element, item: LeadQuestionCardItem) {
  const id = (name: string) => part(item.scope, name);
  const header = card.firstElementChild;
  const toggle = header?.querySelector(":scope > button");
  setId(toggle, id("title-toggle"));
  setId((toggle ?? header?.firstElementChild)?.firstElementChild, id("title"));
  setId(toggle?.lastElementChild, id("chevron"));
  setId(header?.lastElementChild, id("meta"));
  setId(card.querySelector(":scope > [data-markdown-content]"), id("question"));
  const details = toggle ? document.getElementById(toggle.getAttribute("aria-controls") ?? "") : null;
  if (details && !details.hidden) {
    setId(details, id("details"));
    setId(details.querySelector(":scope > [data-markdown-content]"), id("about"));
    for (const row of details.querySelectorAll("dl > div")) {
      const option = item.options.find(({ label }) => label === row.firstElementChild?.textContent);
      if (!option) continue;
      setId(row, id(`effect:${option.id}`));
      setId(row.firstElementChild, id(`effect-label:${option.id}`));
      setId(row.lastElementChild, id(`effect-text:${option.id}`));
    }
  }
  const note = card.querySelector("textarea");
  setId([...card.children].find((child) => note !== null && child.contains(note)), id("note-field"));
  setId(note, id("note"));
  for (const button of card.lastElementChild?.querySelectorAll(":scope > button") ?? []) {
    const option = item.options.find(({ label }) => label === button.querySelector("span")?.firstChild?.textContent);
    setId(button, id(option ? `option:${option.id}` : note ? "note-only" : "note-toggle"));
  }
}

function tagAnsweredCard(card: Element, item: LeadQuestionCardItem) {
  const id = (name: string) => part(item.scope, name);
  const title = card.firstElementChild;
  const row = title?.nextElementSibling;
  setId(title, id("title"));
  setId(row?.children.item(0), id("check"));
  setId(row?.children.item(1), id("answer-pick"));
  const last = row?.lastElementChild;
  setId(last, id(last?.tagName === "BUTTON" ? "change" : "sent-label"));
  setId(row?.nextElementSibling, id("answer-note"));
}

function tagCards(root: HTMLElement) {
  for (const element of root.querySelectorAll('li [data-testid^="lead-question-card:"], li[data-testid^="lead-question-card:"]')) {
    element.removeAttribute("data-testid");
  }
  for (const item of items) {
    const card = root.querySelector(`li[data-lead-question="${item.id}"]`);
    if (!card) continue;
    setId(card, part(item.scope, "card"));
    if (card.hasAttribute("data-lead-question-state")) tagAnsweredCard(card, item);
    else tagOpenCard(card, item);
  }
  setId(root.querySelector('[data-slot="tooltip-content"]'), fixture.tooltipId);
}

function useCardTags() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const watch = { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] };
    const run = () => {
      observer.disconnect();
      tagCards(root);
      observer.observe(root, watch);
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function play(action: LeadQuestionCardAction) {
  if (action.do === "type") {
    const note = document.activeElement;
    if (!(note instanceof HTMLTextAreaElement)) throw new Error("No note to type in");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(note, action.text);
    note.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (action.do !== "click" && action.do !== "tab-to") return;
  const target = document.querySelector<HTMLElement>(`[data-testid="${action.target}"]`);
  if (!target) throw new Error(`Nothing to press: ${action.target}`);
  if (action.do === "click") target.click();
  else target.focus();
}

function useUnitActions() {
  useEffect(() => {
    let live = true;
    const name = new URLSearchParams(location.search).get("unit");
    void (async () => {
      for (const action of units.find(({ id }) => id === name)?.actions ?? []) {
        await nextFrame();
        await nextFrame();
        if (!live) return;
        await play(action);
      }
    })();
    return () => {
      live = false;
    };
  }, []);
}

function QuestionSlot({ item, draft, onDrafts }: { item: LeadQuestionCardItem; draft: QuestionDraft | undefined; onDrafts: (change: (drafts: Drafts) => Drafts) => void }) {
  const { t } = useI18n();
  const question = toQuestion(item);
  const write = (next: QuestionDraft) => onDrafts((drafts) => new Map(drafts).set(item.id, next));
  if (item.sent && draft) return <AnsweredQuestionCard item={question} draft={draft} disabled />;
  if (draft && isDecided(draft)) {
    return (
      <AnsweredQuestionCard
        item={question}
        draft={draft}
        disabled={item.disabled}
        onChange={() => write({ note: draft.note, noteOpen: draft.note !== "" })}
      />
    );
  }
  return (
    <LeadQuestionCard
      item={question}
      origin={item.origin}
      age={t(item.age.key, "count" in item.age ? { count: item.age.count } : undefined)}
      draft={draft}
      disabled={item.disabled}
      onPick={(option) => write({ note: draft?.note ?? "", pick: option })}
      onNote={(note) => write({ ...draft, note })}
      onOpenNote={() => write({ ...draft, note: draft?.note ?? "", noteOpen: true })}
      onAnswerWithNote={() => {
        const note = draft?.note ?? "";
        if (note.trim()) write({ note, noteOnly: true });
      }}
    />
  );
}

function QuestionList({ id, list, drafts, onDrafts }: { id: string; list: LeadQuestionCardItem["list"]; drafts: Drafts; onDrafts: (change: (drafts: Drafts) => Drafts) => void }) {
  return (
    <div data-testid={id} className={cn(dropdownMenuPopupClass, "flex flex-col")} style={{ width: fixture.listWidth }}>
      <div className="min-h-0 space-y-3 px-4 py-3">
        <ul className="flex flex-col gap-2">
          {items.filter((item) => item.list === list).map((item) => (
            <QuestionSlot key={item.id} item={item} draft={drafts.get(item.id)} onDrafts={onDrafts} />
          ))}
        </ul>
      </div>
    </div>
  );
}

function QuestionLists() {
  const [drafts, setDrafts] = useState<Drafts>(initialDrafts);
  useCardTags();
  useUnitActions();
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: fixture.gap, padding: fixture.padding }}>
      <QuestionList id={fixture.firstListId} list="first" drafts={drafts} onDrafts={setDrafts} />
      <QuestionList id={fixture.secondListId} list="second" drafts={drafts} onDrafts={setDrafts} />
    </div>
  );
}

export function LeadQuestionCardFixture() {
  const [apis] = useState(() => createWebAPIs());
  const [markdown, setMarkdown] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    void loadMarkdownRendererModule().then(() => setMarkdown("ready"), () => setMarkdown("failed"));
  }, []);
  if (markdown === "failed") return <p>The Markdown renderer did not load</p>;
  if (markdown === "loading") return null;
  return (
    <LogoProviders>
      <SyncProvider sdk={sdk} directory="/repo">
        <RuntimeAPIContext.Provider value={apis}>
          <TooltipProvider delayDuration={fixture.tooltipDelay} skipDelayDuration={fixture.tooltipSkipDelay}>
            <Popover.Root>
              <Popover.Portal keepMounted container={document.getElementById("fixture")}>
                <QuestionLists />
              </Popover.Portal>
            </Popover.Root>
          </TooltipProvider>
        </RuntimeAPIContext.Provider>
      </SyncProvider>
    </LogoProviders>
  );
}

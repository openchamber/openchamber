import { useLayoutEffect, useState } from "react";

import { TodosSection } from "@/components/session/project-context/TodosSection";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { todosSectionStates, type TodosSectionState } from "../../../src/ui/todos-section.states";
import { Tag, Tagger } from "./tag";

function Frame({ state }: { state: TodosSectionState }) {
  const { id, width, direction, props } = state;
  const { t } = useI18n();
  const [todos, setTodos] = useState(props.todos);
  const tag = (root: HTMLElement) => {
    const section = root.querySelector(`[data-testid="${id}"]`);
    if (!section) return;
    const composer = section.firstElementChild;
    composer?.setAttribute("data-testid", `${id}-composer`);
    composer?.querySelector("textarea")?.setAttribute("data-testid", `${id}-composer-field`);
    [...(composer?.querySelectorAll("button") ?? [])].find((button) => button.getAttribute("aria-label") === t("rightSidebar.contextNotesTodo.todo.addAria"))?.setAttribute("data-testid", `${id}-composer-add`);
    section.querySelector(":scope > p")?.setAttribute("data-testid", `${id}-empty`);
    const list = section.querySelector("ul");
    list?.setAttribute("data-testid", `${id}-list`);
    for (const row of list?.querySelectorAll("li") ?? []) {
      const edit = row.querySelector("button[title], textarea");
      const oldKey = row.getAttribute("data-testid");
      const label = edit?.getAttribute("aria-label");
      const todo = todos.find((todo) => t("rightSidebar.contextNotesTodo.todo.actions.editAria", { text: todo.text }) === label);
      const prefix = todo ? `${id}-todo-${todo.id}` : oldKey;
      if (!prefix) continue;
      row.setAttribute("data-testid", prefix);
      row.firstElementChild?.setAttribute("data-testid", `${prefix}-context`);
      row.querySelector("button")?.setAttribute("data-testid", `${prefix}-drag`);
      row.querySelector('[role="checkbox"]')?.setAttribute("data-testid", `${prefix}-check`);
      edit?.setAttribute("data-testid", `${prefix}-${edit.tagName === "TEXTAREA" ? "editor" : "text"}`);
      const plan = [...row.querySelectorAll("button")].find((button) => button.getAttribute("data-row-tooltip") === t("rightSidebar.contextNotesTodo.todo.openPlan"));
      plan?.setAttribute("data-testid", `${prefix}-plan`);
      const send = [...row.querySelectorAll("button")].find((button) => button.getAttribute("data-row-tooltip") === t("contextTooltips.workspace.todo.send"));
      const more = [...row.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === t("rightSidebar.contextNotesTodo.actions.more"));
      send?.setAttribute("data-testid", `${prefix}-send`);
      more?.setAttribute("data-testid", `${prefix}-more`);
      const popupId = [send, more].find((button) => button?.getAttribute("aria-expanded") === "true")?.getAttribute("aria-controls");
      const popup = popupId ? document.getElementById(popupId) : null;
      for (const [label, suffix] of [
        [t("rightSidebar.contextNotesTodo.todo.sendMenu.currentSession"), "send-current"],
        [t("rightSidebar.contextNotesTodo.todo.sendMenu.newSession"), "send-new"],
        [t("rightSidebar.contextNotesTodo.todo.sendMenu.newWorktreeSession"), "send-worktree"],
        [t("rightSidebar.contextNotesTodo.todo.menu.edit"), "more-item-edit"],
        [t("rightSidebar.contextNotesTodo.todo.clearCompleted"), "more-item-clear-completed"],
        [t("rightSidebar.contextNotesTodo.todo.menu.delete"), "more-item-delete"],
      ]) {
        [...(popup?.querySelectorAll('[role="menuitem"]') ?? [])].find((item) => item.textContent?.trim() === label)?.setAttribute("data-testid", `${prefix}-${suffix}`);
      }
    }
  };
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <Tag id={id}>
        <TodosSection
          {...props}
          todos={todos}
          onOpenPlan={() => undefined}
          onPersistTodos={setTodos}
          onSendToCurrentSession={() => undefined}
          onSendToNewSession={() => undefined}
          onSendToNewWorktreeSession={() => undefined}
        />
      </Tag>
      <Tagger apply={tag} />
    </div>
  );
}

export function TodosSectionFixture() {
  const [ready, setReady] = useState(false);
  const container = document.getElementById("fixture");
  useLayoutEffect(() => {
    const previous = useUIStore.getState().isMobile;
    const params = new URLSearchParams(location.search);
    useUIStore.setState({ isMobile: params.get("pointer") !== "fine" });
    if (params.get("locale") === "ar") void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return () => useUIStore.setState({ isMobile: previous });
  }, []);
  return (
    <I18nProvider>
      <OverlayContainerContext.Provider value={container}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {ready && todosSectionStates.map((state) => <Frame key={state.id} state={state} />)}
        </div>
      </OverlayContainerContext.Provider>
    </I18nProvider>
  );
}

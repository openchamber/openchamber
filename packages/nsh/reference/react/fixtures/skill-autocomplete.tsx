import React from "react";
import { OpenCode } from "@opencode/client";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { SkillAutocomplete, type SkillAutocompleteHandle } from "@/components/chat/SkillAutocomplete";
import { getDropdownNavigationKey } from "@/components/ui/dropdown-navigation";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useSkillsStore } from "@/stores/useSkillsStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { skillAutocompleteColumns, skillAutocompleteStates, type SkillAutocompleteState } from "../../../src/ui/skill-autocomplete.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({
  baseUrl: "http://skill-autocomplete.test",
  fetch: () => new Promise<Response>(() => undefined),
});

const stateDirectory = (id: string) => `/fixtures/${id}`;
const stateSkills = ({ id, skills }: SkillAutocompleteState) => skills.map((skill) => ({
  ...skill,
  id: skill.name,
  scope: skill.scope === "project" ? "project" as const : "user" as const,
  source: "opencode" as const,
  description: skill.description ?? "",
  path: skill.path ?? `${stateDirectory(id)}/${skill.name}/SKILL.md`,
}));

function Frame({ state }: { state: SkillAutocompleteState }) {
  const { id, width, height, direction, below, interaction } = state;
  const [open, setOpen] = React.useState(interaction !== "closed");
  const [query, setQuery] = React.useState(state.query ?? "");
  const interactive = interaction === "open" || interaction === "closed";
  const deferred = interaction === "loading" || interaction === "loading-results";
  const picker = React.useRef<SkillAutocompleteHandle>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const directory = stateDirectory(id);
  const close = React.useCallback(() => { if (interactive) setOpen(false); }, [interactive]);
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!picker.current || event.nativeEvent.isComposing) return;
    const key = getDropdownNavigationKey(event) ?? event.key;
    if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(key)) return;
    event.preventDefault();
    picker.current.handleKeyDown(key);
  };
  const FixtureFrame = state.mobile ? "main" : "div";
  const label = deferred ? "Finish loading" : interaction === "closed" ? "Open skills" : "Outside";

  return (
    <ChatColumnSessionContext.Provider value={{ sessionId: id, directory }}>
      <FixtureFrame data-testid={`${id}-frame`} dir={direction} style={{ position: "relative", width, height, flexShrink: 0 }}>
        <div style={{ position: "absolute", insetInline: 0, bottom: below ? "auto" : 20, top: below ? 0 : undefined, height: 20 }}>
          {interactive && (
            <input data-testid={`${id}-query`} ref={input} aria-label="Skill query" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={onKeyDown}
              style={{ display: "block", width: "100%", height: 20, fontSize: 13.5, lineHeight: "20px", padding: 0, border: 0, outline: 0 }} />
          )}
          {open && (
            <SkillAutocomplete ref={picker} searchQuery={query} onClose={close}
              onSkillSelect={() => { if (interactive) setOpen(false); }}
              style={below ? { top: 48, bottom: "auto", maxHeight: 120 } : undefined} />
          )}
        </div>
        {(interactive || deferred) && (
          <button type="button" data-testid={`${id}-action`}
            style={{ position: "absolute", insetInline: 0, bottom: 0, height: 20, textAlign: "start", fontSize: 12, lineHeight: "17px", padding: 0 }}
            onClick={() => {
              if (deferred) {
                useSkillsStore.setState(({ skillsByDirectory }) => ({ skillsByDirectory: { ...skillsByDirectory, [directory]: stateSkills(state) } }));
              }
              if (interaction === "closed") {
                setOpen(true);
                input.current?.focus();
              }
            }}>
            {label}
          </button>
        )}
      </FixtureFrame>
    </ChatColumnSessionContext.Provider>
  );
}

function tagRows(root: HTMLElement) {
  for (const { id } of skillAutocompleteStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const popup = frame?.querySelector(".oc-glass-popover");
    popup?.setAttribute("data-testid", id);
    popup?.querySelectorAll(".cursor-pointer").forEach((row, index) => {
      row.setAttribute("data-testid", `${id}-row-${index}`);
    });
  }
}

function Matrix({ mobile }: { mobile: boolean }) {
  const states = skillAutocompleteStates.filter((state) => Boolean(state.mobile) === mobile);
  const columns = mobile ? [states] : skillAutocompleteColumns;
  React.useState(() => {
    const skillsByDirectory = Object.fromEntries(states.filter((state) => !state.loading).map((state) => [stateDirectory(state.id), stateSkills(state)]));
    const policiesByDirectory = Object.fromEntries(states.flatMap(({ id, denied }) => denied
      ? [[stateDirectory(id), [{ resource: `skill:${denied}`, effect: "deny" as const, path: null }]]]
      : []));
    useSkillsStore.setState({ skillsByDirectory, policiesByDirectory, loadSkills: async () => true });
    useUIStore.setState({ isMobile: mobile });
  });
  React.useEffect(() => {
    if (mobile) void useI18nStore.getState().setLocale("de");
  }, [mobile]);
  return (
    <SyncProvider sdk={sdk} directory="">
      <I18nProvider>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12, width: "max-content", padding: 16 }}>
          {columns.map((column) => (
            <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
              {column.map((state) => <Frame key={state.id} state={state} />)}
            </div>
          ))}
        </div>
        <Tagger apply={tagRows} />
      </I18nProvider>
    </SyncProvider>
  );
}

export function SkillAutocompleteFixture() {
  return <Matrix mobile={false} />;
}

export function SkillAutocompleteMobileFixture() {
  return <Matrix mobile />;
}

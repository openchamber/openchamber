import { effect, keymap, signal, Text, View } from "nsh";
import type { InputRef, ViewRef } from "nsh";
import { Input } from "nsh/base";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { SkillAutocomplete } from "../../src/ui/skill-autocomplete";
import type { SkillAutocompleteHandle, SkillAutocompleteProps } from "../../src/ui/skill-autocomplete";
import { skillAutocompleteColumns, skillAutocompleteStates } from "../../src/ui/skill-autocomplete.states";
import type { SkillAutocompleteState } from "../../src/ui/skill-autocomplete.states";
import { probe } from "../probe";

function Frame(props: { state: SkillAutocompleteState }) {
  const { id, width, height, skills, order, direction, below, mobile, interaction } = props.state;
  const open = signal(interaction !== "closed");
  const query = signal(props.state.query ?? "");
  const loading = signal(props.state.loading ?? false);
  const focused = signal(false);
  const anchor = signal<ViewRef | undefined>(undefined);
  const interactive = interaction === "open" || interaction === "closed";
  const deferred = interaction === "loading" || interaction === "loading-results";
  let input: InputRef | undefined;
  const ref: Extract<SkillAutocompleteProps["ref"], { current: SkillAutocompleteHandle | null }> = { current: null };
  const initialResults = order ? order.flatMap((name) => skills.filter((skill) => skill.name === name)) : skills;
  const narrowed = skills.filter((skill) => skill.name === "oc-scroll");
  const none: typeof skills = [];
  const filtered = () => loading() ? none : !interactive || query() === "" ? initialResults : query() === "oc-scroll" ? narrowed : none;
  const actionLabel = deferred ? "Finish loading" : interaction === "closed" ? "Open skills" : "Outside";
  const close = () => {
    if (!interactive || !open()) return;
    probe(`${id}-close`)();
    open.set(false);
  };
  const key = (name: string) => () => ref.current?.handleKeyDown(name);
  const focusKey = id === "skill-autocomplete-base" ? "f6" : id === "skill-autocomplete-overflow" ? "f7" : undefined;
  if (focusKey) keymap.bind(focusKey, () => input?.focus(), { when: "always", overFocused: true });

  effect(() => {
    if (!open() || !focused()) return;
    return keymap.bind({
      down: key("ArrowDown"),
      up: key("ArrowUp"),
      "ctrl+n": key("ArrowDown"),
      "ctrl+p": key("ArrowUp"),
      enter: key("Enter"),
      tab: key("Tab"),
      escape: key("Escape"),
    }, { when: "always", overFocused: true });
  });

  return (
    <View testID={`${id}-frame`} class="relative shrink-0" style={{ width, height, direction }}>
      <View class="absolute inset-x-0 bottom-5 h-5" style={below ? { top: 0, bottom: "auto" } : undefined}>
        {interactive && (
          <>
            <View ref={(node) => anchor.set(node)} class="absolute start-0 top-0 size-0" />
            <Input
              testID={`${id}-query`}
              ref={(node) => { input = node; }}
              class="h-5 w-full text-[13.5px] leading-[20px] text-foreground"
              accessibilityLabel="Skill query"
              value={query()}
              onChange={({ value }) => query.set(value)}
              onFocus={() => focused.set(true)}
              onBlur={() => focused.set(false)}
            />
          </>
        )}
        {open() && (!interactive || anchor()) && (
          <SkillAutocomplete
            ref={(value) => { ref.current = value; }}
            testID={id}
            anchor={interactive ? anchor() : undefined}
            style={below ? { top: 48, bottom: "auto", maxHeight: 120 } : interactive ? { width } : undefined}
            mobileMaxHeight={mobile ? (below ? 104 : 120) : undefined}
            searchQuery={query()}
            filteredSkills={filtered()}
            skillsLoading={loading()}
            onClose={close}
            onSkillSelect={(name) => {
              probe(`${id}-select-${name}`)();
              if (interactive) open.set(false);
            }}
          />
        )}
      </View>
      {(interactive || deferred) && (
        <View
          testID={`${id}-action`}
          class="absolute inset-x-0 bottom-0 h-5 items-start justify-center text-[12px] leading-[17px]"
          role="button"
          accessibilityLabel={actionLabel}
          onPress={() => {
            if (deferred) loading.set(false);
            if (interaction === "closed") {
              open.set(true);
              input?.focus();
            }
          }}
        >
          <Text>{actionLabel}</Text>
        </View>
      )}
    </View>
  );
}

function Matrix(props: { mobile: boolean }) {
  useUIStore.setState({ isMobile: props.mobile });
  const columns = props.mobile ? [skillAutocompleteStates.filter((state) => state.mobile)] : skillAutocompleteColumns;
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {columns.map((column) => (
        <View class="items-start gap-3">{column.map((state) => <Frame state={state} />)}</View>
      ))}
    </View>
  );
}

export function SkillAutocompleteFixture() {
  return <Matrix mobile={false} />;
}

export function SkillAutocompleteMobileFixture() {
  void showLocale("de");
  return <Matrix mobile />;
}

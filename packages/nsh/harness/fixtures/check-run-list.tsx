import { View, computed, host, signal } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import french from "../../src/lib/i18n/catalogs/fr.json";
import { DateTimeFormat } from "../../src/lib/i18n/intl";
import { CheckRunList } from "../../src/ui/check-run-list";
import { checkRunListColumns, checkRunTimestampOptions } from "../../src/ui/check-run-list.states";
import { probe } from "../probe";

type State = (typeof checkRunListColumns)[number][number];
const timestamp = new DateTimeFormat("fr-FR", checkRunTimestampOptions);

function CheckRunFrame({ state }: { state: State }) {
  const runs = signal(new Set(state.openRuns));
  const steps = signal(new Set(state.openSteps));
  const toggle = (group: "runs" | "steps", key: string) => {
    const target = group === "runs" ? runs : steps;
    const next = new Set(target());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    target.set(next);
    probe(`${state.id}:${group}:${key}`)();
  };
  const expansion = computed(() => ({
    runs: runs(),
    steps: steps(),
    toggleRun: (key: string) => toggle("runs", key),
    toggleStep: (key: string) => toggle("steps", key),
  }));
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <CheckRunList
        {...state.props}
        testID={state.id}
        expansion={expansion()}
        formatTimestamp={(value) => value ? timestamp.format(new Date(value)) : ""}
        onOpenRun={host.params.systemLink === "true" ? undefined : (url) => probe(`${state.id}:link:${url}`)()}
      />
    </View>
  );
}

export function CheckRunListFixture() {
  addTranslations({ fr: french });
  setLocale("fr");
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {checkRunListColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <CheckRunFrame state={state} />)}
        </View>
      ))}
    </View>
  );
}

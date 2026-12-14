import { effect, signal, Text, View } from "nsh";
import { Menu } from "nsh/desktop";
import { Data, Workspace } from "openchamber-native";
import type { Choices } from "openchamber-native";

import { Button } from "../ui/button";

export type Picks = { agent: string | null; model: string | null; variant: string | null };

const EMPTY: Choices = { agents: [], models: [] };
const projects = await Workspace.projects();

export function createChoices(directory: () => string, scope: () => string) {
  const choices = signal<Choices>(EMPTY);
  const error = signal<string | null>(null);
  const agent = signal<string | null>(null);
  const model = signal<string | null>(null);
  const variant = signal<string | null>(null);
  let loadedFor: string | null = null;
  let scopedTo: string | null = null;
  let seq = 0;

  effect(() => {
    const current = scope();
    if (current === scopedTo) return;
    scopedTo = current;
    agent.set(null);
    model.set(null);
    variant.set(null);
  });

  effect(() => {
    const dir = directory();
    if (dir === loadedFor) return;
    loadedFor = dir;
    const mine = ++seq;
    void Data.choices(dir || null)
      .then((next) => {
        if (mine !== seq) return;
        choices.set(next);
        error.set(null);
      })
      .catch((failure: unknown) => {
        if (mine === seq) error.set(String(failure));
      });
  });

  const modelName = () => {
    const picked = model();
    if (!picked) return null;
    return choices().models.find((item) => `${item.provider}/${item.model}` === picked)?.name ?? picked;
  };
  const variants = () => {
    const picked = model();
    return choices().models.find((item) => `${item.provider}/${item.model}` === picked)?.variants ?? [];
  };

  return {
    choices,
    error,
    agent,
    model,
    variant,
    modelName,
    variants,
    picks: (): Picks => ({ agent: agent(), model: model(), variant: variant() }),
  };
}

export type ChoicesState = ReturnType<typeof createChoices>;

export function ChoicesBar(props: { state: ChoicesState; defaultAgent?: string | null }) {
  const s = props.state;
  const pickAgent = () =>
    void Menu.popup([
      { label: "Session's agent", checked: s.agent() === null, onSelect: () => s.agent.set(null) },
      { type: "separator" },
      ...s.choices().agents.map((item) => ({ label: item.name, checked: s.agent() === item.name, onSelect: () => s.agent.set(item.name) })),
    ]);
  const pickModel = () => {
    const providers = [...new Set(s.choices().models.map((item) => item.provider))];
    void Menu.popup([
      { label: "Session's model", checked: s.model() === null, onSelect: () => { s.model.set(null); s.variant.set(null); } },
      { type: "separator" },
      ...providers.flatMap((provider) => [
        { label: provider, disabled: true },
        ...s.choices().models
          .filter((item) => item.provider === provider)
          .map((item) => {
            const id = `${item.provider}/${item.model}`;
            return { label: `   ${item.name}`, checked: s.model() === id, onSelect: () => { s.model.set(id); s.variant.set(null); } };
          }),
      ]),
    ]);
  };
  const pickVariant = () =>
    void Menu.popup([
      { label: "Default effort", checked: s.variant() === null, onSelect: () => s.variant.set(null) },
      ...s.variants().map((name) => ({ label: name, checked: s.variant() === name, onSelect: () => s.variant.set(name) })),
    ]);
  return (
    <View class="flex-row items-center gap-1.5" testID="testbuild-choices">
      <Button variant="ghost" size="xs" label={`Agent: ${s.agent() ?? props.defaultAgent ?? "default"} ▾`} onPress={pickAgent} testID="testbuild-agent" />
      <Button variant="ghost" size="xs" label={`Model: ${s.modelName() ?? "session's"} ▾`} onPress={pickModel} testID="testbuild-model" />
      {s.variants().length > 0 ? <Button variant="ghost" size="xs" label={`Effort: ${s.variant() ?? "default"} ▾`} onPress={pickVariant} testID="testbuild-variant" /> : null}
      {s.error() ? <Text class="text-[11px] text-status-error">{`Could not read agents and models: ${s.error()}`}</Text> : null}
    </View>
  );
}

export function ProjectPicker(props: { directory: () => string; onPick: (directory: string) => void; allProjects?: boolean }) {
  void Workspace.loadSettings().catch(() => undefined);
  const name = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  const label = () => {
    const dir = props.directory();
    if (!dir) return props.allProjects ? "All projects" : "Choose a project";
    const known = projects().items.find((item) => item.path === dir);
    return known?.label ?? name(dir);
  };
  const pick = () =>
    void Menu.popup([
      ...(props.allProjects ? [{ label: "All projects", checked: props.directory() === "", onSelect: () => props.onPick("") }, { type: "separator" as const }] : []),
      ...(projects().items.length === 0
        ? [{ label: projects().loaded ? "No projects on this server" : "Loading projects…", disabled: true }]
        : projects().items.map((item) => ({
            label: item.label ?? name(item.path),
            checked: item.path === props.directory(),
            onSelect: () => props.onPick(item.path),
          }))),
    ]);
  return <Button variant="outline" size="sm" label={`${label()} ▾`} onPress={pick} testID="testbuild-project-picker" />;
}

export function DraftPane(props: { directory: () => string; onPick: (directory: string) => void }) {
  return (
    <View class="flex-1 items-center justify-center gap-3 px-6" testID="testbuild-draft">
      <Text class="text-[18px] font-semibold text-foreground">New session</Text>
      <View class="flex-row items-center gap-2">
        <Text class="text-[13px] text-muted-foreground">in</Text>
        <ProjectPicker directory={props.directory} onPick={props.onPick} />
      </View>
      <Text class="text-[12px] text-muted-foreground">Type the first message below; agent and model come from the pickers above it.</Text>
    </View>
  );
}


import { signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { DraftMachinePicker, MobileDraftMachineSheet, MobileDraftRemoteBranchSections } from "../../src/ui/draft-machine-picker";
import {
  draftMachinePickerStates, draftMachinePickerMobileDraftMachineSheetStates, draftMachinePickerMobileDraftRemoteBranchSectionsStates,
  machinePickerLabelClass,
} from "../../src/ui/draft-machine-picker.states";
import type { BranchState } from "../../src/ui/draft-machine-picker.states";
import { Icon } from "../../src/ui/icon";
import { MobileSheetRow } from "../../src/ui/mobile-sheet-list/mobile-sheet-list";
import { probe } from "../probe";

function BranchFrame({ state }: { state: BranchState }) {
  const { id, width, direction, props, selectedValue } = state;
  const close = probe(`${id}:close`);
  return (
    <View testID={id} style={{ width, direction }}>
      <MobileDraftRemoteBranchSections
        {...props}
        testID={id}
        onClose={close}
        onCreateWorktree={state.create ? (root, kind) => probe(`${id}:${kind}:${root}`)() : undefined}
        renderRow={(value, label, _key, icon) => {
          const row = value === props.remoteRoot ? `${id}-checkout` : `${id}-branch-${value.slice(value.lastIndexOf("/") + 1)}`;
          const select = probe(`${id}:select:${value}`);
          const branch = props.worktrees.find((option) => option.value === value);
          if (branch && label === branch.label) {
            return <MobileSheetRow icon={icon} label={label} testID={row} selected={value === selectedValue} onPress={select} />;
          }
          const selected = value === selectedValue;
          const name = props.remoteTarget?.label ?? props.machineLabel;
          return (
            <View class={`min-h-[31px] flex-row rounded-[7px] ${selected ? "bg-interactive-selection text-interactive-selection-foreground" : ""}`}>
              <View
                testID={row}
                role="button"
                accessibilityLabel={props.remoteTarget?.startsInWorktree
                  ? `${name} ${t("chat.chatInput.machines.startsInWorktree", { machine: props.machineLabel })}` : name}
                accessibilityState={{ current: selected || undefined }}
                onPress={select}
                class="min-w-0 flex-1 flex-row items-center gap-2.5 rounded-[7px] px-2 text-[12.5px] leading-[18px] font-medium active:bg-interactive-hover"
              >
                {icon ? <Icon name={icon} class={selected ? "" : "text-muted-foreground"} /> : null}
                <View class="min-w-0 flex-1">{label}</View>
                {selected ? <Icon name="check" /> : null}
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}

export function DraftMachinePickerFixture() {
  const desktop = signal<string | null>(draftMachinePickerStates.find((state) => state.props.open && state.props.options.length)?.id ?? null);
  const sheet = signal<string | null>(null);

  return (
    <View testID="fixture" class="min-h-[800px] w-[1280px] self-start items-start gap-4 bg-background px-6 pb-4 pt-12 text-foreground antialiased">
      <View class="flex-row gap-8">
        <View class="items-start gap-2">
          {draftMachinePickerStates.slice(0, 6).map((state) => renderDesktop(state))}
        </View>
        <View class="items-start gap-2">
          {draftMachinePickerStates.slice(6).map((state) => renderDesktop(state))}
        </View>
      </View>
      <View class="flex-row items-start gap-3">
        {draftMachinePickerMobileDraftMachineSheetStates.map(({ id, width, direction, props, auto }) => (
          <View testID={`${id}-frame`} style={{ width, direction }} class="items-start">
            {props.options.length ? (
              <Button testID={`${id}-launch`} size="sm" label={t("chat.chatInput.machines.section")} onPress={() => {
                desktop.set(null);
                sheet.set(id);
              }} />
            ) : null}
            <MobileDraftMachineSheet
              {...props}
              testID={id}
              open={props.open || sheet() === id}
              onClose={() => {
                probe(`${id}:close`)();
                sheet.set(null);
              }}
              onAuto={auto ? probe(`${id}:auto`) : undefined}
              onSelect={(value) => probe(`${id}:select:${value}`)()}
            />
          </View>
        ))}
      </View>
      <View class="flex-row items-start gap-4">
        {draftMachinePickerMobileDraftRemoteBranchSectionsStates.map((state) => <BranchFrame state={state} />)}
      </View>
    </View>
  );

  function renderDesktop({ id, width, direction, props, auto, labelClassName }: typeof draftMachinePickerStates[number]) {
    const value = signal(props.selectedValue);
    const selected = () => props.options.find((option) => option.id === value());
    return (
      <View testID={`${id}-frame`} style={{ width, direction }} class="flex-row items-center">
        <DraftMachinePicker
          {...props}
          testID={id}
          open={desktop() === id || (props.open && !props.options.length)}
          selectedValue={value()}
          selectedLabel={selected()?.label ?? ""}
          selectedUnavailable={selected()?.unavailable}
          labelClassName={labelClassName ?? machinePickerLabelClass}
          onOpenChange={(open, keyboard) => {
            probe(`${id}:${open ? "open" : "close"}`)();
            if (keyboard) probe(`${id}:keyboard-close`)();
            if (open || desktop() === id) desktop.set(open ? id : null);
          }}
          onSelect={(next) => {
            probe(`${id}:select:${next}`)();
            value.set(next);
          }}
          onAuto={auto ? probe(`${id}:auto`) : undefined}
          onKeyDown={probe(`${id}:keydown`)}
          finalFocus={() => {
            probe(`${id}:focus-return`)();
            return true;
          }}
        />
      </View>
    );
  }
}

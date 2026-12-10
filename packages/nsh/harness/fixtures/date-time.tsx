import { keymap, signal, View } from "nsh";

import { DatePicker, TimePill } from "../../src/ui/date-time/date-time";
import {
  datePickerStates,
  FIXED_TODAY,
  openDatePickerState,
  TIME_LABELS,
  timePillStates,
} from "../../src/ui/date-time/date-time.states";
import type { DatePickerState } from "../../src/ui/date-time/date-time.states";
import { probe } from "../probe";

function StatefulDatePicker(props: { state: DatePickerState; today?: string; open?: boolean }) {
  const value = signal(props.state.value);
  return (
    <DatePicker
      testID={props.state.id}
      ariaLabel={props.state.label}
      value={value()}
      placeholder={props.state.placeholder}
      disablePast={props.state.disablePast}
      disabled={props.state.disabled}
      weekStart="sunday"
      locale="en-US"
      today={props.today}
      defaultOpen={props.open}
      onChange={(next) => {
        value.set(next);
        probe(`date:${props.state.id}:${next}`)();
      }}
    />
  );
}

export function DateTimeFixture() {
  return (
    <View testID="fixture" class="self-start w-80 gap-3 p-4 bg-background text-foreground">
      {datePickerStates.map((state) => (
        <StatefulDatePicker state={state} today={FIXED_TODAY} />
      ))}
      {timePillStates.map((state) => {
        const value = signal(state.value);
        return (
          <TimePill
            testID={state.id}
            value={value()}
            use24Hour={state.use24Hour}
            hourAriaLabel={TIME_LABELS.hour}
            minuteAriaLabel={TIME_LABELS.minute}
            periodAriaLabel={TIME_LABELS.period}
            amLabel={TIME_LABELS.am}
            pmLabel={TIME_LABELS.pm}
            onChange={(next) => {
              value.set(next);
              probe(`time:${state.id}:${next}`)();
            }}
          />
        );
      })}
    </View>
  );
}

export function DateTimeOpenFixture() {
  return (
    <View testID="fixture" class="self-start w-80 h-[420px] p-4 bg-background text-foreground">
      <StatefulDatePicker state={openDatePickerState} today={FIXED_TODAY} open />
    </View>
  );
}

export function DateTimeClockFixture() {
  const disabled = signal(false);
  const value = signal("");
  keymap.bind("mod+shift+d", () => disabled.set(!disabled()));
  return (
    <View testID="fixture" class="self-start w-80 h-[420px] gap-3 p-4 bg-background text-foreground">
      <DatePicker
        testID="date-clock"
        ariaLabel="Run date"
        value={value()}
        placeholder="Select date"
        disabled={disabled()}
        onChange={(next) => {
          value.set(next);
          probe(`date:date-clock:${next}`)();
        }}
      />
    </View>
  );
}

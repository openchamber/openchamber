import * as React from "react";

import { DatePicker, TimePill } from "@/components/ui/date-time";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import {
  datePickerStates,
  FIXED_TODAY,
  openDatePickerState,
  TIME_LABELS,
  timePillStates,
} from "../../../src/ui/date-time/date-time.states";
import type { DatePickerState } from "../../../src/ui/date-time/date-time.states";

const RealDate = Date;

function freezeToday() {
  if (Date !== RealDate) return;
  const [year, month, day] = FIXED_TODAY.split("-").map(Number);
  const fixed = new RealDate(year, month - 1, day, 12).getTime();
  globalThis.Date = new Proxy(RealDate, {
    construct(target, args) {
      return Reflect.construct(target, args.length > 0 ? args : [fixed]);
    },
    get(target, property, receiver) {
      if (property === "now") return () => fixed;
      return Reflect.get(target, property, receiver);
    },
  });
  useUIStore.setState({ weekStartPreference: "sunday" });
}

function tagTrigger(root: HTMLElement | null, id: string) {
  const trigger = root?.querySelector("button");
  trigger?.setAttribute("data-testid", id);
  trigger?.querySelector("span > span")?.setAttribute("data-testid", `${id}-label`);
}

function StatefulDatePicker(props: { state: DatePickerState }) {
  const [value, setValue] = React.useState(props.state.value);
  return (
    <DatePicker
      value={value}
      onChange={setValue}
      placeholder={props.state.placeholder}
      disablePast={props.state.disablePast}
      disabled={props.state.disabled}
      ariaLabel={props.state.label}
    />
  );
}

function DatePickerRow(props: { state: DatePickerState }) {
  const box = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => tagTrigger(box.current, props.state.id), [props.state.id]);
  return (
    <div ref={box} style={{ display: "flex" }}>
      <StatefulDatePicker state={props.state} />
    </div>
  );
}

function TimePillRow(props: { id: string; value: string; use24Hour: boolean }) {
  const [value, setValue] = React.useState(props.value);
  const box = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const pill = box.current?.firstElementChild;
    pill?.setAttribute("data-testid", props.id);
    const inputs = pill?.querySelectorAll("input");
    inputs?.[0]?.setAttribute("data-testid", `${props.id}-hour`);
    inputs?.[1]?.setAttribute("data-testid", `${props.id}-minute`);
    pill?.querySelector(":scope > span")?.setAttribute("data-testid", `${props.id}-colon`);
    const period = pill?.querySelector("button");
    period?.setAttribute("data-testid", `${props.id}-period`);
    period?.querySelector('[data-slot="select-value"]')?.setAttribute("data-testid", `${props.id}-period-value`);
  }, [props.id]);
  return (
    <div ref={box} style={{ display: "flex" }}>
      <TimePill
        value={value}
        onChange={setValue}
        use24Hour={props.use24Hour}
        hourAriaLabel={TIME_LABELS.hour}
        minuteAriaLabel={TIME_LABELS.minute}
        periodAriaLabel={TIME_LABELS.period}
        amLabel={TIME_LABELS.am}
        pmLabel={TIME_LABELS.pm}
      />
    </div>
  );
}

export function DateTimeFixture() {
  freezeToday();
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16, width: 320 }}>
        {datePickerStates.map((state) => (
          <DatePickerRow key={state.id} state={state} />
        ))}
        {timePillStates.map((state) => (
          <TimePillRow key={state.id} id={state.id} value={state.value} use24Hour={state.use24Hour} />
        ))}
      </div>
    </I18nProvider>
  );
}

function tagPopup(fixture: HTMLElement, popup: HTMLElement, id: string) {
  popup.setAttribute("data-testid", `${id}-popup`);
  const [header, weekdays, days, footer] = [...popup.children] as HTMLElement[];
  const [previous, month, next] = [...header.children] as HTMLElement[];
  previous.setAttribute("data-testid", `${id}-previous`);
  month.setAttribute("data-testid", `${id}-month`);
  next.setAttribute("data-testid", `${id}-next`);
  const [year, monthIndex] = FIXED_TODAY.split("-").map(Number);
  const weekStart = 0;
  [...weekdays.children].forEach((cell, index) => cell.setAttribute("data-testid", `${id}-weekday-${(index + weekStart) % 7}`));
  const first = new RealDate(year, monthIndex - 1, 1);
  const lead = (first.getDay() - weekStart + 7) % 7;
  [...days.children].forEach((cell, index) => {
    const date = new RealDate(year, monthIndex - 1, 1 - lead + index);
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    cell.setAttribute("data-testid", `${id}-day-${iso}`);
  });
  const [weekday, today] = [...footer.children] as HTMLElement[];
  weekday.setAttribute("data-testid", `${id}-weekday`);
  today.setAttribute("data-testid", `${id}-today`);
  const positioner = popup.parentElement;
  if (positioner) fixture.appendChild(positioner);
}

export function DateTimeOpenFixture() {
  freezeToday();
  const box = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const root = box.current;
    const trigger = root?.querySelector("button");
    if (!root || !trigger) return;
    trigger.click();
    let frame = 0;
    const settle = () => {
      const popup = document.querySelector<HTMLElement>('[role="dialog"]');
      if (!popup || popup.children.length < 4) {
        frame = requestAnimationFrame(settle);
        return;
      }
      tagPopup(root, popup, openDatePickerState.id);
      tagTrigger(root, openDatePickerState.id);
    };
    frame = requestAnimationFrame(settle);
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <I18nProvider>
      <div ref={box} style={{ display: "flex", alignItems: "flex-start", padding: 16, width: 320, height: 420, boxSizing: "border-box" }}>
        <StatefulDatePicker state={openDatePickerState} />
      </div>
    </I18nProvider>
  );
}

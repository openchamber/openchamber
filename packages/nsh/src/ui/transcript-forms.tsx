import { computed, effect, signal, View, windowSize } from "nsh";
import type { JSX, ViewRef } from "nsh";

import type { FormRequest } from "@/lib/opencode/model";
import type { RecoveredQuestion } from "@/sync/recoverable-questions";

import { phoneSurface } from "../host/phone-surface";
import { inputColumnWidth } from "./chat-column-width";
import { composerColumnPadding } from "./composer-floating-panel";
import { FormCard } from "./form-card";
import type { FormCardProps } from "./form-card";

export type TranscriptFormsProps = {
  sessionId: string;
  directory?: string;
  forms?: readonly FormRequest[];
  recovered?: readonly RecoveredQuestion[];
  onWaitingBlock?: (id: string, ref: ViewRef) => void;
  card?: (form: FormRequest, recovered?: RecoveredQuestion) => Omit<FormCardProps, "form" | "recovered" | "directory" | "inChat" | "testID">;
  testID?: string;
};

const waitingId = (form: FormRequest) => `${form.sessionID}/${form.id}`;

function WaitingBlock(props: {
  id: string;
  onWaitingBlock?: TranscriptFormsProps["onWaitingBlock"];
  testID?: string;
  children?: JSX.Element;
}) {
  const ref = signal<ViewRef | null>(null);
  let announced = false;
  effect(() => {
    const node = ref();
    if (node && !announced && props.onWaitingBlock) {
      announced = true;
      props.onWaitingBlock(props.id, node);
    }
  });
  const width = signal(0);
  const padding = () => composerColumnPadding(Math.min(windowSize().width, phoneSurface() ? 1023 : Infinity), width());
  return (
    <View testID={props.testID} ref={(node) => ref.set(node)} class="w-full items-center" onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <View class="w-full" style={{ maxWidth: inputColumnWidth(), paddingHorizontal: padding() }}>{props.children}</View>
    </View>
  );
}

export function TranscriptForms(props: TranscriptFormsProps) {
  const entries = computed(() => [
    ...(props.forms ?? []).map((form) => ({ form, recovered: undefined })),
    ...(props.recovered ?? []).map((recovered) => ({ form: recovered.form, recovered })),
  ]);
  return (
    <Each of={entries()} key={({ form, recovered }) => `${recovered ? "recovered" : "pending"}:${waitingId(form)}`}>
      {(entry) => {
        const id = () => waitingId(entry().form);
        const testID = () => props.testID ? `${props.testID}-${id()}` : undefined;
        return (
          <WaitingBlock id={id()} testID={testID()} onWaitingBlock={props.onWaitingBlock}>
            <FormCard
              {...props.card?.(entry().form, entry().recovered)}
              form={entry().form}
              recovered={entry().recovered}
              inChat
              directory={props.directory}
              testID={testID() ? `${testID()}-card` : undefined}
            />
          </WaitingBlock>
        );
      }}
    </Each>
  );
}

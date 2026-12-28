import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { RepositoryReferenceReviewer } from "@/lib/api/types";

import { oneLine } from "../lib/one-line";
import { t } from "../lib/i18n";
import { RowPerson } from "./reference-picker-row";

export type MetaRowProps = {
  label: string;
  children: JSX.Element;
  testID?: string;
};

export type ReferenceAssigneesRowProps = {
  control?: JSX.Element;
  assignees: readonly RepositoryReferenceReviewer[];
  testID?: string;
};

export type LoadErrorProps = {
  error: string;
};

const META_TEXT = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";

export function MetaRow(props: MetaRowProps) {
  return (
    <>
      <Text testID={props.testID && `${props.testID}-label`} class={META_TEXT}>
        {props.label}
      </Text>
      <View testID={props.testID && `${props.testID}-value`} class={`min-w-0 ${META_TEXT}`}>
        {() => {
          const value = props.children;
          if (value == null || value === true || value === false || value === "") return null;
          return Object(value) === value ? value : <Text>{value}</Text>;
        }}
      </View>
    </>
  );
}

export function ReferenceAssigneesRow(props: ReferenceAssigneesRowProps) {
  const brokenAvatars = signal<ReadonlyMap<string, string>>(new Map());
  const startsWithAvatar = () => {
    const first = props.assignees[0];
    return !!first?.avatarUrl && first.avatarUrl !== brokenAvatars().get(first.id);
  };
  return (
    <MetaRow testID={props.testID} label={t("sourceBoard.assignees.label")}>
      {props.control ?? (
        <View class={`min-w-0 ${startsWithAvatar() ? "min-h-[1.375rem]" : "min-h-[1.125rem]"}`}>
          <View class="min-w-0 flex-row flex-wrap items-center gap-x-2 gap-y-1">
            <Each of={props.assignees} key={(person) => person.id}>{(person) => (
              <View
                testID={props.testID && `${props.testID}-person-${person().id}`}
                class="min-h-[1.125rem] min-w-0 max-w-full"
              >
                <RowPerson name={person().login} avatarUrl={person().avatarUrl}
                  onAvatarError={(url) => brokenAvatars.set(new Map(brokenAvatars()).set(person().id, url))} />
              </View>
            )}</Each>
          </View>
        </View>
      )}
    </MetaRow>
  );
}

export function LoadError(props: LoadErrorProps) {
  return <Text class="text-status-error-text">{t("references.picker.error.load", { error: oneLine(props.error) })}</Text>;
}

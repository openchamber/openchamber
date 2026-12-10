import { Text, View } from "nsh";
import { Spinner } from "./spinner";
import { t } from "../lib/i18n";
import { cx } from "./class-names";

export type AutocompleteLoadingRowProps = {
  testID?: string;
};

export type AutocompleteRowDetailProps = {
  scope?: AutocompleteScope | null;
  extension?: string;
  description?: string | null;
  testID?: string;
};

export type AutocompleteScope = 'user' | 'project' | 'opencode' | 'openchamber';

const SCOPE_TONE = {
  project: "bg-status-info/12 text-status-info/70 border-status-info/24",
  user: "bg-status-success/12 text-status-success/70 border-status-success/24",
  other: "bg-surface-muted text-muted-foreground border-interactive-border/60",
} as const;

const SCOPE_LABEL = {
  user: 'chat.autocomplete.scope.user',
  project: 'chat.autocomplete.scope.project',
  opencode: 'chat.autocomplete.scope.opencode',
  openchamber: 'chat.autocomplete.scope.openchamber',
} as const;

export function AutocompleteLoadingRow(props: AutocompleteLoadingRowProps) {
  return () => {
    return (
      <View
        testID={props.testID}
        class="flex items-center px-2 py-1.5 text-[13.5px] leading-[20px] text-muted-foreground"
      >
        <View class="flex h-[1lh] items-center">
          <Spinner class="size-3.5" accessibilityLabel={t('common.loading')} />
        </View>
      </View>
    );
  };
}

export function AutocompleteRowDetail(props: AutocompleteRowDetailProps) {
  return () => {
    const { scope, extension, description } = props;
    const text = description?.replace(/\s+/g, ' ').trim();
    const label = extension ?? (scope ? t(SCOPE_LABEL[scope]) : null);
    return (
      <>
        <Text class="min-w-0 flex-1 truncate font-normal text-muted-foreground">{text}</Text>
        {label ? (
                <Text
                  class={cx(
                              "max-w-32 shrink-0 truncate rounded border px-1.5 py-1 text-[0.625rem] font-bold uppercase leading-none tracking-tight",
                              scope === "project" ? SCOPE_TONE.project : scope === "user" ? SCOPE_TONE.user : SCOPE_TONE.other,
                            )}
                >
                  {label}
                </Text>
              ) : null}
      </>
    );
  };
}

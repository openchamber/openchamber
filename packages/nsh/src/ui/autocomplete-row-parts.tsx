import { Text, View } from "nsh";
import { Spinner } from "./spinner";
import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { scaled, textLine } from "./root-size";

export type AutocompleteLoadingRowProps = {
  testID?: string;
  mobile?: boolean;
};

export type AutocompleteRowDetailProps = {
  scope?: AutocompleteScope | null;
  extension?: string;
  description?: string | null;
  testID?: string;
};

export type AutocompleteScope = 'user' | 'project' | 'opencode' | 'openchamber';

/** React's `typography-ui-label` on a phone: the root 16px with a 23px line (`round(1.45em)`), so a 6px-padded row is 35px tall. Elsewhere 13.5/20, a 32px row. */
export const autocompleteRowText = (mobile: boolean) => (mobile ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]");
export const autocompleteRowLineHeight = (mobile: boolean) => (mobile ? "h-[1.4375rem]" : "h-5");
export const autocompleteRowHeight = (mobile: boolean) => scaled(12) + textLine(mobile ? 23 : 20);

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
        class={`flex items-center px-2 py-1.5 ${autocompleteRowText(props.mobile === true)} text-muted-foreground`}
      >
        <View class={`flex ${autocompleteRowLineHeight(props.mobile === true)} items-center`}>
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

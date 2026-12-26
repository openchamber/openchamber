import { Image, Text, View } from "nsh";

import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { useSourceControlProvider } from "@/lib/source-control/providers/registry";

import { t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { cx } from "./class-names";
import { icons } from "./icons";

export type ChangeRequestDiffUnavailableProps = {
  provider: string | null;
  className?: string;
  descriptor?: Pick<SourceControlProviderDescriptor, "label"> & {
    terminology: Pick<SourceControlProviderDescriptor["terminology"], "changeRequest">;
  };
  testID?: string;
};

export function ChangeRequestDiffUnavailable(props: ChangeRequestDiffUnavailableProps) {
  const registered = useHook(() => useSourceControlProvider(props.provider));
  const message = () => {
    const descriptor = props.descriptor ?? registered();
    const key = changeRequestCopy("pullRequestComparison.diffUnavailable", descriptor.terminology.changeRequest);
    return t(key, { provider: descriptor.label }).replace(/[ \t\n\r\f]+/g, " ").replace(/^ | $/g, "");
  };

  return (
    <View
      testID={props.testID}
      class={cx("flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center", props.className)}
    >
      <Image
        testID={props.testID ? `${props.testID}-icon` : undefined}
        src={icons["git-pull-request"]}
        accessibilityElementsHidden
        class="tint-current size-6 text-muted-foreground"
      />
      <Text
        testID={props.testID ? `${props.testID}-text` : undefined}
        class="max-w-sm text-center text-[12.5px] leading-[18px] text-muted-foreground antialiased"
      >
        {message()}
      </Text>
    </View>
  );
}

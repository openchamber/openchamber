import { Image, Text } from "nsh";

import type { useMachineProviderLogo } from "@/hooks/useMachineProviderLogo";

import { t } from "../lib/i18n";
import { ProviderLogoImageControl } from "./provider-logo-image-control";

export type MachineProviderLogoControlProps = Partial<ReturnType<typeof useMachineProviderLogo>> & {
  testID?: string;
};

export function MachineProviderLogoControl(props: MachineProviderLogoControlProps) {
  return (
    <>
      <ProviderLogoImageControl
        testID={props.testID}
        preview={props.preview
          ? <Image src={props.preview} class="size-5 object-contain" accessibilityElementsHidden />
          : null}
        exists={props.exists ?? false}
        busy={props.busy ?? false}
        onPick={(file: File) => void props.save?.(file)}
        onRemove={() => void props.save?.()}
      />
      {props.failed ? (
        <Text
          testID={props.testID ? `${props.testID}-error` : undefined}
          role="alert"
          class="text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
        >
          {t("common.unavailable")}
        </Text>
      ) : null}
    </>
  );
}

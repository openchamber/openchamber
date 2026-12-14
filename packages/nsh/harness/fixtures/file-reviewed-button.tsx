import { host, platform, signal, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import arabic from "../../src/lib/i18n/catalogs/ar.json";
import { FileReviewedButton } from "../../src/ui/file-reviewed-button";
import { fileReviewedButtonStates } from "../../src/ui/file-reviewed-button.states";
import type { FileReviewedButtonState } from "../../src/ui/file-reviewed-button.states";
import { probe } from "../probe";

function ReviewFrame({ id, direction, width, props }: FileReviewedButtonState) {
  const reviewed = signal(props.reviewed);
  const toggle = probe(`${id}:onToggle`);
  return (
    <View
      testID={`${id}-frame`}
      class="flex-row items-start"
      style={{ direction, width }}
      focusable={false}
      onPress={probe(`${id}:parentPress`)}
    >
      <FileReviewedButton
        {...props}
        testID={id}
        reviewed={reviewed()}
        onToggle={() => {
          toggle();
          reviewed.set(!reviewed());
        }}
      />
    </View>
  );
}

export function FileReviewedButtonFixture() {
  addTranslations({
    ar: {
      "diffView.actions.markReviewed": arabic["diffView.actions.markReviewed"],
      "diffView.actions.unmarkReviewed": arabic["diffView.actions.unmarkReviewed"],
      "diffView.reviewed.label": arabic["diffView.reviewed.label"],
    },
  });
  setLocale("ar");
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-12 pb-4 pt-12 text-foreground antialiased" style={{ direction: "ltr" }}>
      {fileReviewedButtonStates.map((state) => <ReviewFrame {...state} />)}
    </View>
  );
}

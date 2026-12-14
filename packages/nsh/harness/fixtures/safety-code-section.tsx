import { Clipboard, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { SafetyCodeSection } from "../../src/ui/safety-code-section";
import { safetyCodeFeedbackId, safetyCodeFixtureLocale, safetyCodeQrText, safetyCodeSectionColumns } from "../../src/ui/safety-code-section.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";
import qr from "./safety-code-section-qr.png";

const qrDataUrl = { text: safetyCodeQrText, url: qr.url };

export function SafetyCodeSectionFixture() {
  void showLocale(safetyCodeFixtureLocale);
  return () => locale() === safetyCodeFixtureLocale ? (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {safetyCodeSectionColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map(({ id, width, direction, props, qr, copyFails }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <SafetyCodeSection
                {...props}
                testID={id}
                qrDataUrl={qr === "absent" ? null : qrDataUrl}
                copyTextToClipboard={async (text) => {
                  probe(`copy:${id}:${text}`)();
                  return { ok: !copyFails && (await Clipboard.writeText(text)) !== "failed" };
                }}
              />
            </View>
          ))}
        </View>
      ))}
      <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": safetyCodeFeedbackId }} />
    </View>
  ) : null;
}

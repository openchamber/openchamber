import { host, platform, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { PdfArtifact } from "../../src/ui/pdf-artifact";
import { openPdfFor, PDF_DOWNLOAD_KEY, pdfArtifactStates } from "../../src/ui/pdf-artifact.states";
import { probe } from "../probe";

export function PdfArtifactFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const unmountable = host.params.unmount === "1";
  const unmounted = signal(false);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {unmountable ? (
        <Button testID="pdf-artifact-unmount" variant="outline" size="sm" onPress={() => unmounted.set(true)} label="Unmount" />
      ) : null}
      {pdfArtifactStates.map(({ id, width, height, direction, kind, props }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          {() =>
            unmounted() ? null : (
              <PdfArtifact
                testID={id}
                {...props}
                pdfViewerEnabled={kind === "viewer"}
                openPdf={async (url) => {
                  probe(`${id}:open:${url}`)();
                  const opened = await openPdfFor(kind)();
                  return {
                    promise: opened.promise,
                    destroy: async () => {
                      probe(`${id}:destroy`)();
                      await opened.destroy();
                    },
                  };
                }}
                download={
                  <Button testID={`${id}-download`} variant="outline" size="sm" onPress={probe(`${id}:download`)} label={t(PDF_DOWNLOAD_KEY)} />
                }
              />
            )
          }
        </View>
      ))}
    </View>
  );
}

import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { AccountBrowserStep } from "../../src/ui/account-browser-step";
import {
  accountBrowserStepColumns,
  cancelledView,
  expectedProblemKeys,
  expectedTunnelProblemKeys,
  fixtureLocale,
  sampleQrLink,
  workingView,
} from "../../src/ui/account-browser-step.states";
import { probe } from "../probe";
import qrImage from "./account-browser-step-qr.png";

type Frame = (typeof accountBrowserStepColumns)[number][number];

function StepFrame({ frame }: { frame: Frame }) {
  const { id, width, direction, tunnel } = frame;
  const view = signal(frame.view);
  const recordRetry = probe(`${id}-retry`);
  const recordCancel = probe(`${id}-cancel`);
  const problemMessageKey = () => {
    const current = view();
    return current?.kind === "problem" ? (tunnel ? expectedTunnelProblemKeys : expectedProblemKeys)[current.reason] : undefined;
  };
  const retry = () => {
    recordRetry();
    view.set(workingView);
  };
  const cancel = () => {
    recordCancel();
    view.set(cancelledView);
  };

  return (
    <View testID={`${id}-frame`} class="shrink-0" style={{ width, direction }}>
      <AccountBrowserStep
        testID={id}
        step={{ view: view(), retry, cancel }}
        tunnel={tunnel}
        qrDataUrl={{ link: sampleQrLink, url: qrImage.url }}
        problemMessageKey={problemMessageKey()}
      />
    </View>
  );
}

export function AccountBrowserStepFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale(fixtureLocale).then((shown) => ready.set(shown));

  return () => ready() ? (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {accountBrowserStepColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((frame) => <StepFrame frame={frame} />)}
        </View>
      ))}
    </View>
  ) : null;
}

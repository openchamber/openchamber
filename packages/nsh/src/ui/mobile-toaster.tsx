import { safeAreaInsets } from "nsh";

import { direction, t } from "../lib/i18n";
import { Toaster } from "./sonner";

export type MobileToasterProps = {
  safeAreaTop?: number;
  visualViewportOffsetTop?: number;
};

export function MobileToaster(props: MobileToasterProps = {}) {
  const insets = safeAreaInsets();
  const offset = () => {
    const pan = props.visualViewportOffsetTop ?? 0;
    return 16 + (props.safeAreaTop ?? insets().top) + (Number.isFinite(pan) ? Math.max(0, Math.round(pan)) : 0);
  };

  return (
    <Toaster
      position="top-center"
      layout="banner"
      offset={offset()}
      rtl={direction() === "rtl"}
      closeLabel={t("dialog.common.actions.close")}
    />
  );
}

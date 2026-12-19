import { computed, untracked } from "nsh";

import { parseAccountLoginStatus, problemKey } from "@/components/auth/accountSignInText";
import { useAccountBrowserStep } from "@/hooks/useAccountBrowserStep";
import { useAccountLoginError } from "@/hooks/useAccountLoginError";
import { useQrDataUrl } from "@/hooks/useQrDataUrl";
import { browserKeysSupported } from "@/lib/account/browserKeys";
import { accountSignInUrl, isTerminalProblem } from "@/lib/account/browserLogin";
import { pageWindow } from "@/lib/pageWindow";

import { t } from "../../lib/i18n";
import { status as connection } from "../../sources/desktop-data";
import { useHook } from "../../state/hooks/use-hook";
import { AccountSignIn } from "../../ui/account-sign-in";

type Reported = { available?: boolean; ended?: string } | undefined;

const startSignIn = () => {
  const { pathname, search, hash } = pageWindow().location;
  void accountSignInUrl(`${pathname}${search}${hash}`).then((url) => pageWindow().location.assign(url));
};

export function WebAccountSignIn(props: { reported: Reported; tunnel: boolean }) {
  const ownServer = untracked(() => new URL(connection().server).origin === pageWindow().location.origin);
  const status = computed(() => parseAccountLoginStatus(props.reported));
  const loginError = useHook(useAccountLoginError);
  const step = useHook(() => useAccountBrowserStep(status().browserRemoved, status().available && ownServer));
  const link = computed(() => {
    const view = step().view;
    return view?.kind === "code" && !view.match ? view.link : null;
  });
  const qr = useHook(() => useQrDataUrl(link()));
  const problem = computed(() => {
    const view = step().view;
    return view?.kind === "problem" ? problemKey(view.reason, props.tunnel) : undefined;
  });
  return (
    <AccountSignIn
      testID="session-auth-account"
      reported={props.reported}
      tunnel={props.tunnel}
      status={status()}
      ownServer={ownServer}
      loginError={loginError()}
      browserStep={step()}
      browserStepTerminal={isTerminalProblem(step().view)}
      problemMessage={problem() ? t(problem() ?? "sessionAuth.account.error.unavailable") : null}
      problemMessageKey={problem()}
      qrDataUrl={link() && qr() ? { link: link() ?? "", url: qr() ?? "" } : null}
      browserKeysSupported={browserKeysSupported()}
      onStartSignIn={startSignIn}
    />
  );
}

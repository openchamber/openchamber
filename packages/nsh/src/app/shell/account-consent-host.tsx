import { useAccountConsentRequest } from "@/hooks/useAccountConsentRequest";

import { useHook } from "../../state/hooks/use-hook";
import { AccountConsentPrompt } from "../../ui/account-consent-prompt";

export function AccountConsentHost(props: { testID?: string }) {
  const request = useHook(() => useAccountConsentRequest());
  return (
    <AccountConsentPrompt
      testID={props.testID}
      current={request().current}
      answering={request().answering}
      failed={request().failed}
      answer={(id, allow) => request().answer(id, allow)}
    />
  );
}

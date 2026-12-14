import { host, View } from "nsh";

import { AccountSignIn } from "../../src/ui/account-sign-in";
import { accountSignInStates } from "../../src/ui/account-sign-in.states";
import { probe } from "../probe";

export function AccountSignInFixture() {
  const loginError = host.params.error ? String(host.params.error) : null;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {accountSignInStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <AccountSignIn
            testID={state.id}
            reported={state.reported}
            tunnel={state.tunnel}
            status={{ available: state.reported?.available === true, browserRemoved: state.reported?.ended === "browser_removed" }}
            loginError={loginError}
            browserKeysSupported={host.params.keys !== "none"}
            onStartSignIn={probe(`${state.id}:sign-in`)}
          />
        </View>
      ))}
    </View>
  );
}

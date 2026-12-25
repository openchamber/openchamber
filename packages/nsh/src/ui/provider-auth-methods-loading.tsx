import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { ProviderAuthMethodCards } from "./provider-auth-method-cards";

export type ProviderAuthMethodsLoadingProps = {
  integrationId: string;
  canAdd: boolean;
  testID?: string;
};

const NO_CREDENTIALS: [] = [];

const ignore = () => {};

const ignoreKey = async () => {};

export function ProviderAuthMethodsLoading(props: ProviderAuthMethodsLoadingProps) {
  return (
    <View testID={props.testID} class="grid">
      <View
        class="col-start-1 row-start-1 min-w-0"
        style={{ visibility: "hidden", pointerEvents: "none" }}
        accessibilityElementsHidden
        disabled
      >
        <ProviderAuthMethodCards
          integrationId={props.integrationId}
          showApiKey
          keyMethod={undefined}
          signInIntegrationId={props.integrationId}
          signInMethods={NO_CREDENTIALS}
          credentials={NO_CREDENTIALS}
          canAdd={props.canAdd}
          directory={null}
          connectKey={ignoreKey}
          onKeySaved={ignore}
          onSignedIn={ignore}
        />
      </View>
      <Text class="col-start-1 row-start-1 w-full self-start py-1.5 text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
        {t("settings.providers.page.auth.loadingMethods")}
      </Text>
    </View>
  );
}

import { Text, View } from "nsh";
import { Spinner } from "./spinner";
import { t } from "../lib/i18n";

export type SpacePreparingProps = {
  testID?: string;
};

export function SpacePreparing(props: SpacePreparingProps) {
  return () => {
    return (
      <View
        testID={props.testID}
        class="flex h-full items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground"
      >
        <Spinner class="h-4 w-4" />
        <Text class="min-w-0 shrink">{t('spaces.draft.preparing')}</Text>
      </View>
    );
  };
}

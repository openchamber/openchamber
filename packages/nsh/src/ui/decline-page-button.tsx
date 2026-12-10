import { Button } from "./button";
import { t } from "../lib/i18n";

export type DeclinePageButtonProps = {
  onDecline: () => void;
  disabled: boolean;
  testID?: string;
};

export function DeclinePageButton(props: DeclinePageButtonProps) {
  return () => {
    const { onDecline, disabled } = props;
    return (
      <Button
        testID={props.testID}
        variant="secondary"
        class="w-fit"
        disabled={disabled}
        onPress={onDecline}
        label={t('chat.htmlRender.decline')}
      />
    );
  };
}

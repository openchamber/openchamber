import { cleanup, Image, keymap, View } from "nsh";
import { openUrl } from "../host/open-url";
import { icons } from "./icons";

export type LinkedItemOpenControlProps = {
  url: string;
  isExternalHttpUrl?: boolean;
  openAppLinkWithConfirmation?: (url: string) => void | Promise<void>;
  openExternalUrl?: (url: string) => void;
  testID?: string;
};

export function LinkedItemOpenControl(props: LinkedItemOpenControlProps) {
  let releaseSpace: (() => void) | undefined;
  const clearSpaceBinding = () => {
    releaseSpace?.();
    releaseSpace = undefined;
  };
  cleanup(clearSpaceBinding);

  const activate = () => {
    if (props.isExternalHttpUrl) {
      if (props.openExternalUrl) props.openExternalUrl(props.url);
      else void openUrl(props.url);
    } else {
      void props.openAppLinkWithConfirmation?.(props.url);
    }
  };

  return (
    <View
      testID={props.testID}
      role={props.isExternalHttpUrl ? "link" : "button"}
      class="h-3.5 w-3.5 shrink-0 text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
      onFocus={() => {
        if (!props.isExternalHttpUrl) return;
        clearSpaceBinding();
        releaseSpace = keymap.bind(
          { space: () => {}, "shift+space": () => {} },
          { forFocus: true, when: "always", overFocused: true },
        );
      }}
      onBlur={clearSpaceBinding}
      onPress={activate}
    >
      <Image src={icons["external-link"]} accessibilityElementsHidden class="h-3.5 w-3.5 tint-current" />
    </View>
  );
}

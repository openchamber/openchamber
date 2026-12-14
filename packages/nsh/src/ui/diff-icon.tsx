import { Image, View } from "nsh";
import { icons } from "./icons";

export type DiffViewIconProps = {
  class?: string;
  testID?: string;
};

export function DiffViewIcon(props: DiffViewIconProps) {
  return () => {
    const { class: className = 'h-5 w-5' } = props;
    return (
      <View
        testID={props.testID}
        accessibilityElementsHidden
        class={`relative inline-block overflow-hidden rounded-[2px] ${className}`}
      >
        <View class="absolute inset-s-[20%] top-[20%] h-[60%] w-[25%] bg-status-error/25" />
        <View class="absolute inset-e-[20%] top-[20%] h-[60%] w-[25%] bg-status-success/25" />
        <Image
          src={icons["layout-column"]}
          accessibilityElementsHidden
          class="tint-current absolute inset-0 h-full w-full"
        />
      </View>
    );
  };
}

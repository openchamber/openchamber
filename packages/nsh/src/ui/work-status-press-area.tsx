import { signal, View } from "nsh";
import { useDeviceInfo } from "@/lib/device";

import { useHook } from "../state/hooks/use-hook";

export const PRESS_HEIGHT = 36;

export function useSmallTouchScreen() {
  const device = useHook(() => useDeviceInfo());
  return () => {
    const { isDesktop, hasTouchInput, screenWidth } = device();
    return hasTouchInput && !isDesktop && screenWidth <= 1024;
  };
}

export function usePressArea() {
  const smallTouch = useSmallTouchScreen();
  const height = signal(0);
  const overhang = () => smallTouch() && height() > 0 ? Math.max(0, PRESS_HEIGHT - height()) : 0;
  return {
    onLayout: ({ bounds }: { bounds: { size: { height: number } } }) => height.set(bounds.size.height),
    overhang,
    hitSlop: () => overhang() > 0 ? { bottom: overhang() } : undefined,
  };
}

export function PressOverhang(props: { class: string; height: number; onPress: () => void; testID?: string }) {
  return () => props.height > 0
    ? <View testID={props.testID} accessibilityElementsHidden focusable={false} class={`absolute inset-x-0 cursor-pointer ${props.class}`} style={{ height: props.height }} onPress={props.onPress} />
    : null;
}

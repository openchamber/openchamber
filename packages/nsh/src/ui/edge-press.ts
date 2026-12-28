import { pressedNothing, pressEnded } from "../desktop/first-keys";

export const edgePress = { focusable: false, onPress: () => undefined, onPressDown: pressedNothing, onPressUp: pressEnded } as const;

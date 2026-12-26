import { computed } from "nsh";
import type { JSX } from "nsh";

export const childrenMadeOnce = (props: { children: JSX.Element }) => computed(() => props.children);

import { context } from "nsh";
import type { Accessor } from "nsh";

export const WalkthroughFileKeyContext = context<Accessor<string | null | undefined>>(() => undefined);

import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";

import { select } from "../../state/bind";

export const chatActionUnavailable = select(useConnectionRecoveryStore, (state) => state.actionsUnavailable);

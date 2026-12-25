import { createContext, useContext } from "react";
import type { MobileAppActions } from "@/apps/MobileAppScope";

export const DedicatedMobileAppContext = createContext<MobileAppActions | null>(null);

export const useMobileAppActions = (): MobileAppActions | null => useContext(DedicatedMobileAppContext);

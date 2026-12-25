import "./shell-app";

import { useSessionTabsStore } from "@/stores/useSessionTabsStore";
import { useUIStore } from "@/stores/useUIStore";

import { SESSION_A, SESSION_B } from "./shell-keys";

useUIStore.setState({ sessionTabsEnabled: true });
useSessionTabsStore.setState({ tabIds: [SESSION_A, SESSION_B] });

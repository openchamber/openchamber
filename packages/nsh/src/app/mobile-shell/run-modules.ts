import type { MultirunModules } from "../multirun/modules";
import { realMultirunModules } from "../multirun/real-modules";

// The phone's run overview takes the desktop's modules without Keep and Add model: both reach
// session-actions (worktree archive, optimistic send) and could half-apply until they run through
// native calls (Data.start for a lane, native archive and delete).
const { keepRunMember: _keep, addLaneToRun: _addLane, ...phoneModules } = realMultirunModules;
export const RUN_MODULES: MultirunModules = phoneModules;

import { refuseSpaceModel } from "@/components/chat/composer/input/refuseSpaceModel";
import { traitsOf } from "@/lib/locations/traits";
import { useRemoteCatalogDirectory } from "@/lib/locations/useRemoteCatalogDirectory";
import { resolveFusionJudge, RunAutoFusion } from "@/lib/multirun/autoFusion";
import { fusionModeFor, NoFusionOutputsError, startRunFusion } from "@/lib/multirun/fusion";
import { keepRunMember } from "@/lib/multirun/keep";
import { loadLaneFirstPrompt } from "@/lib/multirun/laneData";
import { RUN_LAUNCHER_ID } from "@/lib/multirun/launcher";
import { addLaneToRun, archiveRun, askOtherModels, detachFromRun, renameRun } from "@/lib/multirun/runActions";
import { multiRunVariantLabel } from "@/lib/multirun/runs";
import { useLaneSummaries } from "@/lib/multirun/useLaneSummaries";
import { useMultiRun } from "@/lib/multirun/useMultiRuns";
import { modelForSpaceOffer, spaceOfferAllows, useSpaceModelOffer } from "@/lib/spaces/space-model-offer";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { isSessionUnread } from "@/sync/session-unread";

import type { MultirunModules } from "./modules";

export const answerRunActions = { askOtherModels, loadLaneFirstPrompt };

// The modules RunOverview.tsx imports, packages/ui's own. Most are not admitted yet (DOCUMENTATION.md,
// "Unadmitted modules used"); the test build bundles them as React does.
export const realMultirunModules: MultirunModules = {
  useMultiRun,
  multiRunVariantLabel,
  useLaneSummaries,
  loadLaneFirstPrompt,
  keepRunMember,
  fusionModeFor,
  startRunFusion,
  NoFusionOutputsError,
  resolveFusionJudge,
  RunAutoFusion,
  RUN_LAUNCHER_ID,
  addLaneToRun,
  renameRun,
  detachFromRun,
  archiveRun,
  traitsOf,
  useRemoteCatalogDirectory,
  useSpaceModelOffer,
  spaceOfferAllows,
  modelForSpaceOffer,
  refuseSpaceModel,
  useGlobalSessionStatusStore,
  useGlobalBlockingRequestsStore,
  isSessionUnread,
};

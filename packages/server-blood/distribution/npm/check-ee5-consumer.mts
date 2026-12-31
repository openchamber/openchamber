// Additions in ee5b826bb beyond the npm 2.12.1 inventory. Run as a standalone NodeNext consumer.
export { CONTROL_TOOL_DESCRIPTION } from '@openchamber/web/server/lib/agent-tool/action-schema.js';
export { stripImageMetadata } from '@openchamber/web/server/lib/appearance/image-metadata.js';
export {
  entrySchema,
  type DispatchEntry,
  type DispatchRegistration,
  type ParentMessage,
} from '@openchamber/web/server/lib/dispatch-results/dispatch-entry.js';
export {
  createProviderRecovery,
  providerState,
  type Handoff,
} from '@openchamber/web/server/lib/dispatch-results/provider-recovery.js';
export {
  afterIdleSchema,
  createRegistrationRecovery,
  dispatchReceipt,
  sessionIdSchema,
  timeSchema,
} from '@openchamber/web/server/lib/dispatch-results/registration-recovery.js';
export { createLinuxResourceReader } from '@openchamber/web/server/lib/node-self/linux-resources.js';
export {
  createPendingStarts,
  type PendingStart,
  type PendingStarts,
} from '@openchamber/web/server/lib/node-self/pending-starts.js';
export {
  activityOf,
  createResourceReader,
  headroom,
  resourcesSchema,
  type Resources,
} from '@openchamber/web/server/lib/node-self/resources.js';
export {
  NODE_SQUAD_COORDINATOR,
  NODE_SQUAD_COORDINATOR_WAIT,
  NODE_SQUAD_PEERS,
  type LegacySlots,
} from '@openchamber/web/server/lib/node-self/status.js';
export {
  automaticTarget,
  automaticTargetError,
  rejectAutomaticTarget,
} from '@openchamber/web/server/lib/nodes/agent-target.js';
export { draftChoice, type PassedOver } from '@openchamber/web/server/lib/nodes/auto.js';
export { createDraftChooser } from '@openchamber/web/server/lib/nodes/draft-chooser.js';
export { ONLINE_INTERVAL_MS, staleReport, statusSchema } from '@openchamber/web/server/lib/nodes/live-status.js';
export { nodeTimedOut, withinDeadline } from '@openchamber/web/server/lib/nodes/transport.js';
export { scheduleProject } from '@openchamber/web/server/lib/openchamber-control/schedule-input.js';
export {
  connectProviderRecovery,
  recoveryHandoff,
  sessionPayload,
} from '@openchamber/web/server/lib/openchamber-control/session-handoff.js';
export { dispatchWatch } from '@openchamber/web/server/lib/openchamber-control/waits.js';
export { assignment, unitResult } from '@openchamber/web/server/lib/pools/contracts.js';
export { decideForSquad } from '@openchamber/web/server/lib/pools/coordinator-decisions.js';
export {
  NoCoordinatorProgress,
  alertLead,
  beginPass,
  checkPlan,
  coordinator,
  coordinatorInstructions,
  coordinatorPrompt,
  coordinatorTask,
  currentRequest,
  memberInstructions,
  members,
  missingConclusion,
  protectCoordinator,
  reconcileCoordinator,
  requireAnswers,
  reservedForLead,
  resultText,
  startRequest,
} from '@openchamber/web/server/lib/pools/coordinator.js';
export {
  canAnalyze,
  dependenciesFor,
  dependencyMet,
  impossibleDependencies,
  verifierOf,
} from '@openchamber/web/server/lib/pools/dependencies.js';
export { publishTeam, teamFacts } from '@openchamber/web/server/lib/pools/knowledge.js';
export {
  allParked,
  checkWait,
  memberResult,
  needs,
  observeMember,
  parked,
  parkedLines,
  working,
} from '@openchamber/web/server/lib/pools/member-wait.js';
export {
  PeerCheck,
  appendTeamContext,
  markRouted,
  peerMessage,
  peerPrompt,
  routeToLead,
  updateQuestion,
  updateReceipt,
} from '@openchamber/web/server/lib/pools/messaging.js';
export { planChanges, validateAssignments } from '@openchamber/web/server/lib/pools/plan-changes.js';
export { projection, taskTotals } from '@openchamber/web/server/lib/pools/projection.js';
export { occupiedNames, queueReason, queueText, reasonSchema } from '@openchamber/web/server/lib/pools/queue-reasons.js';
export { composeRecords } from '@openchamber/web/server/lib/pools/record-result.js';
export { parkCoordinator, resumeStopped, stopSquad } from '@openchamber/web/server/lib/pools/resume.js';
export {
  batchId,
  batchResult,
  rememberEnding,
  rememberEndings,
  taskEnding,
} from '@openchamber/web/server/lib/pools/task-ending.js';
export {
  coordinatorTitle,
  deriveTitle,
  namePool,
  readable,
  squadTitle,
  taskTitle,
  titleInstruction,
} from '@openchamber/web/server/lib/pools/titles.js';
export { composeResult, manualBatches, unitStatus } from '@openchamber/web/server/lib/pools/unit-result.js';
export {
  LEAD_POLICY_HOOK,
  isLeadSession,
  leadDenied,
  leadPermissions,
  leadRefusal,
  leadTools,
  metadataRefusal,
  preserveControl,
} from '@openchamber/web/server/lib/session-lead/lead-policy.js';
export { proseLanguage, summaryLeak, userLanguage } from '@openchamber/web/server/lib/session-lead/summary.js';
export { continuation, excerpt, resumeStep, type Transcript } from '@openchamber/web/server/lib/watch/continuation.js';
export { storedChoice } from '@openchamber/web/server/lib/watch/contracts.js';
export {
  PROVIDER_TIMEOUT,
  progressEvents,
  providerFailure,
  unanswered,
  type Probe,
  type ProviderStall,
} from '@openchamber/web/server/lib/watch/provider.js';
export { queueSummary } from '@openchamber/web/server/lib/work-board/queue-summary.js';
export { squadDetail, squadItem } from '@openchamber/web/server/lib/work-board/squad-items.js';
export { activeBatches, changeWake, showWakes, type Wakes } from '@openchamber/web/server/lib/work-board/wakes.js';
export { MACHINE_RETRY_MS } from '@openchamber/web/server/lib/workflows/machine-agents.js';

export const DEFAULT_SESSION_GOAL_MAX_AUTO_TURNS = 20;
export const SESSION_GOAL_MAX_AUTO_TURNS_LIMIT = 200;

export const isSessionGoalMaxAutoTurns = (value: number): boolean => (
  Number.isInteger(value) && value >= 1 && value <= SESSION_GOAL_MAX_AUTO_TURNS_LIMIT
);

export type SessionGoalAuditTimeout = 'default' | 'custom' | 'none';
export const DEFAULT_SESSION_GOAL_AUDIT_TIMEOUT_SECONDS = 60;
export const SESSION_GOAL_AUDIT_TIMEOUT_MAX_SECONDS = 3600;

export const isSessionGoalAuditTimeoutSeconds = (value: number): boolean => (
  Number.isInteger(value) && value >= 1 && value <= SESSION_GOAL_AUDIT_TIMEOUT_MAX_SECONDS
);

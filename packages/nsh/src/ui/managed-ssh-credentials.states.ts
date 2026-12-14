import type { GitManagedSshCandidate, GitManagedSshCredential, GitManagedSshResult } from "@/lib/api/types";

export type ManagedSshReply = GitManagedSshResult | "pending" | "fail";

export type ManagedSshReplySequence = ManagedSshReply | readonly ManagedSshReply[];

export type ManagedSshReplies = {
  inventory: ManagedSshReplySequence;
  discover?: ManagedSshReplySequence;
  import?: ManagedSshReplySequence;
};

const isSequence = (value: ManagedSshReplySequence): value is readonly ManagedSshReply[] => Array.isArray(value);

export function managedSshReplyAt(sequence: ManagedSshReplySequence | undefined, call: number): ManagedSshReply | undefined {
  if (sequence === undefined || !isSequence(sequence)) return sequence;
  return sequence[Math.min(call, sequence.length - 1)];
}

export type ManagedSshCredentialsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  selection: string;
  replies: ManagedSshReplies | null;
  props: {
    disabled?: boolean;
  };
};

const READY_KEY: GitManagedSshCredential = {
  credentialId: "ocgit:v1:ssh:a2V5X29uZQ",
  label: "SSH",
  fingerprint: `SHA256:${"a".repeat(43)}`,
  capability: { status: "ready" },
};
const UNREADABLE_KEY: GitManagedSshCredential = {
  credentialId: "ocgit:v1:ssh:dW5yZWFkYWJsZQ",
  label: "deploy",
  fingerprint: `SHA256:${"c".repeat(43)}`,
  capability: { status: "unavailable", reason: "unreadable" },
};
const CHANGED_KEY: GitManagedSshCredential = {
  credentialId: "ocgit:v1:ssh:Y2hhbmdlZA",
  label: "work laptop key for the infrastructure repositories",
  fingerprint: `SHA256:${"d".repeat(43)}`,
  capability: { status: "unavailable", reason: "fingerprint-mismatch" },
};
const LONG_KEY: GitManagedSshCredential = {
  credentialId: "ocgit:v1:ssh:bG9uZw",
  label: "personal key for the company's GitHub Enterprise and the release mirrors",
  fingerprint: `SHA256:${"f".repeat(43)}`,
  capability: { status: "ready" },
};
const CANDIDATE: GitManagedSshCandidate = {
  candidateId: "ssh_candidate_one",
  label: "id_ed25519",
  fingerprint: `SHA256:${"b".repeat(43)}`,
  capability: { status: "ready" },
};
const SECOND_CANDIDATE: GitManagedSshCandidate = {
  candidateId: "ssh_candidate_two",
  label: "id_ecdsa_github_enterprise_deploy",
  fingerprint: `SHA256:${"e".repeat(43)}`,
  capability: { status: "ready" },
};
const UNREADABLE_CANDIDATE: GitManagedSshCandidate = {
  label: "id_rsa",
  capability: { status: "unavailable", reason: "insecure-permissions" },
};
const UNREADABLE_FILE: GitManagedSshCandidate = {
  label: "id_dsa",
  capability: { status: "unavailable", reason: "unreadable" },
};
const ENCRYPTED_FILE: GitManagedSshCandidate = {
  label: "id_ed25519_encrypted",
  capability: { status: "unavailable", reason: "encrypted-or-unverifiable" },
};
const UNVERIFIABLE_KEY: GitManagedSshCredential = {
  credentialId: "ocgit:v1:ssh:dW52ZXJpZmlhYmxl",
  label: "backup",
  fingerprint: `SHA256:${"g".repeat(43)}`,
  capability: { status: "unavailable", reason: "encrypted-or-unverifiable" },
};
const IMPORTED_KEY: GitManagedSshCredential & { capability: { status: "ready" } } = {
  credentialId: "ocgit:v1:ssh:aW1wb3J0ZWQ",
  label: "SSH",
  fingerprint: CANDIDATE.fingerprint,
  capability: { status: "ready" },
};

const AVAILABLE: GitManagedSshResult = { status: "available", credentials: [READY_KEY, UNREADABLE_KEY] };
const DISCOVERED: GitManagedSshResult = { status: "discovered", candidates: [CANDIDATE, UNREADABLE_CANDIDATE], truncated: false };
const IMPORTED: GitManagedSshResult = { status: "imported", credentials: [READY_KEY, IMPORTED_KEY], selectedCredential: IMPORTED_KEY };
const FLOW: ManagedSshReplies = { inventory: AVAILABLE, discover: DISCOVERED, import: IMPORTED };
const rejected = (reason: "candidate-expired" | "candidate-changed" | "fingerprint-mismatch" | "candidate-unavailable" | "inventory-full"): GitManagedSshResult => ({ status: "rejected", reason });

export const managedSshCredentialsStates: readonly ManagedSshCredentialsState[] = [
  { id: "managed-ssh-credentials-loading", width: 420, direction: "ltr", selection: "", replies: { inventory: "pending" }, props: {} },
  { id: "managed-ssh-credentials-ready", width: 420, direction: "ltr", selection: READY_KEY.credentialId, replies: FLOW, props: {} },
  { id: "managed-ssh-credentials-unselected", width: 420, direction: "ltr", selection: "", replies: FLOW, props: {} },
  { id: "managed-ssh-credentials-empty", width: 420, direction: "ltr", selection: "", replies: { inventory: { status: "available", credentials: [] } }, props: {} },
  { id: "managed-ssh-credentials-error", width: 420, direction: "ltr", selection: "", replies: { inventory: ["fail", AVAILABLE] }, props: {} },
  { id: "managed-ssh-credentials-unsupported", width: 420, direction: "ltr", selection: "", replies: { inventory: { status: "unsupported", reason: "host-setup-required" } }, props: {} },
  { id: "managed-ssh-credentials-no-api", width: 420, direction: "ltr", selection: "", replies: null, props: {} },
  { id: "managed-ssh-credentials-discovered", width: 420, direction: "ltr", selection: "", replies: { ...FLOW, inventory: DISCOVERED }, props: {} },
  { id: "managed-ssh-credentials-truncated", width: 420, direction: "ltr", selection: "", replies: { inventory: { status: "discovered", candidates: [CANDIDATE, SECOND_CANDIDATE], truncated: true } }, props: {} },
  { id: "managed-ssh-credentials-discovered-empty", width: 420, direction: "ltr", selection: "", replies: { inventory: { status: "discovered", candidates: [], truncated: false } }, props: {} },
  { id: "managed-ssh-credentials-rejected", width: 420, direction: "ltr", selection: "", replies: { inventory: rejected("inventory-full") }, props: {} },
  { id: "managed-ssh-credentials-rejected-expired", width: 420, direction: "ltr", selection: "", replies: { inventory: rejected("candidate-expired") }, props: {} },
  { id: "managed-ssh-credentials-rejected-changed", width: 420, direction: "ltr", selection: "", replies: { inventory: rejected("candidate-changed") }, props: {} },
  { id: "managed-ssh-credentials-rejected-mismatch", width: 420, direction: "ltr", selection: "", replies: { inventory: rejected("fingerprint-mismatch") }, props: {} },
  { id: "managed-ssh-credentials-rejected-unavailable", width: 420, direction: "ltr", selection: "", replies: { inventory: rejected("candidate-unavailable") }, props: {} },
  { id: "managed-ssh-credentials-import-rejected", width: 420, direction: "ltr", selection: "", replies: { ...FLOW, import: rejected("candidate-changed") }, props: {} },
  { id: "managed-ssh-credentials-unavailable-candidates", width: 420, direction: "ltr", selection: "", replies: { inventory: { status: "discovered", candidates: [UNREADABLE_FILE, UNREADABLE_CANDIDATE, ENCRYPTED_FILE], truncated: false } }, props: {} },
  { id: "managed-ssh-credentials-stale-selection", width: 420, direction: "ltr", selection: UNREADABLE_KEY.credentialId, replies: FLOW, props: {} },
  { id: "managed-ssh-credentials-imported", width: 420, direction: "ltr", selection: "", replies: { inventory: IMPORTED }, props: {} },
  { id: "managed-ssh-credentials-disabled", width: 420, direction: "ltr", selection: READY_KEY.credentialId, replies: FLOW, props: { disabled: true } },
  { id: "managed-ssh-credentials-long", width: 420, direction: "ltr", selection: LONG_KEY.credentialId, replies: { inventory: { status: "available", credentials: [LONG_KEY, CHANGED_KEY, UNREADABLE_KEY, UNVERIFIABLE_KEY] } }, props: {} },
  { id: "managed-ssh-credentials-narrow", width: 220, direction: "ltr", selection: "", replies: { ...FLOW, inventory: DISCOVERED }, props: {} },
  { id: "managed-ssh-credentials-rtl", width: 420, direction: "rtl", selection: "", replies: { ...FLOW, inventory: DISCOVERED }, props: {} },
];

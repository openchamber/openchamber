import type { I18nKey } from '@/lib/i18n';
import { MachineRequestError } from '@/lib/locations/nodes-api';

type Translate = (key: I18nKey) => string;

const errorKeys = new Map<string, I18nKey>([
  ['invalid_request', 'settings.machines.error.invalid_request'],
  ['ssh_not_connected', 'settings.machines.connectForSessions'],
  ['hub_held_by_another_device', 'settings.machines.error.hub_held_by_another_device'],
  ['invalid_link', 'settings.machines.error.invalid_link'],
  ['invalid_url', 'settings.machines.error.invalid_url'],
  ['invalid_destination', 'settings.machines.error.invalid_destination'],
  ['invalid_command', 'settings.machines.error.invalid_command'],
  ['https_required', 'settings.machines.error.https_required'],
  ['own_server', 'settings.machines.error.own_server'],
  ['wrong_password', 'settings.machines.error.wrong_password'],
  ['password_required', 'settings.machines.error.password_required'],
  ['password_refused_here', 'settings.machines.error.password_refused_here'],
  ['refused_by_policy', 'settings.machines.error.refused_by_policy'],
  ['relay_not_allowed', 'settings.machines.error.relay_not_allowed'],
  ['pairing_refused', 'settings.machines.error.pairing_refused'],
  ['pairing_rate_limited', 'settings.machines.error.pairing_rate_limited'],
  ['server_mismatch', 'settings.machines.error.server_mismatch'],
  ['needs_update', 'settings.machines.error.needs_update'],
  ['not_openchamber', 'settings.machines.error.not_openchamber'],
  ['openchamber_missing', 'settings.machines.error.openchamber_missing'],
  ['enroll_failed', 'settings.machines.error.enroll_failed'],
  ['ssh_failed', 'settings.machines.error.ssh_failed'],
  ['node_unreachable', 'settings.machines.error.node_unreachable'],
  ['node_refused', 'settings.machines.error.node_refused'],
  ['node_not_found', 'settings.machines.error.node_not_found'],
  ['node_answer_too_large', 'settings.machines.error.node_answer_too_large'],
  ['enterprise_mode', 'settings.machines.error.enterprise_mode'],
  ['nodes_failed', 'settings.machines.error.nodes_failed'],
  ['no_origin', 'settings.machines.error.no_origin'],
  ['path_not_ignored', 'settings.machines.error.path_not_ignored'],
  ['invalid_path', 'settings.machines.error.invalid_path'],
  ['invalid_clone_url', 'settings.machines.error.invalid_clone_url'],
  ['consent_declined', 'machineWork.account.error.consentDeclined'],
  ['consent_timeout', 'machineWork.account.error.consentTimeout'],
  ['consent_required', 'machineWork.account.error.consentRequired'],
  ['session_waiting_shared_page', 'machineWork.move.waitingSharedPage'],
  ['move_proof_invalid', 'machineWork.move.unverified'],
  ['move_transcript_too_large', 'machineWork.move.transcriptTooLarge'],
  ['move_journal_unavailable', 'machineWork.move.journalUnavailable'],
]);

export function machineErrorText<T extends string | null>(t: Translate, code: string | null | undefined, fallback: T) {
  const key = code ? errorKeys.get(code) : undefined;
  return {
    text: key ? t(key) : fallback,
    diagnostic: (code === 'ssh_failed' || code === 'openchamber_missing') && fallback ? fallback : undefined,
  };
}

export function machineRequestErrorText(t: Translate, error: unknown, fallbackKey: I18nKey) {
  return error instanceof MachineRequestError
    ? machineErrorText(t, error.code, error.message)
    : { text: t(fallbackKey), diagnostic: undefined };
}

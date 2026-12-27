import { Text } from "nsh";
import { machineConnectProblemText } from '@/components/sections/account/machineConnectProblem';
import type { MachineConnectProblem } from "@/lib/account/machineConnectFlow";
import { t, translate } from "../lib/i18n";
import { textDirection } from "./composer-context-model";

export type AccountWindowAction = {
  state:
    | { machineId: string; phase: "connecting" | "approval" }
    | { machineId: string; phase: "failed"; problem: MachineConnectProblem }
    | null;
};

export type AccountWindowNoticeProps = {
  action: AccountWindowAction | null | undefined;
  name: string;
  testID?: string;
};

export function AccountWindowNotice(props: AccountWindowNoticeProps) {
  return () => {
    const { action, name } = props;
    const state = action?.state;
    if (!state) return null;
    const text = state.phase === 'failed'
      ? machineConnectProblemText(translate, state.problem, name)
      : t(state.phase === 'connecting' ? 'settings.account.machines.connecting' : 'settings.machines.window.approvalNeeded');
    return (
      <Text
        testID={props.testID}
        class={state.phase === "connecting" ? "block text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground" : "block text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning-text"}
        style={{ direction: textDirection(text) }}
      >
        {text}
      </Text>
    );
  };
}

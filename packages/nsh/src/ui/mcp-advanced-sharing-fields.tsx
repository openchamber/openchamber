import { Text, View } from "nsh";

import type { McpCodemodeChoice, McpPoolChoice } from "@/stores/useMcpConfigStore";

import { t } from "../lib/i18n";
import { Input } from "./input/input";
import { Select } from "./select";
import { SettingsFieldRow } from "./settings-section";

const MCP_CODEMODE_LABEL_KEYS = {
  default: "settings.mcp.page.advanced.codemodeOption.default",
  on: "settings.mcp.page.advanced.codemodeOption.on",
  off: "settings.mcp.page.advanced.codemodeOption.off",
} as const satisfies Record<McpCodemodeChoice, string>;

const MCP_POOL_LABEL_KEYS = {
  default: "settings.mcp.page.advanced.poolOption.default",
  on: "settings.mcp.page.advanced.poolOption.on",
  off: "settings.mcp.page.advanced.poolOption.off",
} as const satisfies Record<McpPoolChoice, string>;

const CHOICES = ["default", "on", "off"] as const satisfies readonly (McpCodemodeChoice & McpPoolChoice)[];

export type McpAdvancedSharingFieldsProps = {
  mcpType: "local" | "remote";
  codemode: McpCodemodeChoice;
  onCodemodeChange: (next: McpCodemodeChoice) => void;
  pool: McpPoolChoice;
  onPoolChange: (next: McpPoolChoice) => void;
  cwd: string;
  onCwdChange: (next: string) => void;
  onCommit: () => void;
  testID?: string;
};

export function McpAdvancedSharingFields(props: McpAdvancedSharingFieldsProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  return (
    <>
      <SettingsFieldRow
        label={t("settings.mcp.page.advanced.codemode")}
        info={<Text>{`${t("settings.mcp.page.advanced.codemodeHint")} ${t("settings.mcp.page.advanced.codemodeDefaultHint")}`}</Text>}
      >
        <Select
          testID={part("codemode")}
          label={t("settings.mcp.page.advanced.codemode")}
          value={props.codemode}
          options={CHOICES.map((option) => ({ value: option, title: t(MCP_CODEMODE_LABEL_KEYS[option]) }))}
          onValueChange={(value) => {
            const next = CHOICES.find((option) => option === value);
            if (!next) return;
            props.onCodemodeChange(next);
            props.onCommit();
          }}
          triggerClass="max-w-[16rem]"
        />
      </SettingsFieldRow>

      <SettingsFieldRow label={t("settings.mcp.page.advanced.pool")} info={<Text>{t("settings.mcp.page.advanced.poolHint")}</Text>}>
        <Select
          testID={part("pool")}
          label={t("settings.mcp.page.advanced.pool")}
          value={props.pool}
          options={CHOICES.map((option) => ({ value: option, title: t(MCP_POOL_LABEL_KEYS[option]) }))}
          onValueChange={(value) => {
            const next = CHOICES.find((option) => option === value);
            if (!next) return;
            props.onPoolChange(next);
            props.onCommit();
          }}
          triggerClass="max-w-[16rem]"
        />
      </SettingsFieldRow>

      {props.mcpType === "local" ? (
        <SettingsFieldRow label={t("settings.mcp.page.advanced.cwd")} info={<Text>{t("settings.mcp.page.advanced.cwdHint")}</Text>}>
          <View class="w-full max-w-[24rem]" style={{ direction: "ltr" }}>
            <Input
              testID={part("cwd")}
              value={props.cwd}
              onChange={props.onCwdChange}
              onBlur={props.onCommit}
              placeholder={t("settings.mcp.page.advanced.cwdPlaceholder")}
              label={t("settings.mcp.page.advanced.cwd")}
              class="w-full"
              inputClass="font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"
            />
          </View>
        </SettingsFieldRow>
      ) : null}
    </>
  );
}

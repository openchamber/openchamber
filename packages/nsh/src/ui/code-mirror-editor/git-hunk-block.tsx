import { Text, View } from "nsh";

import { withOpacity } from "@/lib/theme/color";
import { useUIStore } from "@/stores/useUIStore";

import { touchType } from "../../host/touch-type";
import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { registeredFamilies } from "../../state/loaded-fonts";
import { resolveAppFontTokens } from "../../state/theme-fonts";
import { Icon } from "../icon";
import type { IconName } from "../icons";
import type { OpenGitHunk } from "./file-editor-support";

const actionsHeight = () => touchType() ? 36 : 22;
const PADDING = 2;
const REMOVED_TINT = 0.14;

export const gitHunkBlockHeight = (hunk: OpenGitHunk, lineHeight: number) => PADDING * 2 + actionsHeight() + hunk.original.length * lineHeight;

function HunkButton(props: { label: string; icon?: IconName; onPress: () => void }) {
  const uiFont = select(useUIStore, (state) => state.uiFont);
  const customUiFont = select(useUIStore, (state) => state.customUiFont);
  const interfaceFont = () => resolveAppFontTokens({ ...useUIStore.getState(), uiFont: uiFont(), customUiFont: customUiFont() }, false, registeredFamilies())["font-sans"];
  return (
    <View role="button" accessibilityLabel={props.label} focusable={false} onPress={props.onPress} class="group h-full flex-row items-center gap-1 rounded-[4px] px-1.5">
      {props.icon ? <Icon name={props.icon} class="size-3.5 text-muted-foreground group-hover:text-foreground" /> : null}
      <Text class="text-[12px] leading-[16px] text-muted-foreground group-hover:text-foreground" style={{ fontFamily: interfaceFont() }}>{props.label}</Text>
    </View>
  );
}

export function GitHunkBlock(props: {
  hunk: OpenGitHunk;
  canRevert: boolean;
  fontSize: number;
  lineHeight: number;
  removedColor: string;
  onRevert: () => void;
  onClose: () => void;
}) {
  return (
    <View testID="git-hunk" style={{ paddingTop: PADDING, paddingBottom: PADDING }}>
      <View class="-ml-1 flex-row gap-0.5" style={{ height: actionsHeight() }}>
        {props.canRevert ? <HunkButton label={t("filesView.editor.gitHunk.revert")} icon="arrow-go-back" onPress={props.onRevert} /> : null}
        <HunkButton label={t("filesView.editor.gitHunk.close")} onPress={props.onClose} />
      </View>
      {props.hunk.original.length > 0 ? (
        <View class="items-start overflow-hidden pr-0.5" style={{ backgroundColor: withOpacity(props.removedColor, REMOVED_TINT) }}>
          {props.hunk.original.map((line) => (
            <Text class="shrink-0 whitespace-pre font-mono text-syntax-foreground" style={{ fontSize: props.fontSize, lineHeight: props.lineHeight }}>{line || " "}</Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

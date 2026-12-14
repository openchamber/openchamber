import { colorScheme, host, platform, token, View } from "nsh";

import { getDefaultTheme } from "@/lib/theme/themes";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { ProjectIcon, ProjectLabel } from "../../src/ui/draft-project-label";
import { draftProjectLabelStates } from "../../src/ui/draft-project-label.states";
import image from "../../src/ui/icons/book-open.svg";
import { probe } from "../probe";

export function DraftProjectLabelFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale("ar");

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground text-base leading-6 antialiased">
      {draftProjectLabelStates.map((state) => {
        const theme = getDefaultTheme(colorScheme() === "dark");
        const iconColor = () => state.projectIconColor ? token(state.projectIconColor) : undefined;
        const imageSrc = state.image === "loaded" ? image : state.image === "invalid" ? "data:image/svg+xml,invalid" : undefined;
        const project = () => state.labelKey ? { ...state.project, label: t(state.labelKey) } : state.project;
        return (
          <View testID={`${state.id}-frame`} class="flex-row items-start" style={{ width: state.width, direction: state.direction }}>
            {state.part === "icon" ? (
              <ProjectIcon
                testID={state.id}
                theme={theme}
                project={state.project}
                projectIconName={state.projectIconName}
                projectIconColor={iconColor()}
                projectIconImageSrc={imageSrc}
              />
            ) : !state.labelKey || locale() === "ar" ? (
              <ProjectLabel
                testID={state.id}
                theme={theme}
                project={project()}
                projectIconName={state.projectIconName}
                labelClassName={state.labelClassName}
                fitLabel={state.fitLabel}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

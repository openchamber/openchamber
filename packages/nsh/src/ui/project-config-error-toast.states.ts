import type { ProjectConfigError } from "@/lib/opencode/configError";

type ProjectConfigErrorToastState = {
  id: string;
  width: number;
  locale: "en" | "ar";
  direction: "ltr" | "rtl";
  error?: ProjectConfigError;
};

export const PROJECT_CONFIG_TOAST_UNIT = "project-config-error-toast";
export const PROJECT_CONFIG_TOAST_FRAME_HEIGHT = 520;
export const BROKEN_PROJECT = "/project";
export const HEALTHY_PROJECT = "/healthy-project";

const error: ProjectConfigError = {
  name: "ConfigInvalidError",
  path: `${BROKEN_PROJECT}/opencode.json`,
  message: "Invalid value for model.",
};

export const projectConfigErrorToastStates: readonly [ProjectConfigErrorToastState, ...ProjectConfigErrorToastState[]] = [
  { id: `${PROJECT_CONFIG_TOAST_UNIT}-base`, width: 404, locale: "en", direction: "ltr", error },
  { id: `${PROJECT_CONFIG_TOAST_UNIT}-healthy`, width: 404, locale: "en", direction: "ltr" },
  { id: `${PROJECT_CONFIG_TOAST_UNIT}-unknown-file`, width: 404, locale: "en", direction: "ltr", error: { ...error, path: undefined } },
  { id: `${PROJECT_CONFIG_TOAST_UNIT}-no-message`, width: 404, locale: "en", direction: "ltr", error: { ...error, message: "" } },
  {
    id: `${PROJECT_CONFIG_TOAST_UNIT}-narrow`,
    width: 304,
    locale: "en",
    direction: "ltr",
    error: {
      ...error,
      path: `${BROKEN_PROJECT}/customer-portal-and-configuration/environments/development/opencode.json`,
      message: [
        "model: Invalid value for the default model.",
        "small_model: The configured provider could not be found.",
        "provider.first: The configured endpoint is missing.",
        "provider.second: An API key name is required.",
        "agent.review.model: The configured model is unavailable.",
        "agent.plan: The instruction file does not exist.",
        "mcp.helpers: A command or an endpoint is required.",
        "permission.edit: Expected allow, ask or deny.",
        "permission.read: Expected allow, ask or deny.",
        "plugin: Expected a package name.",
      ].join("\n"),
    },
  },
  { id: `${PROJECT_CONFIG_TOAST_UNIT}-rtl`, width: 404, locale: "ar", direction: "rtl", error },
];

export function projectConfigToastState(unit: string) {
  return projectConfigErrorToastStates.find(({ id }) => id === unit) ?? projectConfigErrorToastStates[0];
}

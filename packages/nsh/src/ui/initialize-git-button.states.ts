export type InitializeGitButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { directory: string; busy?: boolean };
  result?: "missing-route" | "failed" | "not-detected" | "success";
};

export const INITIALIZE_GIT_FIXTURE_LOCALE = "pt-BR";
export const INITIALIZE_GIT_HOME = "C:\\Users\\me";
export const INITIALIZE_GIT_FAILURE_DETAIL = "C:\\Users\\me\\projects\\notebooks\\environmental-monitoring\\quarterly-reports\\archive\\.git: Permission denied";
export const INITIALIZE_GIT_ERROR_TOAST = "initialize-git-button-error-toast";

export const initializeGitButtonStates: readonly InitializeGitButtonState[] = [
  { id: "initialize-git-button-base", width: 320, direction: "ltr", props: { directory: "/workspace/project" } },
  { id: "initialize-git-button-busy", width: 320, direction: "ltr", props: { directory: "/workspace/in-progress", busy: true } },
  { id: "initialize-git-button-narrow", width: 128, direction: "ltr", props: { directory: "C:\\Users\\me\\project" } },
  { id: "initialize-git-button-rtl", width: 320, direction: "rtl", props: { directory: "/workspace/rtl", busy: true } },
  { id: "initialize-git-button-home", width: 320, direction: "ltr", props: { directory: "c:\\users\\me\\" } },
  { id: "initialize-git-button-posix-root", width: 320, direction: "ltr", props: { directory: "/" } },
  { id: "initialize-git-button-windows-root", width: 320, direction: "ltr", props: { directory: "D:" } },
  { id: "initialize-git-button-empty", width: 320, direction: "ltr", props: { directory: "" } },
  { id: "initialize-git-button-success", width: 320, direction: "ltr", props: { directory: "/workspace/detected" }, result: "success" },
  { id: "initialize-git-button-not-detected", width: 320, direction: "ltr", props: { directory: "/workspace/remote" }, result: "not-detected" },
  { id: "initialize-git-button-missing-route", width: 320, direction: "ltr", props: { directory: "/workspace/older-opencode" }, result: "missing-route" },
  { id: "initialize-git-button-failed", width: 320, direction: "ltr", props: { directory: "/workspace/unwritable" }, result: "failed" },
];

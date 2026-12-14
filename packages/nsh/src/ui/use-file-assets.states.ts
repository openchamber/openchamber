export type UseFileAssetsFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  path: string | null;
  canDownload: boolean;
};

export const FILE_ASSETS_ROOT = "/workspace/openchamber";

export const useFileAssetsStates: readonly UseFileAssetsFixtureState[] = [
  { id: "use-file-assets", width: 480, direction: "ltr", path: "/workspace/openchamber/docs/report.pdf", canDownload: true },
  { id: "use-file-assets-no-download", width: 480, direction: "ltr", path: "/workspace/openchamber/docs/report.pdf", canDownload: false },
  { id: "use-file-assets-no-file", width: 480, direction: "ltr", path: null, canDownload: true },
  { id: "use-file-assets-narrow", width: 160, direction: "ltr", path: "/workspace/openchamber/docs/a-report-whose-name-runs-long.pdf", canDownload: true },
  { id: "use-file-assets-rtl", width: 480, direction: "rtl", path: "/workspace/openchamber/docs/report.pdf", canDownload: true },
];

export function useFileAssetsState(unit: string | undefined) {
  return useFileAssetsStates.find(({ id }) => id === unit) ?? useFileAssetsStates[0];
}

export function fileNodeOf(path: string | null) {
  if (!path) return null;
  const name = path.split("/").pop() ?? path;
  return { name, path, type: "file" as const, extension: name.split(".").pop()?.toLowerCase() };
}

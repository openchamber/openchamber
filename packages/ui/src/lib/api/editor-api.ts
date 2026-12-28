export interface EditorAPI {
  openFile(path: string, line?: number, column?: number): Promise<void>;
  revealDirectory?(path: string): Promise<void>;
  openDiff(
    original: string,
    modified: string,
    label?: string,
    options?: { line?: number; patch?: string; snapshot?: boolean },
  ): Promise<void>;
}


export type FileNode = {
  name: string;
  path: string;
  type: 'file' | 'directory';
  extension?: string;
  relativePath?: string;
};

export type SelectedLineRange = {
  start: number;
  end: number;
};

export interface FilesViewProps {
  visible?: boolean;
  place?: { panelDirectory: string; contentDirectory: string };
  parked?: boolean;
  slotId?: number;
  onLiveEditorChange?: (slotId: number, live: boolean) => void;
  onCloseFile?: (path: string) => void;
  onFileDeleted?: () => void;
}

export type TextViewMode = 'view' | 'edit';
export type PreviewViewMode = 'preview' | 'edit';

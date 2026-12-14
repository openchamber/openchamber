import type { FilesAPI } from "@/lib/api/files-api";

import { useFileTreeUpload } from "../../../../../ui/use-file-tree-upload";
import type { useFileDirectory } from "./useFileDirectory";
import type { useFileScope } from "./useFileScope";

export function useFileUploads({ fileDirectory, scope, files, testID }: {
  fileDirectory: Pick<ReturnType<typeof useFileDirectory>, "refreshDirectory">;
  scope: Pick<ReturnType<typeof useFileScope>, "root">;
  files: Partial<Pick<FilesAPI, "uploadFile">>;
  testID?: string;
}) {
  const upload = useFileTreeUpload({
    get root() { return scope.root; },
    refreshDirectory: (directory) => fileDirectory.refreshDirectory(directory),
    get uploadFile() { return files.uploadFile; },
    testID,
  });

  return {
    get canUpload() { return upload.canUpload; },
    pickFiles: upload.pickFiles,
    uploadElements: upload.uploadElements,
    get isUploading() { return upload.uploadingDirectory !== null; },
  };
}

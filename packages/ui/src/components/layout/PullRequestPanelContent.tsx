import React from 'react';

import { FolderGonePane } from '@/components/session/FolderGonePane';
import { PullRequestView } from '@/components/views/PullRequestView';
import { useFolderGone } from '@/lib/locations/folderPresence';

export const PullRequestPanelContent: React.FC<{ directory: string }> = ({ directory }) => (
  useFolderGone(directory || null) ? <FolderGonePane directory={directory} /> : <PullRequestView />
);

import { projectWithMembershipVersion, readProjectRemovalVersions } from './settings-projects.js';
import type { createSessionProjectRegistrar as Create } from '../../../contracts/lib/settings/settings-session-project.js';

export const createSessionProjectRegistrar: typeof Create = deps => resolve => deps.save(async () => {
  const snapshot = await deps.settingsFileState.readForWrite('settings');
  const doc = snapshot.missing && snapshot.document ? snapshot.document : await deps.readSettingsStrict();
  if (Array.isArray(doc) || (doc.projects !== undefined && !Array.isArray(doc.projects))) {
    throw new Error('Project registry is malformed');
  }
  const rows = deps.sanitizeProjects(doc.projects) ?? [];
  const selected = await resolve(rows);
  if (!rows.some(row => row.id === selected.id)) {
    const projects = [...(doc.projects ?? []), selected];
    await deps.writeSettings(JSON.stringify({ ...doc, projects }, null, 2), snapshot.revision ?? 0);
  }
  return projectWithMembershipVersion(selected, readProjectRemovalVersions(doc.projectRemovalVersions));
});

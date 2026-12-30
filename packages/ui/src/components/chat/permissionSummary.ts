import { z } from 'zod';
import type { I18nKey } from '@/lib/i18n';
import type { Part } from '@/lib/opencode/model';
import { isShellTool } from '@/lib/opencode/tools';

export type PermissionTarget = {
  value: string;
  isPath: boolean;
  file?: string;
  labelKey?: I18nKey;
};

type PermissionSummary = {
  titleKey: I18nKey;
  tool?: string;
  targets: PermissionTarget[];
  scope?: string;
  metadataExplained: boolean;
};

const optionalText = z.string().min(1).optional().catch(undefined);

export const permissionSummaryMetadataSchema = z.object({
  filepath: optionalText,
  parentDir: optionalText,
  path: optionalText,
}).catch({});

type PermissionSummaryMetadata = z.infer<typeof permissionSummaryMetadataSchema>;

const DIRECTORY_GLOB = /\/\*$/;

const stripDirectoryGlob = (pattern: string): string => (DIRECTORY_GLOB.test(pattern) && pattern !== '/*' ? pattern.replace(DIRECTORY_GLOB, '') : pattern);

const fileName = (filePath: string): string => filePath.split(/[\\/]/).filter(Boolean).pop() ?? filePath;

const textTargets = (resources: readonly string[], isPath: boolean): PermissionTarget[] =>
  resources.filter((value) => value && value !== '*').map((value) => ({ value, isPath }));

export const summarizePermission = (
  action: string,
  resources: readonly string[],
  metadata: PermissionSummaryMetadata,
  hasMetadata: boolean,
): PermissionSummary => {
  const tool = action.toLowerCase();

  switch (tool) {
    case 'external_directory': {
      const { filepath, parentDir } = metadata;
      const targets = resources.map((resource): PermissionTarget => {
        if (resource === '*') return { value: resource, isPath: false, labelKey: 'chat.permissionCard.summary.anyFolderOutsideProject' };
        const target: PermissionTarget = { value: stripDirectoryGlob(resource), isPath: true };
        if (filepath && (parentDir ? stripDirectoryGlob(parentDir) === target.value : filepath.startsWith(`${target.value}/`))) {
          target.file = fileName(filepath);
        }
        return target;
      });
      return { titleKey: 'chat.permissionCard.summary.externalDirectory', targets, metadataExplained: true };
    }
    case 'read':
      return { titleKey: 'chat.permissionCard.summary.read', targets: textTargets(resources, true), metadataExplained: true };
    case 'edit':
    case 'write':
    case 'patch':
      return { titleKey: 'chat.permissionCard.summary.edit', targets: textTargets(resources, true), metadataExplained: true };
    case 'shell':
    case 'bash':
    case 'shell_command':
      return { titleKey: 'chat.permissionCard.summary.shell', targets: [], metadataExplained: true };
    case 'glob':
    case 'grep': {
      const summary: PermissionSummary = {
        titleKey: tool === 'glob' ? 'chat.permissionCard.summary.glob' : 'chat.permissionCard.summary.grep',
        targets: textTargets(resources, false),
        metadataExplained: true,
      };
      if (metadata.path && metadata.path !== '.') summary.scope = metadata.path;
      return summary;
    }
    case 'webfetch':
      return { titleKey: 'chat.permissionCard.summary.webfetch', targets: [], metadataExplained: true };
    case 'websearch':
      return { titleKey: 'chat.permissionCard.summary.websearch', targets: textTargets(resources, false), metadataExplained: true };
    case 'skill':
      return { titleKey: 'chat.permissionCard.summary.skill', targets: textTargets(resources, false), metadataExplained: true };
    default:
      return {
        titleKey: 'chat.permissionCard.summary.tool',
        tool: action,
        targets: textTargets(resources, false),
        metadataExplained: !hasMetadata,
      };
  }
};

export const isShellAction = (action: string): boolean => {
  const tool = action.toLowerCase();
  return tool === 'shell' || tool === 'bash' || tool === 'shell_command';
};

const shellCallInputSchema = z.object({ command: z.string().refine((command) => command.trim().length > 0) });

export const shellCommandOfCall = (parts: readonly Part[] | undefined, callID: string): string | null | undefined => {
  const part = parts?.find((candidate) => candidate.type === 'tool' && candidate.callID === callID);
  if (part?.type !== 'tool') return undefined;
  if (!isShellTool(part.tool) && !isShellAction(part.tool)) return null;
  const input = shellCallInputSchema.safeParse(part.state.input);
  return input.success ? input.data.command : null;
};

export const canSavePermission = (save: readonly string[] | undefined): boolean => (save?.length ?? 0) > 0;

export const describeSavePatterns = (action: string, save: readonly string[]): string[] => {
  if (save.length === 0 || save.every((pattern) => pattern === '*')) return [];
  return action.toLowerCase() === 'external_directory' ? save.map(stripDirectoryGlob) : [...save];
};

const SAFETY_KIND_LABEL_KEYS = new Map<string, I18nKey>([
  ['read_only', 'routing.safetyKind.readOnly'],
  ['writes_project', 'routing.safetyKind.writesProject'],
  ['git_history', 'routing.safetyKind.gitHistory'],
  ['deletes_data', 'routing.safetyKind.deletesData'],
  ['system_change', 'routing.safetyKind.systemChange'],
  ['external_side_effect', 'routing.safetyKind.externalSideEffect'],
  ['data_exfiltration', 'routing.safetyKind.dataExfiltration'],
]);

export const safetyKindLabelKey = (kind: string): I18nKey => SAFETY_KIND_LABEL_KEYS.get(kind) ?? 'routing.safetyKind.unknown';

import type fs from 'node:fs/promises';
import type nodePath from 'node:path';
export declare const THEME_AUTHORING_COMMAND = "new-theme";
export declare const materializeThemeAuthoringSkill: ({ fsPromises, path, instanceDir, themesDir }: {
    fsPromises: Pick<typeof fs, 'mkdir' | 'readFile' | 'writeFile'>;
    path: Pick<typeof nodePath, 'join'>;
    instanceDir: string;
    themesDir: string;
}) => Promise<{
    description: string;
    template: string;
}>;

import type fs from 'node:fs/promises';
import type path from 'node:path';
import type { Stats } from 'node:fs';
type ProbeFs = Pick<typeof fs, 'stat' | 'mkdtemp' | 'rmdir'>;
export declare function birthtimeHoldsStill(fsImpl: ProbeFs, pathImpl: Pick<typeof path, 'join'>, directory: string, snapshot?: Stats): Promise<boolean>;
export {};

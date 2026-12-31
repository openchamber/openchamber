import type { ControlInput, ControlOptions } from './contracts.js';
import { createRemoteChildren } from './remote-children.js';
import type { ControlDependencies } from './service.js';
import type { createWorkerGate } from './squad-worker.js';
type RemoteOptions = Parameters<typeof createRemoteChildren>[0];
export declare function remoteAssignments(dependencies: ControlDependencies, readSession: RemoteOptions['readSession'], archive: RemoteOptions['archive'], interrupt?: RemoteOptions['interrupt']): ReturnType<typeof createRemoteChildren>;
type ExecuteHere<Answer> = (action: string, input: ControlInput, directory: ControlInput['directory'], options: ControlOptions, chosenByAuto?: true) => Promise<Answer>;
export declare function routeAssignments<Answer>(dependencies: ControlDependencies, worker: ReturnType<typeof createWorkerGate>, executeHere: ExecuteHere<Answer>, readSession?: RemoteOptions['readSession']): (action: string, input?: ControlInput, contextDirectory?: ControlInput['directory'], options?: ControlOptions) => Promise<object | Answer>;
export {};

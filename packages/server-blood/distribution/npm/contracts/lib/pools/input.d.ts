import { z } from 'zod';
import type { ControlInput } from '../openchamber-control/contracts.js';
export declare const parseSquadInput: <T extends z.ZodType>(action: string, schema: T, raw: ControlInput['squad']) => z.output<T>;

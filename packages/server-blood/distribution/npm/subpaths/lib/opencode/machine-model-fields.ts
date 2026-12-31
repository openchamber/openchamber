import { z } from 'zod';
import { binding } from '../../native.js';
import { OPENAI_COMPATIBLE_IMAGE_PACKAGE, isOpenAIImageProviderPackage } from './providers.js';
import type * as API from '../../../contracts/lib/opencode/machine-model-fields.js';

const amount = z.number().finite().nonnegative();
const modalities = z.array(z.enum(['text', 'image', 'audio', 'video', 'pdf']));
export const machineModelFields = z.strictObject({
  type: z.enum(['chat', 'image']).optional(), tools: z.boolean().optional(),
  input: modalities.optional(), output: modalities.optional(),
  inputPrice: amount.nullish(), outputPrice: amount.nullish(), cacheRead: amount.nullish(), cacheWrite: amount.nullish(),
  variants: z.array(z.string().regex(/^[\w.-]{1,128}$/)).optional(),
});
const project = binding<(row: unknown, fields: typeof machineModelFields.shape) => ReturnType<typeof API.projectMachineModelFields>>('models.project');
const patch = binding<(row: unknown, fields: unknown, pkg: string | undefined, image: typeof isOpenAIImageProviderPackage, imagePackage: string, price: typeof amount) => boolean>('models.patch');
export const projectMachineModelFields: typeof API.projectMachineModelFields = row => project(row, machineModelFields.shape);
export const patchMachineModelFields: typeof API.patchMachineModelFields = (row, fields, pkg) => patch(row, fields, pkg, isOpenAIImageProviderPackage, OPENAI_COMPATIBLE_IMAGE_PACKAGE, amount);

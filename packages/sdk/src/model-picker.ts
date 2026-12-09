import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import type { GuestCall, HostRequestErrorCode, HostResultPayload } from './contract.ts';

export const GUEST_MODEL_PROVIDER_ID_MAX = 128;
export const GUEST_MODEL_ID_MAX = 256;
export const GUEST_MODEL_PICK_TIMEOUT_MS = 86_400_000;

export type GuestModelRef = {
  providerID: string;
  modelID: string;
};

export type PickModelRequest = {
  current?: GuestModelRef;
};

export type PickModelResult = {
  model: GuestModelRef | null;
};

export type GuestPickModelMessage = GuestCall<'pick-model', PickModelRequest>;
export type GuestModelPickerFeatures = { modelPicker?: true };

export type GuestModelPickerClient = {
  pickModel: (request?: PickModelRequest) => Promise<GuestModelRef | null>;
};

const isBoundedText = (value: string, max: number): boolean => (
  String(value) === value && value.length > 0 && value.length <= max
);

export const isGuestModelRef = (value: GuestModelRef | null | undefined): value is GuestModelRef => (
  value !== null && value !== undefined && Object(value) === value
  && isBoundedText(value.providerID, GUEST_MODEL_PROVIDER_ID_MAX)
  && isBoundedText(value.modelID, GUEST_MODEL_ID_MAX)
);

const isPickModelResult = (
  value: HostResultPayload | undefined,
): value is PickModelResult => Boolean(value && 'model' in value && (value.model === null || isGuestModelRef(value.model)));

export const guestModelPickerCalls = (
  send: (message: GuestPickModelMessage, timeoutMs: number) => Promise<HostResultPayload | undefined>,
  nextId: () => string,
  refuse: (code: HostRequestErrorCode, message: string) => Promise<never>,
  hostHasPicker: () => boolean,
): GuestModelPickerClient => ({
  pickModel: async (request = {}) => {
    if (!hostHasPicker()) return refuse('UNSUPPORTED', 'This OpenChamber cannot show its model picker to extensions.');
    const current = request.current;
    if (current !== undefined && !isGuestModelRef(current)) return refuse('HOST_REJECTED', 'current needs a providerID and a modelID.');
    const result = await send({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'pick-model',
      id: nextId(),
      payload: current ? { current: { providerID: current.providerID, modelID: current.modelID } } : {},
    }, GUEST_MODEL_PICK_TIMEOUT_MS);
    if (!isPickModelResult(result)) return refuse('HOST_REJECTED', 'Host did not return a model choice.');
    return result.model;
  },
});

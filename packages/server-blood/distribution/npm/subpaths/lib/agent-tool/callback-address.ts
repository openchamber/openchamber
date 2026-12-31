import { binding } from '../../native.js';
import type { CallbackAddressValue, createCallbackAddress as Create } from '../../../contracts/lib/agent-tool/callback-address.js';

const address = binding<{
  (getHost: () => CallbackAddressValue, check: false): string;
  (getHost: () => CallbackAddressValue, check: true, input: CallbackAddressValue): boolean;
}>('core.callbackAddress');

export const createCallbackAddress: typeof Create = (getHost = () => null) => Object.freeze({
  callbackHost: () => address(getHost, false),
  isSameMachineAddress: (input: CallbackAddressValue) => address(getHost, true, input),
});

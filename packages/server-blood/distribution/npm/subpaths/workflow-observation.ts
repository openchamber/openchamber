import type { TurnAddress } from '../contracts/lib/workflows/contracts.js';

export const isObserved = ({ observe, parked, coordinator }: TurnAddress) =>
  observe !== undefined || parked !== undefined || coordinator !== undefined;

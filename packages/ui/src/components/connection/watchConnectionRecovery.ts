import { subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { startServerAvailabilityWatch, useServerAvailabilityStore } from '@/lib/serverAvailability';
import { useConfigStore } from '@/stores/useConfigStore';
import { useConnectionRecoveryStore } from './connectionRecovery';

export const startConnectionRecoveryWatch = () => {
  const update = (reached: boolean) => useConnectionRecoveryStore.setState({
    reached,
    actionsUnavailable: reached && useServerAvailabilityStore.getState().unavailable !== null,
  });
  update(useConfigStore.getState().isConnected);
  const stopConfig = useConfigStore.subscribe((state, previous) => {
    if (state.isConnected && !previous.isConnected) update(true);
  });
  const stopVerdict = useServerAvailabilityStore.subscribe((state, previous) => {
    if (state.unavailable !== previous.unavailable) update(useConnectionRecoveryStore.getState().reached);
  });
  const stopRuntime = subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
    if (runtimeKey !== previousRuntimeKey) useConnectionRecoveryStore.setState({ reached: false, actionsUnavailable: false });
  });
  const stopAvailability = startServerAvailabilityWatch();
  return () => {
    stopConfig();
    stopVerdict();
    stopRuntime();
    stopAvailability();
    useConnectionRecoveryStore.setState({ reached: false, actionsUnavailable: false });
  };
};

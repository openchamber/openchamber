# Fonts ready

The native mobile app shell calls this hook under `useHook`. Pass stable promises for the selected UI font registration, the host's remaining font registrations, and app boot. An omitted promise means the native host has nothing to wait for in that lane.

As in the browser shell, a failed registration does not hold the app open: it waits for all supplied lanes or the timeout, then gives layout two animation frames. Cleanup cancels the timer and pending frame. Once ready, a preference change does not hide the app again.

There is no co-located React test. The native app shell still needs to wire its boot and font registration promises.

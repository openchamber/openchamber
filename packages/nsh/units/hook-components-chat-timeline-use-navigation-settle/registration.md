# Timeline navigation settle

The native `useMessageListHandle` calls `useNavigationSettle` under `useHook`. It supplies the latest target and scroll container tops in the same surface coordinates, and a relative scroll adjustment. The viewport adapter combines a touch start, wheel input, or an explicit navigation release into `onRelease`.

The hook keeps React's 0.5-point tolerance, 30 stable frames and 180-frame limit. It cancels outstanding frames and subscriptions on a new navigation, a session change, user input or unmount. Missing views can appear before the frame limit without producing an invalid scroll.

There is no co-located React test. The native timeline adapter still needs to connect cancellation events.

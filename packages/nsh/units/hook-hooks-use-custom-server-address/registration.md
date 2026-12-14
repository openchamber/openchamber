# Custom speech server address

`voice-settings` should run this hook under `useHook`. For Dictation, pass a stable focus accessor backed by the address field's native focus and blur events. An external URL update follows the input while it is unfocused. Blur, Enter and clear still commit explicitly. The compatible speech server omits the focus accessor, as on web.

Pass `approveSpeechServer` from `lib/voice/speechServerKey.ts` once that module is admitted to the shared runtime. The hook leaves the transport and approval rules with that service. No direct tests exist for the original hook.

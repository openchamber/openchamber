import { useConfigStore } from "@/stores/useConfigStore"

export function watchLiveReconnection(isCurrentRuntime: () => boolean) {
  let stop = () => {}
  const reconnected = new Promise<boolean>((resolve, reject) => {
    stop = useConfigStore.subscribe((state) => {
      if (!isCurrentRuntime()) reject(new Error("Message was not sent because the runtime changed."))
      else if (state.isConnected) resolve(true)
    })
  })
  return { reconnected, stop }
}

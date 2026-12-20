import { afterDelay } from "@/lib/timing/afterDelay"

type Load = () => Promise<boolean>

export const createLoadRetry = (delays: readonly number[]) => {
  let run = 0
  let cancelWait: (() => void) | null = null
  const attempt = (id: number, load: Load, wanted: () => boolean, index: number): void => {
    void load().catch(() => false).then((loaded) => {
      const wait = delays[index]
      if (loaded || wait === undefined || id !== run || !wanted()) return
      cancelWait = afterDelay(wait, () => {
        cancelWait = null
        if (id === run && wanted()) attempt(id, load, wanted, index + 1)
      })
    })
  }
  const cancel = (): void => {
    run += 1
    cancelWait?.()
    cancelWait = null
  }
  return {
    cancel,
    start: (load: Load, wanted: () => boolean): void => {
      cancel()
      attempt(run, load, wanted, 0)
    },
  }
}

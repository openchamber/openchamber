import "../../packages/web/scripts/register-server-sources.mjs"
const { openHeavyRuns } = await import("../../packages/web/server/lib/heavy-runs/queue.ts")

export async function acquireSlot({ log }) {
  const queue = openHeavyRuns()
  try {
    const inherited = process.env.OPENCHAMBER_HEAVY_RUN_TICKET
    if (inherited && queue.holds(inherited)) {
      queue.close()
      return () => {}
    }
    const ticket = await queue.acquire("Verification stand", false, log)
    return () => {
      try { queue.release(ticket) } finally { queue.close() }
    }
  } catch (error) {
    queue.close()
    throw error
  }
}

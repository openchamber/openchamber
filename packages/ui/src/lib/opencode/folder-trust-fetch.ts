import { clearOpenCodeTrustPause, isDeliberateOpenCodeRequest, readOpenCodeTrustRefusal, requestOpenCodeTrust } from "@/lib/opencodeTrust"
import type { RuntimeFetchOptions } from "@/lib/runtime-fetch"
import { machinePathOf } from "@/lib/locations/location"
import { normalizePath } from "@/lib/pathNormalization"
import { requestMethodOf, requestUrlOf, type RequestInput } from "./request-target"

type SendRequest = (input: RequestInput, init?: RuntimeFetchOptions) => Promise<Response>

const OPENS_LOCATION = /\/api\/(?:agent|provider|config)$/
const ACTS_ON_SESSION = /\/api\/(?:experimental\/)?session\/[^/]+\//

export const createFolderTrustFetch = (send: SendRequest, clientDirectory: string | null | undefined): SendRequest => (
  async (input, init) => {
    const retryInput = input instanceof Request ? input.clone() : input
    const response = await send(input, init)
    if (response.ok && clientDirectory && OPENS_LOCATION.test(requestUrlOf(input).pathname)) {
      clearOpenCodeTrustPause(clientDirectory)
    }
    const refusal = await readOpenCodeTrustRefusal(response)
    if (!refusal) return response
    const { directory, activation } = refusal
    const deliberate = activation || isDeliberateOpenCodeRequest(requestMethodOf(input, init), requestUrlOf(input).pathname)
    const refusesClientFolder = !ACTS_ON_SESSION.test(requestUrlOf(input).pathname) || normalizePath(directory) === normalizePath(machinePathOf(clientDirectory ?? ""))
    const alias = refusesClientFolder ? clientDirectory ?? undefined : undefined
    const trusted = await requestOpenCodeTrust(directory, { deliberate, activation, alias })
    if (!trusted) return response
    void response.body?.cancel().catch(() => undefined)
    return send(retryInput, init)
  }
)

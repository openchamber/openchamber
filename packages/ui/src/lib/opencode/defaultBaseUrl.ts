import { buildEnv } from "@/lib/buildEnv"

export const DEFAULT_BASE_URL = buildEnv.VITE_OPENCODE_URL || "/api"

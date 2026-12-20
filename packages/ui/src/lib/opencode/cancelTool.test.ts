import { describe, expect, test } from "bun:test"

import { getToolMetadata } from "@/lib/toolHelpers"
import { cancelToolIds } from "./cancelTool"

describe("cancel tool", () => {
  test("names the row and lists the ids it cancels", () => {
    expect(getToolMetadata("cancel").displayName).toBe("Cancel Background Work")
    expect(cancelToolIds({ ids: ["sh_1", "ses_2"] })).toEqual(["sh_1", "ses_2"])
  })

  test("reads a partial or malformed input as no ids", () => {
    expect(cancelToolIds(undefined)).toEqual([])
    expect(cancelToolIds({ ids: "sh_1" })).toEqual([])
  })
})

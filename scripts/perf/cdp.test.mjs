import assert from "node:assert/strict"
import { test } from "node:test"

import { chromeAutomationArgs, launchChrome } from "./cdp.mjs"

const options = { profileDir: "/tmp/isolated profile", port: 9234 }
const storageArgs = (args) => args.filter((arg) => /^--(use-mock-keychain|password-store|user-data-dir)(=|$)/.test(arg))

test("Chrome keeps isolated storage in both window modes despite conflicting probe flags", () => {
  for (const headless of [false, true]) {
    const args = chromeAutomationArgs({
      ...options, headless,
      extraArgs: ["--password-store=other", "--user-data-dir=/other", "--use-mock-keychain=false"],
    }, "darwin")
    assert.deepEqual(storageArgs(args).sort(), ["--password-store=basic", "--use-mock-keychain", "--user-data-dir=/tmp/isolated profile"])
    assert.equal(args.includes("--headless=new"), headless)
  }
  assert.deepEqual(storageArgs(chromeAutomationArgs({ ...options, extraArgs: ["--password-store=other"] }, "linux")).sort(), ["--password-store=basic", "--user-data-dir=/tmp/isolated profile"])
  assert.deepEqual(storageArgs(chromeAutomationArgs(options, "win32")), ["--user-data-dir=/tmp/isolated profile"])
})

test("the Chrome command handed to the verify wrapper preserves probe and launch safeguards", () => {
  const intercepted = new Error("stop before spawn")
  assert.throws(() => launchChrome({
    ...options, chrome: "chrome", extraArgs: ["--disable-features=ProbeFeature", "--lang=en-US"],
    wrap: (_, args) => {
      const flags = args.filter((arg) => arg.startsWith("--disable-features="))
      assert.equal(flags.length, 1)
      const features = flags[0].split("=")[1].split(",")
      for (const name of ["MacAppCodeSignClone", "CalculateNativeWinOcclusion", "IntensiveWakeUpThrottling", "ProbeFeature"]) {
        assert.ok(features.includes(name))
      }
      assert.ok(args.includes("--lang=en-US"))
      if (process.platform === "darwin") {
        assert.ok(args.includes("--use-mock-keychain"))
      }
      if (process.platform !== "win32") assert.ok(args.includes("--password-store=basic"))
      throw intercepted
    },
  }), (error) => error === intercepted)
})

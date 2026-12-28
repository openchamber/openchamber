import { expect, test } from "nsh/test";

import "../../src/host/app-version";
import { appVersion } from "@/lib/appVersion";
import web from "../../../web/package.json";

test("packages/ui names the version of the OpenChamber this app was built from", () => {
  expect(web.version).toMatch(/^\d+\.\d+\.\d+/);
  expect(appVersion()).toBe(web.version);
});

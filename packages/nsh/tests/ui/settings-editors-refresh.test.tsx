import { describe, expect, test } from "nsh/test";

import { openUnit } from "../helpers/open-unit";

describe("an editor stays in place when its list is read again", () => {
  for (const page of ["commands", "skills"]) {
    for (const field of ["name", "description"]) {
      test(`${page}: typing goes on in the ${field} field`, async () => {
        const app = await openUnit("settings-editors-refresh");
        const input = `id:${page}-${field}`;
        await app.clear(input);
        await app.type(input, "a");
        await app.keyboard.press("f9");
        await app.waitFor("Read 1");
        for (const key of ["b", "c"]) await app.keyboard.press(key);
        expect(app.value(input)).toBe("abc");
      });
    }
  }
});

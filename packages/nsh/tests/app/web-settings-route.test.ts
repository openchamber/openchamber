import { describe, expect, test } from "nsh/test";

import { settingsAddress } from "../../src/app/web-settings-route";

describe("the address of open Settings", () => {
  test("opening adds the page and keeps the chat", () => {
    expect(settingsAddress("https://host.test/?session=ses_a", "appearance")).toBe("https://host.test/?session=ses_a&settings=appearance");
  });

  test("an empty page is the settings home", () => {
    expect(settingsAddress("https://host.test/", " ")).toBe("https://host.test/?settings=home");
  });

  test("closing removes only the settings page", () => {
    expect(settingsAddress("https://host.test/?session=ses_a&settings=chat", null)).toBe("https://host.test/?session=ses_a");
  });

  test("an address that already names the state is left alone", () => {
    expect(settingsAddress("https://host.test/?settings=chat", "chat")).toBeNull();
    expect(settingsAddress("https://host.test/?session=ses_a", null)).toBeNull();
  });
});

import { expect, test } from "bun:test";
import { accountDevicesUrl } from "@/lib/account/accountDevicesUrl";

test("opens the devices section relative to the account origin", () => {
  expect(accountDevicesUrl("https://account.example")).toBe("https://account.example/account/#devices");
});

test("keeps the port and resets the path, query and fragment", () => {
  expect(accountDevicesUrl("http://account.example:8080/old?q=machine#previous")).toBe("http://account.example:8080/account/#devices");
});

test("rejects a missing account origin", () => {
  expect(() => accountDevicesUrl("")).toThrow();
});

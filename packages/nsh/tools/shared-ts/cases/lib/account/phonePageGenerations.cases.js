import { describe, expect, test } from "bun:test";
import { invalidatePhoneAccountPages, isPhoneAccountLeaving, markPhoneAccountLeaving, phoneAccountGeneration, phoneAccountGenerations } from "@/lib/account/phonePageGenerations";

describe("phone account generations", () => {
  test("unknown account starts at 0", () => {
    expect([phoneAccountGeneration("gen-fresh"), isPhoneAccountLeaving("gen-fresh")]);
  });
  test("invalidate increments", () => {
    const steps = [phoneAccountGeneration("gen-a")];
    invalidatePhoneAccountPages("gen-a");
    steps.push(phoneAccountGeneration("gen-a"));
    invalidatePhoneAccountPages("gen-a");
    steps.push(phoneAccountGeneration("gen-a"));
    expect(steps);
  });
  test("snapshot does not follow later changes", () => {
    invalidatePhoneAccountPages("gen-b");
    const taken = phoneAccountGenerations();
    invalidatePhoneAccountPages("gen-b");
    expect([taken("gen-b"), phoneAccountGeneration("gen-b"), taken("gen-unknown")]);
  });
  test("leaving marks and bumps the generation", () => {
    const before = phoneAccountGeneration("leave-a");
    const done = markPhoneAccountLeaving("leave-a");
    const during = [isPhoneAccountLeaving("leave-a"), phoneAccountGeneration("leave-a") - before];
    done();
    expect({ during, after: isPhoneAccountLeaving("leave-a") });
  });
  test("nested leaving is counted", () => {
    const first = markPhoneAccountLeaving("leave-b");
    const second = markPhoneAccountLeaving("leave-b");
    const steps = [isPhoneAccountLeaving("leave-b")];
    first();
    steps.push(isPhoneAccountLeaving("leave-b"));
    first();
    steps.push(isPhoneAccountLeaving("leave-b"));
    second();
    steps.push(isPhoneAccountLeaving("leave-b"));
    expect(steps);
  });
  test("leaving one account does not mark another", () => {
    const done = markPhoneAccountLeaving("leave-c");
    const other = isPhoneAccountLeaving("leave-d");
    done();
    expect(other);
  });
});

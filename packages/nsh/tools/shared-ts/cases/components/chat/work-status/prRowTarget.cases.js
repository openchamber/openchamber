import { describe, expect, test } from "bun:test";
import { resolvePrRowTarget } from "@/components/chat/work-status/prRowTarget";

describe("resolvePrRowTarget", () => {
  test("no directory", () => {
    expect(resolvePrRowTarget({ directory: null, prUrl: "https://x/pr/1", mobile: false, vscode: false }));
  });
  test("empty directory", () => {
    expect(resolvePrRowTarget({ directory: "", prUrl: "https://x/pr/1", mobile: true, vscode: true }));
  });
  test("vscode with url", () => {
    expect(resolvePrRowTarget({ directory: "/a", prUrl: "https://x/pr/1", mobile: false, vscode: true }));
  });
  test("vscode without url", () => {
    expect(resolvePrRowTarget({ directory: "/a", prUrl: null, mobile: false, vscode: true }));
  });
  test("vscode and mobile with url", () => {
    expect(resolvePrRowTarget({ directory: "/a", prUrl: "https://x/pr/1", mobile: true, vscode: true }));
  });
  test("mobile with url", () => {
    expect(resolvePrRowTarget({ directory: "/a", prUrl: "https://x/pr/1", mobile: true, vscode: false }));
  });
  test("mobile without url", () => {
    expect(resolvePrRowTarget({ directory: "/a", prUrl: null, mobile: true, vscode: false }));
  });
  test("mobile with empty url", () => {
    expect(resolvePrRowTarget({ directory: "/a", prUrl: "", mobile: true, vscode: false }));
  });
  test("desktop with url", () => {
    expect(resolvePrRowTarget({ directory: "/a", prUrl: "https://x/pr/1", mobile: false, vscode: false }));
  });
  test("desktop without url", () => {
    expect(resolvePrRowTarget({ directory: "C:\\repo", prUrl: null, mobile: false, vscode: false }));
  });
});

import { describe, expect, test } from "bun:test";
import {
  MCP_DRAFT_OAUTH_UNSET,
  normalizeImportedMcpServerName,
  normalizeMcpServerName,
  readCarriedOAuth
} from "@/components/sections/mcp/mcpDraft";

describe("MCP_DRAFT_OAUTH_UNSET", () => {
  test("constant", () => {
    expect(MCP_DRAFT_OAUTH_UNSET);
  });
});

describe("normalizeMcpServerName", () => {
  test("plain", () => {
    expect(normalizeMcpServerName("github"));
  });
  test("uppercase and spaces", () => {
    expect(normalizeMcpServerName("My Server 2"));
  });
  test("keeps dash and underscore", () => {
    expect(normalizeMcpServerName("a_b-c"));
  });
  test("punctuation", () => {
    expect(normalizeMcpServerName("foo.bar/baz@1"));
  });
  test("unicode and emoji", () => {
    expect(normalizeMcpServerName("Сервер \uD83D\uDE80"));
  });
  test("empty", () => {
    expect(normalizeMcpServerName(""));
  });
  test("surrounding spaces kept as dashes", () => {
    expect(normalizeMcpServerName("  x  "));
  });
});

describe("normalizeImportedMcpServerName", () => {
  test("trims and strips edges", () => {
    expect(normalizeImportedMcpServerName("  My Server  "));
  });
  test("strips leading and trailing dashes and underscores", () => {
    expect(normalizeImportedMcpServerName("__-name-__"));
  });
  test("only punctuation", () => {
    expect(normalizeImportedMcpServerName("!!!"));
  });
  test("inner runs kept", () => {
    expect(normalizeImportedMcpServerName("@scope/pkg--name"));
  });
  test("empty", () => {
    expect(normalizeImportedMcpServerName(""));
  });
  test("emoji edges", () => {
    expect(normalizeImportedMcpServerName("\uD83D\uDE80rocket\uD83D\uDE80"));
  });
});

describe("readCarriedOAuth", () => {
  test("false", () => {
    expect(readCarriedOAuth(false));
  });
  test("undefined", () => {
    expect(readCarriedOAuth(undefined));
  });
  test("empty config", () => {
    expect(readCarriedOAuth({}));
  });
  test("full config", () => {
    expect(readCarriedOAuth({
      client_id: "id",
      client_secret: "secret",
      scope: "read write",
      redirect_uri: "http://localhost/cb",
      callback_port: 8080
    }));
  });
  test("port zero", () => {
    expect(readCarriedOAuth({ callback_port: 0 }));
  });
  test("unset is shared object", () => {
    expect(readCarriedOAuth(undefined) === MCP_DRAFT_OAUTH_UNSET);
  });
});

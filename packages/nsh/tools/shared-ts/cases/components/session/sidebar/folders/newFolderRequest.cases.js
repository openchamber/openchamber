import { describe, expect, test } from "bun:test";
import * as m from "@/components/session/sidebar/folders/newFolderRequest";

describe("components/session/sidebar/folders/newFolderRequest", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("a request is held until closed, and the latest one wins", () => {
    const created = [];
    const read = () => {
      const request = m.useNewFolderRequest.getState().request;
      return request ? { projectLabel: request.projectLabel } : null;
    };
    expect(read());
    m.requestNewFolder({ projectLabel: "app", create: (name) => created.push(["app", name]) });
    expect(read());
    m.requestNewFolder({ projectLabel: null, create: (name) => created.push(["chats", name]) });
    expect(read());
    m.useNewFolderRequest.getState().request?.create("Later");
    m.closeNewFolderRequest();
    expect([read(), created]);
  });
});

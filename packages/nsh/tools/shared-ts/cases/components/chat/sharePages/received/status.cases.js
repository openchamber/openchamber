import { describe, expect, test } from "bun:test";
import { receivedStatusLook, takesAnswerNow } from "@/components/chat/sharePages/received/status";
const page = (status, opened, wantsAnswer, answer = null) => ({ status, opened, wantsAnswer, answer });
const pages = [
  ["answered by me", page("open", true, true, { choice: "a" })],
  ["answer on locked", page("locked", false, false, {})],
  ["locked", page("locked", true, true)],
  ["expired", page("expired", true, true)],
  ["answered elsewhere", page("answered", true, true)],
  ["cancelled", page("cancelled", false, true)],
  ["missing", page("missing", false, false)],
  ["open, not opened", page("open", false, true)],
  ["open, waiting", page("open", true, true)],
  ["open, read only", page("open", true, false)],
  ["unknown status", page("weird", true, true)]
];

describe("receivedStatusLook / takesAnswerNow", () => {
  for (const [name, value] of pages) {
    test(name, () => {
      expect(receivedStatusLook(value));
      expect(takesAnswerNow(value));
    });
  }
});

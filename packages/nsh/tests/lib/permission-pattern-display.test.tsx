import { expect, test } from "nsh/test";

import { getVisiblePermissionPatterns } from "../../src/lib/permission-pattern-display";
import fixture from "./permission-pattern-display.react.fixture.json";

type Case = {
  operation: string;
  input: [string[], string];
  expected: string[];
};

// SAFETY: the frozen fixture is written from the React implementation; each row's input is the call's arguments in order.
const cases = fixture as Case[];

for (const row of cases) {
  test(`${row.operation} matches React for ${JSON.stringify(row.input)}`, () => {
    expect(getVisiblePermissionPatterns(row.input[0], row.input[1])).toEqual(row.expected);
  });
}

test("omits a pattern already rendered as the bash command", () => {
  const command = 'bunx eslint "src/components/session/SessionSidebar.tsx"';

  expect(getVisiblePermissionPatterns([command], command)).toEqual([]);
});

test("preserves distinct permission patterns", () => {
  const command = 'bunx eslint "src/components/session/SessionSidebar.tsx"';

  expect(getVisiblePermissionPatterns(["bunx eslint *", command], command)).toEqual(["bunx eslint *"]);
});

test("omits subcommand patterns already contained in a multiline or piped command", () => {
  const command = "python3 - <<'PY' 2>&1 | head -20\nimport sys\nprint(sys.version)\nPY";

  expect(getVisiblePermissionPatterns(["python3 - <<'PY' 2>&1", "head -20"], command)).toEqual([]);
});

test("keeps a pattern that only appears inside a quoted argument", () => {
  const command = "printf '%s\\n' 'echo from hook'";

  expect(getVisiblePermissionPatterns(["echo from hook"], command)).toEqual(["echo from hook"]);
});

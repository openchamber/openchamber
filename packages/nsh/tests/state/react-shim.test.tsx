import { expect, test } from "nsh/test";

import React, { useCallback, useEffect, useMemo, useState } from "../../src/state/react";

test("memo hooks run as plain calls and lifecycle hooks name the port they need", () => {
  expect(useMemo(() => 41 + 1)).toBe(42);
  const callback = () => "called";
  expect(useCallback(callback)).toBe(callback);
  expect(React.createContext("fallback")).toEqual({ defaultValue: "fallback" });
  expect(() => useEffect()).toThrow("useEffect has no reactive-function form in NSH");
  expect(() => useState()).toThrow("useState has no reactive-function form in NSH");
});

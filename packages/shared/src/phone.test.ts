import { describe, expect, it } from "vitest";
import { toE164India } from "./phone";

describe("toE164India", () => {
  it.each([
    ["98765 43210", "+919876543210"],
    ["+91-98765-43210", "+919876543210"],
    ["09876543210", "+919876543210"],
    ["919876543210", "+919876543210"],
  ])("normalises %s", (input, out) => expect(toE164India(input)).toBe(out));

  it.each(["12345", "5876543210", "98765432101", ""])("rejects %s", (input) => expect(toE164India(input)).toBeNull());
});

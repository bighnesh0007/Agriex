import { describe, expect, it } from "vitest";
import { formatAlertWindow } from "./alerts";

describe("formatAlertWindow", () => {
  it("shows IST regardless of the host time zone", () => {
    // 00:30 UTC is 06:00 IST — the exact case that was wrong before.
    const s = formatAlertWindow({ startsAt: "2026-11-28T00:30:00+00:00", endsAt: "2026-11-28T05:30:00+00:00" });
    expect(s).toMatch(/28 Nov/);
    expect(s).toMatch(/6:00\s?am/i);
    expect(s).toMatch(/11:00\s?am/i);
  });

  it("spells out both days when the window crosses midnight", () => {
    const s = formatAlertWindow({ startsAt: "2026-11-28T15:30:00Z", endsAt: "2026-11-29T00:30:00Z" });
    expect(s).toMatch(/28 Nov.*–.*29 Nov/);
  });
});

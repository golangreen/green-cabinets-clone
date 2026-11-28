import { describe, expect, it } from "vitest";
import { limitKeyFor } from "../../../../supabase/functions/_shared/plans-server/ipkey.ts";

describe("rate limit key", () => {
  it("keeps IPv4 as is", () => expect(limitKeyFor("203.0.113.9")).toBe("203.0.113.9"));
  it("counts IPv6 by its /64", () => {
    expect(limitKeyFor("2001:db8:85a3:12::8a2e:370:7334")).toBe("2001:db8:85a3:12::/64");
    expect(limitKeyFor("2001:db8:85a3:12:ffff:1:2:3")).toBe("2001:db8:85a3:12::/64");
    expect(limitKeyFor("2001:0db8:0000:0012::1")).toBe("2001:db8:0:12::/64");
    expect(limitKeyFor("2001:db8::1")).toBe("2001:db8:0:0::/64");
  });
  it("treats IPv4-mapped IPv6 as IPv4", () => expect(limitKeyFor("::ffff:198.51.100.7")).toBe("198.51.100.7"));
});

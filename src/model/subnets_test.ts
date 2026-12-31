import { assertEquals, assertThrows } from "@std/assert";
import {
  editSubnets,
  effectiveSubnets,
  isExcluded,
  noExclusions,
  normalizeSubnets,
  PRIVATE_IPV4,
  readSubnetSettings,
} from "./subnets.ts";

Deno.test("private networks are opt-in and restricted to RFC1918", () => {
  assertEquals(effectiveSubnets(noExclusions()), []);
  assertEquals(effectiveSubnets(editSubnets(true, "")), PRIVATE_IPV4);
});
Deno.test("normalizes and deduplicates both address families", () => {
  assertEquals(
    normalizeSubnets([
      "192.168.1.99/24",
      "192.168.1.0/24",
      "FD00:0:0:1::42/64",
      "fd00:0:0:1::/64",
      "::ffff:192.0.2.5/120",
    ]),
    ["192.168.1.0/24", "fd00:0:0:1::/64", "::ffff:c000:200/120"],
  );
});
Deno.test("rejects malformed CIDRs without partially accepting a list", () => {
  for (
    const input of [
      "example.com/24",
      "1.2.3.4",
      "256.0.0.1/8",
      "01.0.0.0/8",
      "1.2.3.4/33",
      "fd00::/129",
      "fd00:::1/64",
      "1:2:3:4:5:6:7:8::/64",
      "fe80::1%eth0/64",
      "::ffff:1.2.3.256/128",
      "1.2.3.4/-1",
      "::/1.5",
      "1.2.3.4/",
    ]
  ) {
    assertThrows(() => editSubnets(false, "10.0.0.0/8," + input));
  }
});
Deno.test("the combined unique list is capped at 256", () => {
  const list = Array.from({ length: 256 }, (_, i) => `198.51.100.${i}/32`);
  assertEquals(normalizeSubnets([...list, list[0]]).length, 256);
  assertThrows(() => editSubnets(true, list.join(",")));
  assertThrows(() => normalizeSubnets([...list, "fd00::/64"]));
});
Deno.test("restores settings safely and keeps old settings compatible", () => {
  assertEquals(readSubnetSettings(undefined), noExclusions());
  assertEquals(
    readSubnetSettings({ privateIPv4: true, custom: ["bad"] }),
    noExclusions(),
  );
  const value = editSubnets(true, "fd00::123/64, 192.168.1.10/24");
  assertEquals(readSubnetSettings(JSON.parse(JSON.stringify(value))), value);
});
Deno.test("family-specific /0 and exact host prefixes match correctly", () => {
  assertEquals(normalizeSubnets(["255.255.255.255/0", "ffff::1/0"]), [
    "0.0.0.0/0",
    "::/0",
  ]);
  assertEquals(isExcluded("192.168.1.24", PRIVATE_IPV4), true);
  assertEquals(isExcluded("172.32.0.1", PRIVATE_IPV4), false);
  assertEquals(isExcluded("fd00::42", ["fd00::/64"]), true);
  assertEquals(isExcluded("fd01::42", ["fd00::/64"]), false);
  assertEquals(isExcluded("fd00::42", ["0.0.0.0/0"]), false);
  assertEquals(isExcluded("192.0.2.8", ["192.0.2.7/32"]), false);
  assertEquals(isExcluded("::ffff:192.0.2.5", ["192.0.2.0/24"]), false);
});

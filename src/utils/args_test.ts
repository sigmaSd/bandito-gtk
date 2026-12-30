import { assertEquals } from "@std/assert";
import { parseArgs } from "./args.ts";

Deno.test("the interface and --hidden come in any order", () => {
  assertEquals(parseArgs([]), { hidden: false, interface: null });
  assertEquals(parseArgs(["wlan0"]), { hidden: false, interface: "wlan0" });
  assertEquals(parseArgs(["--hidden"]), { hidden: true, interface: null });
  for (const args of [["--hidden", "wlan0"], ["wlan0", "--hidden"]]) {
    assertEquals(parseArgs(args), { hidden: true, interface: "wlan0" });
  }
});

import { assertEquals } from "@std/assert";
import { applyDemoGlobalLimits, DemoBackend } from "./demo.ts";
import type { ConnectionSample, Sample } from "../model/store.ts";

Deno.test("demo exempt LAN share does not consume the global budget", () => {
  const samples: Sample[] = [{ name: "sync", download: 100, upload: 100 }];
  const connections: ConnectionSample[] = [
    {
      process: "sync",
      host: "192.168.1.24",
      protocol: "tcp",
      remotePort: 1,
      localPort: 2,
      download: 40,
      upload: 60,
    },
    {
      process: "sync",
      host: "relay.example",
      protocol: "tcp",
      remotePort: 1,
      localPort: 3,
      download: 60,
      upload: 40,
    },
  ];
  applyDemoGlobalLimits(samples, connections, { download: 20, upload: 10 }, [
    "192.168.0.0/16",
  ]);
  assertEquals([connections[0].download, connections[0].upload], [40, 60]);
  assertEquals([connections[1].download, connections[1].upload], [20, 10]);
  assertEquals([samples[0].download, samples[0].upload], [60, 70]);
});
Deno.test("demo accepts and clears subnet lists", async () => {
  const backend = new DemoBackend();
  assertEquals(backend.supportsSubnetExclusions, true);
  await backend.setSubnetExclusions(["fd00::/64"]);
  await backend.setSubnetExclusions([]);
});

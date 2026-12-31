import { assertEquals, assertRejects } from "@std/assert";
import {
  chooseNetleash,
  convert,
  EbpfBackend,
  PACKAGED_NETLEASH,
} from "./ebpf.ts";

Deno.test("helper samples become app, unidentified and connection samples", () => {
  const { samples, connections } = convert({
    interface: "wlan0",
    total: { rx: 1500, tx: 300 },
    apps: [
      { id: "org.mozilla.firefox", kind: "app", rx: 1000, tx: 200 },
      { id: "NetworkManager", kind: "service", rx: 100, tx: 50 },
    ],
    connections: [
      {
        app: "org.mozilla.firefox",
        protocol: "tcp",
        remote: "2606:4700::1",
        host: "example.com",
        remotePort: 443,
        localPort: 51000,
        rx: 1000,
        tx: 200,
      },
      {
        app: "NetworkManager",
        protocol: "icmp",
        remote: "192.168.1.1",
        host: null,
        remotePort: 0,
        localPort: 0,
        rx: 1,
        tx: 1,
      },
    ],
  });
  assertEquals(samples, [
    { name: "org.mozilla.firefox", download: 1000, upload: 200 },
    { name: "NetworkManager", download: 100, upload: 50 },
    { name: "<UNKNOWN>", download: 400, upload: 50 },
  ]);
  assertEquals(connections, [{
    process: "org.mozilla.firefox",
    protocol: "tcp",
    host: "example.com",
    remotePort: 443,
    localPort: 51000,
    download: 1000,
    upload: 200,
  }]);
});

Deno.test("per-process traffic, from netleash after 0.2.1, is kept", () => {
  const { samples } = convert({
    interface: "wlan0",
    total: { rx: 100, tx: 10 },
    apps: [{
      id: "org.gnome.Ptyxis",
      kind: "app",
      rx: 100,
      tx: 10,
      processTraffic: [{ pid: 52107, name: "wget", rx: 90, tx: 10 }],
    }],
    connections: [],
  });
  assertEquals(samples, [{
    name: "org.gnome.Ptyxis",
    download: 100,
    upload: 10,
    processes: [{ pid: 52107, name: "wget", download: 90, upload: 10 }],
  }]);
});

Deno.test("exited processes are passed on, and none from older netleash", () => {
  const sample = {
    interface: "wlan0",
    total: { rx: 0, tx: 0 },
    apps: [],
    connections: [],
  };
  assertEquals(convert({ ...sample, exitedProcesses: [4100] }).exited, [4100]);
  assertEquals(convert(sample).exited, []);
});

Deno.test("no unidentified sample when apps account for everything", () => {
  const { samples } = convert({
    interface: "wlan0",
    total: { rx: 100, tx: 10 },
    apps: [{ id: "steam", kind: "app", rx: 120, tx: 10 }],
    connections: [],
  });
  assertEquals(samples.map((s) => s.name), ["steam"]);
});

const plan = (overrides: Partial<Parameters<typeof chooseNetleash>[0]>) =>
  chooseNetleash({
    path: null,
    capable: () => false,
    flatpak: false,
    ...overrides,
  });

Deno.test("a netleash with its capabilities runs as the user", () => {
  assertEquals(
    plan({ path: "/home/u/.cargo/bin/netleash", capable: () => true }),
    { kind: "capable", command: ["/home/u/.cargo/bin/netleash"] },
  );
  assertEquals(
    plan({ path: "/usr/bin/netleash", capable: () => true, flatpak: true }),
    {
      kind: "capable",
      command: ["flatpak-spawn", "--host", "/usr/bin/netleash"],
    },
  );
});

Deno.test("a netleash without capabilities on the PATH is never run as root", () => {
  // It may be user-writable (~/.cargo/bin): use the checked download instead.
  assertEquals(plan({ path: "/home/u/.cargo/bin/netleash" }), {
    kind: "pinned",
  });
});

Deno.test("NETLEASH overrides, through pkexec without capabilities", () => {
  assertEquals(plan({ env: "/tmp/netleash" }), {
    kind: "override",
    command: ["pkexec", "/tmp/netleash"],
  });
  assertEquals(plan({ env: "/tmp/netleash", capable: () => true }), {
    kind: "capable",
    command: ["/tmp/netleash"],
  });
});

Deno.test("otherwise the pinned download is used, in the Flatpak too", () => {
  assertEquals(plan({}), { kind: "pinned" });
  assertEquals(plan({ flatpak: true }), { kind: "pinned" });
});

Deno.test("the packaged netleash runs through pkexec", () => {
  assertEquals(plan({ packaged: PACKAGED_NETLEASH }), {
    kind: "packaged",
    command: ["pkexec", PACKAGED_NETLEASH],
  });
});

Deno.test("a capable netleash on the PATH comes before the packaged one", () => {
  assertEquals(
    plan({
      path: "/usr/local/bin/netleash",
      capable: (p) => p === "/usr/local/bin/netleash",
      packaged: PACKAGED_NETLEASH,
    }),
    { kind: "capable", command: ["/usr/local/bin/netleash"] },
  );
});

Deno.test("a packaged netleash given capabilities runs as the user", () => {
  assertEquals(
    plan({ packaged: PACKAGED_NETLEASH, capable: () => true }),
    { kind: "capable", command: [PACKAGED_NETLEASH] },
  );
});

Deno.test("the Flatpak ignores a packaged netleash on the host", () => {
  assertEquals(plan({ packaged: PACKAGED_NETLEASH, flatpak: true }), {
    kind: "pinned",
  });
});

Deno.test("backend negotiates and correlates real helper stdout replies", async () => {
  const script = `
printf '%s\\n' '{"type":"ready","version":"0.3.0","features":["exclude_subnets"]}'
while IFS= read -r line; do
  case "$line" in
    *'"cmd":"stop"'*) exit 0 ;;
    *'"cmd":"exclude_subnets"'*'"request_id":1'*) printf '%s\\n' '{"type":"subnets_updated","request_id":1}' ;;
    *'"cmd":"exclude_subnets"'*'"request_id":2'*) printf '%s\\n' '{"type":"error","request_id":2,"message":"test rejection"}' ;;
  esac
done
`;
  const backend = new EbpfBackend(() => ({
    command: ["/bin/sh", "-c", script],
    script: null,
  }));
  try {
    await backend.start("lo", {
      sample: () => {},
      program: () => {},
      failure: () => {},
    });
    assertEquals(backend.supportsSubnetExclusions, true);
    await backend.setSubnetExclusions(["10.0.0.0/8"]);
    await assertRejects(
      () => backend.setSubnetExclusions([]),
      Error,
      "test rejection",
    );
  } finally {
    await backend.stop();
  }
});

Deno.test("legacy ready events keep ordinary backend commands usable", async () => {
  const script = `
printf '%s\\n' '{"type":"ready","version":"0.2.1"}'
while IFS= read -r line; do
  case "$line" in
    *'"cmd":"stop"'*) exit 0 ;;
    *'"cmd":"exclude_subnets"'*) exit 1 ;;
  esac
done
`;
  const backend = new EbpfBackend(() => ({
    command: ["/bin/sh", "-c", script],
    script: null,
  }));
  try {
    await backend.start("lo", {
      sample: () => {},
      program: () => {},
      failure: () => {},
    });
    assertEquals(backend.supportsSubnetExclusions, false);
    await assertRejects(
      () => backend.setSubnetExclusions([]),
      Error,
      "does not support",
    );
    await backend.setLimits({ kind: "global" }, {
      download: 1000,
      upload: null,
    });
  } finally {
    await backend.stop();
  }
});

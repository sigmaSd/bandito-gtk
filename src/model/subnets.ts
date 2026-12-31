/** Global-limit exceptions, independent of per-app limits. */
export interface SubnetSettings {
  privateIPv4: boolean;
  custom: string[];
}

export const PRIVATE_IPV4 = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"];
export const MAX_SUBNETS = 256;

export function noExclusions(): SubnetSettings {
  return { privateIPv4: false, custom: [] };
}

type Network = { bits: 32 | 128; value: bigint; prefix: number };

function ipv4(ip: string): bigint {
  const parts = ip.split(".");
  if (
    parts.length !== 4 ||
    parts.some((p) => !/^(0|[1-9][0-9]{0,2})$/.test(p) || Number(p) > 255)
  ) throw new Error("Invalid IPv4 address");
  return parts.reduce((n, p) => (n << 8n) | BigInt(p), 0n);
}

function ipv6(ip: string): bigint {
  // Support IPv4-embedded IPv6, without treating it as an IPv4 network.
  if (ip.includes(".")) {
    const colon = ip.lastIndexOf(":");
    if (colon < 0) throw new Error("Invalid IPv6 address");
    const v4 = ipv4(ip.slice(colon + 1));
    ip = ip.slice(0, colon + 1) +
      (v4 >> 16n).toString(16) + ":" + (v4 & 65535n).toString(16);
  }
  const halves = ip.split("::");
  if (halves.length > 2) throw new Error("Invalid IPv6 compression");
  const groups = (s: string) => s ? s.split(":") : [];
  const left = groups(halves[0]);
  const right = groups(halves[1] ?? "");
  const count = left.length + right.length;
  if (
    (halves.length === 1 && count !== 8) ||
    (halves.length === 2 && count >= 8)
  ) {
    throw new Error("Invalid IPv6 length");
  }
  const words = [...left, ...Array(8 - count).fill("0"), ...right];
  if (words.some((w) => !/^[0-9a-f]{1,4}$/i.test(w))) {
    throw new Error("Invalid IPv6 address");
  }
  return words.reduce((n, w) => (n << 16n) | BigInt("0x" + w), 0n);
}

function mask(value: bigint, bits: number, prefix: number): bigint {
  const shift = BigInt(bits - prefix);
  return (value >> shift) << shift;
}

function parse(cidr: string): Network {
  try {
    const parts = cidr.trim().split("/");
    if (parts.length !== 2 || !/^[0-9]{1,3}$/.test(parts[1])) {
      throw new Error("CIDR prefix required");
    }
    const ip = parts[0];
    const bits = ip.includes(":") ? 128 : 32;
    const prefix = Number(parts[1]);
    if (prefix > bits) throw new Error("Prefix out of range");
    const value = bits === 32 ? ipv4(ip) : ipv6(ip);
    return { bits, prefix, value: mask(value, bits, prefix) };
  } catch {
    throw new Error(`Invalid subnet: ${cidr}`);
  }
}

function format(net: Network): string {
  const { bits, value, prefix } = net;
  if (bits === 32) {
    return [24n, 16n, 8n, 0n].map((shift) => Number((value >> shift) & 255n))
      .join(".") + "/" + prefix;
  }
  const words = Array.from(
    { length: 8 },
    (_, i) => ((value >> BigInt(112 - i * 16)) & 65535n).toString(16),
  );
  // Compress the longest run of zero words, preferring the first on ties.
  let start = -1;
  let length = 1;
  for (let i = 0; i < words.length;) {
    if (words[i] !== "0") {
      i++;
      continue;
    }
    let end = i + 1;
    while (words[end] === "0") end++;
    if (end - i > length) {
      start = i;
      length = end - i;
    }
    i = end;
  }
  const ip = start < 0
    ? words.join(":")
    : words.slice(0, start).join(":") + "::" +
      words.slice(start + length).join(":");
  return ip + "/" + prefix;
}

/** Validate the entire list, mask host bits and deduplicate. */
export function normalizeSubnets(values: readonly string[]): string[] {
  const unique = [...new Set(values.map((value) => format(parse(value))))];
  if (unique.length > MAX_SUBNETS) {
    throw new Error(`At most ${MAX_SUBNETS} distinct subnets are allowed`);
  }
  return unique;
}

export function effectiveSubnets(settings: SubnetSettings): string[] {
  return normalizeSubnets([
    ...(settings.privateIPv4 ? PRIVATE_IPV4 : []),
    ...settings.custom,
  ]);
}

export function editSubnets(
  privateIPv4: boolean,
  text: string,
): SubnetSettings {
  const custom = normalizeSubnets(text.trim().split(/[\s,]+/).filter(Boolean));
  const settings = { privateIPv4, custom };
  effectiveSubnets(settings); // Enforce the combined limit, not just custom.
  return settings;
}

/** Old settings omit this field; malformed saved values fail closed. */
export function readSubnetSettings(raw: unknown): SubnetSettings {
  if (raw === undefined) return noExclusions();
  try {
    if (raw === null || typeof raw !== "object") {
      throw new Error("Invalid settings");
    }
    const value = raw as Record<string, unknown>;
    if (
      typeof value.privateIPv4 !== "boolean" || !Array.isArray(value.custom) ||
      !value.custom.every((s: unknown) => typeof s === "string")
    ) {
      throw new Error("Invalid settings");
    }
    const result = {
      privateIPv4: value.privateIPv4,
      custom: normalizeSubnets(value.custom as string[]),
    };
    effectiveSubnets(result);
    return result;
  } catch {
    console.warn("Invalid saved subnet exclusions; no exclusions restored.");
    return noExclusions();
  }
}

/** Demo-only matching against literal simulated endpoint addresses. */
export function isExcluded(ip: string, subnets: readonly string[]): boolean {
  try {
    const bits = ip.includes(":") ? 128 : 32;
    const address = bits === 32 ? ipv4(ip) : ipv6(ip);
    return subnets.some((cidr) => {
      const network = parse(cidr);
      return network.bits === bits &&
        mask(address, bits, network.prefix) === network.value;
    });
  } catch {
    return false;
  }
}

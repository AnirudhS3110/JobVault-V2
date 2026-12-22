import { isIP } from 'node:net';

/**
 * Decides whether an IP address may be contacted by the extraction code: only globally routable
 * unicast addresses pass. Anything unparseable is treated as not public (fail closed).
 *
 * Own implementation on purpose: the rules are short, security-critical and must be easy to read
 * and test, including IPv4-mapped and NAT64 IPv6 forms that would otherwise hide a private IPv4.
 */

// IPv4 ranges that are not globally routable (IANA special-purpose registry, RFC 6890 and updates).
const NON_PUBLIC_IPV4_RANGES: ReadonlyArray<readonly [network: string, bits: number]> = [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, includes the cloud metadata address
  ['168.63.129.16', 32], // Azure's internal platform service, which looks public
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay (deprecated)
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, includes the broadcast address
];

// Inside the IPv6 global unicast block 2000::/3, ranges that are still not for general use.
const NON_PUBLIC_IPV6_RANGES: ReadonlyArray<readonly [network: string, bits: number]> = [
  ['2001::', 23], // IETF protocol assignments, includes Teredo (2001::/32)
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['3fff::', 20], // documentation
];

function parseIPv4(address: string): number[] | null {
  if (isIP(address) !== 4) {
    return null;
  }
  return address.split('.').map(Number);
}

function ipv4ToNumber(octets: readonly number[]): number {
  const [a = 0, b = 0, c = 0, d = 0] = octets;
  return a * 16_777_216 + b * 65_536 + c * 256 + d;
}

function inIpv4Range(value: number, network: string, bits: number): boolean {
  const networkValue = ipv4ToNumber(parseIPv4(network) ?? []);
  const size = 2 ** (32 - bits);
  return Math.floor(value / size) === Math.floor(networkValue / size);
}

function isPublicIPv4(octets: readonly number[]): boolean {
  const value = ipv4ToNumber(octets);
  return !NON_PUBLIC_IPV4_RANGES.some(([network, bits]) => inIpv4Range(value, network, bits));
}

/** The 16 bytes of an IPv6 address, or null if it is malformed (zone ids are refused). */
function parseIPv6(address: string): number[] | null {
  if (isIP(address) !== 6 || address.includes('%')) {
    return null;
  }

  let text = address;
  if (address.includes('.')) {
    // Dotted IPv4 tail, as in ::ffff:1.2.3.4. Rewrite it as two hex groups.
    const split = address.lastIndexOf(':');
    const tail = parseIPv4(address.slice(split + 1));
    if (!tail) {
      return null;
    }
    const high = ((tail[0] ?? 0) << 8) | (tail[1] ?? 0);
    const low = ((tail[2] ?? 0) << 8) | (tail[3] ?? 0);
    text = `${address.slice(0, split + 1)}${high.toString(16)}:${low.toString(16)}`;
  }

  const halves = text.split('::');
  if (halves.length > 2) {
    return null;
  }
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) {
    return null;
  }

  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  const bytes: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) {
      return null;
    }
    const value = parseInt(group, 16);
    bytes.push(value >> 8, value & 0xff);
  }
  return bytes.length === 16 ? bytes : null;
}

function startsWithBits(bytes: readonly number[], prefix: readonly number[], bits: number): boolean {
  for (let bit = 0; bit < bits; bit += 1) {
    const index = Math.floor(bit / 8);
    const mask = 0x80 >> bit % 8;
    if (((bytes[index] ?? 0) & mask) !== ((prefix[index] ?? 0) & mask)) {
      return false;
    }
  }
  return true;
}

function isPublicIPv6(bytes: readonly number[]): boolean {
  const zeros = (from: number, to: number): boolean => bytes.slice(from, to).every((byte) => byte === 0);

  // IPv4-mapped (::ffff:a.b.c.d): the address is whatever the embedded IPv4 address is.
  if (zeros(0, 10) && bytes[10] === 0xff && bytes[11] === 0xff) {
    return isPublicIPv4(bytes.slice(12));
  }
  // NAT64 well-known prefix (64:ff9b::/96): again the embedded IPv4 address decides.
  if (bytes[0] === 0 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b && zeros(4, 12)) {
    return isPublicIPv4(bytes.slice(12));
  }

  // Everything else must be global unicast (2000::/3). That alone excludes ::, ::1, unique-local
  // (fc00::/7), link-local (fe80::/10), site-local, multicast and the deprecated IPv4-compatible
  // form; the sub-ranges below are the parts of 2000::/3 that are not for general use.
  if (((bytes[0] ?? 0) & 0xe0) !== 0x20) {
    return false;
  }
  return !NON_PUBLIC_IPV6_RANGES.some(([network, bits]) => {
    const prefix = parseIPv6(network);
    return prefix !== null && startsWithBits(bytes, prefix, bits);
  });
}

/** True only for a globally routable unicast IPv4 or IPv6 address (a bracketed IPv6 is accepted). */
export function isPublicIpAddress(address: string): boolean {
  const bare = address.startsWith('[') && address.endsWith(']') ? address.slice(1, -1) : address;

  const ipv4 = parseIPv4(bare);
  if (ipv4) {
    return isPublicIPv4(ipv4);
  }
  const ipv6 = parseIPv6(bare);
  return ipv6 !== null && isPublicIPv6(ipv6);
}

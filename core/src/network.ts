import net from 'node:net';
import os from 'node:os';

// Where phones reach the Hub. Keep the port in sync with core/avahi/neuron.service (a test
// checks both).
export const HUB_PORT = 7443;

// Where the Hub listens for phones now: what the pairing QR and the desktop show.
export interface HubAddress {
  id: string;
  name: string;
  port: number;
  // IPv4 addresses a phone can try, home network first, then the family VPN.
  addresses: string[];
  fingerprint: string;
}

export interface HubNetwork {
  // Starts listening for phones if the Hub does not yet, and says where.
  open(): Promise<HubAddress>;
  // Where the Hub listens now, or null when it does not.
  current(): HubAddress | null;
  // Stops listening when no phone is paired or waiting and no pairing QR is live.
  closeIfUnneeded(): Promise<void>;
  close(): Promise<void>;
}

// The family VPN (Tailscale or Headscale, decision 4): 100.64.0.0/10 and fd7a:115c:a1e0::/48.
const VPN = new net.BlockList();
VPN.addSubnet('100.64.0.0', 10, 'ipv4');
VPN.addSubnet('fd7a:115c:a1e0::', 48, 'ipv6');

// Only the home network and the family VPN may connect: private IPv4 ranges, link-local,
// loopback and IPv6 unique-local addresses. Anything else (the internet, for example through
// this computer's public IPv6 address) is turned away before TLS starts.
const HOME = new net.BlockList();
for (const [address, prefix] of [
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['169.254.0.0', 16],
  ['127.0.0.0', 8],
  ['100.64.0.0', 10],
] as const) {
  HOME.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [
  ['fc00::', 7],
  ['fe80::', 10],
  ['::1', 128],
] as const) {
  HOME.addSubnet(address, prefix, 'ipv6');
}

export function isHomePeer(address: string | undefined): boolean {
  if (!address) return false;
  const plain = address.replace(/%.*$/, ''); // a link-local address may carry its interface
  const mapped = plain.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i); // IPv4 on an IPv6 socket
  if (mapped) return HOME.check(mapped[1], 'ipv4');
  if (net.isIPv4(plain)) return HOME.check(plain, 'ipv4');
  if (net.isIPv6(plain)) return HOME.check(plain, 'ipv6');
  return false;
}

// Interfaces no phone can reach this computer through (containers, VMs, the Cloudflare WARP tunnel).
const VIRTUAL_INTERFACE = /^(lo|docker|br-|veth|virbr|vmnet|vboxnet|podman|cni|flannel|lxc|lxd|CloudflareWARP)/;

// This computer's IPv4 addresses a phone can try, home network first, then the family VPN.
export function hubAddresses(interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): string[] {
  const home: string[] = [];
  const vpn: string[] = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    if (VIRTUAL_INTERFACE.test(name)) continue;
    for (const entry of entries ?? []) {
      if (entry.internal || entry.family !== 'IPv4' || entry.address.startsWith('169.254.') || !isHomePeer(entry.address)) continue;
      (VPN.check(entry.address, 'ipv4') ? vpn : home).push(entry.address);
    }
  }
  return [...home, ...vpn];
}

// What the desktop's pairing QR says: everything a phone needs to find this Hub, trust its
// key and pair once.
export function pairingUri(hub: HubAddress, code: string): string {
  const query = new URLSearchParams({
    v: '1',
    hub: hub.id,
    name: hub.name,
    addr: hub.addresses.join(','),
    port: String(hub.port),
    fp: hub.fingerprint,
    code,
  });
  return `neuron://pair?${query}`;
}

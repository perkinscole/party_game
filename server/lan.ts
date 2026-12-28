import { networkInterfaces } from 'node:os';

// Adapters made by virtual machines, containers and VPNs, which phones cannot reach.
const VIRTUAL = /docker|veth|vethernet|virtual|vmware|vbox|virbr|^br-|wsl|tun|tap|utun|tailscale|zerotier|wg/i;

function rank(name: string, address: string): number {
  let score = 0;
  if (VIRTUAL.test(name)) score += 10;
  if (address.startsWith('169.254.')) score += 20;
  if (!/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)) score += 5;
  if (!address.startsWith('192.168.')) score += 1;
  return score;
}

/** This computer's IPv4 addresses, the one phones can most likely reach first. */
export function lanAddresses(interfaces = networkInterfaces()): string[] {
  return Object.entries(interfaces)
    .flatMap(([name, list]) => (list ?? [])
      .filter((i) => i.family === 'IPv4' && !i.internal)
      .map((i) => ({ address: i.address, score: rank(name, i.address) })))
    .sort((a, b) => a.score - b.score)
    .map((i) => i.address);
}

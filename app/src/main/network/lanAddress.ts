import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os'

type Interfaces = Record<string, NetworkInterfaceInfo[] | undefined>

const VIRTUAL_NAME = /virtual|vbox|vmware|vethernet|hyper-v|wsl|docker|loopback/i
// Dải MAC của VirtualBox, VMware, Hyper-V, Docker: card ảo có khi mang tên "Ethernet 2".
const VIRTUAL_MAC = /^(0a:00:27|08:00:27|00:50:56|00:0c:29|00:05:69|00:1c:14|00:15:5d|02:42:)/i

/** Bỏ địa chỉ của card mạng ảo (VirtualBox, VMware, Hyper-V, WSL, Docker) nếu còn card thật. */
export function preferPhysicalHosts(hosts: string[], interfaces: Interfaces = networkInterfaces()): string[] {
  const physical = Object.entries(interfaces)
    .filter(([name]) => !VIRTUAL_NAME.test(name))
    .flatMap(([, list]) => (list ?? []).filter((item) => !VIRTUAL_MAC.test(item.mac)).map((item) => item.address))
  const preferred = hosts.filter((host) => physical.includes(host))
  return preferred.length ? preferred : hosts
}

/** Địa chỉ để máy khách gõ vào: ưu tiên card thật có địa chỉ mạng nội bộ. */
export function localNetworkAddress(interfaces: Interfaces = networkInterfaces()): string | null {
  const all = Object.values(interfaces).flatMap((list) => list ?? [])
    .filter((item) => item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.')).map((item) => item.address)
  const hosts = preferPhysicalHosts(all, interfaces)
  return hosts.find((host) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) ?? hosts[0] ?? null
}

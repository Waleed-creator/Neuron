import type net from 'node:net';
import os from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import { hubId, networkNeeded } from './devices';
import { HUB_PORT, hubAddresses, isHomePeer, type HubAddress, type HubNetwork } from './network';
import { buildDeviceServer } from './server';
import { loadHubTls } from './tls';

// How often a listening Hub checks whether it still needs to (a pairing QR ran out).
const CHECK_EVERY_MS = 60 * 1000;

export interface HubListenerOptions {
  db: DatabaseSync;
  version: string;
  startedAt: number;
  backupDir: string;
  // Where the Hub's TLS key and certificate live.
  tlsDir: string;
  port?: number;
  // '::' (every IPv4 and IPv6 address of this computer) unless set, for tests.
  host?: string;
  logger?: FastifyServerOptions['logger'];
  // Called each time the Hub starts listening.
  onOpen?: () => void;
}

// Listens for phones over HTTPS while they need it (devices.ts networkNeeded), and only for
// the home network and the family VPN (network.ts isHomePeer).
export function createHubListener(options: HubListenerOptions): HubNetwork {
  let app: FastifyInstance | null = null;
  let hub: HubAddress | null = null;
  let opening: Promise<HubAddress> | null = null;
  let closing: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function start(): Promise<HubAddress> {
    const tls = loadHubTls(options.tlsDir);
    const id = hubId(options.db);
    const server = buildDeviceServer({
      version: options.version,
      db: options.db,
      hubId: id,
      tls,
      backupDir: options.backupDir,
      logger: options.logger,
      startedAt: options.startedAt,
      // After the answer is sent: a phone that removes itself still gets its answer.
      onDevicesChanged: () => setImmediate(() => void closeIfUnneeded()),
    });
    // Before TLS starts: an address outside the home network and the VPN gets nothing.
    server.server.prependListener('connection', (socket: net.Socket) => {
      if (!isHomePeer(socket.remoteAddress)) socket.destroy();
    });
    try {
      await server.listen({ port: options.port ?? HUB_PORT, host: options.host ?? '::' });
    } catch (error) {
      await server.close();
      throw error;
    }
    const { port } = server.server.address() as net.AddressInfo;
    app = server;
    hub = { id, name: `NEURON on ${os.hostname()}`, port, addresses: hubAddresses(), fingerprint: tls.fingerprint };
    timer = setInterval(() => void closeIfUnneeded(), CHECK_EVERY_MS);
    timer.unref();
    server.log.info({ port }, 'listening for phones');
    options.onOpen?.();
    return hub;
  }

  // The addresses are read again each time: DHCP or the VPN may have changed them.
  const current = () => (hub ? { ...hub, addresses: hubAddresses() } : null);

  async function open(): Promise<HubAddress> {
    if (hub) return current()!;
    // A Hub that just stopped listening lets go of its port first.
    if (closing) await closing;
    opening ??= start().finally(() => (opening = null));
    return opening;
  }

  async function close(): Promise<void> {
    if (timer) clearInterval(timer);
    timer = null;
    const server = app;
    app = null;
    hub = null;
    if (server) {
      server.log.info('stopped listening for phones');
      closing = server.close().finally(() => (closing = null));
      await closing;
    }
  }

  async function closeIfUnneeded(): Promise<void> {
    if (opening) await opening.catch(() => undefined);
    if (app && !networkNeeded(options.db)) await close();
  }

  return { open, current, closeIfUnneeded, close };
}

import fs from 'node:fs';
import type os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HUB_PORT, hubAddresses, isHomePeer, pairingUri } from '../src/network';

const v4 = (address: string, internal = false): os.NetworkInterfaceInfo => ({
  address,
  netmask: '255.255.255.0',
  family: 'IPv4',
  mac: '00:00:00:00:00:00',
  internal,
  cidr: null,
});
const v6 = (address: string): os.NetworkInterfaceInfo => ({
  address,
  netmask: 'ffff:ffff:ffff:ffff::',
  family: 'IPv6',
  mac: '00:00:00:00:00:00',
  internal: false,
  cidr: null,
  scopeid: 0,
});

describe('who may connect to the Hub', () => {
  it('is the home network, the family VPN and this computer', () => {
    for (const address of ['192.168.1.20', '10.42.0.15', '172.31.255.1', '100.64.0.1', '100.127.255.254', '127.0.0.1', '::1', 'fe80::1%eno1', 'fd7a:115c:a1e0::5', '::ffff:10.0.0.2']) {
      expect(isHomePeer(address), address).toBe(true);
    }
  });

  it('is nobody on the internet', () => {
    for (const address of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2400:adc7:5901:6200:6e0b:84ff:fe0c:14fa', '::ffff:1.1.1.1', '', undefined, 'not-an-address']) {
      expect(isHomePeer(address), String(address)).toBe(false);
    }
  });
});

describe("the Hub's addresses for phones", () => {
  it('are its home network addresses, then its VPN address; never containers, loopback, the WARP tunnel or IPv6', () => {
    expect(
      hubAddresses({
        lo: [v4('127.0.0.1', true)],
        eno1: [v4('192.168.1.7'), v6('2400:adc7:5901:6200:6e0b:84ff:fe0c:14fa'), v6('fe80::6e0b:84ff:fe0c:14fa')],
        tailscale0: [v4('100.101.102.103')],
        wlx500ff59294c4: [v4('10.42.0.1')],
        docker0: [v4('172.17.0.1')],
        'br-01b3c957c8b7': [v4('172.21.0.1')],
        veth9a9d790: [v6('fe80::8456:4ff:fe05:753a')],
        CloudflareWARP: [v4('172.16.0.2')],
        ppp0: [v4('203.0.113.5')],
        eth9: [v4('169.254.10.10')],
      }),
    ).toEqual(['192.168.1.7', '10.42.0.1', '100.101.102.103']);
  });
});

describe('the pairing QR', () => {
  it('carries the Hub, its addresses, port and key fingerprint, and the code', () => {
    const uri = pairingUri(
      { id: 'hub-id', name: 'NEURON on desk pc', port: 7443, addresses: ['192.168.1.7', '100.101.102.103'], fingerprint: 'abc_DEF-123' },
      'the-code',
    );
    expect(uri.startsWith('neuron://pair?')).toBe(true);
    expect(Object.fromEntries(new URL(uri).searchParams)).toEqual({
      v: '1',
      hub: 'hub-id',
      name: 'NEURON on desk pc',
      addr: '192.168.1.7,100.101.102.103',
      port: '7443',
      fp: 'abc_DEF-123',
      code: 'the-code',
    });
  });
});

describe('mDNS', () => {
  it('announces the port the Hub listens on', () => {
    const service = fs.readFileSync(path.join(__dirname, '../avahi/neuron.service'), 'utf8');
    expect(service).toContain('<type>_neuron._tcp</type>');
    expect(service).toContain(`<port>${HUB_PORT}</port>`);
  });
});

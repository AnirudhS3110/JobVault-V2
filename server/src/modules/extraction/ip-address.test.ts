import { describe, expect, it } from 'vitest';
import { isPublicIpAddress } from './ip-address.js';

describe('isPublicIpAddress: IPv4', () => {
  it.each([
    '8.8.8.8',
    '1.1.1.1',
    '93.184.216.34',
    '11.0.0.1',
    '126.255.255.255',
    '128.0.0.1',
    '172.15.255.255', // just below 172.16.0.0/12
    '172.32.0.1', // just above it
    '100.63.255.255', // just below the carrier-grade NAT range
    '100.128.0.1', // just above it
    '169.253.255.255',
    '169.255.0.1',
    '192.167.255.255',
    '192.169.0.1',
    '198.17.255.255',
    '198.20.0.1',
    '168.63.129.15', // just below Azure's platform address
    '168.63.129.17', // just above it
    '223.255.255.255',
  ])('treats %s as public', (address) => {
    expect(isPublicIpAddress(address)).toBe(true);
  });

  it.each([
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '10.255.255.255',
    '100.64.0.1',
    '100.127.255.255',
    '127.0.0.1',
    '127.255.255.254',
    '169.254.169.254', // cloud metadata endpoint
    '169.254.0.1',
    '168.63.129.16', // Azure platform address
    '172.16.0.1',
    '172.31.255.255',
    '192.0.0.1',
    '192.0.2.5',
    '192.88.99.1',
    '192.168.0.1',
    '192.168.255.255',
    '198.18.0.1',
    '198.19.255.255',
    '198.51.100.7',
    '203.0.113.9',
    '224.0.0.1',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
  ])('treats %s as not public', (address) => {
    expect(isPublicIpAddress(address)).toBe(false);
  });
});

describe('isPublicIpAddress: IPv6', () => {
  it.each([
    '2606:4700:4700::1111',
    '2001:4860:4860::8888',
    '2a00:1450:4001:81b::200e',
    '2620:fe::fe',
    '[2606:4700:4700::1111]',
    '::ffff:8.8.8.8', // IPv4-mapped, public IPv4 inside
    '::ffff:808:808', // the same address in hex form
    '64:ff9b::808:808', // NAT64 for 8.8.8.8
  ])('treats %s as public', (address) => {
    expect(isPublicIpAddress(address)).toBe(true);
  });

  it.each([
    '::',
    '::1',
    '0:0:0:0:0:0:0:1',
    '::127.0.0.1', // deprecated IPv4-compatible form
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:168.63.129.16',
    '64:ff9b::7f00:1', // NAT64 for 127.0.0.1
    '64:ff9b:1::1', // local-use NAT64
    'fe80::1',
    'fe80::1%eth0', // zone ids are refused
    'fc00::1',
    'fd12:3456:789a::1',
    'fec0::1',
    'ff02::1',
    '100::1',
    '2001::1', // Teredo
    '2001:db8::1', // documentation
    '2002:7f00:1::1', // 6to4
    '3fff::1', // documentation
    '[::1]',
  ])('treats %s as not public', (address) => {
    expect(isPublicIpAddress(address)).toBe(false);
  });
});

describe('isPublicIpAddress: not an address', () => {
  it.each(['', 'example.com', '999.1.1.1', '1.2.3', '1.2.3.4.5', '2606:4700::zz', '1::2::3', 'localhost'])(
    'treats %j as not public (fails closed)',
    (value) => {
      expect(isPublicIpAddress(value)).toBe(false);
    },
  );
});

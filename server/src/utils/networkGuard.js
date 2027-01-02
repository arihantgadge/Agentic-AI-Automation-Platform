/**
 * Keeps the HTTP request step away from this server's own network (SSRF).
 * The address is checked when the connection is opened, not only before it: otherwise a host name
 * could answer with a public address for the check and a private one for the request.
 */
const dns = require('dns');
const net = require('net');
const { Agent } = require('undici');

const blocked = new net.BlockList();
[
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, including cloud metadata services
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15], // benchmarking
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, including broadcast
].forEach(([address, prefix]) => blocked.addSubnet(address, prefix, 'ipv4'));
[
  ['::', 96], // unspecified, loopback and IPv4-compatible
  ['64:ff9b::', 96], // these four carry an IPv4 address inside
  ['64:ff9b:1::', 48],
  ['2001::', 32],
  ['2002::', 16],
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10],
  ['ff00::', 8], // multicast
].forEach(([address, prefix]) => blocked.addSubnet(address, prefix, 'ipv6'));

/** True for every address that is not on the public internet. Also sees IPv4 written as IPv6 (::ffff:7f00:1). */
function isPrivateAddress(ip) {
  const family = net.isIP(ip);
  if (!family) return true;
  return blocked.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

/** dns.lookup that refuses names pointing at a private address. */
function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
      const refused = new Error(`${hostname} points to a private network address`);
      refused.code = 'EPRIVATE';
      return callback(refused);
    }
    return options.all ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family);
  });
}

/** Connections made through this agent can only reach public addresses. */
const publicAgent = new Agent({ connect: { lookup: publicLookup } });

module.exports = { isPrivateAddress, publicLookup, publicAgent };

#!/usr/bin/env node
// Generates a self-signed TLS certificate for local development so the game can be
// served over HTTPS and install as a PWA on a phone on the same network.
//
//   node server/make-cert.mjs            # cert for localhost + every local IPv4
//   node server/make-cert.mjs 192.168.1.50 myserver.local
//
// Requires `openssl` on PATH (ships with Git for Windows and macOS/Linux).
import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const certDir = path.resolve(here, '..', 'certs');
const keyPath = path.join(certDir, 'localhost-key.pem');
const certPath = path.join(certDir, 'localhost-cert.pem');

function localAddresses() {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return [...new Set(out)];
}

const extraHosts = process.argv.slice(2).filter(Boolean);
const ips = [...new Set(['127.0.0.1', ...localAddresses(), ...extraHosts.filter((h) => /^\d+\.\d+\.\d+\.\d+$/.test(h))])];
const names = [...new Set(['localhost', ...extraHosts.filter((h) => !/^\d+\.\d+\.\d+\.\d+$/.test(h))])];

// ::1 is written as IP:::1 in a SAN list.
const altNames = [
  ...names.map((n) => `DNS:${n}`),
  ...ips.map((ip) => `IP:${ip}`),
  'IP:::1'
].join(',');

mkdirSync(certDir, { recursive: true });

try {
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256',
    '-days', '825',
    '-keyout', keyPath,
    '-out', certPath,
    '-subj', '/CN=Prism Shift Dev',
    '-addext', `subjectAltName=${altNames}`,
    '-addext', 'basicConstraints=CA:FALSE',
    '-addext', 'keyUsage=digitalSignature,keyEncipherment',
    '-addext', 'extendedKeyUsage=serverAuth'
  ], { stdio: 'inherit' });
} catch (err) {
  console.error('\nCertificate generation failed. Is `openssl` installed and on PATH?');
  process.exit(1);
}

console.log(`\nWrote:\n  ${keyPath}\n  ${certPath}`);
console.log(`\nValid for: ${[...names, ...ips, '::1'].join(', ')}`);
console.log('Start the server with:  HTTPS=1 node server/server.js');

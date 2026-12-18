import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createListener } from './http.js';

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--tls-dir' || !args[1])) {
  throw new Error('Expected --tls-dir <protected directory> or no arguments');
}
const tls = args.length ? {
  pfx: readFileSync(join(args[1], 'server.pfx')),
  passphrase: readFileSync(join(args[1], 'password'), 'utf8').trim(),
  minVersion: 'TLSv1.2',
} : undefined;

createListener(process.env.POWERSHELL_MCP_TOKEN_SHA256, tls).listen(8001, '127.0.0.1');

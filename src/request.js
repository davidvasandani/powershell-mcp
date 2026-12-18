import { AsyncLocalStorage } from 'node:async_hooks';
import { PowerShell } from 'node-powershell';

const requests = new AsyncLocalStorage();

// Only HTTP calls have a request lifetime. Both transports honor the host script policy.
export function withRequest(signal, fn) {
  return requests.run(signal, fn);
}

export function createShell() {
  const signal = requests.getStore();
  signal?.throwIfAborted();
  const shell = new PowerShell({
    executableOptions: { '-NoProfile': true },
    invocationTimeout: signal ? 60000 : 0,
  });
  if (signal) {
    const abort = () => { void shell.dispose().catch(() => {}); };
    signal.addEventListener('abort', abort, { once: true });
    const cleanup = () => signal.removeEventListener('abort', abort);
    shell.exitPromise.then(cleanup, cleanup);
  }
  return shell;
}

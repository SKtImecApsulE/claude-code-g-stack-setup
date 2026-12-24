import { AppError } from './util.mjs';

/** The only hosts this app can ever talk to. Credentials cannot be sent elsewhere. */
export const ALLOWED_HOSTS = new Set(['api.kite.trade', 'api.groww.in', 'nsearchives.nseindia.com']);

export function createNet(fetchImpl = globalThis.fetch) {
  return async function request(url, { timeout = 15000, ...opts } = {}) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname) || u.port || u.username) {
      throw new AppError('network', `Blocked outbound request to ${u.hostname}`);
    }
    try {
      // redirect:error so an Authorization header can never follow a redirect to another host
      const res = await fetchImpl(u.href, { ...opts, redirect: 'error', signal: AbortSignal.timeout(timeout) });
      return { status: res.status, ok: res.ok, text: await res.text() };
    } catch (e) {
      throw new AppError('network', e.name === 'TimeoutError' ? `${u.hostname} did not answer in time` : `Could not reach ${u.hostname}`);
    }
  };
}

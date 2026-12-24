import { scrypt, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from './util.mjs';

const kdf = promisify(scrypt);
const PARAMS = { N: 1 << 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const AAD = Buffer.from('dalal-terminal-vault-v1');
export const MIN_PASSPHRASE = 10;
const EMPTY = () => ({ kite: {}, groww: {}, settings: { maxOrderValue: 10000, maxOrdersPerDay: 20 }, watchlist: [] });

/** AES-256-GCM file; the key comes from a passphrase that is never stored. */
export class Vault {
  #key = null; #salt = null; #queue = Promise.resolve(); #fails = 0; #nextTry = 0;
  data = null;
  constructor(dir) { this.dir = dir; this.file = path.join(dir, 'vault.json'); }
  get unlocked() { return !!this.#key; }
  async exists() { return fs.access(this.file).then(() => true, () => false); }

  async create(pass) {
    if (await this.exists()) throw new AppError('input', 'A vault already exists');
    if (typeof pass !== 'string' || pass.length < MIN_PASSPHRASE) throw new AppError('input', `Use at least ${MIN_PASSPHRASE} characters`);
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    this.#salt = randomBytes(16);
    this.#key = await kdf(pass, this.#salt, 32, PARAMS);
    this.data = EMPTY();
    await this.save();
  }
  async #open(pass) {
    const wait = this.#nextTry - Date.now();
    if (wait > 0) throw new AppError('locked', `Too many wrong attempts. Wait ${Math.ceil(wait / 1000)}s`);
    // Reserve the delay before the slow hash so parallel guesses cannot bypass it.
    this.#fails++;
    if (this.#fails > 3) this.#nextTry = Date.now() + Math.min(300e3, 2 ** (this.#fails - 3) * 1000);
    const v = JSON.parse(await fs.readFile(this.file, 'utf8'));
    const b = (s) => Buffer.from(s, 'base64');
    const salt = b(v.salt), key = await kdf(String(pass ?? ''), salt, 32, PARAMS);
    let data;
    try {
      const d = createDecipheriv('aes-256-gcm', key, b(v.iv), { authTagLength: 16 });
      d.setAAD(AAD); d.setAuthTag(b(v.tag));
      data = JSON.parse(Buffer.concat([d.update(b(v.ct)), d.final()]).toString('utf8'));
    } catch { throw new AppError('locked', 'Wrong passphrase'); }
    this.#fails = 0; this.#nextTry = 0;
    return { key, salt, data };
  }
  async unlock(pass) {
    const o = await this.#open(pass);
    if (this.unlocked) { o.key.fill(0); return; } // second tab: keep the live copy
    this.#key = o.key; this.#salt = o.salt; this.data = { ...EMPTY(), ...o.data };
  }
  /** Re-check the passphrase before a sensitive action. */
  async verify(pass) { (await this.#open(pass)).key.fill(0); }
  lock() { this.#key?.fill(0); this.#key = null; this.data = null; }

  save() {
    if (!this.unlocked) return Promise.reject(new AppError('locked', 'Vault is locked'));
    const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', this.#key, iv);
    c.setAAD(AAD);
    const ct = Buffer.concat([c.update(JSON.stringify(this.data), 'utf8'), c.final()]);
    const s = (x) => x.toString('base64');
    const body = JSON.stringify({ v: 1, salt: s(this.#salt), iv: s(iv), tag: s(c.getAuthTag()), ct: s(ct) });
    const run = async () => {
      const tmp = this.file + '.tmp';
      await fs.writeFile(tmp, body, { mode: 0o600 });
      await fs.rename(tmp, this.file);
    };
    return (this.#queue = this.#queue.then(run, run));
  }
}

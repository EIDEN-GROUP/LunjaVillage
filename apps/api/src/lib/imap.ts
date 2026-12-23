import net from 'node:net';
import tls from 'node:tls';

/**
 * Minimal dependency-free IMAP4rev1 client for automated OTA email capture (Booking.com / Expedia notifications).
 *
 * Scope: LOGIN, SELECT mailbox (read-write), UID SEARCH UNSEEN FROM <sender>, UID FETCH BODY.PEEK[], UID STORE
 * +FLAGS (\Seen), LOGOUT. Implicit TLS for imaps:// (993); plain TCP for imap:// (143) — intended for local/test
 * relays, prefer imaps:// in production. No mailbox write access beyond marking the fetched messages as seen.
 */

export interface ImapConfig {
  host: string;
  port: number;
  tls: boolean;
  user: string;
  pass: string;
  mailbox: string;
  timeoutMs?: number;
}

export function parseImapUrl(raw: string, defaultMailbox = 'INBOX'): ImapConfig {
  const u = new URL(raw);
  if (u.protocol !== 'imap:' && u.protocol !== 'imaps:') throw new Error('IMAP_URL must start with imaps:// or imap://');
  const secure = u.protocol === 'imaps:';
  const mailbox = u.searchParams.get('mailbox') || defaultMailbox;
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : secure ? 993 : 143,
    tls: secure,
    user: u.username ? decodeURIComponent(u.username) : '',
    pass: u.password ? decodeURIComponent(u.password) : '',
    mailbox,
  };
}

function quote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

class ImapConnection {
  private buf: Buffer = Buffer.alloc(0);
  private ended = false;
  private error: Error | null = null;
  private waiter: (() => void) | null = null;
  private seq = 0;
  private closed = false;

  constructor(private socket: net.Socket | tls.TLSSocket, private timeoutMs = 20_000) {
    socket.on('data', (c: Buffer) => {
      this.buf = Buffer.concat([this.buf, c]);
      this.poke();
    });
    socket.on('end', () => {
      this.ended = true;
      this.poke();
    });
    socket.on('close', () => {
      this.ended = true;
      this.poke();
    });
    socket.on('error', (e) => {
      this.error = e;
      this.poke();
    });
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error(`IMAP timeout after ${timeoutMs} ms`)));
  }

  private poke(): void {
    const w = this.waiter;
    this.waiter = null;
    w?.();
  }

  private waitForData(): Promise<void> {
    if (this.error) return Promise.reject(this.error);
    if (this.ended) return Promise.reject(new Error('IMAP connection closed'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        reject(new Error(`IMAP timeout after ${this.timeoutMs} ms`));
      }, this.timeoutMs);
      this.waiter = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  async readLine(): Promise<string> {
    for (;;) {
      const idx = this.buf.indexOf(0x0a);
      if (idx >= 0) {
        let line = this.buf.subarray(0, idx).toString('utf8');
        this.buf = this.buf.subarray(idx + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        return line;
      }
      await this.waitForData();
    }
  }

  private async readBytes(n: number): Promise<Buffer> {
    while (this.buf.length < n) await this.waitForData();
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return out;
  }

  private async readResponse(tag: string): Promise<{ status: string; text: string; lines: string[]; literals: Buffer[] }> {
    const lines: string[] = [];
    const literals: Buffer[] = [];
    for (;;) {
      const line = await this.readLine();
      if (line.startsWith(`${tag} `)) {
        const rest = line.slice(tag.length + 1);
        const status = (rest.split(' ')[0] ?? '').toUpperCase();
        return { status, text: rest, lines, literals };
      }
      lines.push(line);
      const lit = /\{(\d+)\}$/.exec(line);
      if (lit) {
        const bytes = await this.readBytes(Number(lit[1]));
        literals.push(bytes);
      }
    }
  }

  async command(text: string): Promise<{ status: string; text: string; lines: string[]; literals: Buffer[] }> {
    const tag = `a${++this.seq}`;
    this.socket.write(`${tag} ${text}\r\n`);
    const res = await this.readResponse(tag);
    if (res.status !== 'OK') throw new Error(`IMAP ${text.split(' ')[0]} failed: ${res.text}`.slice(0, 300));
    return res;
  }

  async greeting(): Promise<void> {
    const line = await this.readLine();
    if (!/^\* (OK|PREAUTH)/i.test(line)) throw new Error(`IMAP greeting refused: ${line.slice(0, 160)}`);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.socket.write(`a${++this.seq} LOGOUT\r\n`);
    } catch {
      /* ignore */
    }
    setTimeout(() => {
      try {
        this.socket.destroy();
      } catch {
        /* ignore */
      }
    }, 100).unref();
  }
}

export interface ImapSession {
  /** UIDs of UNSEEN messages whose From header matches the sender (e.g. "booking.com"). */
  searchUnseenFrom(sender: string): Promise<number[]>;
  /** Raw RFC 5322 source (BODY.PEEK[] — does not mark the message as seen). */
  fetchRaw(uid: number): Promise<string | null>;
  markSeen(uid: number): Promise<void>;
  logout(): Promise<void>;
}

/** Open an IMAP session and run `fn` with it; the connection is always closed. */
export async function withImapSession<T>(cfg: ImapConfig, fn: (session: ImapSession) => Promise<T>): Promise<T> {
  const timeoutMs = cfg.timeoutMs ?? 20_000;
  let socket: net.Socket | tls.TLSSocket;
  if (cfg.tls) {
    socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
      const s = tls.connect({ host: cfg.host, port: cfg.port, servername: net.isIP(cfg.host) ? undefined : cfg.host }, () => resolve(s));
      s.once('error', reject);
    });
  } else {
    socket = await new Promise<net.Socket>((resolve, reject) => {
      const s = net.connect({ host: cfg.host, port: cfg.port }, () => resolve(s));
      s.once('error', reject);
    });
  }
  const conn = new ImapConnection(socket, timeoutMs);
  try {
    await conn.greeting();
    await conn.command(`LOGIN ${quote(cfg.user)} ${quote(cfg.pass)}`);
    await conn.command(`SELECT ${quote(cfg.mailbox)}`);
    const session: ImapSession = {
      async searchUnseenFrom(sender: string): Promise<number[]> {
        const res = await conn.command(`UID SEARCH UNSEEN FROM ${quote(sender)}`);
        const uids = new Set<number>();
        for (const line of res.lines) {
          const m = /^\* SEARCH(.*)$/i.exec(line);
          if (!m) continue;
          for (const token of m[1].trim().split(/\s+/)) {
            const n = Number(token);
            if (Number.isInteger(n) && n > 0) uids.add(n);
          }
        }
        return [...uids];
      },
      async fetchRaw(uid: number): Promise<string | null> {
        const res = await conn.command(`UID FETCH ${uid} (BODY.PEEK[])`);
        const literal = res.literals[0];
        return literal ? literal.toString('utf8') : null;
      },
      async markSeen(uid: number): Promise<void> {
        await conn.command(`UID STORE ${uid} +FLAGS (\\Seen)`);
      },
      async logout(): Promise<void> {
        conn.close();
      },
    };
    return await fn(session);
  } finally {
    conn.close();
  }
}

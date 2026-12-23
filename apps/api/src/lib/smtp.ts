import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

/**
 * Minimal, dependency-free SMTP client for outbound transactional email.
 *
 * Supports implicit TLS (smtps://, port 465), STARTTLS upgrade on smtp:// (port 587), AUTH PLAIN / AUTH LOGIN,
 * multiple recipients and multipart/alternative (text + HTML) messages encoded as UTF-8 base64.
 * Plain-text SMTP is only accepted for loopback relays (or when `allowPlaintext` is true) so credentials and
 * guest data never travel unencrypted over a network by accident.
 */

export interface SmtpConfig {
  host: string;
  port: number;
  /** Implicit TLS from the first byte (smtps, typically 465). */
  secure: boolean;
  user?: string;
  pass?: string;
  allowPlaintext?: boolean;
  timeoutMs?: number;
}

export class SmtpError extends Error {
  readonly code: number | null;
  constructor(message: string, code: number | null = null) {
    super(message);
    this.name = 'SmtpError';
    this.code = code;
  }
}

export function parseSmtpUrl(raw: string): SmtpConfig {
  const u = new URL(raw);
  if (u.protocol !== 'smtp:' && u.protocol !== 'smtps:') throw new Error('SMTP_URL must start with smtp:// or smtps://');
  const secure = u.protocol === 'smtps:';
  const port = u.port ? Number(u.port) : secure ? 465 : 587;
  return {
    host: u.hostname,
    port,
    secure,
    user: u.username ? decodeURIComponent(u.username) : undefined,
    pass: u.password ? decodeURIComponent(u.password) : undefined,
    allowPlaintext: ['1', 'true', 'yes'].includes((u.searchParams.get('allowPlaintext') ?? '').toLowerCase()),
  };
}

function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

/* ───────────────────────── MIME message ───────────────────────── */

/** RFC 2047 encode a header value only when it contains non-ASCII characters. */
export function encodeHeaderWord(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function base64Lines(value: string): string {
  return (Buffer.from(value, 'utf8').toString('base64').match(/.{1,76}/g) ?? []).join('\r\n');
}

export interface MailMessage {
  from: string;
  to: string;
  toName?: string | null;
  subject: string;
  text?: string | null;
  html?: string | null;
  messageId: string;
  date?: Date;
  replyTo?: string | null;
}

function bareAddress(value: string): string {
  const m = /<([^>]+)>/.exec(value);
  return (m ? m[1] : value).trim();
}

/** Build a complete RFC 5322 message (CRLF line endings, base64 body, dot-stuffed is done at DATA time). */
export function buildMimeMessage(msg: MailMessage): string {
  const date = (msg.date ?? new Date()).toUTCString();
  const domain = bareAddress(msg.from).split('@')[1] ?? 'lunjavillage.local';
  const messageId = msg.messageId.includes('@') ? msg.messageId : `${msg.messageId}@${domain}`;
  const to = msg.toName ? `${encodeHeaderWord(msg.toName)} <${bareAddress(msg.to)}>` : bareAddress(msg.to);
  const headers = [
    `From: ${msg.from}`,
    `To: ${to}`,
    `Subject: ${encodeHeaderWord(msg.subject)}`,
    `Date: ${date}`,
    `Message-ID: <${messageId}>`,
    ...(msg.replyTo ? [`Reply-To: ${msg.replyTo}`] : []),
    'MIME-Version: 1.0',
    'X-Mailer: Lunja-Village/1.0',
  ];
  const hasHtml = Boolean(msg.html && msg.html.trim());
  const text = msg.text ?? '';
  if (!hasHtml) {
    return [
      ...headers,
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      base64Lines(text),
    ].join('\r\n');
  }
  const boundary = `=_lunja_${crypto.randomBytes(12).toString('hex')}`;
  return [
    ...headers,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(text),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(msg.html ?? ''),
    '',
    `--${boundary}--`,
  ].join('\r\n');
}

/* ───────────────────────── SMTP session ───────────────────────── */

class SmtpSession {
  private socket: net.Socket | tls.TLSSocket;
  private buffer = '';
  private lines: string[] = [];
  private waiters: Array<{ resolve: (line: string) => void; reject: (err: Error) => void }> = [];
  private closed = false;
  private onData = (chunk: Buffer) => {
    this.buffer += chunk.toString('utf8');
    let idx: number;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      const waiter = this.waiters.shift();
      if (waiter) waiter.resolve(line);
      else this.lines.push(line);
    }
  };
  private onError = (err: Error) => this.failAll(err);
  private onClose = () => {
    this.closed = true;
    this.failAll(new SmtpError('SMTP connection closed unexpectedly'));
  };

  constructor(socket: net.Socket | tls.TLSSocket, private timeoutMs = 15_000) {
    this.socket = socket;
    this.attach(socket);
  }

  private attach(socket: net.Socket | tls.TLSSocket): void {
    this.socket = socket;
    this.buffer = '';
    socket.setTimeout(this.timeoutMs);
    socket.on('data', this.onData);
    socket.on('error', this.onError);
    socket.on('close', this.onClose);
    socket.on('timeout', () => socket.destroy(new Error(`SMTP timeout after ${this.timeoutMs} ms`)));
  }

  private detach(socket: net.Socket | tls.TLSSocket): void {
    socket.off('data', this.onData);
    socket.off('error', this.onError);
    socket.off('close', this.onClose);
  }

  private failAll(err: Error): void {
    while (this.waiters.length) this.waiters.shift()!.reject(err);
  }

  private readLine(): Promise<string> {
    if (this.lines.length > 0) return Promise.resolve(this.lines.shift()!);
    if (this.closed) return Promise.reject(new SmtpError('SMTP connection closed'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.waiters.findIndex((w) => w.resolve === wrapped);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(new SmtpError(`SMTP timeout after ${this.timeoutMs} ms`));
      }, this.timeoutMs);
      const wrapped = (line: string) => {
        clearTimeout(timer);
        resolve(line);
      };
      const wrappedReject = (err: Error) => {
        clearTimeout(timer);
        reject(err);
      };
      this.waiters.push({ resolve: wrapped, reject: wrappedReject });
    });
  }

  async readResponse(): Promise<{ code: number; lines: string[] }> {
    const lines: string[] = [];
    for (;;) {
      const line = await this.readLine();
      lines.push(line);
      const m = /^(\d{3})([ -])/.exec(line);
      if (!m) continue; // ignore stray lines
      if (m[2] === ' ') return { code: Number(m[1]), lines };
      if (lines.length > 200) throw new SmtpError('SMTP response too long');
    }
  }

  async command(line: string, expect: number[]): Promise<{ code: number; lines: string[] }> {
    this.socket.write(`${line}\r\n`);
    const res = await this.readResponse();
    if (!expect.includes(res.code)) {
      throw new SmtpError(`SMTP ${line.split(' ')[0]} failed: ${res.lines.join(' ').slice(0, 300)}`, res.code);
    }
    return res;
  }

  async writeData(payload: string): Promise<{ code: number; lines: string[] }> {
    // dot-stuffing + CRLF normalisation per RFC 5321 §4.5.2
    const stuffed = payload
      .replace(/\r?\n/g, '\r\n')
      .split('\r\n')
      .map((l) => (l.startsWith('.') ? `.${l}` : l))
      .join('\r\n');
    this.socket.write(`${stuffed}\r\n.\r\n`);
    const res = await this.readResponse();
    if (res.code !== 250) throw new SmtpError(`SMTP DATA failed: ${res.lines.join(' ').slice(0, 300)}`, res.code);
    return res;
  }

  async startTls(host: string): Promise<void> {
    const plain = this.socket;
    this.detach(plain);
    const secured = await new Promise<tls.TLSSocket>((resolve, reject) => {
      const sock = tls.connect({ socket: plain, servername: net.isIP(host) ? undefined : host }, () => resolve(sock));
      sock.once('error', reject);
    });
    this.closed = false;
    this.attach(secured);
  }

  writeRaw(data: string): void {
    this.socket.write(data);
  }

  close(): void {
    this.closed = true;
    try {
      this.socket.destroy();
    } catch {
      /* ignore */
    }
  }
}

export interface SendMailOptions {
  timeoutMs?: number;
}

/** Send one message through the configured SMTP relay. Resolves when the server accepted the DATA. */
export async function sendSmtpMessage(cfg: SmtpConfig, msg: MailMessage, opts: SendMailOptions = {}): Promise<{ messageId: string; accepted: boolean }> {
  const timeoutMs = cfg.timeoutMs ?? opts.timeoutMs ?? 15_000;
  const connectOpts = { host: cfg.host, port: cfg.port };
  let socket: net.Socket | tls.TLSSocket;
  if (cfg.secure) {
    socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
      const s = tls.connect({ ...connectOpts, servername: net.isIP(cfg.host) ? undefined : cfg.host, rejectUnauthorized: true }, () => resolve(s));
      s.setTimeout(timeoutMs, () => s.destroy(new Error(`SMTP timeout after ${timeoutMs} ms`)));
      s.once('error', reject);
    });
  } else {
    socket = await new Promise<net.Socket>((resolve, reject) => {
      const s = net.connect(connectOpts, () => resolve(s));
      s.setTimeout(timeoutMs, () => s.destroy(new Error(`SMTP timeout after ${timeoutMs} ms`)));
      s.once('error', reject);
    });
  }
  const session = new SmtpSession(socket, timeoutMs);
  const hostname = `lunja-${crypto.randomBytes(3).toString('hex')}`;
  try {
    const greeting = await session.readResponse();
    if (greeting.code !== 220) throw new SmtpError(`SMTP greeting failed: ${greeting.lines.join(' ').slice(0, 200)}`, greeting.code);

    let ehlo = await session.command(`EHLO ${hostname}`, [250]);
    let caps = ehlo.lines.map((l) => l.slice(4).trim().toUpperCase());

    if (!cfg.secure) {
      const hasStartTls = caps.some((c) => c.startsWith('STARTTLS'));
      if (hasStartTls) {
        await session.command('STARTTLS', [220]);
        await session.startTls(cfg.host);
        ehlo = await session.command(`EHLO ${hostname}`, [250]);
        caps = ehlo.lines.map((l) => l.slice(4).trim().toUpperCase());
      } else if (!cfg.allowPlaintext && !isLoopback(cfg.host)) {
        throw new SmtpError('SMTP server does not offer STARTTLS; refusing to send credentials or mail in plain text (use smtps:// or SMTP_ALLOW_PLAINTEXT=true for a trusted relay)');
      }
    }

    if (cfg.user) {
      const authLine = caps.find((c) => c.startsWith('AUTH')) ?? '';
      const mechanisms = authLine.split(/\s+/).slice(1);
      const pass = cfg.pass ?? '';
      if (mechanisms.includes('PLAIN') || (!mechanisms.includes('LOGIN') && mechanisms.includes('PLAIN'))) {
        const token = Buffer.from(`\u0000${cfg.user}\u0000${pass}`, 'utf8').toString('base64');
        await session.command(`AUTH PLAIN ${token}`, [235]);
      } else if (mechanisms.includes('LOGIN') || mechanisms.length === 0) {
        await session.command('AUTH LOGIN', [334]);
        await session.command(Buffer.from(cfg.user, 'utf8').toString('base64'), [334]);
        await session.command(Buffer.from(pass, 'utf8').toString('base64'), [235]);
      } else {
        throw new SmtpError(`SMTP server offers no supported AUTH mechanism (${mechanisms.join(' ') || 'none'})`);
      }
    }

    const envelopeFrom = bareAddress(msg.from);
    await session.command(`MAIL FROM:<${envelopeFrom}>`, [250]);
    await session.command(`RCPT TO:<${bareAddress(msg.to)}>`, [250, 251]);
    await session.command('DATA', [354]);
    await session.writeData(buildMimeMessage(msg));
    try {
      session.writeRaw('QUIT\r\n');
    } catch {
      /* best effort */
    }
    return { messageId: msg.messageId, accepted: true };
  } finally {
    session.close();
  }
}

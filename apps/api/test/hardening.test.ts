import { describe, it, expect } from 'vitest';
import { checkWebhookTarget, deriveWebhookToken } from '../src/lib/webhooks.js';
import { productionConfigIssues } from '../src/env.js';

describe('webhook target SSRF guard (checkWebhookTarget)', () => {
  const allowPrivate = { allowPrivate: true };

  it('allows loopback receivers and https remote addresses', async () => {
    expect((await checkWebhookTarget('http://localhost:5678/webhook/lunja-booking', allowPrivate)).ok).toBe(true);
    expect((await checkWebhookTarget('http://127.0.0.1:9000/hook', allowPrivate)).ok).toBe(true);
    expect((await checkWebhookTarget('http://[::1]:5678/hook', allowPrivate)).ok).toBe(true);
    expect((await checkWebhookTarget('https://8.8.8.8/hook', allowPrivate)).ok).toBe(true);
    expect((await checkWebhookTarget('https://[2001:4860:4860::8888]/hook', allowPrivate)).ok).toBe(true);
  });

  it('always blocks link-local/metadata, unspecified, CGNAT, credentials, bad schemes and non-loopback http', async () => {
    const cases: [string, RegExp][] = [
      ['http://169.254.169.254/latest/meta-data', /Link-local|metadata|loopback/i],
      ['https://169.254.169.254/latest/meta-data', /Link-local/i],
      ['http://[fe80::1]/hook', /link-local|Loopback|loopback/i],
      ['https://[::ffff:169.254.169.254]/hook', /Link-local/i],
      ['http://metadata.google.internal/computeMetadata/v1/', /metadata/i],
      ['http://instance-data/latest/', /metadata|resolve/i],
      ['https://0.0.0.0:5678/hook', /Unspecified/i],
      ['https://[::]/hook', /Unspecified/i],
      ['https://100.100.100.200/hook', /Carrier-grade/i],
      ['https://user:secret@example.com/hook', /Credentials/i],
      ['ftp://example.com/hook', /http/i],
      ['file:///etc/passwd', /http/i],
      ['http://example.com/hook', /loopback/i],
      ['not a url', /Invalid/i],
    ];
    for (const [url, reason] of cases) {
      const res = await checkWebhookTarget(url, allowPrivate);
      expect(res.ok, url).toBe(false);
      if (!res.ok) expect(res.reason, url).toMatch(reason);
    }
  });

  it('blocks loopback, RFC1918 and IPv6 ULA receivers when private networks are disabled', async () => {
    const strict = { allowPrivate: false };
    for (const url of [
      'http://localhost:5678/hook',
      'http://127.0.0.1:5678/hook',
      'https://10.0.0.5/hook',
      'https://172.16.5.4/hook',
      'https://172.31.255.1/hook',
      'https://192.168.1.10/hook',
      'https://[fd12:3456::1]/hook',
      'https://[::ffff:192.168.0.2]/hook',
    ]) {
      const res = await checkWebhookTarget(url, strict);
      expect(res.ok, url).toBe(false);
      if (!res.ok) expect(res.reason, url).toMatch(/blocked/i);
    }
    // public addresses stay allowed in strict mode
    expect((await checkWebhookTarget('https://8.8.8.8/hook', strict)).ok).toBe(true);
    // 172.32.x.x is public (outside RFC1918)
    expect((await checkWebhookTarget('https://172.32.0.1/hook', strict)).ok).toBe(true);
  });
});

describe('webhook verification token derivation', () => {
  it('is deterministic, 64 hex chars, and never equal to the signing secret', () => {
    const secret = 'whsec_0123456789abcdef0123456789abcdef0123456789abcdef';
    const token = deriveWebhookToken(secret);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(token).toBe(deriveWebhookToken(secret));
    expect(token).not.toBe(secret);
    expect(token).not.toContain(secret.slice(6));
    expect(deriveWebhookToken(`${secret}x`)).not.toBe(token);
  });
});

describe('production configuration guard', () => {
  const strong = {
    sessionSecret: 'a'.repeat(64),
    automationToken: 'b'.repeat(40),
    n8nWebhookSecret: 'c'.repeat(40),
    databaseUrl: 'postgresql://lunja:Str0ng-Pass@db.internal:5432/lunja',
  };

  it('accepts a strong production configuration', () => {
    expect(productionConfigIssues(strong)).toEqual([]);
  });

  it('reports every development default and weak value', () => {
    const issues = productionConfigIssues({
      sessionSecret: 'lunja_local_dev_session_secret_change_me_0123456789abcdef0123456789abcdef',
      automationToken: 'lunja-local-automation-token',
      n8nWebhookSecret: 'lunja-local-n8n-webhook-secret',
      databaseUrl: 'postgresql://lunja:lunja_dev_password@localhost:5432/lunja_village',
    });
    expect(issues).toHaveLength(4);
    expect(issues.join(' ')).toMatch(/SESSION_SECRET/);
    expect(issues.join(' ')).toMatch(/AUTOMATION_TOKEN/);
    expect(issues.join(' ')).toMatch(/N8N_WEBHOOK_SECRET/);
    expect(issues.join(' ')).toMatch(/DATABASE_URL/);

    const short = productionConfigIssues({ ...strong, sessionSecret: 'short', automationToken: 'short', n8nWebhookSecret: 'short' });
    expect(short).toHaveLength(3);
  });
});

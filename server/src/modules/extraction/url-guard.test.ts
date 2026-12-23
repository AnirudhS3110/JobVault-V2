import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_RESTRICTED_DOMAINS,
  checkUrl,
  isRestrictedDomain,
  parseRestrictedDomainList,
  type UrlRejectionReason,
} from './url-guard.js';

function reasonFor(rawUrl: string, extraRestrictedDomains: readonly string[] = []): UrlRejectionReason | 'OK' {
  const result = checkUrl(rawUrl, { extraRestrictedDomains });
  return result.ok ? 'OK' : result.reason;
}

describe('checkUrl: accepted', () => {
  it.each([
    'https://example.com/jobs/1',
    'http://example.com',
    'https://sub.example.co.uk/path?q=1#frag',
    'https://example.com:443/x',
    'http://example.com:80/x',
    'https://xn--bcher-kva.example/',
    'https://bücher.example/', // unicode host becomes punycode
    'https://EXAMPLE.com./jobs', // case and trailing dot
    '  https://example.com/jobs/1  ', // surrounding whitespace is trimmed
    'http://8.8.8.8/',
    'https://[2606:4700:4700::1111]/',
    'https://www.frigga.cloud/careers/6b1678828f79c39c3ad2dc60',
  ])('accepts %s', (url) => {
    expect(reasonFor(url)).toBe('OK');
  });

  it('returns the parsed URL and a normalized host name', () => {
    const result = checkUrl('https://EXAMPLE.com./Jobs?x=1');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.hostname).toBe('example.com');
      expect(result.url.pathname).toBe('/Jobs');
    }
  });
});

describe('checkUrl: malformed', () => {
  it.each([
    '',
    '   ',
    'not a url',
    'example.com/jobs',
    '//example.com',
    'http://',
    'http://exa mple.com',
    'http://999.999.999.999',
  ])('rejects %j as INVALID_URL', (url) => {
    expect(reasonFor(url)).toBe('INVALID_URL');
  });
});

describe('checkUrl: unsafe schemes', () => {
  it.each([
    'ftp://example.com/file',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,hello',
    'chrome://settings',
    'gopher://example.com',
    'ws://example.com',
    'wss://example.com',
    'view-source:https://example.com',
    'blob:https://example.com/uuid',
  ])('rejects %s as UNSAFE_SCHEME', (url) => {
    expect(reasonFor(url)).toBe('UNSAFE_SCHEME');
  });
});

describe('checkUrl: credentials', () => {
  it.each([
    'https://user:pass@example.com',
    'https://user@example.com',
    'https://:pass@example.com',
    'http://example.com@127.0.0.1/', // classic host-confusion trick
    'https://www.linkedin.com@example.com/',
  ])('rejects %s as HAS_CREDENTIALS', (url) => {
    expect(reasonFor(url)).toBe('HAS_CREDENTIALS');
  });
});

describe('checkUrl: ports', () => {
  it.each([
    'http://example.com:8080',
    'https://example.com:22',
    'http://example.com:6379',
    'http://example.com:27017',
    'https://example.com:65535',
    'http://example.com:0',
    'http://example.com:81',
  ])('rejects %s as PORT_NOT_ALLOWED', (url) => {
    expect(reasonFor(url)).toBe('PORT_NOT_ALLOWED');
  });

  it('lets the caller allow other ports, as local test fixtures need', () => {
    const result = checkUrl('http://example.com:8080/x', { allowedPorts: new Set(['8080']) });

    expect(result.ok).toBe(true);
  });
});

describe('checkUrl: host names that are never public', () => {
  it.each([
    'http://localhost',
    'http://localhost:80',
    'http://LOCALHOST/',
    'http://localhost./',
    'http://foo.localhost',
    'http://printer.local',
    'http://nas.local./',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://svc.internal',
    'http://intranet', // a single label can only be a local name
    'http://db/',
    'http:///x', // the URL parser reads this as the single-label host "x"
  ])('rejects %s as BLOCKED_HOSTNAME', (url) => {
    expect(reasonFor(url)).toBe('BLOCKED_HOSTNAME');
  });
});

describe('checkUrl: addresses that are not public', () => {
  it.each([
    'http://127.0.0.1',
    'http://127.1', // short form
    'http://2130706433', // decimal form of 127.0.0.1
    'http://0x7f000001', // hex form
    'http://0177.0.0.1', // octal form
    'http://017700000001',
    'http://0',
    'http://0.0.0.0',
    'http://10.0.0.1',
    'http://192.168.0.1',
    'http://172.16.5.4',
    'http://169.254.169.254/latest/meta-data/',
    'http://100.64.0.1',
    'http://[::1]/',
    'http://[::]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:7f00:1]/',
    'http://[fe80::1]/',
    'http://[fd00::1]/',
    'http://[2002:7f00:1::]/',
    'http://[64:ff9b::7f00:1]/',
  ])('rejects %s as NON_PUBLIC_ADDRESS', (url) => {
    expect(reasonFor(url)).toBe('NON_PUBLIC_ADDRESS');
  });
});

describe('checkUrl: restricted sites (LinkedIn)', () => {
  it.each([
    'https://www.linkedin.com/jobs/view/4500977840/',
    'https://linkedin.com/',
    'http://LinkedIn.com/',
    'https://in.linkedin.com/jobs',
    'https://a.b.c.linkedin.com/x',
    'https://www.linkedin.com./jobs', // trailing dot
    'https://WWW.LINKEDIN.COM/jobs',
    'https://www.linkedin.com:443/jobs',
    'https://www.linkedin.com:8080/jobs', // restricted wins over the port rule
    'https://www.linkedin%2Ecom/jobs', // percent-encoded dot
    'https://www.linkedin。com/jobs', // ideographic full stop becomes a dot
    'https://lnkd.in/abc123',
    'https://www.lnkd.in/abc123',
  ])('rejects %s as SITE_RESTRICTED', (url) => {
    expect(reasonFor(url)).toBe('SITE_RESTRICTED');
  });

  it.each([
    'https://notlinkedin.com/jobs',
    'https://linkedin.com.evil.example/jobs',
    'https://linkedin.example/jobs',
    'https://mylnkd.in/x',
    'https://www.linkedin-jobs.example/x',
    'https://linkedincom.example/x',
    'https://example.com/linkedin.com',
    'https://example.com/?u=linkedin.com',
    'https://example.com/#linkedin.com',
  ])('does not mistake %s for LinkedIn', (url) => {
    expect(reasonFor(url)).toBe('OK');
  });

  it('applies the built-in list even when no extra domains are configured', () => {
    expect([...BUILT_IN_RESTRICTED_DOMAINS]).toEqual(['linkedin.com', 'lnkd.in']);
    expect(reasonFor('https://www.linkedin.com/jobs', [])).toBe('SITE_RESTRICTED');
  });
});

describe('checkUrl: configured extra restricted domains', () => {
  it('adds to the built-in list and matches subdomains', () => {
    expect(reasonFor('https://sub.blocked.example/x', ['blocked.example'])).toBe('SITE_RESTRICTED');
    expect(reasonFor('https://blocked.example/x', ['blocked.example'])).toBe('SITE_RESTRICTED');
    expect(reasonFor('https://notblocked.example/x', ['blocked.example'])).toBe('OK');
    expect(reasonFor('https://www.linkedin.com/x', ['blocked.example'])).toBe('SITE_RESTRICTED');
  });

  it('cannot shorten the built-in list', () => {
    expect(isRestrictedDomain('www.linkedin.com', [])).toBe(true);
    expect(isRestrictedDomain('linkedin.com', ['other.example'])).toBe(true);
  });
});

describe('parseRestrictedDomainList', () => {
  it('normalizes case, wildcards, leading and trailing dots, blanks and duplicates', () => {
    expect(parseRestrictedDomainList('Example.org, *.foo.com, .bar.com, ,baz.io., example.org')).toEqual([
      'example.org',
      'foo.com',
      'bar.com',
      'baz.io',
    ]);
  });

  it.each([undefined, '', '  ,  '])('returns an empty list for %j', (value) => {
    expect(parseRestrictedDomainList(value)).toEqual([]);
  });

  it.each(['http://x.example', 'a b.example', 'x.example/path', '-bad.example', 'localhost', 'x.example:80'])(
    'rejects the invalid entry %j instead of ignoring it',
    (entry) => {
      expect(() => parseRestrictedDomainList(`ok.example,${entry}`)).toThrow(/restricted domain/i);
    },
  );
});

describe('checkUrl: LinkedIn pages when allowed', () => {
  const allow = (url: string, extraRestrictedDomains: readonly string[] = []) =>
    checkUrl(url, { allowLinkedIn: true, extraRestrictedDomains });

  it.each([
    ['https://www.linkedin.com/jobs/view/4500977840/', 'https://www.linkedin.com/jobs/view/4500977840'],
    ['https://linkedin.com/jobs/view/4500977840?trk=x#top', 'https://www.linkedin.com/jobs/view/4500977840'],
    ['https://in.linkedin.com/jobs/view/software-intern-at-acme-4500977840', 'https://www.linkedin.com/jobs/view/4500977840'],
    ['https://www.linkedin.com/jobs/search/?currentJobId=42&keywords=x', 'https://www.linkedin.com/jobs/view/42'],
    ['https://www.linkedin.com/jobs/collections/recommended/?currentJobId=42', 'https://www.linkedin.com/jobs/view/42'],
    ['https://www.linkedin.com/posts/jane_hiring-activity-123-AbCd?utm_source=share', 'https://www.linkedin.com/posts/jane_hiring-activity-123-AbCd'],
    ['https://www.linkedin.com/feed/update/urn:li:activity:123/', 'https://www.linkedin.com/feed/update/urn:li:activity:123'],
    ['https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A123', 'https://www.linkedin.com/feed/update/urn:li:activity:123'],
    ['https://www.linkedin.com/feed/update/urn:li:ugcPost:456/', 'https://www.linkedin.com/feed/update/urn:li:ugcPost:456'],
    ['https://www.linkedin.com/feed/update/urn%3Ali%3AugcPost%3A456', 'https://www.linkedin.com/feed/update/urn:li:ugcPost:456'],
    ['https://www.linkedin.com/feed/update/urn:li:share:789', 'https://www.linkedin.com/feed/update/urn:li:share:789'],
    ['https://www.linkedin.com/feed/update/urn:li:UGCPOST:456', 'https://www.linkedin.com/feed/update/urn:li:ugcPost:456'],
    ['https://www.linkedin.com/feed/update/urn:li:SHARE:789', 'https://www.linkedin.com/feed/update/urn:li:share:789'],
  ])('accepts %s as %s', (url, canonical) => {
    const result = allow(url);

    expect(result).toMatchObject({ ok: true, site: 'linkedin', hostname: 'www.linkedin.com' });
    expect(result.ok && result.url.href).toBe(canonical);
  });

  it.each([
    'http://www.linkedin.com/jobs/view/1',
    'https://www.linkedin.com:8443/jobs/view/1',
    'https://m.linkedin.com/jobs/view/1',
    'https://a.b.linkedin.com/jobs/view/1',
    'https://www.linkedin.com/',
    'https://www.linkedin.com/in/jane',
    'https://www.linkedin.com/company/acme',
    'https://www.linkedin.com/authwall?sessionRedirect=x',
    'https://www.linkedin.com/jobs/view/',
    'https://www.linkedin.com/jobs/view/1/apply',
    'https://www.linkedin.com/feed/update/urn:li:comment:1',
    'https://www.linkedin.com/jobs/search/?currentJobId=abc',
    'http://lnkd.in/abc123',
    'https://lnkd.in/',
    'https://lnkd.in/a/b/c',
    'https://www.lnkd.in/abc123',
  ])('still refuses %s', (url) => {
    expect(allow(url)).toEqual({ ok: false, reason: 'SITE_RESTRICTED' });
  });

  it('refuses credentials, and does not treat a look-alike host as LinkedIn', () => {
    expect(allow('https://user:pw@www.linkedin.com/jobs/view/1')).toEqual({ ok: false, reason: 'HAS_CREDENTIALS' });
    expect(allow('https://www.linkedin.com.evil.example/jobs/view/1')).not.toHaveProperty('site');
  });

  it('accepts lnkd.in links, marked as short links', () => {
    for (const [url, canonical] of [
      ['https://lnkd.in/e_Att-1z?trk=x#y', 'https://lnkd.in/e_Att-1z'],
      ['https://lnkd.in/p/dmiSm6ns', 'https://lnkd.in/p/dmiSm6ns'],
    ] as const) {
      const result = allow(url);
      expect(result).toMatchObject({ ok: true, site: 'linkedin-short' });
      expect(result.ok && result.url.href).toBe(canonical);
    }
    expect(allow('https://lnkd.in/abc', ['lnkd.in'])).toEqual({ ok: false, reason: 'SITE_RESTRICTED' });
  });

  it('gives way to a domain the operator blocked', () => {
    expect(allow('https://www.linkedin.com/jobs/view/1', ['linkedin.com'])).toEqual({ ok: false, reason: 'SITE_RESTRICTED' });
  });
});

describe('checkUrl: LinkedIn hosts when allowed for a LinkedIn task', () => {
  const allowHosts = (url: string, extraRestrictedDomains: readonly string[] = []) =>
    checkUrl(url, { allowLinkedInHosts: true, extraRestrictedDomains });

  it.each([
    'https://www.linkedin.com/jobs/view/4500977840',
    'https://linkedin.com/any/path?x=1',
    'https://in.linkedin.com/authwall?sessionRedirect=x',
    'https://a.b.linkedin.com/in/jane',
    'https://www.linkedin.com:443/jobs',
    'https://www.linkedin.com./jobs',
  ])('admits %s whatever the path, without changing the URL', (url) => {
    const result = allowHosts(url);

    expect(result).toMatchObject({ ok: true });
    if (result.ok) {
      expect(result.site).toBeUndefined();
      expect(result.url.href).toBe(new URL(url).href);
    }
  });

  it.each([
    ['a short link', 'https://lnkd.in/abc123'],
    ['a www short link', 'https://www.lnkd.in/abc123'],
  ])('still refuses %s', (_label, url) => {
    expect(allowHosts(url)).toEqual({ ok: false, reason: 'SITE_RESTRICTED' });
  });

  it('does not treat a look-alike host as LinkedIn, and keeps the port rule', () => {
    expect(allowHosts('https://www.linkedin.com.evil.example/jobs/view/1')).toMatchObject({ ok: true });
    expect(allowHosts('https://www.linkedin.com:8080/jobs')).toEqual({ ok: false, reason: 'PORT_NOT_ALLOWED' });
  });

  it('gives way to a domain the operator blocked, including subdomains', () => {
    expect(allowHosts('https://www.linkedin.com/jobs/view/1', ['linkedin.com'])).toEqual({
      ok: false,
      reason: 'SITE_RESTRICTED',
    });
    expect(allowHosts('https://in.linkedin.com/jobs/view/1', ['linkedin.com'])).toEqual({
      ok: false,
      reason: 'SITE_RESTRICTED',
    });
  });

  it('leaves allowLinkedIn as it was: only job and post pages, canonicalized', () => {
    const result = checkUrl('https://in.linkedin.com/jobs/view/software-intern-at-acme-4500977840', {
      allowLinkedIn: true,
      allowLinkedInHosts: true,
    });

    expect(result).toMatchObject({ ok: true, site: 'linkedin' });
    expect(result.ok && result.url.href).toBe('https://www.linkedin.com/jobs/view/4500977840');
  });
});

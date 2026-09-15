/** Headers every HTML/API response should carry. Values are regexes. */
export const REQUIRED_SECURITY_HEADERS: Record<string, RegExp> = {
  'x-content-type-options': /^nosniff$/i,
  'x-frame-options': /^(deny|sameorigin)$/i,
  'referrer-policy': /.+/,
  'content-security-policy': /default-src/,
};

export const LEAKY_HEADERS = ['x-powered-by', 'server-timing'];

export function missingSecurityHeaders(headers: Record<string, string>): string[] {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const problems = Object.entries(REQUIRED_SECURITY_HEADERS)
    .filter(([name, re]) => !re.test(lower[name] ?? ''))
    .map(([name]) => `missing/invalid ${name}`);
  for (const h of LEAKY_HEADERS) if (lower[h]) problems.push(`leaks ${h}: ${lower[h]}`);
  return problems;
}

/** Classic injection probes. A safe API rejects them with 4xx, never 5xx or 2xx. */
export const INJECTION_PAYLOADS = [
  "' OR '1'='1",
  "admin'--",
  '"; DROP TABLE users; --',
  '<script>alert(1)</script>',
  '{"$gt": ""}',
  '../../../../etc/passwd',
];

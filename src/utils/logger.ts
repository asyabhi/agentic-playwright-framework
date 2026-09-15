type Level = 'debug' | 'info' | 'warn' | 'error';
const order: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = order[(process.env.AGENT_LOG_LEVEL as Level) ?? 'info'] ?? 20;

function log(level: Level, scope: string, msg: string, extra?: unknown) {
  if (order[level] < threshold) return;
  const line = `[${new Date().toISOString()}] ${level.toUpperCase().padEnd(5)} [${scope}] ${msg}`;
  const out = level === 'error' || level === 'warn' ? console.error : console.log;
  if (extra === undefined) out(line);
  else out(line, extra);
}

export const createLogger = (scope: string) => ({
  debug: (m: string, e?: unknown) => log('debug', scope, m, e),
  info: (m: string, e?: unknown) => log('info', scope, m, e),
  warn: (m: string, e?: unknown) => log('warn', scope, m, e),
  error: (m: string, e?: unknown) => log('error', scope, m, e),
});

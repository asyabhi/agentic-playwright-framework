import { request as pwRequest, type APIRequestContext, type TestInfo } from '@playwright/test';
import type { z } from 'zod';
import { createLogger } from '../utils/logger';

const log = createLogger('api');

export interface ApiExchange {
  method: string;
  url: string;
  requestBody?: unknown;
  status: number;
  durationMs: number;
  responseBody: unknown;
  responseHeaders: Record<string, string>;
}

export interface RequestOptions<S extends z.ZodTypeAny | undefined> {
  body?: unknown;
  query?: Record<string, string | number | boolean>;
  headers?: Record<string, string>;
  /** Fail unless the status matches (default: any 2xx). Pass 'any' to skip the check. */
  expectStatus?: number | number[] | 'any';
  /** Validate the response body against this contract. */
  schema?: S;
}

export type ApiResponse<T> = ApiExchange & { body: T };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly exchange: ApiExchange,
  ) {
    super(message);
  }
}

const redact = (headers: Record<string, string>) =>
  Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, /authorization|cookie/i.test(k) ? '***' : v]));

/**
 * Small typed wrapper over Playwright's APIRequestContext:
 * status checks, zod contract validation, timing, and a request log
 * attached to the test report when the test fails.
 */
export class HttpClient {
  readonly exchanges: ApiExchange[] = [];
  private bearer?: string;

  constructor(
    protected readonly ctx: APIRequestContext,
    protected readonly baseUrl: string,
    protected readonly testInfo?: TestInfo,
  ) {}

  static async create<C extends HttpClient>(
    this: new (ctx: APIRequestContext, baseUrl: string, testInfo?: TestInfo) => C,
    baseUrl: string,
    testInfo?: TestInfo,
    extraHTTPHeaders?: Record<string, string>,
  ): Promise<C> {
    const ctx = await pwRequest.newContext({ extraHTTPHeaders });
    return new this(ctx, baseUrl, testInfo);
  }

  setToken(token: string | undefined) {
    this.bearer = token;
  }

  async request<S extends z.ZodTypeAny | undefined = undefined>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    opts: RequestOptions<S> = {},
  ): Promise<ApiResponse<S extends z.ZodTypeAny ? z.infer<S> : unknown>> {
    const url = `${this.baseUrl.replace(/\/$/, '')}${path}`;
    const headers = { ...(this.bearer ? { authorization: `Bearer ${this.bearer}` } : {}), ...opts.headers };
    const started = performance.now();
    const res = await this.ctx.fetch(url, { method, data: opts.body, params: opts.query, headers, failOnStatusCode: false });
    const durationMs = Math.round(performance.now() - started);
    const text = await res.text();
    let responseBody: unknown = text;
    try {
      responseBody = text ? JSON.parse(text) : undefined;
    } catch {
      /* non-JSON body is kept as text */
    }
    const exchange: ApiExchange = {
      method,
      url,
      requestBody: opts.body,
      status: res.status(),
      durationMs,
      responseBody,
      responseHeaders: res.headers(),
    };
    this.exchanges.push(exchange);
    log.debug(`${method} ${url} -> ${exchange.status} (${durationMs}ms)`);

    const expected = opts.expectStatus ?? 'any2xx';
    const ok =
      expected === 'any' ||
      (expected === 'any2xx' ? exchange.status >= 200 && exchange.status < 300 : [expected].flat().includes(exchange.status));
    if (!ok) {
      throw new ApiError(
        `${method} ${path} returned ${exchange.status}, expected ${expected === 'any2xx' ? '2xx' : JSON.stringify(expected)}: ${JSON.stringify(responseBody)}`,
        exchange,
      );
    }

    let body = responseBody;
    if (opts.schema) {
      const parsed = opts.schema.safeParse(responseBody);
      if (!parsed.success) {
        throw new ApiError(`${method} ${path} response broke its contract:\n${parsed.error.message}`, exchange);
      }
      body = parsed.data;
    }
    return { ...exchange, body: body as never };
  }

  get = <S extends z.ZodTypeAny | undefined = undefined>(path: string, o?: RequestOptions<S>) => this.request('GET', path, o);
  post = <S extends z.ZodTypeAny | undefined = undefined>(path: string, o?: RequestOptions<S>) => this.request('POST', path, o);
  delete = <S extends z.ZodTypeAny | undefined = undefined>(path: string, o?: RequestOptions<S>) =>
    this.request('DELETE', path, o);

  /** Attach the request log to the report (called by fixtures on failure). */
  async attachLog(name = 'api-exchanges') {
    if (!this.testInfo || !this.exchanges.length) return;
    const safe = this.exchanges.map((e) => ({ ...e, responseHeaders: redact(e.responseHeaders) }));
    await this.testInfo.attach(name, { body: JSON.stringify(safe, null, 2), contentType: 'application/json' });
  }

  async dispose() {
    await this.ctx.dispose();
  }
}

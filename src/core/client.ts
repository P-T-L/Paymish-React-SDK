import { PaymishError } from "./errors.js";

const SAFE_TO_RETRY = new Set(["GET", "HEAD"]);

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | (string & {});

export interface RequestOptions {
  headers?: Record<string, string>;
  idempotencyKey?: string;
  customTimeout?: number;
  [key: string]: unknown;
}

export interface HttpClientOptions {
  baseUrl?: string;
  timeout?: number;
  maxRetries?: number;
  retryDelayMs?: number;
}

export interface ApiResponsePayload {
  status?: string;
  message?: string;
  error?: unknown;
  data?: unknown;
  errors?: unknown;
  requestId?: string;
  request_id?: string;
  [key: string]: unknown;
}

function generateIdempotencyKey(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return `sdk_auto_${globalThis.crypto.randomUUID()}`;
  }
  return `sdk_auto_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function createTimeoutSignal(timeoutMs: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return {
      signal: AbortSignal.timeout(timeoutMs),
      cleanup: () => {},
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timer),
  };
}

export class HttpClient {
  public readonly baseUrl: string;
  public readonly timeout: number;
  public readonly maxRetries: number;
  public readonly retryDelayMs: number;

  constructor(options: HttpClientOptions = {}) {
    const rawBaseUrl = options.baseUrl || "https://api.paymish.com";
    this.baseUrl = this._validateAndNormalizeBaseUrl(rawBaseUrl);
    this.timeout = options.timeout || 10000;
    this.maxRetries = options.maxRetries ?? 3;
    this.retryDelayMs = options.retryDelayMs ?? 500;
  }

  private _validateAndNormalizeBaseUrl(urlString: string): string {
    if (typeof urlString !== "string" || !urlString.trim()) {
      throw new Error("Invalid baseUrl: Base URL must be a non-empty string.");
    }

    try {
      const parsedUrl = new URL(urlString);

      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        throw new Error(
          `Invalid baseUrl protocol "${parsedUrl.protocol}". Only "http:" and "https:" are allowed.`
        );
      }

      if (!parsedUrl.hostname) {
        throw new Error("Invalid baseUrl: Missing hostname.");
      }

      return urlString.replace(/\/+$/, "");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("protocol") || message.includes("hostname")) {
        throw error;
      }

      throw new Error(`Invalid baseUrl provided: "${urlString}". Must be a valid URL.`, {
        cause: error,
      });
    }
  }

  private _buildUrl(endpoint: string): string {
    const normalizedEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    return `${this.baseUrl}${normalizedEndpoint}`;
  }

  private _sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async _waitForRetry(attempt: number, maxRetries: number): Promise<boolean> {
    if (attempt > maxRetries) {
      return false;
    }
    const delay = this.retryDelayMs * Math.pow(2, attempt - 1);
    await this._sleep(delay);
    return true;
  }

  public async request<T = ApiResponsePayload>(
    method: HttpMethod,
    endpoint: string,
    body: unknown = null,
    options: RequestOptions | Record<string, string> = {},
    customTimeout: number | null = null
  ): Promise<T> {
    const url = this._buildUrl(endpoint);

    const optionsObj = (options || {}) as RequestOptions;
    const isPlainHeadersObj =
      !optionsObj.idempotencyKey && !optionsObj.headers && !optionsObj.customTimeout;

    const rawHeaders: Record<string, unknown> = isPlainHeadersObj
      ? { ...(optionsObj as Record<string, unknown>) }
      : { ...(optionsObj.headers || {}) };

    const requestHeaders: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawHeaders)) {
      if (typeof value === "string") {
        requestHeaders[key] = value;
      }
    }

    const timeoutMs = customTimeout || optionsObj.customTimeout || this.timeout;
    const explicitIdempotencyKey =
      optionsObj.idempotencyKey ||
      requestHeaders["Idempotency-Key"] ||
      requestHeaders["idempotency-key"];
    const isStateChanging = ["POST", "PUT", "PATCH"].includes(method.toUpperCase());
    const idempotencyKey =
      explicitIdempotencyKey || (isStateChanging ? generateIdempotencyKey() : null);
    const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

    const finalHeaders: Record<string, string> = {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...requestHeaders,
    };

    delete finalHeaders["idempotency-key"];
    if (idempotencyKey) {
      finalHeaders["Idempotency-Key"] = idempotencyKey;
    }

    // Only reads are retried. A 5xx or a timeout does not say whether the server
    // acted on the request, so sending a transfer or payment again could pay twice.
    const maxRetries = SAFE_TO_RETRY.has(method.toUpperCase()) ? this.maxRetries : 0;
    let attempt = 0;

    while (attempt <= maxRetries) {
      attempt++;

      const { signal, cleanup } = createTimeoutSignal(timeoutMs);
      const config: RequestInit = {
        method,
        headers: finalHeaders,
        signal,
      };

      if (body !== null && body !== undefined) {
        config.body = isFormData
          ? (body as NonNullable<RequestInit["body"]>)
          : JSON.stringify(body);
      }

      try {
        const response = await fetch(url, config);
        const requestId =
          response.headers?.get?.("x-request-id") ||
          response.headers?.get?.("request-id") ||
          undefined;

        const contentType = response.headers?.get?.("content-type") || "";
        const isJson = contentType.includes("application/json");

        let data: ApiResponsePayload;

        if (isJson) {
          const rawText = await response.text();
          try {
            data = rawText ? (JSON.parse(rawText) as ApiResponsePayload) : {};
          } catch (parseError) {
            if (response.status >= 500 && (await this._waitForRetry(attempt, maxRetries))) {
              continue;
            }

            throw new PaymishError(
              `Invalid JSON response received from server (${response.status} ${response.statusText})`,
              response.status,
              {
                errors: {
                  parseError: true,
                  rawResponseBody: rawText.slice(0, 500),
                },
                requestData: body,
                code: "INVALID_JSON",
                requestId,
                cause: parseError,
              }
            );
          }
        } else {
          const rawText = await response.text();

          if (response.status >= 500 && (await this._waitForRetry(attempt, maxRetries))) {
            continue;
          }

          throw new PaymishError(
            `HTML or Non-JSON response received from server (${response.status} ${response.statusText})`,
            response.status,
            {
              errors: { rawResponseBody: rawText.slice(0, 500) },
              requestData: body,
              code: "NON_JSON_RESPONSE",
              requestId,
            }
          );
        }

        if (response.status >= 500 && (await this._waitForRetry(attempt, maxRetries))) {
          continue;
        }

        const resolvedRequestId =
          requestId ??
          (typeof data.requestId === "string"
            ? data.requestId
            : typeof data.request_id === "string"
              ? data.request_id
              : undefined);

        if (!response.ok || data.status === "error") {
          throw new PaymishError(
            typeof data.message === "string"
              ? data.message
              : typeof data.error === "string"
                ? data.error
                : "An error occurred during the request",
            response.status,
            {
              errors: data.errors ?? null,
              requestData: body,
              code: `HTTP_${response.status}`,
              requestId: resolvedRequestId,
            }
          );
        }

        return data as T;
      } catch (error) {
        if (error instanceof PaymishError) {
          throw error;
        }

        const err = error as { name?: string };
        const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
        const isNetworkError = !isTimeout && error instanceof TypeError;

        if ((isTimeout || isNetworkError) && (await this._waitForRetry(attempt, maxRetries))) {
          continue;
        }

        if (isTimeout) {
          throw new PaymishError(`Request timed out after ${timeoutMs} ms`, 408, {
            errors: { timeout: true },
            requestData: body,
            code: "TIMEOUT",
            cause: error,
          });
        }

        if (isNetworkError) {
          throw new PaymishError("Network request failed", 0, {
            errors: { networkError: true },
            requestData: body,
            code: "NETWORK_ERROR",
            cause: error,
          });
        }

        throw new PaymishError(
          error instanceof Error ? error.message : "Unexpected request error",
          0,
          {
            errors: null,
            requestData: body,
            code: "UNKNOWN_ERROR",
            cause: error,
          }
        );
      } finally {
        cleanup();
      }
    }

    throw new PaymishError(`Request failed after ${maxRetries + 1} attempts`, 500, {
      errors: null,
      requestData: body,
      code: "MAX_RETRIES_EXCEEDED",
    });
  }
}

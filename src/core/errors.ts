// errors.ts
import { sanitize } from "./sanitize.js";

export interface PaymishErrorOptions {
  errors?: unknown;
  requestData?: unknown;
  code?: string;
  requestId?: string;
  cause?: unknown;
}

export class PaymishError extends Error {
  public override readonly name = "PaymishError";
  public readonly statusCode: number;
  public readonly errors: unknown;
  public readonly requestData: unknown;
  public readonly code?: string;
  public readonly requestId?: string;

  constructor(
    message: string,
    statusCode: number,
    errorsOrOptions: unknown = null,
    requestData: unknown = null,
  ) {
    const isOptionsBag =
      typeof errorsOrOptions === "object" &&
      errorsOrOptions !== null &&
      ("errors" in errorsOrOptions ||
        "requestData" in errorsOrOptions ||
        "code" in errorsOrOptions ||
        "requestId" in errorsOrOptions ||
        "cause" in errorsOrOptions);

    const opts: PaymishErrorOptions = isOptionsBag
      ? (errorsOrOptions as PaymishErrorOptions)
      : { errors: errorsOrOptions, requestData };

    super(
      message,
      opts.cause !== undefined ? { cause: opts.cause } : undefined,
    );

    this.statusCode = statusCode;
    this.code = opts.code;
    this.requestId = opts.requestId;

    this.errors =
      opts.errors !== undefined && opts.errors !== null
        ? sanitize(opts.errors)
        : null;

    this.requestData =
      opts.requestData !== undefined && opts.requestData !== null
        ? sanitize(opts.requestData)
        : null;

    // Ensure proper prototype chain in transpiled environments.
    // Defensive insurance for older targets/transpilers
    Object.setPrototypeOf(this, new.target.prototype);
  }

  public toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      message: this.message,
      statusCode: this.statusCode,
      code: this.code,
      requestId: this.requestId,
      errors: this.errors,
      requestData: this.requestData,
    };
  }
}

export function isPaymishError(error: unknown): error is PaymishError {
  return error instanceof PaymishError;
}

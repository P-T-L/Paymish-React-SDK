// src/hooks/useCheckout.ts
import { useCallback, useMemo, useRef, useState } from "react";
import { usePaymish } from "../components/PaymishProvider.js";
import type { RequestOptions } from "../core/client.js";
import { PaymishError } from "../core/errors.js";
import type {
  ApiResponse,
  InitializedCheckoutData,
  InitializeDvaPayload,
  InitializeTransactionPayload,
} from "../core/types.js";
import type {
  AsyncStatus,
  UseCheckoutOptions,
  UseCheckoutReturn,
} from "../types.js";

export interface UseCheckoutProxyOptions extends UseCheckoutOptions {
  /**
   * Required when calling `initializeCheckout`.
   * Forward the payload to your backend, which calls Paymish's
   * `/api/transaction-service/external/v1/transaction-initialize` endpoint
   * using your secret key (`sk_*`).
   */
  onInitializeRequest?: (
    payload: InitializeTransactionPayload,
    options?: RequestOptions,
  ) => Promise<ApiResponse<InitializedCheckoutData>>;
  
  /**
   * Required when calling `initializeDva`.
   * Forward the payload to your backend, which calls Paymish's
   * `/api/transaction-service/external/v1/transaction-initialize/dva` endpoint
   * using your secret key (`sk_*`).
   */
  onInitializeDvaRequest?: (
    payload: InitializeDvaPayload,
    options?: RequestOptions,
  ) => Promise<ApiResponse<InitializedCheckoutData>>;
}

function toPaymishError(error: unknown): PaymishError {
  if (error instanceof PaymishError) {
    return error;
  }

  return new PaymishError(
    error instanceof Error ? error.message : "Failed to initialize checkout.",
    0,
    {
      errors: null,
      code: "CHECKOUT_INITIALIZE_ERROR",
      cause: error,
    },
  );
}

function mergeRequestOptions(
  baseOptions: RequestOptions | undefined,
  callOptions: RequestOptions | undefined,
): RequestOptions | undefined {
  if (!baseOptions && !callOptions) {
    return undefined;
  }

  return {
    ...baseOptions,
    ...callOptions,
    headers: {
      ...(baseOptions?.headers ?? {}),
      ...(callOptions?.headers ?? {}),
    },
  };
}

function validatePayload(
  payload: InitializeTransactionPayload | InitializeDvaPayload,
  label: string,
): void {
  if (
    !payload ||
    !payload.email ||
    payload.amount === undefined ||
    payload.amount === null
  ) {
    throw new PaymishError(
      `Invalid payload: 'email' and 'amount' are required to initialize a ${label}.`,
      400,
      {
        errors: null,
        requestData: payload,
        code: "INVALID_PAYLOAD",
      },
    );
  }
}

export function useCheckout(
  hookOptions: UseCheckoutProxyOptions = {},
): UseCheckoutReturn {
  const { defaultCurrency } = usePaymish();

  const {
    requestOptions: defaultRequestOptions,
    onInitialized,
    onError,
    onInitializeRequest,
    onInitializeDvaRequest,
  } = hookOptions;

  const [status, setStatus] = useState<AsyncStatus>("idle");
  const [error, setError] = useState<PaymishError | null>(null);
  const [checkoutData, setCheckoutData] =
    useState<InitializedCheckoutData | null>(null);

  // Track latest request to prevent stale responses from overwriting newer state
  const requestIdRef = useRef(0);

  const runInitialization = useCallback(
    async <
      TPayload extends InitializeTransactionPayload | InitializeDvaPayload,
    >(
      label: string,
      handlerName: "onInitializeRequest" | "onInitializeDvaRequest",
      payload: TPayload,
      callOptions: RequestOptions | undefined,
      handler?: (
        p: TPayload,
        opts?: RequestOptions,
      ) => Promise<ApiResponse<InitializedCheckoutData>>,
    ): Promise<InitializedCheckoutData | null> => {
      const currentRequestId = ++requestIdRef.current;

      setStatus("loading");
      setError(null);

      try {
        if (!handler) {
          throw new PaymishError(
            `Missing '${handlerName}' handler. Paymish initialization endpoints require a secret key and must be proxied through your backend.`,
            400,
            {
              errors: null,
              requestData: payload,
              code: "MISSING_PROXY_HANDLER",
            },
          );
        }

        validatePayload(payload, label);

        const resolvedPayload: TPayload =
          defaultCurrency && payload.currency === undefined
            ? { ...payload, currency: defaultCurrency }
            : payload;

        const mergedOptions = mergeRequestOptions(
          defaultRequestOptions,
          callOptions,
        );

        const response = await handler(resolvedPayload, mergedOptions);

        if (currentRequestId !== requestIdRef.current) {
          return null;
        }

        const data = response.data ?? null;
        setCheckoutData(data);
        setStatus("success");

        if (data) {
          onInitialized?.(data, response);
        }

        return data;
      } catch (err) {
        if (currentRequestId !== requestIdRef.current) {
          return null;
        }

        const paymishError = toPaymishError(err);
        setError(paymishError);
        setStatus("error");
        onError?.(paymishError);
        return null;
      }
    },
    [defaultCurrency, defaultRequestOptions, onError, onInitialized],
  );

  const initializeCheckout = useCallback(
    (payload: InitializeTransactionPayload, options?: RequestOptions) =>
      runInitialization(
        "transaction",
        "onInitializeRequest",
        payload,
        options,
        onInitializeRequest,
      ),
    [onInitializeRequest, runInitialization],
  );

  const initializeDva = useCallback(
    (payload: InitializeDvaPayload, options?: RequestOptions) =>
      runInitialization(
        "DVA transaction",
        "onInitializeDvaRequest",
        payload,
        options,
        onInitializeDvaRequest,
      ),
    [onInitializeDvaRequest, runInitialization],
  );

  const reset = useCallback(() => {
    requestIdRef.current += 1;
    setStatus("idle");
    setError(null);
    setCheckoutData(null);
  }, []);

  return useMemo<UseCheckoutReturn>(
    () => ({
      status,
      isLoading: status === "loading",
      error,
      checkoutData,
      initializeCheckout,
      initializeDva,
      reset,
    }),
    [checkoutData, error, initializeCheckout, initializeDva, reset, status],
  );
}

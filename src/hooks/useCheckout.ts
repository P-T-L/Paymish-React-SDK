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

const CHECKOUT_INITIALIZE_ENDPOINT =
  "/api/transaction-service/external/v1/transaction-initialize";
const DVA_INITIALIZE_ENDPOINT =
  "/api/transaction-service/external/v1/transaction-initialize/dva";

export interface useCheckoutExtendedOptions extends UseCheckoutOptions {
  /**
   * Header name used when calling Paymish directly with the provider's publicKey.
   * Defaults to "Authorization" (with a "Bearer <publicKey>" value).
   */
  authHeaderName?: string;

  /**
   * Custom proxy handler for standard checkout initialization.
   * Use this if your backend holds the Paymish secret key (sk_*) and proxies the request.
   */
  onInitializeRequest?: (
    payload: InitializeTransactionPayload,
    options?: RequestOptions,
  ) => Promise<ApiResponse<InitializedCheckoutData>>;

  /**
   * Custom proxy handler for DVA checkout initialization.
   * Use this if your backend holds the Paymish secret key (sk_*) and proxies the request.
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
    { errors: null, code: "CHECKOUT_INITIALIZE_ERROR", cause: error },
  );
}

function mergeRequestOptions(
  baseOptions: RequestOptions | undefined,
  callOptions: RequestOptions | undefined,
  publicKey: string,
  authHeaderName: string,
): RequestOptions {
  const mergedHeaders: Record<string, string> = {
    ...(baseOptions?.headers ?? {}),
    ...(callOptions?.headers ?? {}),
  };

  // Only inject the public key header if the caller didn't supply one
  const hasExplicitAuth = Object.keys(mergedHeaders).some(
    (key) => key.toLowerCase() === authHeaderName.toLowerCase(),
  );

  if (!hasExplicitAuth) {
    mergedHeaders[authHeaderName] =
      authHeaderName.toLowerCase() === "authorization"
        ? `Bearer ${publicKey}`
        : publicKey;
  }

  return { ...baseOptions, ...callOptions, headers: mergedHeaders };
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
      { errors: null, requestData: payload, code: "INVALID_PAYLOAD" },
    );
  }
}

export function useCheckout(
  hookOptions: useCheckoutExtendedOptions,
): UseCheckoutReturn {
  const { client, publicKey, defaultCurrency } = usePaymish();
  const {
    requestOptions: defaultRequestOptions,
    authHeaderName = "Authorization",
    onInitialized,
    onError,
    onInitializeRequest,
    onInitializeDvaRequest,
  } = hookOptions;
  const [status, setStatus] = useState<AsyncStatus>("idle");
  const [error, setError] = useState<PaymishError | null>(null);
  const [checkoutData, setCheckoutData] =
    useState<InitializedCheckoutData | null>(null);

  // Track latest request to avoid stale responses overwriting newer state
  const requestIdRef = useRef(0);

  const runInitialization = useCallback(
    async <
      TPayload extends InitializeTransactionPayload | InitializeDvaPayload,
    >(
      label: string,
      endpoint: string,
      payload: TPayload,
      callOptions: RequestOptions | undefined,
      customHandler?: (
        p: TPayload,
        opts?: RequestOptions,
      ) => Promise<ApiResponse<InitializedCheckoutData>>,
    ): Promise<InitializedCheckoutData | null> => {
      const currentRequestId = ++requestIdRef.current;

      setStatus("loading");
      setError(null);

      try {
        validatePayload(payload, label);

        const resolvedPayload: TPayload =
          defaultCurrency && payload.currency === undefined
            ? { ...payload, currency: defaultCurrency }
            : payload;
        const mergedOptions = mergeRequestOptions(
          defaultRequestOptions,
          callOptions,
          publicKey,
          authHeaderName,
        );
        const response = customHandler
          ? await customHandler(resolvedPayload, mergedOptions)
          : await client.request<ApiResponse<InitializedCheckoutData>>(
              "POST",
              endpoint,
              resolvedPayload,
              mergedOptions,
            );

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
      } catch (error) {
        if (currentRequestId !== requestIdRef.current) {
          return null;
        }

        const paymishError = toPaymishError(error);
        setError(paymishError);
        setStatus("error");
        onError?.(paymishError);

        return null;
      }
    },
    [
      authHeaderName,
      client,
      defaultCurrency,
      defaultRequestOptions,
      onError,
      onInitialized,
      publicKey,
    ],
  );

  const initializeCheckout = useCallback(
    (payload: InitializeTransactionPayload, options?: RequestOptions) =>
      runInitialization(
        "transaction",
        CHECKOUT_INITIALIZE_ENDPOINT,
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
        DVA_INITIALIZE_ENDPOINT,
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

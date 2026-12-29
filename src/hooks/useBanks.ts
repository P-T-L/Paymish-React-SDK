import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePaymish } from "../components/PaymishProvider.js";
import type { RequestOptions } from "../core/client.js";
import { PaymishError } from "../core/errors.js";
import type { ApiResponse, BankItem } from "../core/types.js";
import type { AsyncStatus, UseBanksReturn } from "../types.js";

export interface UseBanksProxyOptions {
  /**
   * Required to load the bank list.
   * Forward the request to your backend, which calls Paymish's
   * `GET /api/transaction-service/external/v1/bank-list` endpoint
   * using your secret key (`sk_*`).
   */
  onFetchBanksRequest?: (options?: RequestOptions) => Promise<ApiResponse<BankItem[]>>;

  /**
   * Whether to automatically call `refresh()` on mount.
   * Defaults to `true` when `onFetchBanksRequest` is provided.
   */
  autoFetch?: boolean;

  /** Default request options forwarded to `onFetchBanksRequest`. */
  requestOptions?: RequestOptions;

  /** Callback fired when the bank list loads successfully. */
  onSuccess?: (banks: BankItem[], response: ApiResponse<BankItem[]>) => void;

  /** Callback fired when fetching the bank list fails. */
  onError?: (error: PaymishError) => void;
}

function toPaymishError(error: unknown): PaymishError {
  if (error instanceof PaymishError) {
    return error;
  }

  return new PaymishError(error instanceof Error ? error.message : "Failed to fetch banks.", 0, {
    errors: null,
    code: "FETCH_BANKS_ERROR",
    cause: error,
  });
}

function mergeRequestOptions(
  baseOptions: RequestOptions | undefined,
  callOptions: RequestOptions | undefined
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

export function useBanks(hookOptions: UseBanksProxyOptions = {}): UseBanksReturn {
  // Ensure the hook is called within PaymishProvider
  usePaymish();

  const {
    onFetchBanksRequest,
    autoFetch = true,
    requestOptions: defaultRequestOptions,
    onSuccess,
    onError,
  } = hookOptions;

  const [status, setStatus] = useState<AsyncStatus>("idle");
  const [error, setError] = useState<PaymishError | null>(null);
  const [banks, setBanks] = useState<BankItem[]>([]);

  // Track latest request so stale responses don't overwrite newer state
  const requestIdRef = useRef(0);

  const executeFetch = useCallback(
    async (callOptions?: RequestOptions, isCancelled?: () => boolean): Promise<BankItem[]> => {
      const currentRequestId = ++requestIdRef.current;

      setStatus("loading");
      setError(null);

      try {
        if (!onFetchBanksRequest) {
          throw new PaymishError(
            "Missing 'onFetchBanksRequest' handler. Fetching the Paymish bank list requires a secret key and must be proxied through your backend.",
            400,
            {
              errors: null,
              code: "MISSING_PROXY_HANDLER",
            }
          );
        }

        const mergedOptions = mergeRequestOptions(defaultRequestOptions, callOptions);

        const response = await onFetchBanksRequest(mergedOptions);

        if (currentRequestId !== requestIdRef.current || isCancelled?.()) {
          return [];
        }

        const data = Array.isArray(response.data) ? response.data : [];
        setBanks(data);
        setStatus("success");
        onSuccess?.(data, response);

        return data;
      } catch (err) {
        if (currentRequestId !== requestIdRef.current || isCancelled?.()) {
          return [];
        }

        const paymishError = toPaymishError(err);
        setError(paymishError);
        setStatus("error");
        onError?.(paymishError);
        return [];
      }
    },
    [defaultRequestOptions, onError, onFetchBanksRequest, onSuccess]
  );

  const refresh = useCallback(
    (callOptions?: RequestOptions): Promise<BankItem[]> => executeFetch(callOptions),
    [executeFetch]
  );

  useEffect(() => {
    if (!autoFetch || !onFetchBanksRequest) {
      return;
    }

    let cancelled = false;
    const isCancelled = () => cancelled;

    const timerId = window.setTimeout(() => {
      void executeFetch(undefined, isCancelled);
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [autoFetch, executeFetch, onFetchBanksRequest]);

  return useMemo<UseBanksReturn>(
    () => ({
      status,
      isLoading: status === "loading",
      error,
      banks,
      refresh,
    }),
    [banks, error, refresh, status]
  );
}

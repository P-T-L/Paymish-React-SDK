import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePaymish } from "../components/PaymishProvider.js";
import type { RequestOptions } from "../core/client.js";
import { PaymishError } from "../core/errors.js";
import type {
  ApiResponse,
  TransactionStatus,
  TransactionVerificationRecord,
} from "../core/types.js";
import type {
  AsyncStatus,
  UseVerifyTransactionOptions,
  UseVerifyTransactionReturn,
} from "../types.js";

const DEFAULT_TERMINAL_STATUSES: readonly TransactionStatus[] = [
  "success",
  "successful",
  "completed",
  "failed",
  "cancelled",
  "reversed",
  "expired",
];

export interface UseVerifyTransactionProxyOptions extends UseVerifyTransactionOptions {
  /**
   * Required to verify transactions.
   * Forward the reference to your backend, which calls Paymish's
   * `GET /api/transaction-service/external/v1/verify/{reference}` endpoint
   * using your secret key (`sk_*`).
   */
  onVerifyRequest?: (
    reference: string,
    options?: RequestOptions
  ) => Promise<ApiResponse<TransactionVerificationRecord>>;
}

function toPaymishError(error: unknown): PaymishError {
  if (error instanceof PaymishError) {
    return error;
  }

  return new PaymishError(
    error instanceof Error ? error.message : "Failed to verify transaction.",
    0,
    {
      errors: null,
      code: "VERIFY_TRANSACTION_ERROR",
      cause: error,
    }
  );
}

function normalizeStatus(status: unknown): TransactionStatus | undefined {
  if (typeof status !== "string") {
    return undefined;
  }
  const trimmed = status.trim().toLowerCase();
  return trimmed ? (trimmed as TransactionStatus) : undefined;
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

export function useVerifyTransaction(
  hookOptions: UseVerifyTransactionProxyOptions = {}
): UseVerifyTransactionReturn {
  // Ensures the hook is called within PaymishProvider
  usePaymish();

  const {
    pollIntervalMs = 0,
    maxPolls,
    terminalStatuses,
    requestOptions: defaultRequestOptions,
    onStatusChange,
    onError,
    onVerifyRequest,
  } = hookOptions;

  const [status, setStatus] = useState<AsyncStatus>("idle");
  const [isPolling, setIsPolling] = useState(false);
  const [error, setError] = useState<PaymishError | null>(null);
  const [transaction, setTransaction] = useState<TransactionVerificationRecord | null>(null);

  // Track latest request to prevent stale responses from overwriting newer state
  const requestIdRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef<{
    reference: string;
    options?: RequestOptions;
    pollCount: number;
  } | null>(null);
  const lastObservedTxStatusRef = useRef<TransactionStatus | undefined>(undefined);
  const executeVerifyRef = useRef<
    | ((
        reference: string,
        callOptions: RequestOptions | undefined,
        isPollTick: boolean
      ) => Promise<TransactionVerificationRecord | null>)
    | null
  >(null);

  const terminalSet = useMemo(() => {
    const source =
      terminalStatuses && terminalStatuses.length > 0
        ? terminalStatuses
        : DEFAULT_TERMINAL_STATUSES;
    return new Set(source.map((s) => String(s).trim().toLowerCase()));
  }, [terminalStatuses]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopPolling = useCallback(() => {
    clearTimer();
    activeRef.current = null;
    setIsPolling(false);
  }, [clearTimer]);

  const executeVerify = useCallback(
    async (
      reference: string,
      callOptions: RequestOptions | undefined,
      isPollTick: boolean
    ): Promise<TransactionVerificationRecord | null> => {
      const trimmedRef = typeof reference === "string" ? reference.trim() : "";

      if (!trimmedRef) {
        const invalidErr = new PaymishError(
          "Invalid parameter: 'reference' is required as a non-empty string to verify a transaction.",
          400,
          {
            errors: null,
            code: "INVALID_REFERENCE",
          }
        );
        setError(invalidErr);
        setStatus("error");
        stopPolling();
        onError?.(invalidErr);
        return null;
      }

      if (!isPollTick) {
        clearTimer();
      }

      const currentRequestId = ++requestIdRef.current;
      if (!isPollTick) {
        setStatus("loading");
        setError(null);
      }

      try {
        if (!onVerifyRequest) {
          throw new PaymishError(
            "Missing 'onVerifyRequest' handler. Paymish transaction verification requires a secret key and must be proxied through your backend.",
            400,
            {
              errors: null,
              code: "MISSING_PROXY_HANDLER",
            }
          );
        }

        const mergedOptions = mergeRequestOptions(defaultRequestOptions, callOptions);

        const response = await onVerifyRequest(trimmedRef, mergedOptions);

        if (currentRequestId !== requestIdRef.current) {
          return null;
        }

        const record = (response.data ?? null) as TransactionVerificationRecord | null;

        setTransaction(record);
        setError(null);
        setStatus("success");

        const txStatus = normalizeStatus((record as { status?: unknown } | null)?.status);

        if (record && txStatus && txStatus !== lastObservedTxStatusRef.current) {
          lastObservedTxStatusRef.current = txStatus;
          onStatusChange?.(txStatus, record);
        }

        const isTerminal = txStatus ? terminalSet.has(txStatus) : false;
        const activeSession = activeRef.current;
        const reachedMaxPolls =
          typeof maxPolls === "number" &&
          maxPolls >= 0 &&
          activeSession !== null &&
          activeSession.pollCount >= maxPolls;

        if (
          activeSession &&
          activeSession.reference === trimmedRef &&
          pollIntervalMs > 0 &&
          !isTerminal &&
          !reachedMaxPolls
        ) {
          activeSession.pollCount += 1;
          setIsPolling(true);
          timerRef.current = setTimeout(() => {
            void executeVerifyRef.current?.(activeSession.reference, activeSession.options, true);
          }, pollIntervalMs);
        } else {
          stopPolling();
        }

        return record;
      } catch (err) {
        if (currentRequestId !== requestIdRef.current) {
          return null;
        }

        const paymishError = toPaymishError(err);
        setError(paymishError);
        setStatus("error");
        stopPolling();
        onError?.(paymishError);
        return null;
      }
    },
    [
      clearTimer,
      defaultRequestOptions,
      maxPolls,
      onError,
      onStatusChange,
      onVerifyRequest,
      pollIntervalMs,
      stopPolling,
      terminalSet,
    ]
  );

  useEffect(() => {
    executeVerifyRef.current = executeVerify;
  }, [executeVerify]);

  const verify = useCallback(
    (reference: string, options?: RequestOptions) => {
      const trimmedRef = typeof reference === "string" ? reference.trim() : "";

      lastObservedTxStatusRef.current = undefined;
      activeRef.current = trimmedRef ? { reference: trimmedRef, options, pollCount: 0 } : null;

      return executeVerify(reference, options, false);
    },
    [executeVerify]
  );

  const reset = useCallback(() => {
    requestIdRef.current += 1;
    stopPolling();
    lastObservedTxStatusRef.current = undefined;
    setStatus("idle");
    setError(null);
    setTransaction(null);
  }, [stopPolling]);

  useEffect(() => {
    return () => {
      clearTimer();
      activeRef.current = null;
    };
  }, [clearTimer]);

  return useMemo<UseVerifyTransactionReturn>(
    () => ({
      status,
      isLoading: status === "loading",
      isPolling,
      error,
      transaction,
      verify,
      stopPolling,
      reset,
    }),
    [error, isPolling, reset, status, stopPolling, transaction, verify]
  );
}

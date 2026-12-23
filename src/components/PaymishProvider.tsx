import { createContext, useContext, useMemo, type ReactNode } from "react";
import { HttpClient, type HttpClientOptions } from "../core/client.js";
import type {
  PaymishContextValue,
  PaymishEnvironment,
  PaymishProviderConfig,
  PaymishProviderProps,
} from "../types.js";

export interface PaymishContextValueWithClient extends PaymishContextValue {
  client: HttpClient;
}

const PaymishContext = createContext<PaymishContextValueWithClient | null>(
  null,
);

function normalizePublicKey(publicKey: string): string {
  const trimmed = publicKey.trim();
  if (!trimmed) {
    throw new Error("PaymishProvider requires a non-empty publicKey.");
  }
  return trimmed;
}

function extractClientOptions(
  config: PaymishProviderConfig,
): HttpClientOptions {
  const options: HttpClientOptions = {};

  if (config.baseUrl !== undefined) {
    options.baseUrl = config.baseUrl;
  }
  if (config.timeout !== undefined) {
    options.timeout = config.timeout;
  }
  if (config.maxRetries !== undefined) {
    options.maxRetries = config.maxRetries;
  }
  if (config.retryDelayMs !== undefined) {
    options.retryDelayMs = config.retryDelayMs;
  }

  return options;
}

export function PaymishProvider({
  config,
  children,
}: PaymishProviderProps): ReactNode {
  const {
    publicKey,
    environment = "test",
    defaultCurrency,
    baseUrl,
    timeout,
    maxRetries,
    retryDelayMs,
  } = config;

  const value = useMemo<PaymishContextValueWithClient>(() => {
    const normalizedKey = normalizePublicKey(publicKey);
    const resolvedEnvironment: PaymishEnvironment = environment;
    const clientOptions = extractClientOptions({
      publicKey: normalizedKey,
      environment: resolvedEnvironment,
      defaultCurrency,
      baseUrl,
      timeout,
      maxRetries,
      retryDelayMs,
    });
    const client = new HttpClient(clientOptions);

    return {
      publicKey: normalizedKey,
      environment: resolvedEnvironment,
      defaultCurrency,
      clientOptions,
      client,
    };
  }, [
    publicKey,
    environment,
    defaultCurrency,
    baseUrl,
    timeout,
    maxRetries,
    retryDelayMs,
  ]);

  // Starting in React 19, you can render <SomeContext> as a provider.
  // In older versions of React, use <SomeContext.Provider>
  return <PaymishContext value={value}>{children}</PaymishContext>;
}

export function usePaymish(): PaymishContextValueWithClient {
  const context = useContext(PaymishContext);
  if (!context) {
    throw new Error("usePaymish must be used within a PaymishProvider.");
  }
  return context;
}

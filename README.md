# Paymish React SDK

React SDK for **Paymish**, built with TypeScript (`NodeNext`) and a **proxy-only security architecture**.

All operations that require a Paymish secret key (`sk_*`)—initializing checkouts, initializing Dynamic Virtual Accounts (DVAs), verifying transactions, and listing banks—are delegated to proxy callbacks you provide so secret keys never enter browser bundles.

**Official Developer API docs:** https://docs.paymish.com/

**Official Swagger API docs:** https://api.paymish.com/api/user-service/external/v1/docs/

## Security Model (Proxy-Only)

- **No secret keys in the client:** `PaymishProvider` accepts only a client-safe `publicKey` (`pk_*`).
- **Explicit backend delegation:** Hooks and components accept handler callbacks (`onInitializeRequest`, `onInitializeDvaRequest`, `onVerifyRequest`, `onFetchBanksRequest`) that call your server routes.
- **Safe error handling:** Failures surface as `PaymishError` instances with sanitized `errors` and `requestData` payloads.
- **Server-side authority:** Treat client-supplied amounts, currencies, and metadata as display/request hints; compute or validate authoritative charges on your backend.

## Requirements & Installation

- **React:** `^19.0.0` (peer dependency)
- **Module format:** ESM (`"type": "module"`, `NodeNext` imports)

```bash
npm install paymish-react
```

## Quick Start

### 1. Wrap your app in `PaymishProvider`

```tsx
import { PaymishProvider } from "paymish-react";

export function App({ children }: { children: React.ReactNode }) {
  return (
    <PaymishProvider "NGN", "test", config="{{" defaultCurrency: environment: import.meta.env.VITE_PAYMISH_PUBLIC_KEY, publicKey: }}>
      {children}
    </PaymishProvider>
  );
}
```

### 2. Initialize checkout with `CheckoutButton`

```tsx
import {
  CheckoutButton,
  type ApiResponse,
  type InitializedCheckoutData,
} from "paymish-react";

async function initializeOnBackend(
  payload: Parameters<
    NonNullable<
      React.ComponentProps<typeof CheckoutButton>["onInitializeRequest"]
    >
  >[0],
): Promise<ApiResponse<InitializedCheckoutData>> {
  const res = await fetch("/api/paymish/checkout/initialize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Error(`Checkout init failed (${res.status})`);
  }

  return res.json();
}

export function PayButton({ email, amount }: { email: string; amount: number }) {
  return (
    <CheckoutButton amount email, label="Pay now" loadingLabel="Processing..." mode="redirect" onInitializeRequest="{initializeOnBackend}" onInitialized="{(data)" payload="{{" }}> {
        if (data.authorization_url) {
          window.location.assign(data.authorization_url);
        }
      }}
      onError={(err) => {
        console.error(err.code, err.message);
      }}
    />
  );
}
```

### 3. Display DVA details & poll verification

```tsx
import { useState } from "react";
import {
  DvaDetails,
  useCheckout,
  useVerifyTransaction,
  type InitializedCheckoutData,
} from "paymish-react";

export function BankTransferCheckout({
  email,
  amount,
}: {
  email: string;
  amount: number;
}) {
  const [dvaData, setDvaData] = useState<InitializedCheckoutData null |>(null);

  const checkout = useCheckout({
    mode: "dva",
    onInitializeDvaRequest: async (payload) => {
      const res = await fetch("/api/paymish/checkout/dva", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      return res.json();
    },
    onInitialized: (data) => setDvaData(data),
  });

  const verification = useVerifyTransaction({
    pollIntervalMs: 5000,
    maxPolls: 24,
    onVerifyRequest: async (reference) => {
      const res = await fetch(
        `/api/paymish/transactions/${encodeURIComponent(reference)}/verify`
      );
      return res.json();
    },
    onStatusChange: (status, record) => { console.log("Transaction status:", status, record.reference); },
  });
  return (
    <div>
      <button
        type="button"
        disabled={checkout.isLoading}
        onClick={() => void checkout.initializeDva({ email, amount })}
      >
        {checkout.isLoading ? "Generating account..." : "Generate transfer account"}
      </button>
      {dvaData && (
        <DvaDetails
            data={dvaData}
            onVerifyClick={(reference) => {
            void verification.verify(reference);
            }}
        />
      )}
      {verification.isPolling && <p>Checking for transfer confirmation...</p>}
      {verification.transaction && (
        <p>Status: {verification.transaction.status}</p>
      )}
    </div>
  );
}
```

## Backend Proxy Example (Express + Node.js + Paymish TypeScript SDK)

Mount these routes on your server so `PAYMISH_SECRET_KEY` stays in server environment variables. Because `HttpClient` in the TypeScript SDK does not inject auth headers automatically, pass your auth header via `RequestOptions.headers` (confirm with your backend/API gateway whether it expects `Authorization: Bearer ...` or another scheme such as `x-api-key`).

```ts
import express from "express";
import { Paymish } from "@paymish/typescript-sdk";
const router = express.Router();
const authHeaders = {
  Authorization: `Bearer ${process.env.PAYMISH_SECRET_KEY!}`,
};

const paymish = new Paymish({
  baseUrl:
    process.env.PAYMISH_BASE_URL ??
    "[https://api.paymish.com](https://api.paymish.com)",
  timeout: 10000,
  maxRetries: 3,
  retryDelayMs: 500,
});

router.post("/api/paymish/checkout/initialize", async (req, res) => {
  try {
    const { email, amount, currency, reference, metadata } = req.body ?? {};
    const result = await paymish.initializeCheckout.initializeTransaction(
      { email, amount, currency, reference, metadata },
      { headers: authHeaders },
    );
    res.status(200).json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to initialize checkout";
    res.status(502).json({ status: "error", message });
  }
});

router.post("/api/paymish/checkout/dva", async (req, res) => {
  try {
    const { email, amount, currency, reference, metadata } = req.body ?? {};
    const result = await paymish.initializeCheckout.initializeDva(
      { email, amount, currency, reference, metadata },
      { headers: authHeaders },
    );
    res.status(200).json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to initialize DVA";
    res.status(502).json({ status: "error", message });
  }
});

router.get("/api/paymish/transactions/:reference/verify", async (req, res) => {
  try {
    const result = await paymish.transactions.verifyTransaction(
      req.params.reference,
      { headers: authHeaders },
    );
    res.status(200).json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to verify transaction";
    res.status(502).json({ status: "error", message });
  }
});

router.get("/api/paymish/banks", async (req, res) => {
  try {
    const isLive =
      typeof req.query.isLive === "string" ? req.query.isLive : undefined;
    const result = await paymish.transaction.getBankList(
      isLive !== undefined ? { isLive } : {},
      { headers: authHeaders },
    );
    res.status(200).json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch banks";
    res.status(502).json({ status: "error", message });
  }
});

export default router;
```

## API Reference

### Provider & Context

- **`PaymishProvider({ config, children })`** — Validates a non-empty `publicKey` (trimmed), defaults `environment` to `"test"`, creates an internal `HttpClient` (`baseUrl` defaults to `"https://api.paymish.com"`, `timeout` `10000`, `maxRetries` `3`, `retryDelayMs` `500`), and provides context via React 19 `<PaymishContext value={value}>`.
- **`usePaymish()`** — Returns `{ publicKey, environment, defaultCurrency, clientOptions, client }`. Throws if called outside `PaymishProvider`.

### Hooks

- **`useCheckout(options?)`**
  - Proxy handlers: `onInitializeRequest`, `onInitializeDvaRequest` (throw `PaymishError` with code `MISSING_PROXY_HANDLER` if omitted when called).
  - Validates `email` and non-null/undefined `amount` (`INVALID_PAYLOAD`). Applies `defaultCurrency` when `payload.currency` is `undefined`.
  - Returns: `status`, `isLoading`, `error`, `checkoutData`, `initializeCheckout(payload, options?)`, `initializeDva(payload, options?)`, `reset()`.
- **`useVerifyTransaction(options?)`**
  - Proxy handler: `onVerifyRequest` (`MISSING_PROXY_HANDLER` if omitted; `INVALID_REFERENCE` for blank references).
  - Polling options: `pollIntervalMs` (default `0`, disabled), `maxPolls`, `terminalStatuses` (defaults to `success`, `successful`, `completed`, `failed`, `cancelled`, `reversed`, `expired`, case-insensitive).
  - Returns: `status`, `isLoading`, `isPolling`, `error`, `transaction`, `verify(reference, options?)`, `stopPolling()`, `reset()`.
- **`useBanks(options?)`**
  - Proxy handler: `onFetchBanksRequest` (`MISSING_PROXY_HANDLER` if omitted when `refresh()` runs).
  - Options: `autoFetch` (default `true` when `onFetchBanksRequest` is provided), `requestOptions`, `onSuccess`, `onError`.
  - Returns: `status`, `isLoading`, `error`, `banks`, `refresh(options?)`.

### Components

- **`CheckoutButton`** — Extends `CheckoutButtonProps` with `onInitializeRequest`, `onInitializeDvaRequest`, and `loadingLabel` (default `"Processing..."`). Supports `mode="redirect" | "dva"` and sets `disabled` and `aria-busy` while loading.
- **`DvaDetails`** — Renders `bank_name`, `account_name`, copyable `account_number` and `reference` (with 2-second `"Copied"` state), formatted `amount` (using `data.currency` or `defaultCurrency`), and an optional verification trigger (`onVerifyClick`).
- **Planned / Unimplemented Types:** `CheckoutFormProps`, `CheckoutFormValues`, and `CheckoutFormErrors` are exported from `src/types.ts` / `src/index.ts`, while a `<CheckoutForm />` component is not yet implemented in `0.1.0`.

### Errors & Types

- **`PaymishError`** & **`isPaymishError(error)`** — Structured error with `statusCode`, `code`, `requestId`, sanitized `errors` / `requestData`, and `toJSON()`.
- **Core & SDK Types:** `ApiResponse`, `BankItem`, `CheckoutAmount`, `EntityId`, `InitializedCheckoutData`, `InitializeDvaPayload`, `InitializeTransactionPayload`, `TransactionStatus`, `TransactionVerificationRecord`, `AsyncStatus`, `CheckoutCallbacks`, `CheckoutButtonProps`, `DvaDetailsProps`, `PaymishContextValue`, `PaymishEnvironment`, `PaymishProviderConfig`, `PaymishProviderProps`, `UseBanksReturn`, `UseCheckoutOptions`, `UseCheckoutReturn`, `UseVerifyTransactionOptions`, `UseVerifyTransactionReturn`.

## License

This project is licensed under the [ISC](https://www.isc.org/) License.

```

```

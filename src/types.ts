import type { ReactNode } from "react";

import type { HttpClientOptions, RequestOptions } from "./core/client.js";
import type {
  ApiResponse,
  BankItem,
  CheckoutAmount,
  InitializedCheckoutData,
  InitializeDvaPayload,
  InitializeTransactionPayload,
  TransactionStatus,
  TransactionVerificationRecord,
} from "./core/types.js";
import type { PaymishError } from "./core/errors.js";

export type PaymishEnvironment = "test" | "live";

export interface PaymishProviderConfig extends HttpClientOptions {
  /** Public (client-safe) API key. Never pass a secret key in browser code */
  publicKey: string;
  environment?: PaymishEnvironment;
  defaultCurrency?: string;
}

export interface PaymishProviderProps {
  config: PaymishProviderConfig;
  children: ReactNode;
}

export interface PaymishContextValue {
  publicKey: string;
  environment: PaymishEnvironment;
  defaultCurrency?: string;
  clientOptions: HttpClientOptions;
}

export type AsyncStatus = "idle" | "loading" | "success" | "error";

export interface FieldValidationState {
  touched: boolean;
  dirty: boolean;
  error?: string;
}

export interface CheckoutFormValues {
  email: string;
  amount: CheckoutAmount;
  currency?: string;
  reference?: string;
  metadata?: Record<string, unknown>;
}

export type CheckoutFormErrors = Partial<
  Record<keyof CheckoutFormValues, string>
>;

export interface CheckoutCallbacks {
  onInitialized?: (
    data: InitializedCheckoutData,
    response: ApiResponse<InitializedCheckoutData>,
  ) => void;
  onSuccess?: (transaction: TransactionVerificationRecord) => void;
  onClose?: () => void;
  onError?: (error: PaymishError) => void;
}

export interface UseCheckoutOptions extends CheckoutCallbacks {
  mode?: "redirect" | "dva" | "inline";
  requestOptions?: RequestOptions;
}

export interface UseCheckoutReturn {
  status: AsyncStatus;
  isLoading: boolean;
  error: PaymishError | null;
  checkoutData: InitializedCheckoutData | null;
  initializeCheckout: (
    payload: InitializeTransactionPayload,
    options?: RequestOptions,
  ) => Promise<InitializedCheckoutData | null>;
  initializeDva: (
    payload: InitializeDvaPayload,
    options?: RequestOptions,
  ) => Promise<InitializedCheckoutData | null>;
  reset: () => void;
}

export interface UseVerifyTransactionOptions {
  /** Poll interval in ms while status is pending; omit or 0 to disable polling */
  pollIntervalMs?: number;
  maxPolls?: number;
  terminalStatuses?: TransactionStatus[];
  requestOptions?: RequestOptions;
  onStatusChange?: (
    status: TransactionStatus,
    record: TransactionVerificationRecord,
  ) => void;
  onError?: (error: PaymishError) => void;
}

export interface UseVerifyTransactionReturn {
  status: AsyncStatus;
  isLoading: boolean;
  isPolling: boolean;
  error: PaymishError | null;
  transaction: TransactionVerificationRecord | null;
  verify: (
    reference: string,
    options?: RequestOptions,
  ) => Promise<TransactionVerificationRecord | null>;
  stopPolling: () => void;
  reset: () => void;
}

export interface UseBanksReturn {
  status: AsyncStatus;
  isLoading: boolean;
  error: PaymishError | null;
  banks: BankItem[];
  refresh: (options?: RequestOptions) => Promise<BankItem[]>;
}

export interface CheckoutButtonProps extends CheckoutCallbacks {
  payload: InitializeTransactionPayload;
  mode?: "redirect" | "dva";
  requestOptions?: RequestOptions;
  label?: string;
  disabled?: boolean;
  className?: string;
  children?: ReactNode;
}

export interface CheckoutFormProps extends CheckoutCallbacks {
  initialValues?: Partial<CheckoutFormValues>;
  currencies?: string[];
  showBankSelector?: boolean;
  submitLabel?: string;
  className?: string;
  onSubmit?: (values: CheckoutFormValues) => void | Promise<void>;
}

export interface DvaDetailsProps {
  data: InitializedCheckoutData;
  onCopyReference?: (reference: string) => void;
  onCopyAccountNumber?: (accountNumber: string) => void;
  onVerifyClick?: (reference: string) => void;
  className?: string;
}

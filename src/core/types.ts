export type EntityId = number | string;
export type CheckoutAmount = string | number;
export type QueryParamValue = string | number | boolean | undefined | null;

/**
 * Standard Paymish API response envelope, aligned with HttpClient's ApiResponsePayload.
 */
export interface ApiResponse<T = unknown> {
  status: "success" | "error" | (string & {});
  message?: string;
  data?: T;
  errors?: unknown;
  requestId?: string;
  request_id?: string;
  [key: string]: unknown;
}

export interface InitializeTransactionPayload {
  email: string;
  amount: CheckoutAmount;
  /** The code of the webhook to tell about this payment, or "all". Leave it out to tell only the default one. */
  webhook?: string;
  [key: string]: unknown;
}

export interface InitializeDvaPayload {
  email: string;
  amount: CheckoutAmount;
  reference?: string;
  /** The code of the webhook to tell about this payment, or "all". Leave it out to tell only the default one. */
  webhook?: string;
  [key: string]: unknown;
}

export interface InitializedCheckoutData {
  authorization_url?: string;
  access_code?: string;
  reference?: string;
  account_number?: string;
  account_name?: string;
  bank_name?: string;
  amount?: CheckoutAmount;
  [key: string]: unknown;
}

export type TransactionStatus =
  "success" | "failed" | "pending" | "abandoned" | "reversed" | (string & {});

export interface TransactionVerificationRecord {
  id?: EntityId;
  reference?: string;
  transactionReference?: string;
  businessId?: EntityId;
  amount?: number;
  status?: TransactionStatus;
  channel?: string;
  [key: string]: unknown;
}

export interface BankItem {
  name?: string;
  code?: string;
  slug?: string;
  active?: boolean;
  country?: string;
  currency?: string;
  [key: string]: unknown;
}

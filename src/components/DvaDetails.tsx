import { useCallback, useEffect, useRef, useState } from "react";
import type { DvaDetailsProps } from "../types.js";
import { usePaymish } from "./PaymishProvider.js";

function formatAmount(
  amount: number | string | undefined,
  currency: string | undefined,
): string | null {
  if (amount === undefined || amount === null || amount === "") {
    return null;
  }

  const numericAmount =
    typeof amount === "number" ? amount : Number(String(amount).trim());

  if (Number.isNaN(numericAmount)) {
    return currency ? `${currency} ${String(amount)}` : String(amount);
  }

  if (currency) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency,
      }).format(numericAmount);
    } catch {
      return `${currency} ${numericAmount.toLocaleString()}`;
    }
  }

  return numericAmount.toLocaleString();
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below if clipboard permission is blocked
    }
  }

  if (typeof document === "undefined") {
    return false;
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy"); // fallback for older browsers
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export function DvaDetails({
  data,
  onCopyReference,
  onCopyAccountNumber,
  onVerifyClick,
  className,
}: DvaDetailsProps) {
  const { defaultCurrency } = usePaymish();
  const [copiedField, setCopiedField] = useState<
    "accountNumber" | "reference" | null
  >(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const markCopied = useCallback((field: "accountNumber" | "reference") => {
    setCopiedField(field);
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = setTimeout(() => {
      setCopiedField((current) => (current === field ? null : current));
    }, 2000);
  }, []);

  const accountNumber =
    typeof data.account_number === "string"
      ? data.account_number
      : data.account_number !== undefined && data.account_number !== null
        ? String(data.account_number)
        : undefined;

  const accountName =
    typeof data.account_name === "string" ? data.account_name : undefined;

  const bankName =
    typeof data.bank_name === "string" ? data.bank_name : undefined;

  const reference =
    typeof data.reference === "string" ? data.reference : undefined;

  const formattedAmount = formatAmount(
    data.amount as number | string | undefined,
    (data as { currency?: string }).currency ?? defaultCurrency,
  );

  const handleCopyAccountNumber = useCallback(async () => {
    if (!accountNumber) return;
    const ok = await copyToClipboard(accountNumber);
    if (ok) {
      markCopied("accountNumber");
    }
    onCopyAccountNumber?.(accountNumber);
  }, [accountNumber, markCopied, onCopyAccountNumber]);

  const handleCopyReference = useCallback(async () => {
    if (!reference) return;
    const ok = await copyToClipboard(reference);
    if (ok) {
      markCopied("reference");
    }
    onCopyReference?.(reference);
  }, [markCopied, onCopyReference, reference]);

  const handleVerifyClick = useCallback(() => {
    if (!reference) return;
    onVerifyClick?.(reference);
  }, [onVerifyClick, reference]);

  const rootClassName = className
    ? `paymish-dva-details ${className}`
    : "paymish-dva-details";

  return (
    <section
      className={rootClassName}
      aria-label="Dynamic virtual account transfer details"
    >
      <header className="paymish-dva-details__header">
        <h3 className="paymish-dva-details__title">Bank Transfer Details</h3>
        {formattedAmount && (
          <p className="paymish-dva-details__amount">{formattedAmount}</p>
        )}
      </header>

      <dl className="paymish-dva-details__list">
        {bankName && (
          <div className="paymish-dva-details__row">
            <dt className="paymish-dva-details__label">Bank</dt>
            <dd className="paymish-dva-details__value">{bankName}</dd>
          </div>
        )}

        {accountName && (
          <div className="paymish-dva-details__row">
            <dt className="paymish-dva-details__label">Account Name</dt>
            <dd className="paymish-dva-details__value">{accountName}</dd>
          </div>
        )}

        {accountNumber && (
          <div className="paymish-dva-details__row">
            <dt className="paymish-dva-details__label">Account Number</dt>
            <dd className="paymish-dva-details__value paymish-dva-details__value--copyable">
              <span>{accountNumber}</span>
              <button
                type="button"
                className="paymish-dva-details__copy-button"
                onClick={handleCopyAccountNumber}
              >
                {copiedField === "accountNumber" ? "Copied" : "Copy"}
              </button>
            </dd>
          </div>
        )}

        {reference && (
          <div className="paymish-dva-details__row">
            <dt className="paymish-dva-details__label">Reference</dt>
            <dd className="paymish-dva-details__value paymish-dva-details__value--copyable">
              <span>{reference}</span>
              <button
                type="button"
                className="paymish-dva-details__copy-button"
                onClick={handleCopyReference}
              >
                {copiedField === "reference" ? "Copied" : "Copy"}
              </button>
            </dd>
          </div>
        )}
      </dl>

      {reference && onVerifyClick && (
        <div className="paymish-dva-details__actions">
          <button
            type="button"
            className="paymish-dva-details__verify-button"
            onClick={handleVerifyClick}
          >
            I have made this transfer
          </button>
        </div>
      )}
    </section>
  );
}

export default DvaDetails;

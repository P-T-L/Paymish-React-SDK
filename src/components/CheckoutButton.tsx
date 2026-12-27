// src/components/CheckoutButton.tsx
import { useCallback } from "react";
import {
  useCheckout,
  type UseCheckoutProxyOptions,
} from "../hooks/useCheckout.js";
import type { InitializeDvaPayload } from "../core/types.js";
import type { CheckoutButtonProps } from "../types.js";

export interface CheckoutButtonProxyProps
  extends
    CheckoutButtonProps,
    Pick<
      UseCheckoutProxyOptions,
      "onInitializeRequest" | "onInitializeDvaRequest"
    > {
  /** Text displayed on the button while initializing checkout. Defaults to `"Processing..."`. */
  loadingLabel?: string;
}

export function CheckoutButton({
  payload,
  mode = "redirect",
  requestOptions,
  label = "Pay now",
  loadingLabel = "Processing...",
  disabled = false,
  className,
  children,
  onInitializeRequest,
  onInitializeDvaRequest,
  onInitialized,
  onSuccess,
  onClose,
  onError,
}: CheckoutButtonProxyProps) {
  const { initializeCheckout, initializeDva, isLoading } = useCheckout({
    mode,
    requestOptions,
    onInitializeRequest,
    onInitializeDvaRequest,
    onInitialized,
    onSuccess,
    onClose,
    onError,
  });

  const handleClick = useCallback(() => {
    if (disabled || isLoading) {
      return;
    }

    if (mode === "dva") {
      void initializeDva(payload as InitializeDvaPayload, requestOptions);
      return;
    }

    void initializeCheckout(payload, requestOptions);
  }, [
    disabled,
    initializeCheckout,
    initializeDva,
    isLoading,
    mode,
    payload,
    requestOptions,
  ]);

  const buttonClassName = className
    ? `paymish-checkout-button ${className}`
    : "paymish-checkout-button";

  return (
    <button
      type="button"
      className={buttonClassName}
      onClick={handleClick}
      disabled={disabled || isLoading}
      aria-busy={isLoading}
    >
      {isLoading ? loadingLabel : (children ?? label)}
    </button>
  );
}

export default CheckoutButton;

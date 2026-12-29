import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DvaDetails } from "../components/DvaDetails.js";
import { PaymishProvider, usePaymish } from "../components/PaymishProvider.js";
import { useBanks } from "../hooks/useBanks.js";
import { useCheckout } from "../hooks/useCheckout.js";
import { useVerifyTransaction } from "../hooks/useVerifyTransaction.js";

afterEach(() => {
  vi.useRealTimers();
});

function renderWithProvider(
  ui: React.ReactNode,
  config = {
    publicKey: "pk_test_12345",
    environment: "test" as const,
    defaultCurrency: "NGN",
  }
) {
  return render(<PaymishProvider config={config}>{ui}</PaymishProvider>);
}

describe("paymish-react smoke tests", () => {
  describe("PaymishProvider & usePaymish", () => {
    it("throws when usePaymish is called outside PaymishProvider", () => {
      function Consumer() {
        usePaymish();
        return null;
      }

      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(() => render(<Consumer />)).toThrow(
        "usePaymish must be used within a PaymishProvider."
      );
      consoleError.mockRestore();
    });

    it("rejects an empty or whitespace publicKey", () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(() =>
        render(
          <PaymishProvider config={{ publicKey: "   ", environment: "test" }}>
            <div>child</div>
          </PaymishProvider>
        )
      ).toThrow("PaymishProvider requires a non-empty publicKey.");
      consoleError.mockRestore();
    });

    it("normalizes publicKey and exposes provider config via usePaymish", () => {
      function Consumer() {
        const ctx = usePaymish();
        return (
          <div>
            <span data-testid="key">{ctx.publicKey}</span>
            <span data-testid="env">{ctx.environment}</span>
            <span data-testid="currency">{ctx.defaultCurrency}</span>
          </div>
        );
      }

      renderWithProvider(<Consumer />, {
        publicKey: "  pk_test_trimmed  ",
        environment: "test",
        defaultCurrency: "NGN",
      });

      expect(screen.getByTestId("key").textContent).toBe("pk_test_trimmed");
      expect(screen.getByTestId("env").textContent).toBe("test");
      expect(screen.getByTestId("currency").textContent).toBe("NGN");
    });
  });

  describe("useCheckout", () => {
    it("sets MISSING_PROXY_HANDLER error state when onInitializeRequest is omitted", async () => {
      const onError = vi.fn();

      function CheckoutProbe() {
        const checkout = useCheckout({ onError });
        return (
          <div>
            <button
              type="button"
              onClick={() =>
                void checkout.initializeCheckout({ email: "buyer@example.com", amount: 5000 })
              }
            >
              Init
            </button>
            <span data-testid="status">{checkout.status}</span>
            <span data-testid="error-code">{checkout.error?.code ?? ""}</span>
          </div>
        );
      }

      renderWithProvider(<CheckoutProbe />);
      fireEvent.click(screen.getByRole("button", { name: "Init" }));

      await waitFor(() => {
        expect(screen.getByTestId("status").textContent).toBe("error");
        expect(screen.getByTestId("error-code").textContent).toBe("MISSING_PROXY_HANDLER");
        expect(onError).toHaveBeenCalledTimes(1);
      });
    });

    it("delegates initialization to proxy handler and applies defaultCurrency", async () => {
      const onInitializeRequest = vi.fn(async (payload) => ({
        status: "success",
        message: "Initialized",
        data: {
          reference: "ref_001",
          authorization_url: "https://checkout.paymish.test/ref_001",
          currency: payload.currency,
        },
      }));

      function CheckoutProbe() {
        const checkout = useCheckout({ onInitializeRequest });
        return (
          <div>
            <button
              type="button"
              onClick={() =>
                void checkout.initializeCheckout({ email: "buyer@example.com", amount: 2500 })
              }
            >
              Pay
            </button>
            <span data-testid="ref">{checkout.checkoutData?.reference ?? ""}</span>
          </div>
        );
      }

      renderWithProvider(<CheckoutProbe />);
      fireEvent.click(screen.getByRole("button", { name: "Pay" }));

      await waitFor(() => {
        expect(onInitializeRequest).toHaveBeenCalledTimes(1);
        expect(onInitializeRequest).toHaveBeenCalledWith(
          expect.objectContaining({
            email: "buyer@example.com",
            amount: 2500,
            currency: "NGN",
          }),
          undefined
        );
        expect(screen.getByTestId("ref").textContent).toBe("ref_001");
      });
    });
  });

  describe("useBanks", () => {
    it("auto-fetches banks on mount and supports manual refresh", async () => {
      const onFetchBanksRequest = vi.fn(async () => ({
        status: "success",
        message: "OK",
        data: [{ code: "058", name: "GTBank" }],
      }));

      function BanksProbe() {
        const { banks, status, refresh } = useBanks({ onFetchBanksRequest });
        return (
          <div>
            <span data-testid="status">{status}</span>
            <span data-testid="count">{banks.length}</span>
            <button type="button" onClick={() => void refresh()}>
              Refresh
            </button>
          </div>
        );
      }

      renderWithProvider(<BanksProbe />);

      await waitFor(() => {
        expect(screen.getByTestId("status").textContent).toBe("success");
        expect(screen.getByTestId("count").textContent).toBe("1");
      });

      fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
      await waitFor(() => {
        expect(onFetchBanksRequest).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe("useVerifyTransaction", () => {
    it("verifies a transaction and stops polling on terminal status", async () => {
      const onVerifyRequest = vi.fn(async (reference: string) => ({
        status: "success",
        message: "Verified",
        data: {
          reference,
          status: "success",
          amount: 5000,
          currency: "NGN",
        },
      }));

      function VerifyProbe() {
        const { transaction, isPolling, verify } = useVerifyTransaction({
          pollIntervalMs: 2000,
          maxPolls: 3,
          onVerifyRequest,
        });

        return (
          <div>
            <button type="button" onClick={() => void verify("tx_100")}>
              Verify
            </button>
            <span data-testid="tx-status">{transaction?.status ?? "none"}</span>
            <span data-testid="polling">{String(isPolling)}</span>
          </div>
        );
      }

      renderWithProvider(<VerifyProbe />);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Verify" }));
      });

      await waitFor(() => {
        expect(onVerifyRequest).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId("tx-status").textContent).toBe("success");
        expect(screen.getByTestId("polling").textContent).toBe("false");
      });
    });
  });

  describe("DvaDetails", () => {
    it("renders DVA fields, copies account number, and triggers verification callback", async () => {
      const writeText = vi.fn(async () => undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });

      const onCopyAccountNumber = vi.fn();
      const onVerifyClick = vi.fn();

      renderWithProvider(
        <DvaDetails
          data={{
            reference: "dva_ref_1",
            account_number: "0123456789",
            account_name: "Paymish Test Account",
            bank_name: "Wema Bank",
            amount: 10000,
            currency: "NGN",
          }}
          onCopyAccountNumber={onCopyAccountNumber}
          onVerifyClick={onVerifyClick}
        />
      );

      expect(screen.getByText("0123456789")).toBeTruthy();
      expect(screen.getByText("Wema Bank")).toBeTruthy();
      expect(screen.getByText("Paymish Test Account")).toBeTruthy();

      const copyButtons = screen.getAllByRole("button", { name: "Copy" });
      const copyAccountBtn = copyButtons[0];
      expect(copyAccountBtn).toBeDefined();
      if (!copyAccountBtn) {
        throw new Error("Expected account number Copy button");
      }

      await act(async () => {
        fireEvent.click(copyAccountBtn);
      });

      await waitFor(() => {
        expect(writeText).toHaveBeenCalledWith("0123456789");
        expect(onCopyAccountNumber).toHaveBeenCalledWith("0123456789");
        expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
      });

      fireEvent.click(screen.getByRole("button", { name: "I have made this transfer" }));
      expect(onVerifyClick).toHaveBeenCalledWith("dva_ref_1");
    });
  });
});

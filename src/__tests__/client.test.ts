import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpClient } from "../core/client.js";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("HttpClient retries", () => {
  const fetchMock = vi.fn();
  const client = new HttpClient({ maxRetries: 2, retryDelayMs: 1 });

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(["POST", "PUT", "PATCH", "DELETE"])("never sends a %s again after a 5xx", async (m) => {
    fetchMock.mockImplementation(async () => json(500, { error: "Server error" }));
    await expect(client.request(m, "/x", { amount: 1 })).rejects.toMatchObject({
      statusCode: 500,
      message: "Server error",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never sends a POST again after a dropped connection", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(client.request("POST", "/x", {})).rejects.toMatchObject({ code: "NETWORK_ERROR" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a GET", async () => {
    fetchMock
      .mockImplementationOnce(async () => json(503, {}))
      .mockImplementationOnce(async () => json(200, { status: "success" }));
    await expect(client.request("GET", "/x")).resolves.toEqual({ status: "success" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

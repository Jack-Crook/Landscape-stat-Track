import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractReceipt } from "@/lib/receipts/extract";
import { mockExtraction } from "@/lib/receipts/mock";

/** Answers the SDK's request with a canned API response, so no key or network is needed. */
function apiReplies(stop_reason: string, text: string | null) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content: text === null ? [] : [{ type: "text", text }],
        stop_reason,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      })
    )
  );
}

const scan = () => extractReceipt({ data: Buffer.from("x"), mimeType: "image/jpeg", filename: "r.jpg" });

describe("extractReceipt", () => {
  beforeEach(() => {
    vi.stubEnv("RECEIPT_SCANNER", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("returns the parsed receipt", async () => {
    const receipt = mockExtraction("");
    apiReplies("end_turn", JSON.stringify(receipt));
    expect(await scan()).toEqual(receipt);
  });

  it("says the receipt is too long when the reply is cut off", async () => {
    apiReplies("max_tokens", '{"is_receipt": true, "line_items": [{"descr');
    await expect(scan()).rejects.toMatchObject({ message: expect.stringContaining("too long to scan"), retryable: false });
  });

  it("handles a refusal that stops partway through the JSON", async () => {
    apiReplies("refusal", '{"is_receipt": tr');
    await expect(scan()).rejects.toMatchObject({ message: expect.stringContaining("couldn't process this file") });
  });

  it.each([
    ["broken JSON", '{"is_receipt": tr'],
    ["the wrong shape", '{"is_receipt": true}'],
    ["no text", null],
  ])("asks to try again on %s", async (_name, text) => {
    apiReplies("end_turn", text);
    await expect(scan()).rejects.toMatchObject({ message: expect.stringContaining("incomplete"), retryable: true });
  });
});

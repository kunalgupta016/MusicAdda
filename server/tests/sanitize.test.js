import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  sanitizeString,
  sanitizeText,
  validateRoomId,
  validateClientId,
  validateName,
  validateText,
  validateUrl,
  validateItemId,
  validateEmoji,
  validateTimestamp,
  rejectOperators,
} from "../src/utils/sanitize.js";

describe("sanitize utilities", () => {
  describe("validateRoomId", () => {
    it("accepts 6-10 lowercase alphanumeric chars and normalizes case/whitespace", () => {
      assert.equal(validateRoomId("abcd2345"), "abcd2345");
      assert.equal(validateRoomId("  AbCd12 "), "abcd12");
      assert.equal(validateRoomId("1234567890"), "1234567890");
    });

    it("rejects invalid lengths, symbols, non-strings, and NoSQL operators", () => {
      assert.equal(validateRoomId("abc12"), null);
      assert.equal(validateRoomId("abcdefghijk"), null);
      assert.equal(validateRoomId("abcd-123"), null);
      assert.equal(validateRoomId(123456), null);
      assert.equal(validateRoomId({ $ne: "" }), null);
    });
  });

  describe("validateClientId", () => {
    it("accepts valid UUID v4 strings", () => {
      const uuid = "550e8400-e29b-41d4-a716-446655440000";
      assert.equal(validateClientId(uuid), uuid);
    });

    it("rejects non-UUIDs, non-v4 UUIDs, non-strings, and operators", () => {
      assert.equal(validateClientId("not-a-uuid"), null);
      assert.equal(validateClientId("550e8400-e29b-11d4-a716-446655440000"), null); // v1
      assert.equal(validateClientId(null), null);
      assert.equal(validateClientId({ $gt: "" }), null);
    });
  });

  describe("sanitizeString & sanitizeText", () => {
    it("sanitizeString escapes HTML, strips control chars, trims, and enforces maxLength", () => {
      assert.equal(sanitizeString("  <script>alert(1)</script>  "), "&lt;script&gt;alert(1)&lt;&#x2F;script&gt;");
      assert.equal(sanitizeString("hello\u200B\u202Eworld"), "helloworld");
      assert.equal(sanitizeString("abcdefghij", 5), "abcde");
      assert.equal(sanitizeString("   "), null);
      assert.equal(sanitizeString(123), null);
    });

    it("sanitizeText strips HTML tags without entity-encoding quotes/ampersands", () => {
      assert.equal(sanitizeText("<b>Hello</b> & 'world'"), "Hello & 'world'");
      assert.equal(sanitizeText("hi\u200Bthere"), "hithere");
      assert.equal(sanitizeText("123456", 4), "1234");
      assert.equal(sanitizeText("<div></div>"), null);
      assert.equal(sanitizeText({}), null);
    });
  });

  describe("field validators", () => {
    it("validateName enforces 1-30 chars and rejects operators", () => {
      assert.equal(validateName("  Alice  "), "Alice");
      assert.equal(validateName("A".repeat(40)).length, 30);
      assert.equal(validateName(""), null);
      assert.equal(validateName({ $ne: "x" }), null);
    });

    it("validateText enforces 1-500 chars and rejects operators", () => {
      assert.equal(validateText("Hello!"), "Hello!");
      assert.equal(validateText("x".repeat(600)).length, 500);
      assert.equal(validateText({ $regex: ".*" }), null);
    });

    it("validateUrl accepts http/https URLs and rejects invalid or oversized URLs", () => {
      assert.equal(validateUrl("https://youtube.com/watch?v=dQw4w9WgXcQ"), "https://youtube.com/watch?v=dQw4w9WgXcQ");
      assert.equal(validateUrl("not a url"), null);
      assert.equal(validateUrl(`https://example.com/${"a".repeat(2050)}`), null);
      assert.equal(validateUrl({ $ne: "" }), null);
    });

    it("validateItemId accepts nanoid-like strings up to 20 chars", () => {
      assert.equal(validateItemId("abc_123-XY"), "abc_123-XY");
      assert.equal(validateItemId(""), null);
      assert.equal(validateItemId("a".repeat(21)), null);
      assert.equal(validateItemId("bad id!"), null);
    });

    it("validateEmoji accepts emoji and rejects plain text", () => {
      assert.equal(validateEmoji("🔥"), "🔥");
      assert.equal(validateEmoji("hello"), null);
      assert.equal(validateEmoji(123), null);
    });

    it("validateTimestamp accepts finite non-negative numbers", () => {
      assert.equal(validateTimestamp(0), 0);
      assert.equal(validateTimestamp(42.5), 42.5);
      assert.equal(validateTimestamp(-1), null);
      assert.equal(validateTimestamp(Number.NaN), null);
      assert.equal(validateTimestamp("10"), null);
    });

    it("rejectOperators detects $ keys in objects", () => {
      assert.equal(rejectOperators({ name: "Alice" }), true);
      assert.equal(rejectOperators({ $where: "1==1" }), false);
      assert.equal(rejectOperators("plain"), true);
    });
  });
});

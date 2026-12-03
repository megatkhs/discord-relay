import { describe, expect, it } from "vitest";
import { chunkMessage } from "./message-chunker.js";

describe("chunkMessage", () => {
  it("returns empty array for empty content", () => {
    expect(chunkMessage("")).toEqual([]);
  });

  it("returns single chunk when within maxLength", () => {
    expect(chunkMessage("hello world", 20)).toEqual(["hello world"]);
  });

  it("prefers splitting on newline boundaries", () => {
    const text = "line1\nline2\nline3";
    expect(chunkMessage(text, 11)).toEqual(["line1\nline2", "line3"]);
  });

  it("falls back to splitting on spaces when no newline fits", () => {
    const text = "alpha beta gamma";
    expect(chunkMessage(text, 10)).toEqual(["alpha beta", "gamma"]);
  });

  it("hard-splits unbroken strings exceeding maxLength", () => {
    const text = "abcdefghij";
    expect(chunkMessage(text, 4)).toEqual(["abcd", "efgh", "ij"]);
  });
});

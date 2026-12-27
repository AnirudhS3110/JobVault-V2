import { describe, expect, it } from "vitest";
import { readUrl, SIGN_IN_URL } from "./site";

describe("readUrl", () => {
  it("keeps the origin only", () => {
    expect(readUrl("X", "https://jobs.example.com/", "", true)).toBe("https://jobs.example.com");
  });
  it("falls back in development and stops a live build", () => {
    expect(readUrl("X", undefined, "http://localhost:1", false)).toBe("http://localhost:1");
    expect(() => readUrl("X", undefined, "http://localhost:1", true)).toThrow(/X is not set/);
  });
  it("refuses http on a live site", () => {
    expect(() => readUrl("X", "http://jobs.example.com", "", true)).toThrow(/https/);
  });
});

it("signs in with Google directly, not through the app's login page", () => {
  expect(SIGN_IN_URL).toBe("http://localhost:5173/api/auth/google");
});

import { describe, expect, it } from "vitest";
import {
  validateEmail,
  validatePassword,
  validateUsername,
  validatePasswordMatch,
  validateOptionalDate,
  hasErrors,
} from "@/utils/validation";

describe("validation rules", () => {
  it("email: accepts valid, rejects malformed", () => {
    expect(validateEmail("user@example.com")).toBeUndefined();
    expect(validateEmail("nope")).toBeTruthy();
    expect(validateEmail("")).toBeTruthy();
  });

  it("password: minimum length enforced", () => {
    expect(validatePassword("abc")).toBeTruthy();
    expect(validatePassword("longenough1")).toBeUndefined();
  });

  it("password match: equality required", () => {
    expect(validatePasswordMatch("same12345", "same12345")).toBeUndefined();
    expect(validatePasswordMatch("same12345", "other12345")).toBeTruthy();
  });

  it("username: 3-50 chars, allowed characters only", () => {
    expect(validateUsername("octo_cat-9")).toBeUndefined();
    expect(validateUsername("ab")).toBeTruthy();
    expect(validateUsername("bad name!")).toBeTruthy();
  });

  it("optional date: empty passes, malformed format fails", () => {
    expect(validateOptionalDate("")).toBeUndefined();
    expect(validateOptionalDate("30/02/2026")).toBeTruthy();
    expect(validateOptionalDate("2026-03-01")).toBeUndefined();
  });

  it("hasErrors only counts defined messages", () => {
    expect(hasErrors({ a: undefined, b: undefined })).toBe(false);
    expect(hasErrors({ a: "bad" })).toBe(true);
  });
});

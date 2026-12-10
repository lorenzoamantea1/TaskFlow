import { describe, expect, it } from "vitest";
import {
  validateEmail,
  validatePassword,
  validateUsername,
  validatePasswordMatch,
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
});

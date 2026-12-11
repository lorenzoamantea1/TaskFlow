import { describe, expect, it } from "vitest";
import { ApiError } from "@/services/api";
import { isMissingOrForbidden, resourceErrorMessage } from "@/utils/errors";

describe("isMissingOrForbidden", () => {
  it("treats 404 and 403 as the same access-neutral state", () => {
    expect(isMissingOrForbidden(new ApiError(404, { detail: "nope" }))).toBe(true);
    expect(isMissingOrForbidden(new ApiError(403, { detail: "nope" }))).toBe(true);
  });

  it("is false for other statuses and non-ApiError values", () => {
    expect(isMissingOrForbidden(new ApiError(500, "boom"))).toBe(false);
    expect(isMissingOrForbidden(new Error("network"))).toBe(false);
    expect(isMissingOrForbidden(undefined)).toBe(false);
  });
});

describe("resourceErrorMessage", () => {
  it("uses the access-neutral line for missing/forbidden resources", () => {
    expect(resourceErrorMessage(new ApiError(404, {}), "team")).toBe(
      "This team does not exist or you do not have access.",
    );
  });

  it("passes the API message through for other failures", () => {
    expect(resourceErrorMessage(new ApiError(500, "boom"), "team")).toBe(
      "boom",
    );
  });

  it("returns undefined for non-ApiError failures so ErrorState keeps its copy", () => {
    expect(resourceErrorMessage(new TypeError("Failed to fetch"), "task")).toBeUndefined();
  });
});
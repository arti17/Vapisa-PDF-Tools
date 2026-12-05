import { describe, expect, it } from "vitest";
import { fileProblemOf, FileProblemError, problemFromPdfjsError } from "./errors";

/** An error shaped like the ones pdf.js passes over from its worker. */
function pdfjsError(name: string): Error {
  const error = new Error("from pdf.js");
  error.name = name;
  return error;
}

describe("problemFromPdfjsError", () => {
  it("recognizes pdf.js errors by name", () => {
    expect(problemFromPdfjsError(pdfjsError("PasswordException"))).toBe("password");
    expect(problemFromPdfjsError(pdfjsError("InvalidPDFException"))).toBe("damaged");
  });

  it("treats anything else as a general failure", () => {
    expect(problemFromPdfjsError(pdfjsError("UnknownErrorException"))).toBe("failed");
    expect(problemFromPdfjsError("just a string")).toBe("failed");
    expect(problemFromPdfjsError(undefined)).toBe("failed");
  });
});

describe("FileProblemError", () => {
  it("carries the problem and the original error", () => {
    const cause = new Error("disk error");
    const error = new FileProblemError("unreadable", cause);

    expect(error).toBeInstanceOf(Error);
    expect(error.problem).toBe("unreadable");
    expect(error.cause).toBe(cause);
  });
});

describe("fileProblemOf", () => {
  it("returns the problem of a FileProblemError and 'failed' for other errors", () => {
    expect(fileProblemOf(new FileProblemError("protected"))).toBe("protected");
    expect(fileProblemOf(new Error("boom"))).toBe("failed");
    expect(fileProblemOf("Access is denied")).toBe("failed");
  });
});

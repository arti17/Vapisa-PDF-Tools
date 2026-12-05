/** Why a file could not be opened or added. Each value has a message in en.json. */
export type FileProblem =
  /** A password is needed to open the PDF. */
  | "password"
  /** The PDF opens without a password but is encrypted against changes. */
  | "protected"
  /** Not a PDF, or a broken one. */
  | "damaged"
  /** Not a readable JPG or PNG. */
  | "damagedImage"
  /** The file could not be read from disk. */
  | "unreadable"
  /** Not a PDF, JPG or PNG. */
  | "unsupported"
  /** Anything else. */
  | "failed";

/** A file could not be opened or added, for a reason that can be explained to the user. */
export class FileProblemError extends Error {
  readonly problem: FileProblem;

  constructor(problem: FileProblem, cause?: unknown) {
    super(`File problem: ${problem}`, { cause });
    this.name = "FileProblemError";
    this.problem = problem;
  }
}

/** The reason behind any error thrown while loading a file. */
export function fileProblemOf(error: unknown): FileProblem {
  return error instanceof FileProblemError ? error.problem : "failed";
}

/**
 * Maps an error thrown by pdf.js while parsing a document. pdf.js errors come
 * from its worker, so they are recognized by name rather than with instanceof.
 */
export function problemFromPdfjsError(error: unknown): FileProblem {
  const name = error instanceof Error ? error.name : "";
  if (name === "PasswordException") return "password";
  if (name === "InvalidPDFException") return "damaged";
  return "failed";
}

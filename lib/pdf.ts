import "server-only";
import { extractText, getDocumentProxy } from "unpdf";
import type { PageText } from "@/lib/chunking";

export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB hard limit
export const MAX_PDF_PAGES = 150; // 150 pages hard limit

export interface ExtractedPdfResult {
  totalPages: number;
  pages: PageText[];
}

export class PdfValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfValidationError";
  }
}

/**
 * Validates raw PDF bytes before parsing: non-empty, <= 10 MB, valid %PDF- header.
 */
export function validatePdfBytes(bytes: Uint8Array): void {
  if (!bytes || bytes.byteLength === 0) {
    throw new PdfValidationError("The uploaded PDF file is empty.");
  }

  if (bytes.byteLength > MAX_PDF_BYTES) {
    const sizeMb = (bytes.byteLength / (1024 * 1024)).toFixed(1);
    throw new PdfValidationError(
      `PDF exceeds the 10 MB limit (${sizeMb} MB). Please upload a smaller file.`
    );
  }

  // Verify %PDF- magic bytes within the first 1024 bytes (some PDFs have leading whitespace).
  const headerSlice = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  if (!headerSlice.includes("%PDF-")) {
    throw new PdfValidationError(
      "Invalid file format. Please upload a valid PDF document."
    );
  }
}

/**
 * Normalizes extracted PDF page text while preserving paragraph breaks for recursive chunking.
 */
function cleanPageText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Extracts per-page text from a PDF buffer using `unpdf`, preserving 1-based page numbers.
 * Rejects PDFs over 150 pages or scanned PDFs containing no extractable text.
 */
export async function extractPdfPages(
  bytes: Uint8Array
): Promise<ExtractedPdfResult> {
  validatePdfBytes(bytes);

  // Copy into a fresh Uint8Array so PDF.js worker transfer never mutates caller buffer.
  const copy = new Uint8Array(bytes);
  const proxy = await getDocumentProxy(copy);

  if (proxy.numPages > MAX_PDF_PAGES) {
    throw new PdfValidationError(
      `PDF has ${proxy.numPages} pages, which exceeds the 150-page maximum.`
    );
  }

  if (proxy.numPages === 0) {
    throw new PdfValidationError("This PDF contains zero pages.");
  }

  const { totalPages, text } = await extractText(proxy, {
    mergePages: false,
  });

  const pages: PageText[] = text
    .map((pageText, index) => ({
      page: index + 1,
      text: cleanPageText(pageText),
    }))
    .filter((entry) => entry.text.length > 0);

  const totalCharacters = pages.reduce((sum, p) => sum + p.text.length, 0);
  if (pages.length === 0 || totalCharacters < 30) {
    throw new PdfValidationError(
      "No selectable text was found in this PDF. Scanned image-only PDFs (without OCR) are not supported."
    );
  }

  return {
    totalPages,
    pages,
  };
}

import { pdfjs } from "react-pdf";
import "./pdfWorker";

/**
 * Number of pages of a local PDF file, or null when pdf.js can't read it.
 * Used before replacing a sheet music file, to tell which page timings the
 * new PDF can keep.
 */
export async function countPdfPages(file: Blob): Promise<number | null> {
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const task = pdfjs.getDocument({ data });
    try {
      const doc = await task.promise;
      return doc.numPages;
    } finally {
      void task.destroy();
    }
  } catch (err) {
    console.warn("Could not read the PDF's page count:", err);
    return null;
  }
}

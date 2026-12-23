import { createWorker } from 'tesseract.js';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ProcessedUploadPage {
  pageNumber: number;
  fileName: string;
  mimeType: string;
  base64Data: string;
  extractedText: string;
  sourceKind: 'image' | 'pdf_text' | 'pdf_scanned';
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error(`Failed to read file buffer: ${file.name}`));
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Runs Tesseract OCR on-demand using CDN-hosted worker/WASM/traineddata (cached by browser/IndexedDB & SW).
 */
async function recognizeImageOffline(
  imageSource: string | HTMLCanvasElement,
  onStatus?: (msg: string) => void
): Promise<string> {
  onStatus?.('Initializing OCR engine...');
  let worker;
  try {
    worker = await createWorker('eng', 1, {
      gzip: true,
      logger: (m) => {
        if (m?.status === 'recognizing text' && typeof m.progress === 'number') {
          onStatus?.(`OCR scanning... ${Math.round(m.progress * 100)}%`);
        }
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Failed to load OCR engine from CDN (${msg}). Please ensure internet access on first OCR use (assets are cached afterwards) or paste invoice text manually.`
    );
  }

  try {
    const ret = await worker.recognize(imageSource);
    return ret?.data?.text || '';
  } finally {
    await worker.terminate();
  }
}

/**
 * Reconstructs tabular lines from PDF text items grouped by Y-coordinate so columns stay aligned.
 */
function reconstructPdfPageLines(items: any[]): string {
  const positioned = (items || [])
    .filter((it) => typeof it?.str === 'string' && it.str.trim().length > 0 && Array.isArray(it.transform))
    .map((it) => ({
      str: String(it.str).trim(),
      x: Number(it.transform[4] || 0),
      y: Number(it.transform[5] || 0),
    }));

  if (positioned.length === 0) return '';

  // Sort top-to-bottom (descending Y in PDF coords), then left-to-right (ascending X)
  positioned.sort((a, b) => {
    if (Math.abs(a.y - b.y) <= 4.5) {
      return a.x - b.x;
    }
    return b.y - a.y;
  });

  const rows: Array<{ y: number; cells: Array<{ x: number; str: string }> }> = [];
  for (const item of positioned) {
    const existingRow = rows.find((r) => Math.abs(r.y - item.y) <= 4.5);
    if (existingRow) {
      existingRow.cells.push({ x: item.x, str: item.str });
    } else {
      rows.push({ y: item.y, cells: [{ x: item.x, str: item.str }] });
    }
  }

  return rows
    .map((row) => {
      row.cells.sort((a, b) => a.x - b.x);
      let line = '';
      let prevX = -1;
      for (const c of row.cells) {
        if (prevX >= 0) {
          const gap = c.x - prevX;
          line += gap > 18 ? '  ' : ' ';
        }
        line += c.str;
        prevX = c.x + c.str.length * 4.5;
      }
      return line;
    })
    .join('\n');
}

/**
 * Processes multiple uploaded images (JPG/PNG/WhatsApp/Camera) and multi-page PDFs.
 * When `runLocalOcr` is true (Offline mode or fallback), performs complete offline text/OCR extraction.
 * Also prepares base64 images for optional server-side Gemini Vision when online AI is chosen.
 */
export async function processPurchaseUploadFiles(
  files: File[],
  options: {
    runLocalOcr: boolean;
    onProgress?: (msg: string) => void;
  }
): Promise<ProcessedUploadPage[]> {
  const pages: ProcessedUploadPage[] = [];
  let globalPageNo = 1;

  for (const file of files) {
    const lowerName = file.name.toLowerCase();
    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');

    if (isPdf) {
      options.onProgress?.(`Reading PDF "${file.name}"...`);
      const buffer = await readFileAsArrayBuffer(file);
      const pdfDoc = await pdfjsLib.getDocument({ data: buffer }).promise;

      for (let p = 1; p <= pdfDoc.numPages; p++) {
        options.onProgress?.(`Extracting PDF page ${p}/${pdfDoc.numPages} of "${file.name}"...`);
        const page = await pdfDoc.getPage(p);
        const textContent = await page.getTextContent();
        const reconstructedText = reconstructPdfPageLines(textContent.items as any[]);

        // Render page to canvas for preview, optional AI Vision, and scanned-PDF OCR fallback
        const viewport = page.getViewport({ scale: 1.8 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        }
        const pageImageDataUrl = canvas.toDataURL('image/png');

        let finalPageText = reconstructedText;
        let sourceKind: ProcessedUploadPage['sourceKind'] = 'pdf_text';

        // If digital PDF text is sparse (< 25 chars), run offline Tesseract OCR on the rendered PDF page
        if (options.runLocalOcr && reconstructedText.trim().length < 25) {
          sourceKind = 'pdf_scanned';
          finalPageText = await recognizeImageOffline(canvas, (msg) =>
            options.onProgress?.(`${file.name} (Pg ${p}): ${msg}`)
          );
        }

        pages.push({
          pageNumber: globalPageNo++,
          fileName: `${file.name} (Page ${p})`,
          mimeType: 'image/png',
          base64Data: pageImageDataUrl,
          extractedText: finalPageText,
          sourceKind,
        });
      }
    } else {
      // Image upload (JPG, JPEG, PNG, WebP, WhatsApp photo, Camera shot)
      options.onProgress?.(`Loading image "${file.name}"...`);
      const dataUrl = await readFileAsDataUrl(file);
      let text = '';

      if (options.runLocalOcr) {
        text = await recognizeImageOffline(dataUrl, (msg) =>
          options.onProgress?.(`${file.name}: ${msg}`)
        );
      }

      pages.push({
        pageNumber: globalPageNo++,
        fileName: file.name,
        mimeType: file.type || 'image/jpeg',
        base64Data: dataUrl,
        extractedText: text,
        sourceKind: 'image',
      });
    }
  }

  return pages;
}

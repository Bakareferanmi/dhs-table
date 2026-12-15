// Native side of exporting: save directly to a folder on the phone.
import * as Print from 'expo-print';
import { Directory, File } from 'expo-file-system';
import type { Input, Result } from '../engine/types';
import { buildPdfHtml, buildWorkbookBytes, type PdfScope } from './timetableExport';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface ExportResult {
  saved: boolean;
  fileName: string;
  folder?: string;
}

async function saveToPhone(fileName: string, mimeType: string, getBytes: () => Promise<Uint8Array>): Promise<ExportResult> {
  let dir: Directory;
  try {
    dir = await Directory.pickDirectoryAsync();
  } catch (e) {
    if (e instanceof Error && /cancel/i.test(e.message)) return { saved: false, fileName };
    throw e;
  }
  const bytes = await getBytes();
  const target = dir.createFile(fileName, mimeType);
  await target.write(bytes);
  return { saved: true, fileName, folder: dir.name || undefined };
}

/** Landscape A4 (842 x 595 px at 72 dpi): the JSS and SS sheets as printed, then optionally one page per teacher. */
export async function exportPdf(input: Input, result: Result, scope: PdfScope, fileName: string): Promise<ExportResult> {
  return saveToPhone(fileName + '.pdf', 'application/pdf', async () => {
    const { uri } = await Print.printToFileAsync({ html: buildPdfHtml(input, result, scope), width: 842, height: 595 });
    const temp = new File(uri);
    try {
      return await temp.bytes();
    } finally {
      try { temp.delete(); } catch { /* ignore cache cleanup failure */ }
    }
  });
}

export async function exportExcel(input: Input, result: Result, fileName: string): Promise<ExportResult> {
  return saveToPhone(fileName + '.xlsx', XLSX_MIME, async () => buildWorkbookBytes(input, result));
}

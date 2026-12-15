// Native side of exporting: write the file to the cache and open the share sheet.
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import type { Input, Result } from '../engine/types';
import { buildPdfHtml, buildWorkbookBytes, type PdfScope } from './timetableExport';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function share(uri: string, mimeType: string, UTI: string, dialogTitle: string) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(uri, { mimeType, UTI, dialogTitle });
}

/** Landscape A4 (842 x 595 px at 72 dpi): the JSS and SS sheets as printed, then optionally one page per teacher. */
export async function exportPdf(input: Input, result: Result, scope: PdfScope, fileName: string) {
  const { uri } = await Print.printToFileAsync({ html: buildPdfHtml(input, result, scope), width: 842, height: 595 });
  let out = uri;
  try { // give the file a readable name instead of a random id
    const target = new File(Paths.cache, fileName + '.pdf');
    await new File(uri).copy(target, { overwrite: true });
    out = target.uri;
  } catch { /* keep the generated name */ }
  await share(out, 'application/pdf', 'com.adobe.pdf', 'Share timetable PDF');
}

export async function exportExcel(input: Input, result: Result, fileName: string) {
  const file = new File(Paths.cache, fileName + '.xlsx');
  file.create({ overwrite: true });
  await file.write(buildWorkbookBytes(input, result));
  await share(file.uri, XLSX_MIME, 'org.openxmlformats.spreadsheetml.sheet', 'Share timetable spreadsheet');
}

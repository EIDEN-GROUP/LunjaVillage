import { apiDownload, type QueryValue } from './api';

/** Triggers a browser file save for an in-memory blob. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Fetches a credentialed CSV export and saves it under the server-provided filename. */
export async function saveExport(path: string, query: Record<string, QueryValue>, fallbackName: string): Promise<string> {
  const { blob, filename } = await apiDownload(path, query, fallbackName);
  const finalName = filename || fallbackName;
  saveBlob(blob, finalName);
  return finalName;
}

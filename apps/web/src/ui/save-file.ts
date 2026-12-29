import app from '../config/app.json';

/** Phones ask before they save, and need the file until the person has answered. */
const KEEP = app.keepSavedFile;

/** Hands a file to the person through the browser's own downloads. */
export function saveFile(content: BlobPart, name: string, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), KEEP);
}

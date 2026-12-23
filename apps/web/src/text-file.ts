/**
 * Reads a text file. Excel saves "CSV" in the old Windows encoding unless told
 * otherwise, so a file that is not valid UTF-8 is read as that one and keeps its accents.
 */
export async function readTextFile(file: Blob): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

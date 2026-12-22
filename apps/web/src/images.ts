/**
 * Shrinks a picture before it is stored. Drawing it again also drops whatever
 * the camera wrote inside the file, including the place it was taken.
 */
export async function shrinkPicture(
  file: Blob,
  maxSide: number,
  type: "image/jpeg" | "image/png",
): Promise<Uint8Array<ArrayBuffer>> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("This browser cannot resize pictures.");
  // JPEG has no transparency; without this it would turn black.
  if (type === "image/jpeg") {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, type, 0.85);
  });
  if (blob === null) throw new Error("This browser cannot save pictures.");
  return new Uint8Array(await blob.arrayBuffer());
}

// Delivery photos. A phone camera photo is several megabytes; this shrinks it
// to at most 1024 px on the long side as a JPEG (about 100 to 200 KB), which is
// plenty to see bags at a door and small enough to send on a weak signal.
// Re-drawing onto a canvas also drops the photo's hidden data (including GPS position).

const MAX_SIDE = 1024;
const QUALITY = 0.6;

/** Returns { dataUrl, base64 }. Throws if the file isn't an image the browser can read. */
export async function shrinkPhoto(file) {
  const img = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', QUALITY);
    return { dataUrl, base64: dataUrl.split(',')[1] };
  } finally {
    img.close?.();
  }
}

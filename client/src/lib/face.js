// Face detection uses the browser's Shape Detection API. It ships enabled on
// Android/ChromeOS and behind a flag on desktop Chrome; elsewhere callers keep
// the frame without face boxes instead of failing.
export function faceCheckSupported() {
  return typeof window.FaceDetector === "function";
}

export async function detectFaces(source) {
  if (!faceCheckSupported()) return { status: "unsupported", count: 0, boxes: [] };
  try {
    const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 5 });
    let bitmap = source;
    if (typeof createImageBitmap === "function") {
      try {
        bitmap = await createImageBitmap(source);
      } catch {
        bitmap = source;
      }
    }
    const faces = await detector.detect(bitmap);
    if (bitmap !== source && bitmap.close) bitmap.close();
    return { status: "done", count: faces.length, boxes: faces.map((f) => f.boundingBox) };
  } catch {
    return { status: "error", count: 0, boxes: [] };
  }
}

export function drawFaceBoxes(ctx, boxes) {
  boxes.forEach((box, index) => {
    ctx.strokeStyle = "#f97316";
    ctx.lineWidth = 3;
    ctx.strokeRect(box.x, box.y, box.width, box.height);
    const label = `Face ${index + 1}`;
    ctx.font = "600 13px ui-monospace, SFMono-Regular, Menlo, monospace";
    const labelWidth = ctx.measureText(label).width + 10;
    const labelY = Math.max(0, box.y - 20);
    ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
    ctx.fillRect(box.x, labelY, labelWidth, 20);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, box.x + 5, labelY + 14);
  });
}

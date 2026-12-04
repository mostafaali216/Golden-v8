/* ضغط الفيديو محليًا (يُعاد استخدامه في الشات) */
export async function compressVideo(file) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw new Error("ضغط الفيديو غير مدعوم على هذا المتصفح؛ جرّب فيديو أقصر أو أحدث المتصفح");
  const url = URL.createObjectURL(file), video = document.createElement("video");
  video.preload = "metadata"; video.muted = true; video.playsInline = true; video.src = url;
  let recorder, raf, timeout;
  try {
    await new Promise((resolve, reject) => { video.onloadedmetadata = resolve; video.onerror = () => reject(new Error("تعذر قراءة الفيديو")); video.load(); });
    if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > 180) throw new Error("يجب ألا تزيد مدة الفيديو عن 3 دقائق لضغطه على الجهاز");
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale)); canvas.height = Math.max(2, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("تعذر ضغط الفيديو على هذا الجهاز");
    const output = canvas.captureStream(16), source = video.captureStream?.() || video.mozCaptureStream?.();
    if (!source) throw new Error("متصفحك لا يدعم ضغط الفيديو؛ جرّب أحدث إصدار من Chrome");
    source.getAudioTracks().forEach(track => output.addTrack(track));
    const formats = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm"];
    const mimeType = formats.find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error("لا يوجد تنسيق فيديو مضغوط مدعوم على هذا المتصفح");
    const chunks = [];
    recorder = new MediaRecorder(output, { mimeType, videoBitsPerSecond: 800000, audioBitsPerSecond: 96000 });
    const result = new Promise((resolve, reject) => {
      recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
      recorder.onerror = () => reject(new Error("تعذر ضغط الفيديو"));
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
    });
    recorder.start(250);
    const stop = () => { if (recorder?.state !== "inactive") recorder.stop(); };
    video.addEventListener("ended", stop, { once: true });
    await video.play();
    const paint = () => { if (recorder.state === "inactive") return; ctx.drawImage(video, 0, 0, canvas.width, canvas.height); raf = requestAnimationFrame(paint); };
    paint();
    timeout = setTimeout(stop, Math.ceil(video.duration * 1000) + 5000);
    const blob = await result;
    if (blob.size >= file.size) return { blob: file, compressed: false };
    return { blob, compressed: true };
  } catch (error) {
    if (recorder && recorder.state !== "inactive") recorder.stop();
    throw error;
  } finally {
    clearTimeout(timeout); if (raf) cancelAnimationFrame(raf);
    video.pause(); video.src = ""; URL.revokeObjectURL(url);
  }
}

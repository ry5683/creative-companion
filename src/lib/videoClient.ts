/**
 * Browser-side video helpers: accepts any smartphone or camera video format,
 * extracts a JPEG poster frame + thumbnail in the browser when the codec is
 * playable, or makes a crisp placeholder JPEG so non-browser codecs (.mts,
 * .mxf, ProRes, MKV, HEVC) upload smoothly and get processed server-side.
 */

const VIDEO_EXT_RE = /\.(mp4|mov|qt|m4v|webm|mkv|avi|mts|m2ts|ts|mxf|3gp|3g2|wmv|flv|mpg|mpeg|ogv|dv|insv|lrv|braw|r3d|vob)$/i;

export function isVideoFile(file: { type: string; name: string }): boolean {
  return file.type.toLowerCase().startsWith("video/") || file.type === "application/mxf" || VIDEO_EXT_RE.test(file.name);
}

async function placeholderPoster(label: string): Promise<{ working: Blob; thumb: Blob | null }> {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#1c1917";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    ctx.beginPath();
    ctx.arc(320, 220, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f5f5f4";
    ctx.beginPath();
    ctx.moveTo(308, 200);
    ctx.lineTo(344, 220);
    ctx.lineTo(308, 240);
    ctx.closePath();
    ctx.fill();
    ctx.font = "600 18px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#d6d3d1";
    ctx.fillText(label.slice(0, 32), 320, 305);
  }
  const working = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not prepare video preview."))), "image/jpeg", 0.85),
  );
  return { working, thumb: working };
}

export async function prepareVideoPoster(file: File): Promise<{
  working: Blob;
  thumb: Blob | null;
  durationSeconds?: number;
}> {
  if (typeof document === "undefined") throw new Error("Browser only");
  const url = URL.createObjectURL(file);
  try {
    const result = await new Promise<{ working: Blob; thumb: Blob | null; durationSeconds?: number }>((resolve, reject) => {
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "metadata";
      let done = false;
      const timer = window.setTimeout(() => {
        if (!done) {
          done = true;
          reject(new Error("timeout"));
        }
      }, 4500);

      const finish = (cb: () => void) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cb();
      };

      video.onloadeddata = () => {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : undefined;
        const seekTo = video.duration && Number.isFinite(video.duration) ? Math.min(1, video.duration * 0.2) : 0;
        const capture = () => {
          const vw = video.videoWidth || 1280;
          const vh = video.videoHeight || 720;
          const scale = Math.min(1, 1568 / Math.max(vw, vh));
          const cw = Math.max(2, Math.round(vw * scale));
          const ch = Math.max(2, Math.round(vh * scale));
          const canvas = document.createElement("canvas");
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext("2d");
          if (!ctx) return finish(() => reject(new Error("no-canvas")));
          ctx.drawImage(video, 0, 0, cw, ch);
          canvas.toBlob(
            (working) => {
              if (!working) return finish(() => reject(new Error("no-blob")));
              const ts = Math.min(1, 640 / Math.max(vw, vh));
              const tc = document.createElement("canvas");
              tc.width = Math.max(2, Math.round(vw * ts));
              tc.height = Math.max(2, Math.round(vh * ts));
              const tctx = tc.getContext("2d");
              if (!tctx) return finish(() => resolve({ working, thumb: null, durationSeconds: dur }));
              tctx.drawImage(video, 0, 0, tc.width, tc.height);
              tc.toBlob(
                (thumb) => finish(() => resolve({ working, thumb: thumb && thumb.size <= 300 * 1024 ? thumb : null, durationSeconds: dur })),
                "image/jpeg",
                0.8,
              );
            },
            "image/jpeg",
            0.85,
          );
        };
        if (seekTo > 0.05) {
          video.onseeked = capture;
          try {
            video.currentTime = seekTo;
          } catch {
            capture();
          }
        } else {
          capture();
        }
      };
      video.onerror = () => finish(() => reject(new Error("decode-failed")));
      video.src = url;
    });
    return result;
  } catch {
    return placeholderPoster(file.name || "Video clip");
  } finally {
    URL.revokeObjectURL(url);
  }
}

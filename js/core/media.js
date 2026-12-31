/**
 * Compressão automática de imagens no navegador (WebP)
 * + geração de ID por hash de conteúdo (pronto para cache multiplayer).
 */

async function loadImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    return await createImageBitmap(file);
  }
  return await new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

async function generateMediaId(blob) {
  try {
    if (crypto?.subtle) {
      const buffer = await blob.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
      const hashHex = Array.from(new Uint8Array(hashBuffer))
        .slice(0, 8)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `media_${hashHex}_${blob.size}`;
    }
  } catch {
    // Fallback em ambientes sem SubtleCrypto
  }
  return `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function compressImage(file, options = {}) {
  const { maxSide = 2048, quality = 0.82 } = options;
  const source = await loadImageSource(file);

  const srcW = source.width;
  const srcH = source.height;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);

  if (typeof source.close === 'function') source.close();

  const blob = await new Promise((resolve) => {
    canvas.toBlob((b) => {
      if (b) return resolve(b);
      canvas.toBlob((fallback) => resolve(fallback), 'image/jpeg', quality);
    }, 'image/webp', quality);
  });

  const id = await generateMediaId(blob);

  return {
    id,
    blob,
    width,
    height,
    originalSize: file.size,
    compressedSize: blob.size,
    mime: blob.type || 'image/webp'
  };
}

export function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function dataURLToBlob(dataUrl) {
  const res = await fetch(dataUrl);
  return await res.blob();
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

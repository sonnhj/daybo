// 사진 줄이기와 칸 색 뽑기.

// 차분한 추천 색 (사진이 없는 날 고르는 색)
export const PALETTE = ['#d99a94', '#e2ad7e', '#d8c27a', '#9cc392', '#7fb8a8', '#86a9d4', '#a497cc', '#c995b5', '#a9a093'];

export function loadSrc(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('사진을 읽지 못했어요'));
    img.src = src;
  });
}

// 연력 칸 모양(3:2)으로, 사용자가 고른 위치(pos: 0~100%)를 기준으로 잘라 작은 썸네일을 만든다
export function cropThumb(img, pos = { x: 50, y: 50 }, zoom = 1, w = 96, h = 64) {
  const iw = img.naturalWidth, ih = img.naturalHeight;
  const scale = Math.max(w / iw, h / ih);
  const sw0 = w / scale, sh0 = h / scale;          // 확대 전 보이는 범위
  const px = pos.x / 100, py = pos.y / 100;
  const sw = sw0 / zoom, sh = sh0 / zoom;          // 위치를 기준으로 확대
  const sx = (iw - sw0) * px + px * (sw0 - sw);
  const sy = (ih - sh0) * py + py * (sh0 - sh);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.82);
}

export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('사진을 읽지 못했어요')); };
    img.src = url;
  });
}

// 긴 변을 maxSide 이하로 줄여 JPEG 데이터 URL로 만든다 (폰 용량과 백업 파일 크기 절약)
export function resize(img, maxSide, quality = 0.8) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

// 사진의 대표 색을 뽑고, 연력 전체가 어울리도록 채도·밝기를 차분하게 맞춘다
export function extractColor(img) {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;
  let r = 0, g = 0, b = 0, total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [pr, pg, pb] = [data[i], data[i + 1], data[i + 2]];
    const max = Math.max(pr, pg, pb), min = Math.min(pr, pg, pb);
    const sat = max === 0 ? 0 : (max - min) / max;
    const light = (max + min) / 510;
    // 색이 뚜렷하고 너무 어둡거나 밝지 않은 픽셀에 가중치
    const w = 0.15 + sat * sat * 3 * (1 - Math.abs(light - 0.5) * 1.4);
    r += pr * w; g += pg * w; b += pb * w; total += w;
  }
  return calm(r / total, g / total, b / total);
}

function calm(r, g, b) {
  let [h, s, l] = rgbToHsl(r, g, b);
  s = Math.min(0.55, Math.max(0.22, s * 1.15));
  l = Math.min(0.74, Math.max(0.58, l));
  return hslToHex(h, s, l);
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}

function hslToHex(h, s, l) {
  const f = n => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

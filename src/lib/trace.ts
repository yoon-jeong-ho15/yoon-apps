// 픽셀아트 밑그림: 이미지를 캔버스 칸에 어떻게 맞출지 계산하고, 칸마다 색을 뽑아요.

export type Fit = "stretch" | "contain" | "cover";

export type Rect = { x: number; y: number; w: number; h: number };

// 0~1 비율로 된 정사각형 판 위에서 이미지가 차지할 자리.
// stretch: 판에 꽉 맞게 늘림, contain: 비율 유지하고 전부 보이게, cover: 비율 유지하고 판을 꽉 채움(넘치는 곳은 잘림).
export function fitRect(iw: number, ih: number, fit: Fit): Rect {
  if (fit === "stretch" || !iw || !ih) return { x: 0, y: 0, w: 1, h: 1 };
  const ratio = iw / ih;
  const wide = fit === "contain" ? ratio >= 1 : ratio < 1;
  const w = wide ? 1 : ratio;
  const h = wide ? 1 / ratio : 1;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

// 사용자가 옮기고 키운 정도. dx, dy 는 판 한 변을 1 로 본 이동량, zoom 은 맞춤 크기 대비 배율.
export type View = { dx: number; dy: number; zoom: number };
export const VIEW0: View = { dx: 0, dy: 0, zoom: 1 };
export const ZOOM_MIN = 0.2;
export const ZOOM_MAX = 5;
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

// 맞춤 자리(base)를 가운데 기준으로 zoom 배 키우고 dx, dy 만큼 옮긴 자리.
export function placeRect(base: Rect, v: View): Rect {
  const w = base.w * v.zoom;
  const h = base.h * v.zoom;
  return { x: base.x + (base.w - w) / 2 + v.dx, y: base.y + (base.h - h) / 2 + v.dy, w, h };
}

// (px, py) 지점(판 기준 0~1)이 이미지의 같은 곳을 가리키도록 유지하면서 배율을 바꿔요. 휠로 커서 위치를 중심으로 확대할 때 써요.
export function zoomAt(base: Rect, v: View, zoom: number, px: number, py: number): View {
  const z = clampZoom(zoom);
  const r = placeRect(base, v);
  const u = (px - r.x) / r.w;
  const t = (py - r.y) / r.h;
  const w = base.w * z;
  const h = base.h * z;
  const x = px - u * w;
  const y = py - t * h;
  return { zoom: z, dx: x - (base.x + (base.w - w) / 2), dy: y - (base.y + (base.h - h) / 2) };
}

// 이미지를 cells×cells 칸으로 줄여서 칸마다 평균 색을 돌려줘요 (RGBA, 투명도 포함).
// 한 번에 확 줄이면 몇 픽셀만 골라 읽어 지저분해져서, 칸당 SUB×SUB 로 그린 뒤 직접 평균을 내요.
const SUB = 8;
export function sampleCells(img: HTMLImageElement, cells: number, r: Rect): ImageData {
  const n = cells * SUB;
  const big = document.createElement("canvas");
  big.width = big.height = n;
  const bc = big.getContext("2d", { willReadFrequently: true })!;
  bc.imageSmoothingEnabled = true;
  bc.imageSmoothingQuality = "high";
  bc.drawImage(img, r.x * n, r.y * n, r.w * n, r.h * n);
  const src = bc.getImageData(0, 0, n, n).data;

  const out = new ImageData(cells, cells);
  const d = out.data;
  const area = SUB * SUB;
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      let r0 = 0, g0 = 0, b0 = 0, a0 = 0;
      for (let sy = 0; sy < SUB; sy++) {
        let i = ((cy * SUB + sy) * n + cx * SUB) * 4;
        for (let sx = 0; sx < SUB; sx++, i += 4) {
          const a = src[i + 3];
          // 반투명한 곳의 색이 검게 끌려가지 않게 투명도로 가중 평균해요.
          r0 += src[i] * a; g0 += src[i + 1] * a; b0 += src[i + 2] * a; a0 += a;
        }
      }
      const o = (cy * cells + cx) * 4;
      if (a0 > 0) {
        d[o] = Math.round(r0 / a0);
        d[o + 1] = Math.round(g0 / a0);
        d[o + 2] = Math.round(b0 / a0);
      }
      d[o + 3] = Math.round(a0 / area);
    }
  }
  return out;
}

// 자동 변환용: 칸 안의 작은 점들을 keyOf(예: 가장 가까운 팔레트 색 번호)로 나눠 가장 많은 쪽을 골라요.
// 평균을 내면 경계 칸이 엉뚱한 중간색이 되는데, 다수결이면 경계가 또렷해요. 칸의 절반 넘게 투명하면 -1.
export function majorityCells(
  img: HTMLImageElement,
  cells: number,
  r: Rect,
  keyOf: (r: number, g: number, b: number, a: number) => number,
): Int32Array {
  const n = cells * SUB;
  const big = document.createElement("canvas");
  big.width = big.height = n;
  const bc = big.getContext("2d", { willReadFrequently: true })!;
  bc.imageSmoothingEnabled = true;
  bc.imageSmoothingQuality = "high";
  bc.drawImage(img, r.x * n, r.y * n, r.w * n, r.h * n);
  const src = bc.getImageData(0, 0, n, n).data;

  const out = new Int32Array(cells * cells);
  const votes = new Map<number, number>();
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      votes.clear();
      for (let sy = 0; sy < SUB; sy++) {
        let i = ((cy * SUB + sy) * n + cx * SUB) * 4;
        for (let sx = 0; sx < SUB; sx++, i += 4) {
          const k = keyOf(src[i], src[i + 1], src[i + 2], src[i + 3]);
          votes.set(k, (votes.get(k) ?? 0) + 1);
        }
      }
      let best = -1, bestN = -1;
      for (const [k, c] of votes) if (c > bestN) { best = k; bestN = c; }
      out[cy * cells + cx] = best;
    }
  }
  return out;
}

// 파일(이미지)을 <img> 로 읽어요. 다 쓰면 URL.revokeObjectURL(img.src) 해 주세요.
export function loadImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error("이미지 파일이 아니에요"));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("이미지를 읽지 못했어요"));
    };
    img.src = url;
  });
}

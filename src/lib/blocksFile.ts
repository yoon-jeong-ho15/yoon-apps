import { DEFAULT_SIZE, parseSaved, type Saved } from "./blocksModel";

// 블록 조립 작품을 저장하고 읽어요: 브라우저 자동 저장(localStorage)과 작품 파일(JSON).

const SAVE_KEY = "blocks.build";
const GRID_KEY = "blocks.grid";

export function loadStored(): Saved {
  try {
    const r = parseSaved(JSON.parse(localStorage.getItem(SAVE_KEY) || "null"));
    if (r) return r.saved;
  } catch {
    /* 깨진 저장은 무시해요 */
  }
  return { n: DEFAULT_SIZE, pieces: [] };
}

export const store = (data: Saved) => localStorage.setItem(SAVE_KEY, JSON.stringify(data));

export const loadGridPref = () => localStorage.getItem(GRID_KEY) === "1";
export const storeGridPref = (on: boolean) => localStorage.setItem(GRID_KEY, on ? "1" : "0");

// 작품 파일: 판 크기와 블록 목록을 JSON 으로 내려받아요.
export function downloadJson(data: Saved) {
  const body = JSON.stringify({ app: "yoon-apps/blocks", version: 1, ...data });
  const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `블록-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 작품 파일을 읽어요. 읽을 수 없으면 오류를 던져요. skipped: 읽을 수 없어서 뺀 블록 수.
export async function readJson(file: File): Promise<{ saved: Saved; skipped: number }> {
  const r = parseSaved(JSON.parse(await file.text()));
  if (!r) throw new Error("no pieces");
  if (r.total && !r.saved.pieces.length) throw new Error("no valid pieces");
  return { saved: r.saved, skipped: r.total - r.saved.pieces.length };
}

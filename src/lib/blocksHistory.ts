import type { Piece, Saved } from "./blocksModel";

// 블록 조립의 되돌리기 기록. 모든 변경은 아래 세 가지 동작 중 하나이고,
// 되돌리기는 거꾸로 뒤집은 동작을 다시 실행해요.
export type Action =
  // 블록을 빼고 넣기 (놓기, 빼기, 옮기기, 고른 것 지우기, 전부 지우기).
  // select 면 실행한 뒤 넣은 블록을 골라 둬요 (선택 도구에서 옮기기·지우기).
  | { t: "swap"; remove: Piece[]; add: Piece[]; select?: boolean }
  // 칠하기: piece 는 칠하기 전 블록
  | { t: "paint"; piece: Piece; from: string; to: string }
  // 판 전체 바꾸기 (판 크기 바꾸기, 작품 파일 불러오기)
  | { t: "replace"; from: Saved; to: Saved };

export function invert(a: Action): Action {
  if (a.t === "swap") return { ...a, remove: a.add, add: a.remove };
  if (a.t === "paint") return { t: "paint", piece: { ...a.piece, color: a.to }, from: a.to, to: a.from };
  return { t: "replace", from: a.to, to: a.from };
}

export class History {
  private list: Action[] = [];
  constructor(private max: number) {}

  get canUndo() {
    return this.list.length > 0;
  }

  push(a: Action) {
    this.list.push(a);
    if (this.list.length > this.max) this.list.shift();
  }

  // 되돌릴 동작 (이미 뒤집은 것)
  popUndo(): Action | null {
    const a = this.list.pop();
    return a ? invert(a) : null;
  }

  clear() {
    this.list = [];
  }
}

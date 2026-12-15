import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  EdgesGeometry,
  Group,
  HemisphereLight,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MOUSE,
  MeshBasicMaterial,
  MeshPhongMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Intersection,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// 블록 조립: 돌기(스터드)가 있는 블록을 바닥판 위에 끼워 쌓아요.
// 모든 블록은 Three.js 기본 도형(상자 + 원기둥)으로 만들어요. 외부 에셋 없음.

// 바닥판 크기 (한 변의 돌기 수)
export const PLATE_SIZES = [16, 32, 48] as const;
export const DEFAULT_SIZE = 32;
const MAX_N = 48;
export const PLATE = 0.4; // 높이 한 칸 (얇은 판 하나). 브릭은 세 칸.
const STUD_R = 0.3;
const STUD_H = 0.18;
const GAP = 0.04; // 블록 사이 틈
const MAX_LEVEL = 90;
const MAX_UNDO = 100;

const PAPER = 0xfffdf8;
const INK = 0x1d1d1f;
const ACCENT = 0xe2725b;
const BASE = 0xa8c7a0;

export type Kind = "brick" | "plate" | "tile";
export const HEIGHT: Record<Kind, number> = { brick: 3, plate: 1, tile: 1 };

// 저장되는 블록 하나. w·d 는 회전이 반영된 바닥 크기(x·z 방향 칸 수), x·z 는 바닥판 칸, y 는 높이 칸.
export type Piece = { kind: Kind; w: number; d: number; x: number; y: number; z: number; color: string };
// 지금 손에 든 블록 (돌리기 전 크기)
export type Spec = { kind: Kind; w: number; d: number; color: string };
export type Tool = "place" | "select" | "remove" | "paint" | "pick";

type Placed = Piece & { id: number; group: Group; mesh: Mesh };
type Action =
  | { t: "add"; piece: Piece }
  | { t: "remove"; piece: Piece }
  | { t: "paint"; piece: Piece; from: string }
  | { t: "clear"; pieces: Piece[] }
  | { t: "size"; from: number; to: number; before: Piece[] }
  // 여러 블록을 한 번에 빼고 넣기 (옮기기, 선택 지우기)
  | { t: "swap"; remove: Piece[]; add: Piece[] }
  // 작품 파일 불러오기
  | { t: "replace"; from: Saved; to: Saved };

// 선택한 블록을 끄는 중
type Drag = { sel: Placed[]; grabX: number; grabZ: number; dx: number; dy: number; dz: number; started: boolean };

// 저장 형식: 바닥판 크기 + 블록들
export type Saved = { n: number; pieces: Piece[] };

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
const same = (a: Piece, b: Piece) => a.x === b.x && a.y === b.y && a.z === b.z && a.kind === b.kind && a.w === b.w && a.d === b.d;

export function isPiece(v: unknown, n = MAX_N): v is Piece {
  const p = v as Piece;
  return (
    !!p &&
    (p.kind === "brick" || p.kind === "plate" || p.kind === "tile") &&
    [p.w, p.d, p.x, p.y, p.z].every((n) => Number.isInteger(n) && n >= 0) &&
    p.w >= 1 && p.d >= 1 && p.x + p.w <= n && p.z + p.d <= n && p.y + HEIGHT[p.kind] <= MAX_LEVEL &&
    typeof p.color === "string" && /^#[0-9a-f]{6}$/i.test(p.color)
  );
}

export class Builder {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(40, 1, 0.5, 300);
  private controls: OrbitControls;
  private ray = new Raycaster();

  private n = DEFAULT_SIZE;
  private sun: DirectionalLight;
  // 바닥판(판·테두리·돌기·격자)은 크기를 바꿀 때마다 새로 만들어요.
  private plate = new Group();
  private base!: Mesh;
  private baseMat = new MeshPhongMaterial({ color: BASE, shininess: 20 });
  private grid!: Mesh;
  private gridMat = new MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.3, depthWrite: false });
  private geos = new Map<string, { geo: BufferGeometry; edges: EdgesGeometry }>();
  private mats = new Map<string, MeshPhongMaterial>();
  private edgeMat = new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.35 });

  private placed = new Map<number, Placed>();
  private byMesh = new Map<Mesh, Placed>();
  private cells = new Map<string, number>();
  private nextId = 1;
  private history: Action[] = [];

  private tool: Tool = "place";
  private spec: Spec = { kind: "brick", w: 2, d: 4, color: "#c8443a" };
  private rotated = false;
  private ghost: Group | null = null;
  private ghostMat = new MeshPhongMaterial({ transparent: true, opacity: 0.55, depthWrite: false });
  private hoverBox: LineSegments;
  // 빼기: 가리킨 블록을 흐리게, 칠하기: 가리킨 블록을 새 색으로 미리 보여 줘요.
  private hovered: Placed | null = null;
  private fadeMat = new MeshPhongMaterial({ transparent: true, opacity: 0.3, depthWrite: false });
  private lastAim: Vector2 | null = null;
  // 선택 도구: 고른 블록들(주황 테두리)과 끌기 상태
  private selected = new Set<number>();
  private selBoxes = new Group();
  private selMat = new LineBasicMaterial({ color: ACCENT, depthTest: false, transparent: true });
  private tints = new Map<string, MeshPhongMaterial>(); // 고른 블록은 살짝 주황빛
  private drag: Drag | null = null;
  private below = false;

  private queued = 0;
  private framed = false;

  onChange: (count: number, canUndo: boolean) => void = () => {};
  onPick: (spec: Spec, rotated: boolean) => void = () => {};
  onSelect: (count: number) => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.scene.background = new Color(PAPER);

    this.scene.add(new HemisphereLight(0xffffff, 0xc9bfaa, 2.4));
    this.sun = new DirectionalLight(0xffffff, 1.9);
    this.sun.position.set(14, 26, 10);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun);
    this.scene.add(this.plate);

    // 빼기·칠하기·스포이드에서 가리키는 블록을 감싸는 상자
    this.hoverBox = new LineSegments(
      new EdgesGeometry(new BoxGeometry(1, 1, 1)),
      new LineBasicMaterial({ color: ACCENT, depthTest: false, transparent: true }),
    );
    this.hoverBox.renderOrder = 10;
    this.hoverBox.visible = false;
    this.scene.add(this.hoverBox, this.selBoxes);

    this.camera.position.set(26, 30, 36);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = 6;
    this.controls.maxDistance = 3 * MAX_N;
    // 바닥판 밑으로도 돌아가서 볼 수 있어요. 밑에서 볼 땐 바닥판이 반투명해져요.
    // 휠 끌기 = 돌려보기, 오른쪽 끌기 = 화면 옮기기, 휠 굴리기 = 확대. 왼쪽은 놓기·선택·옮기기에 써요.
    // (휠을 짧게 누르기만 하면 블록 돌리기 — BlocksWindow 에서 처리)
    this.controls.mouseButtons = { LEFT: null, MIDDLE: MOUSE.ROTATE, RIGHT: MOUSE.PAN };
    this.controls.addEventListener("change", () => {
      this.updateBelow();
      // 돌려보는 동안에는 미리보기 위치를 다시 맞춰요.
      if (this.lastAim) this.updateHover(this.lastAim.x, this.lastAim.y);
      this.render();
    });
    this.controls.update();
    this.buildPlate();
    this.rebuildGhost();
  }

  // ---- 바깥에서 부르는 것들 ----

  resize(w: number, h: number) {
    if (w < 1 || h < 1) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // 처음 한 번: 세로로 긴 화면(휴대폰)이면 바닥판이 다 보이게 조금 멀리서 봐요.
    if (!this.framed) {
      this.framed = true;
      const far = Math.min(1.8, Math.max(1, 1.15 / this.camera.aspect));
      this.camera.position.multiplyScalar(far);
      this.controls.update();
    }
    this.render();
  }

  setTool(t: Tool) {
    this.tool = t;
    if (t !== "select") this.setSelection([]);
    this.refreshHover();
  }

  // ---- 선택 도구 ----

  // 누른 곳의 블록을 골라요. Shift 면 더하거나 빼요. 끌어서 옮길 준비가 되면 true.
  selectDown(x: number, y: number, shift: boolean): boolean {
    const hit = this.hitAt(x, y);
    const p = hit && this.byMesh.get(hit.object as Mesh);
    if (!hit || !p) {
      if (!shift) this.setSelection([]);
      return false;
    }
    if (shift) {
      const ids = new Set(this.selected);
      if (ids.has(p.id)) ids.delete(p.id);
      else ids.add(p.id);
      this.setSelection([...ids]);
      return false;
    }
    if (!this.selected.has(p.id)) this.setSelection([p.id]);
    const n = this.n;
    this.drag = {
      sel: this.selection(),
      grabX: Math.floor(hit.point.x + n / 2),
      grabZ: Math.floor(hit.point.z + n / 2),
      dx: 0,
      dy: 0,
      dz: 0,
      started: false,
    };
    return true;
  }

  // 끄는 동안: 가리킨 칸으로 고른 블록들을 통째로 옮겨 보여 줘요 (놓기와 같은 규칙으로 얹혀요).
  dragMove(x: number, y: number) {
    const d = this.drag;
    if (!d) return;
    if (!d.started) {
      d.started = true;
      this.unhover();
      this.hoverBox.visible = false;
      for (const p of d.sel) this.eachCell(p, (k) => this.cells.delete(k));
    }
    this.ray.setFromCamera(new Vector2(x, y), this.camera);
    const ids = new Set(d.sel.map((p) => p.id));
    const others = [...this.byMesh.entries()].filter(([, p]) => !ids.has(p.id)).map(([m]) => m);
    const targets: Mesh[] = this.below ? others : [this.base, ...others];
    const hit = this.ray.intersectObjects(targets, false)[0];
    if (!hit) return;
    const pt = hit.point.clone().addScaledVector(hit.face?.normal ?? new Vector3(0, 1, 0), 0.02);
    const n = this.n;
    const minX = Math.min(...d.sel.map((p) => p.x));
    const minZ = Math.min(...d.sel.map((p) => p.z));
    const maxX = Math.max(...d.sel.map((p) => p.x + p.w));
    const maxZ = Math.max(...d.sel.map((p) => p.z + p.d));
    const minY = Math.min(...d.sel.map((p) => p.y));
    const dx = Math.min(n - maxX, Math.max(-minX, Math.floor(pt.x + n / 2) - d.grabX));
    const dz = Math.min(n - maxZ, Math.max(-minZ, Math.floor(pt.z + n / 2) - d.grabZ));
    const dy = this.settle(d.sel, dx, dz, Math.max(0, Math.floor(pt.y / PLATE)) - minY);
    if (dy === null) return;
    d.dx = dx;
    d.dy = dy;
    d.dz = dz;
    for (const p of d.sel) p.group.position.copy(this.worldOf({ x: p.x + dx, y: p.y + dy, z: p.z + dz }));
    this.drawSelection();
    this.render();
  }

  // 손을 떼면 옮긴 자리에 끼워요 (되돌리기 가능).
  dragEnd(commit = true) {
    const d = this.drag;
    this.drag = null;
    if (!d || !d.started) return;
    for (const p of d.sel) {
      p.group.position.copy(this.worldOf(p));
      this.eachCell(p, (k) => this.cells.set(k, p.id));
    }
    if (commit && (d.dx || d.dy || d.dz)) this.moveSelection(d.sel, d.dx, d.dy, d.dz);
    else {
      this.drawSelection();
      this.render();
    }
  }

  // 방향키: 화면에서 보이는 방향으로 한 칸씩 옮겨요.
  nudge(dir: "up" | "down" | "left" | "right") {
    const sel = this.selection();
    if (!sel.length) return;
    const f = new Vector3();
    this.camera.getWorldDirection(f);
    // 카메라가 보는 방향을 x·z 축 중 가까운 쪽으로 맞춰요.
    const fwd = Math.abs(f.x) > Math.abs(f.z) ? { x: Math.sign(f.x), z: 0 } : { x: 0, z: Math.sign(f.z) };
    const right = { x: -fwd.z, z: fwd.x };
    const v = dir === "up" ? fwd : dir === "down" ? { x: -fwd.x, z: -fwd.z } : dir === "right" ? right : { x: -right.x, z: -right.z };
    const n = this.n;
    if (sel.some((p) => p.x + v.x < 0 || p.z + v.z < 0 || p.x + p.w + v.x > n || p.z + p.d + v.z > n)) return;
    for (const p of sel) this.eachCell(p, (k) => this.cells.delete(k));
    const dy = this.settle(sel, v.x, v.z, 0);
    for (const p of sel) this.eachCell(p, (k) => this.cells.set(k, p.id));
    if (dy !== null) this.moveSelection(sel, v.x, dy, v.z);
  }

  deleteSelection() {
    const sel = this.selection();
    if (!sel.length) return;
    this.apply({ t: "swap", remove: sel.map((p) => this.plain(p)), add: [] });
  }

  clearSelection() {
    this.setSelection([]);
  }

  // 화면 돌려보기를 잠시 막아요 (손가락으로 블록을 끄는 동안)
  lockView(lock: boolean) {
    this.controls.enabled = !lock;
  }

  setSpec(spec: Spec) {
    this.spec = spec;
    this.rebuildGhost();
    this.refreshHover();
  }

  setRotated(r: boolean) {
    this.rotated = r;
    this.rebuildGhost();
    this.refreshHover();
  }

  plateSize() {
    return this.n;
  }

  // 판 크기를 바꾸면 블록은 가운데를 기준으로 옮겨요. 이때 판 밖으로 나가는 블록 수.
  lostIfResized(to: number) {
    const all = this.pieces();
    return all.length - this.shifted(all, this.n, to).length;
  }

  setPlateSize(to: number) {
    if (to === this.n || !PLATE_SIZES.includes(to as (typeof PLATE_SIZES)[number])) return;
    this.apply({ t: "size", from: this.n, to, before: this.pieces() });
  }

  // 2×2 칸마다 반투명 격자선
  setGrid(on: boolean) {
    this.grid.visible = on;
    this.render();
  }

  // 마우스가 가리키는 곳 (화면 -1~1). null 이면 판 밖으로 나갔어요.
  aim(p: { x: number; y: number } | null) {
    this.lastAim = p ? new Vector2(p.x, p.y) : null;
    this.refreshHover();
  }

  // 누른 곳에 지금 도구를 써요. button 2 (우클릭)은 어떤 도구든 빼기.
  act(x: number, y: number, button = 0) {
    const tool: Tool = button === 2 ? "remove" : this.tool;
    this.unhover();
    const hit = this.hitAt(x, y);
    if (tool === "place") {
      const c = hit && this.candidate(hit);
      if (c) this.apply({ t: "add", piece: c });
    } else {
      const p = hit && this.byMesh.get(hit.object as Mesh);
      if (!p) return;
      const piece = this.plain(p);
      if (tool === "remove") this.apply({ t: "remove", piece });
      else if (tool === "paint") {
        if (p.color !== this.spec.color) this.apply({ t: "paint", piece, from: p.color });
      } else {
        // 스포이드: 그 블록의 모양·색을 집어요. 가로로 놓여 있었으면 돌린 상태로.
        const rotated = p.w > p.d;
        this.rotated = rotated;
        this.spec = { kind: p.kind, w: Math.min(p.w, p.d), d: Math.max(p.w, p.d), color: p.color };
        this.tool = "place";
        this.rebuildGhost();
        this.onPick({ ...this.spec }, rotated);
      }
    }
    if (this.lastAim) this.updateHover(this.lastAim.x, this.lastAim.y);
    this.render();
  }

  undo() {
    const a = this.history.pop();
    if (!a) return;
    if (a.t === "add") this.removePiece(a.piece);
    else if (a.t === "remove") this.addPiece(a.piece);
    else if (a.t === "paint") this.paintPiece(a.piece, a.from);
    else if (a.t === "size") this.reshape(a.from, a.before);
    else if (a.t === "swap") {
      for (const p of a.add) this.removePiece(p);
      for (const p of a.remove) this.addPiece(p);
      this.selectPieces(a.remove);
    } else if (a.t === "replace") this.reshape(a.from.n, a.from.pieces);
    else for (const p of a.pieces) this.addPiece(p);
    this.changed();
  }

  clear() {
    if (!this.placed.size) return;
    this.apply({ t: "clear", pieces: this.pieces() });
  }

  load(data: Saved) {
    const n = PLATE_SIZES.includes(data.n as (typeof PLATE_SIZES)[number]) ? data.n : DEFAULT_SIZE;
    this.reshape(n, data.pieces);
    this.history = [];
    this.changed();
  }

  save(): Saved {
    return { n: this.n, pieces: this.pieces() };
  }

  // 작품 파일 불러오기 (지금 작품은 ↶ 로 되돌릴 수 있어요)
  importSaved(data: Saved) {
    const n = PLATE_SIZES.includes(data.n as (typeof PLATE_SIZES)[number]) ? data.n : DEFAULT_SIZE;
    this.setSelection([]);
    this.apply({ t: "replace", from: this.save(), to: { n, pieces: data.pieces.filter((p) => isPiece(p, n)) } });
  }

  pieces(): Piece[] {
    return [...this.placed.values()].map((p) => this.plain(p));
  }

  // 지금 화면을 2D 캔버스로 복사해요 (미리보기 블록은 빼고).
  snapshot(): HTMLCanvasElement {
    this.unhover();
    const g = this.ghost?.visible;
    const h = this.hoverBox.visible;
    if (this.ghost) this.ghost.visible = false;
    this.hoverBox.visible = false;
    this.selBoxes.visible = false;
    this.renderer.render(this.scene, this.camera);
    const src = this.renderer.domElement;
    const out = document.createElement("canvas");
    out.width = src.width;
    out.height = src.height;
    out.getContext("2d")!.drawImage(src, 0, 0);
    if (this.ghost) this.ghost.visible = !!g;
    this.hoverBox.visible = h;
    this.selBoxes.visible = true;
    if (this.lastAim) this.updateHover(this.lastAim.x, this.lastAim.y);
    this.render();
    return out;
  }

  dispose() {
    cancelAnimationFrame(this.queued);
    this.controls.dispose();
    for (const { geo, edges } of this.geos.values()) {
      geo.dispose();
      edges.dispose();
    }
    for (const m of this.mats.values()) m.dispose();
    for (const m of this.tints.values()) m.dispose();
    this.ghostMat.dispose();
    this.fadeMat.dispose();
    this.selMat.dispose();
    this.edgeMat.dispose();
    for (const o of this.plate.children) {
      if (o instanceof InstancedMesh) o.dispose();
      if (o instanceof Mesh || o instanceof LineSegments) o.geometry.dispose();
    }
    this.baseMat.dispose();
    this.gridMat.dispose();
    this.hoverBox.geometry.dispose();
    (this.hoverBox.material as LineBasicMaterial).dispose();
    this.renderer.dispose();
  }

  // ---- 안쪽 ----

  private render() {
    if (this.queued) return;
    this.queued = requestAnimationFrame(() => {
      this.queued = 0;
      this.renderer.render(this.scene, this.camera);
    });
  }

  private changed() {
    const alive = [...this.selected].filter((id) => this.placed.has(id));
    if (alive.length !== this.selected.size) this.setSelection(alive);
    else this.drawSelection();
    if (this.lastAim) this.updateHover(this.lastAim.x, this.lastAim.y);
    this.render();
    this.onChange(this.placed.size, this.history.length > 0);
  }

  private apply(a: Action) {
    if (a.t === "add") this.addPiece(a.piece);
    else if (a.t === "remove") this.removePiece(a.piece);
    else if (a.t === "paint") this.paintPiece(a.piece, this.spec.color);
    else if (a.t === "size") this.reshape(a.to, this.shifted(a.before, a.from, a.to));
    else if (a.t === "swap") {
      for (const p of a.remove) this.removePiece(p);
      for (const p of a.add) this.addPiece(p);
      this.selectPieces(a.add);
    } else if (a.t === "replace") this.reshape(a.to.n, a.to.pieces);
    else for (const p of a.pieces) this.removePiece(p);
    this.history.push(a);
    if (this.history.length > MAX_UNDO) this.history.shift();
    this.changed();
  }

  private plain(p: Piece): Piece {
    return { kind: p.kind, w: p.w, d: p.d, x: p.x, y: p.y, z: p.z, color: p.color };
  }

  private shape(kind: Kind, w: number, d: number) {
    const k = `${kind}-${w}-${d}`;
    let s = this.geos.get(k);
    if (!s) {
      const h = HEIGHT[kind] * PLATE;
      const parts: BufferGeometry[] = [new BoxGeometry(w - GAP, h - 0.01, d - GAP).translate(w / 2, h / 2, d / 2)];
      if (kind !== "tile")
        for (let i = 0; i < w; i++)
          for (let j = 0; j < d; j++)
            parts.push(new CylinderGeometry(STUD_R, STUD_R, STUD_H, 16).translate(i + 0.5, h + STUD_H / 2 - 0.005, j + 0.5));
      // 상자와 돌기를 한 덩어리로 합쳐서 블록 하나 = 그리기 한 번이 되게 해요.
      const geo = mergeGeometries(parts, false) ?? parts[0];
      for (const g of parts) if (g !== geo) g.dispose();
      s = { geo, edges: new EdgesGeometry(geo, 25) };
      this.geos.set(k, s);
    }
    return s;
  }

  private tint(color: string) {
    let m = this.tints.get(color);
    if (!m) {
      m = new MeshPhongMaterial({ color, shininess: 60, specular: 0x222222, emissive: ACCENT, emissiveIntensity: 0.35 });
      this.tints.set(color, m);
    }
    return m;
  }

  private matFor(p: Placed) {
    return this.selected.has(p.id) ? this.tint(p.color) : this.mat(p.color);
  }

  private mat(color: string) {
    let m = this.mats.get(color);
    if (!m) {
      m = new MeshPhongMaterial({ color, shininess: 60, specular: 0x222222 });
      this.mats.set(color, m);
    }
    return m;
  }

  private worldOf(p: { x: number; y: number; z: number }) {
    return new Vector3(p.x - this.n / 2, p.y * PLATE, p.z - this.n / 2);
  }

  private eachCell(p: Piece, fn: (k: string) => void) {
    const h = HEIGHT[p.kind];
    for (let i = 0; i < p.w; i++) for (let j = 0; j < p.d; j++) for (let l = 0; l < h; l++) fn(key(p.x + i, p.y + l, p.z + j));
  }

  private addPiece(piece: Piece) {
    const { geo, edges } = this.shape(piece.kind, piece.w, piece.d);
    const mesh = new Mesh(geo, this.mat(piece.color));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const group = new Group();
    group.add(mesh, new LineSegments(edges, this.edgeMat));
    group.position.copy(this.worldOf(piece));
    this.scene.add(group);
    const p: Placed = { ...this.plain(piece), id: this.nextId++, group, mesh };
    this.placed.set(p.id, p);
    this.byMesh.set(mesh, p);
    this.eachCell(p, (k) => this.cells.set(k, p.id));
  }

  private find(piece: Piece) {
    const id = this.cells.get(key(piece.x, piece.y, piece.z));
    const p = id ? this.placed.get(id) : undefined;
    return p && same(p, piece) ? p : undefined;
  }

  private removePiece(piece: Piece) {
    const p = this.find(piece);
    if (!p) return;
    this.scene.remove(p.group);
    this.placed.delete(p.id);
    this.byMesh.delete(p.mesh);
    this.eachCell(p, (k) => this.cells.delete(k));
  }

  private paintPiece(piece: Piece, color: string) {
    const p = this.find(piece);
    if (!p) return;
    p.color = color;
    p.mesh.material = this.matFor(p);
  }

  private collides(x: number, z: number, w: number, d: number, y: number, h: number) {
    for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) for (let l = 0; l < h; l++) if (this.cells.has(key(x + i, y + l, z + j))) return true;
    return false;
  }

  // 바로 밑에 블록(또는 바닥판)이 있거나, 바로 위 블록 밑면에 붙으면 끼울 수 있어요.
  private attached(x: number, z: number, w: number, d: number, y: number, h: number) {
    if (y === 0) return true;
    for (let i = 0; i < w; i++)
      for (let j = 0; j < d; j++)
        if (this.cells.has(key(x + i, y - 1, z + j)) || this.cells.has(key(x + i, y + h, z + j))) return true;
    return false;
  }

  private footprint() {
    const { w, d } = this.spec;
    return this.rotated ? { w: d, d: w } : { w, d };
  }

  private hitAt(x: number, y: number): Intersection | null {
    this.ray.setFromCamera(new Vector2(x, y), this.camera);
    // 밑에서 볼 때는 반투명한 바닥판을 지나 블록을 바로 가리켜요.
    const targets: Mesh[] = this.below ? [...this.byMesh.keys()] : [this.base, ...this.byMesh.keys()];
    return this.ray.intersectObjects(targets, false)[0] ?? null;
  }

  // 카메라가 바닥판보다 아래로 가면 판을 반투명하게 해서 블록 밑면이 보이게 해요.
  private updateBelow() {
    const below = this.camera.position.y < 0;
    if (below === this.below) return;
    this.below = below;
    this.baseMat.transparent = below;
    this.baseMat.opacity = below ? 0.22 : 1;
    this.baseMat.depthWrite = !below;
    this.baseMat.needsUpdate = true;
  }

  // 가리킨 곳에 지금 블록을 놓으면 어디에 끼워지는지
  private candidate(hit: Intersection): Piece | null {
    const n = hit.face?.normal ?? new Vector3(0, 1, 0);
    const p = hit.point.clone().addScaledVector(n, 0.02);
    const { w, d } = this.footprint();
    const kind = this.spec.kind;
    const h = HEIGHT[kind];
    const size = this.n;
    const cx = Math.floor(p.x + size / 2);
    const cz = Math.floor(p.z + size / 2);
    const x = Math.min(size - w, Math.max(0, cx - Math.floor((w - 1) / 2)));
    const z = Math.min(size - d, Math.max(0, cz - Math.floor((d - 1) / 2)));
    let y = Math.max(0, Math.floor(p.y / PLATE));

    // 블록 밑면을 가리키면 그 밑에 매달아요.
    if (n.y < -0.5) {
      const top = Math.floor((hit.point.y + 0.02) / PLATE);
      const yy = top - h;
      if (yy >= 0 && !this.collides(x, z, w, d, yy, h)) return { kind, w, d, x, y: yy, z, color: this.spec.color };
    }
    // 겹치면 위로 올리고, 아무 데도 안 붙어 있으면 밑으로 내려요.
    while (this.collides(x, z, w, d, y, h)) y++;
    while (!this.attached(x, z, w, d, y, h) && !this.collides(x, z, w, d, y - 1, h)) y--;
    if (y + h > MAX_LEVEL) return null;
    return { kind, w, d, x, y, z, color: this.spec.color };
  }

  // 바닥판: 얇은 판 + 테두리 + 돌기 n×n 개 + 2×2 격자
  private buildPlate() {
    const n = this.n;
    const gridOn = this.grid?.visible ?? false;
    for (const o of [...this.plate.children]) {
      this.plate.remove(o);
      if (o instanceof InstancedMesh) o.dispose();
      if (o instanceof Mesh || o instanceof LineSegments) o.geometry.dispose();
    }

    this.base = new Mesh(new BoxGeometry(n, 0.3, n), this.baseMat);
    this.base.position.y = -0.15;
    this.base.receiveShadow = true;
    const edges = new LineSegments(new EdgesGeometry(this.base.geometry), this.edgeMat);
    edges.position.copy(this.base.position);

    const studs = new InstancedMesh(new CylinderGeometry(STUD_R, STUD_R, STUD_H, 16), this.baseMat, n * n);
    const m = new Matrix4();
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        m.makeTranslation(i - n / 2 + 0.5, STUD_H / 2, j - n / 2 + 0.5);
        studs.setMatrixAt(i * n + j, m);
      }
    studs.receiveShadow = true;

    // 격자: 돌기 사이 2칸마다 얇은 띠 (선은 1px로만 그려져서 띠로 그려요)
    const strips: BufferGeometry[] = [];
    const W = 0.02 + n / 400; // 판이 크면 멀리서 보니까 조금 굵게
    for (let k = 0; k <= n; k += 2) {
      const c = k - n / 2;
      strips.push(new PlaneGeometry(W, n).rotateX(-Math.PI / 2).translate(c, 0.004, 0));
      strips.push(new PlaneGeometry(n, W).rotateX(-Math.PI / 2).translate(0, 0.004, c));
    }
    this.grid = new Mesh(mergeGeometries(strips, false) ?? strips[0], this.gridMat);
    for (const g of strips) if (g !== this.grid.geometry) g.dispose();
    this.grid.renderOrder = 1;
    this.grid.visible = gridOn;

    this.plate.add(this.base, edges, studs, this.grid);

    const sh = this.sun.shadow.camera;
    sh.left = sh.bottom = -n / 2 - 4;
    sh.right = sh.top = n / 2 + 4;
    sh.near = 1;
    sh.far = 40 + n * 1.5;
    this.sun.position.set(14, 26, 10).multiplyScalar(Math.max(1, n / DEFAULT_SIZE));
    sh.updateProjectionMatrix();
  }

  // 판 크기를 바꾸고 블록을 다시 놓아요. 카메라도 판 크기에 맞춰 멀어지거나 가까워져요.
  private reshape(n: number, pieces: Piece[]) {
    this.unhover();
    for (const p of [...this.placed.values()]) this.removePiece(p);
    const k = n / this.n;
    this.n = n;
    this.buildPlate();
    for (const p of pieces) if (isPiece(p, n) && !this.collides(p.x, p.z, p.w, p.d, p.y, HEIGHT[p.kind])) this.addPiece(p);
    if (k !== 1) {
      const t = this.controls.target;
      this.camera.position.sub(t).multiplyScalar(k).add(t);
      this.controls.update();
    }
  }

  // 가운데를 맞춰 옮긴 블록들 (판 밖으로 나가는 블록은 빠져요)
  private shifted(pieces: Piece[], from: number, to: number): Piece[] {
    const off = Math.floor((to - from) / 2);
    return pieces
      .map((p) => ({ ...p, x: p.x + off, z: p.z + off }))
      .filter((p) => p.x >= 0 && p.z >= 0 && p.x + p.w <= to && p.z + p.d <= to);
  }

  private selection(): Placed[] {
    return [...this.selected].map((id) => this.placed.get(id)).filter((p): p is Placed => !!p);
  }

  private setSelection(ids: number[]) {
    const same = ids.length === this.selected.size && ids.every((id) => this.selected.has(id));
    this.selected = new Set(ids);
    this.drawSelection();
    this.render();
    if (!same) this.onSelect(this.selected.size);
  }

  private selectPieces(pieces: Piece[]) {
    if (this.tool !== "select") return;
    this.setSelection(pieces.map((p) => this.find(p)?.id).filter((id): id is number => !!id));
  }

  // 고른 블록마다 주황 테두리 상자
  private drawSelection() {
    for (const p of this.placed.values()) if (p !== this.hovered) p.mesh.material = this.matFor(p);
    const boxes = this.selBoxes.children as LineSegments[];
    const sel = this.selection();
    while (boxes.length < sel.length) this.selBoxes.add(Object.assign(new LineSegments(this.hoverBox.geometry, this.selMat), { renderOrder: 11 }));
    boxes.forEach((b, i) => (b.visible = i < sel.length));
    sel.forEach((p, i) => {
      const h = HEIGHT[p.kind] * PLATE + (p.kind === "tile" ? 0 : STUD_H);
      const b = boxes[i];
      b.scale.set(p.w + 0.12, h + 0.12, p.d + 0.12);
      b.position.copy(p.group.position).add(new Vector3(p.w / 2, h / 2, p.d / 2));
    });
  }

  // 고른 블록들을 (dx, dz) 만큼 옮겼을 때 끼워질 높이 변화. 판 위로 너무 높으면 null.
  // (고른 블록의 칸은 미리 cells 에서 빼 두고 불러요)
  private settle(sel: Placed[], dx: number, dz: number, dy0: number): number | null {
    const minY = Math.min(...sel.map((p) => p.y));
    let dy = Math.max(-minY, dy0);
    const hits = (dy: number) => sel.some((p) => this.collides(p.x + dx, p.z + dz, p.w, p.d, p.y + dy, HEIGHT[p.kind]));
    const held = (dy: number) => sel.some((p) => this.attached(p.x + dx, p.z + dz, p.w, p.d, p.y + dy, HEIGHT[p.kind]));
    while (hits(dy)) dy++;
    while (minY + dy > 0 && !held(dy) && !hits(dy - 1)) dy--;
    if (sel.some((p) => p.y + dy + HEIGHT[p.kind] > MAX_LEVEL)) return null;
    return dy;
  }

  private moveSelection(sel: Placed[], dx: number, dy: number, dz: number) {
    const before = sel.map((p) => this.plain(p));
    const after = before.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy, z: p.z + dz }));
    this.apply({ t: "swap", remove: before, add: after });
  }

  private rebuildGhost() {
    if (this.ghost) this.scene.remove(this.ghost);
    const { w, d } = this.footprint();
    const { geo, edges } = this.shape(this.spec.kind, w, d);
    this.ghostMat.color.set(this.spec.color);
    const g = new Group();
    g.add(new Mesh(geo, this.ghostMat), new LineSegments(edges, this.edgeMat));
    g.visible = false;
    this.ghost = g;
    this.scene.add(g);
  }

  private refreshHover() {
    if (this.lastAim) this.updateHover(this.lastAim.x, this.lastAim.y);
    else {
      this.unhover();
      if (this.ghost) this.ghost.visible = false;
      this.hoverBox.visible = false;
    }
    this.render();
  }

  private unhover() {
    const h = this.hovered;
    if (h) h.mesh.material = this.matFor(h);
    this.hovered = null;
  }

  private updateHover(x: number, y: number) {
    this.unhover();
    if (this.drag?.started) return;
    const hit = this.hitAt(x, y);
    if (this.ghost) this.ghost.visible = false;
    this.hoverBox.visible = false;
    if (!hit) return;
    if (this.tool === "place") {
      const c = this.candidate(hit);
      if (c && this.ghost) {
        this.ghost.position.copy(this.worldOf(c));
        this.ghost.visible = true;
      }
      return;
    }
    const p = this.byMesh.get(hit.object as Mesh);
    if (!p) return;
    const h = HEIGHT[p.kind] * PLATE + (p.kind === "tile" ? 0 : STUD_H);
    this.hoverBox.scale.set(p.w + 0.08, h + 0.08, p.d + 0.08);
    this.hoverBox.position.copy(this.worldOf(p)).add(new Vector3(p.w / 2, h / 2, p.d / 2));
    this.hoverBox.visible = true;
    if (this.tool === "remove") {
      this.fadeMat.color.set(p.color);
      p.mesh.material = this.fadeMat;
    } else if (this.tool === "paint") p.mesh.material = this.mat(this.spec.color);
    this.hovered = p;
  }
}

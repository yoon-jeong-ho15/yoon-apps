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
  MeshPhongMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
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

export const N = 32; // 바닥판 크기 (돌기 칸 수)
const HALF = N / 2;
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
export type Tool = "place" | "remove" | "paint" | "pick";

type Placed = Piece & { id: number; group: Group; mesh: Mesh };
type Action =
  | { t: "add"; piece: Piece }
  | { t: "remove"; piece: Piece }
  | { t: "paint"; piece: Piece; from: string }
  | { t: "clear"; pieces: Piece[] };

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
const same = (a: Piece, b: Piece) => a.x === b.x && a.y === b.y && a.z === b.z && a.kind === b.kind && a.w === b.w && a.d === b.d;

export function isPiece(v: unknown): v is Piece {
  const p = v as Piece;
  return (
    !!p &&
    (p.kind === "brick" || p.kind === "plate" || p.kind === "tile") &&
    [p.w, p.d, p.x, p.y, p.z].every((n) => Number.isInteger(n) && n >= 0) &&
    p.w >= 1 && p.d >= 1 && p.x + p.w <= N && p.z + p.d <= N && p.y + HEIGHT[p.kind] <= MAX_LEVEL &&
    typeof p.color === "string" && /^#[0-9a-f]{6}$/i.test(p.color)
  );
}

export class Builder {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(40, 1, 0.5, 300);
  private controls: OrbitControls;
  private ray = new Raycaster();

  private base: Mesh;
  private baseStuds: InstancedMesh;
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

  private queued = 0;
  private framed = false;

  onChange: (count: number, canUndo: boolean) => void = () => {};
  onPick: (spec: Spec, rotated: boolean) => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.scene.background = new Color(PAPER);

    this.scene.add(new HemisphereLight(0xffffff, 0xc9bfaa, 2.4));
    const sun = new DirectionalLight(0xffffff, 1.9);
    sun.position.set(14, 26, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = sun.shadow.camera;
    s.left = s.bottom = -HALF - 4;
    s.right = s.top = HALF + 4;
    s.near = 1;
    s.far = 80;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);

    // 바닥판: 얇은 판 + 돌기 N×N 개
    const baseMat = new MeshPhongMaterial({ color: BASE, shininess: 20 });
    this.base = new Mesh(new BoxGeometry(N, 0.3, N), baseMat);
    this.base.position.y = -0.15;
    this.base.receiveShadow = true;
    this.scene.add(this.base);
    const baseEdges = new LineSegments(new EdgesGeometry(this.base.geometry), this.edgeMat);
    baseEdges.position.copy(this.base.position);
    this.scene.add(baseEdges);
    this.baseStuds = new InstancedMesh(new CylinderGeometry(STUD_R, STUD_R, STUD_H, 16), baseMat, N * N);
    const m = new Matrix4();
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        m.makeTranslation(i - HALF + 0.5, STUD_H / 2, j - HALF + 0.5);
        this.baseStuds.setMatrixAt(i * N + j, m);
      }
    this.baseStuds.receiveShadow = true;
    this.scene.add(this.baseStuds);

    // 빼기·칠하기·스포이드에서 가리키는 블록을 감싸는 상자
    this.hoverBox = new LineSegments(
      new EdgesGeometry(new BoxGeometry(1, 1, 1)),
      new LineBasicMaterial({ color: ACCENT, depthTest: false, transparent: true }),
    );
    this.hoverBox.renderOrder = 10;
    this.hoverBox.visible = false;
    this.scene.add(this.hoverBox);

    this.camera.position.set(26, 30, 36);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = 6;
    this.controls.maxDistance = 90;
    this.controls.maxPolarAngle = Math.PI * 0.47; // 바닥판 밑으로는 못 가요
    this.controls.addEventListener("change", () => {
      // 돌려보는 동안에는 미리보기 위치를 다시 맞춰요.
      if (this.lastAim) this.updateHover(this.lastAim.x, this.lastAim.y);
      this.render();
    });
    this.controls.update();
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
    this.refreshHover();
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
    else for (const p of a.pieces) this.addPiece(p);
    this.changed();
  }

  clear() {
    if (!this.placed.size) return;
    this.apply({ t: "clear", pieces: this.pieces() });
  }

  load(pieces: Piece[]) {
    for (const p of pieces) if (isPiece(p) && !this.collides(p.x, p.z, p.w, p.d, p.y, HEIGHT[p.kind])) this.addPiece(p);
    this.history = [];
    this.changed();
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
    this.renderer.render(this.scene, this.camera);
    const src = this.renderer.domElement;
    const out = document.createElement("canvas");
    out.width = src.width;
    out.height = src.height;
    out.getContext("2d")!.drawImage(src, 0, 0);
    if (this.ghost) this.ghost.visible = !!g;
    this.hoverBox.visible = h;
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
    this.ghostMat.dispose();
    this.fadeMat.dispose();
    this.edgeMat.dispose();
    this.base.geometry.dispose();
    (this.base.material as MeshPhongMaterial).dispose();
    this.baseStuds.geometry.dispose();
    this.baseStuds.dispose();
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
    if (this.lastAim) this.updateHover(this.lastAim.x, this.lastAim.y);
    this.render();
    this.onChange(this.placed.size, this.history.length > 0);
  }

  private apply(a: Action) {
    if (a.t === "add") this.addPiece(a.piece);
    else if (a.t === "remove") this.removePiece(a.piece);
    else if (a.t === "paint") this.paintPiece(a.piece, this.spec.color);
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

  private mat(color: string) {
    let m = this.mats.get(color);
    if (!m) {
      m = new MeshPhongMaterial({ color, shininess: 60, specular: 0x222222 });
      this.mats.set(color, m);
    }
    return m;
  }

  private worldOf(p: { x: number; y: number; z: number }) {
    return new Vector3(p.x - HALF, p.y * PLATE, p.z - HALF);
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
    p.mesh.material = this.mat(color);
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

  private size() {
    const { w, d } = this.spec;
    return this.rotated ? { w: d, d: w } : { w, d };
  }

  private hitAt(x: number, y: number): Intersection | null {
    this.ray.setFromCamera(new Vector2(x, y), this.camera);
    const targets: Mesh[] = [this.base, ...this.byMesh.keys()];
    return this.ray.intersectObjects(targets, false)[0] ?? null;
  }

  // 가리킨 곳에 지금 블록을 놓으면 어디에 끼워지는지
  private candidate(hit: Intersection): Piece | null {
    const n = hit.face?.normal ?? new Vector3(0, 1, 0);
    const p = hit.point.clone().addScaledVector(n, 0.02);
    const { w, d } = this.size();
    const kind = this.spec.kind;
    const h = HEIGHT[kind];
    const cx = Math.floor(p.x + HALF);
    const cz = Math.floor(p.z + HALF);
    const x = Math.min(N - w, Math.max(0, cx - Math.floor((w - 1) / 2)));
    const z = Math.min(N - d, Math.max(0, cz - Math.floor((d - 1) / 2)));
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

  private rebuildGhost() {
    if (this.ghost) this.scene.remove(this.ghost);
    const { w, d } = this.size();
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
    if (h) h.mesh.material = this.mat(h.color);
    this.hovered = null;
  }

  private updateHover(x: number, y: number) {
    this.unhover();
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

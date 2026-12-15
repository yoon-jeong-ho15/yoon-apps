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
  type Object3D,
  RingGeometry,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { History, type Action } from "./blocksHistory";
import {
  Cells,
  DEFAULT_SIZE,
  HEIGHT,
  MAX_N,
  isPlateSize,
  moved,
  plain,
  samePiece,
  shifted,
  snapTo,
  sockets,
  type Anchor,
  type Kind,
  type Piece,
  type Saved,
  type Socket,
  type Spec,
  type Tool,
} from "./blocksModel";

// 블록 조립 화면: 돌기(스터드)가 있는 블록을 바닥판 위에 끼워 쌓아요.
// 모든 블록은 Three.js 기본 도형(상자 + 원기둥)으로 만들어요. 외부 에셋 없음.
// 끼우기 규칙과 저장 형식은 blocksModel.ts, 되돌리기는 blocksHistory.ts 에 있어요.

const PLATE = 0.4; // 높이 한 칸의 실제 높이 (얇은 판 하나)
const STUD_R = 0.3;
const STUD_H = 0.18;
const GAP = 0.04; // 블록 사이 틈
const MAX_UNDO = 100;
const SNAP_PX = 44; // 커서에서 이만큼(px) 안에 있는 연결점에만 붙어요.

const PAPER = 0xfffdf8;
const INK = 0x1d1d1f;
const ACCENT = 0xe2725b;
const BASE = 0xa8c7a0;

type Placed = Piece & { id: number; group: Group; mesh: Mesh };

// 선택한 블록을 끄는 중
type Drag = { sel: Placed[]; grabX: number; grabZ: number; dx: number; dy: number; dz: number; started: boolean };

// 블록이 차지하는 실제 높이 (돌기 포함)
const outerHeight = (kind: Kind) => HEIGHT[kind] * PLATE + (kind === "tile" ? 0 : STUD_H);

// 없으면 만들어서 넣어 두는 캐시
function cached<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let v = map.get(key);
  if (v === undefined) {
    v = make();
    map.set(key, v);
  }
  return v;
}

// 바닥판 조각의 도형을 정리해요 (재질은 Builder 가 따로 정리해요).
function disposeGeometry(o: Object3D) {
  if (o instanceof InstancedMesh) o.dispose();
  if (o instanceof Mesh || o instanceof LineSegments) o.geometry.dispose();
}

export class Builder {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(40, 1, 0.5, 300);
  private controls: OrbitControls;
  private ray = new Raycaster();

  private plateN = DEFAULT_SIZE;
  private sun: DirectionalLight;
  // 바닥판(판·테두리·돌기·격자)은 크기를 바꿀 때마다 새로 만들어요.
  private plate = new Group();
  private base!: Mesh;
  private baseMat = new MeshPhongMaterial({ color: BASE, shininess: 20 });
  private grid!: Mesh;
  private gridMat = new MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.3, depthWrite: false });
  private geos = new Map<string, { geo: BufferGeometry; edges: EdgesGeometry }>();
  private mats = new Map<string, MeshPhongMaterial>();
  private tints = new Map<string, MeshPhongMaterial>(); // 고른 블록은 살짝 주황빛
  private edgeMat = new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.35 });

  private placed = new Map<number, Placed>();
  private byMesh = new Map<Mesh, Placed>();
  private cells = new Cells();
  private nextId = 1;
  private history = new History(MAX_UNDO);

  private tool: Tool = "place";
  private spec: Spec = { kind: "brick", w: 2, d: 4, color: "#c8443a" };
  private rotated = false;
  // 손에 든 블록에서 커서가 가리키는 연결점에 맞출 돌기 (돌리기 전 크기 기준)
  private anchor: Anchor = { i: 0, j: 1 };
  private ghost: Group | null = null;
  // 미리보기에서 연결점에 붙는 돌기를 표시하는 고리
  private anchorMark: Mesh;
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
  private drag: Drag | null = null;
  private below = false;
  // 드러난 연결점 목록 (블록이 바뀌면 다시 만들어요)
  private socketCache: Socket[] | null = null;

  private queued = 0;
  private framed = false;

  onChange: (count: number, canUndo: boolean) => void = () => {};
  // 스포이드로 집은 모양·색. 화면(BlocksWindow)이 도구·모양을 바꿔서 다시 알려 줘요.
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
    this.anchorMark = new Mesh(
      new RingGeometry(0.2, 0.34, 24).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: ACCENT, depthTest: false, transparent: true }),
    );
    this.anchorMark.renderOrder = 12;
    this.scene.add(this.hoverBox, this.selBoxes);

    this.camera.position.set(26, 30, 36);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = 6;
    this.controls.maxDistance = 3 * MAX_N;
    // 바닥판 밑으로도 돌아가서 볼 수 있어요. 밑에서 볼 땐 바닥판이 반투명해져요.
    // 휠 끌기 = 돌려보기, 오른쪽 끌기 = 화면 옮기기, 휠 굴리기 = 확대. 왼쪽은 놓기·선택·옮기기에 써요.
    // (휠을 짧게 누르기만 하면 블록 돌리기 — useBlocksPointer 에서 처리)
    this.controls.mouseButtons = { LEFT: null, MIDDLE: MOUSE.ROTATE, RIGHT: MOUSE.PAN };
    this.controls.addEventListener("change", () => {
      this.updateBelow();
      // 돌려보는 동안에는 미리보기 위치를 다시 맞춰요.
      this.refreshHover();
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
    // 처음 한 번: 세로로 긴 창이면 바닥판이 다 보이게 조금 멀리서 봐요.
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

  setSpec(spec: Spec) {
    // 크기가 바뀌면 기준 돌기는 가운데쯤으로 돌아가요.
    if (spec.w !== this.spec.w || spec.d !== this.spec.d) this.anchor = { i: Math.floor((spec.w - 1) / 2), j: Math.floor((spec.d - 1) / 2) };
    this.spec = spec;
    this.rebuildGhost();
    this.refreshHover();
  }

  setRotated(r: boolean) {
    this.rotated = r;
    this.rebuildGhost();
    this.refreshHover();
  }

  // 기준 돌기를 다음 돌기로 바꿔요 (한 줄씩 차례로).
  nextAnchor() {
    const { w, d } = this.spec;
    const k = (this.anchor.i * d + this.anchor.j + 1) % (w * d);
    this.anchor = { i: Math.floor(k / d), j: k % d };
    this.refreshHover();
  }

  plateSize() {
    return this.plateN;
  }

  // 판 크기를 바꾸면 블록은 가운데를 기준으로 옮겨요. 이때 판 밖으로 나가는 블록 수.
  lostIfResized(to: number) {
    const all = this.pieces();
    return all.length - shifted(all, this.plateN, to).length;
  }

  setPlateSize(to: number) {
    if (to === this.plateN || !isPlateSize(to)) return;
    const from = this.save();
    this.apply({ t: "replace", from, to: { n: to, pieces: shifted(from.pieces, from.n, to) } });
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
    if (tool === "place") {
      const c = this.placement(x, y);
      if (c) this.apply({ t: "swap", remove: [], add: [c.piece] });
    } else {
      const hit = this.raycast(x, y);
      const p = hit && this.byMesh.get(hit.object as Mesh);
      if (!p) return;
      const piece = plain(p);
      if (tool === "remove") this.apply({ t: "swap", remove: [piece], add: [] });
      else if (tool === "paint") {
        if (p.color !== this.spec.color) this.apply({ t: "paint", piece, from: p.color, to: this.spec.color });
      } else {
        // 스포이드: 그 블록의 모양·색을 알려 줘요. 가로로 놓여 있었으면 돌린 상태로.
        this.onPick({ kind: p.kind, w: Math.min(p.w, p.d), d: Math.max(p.w, p.d), color: p.color }, p.w > p.d);
      }
    }
    this.refreshHover();
  }

  undo() {
    const a = this.history.popUndo();
    if (!a) return;
    this.run(a);
    this.changed();
  }

  clear() {
    if (!this.placed.size) return;
    this.apply({ t: "swap", remove: this.pieces(), add: [] });
  }

  // parseSaved 로 검사한 작품을 처음 불러와요 (되돌리기 기록 없음).
  load(data: Saved) {
    this.reshape(data.n, data.pieces);
    this.history.clear();
    this.changed();
  }

  save(): Saved {
    return { n: this.plateN, pieces: this.pieces() };
  }

  // parseSaved 로 검사한 작품 파일을 불러와요 (지금 작품은 ↶ 로 되돌릴 수 있어요)
  importSaved(data: Saved) {
    this.setSelection([]);
    this.apply({ t: "replace", from: this.save(), to: data });
  }

  pieces(): Piece[] {
    return [...this.placed.values()].map(plain);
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
    this.refreshHover();
    return out;
  }

  dispose() {
    cancelAnimationFrame(this.queued);
    this.controls.dispose();
    for (const { geo, edges } of this.geos.values()) {
      geo.dispose();
      edges.dispose();
    }
    for (const m of [...this.mats.values(), ...this.tints.values()]) m.dispose();
    for (const m of [this.ghostMat, this.fadeMat, this.selMat, this.edgeMat, this.baseMat, this.gridMat]) m.dispose();
    this.plate.children.forEach(disposeGeometry);
    this.anchorMark.geometry.dispose();
    (this.anchorMark.material as MeshBasicMaterial).dispose();
    this.hoverBox.geometry.dispose();
    (this.hoverBox.material as LineBasicMaterial).dispose();
    this.renderer.dispose();
  }

  // ---- 선택 도구 ----

  // 누른 곳의 블록을 골라요. Shift 면 더하거나 빼요. 끌어서 옮길 준비가 되면 true.
  selectDown(x: number, y: number, shift: boolean): boolean {
    const hit = this.raycast(x, y);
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
    const grab = this.cellOf(hit.point);
    this.drag = { sel: this.selection(), grabX: grab.x, grabZ: grab.z, dx: 0, dy: 0, dz: 0, started: false };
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
      for (const p of d.sel) this.cells.vacate(p);
    }
    const hit = this.raycast(x, y, new Set(d.sel.map((p) => p.id)));
    if (!hit) return;
    const at = this.cellOf(this.nudgedPoint(hit));
    const n = this.plateN;
    const minX = Math.min(...d.sel.map((p) => p.x));
    const minZ = Math.min(...d.sel.map((p) => p.z));
    const maxX = Math.max(...d.sel.map((p) => p.x + p.w));
    const maxZ = Math.max(...d.sel.map((p) => p.z + p.d));
    const minY = Math.min(...d.sel.map((p) => p.y));
    const dx = Math.min(n - maxX, Math.max(-minX, at.x - d.grabX));
    const dz = Math.min(n - maxZ, Math.max(-minZ, at.z - d.grabZ));
    const dy = this.cells.settle(d.sel, dx, dz, at.y - minY);
    if (dy === null) return;
    Object.assign(d, { dx, dy, dz });
    for (const p of d.sel) p.group.position.copy(this.worldOf(moved(p, dx, dy, dz)));
    this.drawSelection();
    this.render();
  }

  // 손을 떼면 옮긴 자리에 끼워요 (되돌리기 가능). commit 이 false 면 제자리로 돌려놔요.
  dragEnd(commit = true) {
    const d = this.drag;
    this.drag = null;
    if (!d || !d.started) return;
    for (const p of d.sel) {
      p.group.position.copy(this.worldOf(p));
      this.cells.occupy(p, p.id);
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
    const n = this.plateN;
    if (sel.some((p) => p.x + v.x < 0 || p.z + v.z < 0 || p.x + p.w + v.x > n || p.z + p.d + v.z > n)) return;
    for (const p of sel) this.cells.vacate(p);
    const dy = this.cells.settle(sel, v.x, v.z, 0);
    for (const p of sel) this.cells.occupy(p, p.id);
    if (dy !== null) this.moveSelection(sel, v.x, dy, v.z);
  }

  deleteSelection() {
    const sel = this.selection();
    if (!sel.length) return;
    this.apply({ t: "swap", remove: sel.map(plain), add: [], select: true });
  }

  clearSelection() {
    this.setSelection([]);
  }

  // ---- 안쪽: 그리기 ----

  private render() {
    if (this.queued) return;
    this.queued = requestAnimationFrame(() => {
      this.queued = 0;
      this.renderer.render(this.scene, this.camera);
    });
  }

  // 판 위치(칸) → 장면 좌표
  private worldOf(p: { x: number; y: number; z: number }) {
    return new Vector3(p.x - this.plateN / 2, p.y * PLATE, p.z - this.plateN / 2);
  }

  // 장면 좌표 → 판 위치(칸). y 는 0 아래로 내려가지 않아요.
  private cellOf(v: Vector3) {
    const n = this.plateN;
    return { x: Math.floor(v.x + n / 2), y: Math.max(0, Math.floor(v.y / PLATE)), z: Math.floor(v.z + n / 2) };
  }

  // 가리킨 면에서 살짝 바깥으로 나온 점 (어느 칸인지 정할 때 써요)
  private nudgedPoint(hit: Intersection) {
    return hit.point.clone().addScaledVector(hit.face?.normal ?? new Vector3(0, 1, 0), 0.02);
  }

  // 블록을 감싸는 테두리 상자를 맞춰요 (pad 만큼 크게).
  private fitOutline(box: Object3D, p: Piece, at: Vector3, pad: number) {
    const h = outerHeight(p.kind);
    box.scale.set(p.w + pad, h + pad, p.d + pad);
    box.position.copy(at).add(new Vector3(p.w / 2, h / 2, p.d / 2));
  }

  private shape(kind: Kind, w: number, d: number) {
    return cached(this.geos, `${kind}-${w}-${d}`, () => {
      const h = HEIGHT[kind] * PLATE;
      const parts: BufferGeometry[] = [new BoxGeometry(w - GAP, h - 0.01, d - GAP).translate(w / 2, h / 2, d / 2)];
      if (kind !== "tile")
        for (let i = 0; i < w; i++)
          for (let j = 0; j < d; j++)
            parts.push(new CylinderGeometry(STUD_R, STUD_R, STUD_H, 16).translate(i + 0.5, h + STUD_H / 2 - 0.005, j + 0.5));
      // 상자와 돌기를 한 덩어리로 합쳐서 블록 하나 = 그리기 한 번이 되게 해요.
      const geo = mergeGeometries(parts, false) ?? parts[0];
      for (const g of parts) if (g !== geo) g.dispose();
      return { geo, edges: new EdgesGeometry(geo, 25) };
    });
  }

  private mat(color: string) {
    return cached(this.mats, color, () => new MeshPhongMaterial({ color, shininess: 60, specular: 0x222222 }));
  }

  private tint(color: string) {
    return cached(
      this.tints,
      color,
      () => new MeshPhongMaterial({ color, shininess: 60, specular: 0x222222, emissive: ACCENT, emissiveIntensity: 0.35 }),
    );
  }

  private matFor(p: Placed) {
    return this.selected.has(p.id) ? this.tint(p.color) : this.mat(p.color);
  }

  // 바닥판: 얇은 판 + 테두리 + 돌기 n×n 개 + 2×2 격자
  private buildPlate() {
    const n = this.plateN;
    const gridOn = this.grid?.visible ?? false;
    for (const o of [...this.plate.children]) {
      this.plate.remove(o);
      disposeGeometry(o);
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

  // 화면 위치에서 보이는 첫 블록(또는 바닥판). except 에 든 블록은 건너뛰어요.
  // 밑에서 볼 때는 반투명한 바닥판을 지나 블록을 바로 가리켜요.
  private raycast(x: number, y: number, except?: Set<number>): Intersection | null {
    this.ray.setFromCamera(new Vector2(x, y), this.camera);
    const blocks = [...this.byMesh].filter(([, p]) => !except?.has(p.id)).map(([m]) => m);
    const targets = this.below ? blocks : [this.base, ...blocks];
    return this.ray.intersectObjects(targets, false)[0] ?? null;
  }

  // ---- 안쪽: 블록 바꾸기 ----

  // 동작을 실행하고 되돌리기 기록에 넣어요.
  private apply(a: Action) {
    this.run(a);
    this.history.push(a);
    this.changed();
  }

  private run(a: Action) {
    if (a.t === "swap") {
      for (const p of a.remove) this.removePiece(p);
      for (const p of a.add) this.addPiece(p);
      if (a.select) this.selectPieces(a.add);
    } else if (a.t === "paint") this.paintPiece(a.piece, a.to);
    else this.reshape(a.to.n, a.to.pieces);
  }

  private changed() {
    this.socketCache = null;
    const alive = [...this.selected].filter((id) => this.placed.has(id));
    if (alive.length !== this.selected.size) this.setSelection(alive);
    else this.drawSelection();
    this.refreshHover();
    this.onChange(this.placed.size, this.history.canUndo);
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
    const p: Placed = { ...plain(piece), id: this.nextId++, group, mesh };
    this.placed.set(p.id, p);
    this.byMesh.set(mesh, p);
    this.cells.occupy(p, p.id);
  }

  private find(piece: Piece) {
    const id = this.cells.idAt(piece.x, piece.y, piece.z);
    const p = id ? this.placed.get(id) : undefined;
    return p && samePiece(p, piece) ? p : undefined;
  }

  private removePiece(piece: Piece) {
    const p = this.find(piece);
    if (!p) return;
    this.scene.remove(p.group);
    this.placed.delete(p.id);
    this.byMesh.delete(p.mesh);
    this.cells.vacate(p);
  }

  private paintPiece(piece: Piece, color: string) {
    const p = this.find(piece);
    if (!p) return;
    p.color = color;
    p.mesh.material = this.matFor(p);
  }

  // 판 크기를 바꾸고 블록을 다시 놓아요. 카메라도 판 크기에 맞춰 멀어지거나 가까워져요.
  private reshape(n: number, pieces: Piece[]) {
    this.unhover();
    for (const p of [...this.placed.values()]) this.removePiece(p);
    const k = n / this.plateN;
    this.plateN = n;
    this.buildPlate();
    for (const p of pieces) if (!this.cells.collides(p)) this.addPiece(p);
    if (k !== 1) {
      const t = this.controls.target;
      this.camera.position.sub(t).multiplyScalar(k).add(t);
      this.controls.update();
    }
  }

  // 지금 손에 든 블록의 바닥 크기 (돌리기 반영)
  private footprint() {
    const { w, d } = this.spec;
    return this.rotated ? { w: d, d: w } : { w, d };
  }

  // 화면 위치에 지금 블록을 놓으면 어디에 끼워지는지. 못 놓으면 null.
  // 커서에 가까운 연결점(돌기·돌기 구멍)에 손에 든 블록의 기준 돌기를 맞춰요.
  // 카메라 쪽을 보고 있고 다른 블록에 가려지지 않은 연결점 중 화면에서 가장 가까운 것부터, 놓을 수 있는 자리를 골라요.
  private placement(x: number, y: number): { piece: Piece; socket: Socket } | null {
    const hit = this.raycast(x, y);
    // 가리킨 면보다 뒤에 있는 연결점은 가려져 있어요 (면 위의 돌기는 조금 뒤여도 괜찮게 여유를 둬요).
    const maxDist = hit ? hit.distance + 1.2 : Infinity;
    const eye = this.camera.position;
    const { clientWidth: cw, clientHeight: ch } = this.renderer.domElement;
    const near: { s: Socket; px: number }[] = [];
    const v = new Vector3();
    for (const s of this.socketList()) {
      v.copy(this.socketPoint(s));
      // 윗면 돌기는 위에서, 밑면 구멍은 밑에서 볼 때만 써요.
      if (s.side === "top" ? eye.y <= v.y : eye.y >= v.y) continue;
      if (v.distanceTo(eye) > maxDist) continue;
      v.project(this.camera);
      if (v.z > 1) continue;
      const px = Math.hypot(((v.x - x) * cw) / 2, ((v.y - y) * ch) / 2);
      if (px <= SNAP_PX) near.push({ s, px });
    }
    near.sort((a, b) => a.px - b.px);
    const { w, d } = this.footprint();
    const held = { kind: this.spec.kind, w, d, color: this.spec.color };
    const anchor = this.rotated ? { i: this.anchor.j, j: this.anchor.i } : this.anchor;
    for (const { s } of near) {
      const piece = snapTo<Piece>(s, held, anchor);
      if (piece && this.cells.canPlace(piece, this.plateN)) return { piece, socket: s };
    }
    return null;
  }

  private socketList() {
    return (this.socketCache ??= sockets([...this.placed.values()], this.cells, this.plateN));
  }

  // 연결점의 장면 좌표 (돌기·구멍의 가운데)
  private socketPoint(s: Socket) {
    return this.worldOf({ x: s.x, y: s.level, z: s.z }).add(new Vector3(0.5, 0, 0.5));
  }

  // ---- 안쪽: 선택 ----

  private selection(): Placed[] {
    return [...this.selected].map((id) => this.placed.get(id)).filter((p): p is Placed => !!p);
  }

  private setSelection(ids: number[]) {
    const unchanged = ids.length === this.selected.size && ids.every((id) => this.selected.has(id));
    this.selected = new Set(ids);
    this.drawSelection();
    this.render();
    if (!unchanged) this.onSelect(this.selected.size);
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
    sel.forEach((p, i) => this.fitOutline(boxes[i], p, p.group.position, 0.12));
  }

  private moveSelection(sel: Placed[], dx: number, dy: number, dz: number) {
    const before = sel.map(plain);
    this.apply({ t: "swap", remove: before, add: before.map((p) => moved(p, dx, dy, dz)), select: true });
  }

  // ---- 안쪽: 가리키기 미리보기 ----

  private rebuildGhost() {
    if (this.ghost) this.scene.remove(this.ghost);
    const { w, d } = this.footprint();
    const { geo, edges } = this.shape(this.spec.kind, w, d);
    this.ghostMat.color.set(this.spec.color);
    const g = new Group();
    g.add(new Mesh(geo, this.ghostMat), new LineSegments(edges, this.edgeMat));
    g.add(this.anchorMark);
    g.visible = false;
    this.ghost = g;
    this.scene.add(g);
  }

  // 마지막으로 가리킨 곳에 맞춰 미리보기를 다시 그려요.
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
    if (this.ghost) this.ghost.visible = false;
    this.hoverBox.visible = false;
    if (this.tool === "place") {
      const c = this.placement(x, y);
      if (c && this.ghost) {
        this.ghost.position.copy(this.worldOf(c.piece));
        // 연결점에 붙는 돌기 자리에 고리 표시
        this.anchorMark.position.copy(this.socketPoint(c.socket)).sub(this.ghost.position);
        this.ghost.visible = true;
      }
      return;
    }
    const hit = this.raycast(x, y);
    if (!hit) return;
    const p = this.byMesh.get(hit.object as Mesh);
    if (!p) return;
    this.fitOutline(this.hoverBox, p, this.worldOf(p), 0.08);
    this.hoverBox.visible = true;
    if (this.tool === "remove") {
      this.fadeMat.color.set(p.color);
      p.mesh.material = this.fadeMat;
    } else if (this.tool === "paint") p.mesh.material = this.mat(this.spec.color);
    this.hovered = p;
  }
}

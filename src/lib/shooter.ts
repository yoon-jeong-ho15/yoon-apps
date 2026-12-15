import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  EdgesGeometry,
  Fog,
  Group,
  HemisphereLight,
  DirectionalLight,
  IcosahedronGeometry,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  Points,
  PointsMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  Ray,
  Scene,
  Sphere,
  TetrahedronGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
} from "three";

// 도형 사격: 멀리서 날아오는 도형을 마우스로 조준해 쏘는 게임.
// 그림은 외부 에셋 없이 Three.js 기본 도형 + 검은 테두리로만 그려요 (종이 위 잉크 느낌).

const INK = 0x1d1d1f;
const PAPER = 0xfffdf8;
const ACCENT = 0xe2725b;
const GRID = 0xbdb3a1;

const FOV = 60;
const SPAWN_Z = -70; // 도형이 나타나는 깊이
const REACH_Z = -1.2; // 여기까지 오면 나에게 부딪혀요
export const LIVES = 3;
const KILLS_PER_WAVE = 12;
const COOLDOWN = 0.11; // 연사 간격 (초)
const COMBO_STEP = 5; // 연속 5번 맞힐 때마다 배수 +1
const MAX_MULT = 4;

export type Status = "ready" | "play" | "paused" | "over";
export type Hud = {
  status: Status;
  score: number;
  lives: number;
  wave: number;
  mult: number;
  banner: string | null;
};

type Kind = "cube" | "spike" | "rock" | "ring";
type KindDef = {
  geo: BufferGeometry;
  edges: EdgesGeometry;
  radius: number; // 맞는 범위
  hp: number;
  speed: number; // 기본 속도에 곱해요
  points: number;
  hurts: boolean; // 고리는 부딪혀도 안 아파요 (맞히면 목숨 +1)
  color: number;
};

type Thing = {
  kind: Kind;
  def: KindDef;
  group: Group;
  mat: MeshLambertMaterial;
  vel: Vector3;
  spin: Vector3;
  hp: number;
  flash: number;
};

type Bit = { group: Group; vel: Vector3; spin: Vector3; life: number; max: number };
type Tracer = { line: Line; mat: LineBasicMaterial; life: number };

export type Sound = "shoot" | "hit" | "break" | "hurt" | "life" | "wave" | "over";

const CELL = 4;

// 바닥 모눈: 세로줄(소실점으로 모이는 줄)은 그대로, 가로줄은 앞으로 흘러서 날아가는 느낌을 줘요.
// 하늘에 떠 있는 작은 먼지: 앞으로 흘러와서 속도감을 줘요.
const DUST = 140;
function dustField() {
  const pos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    pos[i * 3] = rand(-50, 50);
    pos[i * 3 + 1] = rand(-3, 30);
    pos[i * 3 + 2] = rand(-90, 0);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  return new Points(geo, new PointsMaterial({ color: 0x8f877a, size: 2, sizeAttenuation: false }));
}

function floorGrid() {
  const y = -4;
  const near = -0.5;
  const far = -100;
  const half = 60;
  const along: number[] = [];
  for (let x = -half; x <= half; x += CELL) along.push(x, y, near, x, y, far);
  const across: number[] = [];
  for (let z = near; z >= far - CELL; z -= CELL) across.push(-half, y, z, half, y, z);
  const line = (pts: number[]) => {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(pts), 3));
    return new LineSegments(geo, new LineBasicMaterial({ color: GRID }));
  };
  const g = new Group();
  g.add(line(along), line(across));
  return g;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function kindDefs(): Record<Kind, KindDef> {
  const make = (geo: BufferGeometry, o: Omit<KindDef, "geo" | "edges">): KindDef => ({
    geo,
    edges: new EdgesGeometry(geo, 1),
    ...o,
  });
  return {
    cube: make(new BoxGeometry(1.9, 1.9, 1.9), { radius: 1.6, hp: 1, speed: 1, points: 10, hurts: true, color: PAPER }),
    spike: make(new TetrahedronGeometry(1.4), { radius: 1.35, hp: 1, speed: 1.55, points: 20, hurts: true, color: PAPER }),
    rock: make(new IcosahedronGeometry(2.3, 0), { radius: 2.3, hp: 3, speed: 0.7, points: 40, hurts: true, color: 0xe9e2d4 }),
    ring: make(new TorusGeometry(1.2, 0.36, 6, 14), { radius: 1.6, hp: 1, speed: 1.15, points: 50, hurts: false, color: ACCENT }),
  };
}

export class Shooter {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 0.1, 120);
  private grid: Group;
  private dust = dustField();
  private defs = kindDefs();
  private bitGeo = new TetrahedronGeometry(0.35);
  private bitEdges = new EdgesGeometry(this.bitGeo);
  private inkMat = new LineBasicMaterial({ color: INK });
  private bitMats = { paper: new MeshLambertMaterial({ color: PAPER, flatShading: true }), accent: new MeshLambertMaterial({ color: ACCENT, flatShading: true }) };

  private things: Thing[] = [];
  private bits: Bit[] = [];
  private tracers: Tracer[] = [];

  private status: Status = "ready";
  private score = 0;
  private lives = LIVES;
  private wave = 1;
  private kills = 0;
  private combo = 0;
  private banner: string | null = null;
  private bannerT = 0;

  private spawnT = 1;
  private cool = 0;
  private shake = 0;
  private time = 0;
  private aim = new Vector2(0, 0); // 조준점 (-1~1)
  private look = new Vector2(0, 0); // 카메라가 살짝 따라 도는 정도
  private dirty = true;
  private raf = 0;
  private last = 0;

  onHud: (h: Hud) => void = () => {};
  onSound: (s: Sound) => void = () => {};
  onHurt: () => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(PAPER);

    this.scene.background = new Color(PAPER);
    // 멀리 있는 도형은 종이색 안개 속에서 천천히 나타나요.
    this.scene.fog = new Fog(PAPER, 30, 70);
    this.scene.add(new HemisphereLight(0xffffff, 0xcfc6b6, 2.2));
    const sun = new DirectionalLight(0xffffff, 1.1);
    sun.position.set(3, 6, 4);
    this.scene.add(sun);

    // 바닥 모눈: 앞으로 흘러서 날아가는 느낌을 줘요.
    this.grid = floorGrid();
    this.scene.add(this.grid, this.dust);

    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---- 바깥에서 부르는 것들 ----

  resize(w: number, h: number) {
    if (w < 1 || h < 1) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  hud(): Hud {
    return {
      status: this.status,
      score: this.score,
      lives: this.lives,
      wave: this.wave,
      mult: this.mult(),
      banner: this.banner,
    };
  }

  getStatus() {
    return this.status;
  }

  // 클릭·스페이스 한 번으로: 시작 / 계속 / 새 게임
  primary() {
    if (this.status === "ready") this.status = "play";
    else if (this.status === "paused") this.status = "play";
    else if (this.status === "over") {
      this.reset();
      this.status = "play";
    } else this.status = "paused";
    this.last = performance.now();
    this.emit();
  }

  pause() {
    if (this.status !== "play") return;
    this.status = "paused";
    this.emit();
  }

  restart() {
    this.reset();
    this.emit();
  }

  setAim(x: number, y: number) {
    this.aim.set(x, y);
  }

  // x, y: 화면 위치 (-1~1, 위가 +1). 하는 중이 아니면 false.
  shoot(x: number, y: number): boolean {
    if (this.status !== "play" || this.cool > 0) return this.status === "play";
    this.cool = COOLDOWN;
    this.aim.set(x, y);
    this.camera.updateMatrixWorld();
    const origin = this.camera.position.clone();
    const dir = new Vector3(x, y, 0.5).unproject(this.camera).sub(origin).normalize();
    const ray = new Ray(origin, dir);

    let best: Thing | null = null;
    let bestD = Infinity;
    const hitAt = new Vector3();
    const sphere = new Sphere();
    const p = new Vector3();
    for (const t of this.things) {
      sphere.set(t.group.position, t.def.radius);
      if (!ray.intersectSphere(sphere, p)) continue;
      const d = p.distanceTo(origin);
      if (d < bestD) {
        bestD = d;
        best = t;
        hitAt.copy(p);
      }
    }

    // 총알 자국: 화면 아래 오른쪽 총구에서 맞은 곳(또는 먼 곳)까지 짧게 선을 그어요.
    const end = best ? hitAt : origin.clone().addScaledVector(dir, 60);
    const muzzle = new Vector3(0.55, -0.55, -1).applyMatrix4(this.camera.matrixWorld);
    this.addTracer(muzzle, end);
    this.onSound("shoot");

    if (best) this.damage(best);
    else this.combo = 0;
    this.emit();
    return true;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    for (const t of this.things) t.mat.dispose();
    for (const tr of this.tracers) {
      tr.line.geometry.dispose();
      tr.mat.dispose();
    }
    for (const d of Object.values(this.defs)) {
      d.geo.dispose();
      d.edges.dispose();
    }
    this.dust.geometry.dispose();
    (this.dust.material as Material).dispose();
    this.bitGeo.dispose();
    this.bitEdges.dispose();
    this.inkMat.dispose();
    this.bitMats.paper.dispose();
    this.bitMats.accent.dispose();
    this.grid.traverse((o) => {
      if (o instanceof LineSegments) {
        o.geometry.dispose();
        (o.material as Material).dispose();
      }
    });
    this.renderer.dispose();
  }

  // ---- 안쪽 ----

  private mult() {
    return Math.min(MAX_MULT, 1 + Math.floor(this.combo / COMBO_STEP));
  }

  private emit() {
    this.dirty = true;
    this.onHud(this.hud());
  }

  private reset() {
    for (const t of this.things) this.removeThing(t);
    for (const b of this.bits) this.scene.remove(b.group);
    for (const tr of this.tracers) {
      this.scene.remove(tr.line);
      tr.line.geometry.dispose();
      tr.mat.dispose();
    }
    this.things = [];
    this.bits = [];
    this.tracers = [];
    this.status = "ready";
    this.score = 0;
    this.lives = LIVES;
    this.wave = 1;
    this.kills = 0;
    this.combo = 0;
    this.banner = null;
    this.spawnT = 1;
    this.shake = 0;
  }

  private outlined(geo: BufferGeometry, edges: EdgesGeometry, mat: Material) {
    const g = new Group();
    // 면을 살짝 뒤로 밀어서 테두리 선이 면에 묻히지 않게 해요.
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = 1;
    mat.polygonOffsetUnits = 1;
    g.add(new Mesh(geo, mat));
    g.add(new LineSegments(edges, this.inkMat));
    return g;
  }

  private pickKind(): Kind {
    const w: [Kind, number][] = [
      ["cube", 50],
      ["spike", 14 + this.wave * 4],
      ["rock", 8 + this.wave * 3],
      ["ring", this.lives < LIVES ? 7 : 4],
    ];
    let r = Math.random() * w.reduce((s, [, n]) => s + n, 0);
    for (const [k, n] of w) {
      r -= n;
      if (r < 0) return k;
    }
    return "cube";
  }

  private spawn() {
    const kind = this.pickKind();
    const def = this.defs[kind];
    const mat = new MeshLambertMaterial({ color: def.color, flatShading: true });
    const group = this.outlined(def.geo, def.edges, mat);

    // 나타나는 깊이에서 화면 안쪽 어딘가 → 내 앞 가까운 곳으로 날아와요.
    const halfH = -SPAWN_Z * Math.tan((FOV * Math.PI) / 360);
    const halfW = halfH * this.camera.aspect;
    // 바닥(y=-4) 아래에서는 나오지 않게 해요.
    group.position.set(rand(-0.8, 0.8) * halfW, rand(-0.04, 0.6) * halfH, SPAWN_Z);
    const aspect = Math.min(this.camera.aspect, 1.8);
    const target = new Vector3(rand(-0.75, 0.75) * aspect, rand(-0.55, 0.55), 0);
    const speed = (11 + this.wave * 1.5) * def.speed * rand(0.9, 1.1);
    const vel = target.sub(group.position).normalize().multiplyScalar(speed);
    group.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));

    this.scene.add(group);
    this.things.push({
      kind,
      def,
      group,
      mat,
      vel,
      spin: new Vector3(rand(-2, 2), rand(-2, 2), rand(-1, 1)),
      hp: def.hp,
      flash: 0,
    });
  }

  private removeThing(t: Thing) {
    this.scene.remove(t.group);
    t.mat.dispose();
  }

  private damage(t: Thing) {
    t.hp -= 1;
    this.combo += 1;
    if (t.hp > 0) {
      t.flash = 0.12;
      t.vel.multiplyScalar(0.85); // 맞으면 살짝 밀려요
      this.score += 5 * this.mult();
      this.onSound("hit");
      return;
    }
    this.things = this.things.filter((x) => x !== t);
    this.removeThing(t);
    this.burst(t.group.position, t.kind === "ring" ? "accent" : "paper", t.kind === "rock" ? 14 : 8);
    this.score += t.def.points * this.mult();
    if (t.kind === "ring" && this.lives < LIVES) {
      this.lives += 1;
      this.onSound("life");
      this.showBanner("목숨 +1");
    } else this.onSound("break");

    if (t.def.hurts) {
      this.kills += 1;
      if (this.kills >= KILLS_PER_WAVE * this.wave) {
        this.wave += 1;
        this.score += 100 * (this.wave - 1);
        this.onSound("wave");
        this.showBanner(`웨이브 ${this.wave}`);
      }
    }
  }

  private showBanner(text: string) {
    this.banner = text;
    this.bannerT = 1.4;
  }

  private burst(at: Vector3, color: "paper" | "accent", n: number) {
    for (let i = 0; i < n; i++) {
      const g = this.outlined(this.bitGeo, this.bitEdges, this.bitMats[color]);
      g.position.copy(at);
      const v = new Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(4, 10));
      this.scene.add(g);
      this.bits.push({ group: g, vel: v, spin: new Vector3(rand(-8, 8), rand(-8, 8), 0), life: 0.7, max: 0.7 });
    }
  }

  private addTracer(from: Vector3, to: Vector3) {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array([from.x, from.y, from.z, to.x, to.y, to.z]), 3));
    const mat = new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.9, fog: false });
    const line = new Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, mat, life: 0.12 });
  }

  private hurt() {
    this.lives -= 1;
    this.combo = 0;
    this.shake = 0.3;
    this.onHurt();
    if (this.lives <= 0) {
      this.status = "over";
      this.onSound("over");
    } else this.onSound("hurt");
  }

  private update(dt: number) {
    this.time += dt;
    this.cool = Math.max(0, this.cool - dt);

    // 웨이브가 오를수록 자주 나와요.
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawn();
      if (this.wave >= 3 && Math.random() < Math.min(0.35, this.wave * 0.04)) this.spawn();
      this.spawnT = Math.max(0.42, 1.55 - this.wave * 0.12) * rand(0.75, 1.25);
    }

    let changed = false;
    for (const t of [...this.things]) {
      t.group.position.addScaledVector(t.vel, dt);
      t.group.rotation.x += t.spin.x * dt;
      t.group.rotation.y += t.spin.y * dt;
      t.group.rotation.z += t.spin.z * dt;
      if (t.flash > 0) {
        t.flash -= dt;
        t.mat.color.setHex(t.flash > 0 ? ACCENT : t.def.color);
      }
      if (t.group.position.z > REACH_Z) {
        this.things = this.things.filter((x) => x !== t);
        this.removeThing(t);
        if (t.def.hurts) {
          this.hurt();
          changed = true;
          if (this.status === "over") break;
        }
      }
    }

    for (const b of [...this.bits]) {
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.group);
        this.bits = this.bits.filter((x) => x !== b);
        continue;
      }
      b.vel.y -= 9 * dt;
      b.group.position.addScaledVector(b.vel, dt);
      b.group.rotation.x += b.spin.x * dt;
      b.group.rotation.y += b.spin.y * dt;
      b.group.scale.setScalar(b.life / b.max);
    }

    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) {
        this.banner = null;
        changed = true;
      }
    }

    // 가로줄만 앞으로 흘러요 (모눈 한 칸 = CELL).
    this.grid.children[1].position.z = (this.time * (8 + this.wave)) % CELL;

    const dp = this.dust.geometry.attributes.position as BufferAttribute;
    const dz = (8 + this.wave) * dt;
    for (let i = 0; i < DUST; i++) {
      const z = dp.getZ(i) + dz;
      dp.setZ(i, z > 0 ? z - 90 : z);
    }
    dp.needsUpdate = true;

    if (changed) this.emit();
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;

    const playing = this.status === "play";
    if (playing) this.update(dt);

    // 총알 자국은 멈춘 뒤에도 마저 사라지게 해요.
    for (const tr of [...this.tracers]) {
      tr.life -= dt;
      tr.mat.opacity = Math.max(0, tr.life / 0.12) * 0.9;
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        tr.mat.dispose();
        this.tracers = this.tracers.filter((x) => x !== tr);
      }
    }

    // 조준하는 쪽으로 카메라가 아주 살짝 돌아요. 부딪히면 흔들려요.
    this.look.lerp(this.aim, Math.min(1, dt * 6));
    this.camera.rotation.set(this.look.y * 0.06, -this.look.x * 0.08, 0);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const s = this.shake * 0.5;
      this.camera.position.set(rand(-s, s), rand(-s, s), 0);
    } else this.camera.position.set(0, 0, 0);

    if (playing || this.dirty || this.tracers.length || this.shake > 0) {
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
  };
}

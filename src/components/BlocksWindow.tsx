import { useEffect, useRef, useState } from "react";
import { Builder } from "../lib/blocks";
import { downloadJson, loadGridPref, loadStored, readJson, store, storeGridPref } from "../lib/blocksFile";
import { DEFAULT_SIZE, PLATE_SIZES, type Kind, type Tool } from "../lib/blocksModel";
import { downloadCanvasPng } from "../lib/canvas";
import { useBlocksPointer } from "../lib/useBlocksPointer";
import ConfirmModal from "./ConfirmModal";
import Swatches from "./Swatches";

const COLORS = [
  "#c8443a", "#e2725b", "#f2c14e", "#5e9e6e", "#3f6fb5", "#8cc3e8",
  "#f5f2ea", "#a5a19a", "#2e2e30", "#8a5a3b", "#dcc9a3", "#e8a3b6",
];

// 블록 크기 (가로 × 세로 돌기 수). ↻ 로 90도 돌려요.
type Size = readonly [w: number, d: number];
const SIZES: Size[] = [
  [1, 1], [1, 2], [1, 3], [1, 4], [1, 6], [2, 2], [2, 3], [2, 4], [2, 6],
];
const START_SIZE = SIZES.find(([w, d]) => w === 2 && d === 4)!;

const TOOLS: { id: Tool; icon: string; label: string; title: string }[] = [
  { id: "place", icon: "🧱", label: "놓기", title: "놓기 · 누른 곳에 블록을 끼워요" },
  { id: "select", icon: "👆", label: "선택", title: "선택 · 눌러서 고르고 끌어서 옮겨요 (Shift+클릭으로 여러 개)" },
  { id: "remove", icon: "🧽", label: "빼기", title: "빼기 · 누른 블록을 빼요 (우클릭도 빼기)" },
  { id: "paint", icon: "🪣", label: "칠하기", title: "칠하기 · 누른 블록을 지금 색으로 바꿔요" },
  { id: "pick", icon: "💧", label: "스포이드", title: "스포이드 · 누른 블록의 모양과 색을 집어요" },
];

const KINDS: { id: Kind; label: string }[] = [
  { id: "brick", label: "브릭 (높은 블록)" },
  { id: "plate", label: "플레이트 (얇은 판)" },
  { id: "tile", label: "타일 (돌기 없는 얇은 판)" },
];

// 블록 종류를 옆에서 본 모양으로 그려요.
const KindIcon = ({ kind }: { kind: Kind }) => {
  const h = kind === "brick" ? 9 : 4;
  const y = 14 - h;
  return (
    <svg width="18" height="16" viewBox="0 0 18 16" aria-hidden>
      {kind !== "tile" && (
        <>
          <rect x="3.5" y={y - 2.5} width="4" height="2.5" fill="currentColor" />
          <rect x="10.5" y={y - 2.5} width="4" height="2.5" fill="currentColor" />
        </>
      )}
      <rect x="1.75" y={y} width="14.5" height={h} rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
};

export default function BlocksWindow({ active }: { active: boolean }) {
  const viewRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const builder = useRef<Builder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const [tool, setTool] = useState<Tool>("place");
  const [kind, setKind] = useState<Kind>("brick");
  const [size, setSize] = useState<Size>(START_SIZE);
  const [color, setColor] = useState(COLORS[0]);
  const [rotated, setRotated] = useState(false);
  const [count, setCount] = useState(0);
  const [canUndo, setCanUndo] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [plateN, setPlateN] = useState(DEFAULT_SIZE);
  // 판을 줄여서 빠지는 블록이 있을 때 확인: 바꿀 크기와 빠지는 블록 수
  const [confirmSize, setConfirmSize] = useState<{ to: number; lost: number } | null>(null);
  const [grid, setGrid] = useState(loadGridPref);
  const [selCount, setSelCount] = useState(0);
  const [menu, setMenu] = useState(false);
  // 도움말 줄에 잠깐 띄우는 알림 (불러오기 결과 등)
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const modalOpen = !!confirmSize || confirmClear;

  // 3D 판 만들기 · 저장된 작품 불러오기 · 창 크기 따라가기
  useEffect(() => {
    const canvas = canvasRef.current;
    const view = viewRef.current;
    if (!canvas || !view) return;
    let b: Builder;
    try {
      b = new Builder(canvas);
    } catch {
      setFailed(true);
      return;
    }
    builder.current = b;
    b.onChange = (n, undo) => {
      setCount(n);
      setCanUndo(undo);
      setPlateN(b.plateSize());
      store(b.save());
    };
    b.onSelect = setSelCount;
    // 스포이드: 집은 모양·색으로 바꾸고 놓기 도구로. Builder 에는 아래 useEffect 들이 다시 알려 줘요.
    b.onPick = (spec, rot) => {
      setTool("place");
      setKind(spec.kind);
      setColor(spec.color);
      setRotated(rot);
      const s = SIZES.find(([w, d]) => w === spec.w && d === spec.d);
      if (s) setSize(s);
    };
    b.load(loadStored());
    const ro = new ResizeObserver(() => b.resize(view.clientWidth, view.clientHeight));
    ro.observe(view);
    b.resize(view.clientWidth, view.clientHeight);
    return () => {
      ro.disconnect();
      b.dispose();
      builder.current = null;
    };
  }, []);

  useEffect(() => builder.current?.setTool(tool), [tool]);
  useEffect(() => {
    const [w, d] = size;
    builder.current?.setSpec({ kind, w, d, color });
  }, [kind, size, color]);
  useEffect(() => builder.current?.setRotated(rotated), [rotated]);
  useEffect(() => {
    builder.current?.setGrid(grid);
    storeGridPref(grid);
  }, [grid]);

  const choosePlate = (to: number) => {
    const b = builder.current;
    if (!b || to === b.plateSize()) return;
    const lost = b.lostIfResized(to);
    if (lost > 0) setConfirmSize({ to, lost });
    else b.setPlateSize(to);
  };

  // 키보드: R 돌리기, T 기준 돌기 바꾸기, Ctrl/⌘+Z 되돌리기. 고른 블록이 있으면 Delete 빼기, Esc 해제, 방향키 한 칸 옮기기.
  // 맨 앞 창일 때만 받아요.
  useEffect(() => {
    if (!active) return;
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (modalOpen) return;
      const b = builder.current;
      const k = e.key.toLowerCase();
      const arrows: Record<string, "up" | "down" | "left" | "right"> = { arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right" };
      if ((e.metaKey || e.ctrlKey) && k === "z") b?.undo();
      else if (k === "r" && !e.metaKey && !e.ctrlKey) setRotated((r) => !r);
      else if (k === "t" && !e.metaKey && !e.ctrlKey) b?.nextAnchor();
      else if (selCount && (k === "delete" || k === "backspace")) b?.deleteSelection();
      else if (selCount && k === "escape") b?.clearSelection();
      else if (selCount && arrows[k]) b?.nudge(arrows[k]);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [active, selCount, modalOpen]);

  // 저장 메뉴: 바깥을 누르거나 Esc 면 닫혀요.
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menu]);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 3500);
    return () => clearTimeout(t);
  }, [note]);

  const pointer = useBlocksPointer(builder, tool, () => setRotated((r) => !r));

  const savePng = () => {
    const b = builder.current;
    if (b) downloadCanvasPng(b.snapshot(), "블록");
    setMenu(false);
  };

  // 작품 파일: 판 크기와 블록 목록을 JSON 으로 저장해요. 불러오기로 그대로 되살려요.
  const saveJson = () => {
    setMenu(false);
    if (builder.current) downloadJson(builder.current.save());
  };

  const openJson = async (file: File) => {
    try {
      const { saved, skipped } = await readJson(file);
      setTool("place");
      builder.current?.importSaved(saved);
      setNote(`「${file.name}」 불러옴 · 블록 ${saved.pieces.length}개${skipped ? ` (읽을 수 없는 ${skipped}개 뺌)` : ""} · ↶ 로 되돌릴 수 있어요`);
    } catch {
      setNote("작품 파일(JSON)을 읽을 수 없어요.");
    }
  };

  return (
    <div className="blocks">
      <Swatches
        className="paint__colors blocks__colors"
        colors={COLORS}
        selected={tool === "remove" || tool === "pick" ? null : color}
        onPick={(c) => {
          setColor(c);
          if (tool === "remove" || tool === "pick") setTool("place");
        }}
      />
      <div className="blocks__plate">
        <span className="blocks__plate-lbl">판</span>
        <div className="seg" role="radiogroup" aria-label="바닥판 크기">
          {PLATE_SIZES.map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={plateN === n}
              className={`seg__btn ${plateN === n ? "is-on" : ""}`}
              onClick={() => choosePlate(n)}
              title={`바닥판 ${n} × ${n}`}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="seg">
          <button
            className={`seg__btn ${grid ? "is-on" : ""}`}
            onClick={() => setGrid((g) => !g)}
            aria-pressed={grid}
            title="2×2 칸마다 반투명 격자선 보이기"
          >
            ▦ 격자
          </button>
        </div>
      </div>
      <div className="paint__actions blocks__actions">
        <button className="btn btn--icon btn--undo" onClick={() => builder.current?.undo()} disabled={!canUndo} aria-label="되돌리기" title="되돌리기 (Ctrl/⌘+Z)">
          ↶
        </button>
        <button className="btn btn--icon" onClick={() => setConfirmClear(true)} disabled={!count} aria-label="전부 지우기" title="전부 지우기">
          🗑
        </button>
        <div className="blocks__save" ref={menuRef}>
          <button
            className="btn btn--icon btn--primary"
            onClick={() => setMenu((m) => !m)}
            aria-haspopup="menu"
            aria-expanded={menu}
            aria-label="저장·불러오기"
            title="저장·불러오기"
          >
            💾<span className="paint__lbl"> 저장 ▾</span>
          </button>
          {menu && (
            <div className="blocks__menu" role="menu">
              <button role="menuitem" onClick={savePng}>
                🖼 그림으로 저장 <small>PNG</small>
              </button>
              <button role="menuitem" onClick={saveJson} disabled={!count}>
                📄 작품 파일로 저장 <small>JSON</small>
              </button>
              <hr />
              <button
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  fileRef.current?.click();
                }}
              >
                📂 작품 파일 불러오기…
              </button>
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void openJson(f);
            }}
          />
        </div>
      </div>

      <div className="rail blocks__rail" role="toolbar" aria-label="블록 도구">
        <div className="seg" role="radiogroup" aria-label="도구">
          {TOOLS.map((t) => (
            <button key={t.id} role="radio" aria-checked={tool === t.id} className={`seg__btn ${tool === t.id ? "is-on" : ""}`} onClick={() => setTool(t.id)} aria-label={t.label} title={t.title}>
              {t.icon}
            </button>
          ))}
        </div>
        <div className="seg">
          <button
            className={`seg__btn ${rotated ? "is-on" : ""}`}
            onClick={() => setRotated((r) => !r)}
            aria-pressed={rotated}
            aria-label="90도 돌리기"
            title="90도 돌리기 (R 또는 휠 누르기)"
          >
            ↻
          </button>
          <button className="seg__btn" onClick={() => builder.current?.nextAnchor()} aria-label="기준 돌기 바꾸기" title="기준 돌기 바꾸기 (T) · 손에 든 블록의 어느 돌기를 커서에 맞출지">
            ◎
          </button>
        </div>
        <div className="seg" role="radiogroup" aria-label="블록 종류">
          {KINDS.map((k) => (
            <button
              key={k.id}
              role="radio"
              aria-checked={kind === k.id}
              className={`seg__btn ${kind === k.id ? "is-on" : ""}`}
              onClick={() => {
                setKind(k.id);
                setTool("place");
              }}
              aria-label={k.label}
              title={k.label}
            >
              <KindIcon kind={k.id} />
            </button>
          ))}
        </div>
        <div className="seg blocks__sizes" role="radiogroup" aria-label="블록 크기">
          {SIZES.map((s) => (
            <button
              key={`${s[0]}x${s[1]}`}
              role="radio"
              aria-checked={size === s}
              className={`seg__btn ${size === s ? "is-on" : ""}`}
              onClick={() => {
                setSize(s);
                setTool("place");
              }}
              aria-label={`${s[0]} × ${s[1]}`}
              title={`${s[0]} × ${s[1]}`}
            >
              {s[0]}×{s[1]}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={viewRef}
        className={`blocks__view is-${tool}`}
        // 작품 파일(JSON)을 끌어다 놓아도 불러와요.
        onDragOver={(e) => {
          if ([...e.dataTransfer.items].some((i) => i.kind === "file")) e.preventDefault();
        }}
        onDrop={(e) => {
          const f = e.dataTransfer.files[0];
          if (!f) return;
          e.preventDefault();
          void openJson(f);
        }}
      >
        <canvas ref={canvasRef} {...pointer} aria-label="블록 조립 판. 누르면 블록을 놓고, 휠을 누른 채 끌면 돌려봐요." />
        {failed && <p className="blocks__fail">이 브라우저에서는 3D를 그릴 수 없어요.</p>}
      </div>

      <p className="bricks__help blocks__help">
        {note ??
          (tool === "select"
            ? "클릭: 고르기 · Shift+클릭: 여러 개 · 끌기: 옮기기 · 방향키: 한 칸 · Delete: 빼기 · Esc: 해제 · 휠 끌기: 돌려보기"
            : "클릭: 지금 도구 · 우클릭: 빼기 · 휠 끌기: 돌려보기 · 휠 누르기·R: 블록 돌리기 · T: 기준 돌기 · 우클릭 끌기: 화면 옮기기 · 휠: 확대")}
        {!note && (
          <span className="blocks__count">
            {" "}· 블록 {count}개{selCount ? ` · 고른 블록 ${selCount}개` : ""}
          </span>
        )}
      </p>

      {confirmSize && (
        <ConfirmModal
          title="판 줄이기"
          confirmLabel="줄이기"
          onConfirm={() => {
            builder.current?.setPlateSize(confirmSize.to);
            setConfirmSize(null);
          }}
          onCancel={() => setConfirmSize(null)}
        >
          <p>
            판을 {confirmSize.to} × {confirmSize.to}
            {confirmSize.to === 16 ? "으로" : "로"} 줄이면 바깥에 있는 블록 {confirmSize.lost}개가 빠져요.
          </p>
          <p className="modal__hint">줄인 뒤에도 ↶ 되돌리기로 되살릴 수 있어요.</p>
        </ConfirmModal>
      )}
      {confirmClear && (
        <ConfirmModal
          title="전부 지우기"
          confirmLabel="지우기"
          onConfirm={() => {
            builder.current?.clear();
            setConfirmClear(false);
          }}
          onCancel={() => setConfirmClear(false)}
        >
          <p>만든 블록을 전부 뺄까요?</p>
          <p className="modal__hint">뺀 뒤에도 ↶ 되돌리기로 되살릴 수 있어요.</p>
        </ConfirmModal>
      )}
    </div>
  );
}

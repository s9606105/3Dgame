/**
 * MODULE: ui/editor
 * Purpose: Top-down grid editor for player-made levels (terrain, mechanisms, colour links).
 * Use case: editor.open() from the title, the level picker or the in-game bar; onPlay hands the
 *           level to the game for a test run; a level can be shared only after its maker clears it.
 *
 * Works with mouse and touch through pointer events. The draft autosaves to localStorage
 * (best effort: private mode or blocked storage just means no autosave).
 */

import { submitUrl } from '../game/gallery';
import { t } from '../i18n/i18n';
import {
  type CustomLevel,
  type CustomObj,
  GRID,
  LINKED,
  type ObjKind,
  BELT_SPEED,
  TFAN_SECONDS,
  TIMER_SECONDS,
  Tile,
  emptyLevel,
  encodeLevel,
  parseLevel,
  problems,
} from '../sim/custom';

type TileTool = { kind: 'tile'; tile: Tile } | { kind: 'erase' };
type Tool = TileTool | { kind: 'obj'; obj: ObjKind };

interface ToolDef {
  id: string;
  label: string;
  tip: string;
  tool: Tool;
}

const TOOLS: ToolDef[] = [
  { id: 'floor', label: t('地面'), tip: t('可以走的地面'), tool: { kind: 'tile', tile: Tile.Floor } },
  { id: 'step', label: t('矮台'), tip: t('高 1.2 公尺，跳得上去'), tool: { kind: 'tile', tile: Tile.Step } },
  { id: 'cliff', label: t('高台'), tip: t('高 2.4 公尺，要踩著回聲才上得去'), tool: { kind: 'tile', tile: Tile.Cliff } },
  { id: 'tower', label: t('高塔'), tip: t('高 7 公尺，要靠風扇'), tool: { kind: 'tile', tile: Tile.Tower } },
  { id: 'crumble', label: t('碎石'), tip: t('踩上去一下就掉'), tool: { kind: 'tile', tile: Tile.Crumble } },
  { id: 'erase', label: t('橡皮擦'), tip: t('先擦物件，再擦地形'), tool: { kind: 'erase' } },
  { id: 'spawn', label: t('起點'), tip: t('玩家出生的地方（面向上方）'), tool: { kind: 'obj', obj: 'spawn' } },
  { id: 'goal', label: t('終點'), tip: t('走到這裡就過關'), tool: { kind: 'obj', obj: 'goal' } },
  { id: 'plate', label: t('壓力板'), tip: t('有重量時啟動同顏色的機關'), tool: { kind: 'obj', obj: 'plate' } },
  { id: 'switch', label: t('開關'), tip: t('踩一下切換開或關'), tool: { kind: 'obj', obj: 'switch' } },
  { id: 'timer', label: t('計時板'), tip: t('離開後還會維持 {n} 秒', { n: TIMER_SECONDS }), tool: { kind: 'obj', obj: 'timer' } },
  { id: 'door', label: t('門'), tip: t('同顏色壓力板全部啟動才開；再點一次可旋轉'), tool: { kind: 'obj', obj: 'door' } },
  { id: 'idoor', label: t('反向門'), tip: t('平常開著，壓力板啟動時關上'), tool: { kind: 'obj', obj: 'idoor' } },
  { id: 'fan', label: t('風扇'), tip: t('把你吹上高塔；沒有同色壓力板就一直轉'), tool: { kind: 'obj', obj: 'fan' } },
  { id: 'pad', label: t('彈跳墊'), tip: t('彈到約 3.8 公尺高'), tool: { kind: 'obj', obj: 'pad' } },
  { id: 'portal', label: t('星門'), tip: t('同顏色兩個一組，互相傳送'), tool: { kind: 'obj', obj: 'portal' } },
  { id: 'box', label: t('箱子'), tip: t('可以拿起來搬（G 鍵），能壓板子、當台階'), tool: { kind: 'obj', obj: 'box' } },
  { id: 'belt', label: t('輸送帶'), tip: t('把人和箱子往箭頭方向送（每秒 {n} 公尺）；再點一次換方向；有同色壓力板時，壓住才會轉', { n: BELT_SPEED }), tool: { kind: 'obj', obj: 'belt' } },
  { id: 'lift', label: t('升降台'), tip: t('上下來回 2.4 公尺，能載你上高台；有同色壓力板時，壓住才會動'), tool: { kind: 'obj', obj: 'lift' } },
  { id: 'tfan', label: t('計時風扇'), tip: t('吹 {n} 秒、停 {n} 秒，每一輪從頭計時；回聲要抓準節奏', { n: TFAN_SECONDS }), tool: { kind: 'obj', obj: 'tfan' } },
];

const LINK_CSS = ['#ffc94a', '#ff6fae', '#8f7dff', '#5df2a0'];
const LINK_NAMES = ['黃', '粉', '紫', '綠'].map((c) => t('{c}色', { c: t(c) }));
/** Same shapes as the 3D emblems, so colour-blind makers can match groups. */
const LINK_SHAPES = ['○', '△', '□', '◇'];
const TILE_CSS: Record<number, string> = {
  [Tile.Floor]: '#8fd17a',
  [Tile.Step]: '#c9b28a',
  [Tile.Cliff]: '#9a8fb0',
  [Tile.Tower]: '#6d6488',
  [Tile.Crumble]: '#e3c48f',
};
const TILE_LABEL: Record<number, string> = { [Tile.Step]: '1.2', [Tile.Cliff]: '2.4', [Tile.Tower]: '7' };
const DRAFT_KEY = 'echo-isles-editor-draft';
const UNDO_MAX = 60;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage blocked: no autosave */
  }
}

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export class Editor {
  private readonly screen = $('editor-screen');
  private readonly canvas = $<HTMLCanvasElement>('ed-canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly status = $('ed-status');
  private readonly nameInput = $<HTMLInputElement>('ed-name');
  private readonly hintInput = $<HTMLInputElement>('ed-hint');
  private readonly echoSelect = $<HTMLSelectElement>('ed-echoes');
  private readonly shareBox = $<HTMLInputElement>('ed-share-url');
  private lv: CustomLevel = emptyLevel();
  private tool: ToolDef = TOOLS[0]!;
  private color = 0;
  private undo: string[] = [];
  private painting = false;
  private lastCell = -1;
  /** JSON of the last version the maker cleared; sharing requires the current one to match. */
  private cleared: string | null = null;
  private px = 0;
  onPlay: (lv: CustomLevel) => void = () => undefined;
  onExit: () => void = () => undefined;

  constructor() {
    const saved = load(DRAFT_KEY);
    if (saved) {
      try {
        const d = JSON.parse(saved) as { lv: unknown; cleared?: string | null };
        this.lv = parseLevel(d.lv);
        this.cleared = typeof d.cleared === 'string' ? d.cleared : null;
      } catch {
        this.lv = emptyLevel();
      }
    }
    this.buildTools();
    this.buildColors();
    this.canvas.addEventListener('pointerdown', (e) => this.down(e));
    this.canvas.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', () => this.up());
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('resize', () => this.isOpen && this.layout());
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        this.doUndo();
      }
    });
    this.nameInput.addEventListener('input', () => this.edit(() => (this.lv.name = this.nameInput.value), false));
    this.hintInput.addEventListener('input', () => this.edit(() => (this.lv.hint = this.hintInput.value), false));
    this.echoSelect.addEventListener('change', () => this.edit(() => (this.lv.echoes = Number(this.echoSelect.value))));
    $('ed-undo').addEventListener('click', () => this.doUndo());
    $('ed-clear').addEventListener('click', () => this.edit(() => (this.lv = emptyLevel())));
    $('ed-play').addEventListener('click', () => this.play());
    $('ed-share').addEventListener('click', () => void this.share());
    $('ed-submit').addEventListener('click', () => void this.submit());
    $('ed-exit').addEventListener('click', () => {
      this.close();
      this.onExit();
    });
  }

  get isOpen(): boolean {
    return !this.screen.hidden;
  }

  /** Opens the editor, optionally replacing the draft (e.g. remixing a friend's level). */
  open(lv?: CustomLevel): void {
    if (lv) {
      this.pushUndo();
      this.lv = structuredClone(lv);
      this.cleared = null;
      this.save();
    }
    this.nameInput.value = this.lv.name;
    this.hintInput.value = this.lv.hint;
    this.echoSelect.value = String(this.lv.echoes);
    this.shareBox.hidden = true;
    this.screen.hidden = false;
    document.exitPointerLock?.();
    this.layout();
  }

  close(): void {
    this.screen.hidden = true;
  }

  get level(): CustomLevel {
    return structuredClone(this.lv);
  }

  /** Called by the game when the maker reaches the goal in a test run of `lv`. */
  markCleared(lv: CustomLevel): void {
    if (JSON.stringify(lv) === JSON.stringify(this.lv)) {
      this.cleared = JSON.stringify(this.lv);
      this.save();
    }
  }

  get isCleared(): boolean {
    return this.cleared === JSON.stringify(this.lv);
  }

  private play(): void {
    const p = problems(this.lv);
    if (p.length) {
      this.renderStatus();
      this.status.classList.remove('shake');
      void this.status.offsetWidth;
      this.status.classList.add('shake');
      return;
    }
    this.close();
    this.onPlay(this.level);
  }

  /**
   * Copies (or shows) the share link. Only for levels their maker has cleared, so every shared
   * link is known to be beatable.
   */
  async share(): Promise<void> {
    if (!this.isCleared) {
      this.renderStatus(t('分享前要先按「試玩」自己通關一次，確定這關過得了。'));
      return;
    }
    const url = `${location.origin}${location.pathname}#L=${await encodeLevel(this.lv)}`;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: t('回聲島自訂關卡'), text: t('來玩我做的回聲島關卡「{name}」！', { name: this.lv.name }), url });
        return;
      }
      await navigator.clipboard.writeText(url);
      this.renderStatus(t('關卡連結已複製，貼給朋友吧！'));
    } catch {
      this.renderStatus(t('複製失敗，請手動複製下面的連結：'));
    }
    this.shareBox.value = url;
    this.shareBox.hidden = false;
    this.shareBox.select();
  }

  /** Opens a prefilled GitHub issue that submits this level to the gallery. */
  async submit(): Promise<void> {
    if (!this.isCleared) {
      this.renderStatus(t('投稿前要先按「試玩」自己通關一次，確定這關過得了。'));
      return;
    }
    const url = submitUrl(this.lv.name, await encodeLevel(this.lv));
    const w = window.open(url, '_blank', 'noopener');
    this.renderStatus(w ? t('已開啟 GitHub 投稿頁（需要 GitHub 帳號），送出後等版主審核。') : t('瀏覽器擋住了新分頁，請允許彈出視窗後再按一次。'));
  }

  // ------------------------------------------------------------------ editing

  private buildTools(): void {
    const box = $('ed-tools');
    const groups: [string, ToolDef[]][] = [
      [t('地形'), TOOLS.slice(0, 6)],
      [t('物件'), TOOLS.slice(6)],
    ];
    for (const [title, defs] of groups) {
      const h = document.createElement('div');
      h.className = 'ed-group';
      h.textContent = title;
      box.append(h);
      for (const t of defs) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ed-tool';
        b.dataset.tool = t.id;
        b.title = t.tip;
        b.textContent = t.label;
        b.addEventListener('click', () => {
          this.tool = t;
          this.refreshTools();
          this.renderStatus();
        });
        box.append(b);
      }
    }
    this.refreshTools();
  }

  private buildColors(): void {
    const box = $('ed-colors');
    LINK_CSS.forEach((css, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ed-color';
      b.style.background = css;
      b.textContent = LINK_SHAPES[i]!;
      b.setAttribute('aria-label', `${LINK_NAMES[i]}（${LINK_SHAPES[i]}）`);
      b.addEventListener('click', () => {
        this.color = i;
        this.refreshTools();
      });
      box.append(b);
    });
  }

  private refreshTools(): void {
    for (const b of document.querySelectorAll<HTMLButtonElement>('.ed-tool')) {
      b.classList.toggle('on', b.dataset.tool === this.tool.id);
    }
    document.querySelectorAll<HTMLButtonElement>('.ed-color').forEach((b, i) => b.classList.toggle('on', i === this.color));
  }

  private pushUndo(): void {
    this.undo.push(JSON.stringify(this.lv));
    if (this.undo.length > UNDO_MAX) this.undo.shift();
  }

  private doUndo(): void {
    const prev = this.undo.pop();
    if (!prev) return;
    this.lv = JSON.parse(prev) as CustomLevel;
    this.nameInput.value = this.lv.name;
    this.hintInput.value = this.lv.hint;
    this.echoSelect.value = String(this.lv.echoes);
    this.save();
    this.draw();
  }

  /** Wraps a change: snapshot for undo (unless typing), persist, redraw. */
  private edit(fn: () => void, undoable = true): void {
    if (undoable) this.pushUndo();
    fn();
    if (!undoable) return this.save();
    this.nameInput.value = this.lv.name;
    this.hintInput.value = this.lv.hint;
    this.echoSelect.value = String(this.lv.echoes);
    this.save();
    this.draw();
  }

  private save(): void {
    store(DRAFT_KEY, JSON.stringify({ lv: this.lv, cleared: this.cleared }));
    this.renderStatus();
  }

  private cellAt(e: PointerEvent): number {
    const r = this.canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * GRID);
    const z = Math.floor(((e.clientY - r.top) / r.height) * GRID);
    return x < 0 || z < 0 || x >= GRID || z >= GRID ? -1 : z * GRID + x;
  }

  private down(e: PointerEvent): void {
    const cell = this.cellAt(e);
    if (cell < 0) return;
    e.preventDefault();
    this.canvas.setPointerCapture?.(e.pointerId);
    this.pushUndo();
    this.painting = true;
    this.lastCell = -1;
    this.apply(cell, e.button === 2 ? { kind: 'erase' } : this.tool.tool, true);
  }

  private move(e: PointerEvent): void {
    if (!this.painting) return;
    const cell = this.cellAt(e);
    // Only terrain and the eraser paint while dragging; objects are placed one per click.
    const t = e.buttons === 2 ? { kind: 'erase' as const } : this.tool.tool;
    if (cell >= 0 && cell !== this.lastCell && t.kind !== 'obj') this.apply(cell, t, false);
  }

  private up(): void {
    if (!this.painting) return;
    this.painting = false;
    this.save();
  }

  private apply(cell: number, tool: Tool, first: boolean): void {
    this.lastCell = cell;
    const x = cell % GRID;
    const z = Math.floor(cell / GRID);
    const objs = this.lv.objs;
    const here = objs.findIndex((o) => o.x === x && o.z === z);
    if (tool.kind === 'erase') {
      if (here >= 0) objs.splice(here, 1);
      else this.lv.tiles[cell] = Tile.Empty;
    } else if (tool.kind === 'tile') {
      this.lv.tiles[cell] = tool.tile;
      // Objects cannot sit on crumbling tiles.
      if (tool.tile === Tile.Crumble && here >= 0) objs.splice(here, 1);
    } else if (first) {
      this.place(x, z, tool.obj, here);
    }
    this.draw();
  }

  private place(x: number, z: number, k: ObjKind, here: number): void {
    const objs = this.lv.objs;
    const cur = here >= 0 ? objs[here]! : null;
    if (cur && (k === 'door' || k === 'idoor' || k === 'belt') && cur.k === k && cur.c === this.color) {
      cur.r = (cur.r + 1) % (k === 'belt' ? 4 : 2); // click again to rotate
      return;
    }
    if (here >= 0) objs.splice(here, 1);
    if (k === 'spawn' || k === 'goal') this.lv.objs = this.lv.objs.filter((o) => o.k !== k);
    if (k === 'portal') {
      const same = this.lv.objs.filter((o) => o.k === 'portal' && o.c === this.color);
      if (same.length >= 2) this.lv.objs.splice(this.lv.objs.indexOf(same[0]!), 1);
    }
    if (this.lv.objs.length >= 80) {
      this.renderStatus(t('物件太多了（最多 80 個）'));
      return;
    }
    if (this.lv.tiles[z * GRID + x] === Tile.Empty) this.lv.tiles[z * GRID + x] = Tile.Floor;
    if (this.lv.tiles[z * GRID + x] === Tile.Crumble) this.lv.tiles[z * GRID + x] = Tile.Floor;
    this.lv.objs.push({ k, x, z, c: LINKED.has(k) ? this.color : 0, r: 0 });
  }

  // ------------------------------------------------------------------ drawing

  private renderStatus(msg?: string): void {
    const p = problems(this.lv);
    const tip = `${this.tool.label}：${this.tool.tip}${LINKED.has((this.tool.tool as { obj?: ObjKind }).obj ?? 'spawn') ? t('（目前 {c}）', { c: LINK_NAMES[this.color]! }) : ''}`;
    const state = p.length ? `⚠ ${p.map((x) => t(x)).join(t('、'))}` : this.isCleared ? t('✓ 你已通關，可以分享') : t('分享前要先試玩並通關一次');
    this.status.textContent = msg ?? `${state}　·　${tip}`;
    this.status.classList.toggle('warn', p.length > 0 && !msg);
    ($('ed-share') as HTMLButtonElement).classList.toggle('ready', this.isCleared);
    ($('ed-submit') as HTMLButtonElement).classList.toggle('ready', this.isCleared);
  }

  private layout(): void {
    const wrap = this.canvas.parentElement!;
    const size = Math.floor(Math.min(wrap.clientWidth, wrap.clientHeight));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.style.width = `${size}px`;
    this.canvas.style.height = `${size}px`;
    this.canvas.width = Math.round(size * dpr);
    this.canvas.height = Math.round(size * dpr);
    this.px = this.canvas.width / GRID;
    this.draw();
    this.renderStatus();
  }

  private draw(): void {
    const g = this.ctx;
    const s = this.px;
    if (!s) return;
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.fillStyle = '#2b2550';
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    for (let z = 0; z < GRID; z++) {
      for (let x = 0; x < GRID; x++) {
        const t = this.lv.tiles[z * GRID + x]!;
        const X = x * s;
        const Y = z * s;
        if (t === Tile.Empty) {
          g.fillStyle = 'rgba(255,255,255,0.12)';
          g.beginPath();
          g.arc(X + s / 2, Y + s / 2, s * 0.05, 0, Math.PI * 2);
          g.fill();
          continue;
        }
        g.fillStyle = TILE_CSS[t]!;
        g.fillRect(X + 1, Y + 1, s - 2, s - 2);
        if (t === Tile.Crumble) {
          g.strokeStyle = 'rgba(90,60,30,0.6)';
          g.lineWidth = Math.max(1, s * 0.04);
          g.beginPath();
          g.moveTo(X + s * 0.2, Y + s * 0.3);
          g.lineTo(X + s * 0.5, Y + s * 0.5);
          g.lineTo(X + s * 0.4, Y + s * 0.8);
          g.moveTo(X + s * 0.5, Y + s * 0.5);
          g.lineTo(X + s * 0.85, Y + s * 0.4);
          g.stroke();
        }
        const label = TILE_LABEL[t];
        if (label) {
          g.fillStyle = 'rgba(255,255,255,0.75)';
          g.font = `600 ${Math.round(s * 0.24)}px system-ui, sans-serif`;
          g.textAlign = 'right';
          g.textBaseline = 'top';
          g.fillText(label, X + s - 3, Y + 3);
        }
      }
    }
    for (const o of this.lv.objs) this.drawObj(o);
  }

  /** Colour-group shape on a linked object, matching the in-game emblem. */
  private drawShape(o: CustomObj, color: string): void {
    const g = this.ctx;
    const s = this.px;
    const cx = o.x * s + s / 2;
    const cy = o.z * s + s / 2;
    const r = s * 0.14;
    g.fillStyle = color;
    g.beginPath();
    const k = o.c % 4;
    if (k === 0) g.arc(cx, cy, r, 0, Math.PI * 2);
    else {
      const pts = k === 1 ? [[0, -1.15], [1, 0.6], [-1, 0.6]] : k === 2 ? [[-0.85, -0.85], [0.85, -0.85], [0.85, 0.85], [-0.85, 0.85]] : [[0, -1.2], [0.75, 0], [0, 1.2], [-0.75, 0]];
      pts.forEach(([x, y], i) => (i ? g.lineTo(cx + x! * r, cy + y! * r) : g.moveTo(cx + x! * r, cy + y! * r)));
      g.closePath();
    }
    g.fill();
  }

  private drawObj(o: CustomObj): void {
    const g = this.ctx;
    const s = this.px;
    const cx = o.x * s + s / 2;
    const cy = o.z * s + s / 2;
    const col = LINK_CSS[o.c]!;
    const glyph = (text: string, color: string, scale = 0.5) => {
      g.fillStyle = color;
      g.font = `800 ${Math.round(s * scale)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, cx, cy + s * 0.02);
    };
    g.lineWidth = Math.max(2, s * 0.08);
    switch (o.k) {
      case 'spawn':
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(cx, cy, s * 0.34, 0, Math.PI * 2);
        g.fill();
        glyph(t('起'), '#ff7a3d', 0.4);
        break;
      case 'goal':
        g.fillStyle = '#fff3c4';
        g.beginPath();
        g.arc(cx, cy, s * 0.36, 0, Math.PI * 2);
        g.fill();
        glyph('★', '#ffb300', 0.5);
        break;
      case 'plate':
      case 'timer':
        g.fillStyle = col;
        g.fillRect(cx - s * 0.32, cy - s * 0.32, s * 0.64, s * 0.64);
        if (o.k === 'timer') {
          g.strokeStyle = '#ffffff';
          g.beginPath();
          g.arc(cx, cy, s * 0.44, 0, Math.PI * 2);
          g.stroke();
        }
        break;
      case 'switch':
        g.fillStyle = col;
        g.beginPath();
        g.arc(cx, cy, s * 0.34, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(cx, cy, s * 0.1, 0, Math.PI * 2);
        g.fill();
        break;
      case 'door':
      case 'idoor': {
        g.fillStyle = col;
        const w = o.r === 0 ? s * 0.96 : s * 0.24;
        const h = o.r === 0 ? s * 0.24 : s * 0.96;
        g.fillRect(cx - w / 2, cy - h / 2, w, h);
        g.strokeStyle = 'rgba(40,30,70,0.8)';
        g.lineWidth = Math.max(1, s * 0.04);
        g.strokeRect(cx - w / 2, cy - h / 2, w, h);
        if (o.k === 'idoor') glyph('✕', '#2a2440', 0.3);
        break;
      }
      case 'fan':
        g.strokeStyle = col;
        g.beginPath();
        g.arc(cx, cy, s * 0.36, 0, Math.PI * 2);
        g.stroke();
        glyph('↑', col, 0.5);
        break;
      case 'pad':
        g.fillStyle = '#5df2a0';
        g.fillRect(cx - s * 0.32, cy - s * 0.32, s * 0.64, s * 0.64);
        glyph('⇧', '#1f6b45', 0.45);
        break;
      case 'box':
        g.fillStyle = '#c98f4f';
        g.fillRect(cx - s * 0.34, cy - s * 0.34, s * 0.68, s * 0.68);
        g.strokeStyle = '#7a5226';
        g.lineWidth = Math.max(1, s * 0.05);
        g.strokeRect(cx - s * 0.34, cy - s * 0.34, s * 0.68, s * 0.68);
        g.beginPath();
        g.moveTo(cx - s * 0.34, cy - s * 0.34);
        g.lineTo(cx + s * 0.34, cy + s * 0.34);
        g.stroke();
        break;
      case 'portal':
        g.strokeStyle = col;
        g.beginPath();
        g.ellipse(cx, cy, s * 0.26, s * 0.38, 0, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.fill();
        break;
      case 'belt':
        g.fillStyle = '#4a4560';
        g.fillRect(cx - s * 0.46, cy - s * 0.46, s * 0.92, s * 0.92);
        g.strokeStyle = col;
        g.lineWidth = Math.max(1, s * 0.05);
        g.strokeRect(cx - s * 0.46, cy - s * 0.46, s * 0.92, s * 0.92);
        glyph(['↑', '→', '↓', '←'][o.r % 4]!, col, 0.55);
        break;
      case 'lift':
        g.fillStyle = '#d8d2ee';
        g.fillRect(cx - s * 0.4, cy - s * 0.4, s * 0.8, s * 0.8);
        g.strokeStyle = col;
        g.lineWidth = Math.max(2, s * 0.07);
        g.strokeRect(cx - s * 0.4, cy - s * 0.4, s * 0.8, s * 0.8);
        glyph('⇕', '#2a2440', 0.45);
        break;
      case 'tfan':
        g.strokeStyle = col;
        g.setLineDash([s * 0.12, s * 0.08]);
        g.beginPath();
        g.arc(cx, cy, s * 0.36, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
        glyph('↑', col, 0.5);
        break;
    }
    // Belts carry an arrow where the shape would go; their colour is the border.
    if (LINKED.has(o.k) && o.k !== 'door' && o.k !== 'idoor' && o.k !== 'belt') this.drawShape(o, o.k === 'switch' || o.k === 'fan' || o.k === 'tfan' || o.k === 'portal' ? '#ffffff' : '#2a2440');
    if (o.k === 'door' || o.k === 'idoor') this.drawShape(o, '#2a2440');
  }
}

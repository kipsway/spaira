import { useCallback, useEffect, useRef, useState } from 'react';
import { Portal } from '@/components/Portal';
import {
  Brush,
  Circle,
  Eraser,
  Minus,
  PaintBucket,
  Pipette,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import './DrawingEditor.css';

export type DrawTool =
  | 'brush'
  | 'eraser'
  | 'fill'
  | 'line'
  | 'circle'
  | 'rect'
  | 'text'
  | 'eyedropper';

const PALETTE = [
  '#ffffff',
  '#a855f7',
  '#d946ef',
  '#38bdf8',
  '#34d399',
  '#fbbf24',
  '#fb7185',
  '#ef4444',
];

const SIZE = 720;

export interface LiveStrokeSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  size: number;
  opacity: number;
  isEraser: boolean;
}

export interface RemoteCursor {
  memberId: string;
  nickname: string;
  colorHex: string;
  x: number;
  y: number;
  updatedAt: number;
}

interface DrawingEditorProps {
  initialImageUrl?: string;
  defaultColor?: string;
  isSharedCanvas?: boolean;
  remoteCursors?: RemoteCursor[];
  onEmitStrokeBatch?: (segments: LiveStrokeSegment[], cursor: { x: number; y: number }) => void;
  registerRemoteStrokeHandler?: (handler: (segments: LiveStrokeSegment[]) => void) => void;
  onClose: () => void;
  onSave: (blob: Blob) => Promise<void>;
}

function hexToRgba(hex: string, alpha: number): [number, number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b, Math.round(alpha * 255)];
}

export function DrawingEditor({
  initialImageUrl,
  defaultColor = '#a855f7',
  isSharedCanvas = false,
  remoteCursors = [],
  onEmitStrokeBatch,
  registerRemoteStrokeHandler,
  onClose,
  onSave,
}: DrawingEditorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const historyRef = useRef<ImageData[]>([]);
  const historyIdxRef = useRef<number>(-1);
  const snapshotBeforeShapeRef = useRef<ImageData | null>(null);
  const strokeBatchRef = useRef<LiveStrokeSegment[]>([]);
  const lastFlushRef = useRef<number>(0);

  const [tool, setTool] = useState<DrawTool>('brush');
  const [color, setColor] = useState(defaultColor);
  const [brushSize, setBrushSize] = useState(8);
  const [opacity, setOpacity] = useState(1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [saving, setSaving] = useState(false);

  const drawingRef = useRef(false);
  const startPtRef = useRef<{ x: number; y: number } | null>(null);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  const syncHistoryFlags = () => {
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(historyIdxRef.current < historyRef.current.length - 1);
  };

  const pushHistory = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const snap = ctx.getImageData(0, 0, SIZE, SIZE);
    const trimmed = historyRef.current.slice(0, historyIdxRef.current + 1);
    trimmed.push(snap);
    if (trimmed.length > 25) trimmed.shift();
    historyRef.current = trimmed;
    historyIdxRef.current = trimmed.length - 1;
    syncHistoryFlags();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.fillStyle = '#050507';
    ctx.fillRect(0, 0, SIZE, SIZE);

    if (initialImageUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.drawImage(img, 0, 0, SIZE, SIZE);
        pushHistory();
      };
      img.onerror = () => pushHistory();
      img.src = initialImageUrl;
    } else {
      pushHistory();
    }
  }, [initialImageUrl, pushHistory]);

  const handleUndo = () => {
    const canvas = canvasRef.current;
    if (!canvas || historyIdxRef.current <= 0) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    historyIdxRef.current -= 1;
    ctx.putImageData(historyRef.current[historyIdxRef.current], 0, 0);
    syncHistoryFlags();
  };

  const handleRedo = () => {
    const canvas = canvasRef.current;
    if (!canvas || historyIdxRef.current >= historyRef.current.length - 1) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    historyIdxRef.current += 1;
    ctx.putImageData(historyRef.current[historyIdxRef.current], 0, 0);
    syncHistoryFlags();
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.fillStyle = '#050507';
    ctx.fillRect(0, 0, SIZE, SIZE);
    pushHistory();
  };

  const toCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * SIZE,
      y: ((clientY - rect.top) / rect.height) * SIZE,
    };
  };

  const floodFill = (startX: number, startY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const x0 = Math.floor(startX);
    const y0 = Math.floor(startY);
    if (x0 < 0 || y0 < 0 || x0 >= SIZE || y0 >= SIZE) return;

    const imgData = ctx.getImageData(0, 0, SIZE, SIZE);
    const data = imgData.data;
    const startIdx = (y0 * SIZE + x0) * 4;
    const targetR = data[startIdx];
    const targetG = data[startIdx + 1];
    const targetB = data[startIdx + 2];
    const targetA = data[startIdx + 3];

    const [fillR, fillG, fillB, fillA] = hexToRgba(color, opacity);
    if (
      Math.abs(targetR - fillR) < 4 &&
      Math.abs(targetG - fillG) < 4 &&
      Math.abs(targetB - fillB) < 4 &&
      Math.abs(targetA - fillA) < 4
    ) {
      return;
    }

    const stack: number[] = [x0, y0];
    const visited = new Uint8Array(SIZE * SIZE);
    const tol = 28;

    while (stack.length > 0) {
      const y = stack.pop()!;
      const x = stack.pop()!;
      const pos = y * SIZE + x;
      if (visited[pos]) continue;
      visited[pos] = 1;

      const idx = pos * 4;
      if (
        Math.abs(data[idx] - targetR) > tol ||
        Math.abs(data[idx + 1] - targetG) > tol ||
        Math.abs(data[idx + 2] - targetB) > tol
      ) {
        continue;
      }

      data[idx] = fillR;
      data[idx + 1] = fillG;
      data[idx + 2] = fillB;
      data[idx + 3] = fillA;

      if (x > 0) stack.push(x - 1, y);
      if (x < SIZE - 1) stack.push(x + 1, y);
      if (y > 0) stack.push(x, y - 1);
      if (y < SIZE - 1) stack.push(x, y + 1);
    }

    ctx.putImageData(imgData, 0, 0);
    pushHistory();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const pt = toCoords(e.clientX, e.clientY);

    if (tool === 'eyedropper') {
      const pixel = ctx.getImageData(Math.floor(pt.x), Math.floor(pt.y), 1, 1).data;
      const hex = `#${[pixel[0], pixel[1], pixel[2]]
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')}`;
      setColor(hex);
      setTool('brush');
      return;
    }

    if (tool === 'fill') {
      floodFill(pt.x, pt.y);
      return;
    }

    if (tool === 'text') {
      const label = window.prompt('Введите текст для холста:');
      if (label && label.trim()) {
        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.fillStyle = color;
        ctx.font = `600 ${Math.max(22, brushSize * 3)}px -apple-system, sans-serif`;
        ctx.fillText(label.trim(), pt.x, pt.y);
        ctx.restore();
        pushHistory();
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    startPtRef.current = pt;
    lastPtRef.current = pt;

    if (tool === 'line' || tool === 'circle' || tool === 'rect') {
      snapshotBeforeShapeRef.current = ctx.getImageData(0, 0, SIZE, SIZE);
    } else {
      ctx.save();
      ctx.globalAlpha = tool === 'eraser' ? 1 : opacity;
      ctx.fillStyle = tool === 'eraser' ? '#050507' : color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, brushSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current || !startPtRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const pt = toCoords(e.clientX, e.clientY);

    if (tool === 'brush' || tool === 'eraser') {
      const seg: LiveStrokeSegment = {
        x1: lastPtRef.current.x,
        y1: lastPtRef.current.y,
        x2: pt.x,
        y2: pt.y,
        color,
        size: brushSize,
        opacity: tool === 'eraser' ? 1 : opacity,
        isEraser: tool === 'eraser',
      };

      ctx.save();
      ctx.globalAlpha = seg.opacity;
      ctx.strokeStyle = seg.isEraser ? '#050507' : seg.color;
      ctx.lineWidth = seg.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      const midX = (seg.x1 + seg.x2) / 2;
      const midY = (seg.y1 + seg.y2) / 2;
      ctx.quadraticCurveTo(seg.x1, seg.y1, midX, midY);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();
      ctx.restore();

      if (isSharedCanvas && onEmitStrokeBatch) {
        strokeBatchRef.current.push(seg);
        const now = Date.now();
        if (now - lastFlushRef.current >= 50) {
          onEmitStrokeBatch(strokeBatchRef.current, pt);
          strokeBatchRef.current = [];
          lastFlushRef.current = now;
        }
      }

      lastPtRef.current = pt;
      return;
    }

    if (snapshotBeforeShapeRef.current) {
      ctx.putImageData(snapshotBeforeShapeRef.current, 0, 0);
      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.strokeStyle = color;
      ctx.lineWidth = brushSize;
      ctx.lineCap = 'round';
      const s = startPtRef.current;

      if (tool === 'line') {
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      } else if (tool === 'rect') {
        ctx.strokeRect(s.x, s.y, pt.x - s.x, pt.y - s.y);
      } else if (tool === 'circle') {
        const radius = Math.hypot(pt.x - s.x, pt.y - s.y);
        ctx.beginPath();
        ctx.arc(s.x, s.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    if (isSharedCanvas && onEmitStrokeBatch && strokeBatchRef.current.length > 0 && lastPtRef.current) {
      onEmitStrokeBatch(strokeBatchRef.current, lastPtRef.current);
      strokeBatchRef.current = [];
    }
    drawingRef.current = false;
    startPtRef.current = null;
    lastPtRef.current = null;
    snapshotBeforeShapeRef.current = null;
    pushHistory();
  };

  // Register handler for incoming remote strokes on shared canvas
  useEffect(() => {
    if (!isSharedCanvas || !registerRemoteStrokeHandler) return;
    registerRemoteStrokeHandler((segments: LiveStrokeSegment[]) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      for (const seg of segments) {
        ctx.save();
        ctx.globalAlpha = seg.opacity;
        ctx.strokeStyle = seg.isEraser ? '#050507' : seg.color;
        ctx.lineWidth = seg.size;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.stroke();
        ctx.restore();
      }
    });
  }, [isSharedCanvas, registerRemoteStrokeHandler]);

  const handleSave = async () => {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    setSaving(true);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))),
          'image/webp',
          0.88
        );
      });
      await onSave(blob);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Portal>
      <div className="draw-editor">
      <div className="draw-editor-top">
        <button type="button" className="draw-editor-icon-btn" onClick={onClose} aria-label="Закрыть">
          <X size={18} />
        </button>

        <div className="draw-editor-btn-group">
          <button
            type="button"
            className="draw-editor-icon-btn"
            onClick={handleUndo}
            disabled={!canUndo}
            aria-label="Undo"
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="draw-editor-icon-btn"
            onClick={handleRedo}
            disabled={!canRedo}
            aria-label="Redo"
          >
            <Redo2 size={17} />
          </button>
          <button
            type="button"
            className="draw-editor-icon-btn"
            onClick={handleClear}
            aria-label="Очистить холст"
          >
            <Trash2 size={17} />
          </button>
        </div>

        <button type="button" className="draw-editor-save" onClick={handleSave} disabled={saving}>
          {saving ? '...' : 'Сохранить'}
        </button>
      </div>

      <div className="draw-editor-stage">
        <div className="draw-canvas-box">
          <canvas
            ref={canvasRef}
            width={SIZE}
            height={SIZE}
            className="draw-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
          {isSharedCanvas &&
            remoteCursors.map((cursor) => (
              <div
                key={cursor.memberId}
                style={{
                  position: 'absolute',
                  left: `${(cursor.x / SIZE) * 100}%`,
                  top: `${(cursor.y / SIZE) * 100}%`,
                  transform: 'translate(-50%, -50%)',
                  pointerEvents: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    backgroundColor: cursor.colorHex,
                    boxShadow: `0 0 8px ${cursor.colorHex}`,
                  }}
                />
                <span
                  style={{
                    fontSize: '0.625rem',
                    color: '#ffffff',
                    background: 'rgba(0,0,0,0.65)',
                    padding: '1px 5px',
                    borderRadius: 9999,
                  }}
                >
                  {cursor.nickname}
                </span>
              </div>
            ))}
        </div>
      </div>

      <div className="draw-toolbar">
        <div className="draw-tools-scroll">
          {(
            [
              ['brush', Brush, 'Кисть'],
              ['eraser', Eraser, 'Ластик'],
              ['fill', PaintBucket, 'Заливка'],
              ['line', Minus, 'Линия'],
              ['circle', Circle, 'Круг'],
              ['rect', Square, 'Прямоугольник'],
              ['text', Type, 'Текст'],
              ['eyedropper', Pipette, 'Пипетка'],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              className={`draw-tool-btn ${tool === id ? 'draw-tool-btn--active' : ''}`}
              onClick={() => setTool(id)}
              aria-label={label}
            >
              <Icon size={17} />
            </button>
          ))}
        </div>

        <div className="draw-sliders">
          <label className="draw-slider-item">
            <span>Толщина</span>
            <input
              type="range"
              min={2}
              max={40}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              style={{ flex: 1, accentColor: '#a855f7' }}
            />
          </label>
          <label className="draw-slider-item">
            <span>Прозр.</span>
            <input
              type="range"
              min={0.15}
              max={1}
              step={0.05}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
              style={{ flex: 1, accentColor: '#a855f7' }}
            />
          </label>
        </div>

        <div className="draw-colors-row">
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              className={`draw-color-chip ${color === c ? 'draw-color-chip--active' : ''}`}
              style={{ backgroundColor: c }}
              onClick={() => setColor(c)}
              aria-label={`Цвет ${c}`}
            />
          ))}
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            aria-label="Свой цвет"
            style={{
              width: 26,
              height: 26,
              borderRadius: '50%',
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'transparent',
              padding: 0,
            }}
          />
        </div>
      </div>
    </div>
    </Portal>
  );
}

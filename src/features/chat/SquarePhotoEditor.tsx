import { useCallback, useEffect, useRef, useState } from 'react';
import { Brush, Crop, RotateCw, Sparkles, Type, Undo2, X } from 'lucide-react';
import { Portal } from '@/components/Portal';
import './SquarePhotoEditor.css';

export type PhotoFilter =
  | 'none'
  | 'noir'
  | 'sepia'
  | 'vivid'
  | 'fade'
  | 'cool'
  | 'warm'
  | 'dream';

const FILTERS: { id: PhotoFilter; label: string; css: string }[] = [
  { id: 'none', label: 'Оригинал', css: 'none' },
  { id: 'noir', label: 'Noir', css: 'grayscale(100%) contrast(135%)' },
  { id: 'sepia', label: 'Sepia', css: 'sepia(85%) contrast(105%)' },
  { id: 'vivid', label: 'Vivid', css: 'saturate(155%) contrast(110%)' },
  { id: 'fade', label: 'Fade', css: 'contrast(85%) brightness(108%) saturate(80%)' },
  { id: 'cool', label: 'Cool', css: 'hue-rotate(15deg) saturate(110%) brightness(102%)' },
  { id: 'warm', label: 'Warm', css: 'sepia(28%) saturate(130%) brightness(104%)' },
  { id: 'dream', label: 'Dream', css: 'blur(0.7px) brightness(112%) saturate(120%)' },
];

const BRUSH_COLORS = ['#ffffff', '#a855f7', '#d946ef', '#38bdf8', '#fbbf24', '#ef4444'];

interface Stroke {
  color: string;
  points: { x: number; y: number }[];
}

interface SquarePhotoEditorProps {
  file: File;
  onCancel: () => void;
  onConfirm: (webpBlob: Blob) => Promise<void>;
}

const CANVAS_SIZE = 720;

export function SquarePhotoEditor({ file, onCancel, onConfirm }: SquarePhotoEditorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [tab, setTab] = useState<'crop' | 'filter' | 'draw' | 'text'>('crop');
  const [filter, setFilter] = useState<PhotoFilter>('none');
  const [rotation, setRotation] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [brushColor, setBrushColor] = useState(BRUSH_COLORS[1]);
  const [caption, setCaption] = useState('');
  const [saving, setSaving] = useState(false);

  const draggingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      drawComposite();
    };
    img.src = url;
    return () => URL.revokeObjectURL(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const drawComposite = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    ctx.save();
    const activeFilter = FILTERS.find((f) => f.id === filter)?.css || 'none';
    ctx.filter = activeFilter;

    ctx.translate(CANVAS_SIZE / 2 + offset.x, CANVAS_SIZE / 2 + offset.y);
    ctx.rotate((rotation * Math.PI) / 180);

    const coverScale = Math.max(CANVAS_SIZE / img.width, CANVAS_SIZE / img.height) * zoom;
    const drawW = img.width * coverScale;
    const drawH = img.height * coverScale;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Draw freehand strokes on top
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 8;
    for (const s of strokes) {
      if (s.points.length < 2) continue;
      ctx.strokeStyle = s.color;
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Draw optional caption
    if (caption.trim()) {
      ctx.save();
      ctx.font = '600 32px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      const textWidth = Math.min(CANVAS_SIZE - 64, ctx.measureText(caption).width + 36);
      ctx.beginPath();
      ctx.roundRect((CANVAS_SIZE - textWidth) / 2, CANVAS_SIZE - 88, textWidth, 48, 24);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(caption.trim(), CANVAS_SIZE / 2, CANVAS_SIZE - 54, CANVAS_SIZE - 80);
      ctx.restore();
    }
  }, [caption, filter, offset.x, offset.y, rotation, strokes, zoom]);

  useEffect(() => {
    drawComposite();
  }, [drawComposite]);

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * CANVAS_SIZE,
      y: ((clientY - rect.top) / rect.height) * CANVAS_SIZE,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    const pt = toCanvasCoords(e.clientX, e.clientY);
    lastPointRef.current = pt;

    if (tab === 'draw') {
      setStrokes((prev) => [...prev, { color: brushColor, points: [pt] }]);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current || !lastPointRef.current) return;
    const pt = toCanvasCoords(e.clientX, e.clientY);

    if (tab === 'crop') {
      const dx = pt.x - lastPointRef.current.x;
      const dy = pt.y - lastPointRef.current.y;
      setOffset((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
      lastPointRef.current = pt;
    } else if (tab === 'draw') {
      setStrokes((prev) => {
        if (prev.length === 0) return prev;
        const next = [...prev];
        const last = next[next.length - 1];
        next[next.length - 1] = { ...last, points: [...last.points, pt] };
        return next;
      });
    }
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
    lastPointRef.current = null;
  };

  const handleExport = async () => {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    setSaving(true);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Export failed'))),
          'image/webp',
          0.86
        );
      });
      await onConfirm(blob);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Portal>
      <div className="photo-editor-overlay">
      <div className="photo-editor-top">
        <button type="button" className="photo-editor-icon-btn" onClick={onCancel} aria-label="Отмена">
          <X size={18} />
        </button>
        <div style={{ display: 'flex', gap: 8 }}>
          {tab === 'draw' && strokes.length > 0 && (
            <button
              type="button"
              className="photo-editor-icon-btn"
              onClick={() => setStrokes((prev) => prev.slice(0, -1))}
              aria-label="Отменить штрих"
            >
              <Undo2 size={17} />
            </button>
          )}
          <button
            type="button"
            className="photo-editor-icon-btn"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            aria-label="Повернуть на 90 градусов"
          >
            <RotateCw size={17} />
          </button>
        </div>
        <button
          type="button"
          className="photo-editor-send-btn"
          onClick={handleExport}
          disabled={saving}
        >
          {saving ? '...' : 'Отправить'}
        </button>
      </div>

      <div className="photo-editor-stage">
        <div className="photo-editor-canvas-wrap">
          <canvas
            ref={canvasRef}
            width={CANVAS_SIZE}
            height={CANVAS_SIZE}
            className="photo-editor-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
        </div>
      </div>

      <div className="photo-editor-controls">
        {tab === 'crop' && (
          <div className="photo-editor-row">
            <span style={{ fontSize: '0.75rem', color: '#a1a1aa' }}>Масштаб</span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              style={{ width: 180, accentColor: '#a855f7' }}
            />
          </div>
        )}

        {tab === 'filter' && (
          <div className="photo-editor-filters">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`photo-filter-chip ${filter === f.id ? 'photo-filter-chip--active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}

        {tab === 'draw' && (
          <div className="photo-editor-row">
            {BRUSH_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setBrushColor(c)}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  backgroundColor: c,
                  border: brushColor === c ? '2px solid #ffffff' : '2px solid transparent',
                }}
                aria-label={`Цвет ${c}`}
              />
            ))}
          </div>
        )}

        {tab === 'text' && (
          <div className="photo-editor-row">
            <input
              type="text"
              className="photo-caption-input"
              placeholder="Надпись поверх фото..."
              maxLength={40}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />
          </div>
        )}

        <div className="photo-editor-tabs">
          <button
            type="button"
            className={`photo-editor-tab ${tab === 'crop' ? 'photo-editor-tab--active' : ''}`}
            onClick={() => setTab('crop')}
          >
            <Crop size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Кадр
          </button>
          <button
            type="button"
            className={`photo-editor-tab ${tab === 'filter' ? 'photo-editor-tab--active' : ''}`}
            onClick={() => setTab('filter')}
          >
            <Sparkles size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Фильтр
          </button>
          <button
            type="button"
            className={`photo-editor-tab ${tab === 'draw' ? 'photo-editor-tab--active' : ''}`}
            onClick={() => setTab('draw')}
          >
            <Brush size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Кисть
          </button>
          <button
            type="button"
            className={`photo-editor-tab ${tab === 'text' ? 'photo-editor-tab--active' : ''}`}
            onClick={() => setTab('text')}
          >
            <Type size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Текст
          </button>
        </div>
      </div>
    </div>
    </Portal>
  );
}

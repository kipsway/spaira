import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Camera, RefreshCw, X } from 'lucide-react';
import { Portal } from '@/components/Portal';
import './CameraCaptureModal.css';

interface CameraCaptureModalProps {
  mode: 'photo' | 'video';
  onClose: () => void;
  onCapturePhoto: (blob: Blob) => void;
  onCaptureVideo: (blob: Blob, ext: string, contentType: string) => void;
}

export function CameraCaptureModal({
  mode,
  onClose,
  onCapturePhoto,
  onCaptureVideo,
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const shouldSendRef = useRef(true);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timerId: number | null = null;

    const startCamera = async () => {
      try {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode,
            width: { ideal: mode === 'photo' ? 1080 : 720 },
            height: { ideal: mode === 'photo' ? 1080 : 720 },
          },
          audio: mode === 'video',
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        if (mode === 'video') {
          const mimeCandidates = [
            'video/mp4;codecs=avc1',
            'video/mp4',
            'video/webm;codecs=vp9,opus',
            'video/webm;codecs=vp8,opus',
            'video/webm',
          ];
          const mimeType =
            mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

          const recorder = new MediaRecorder(
            stream,
            mimeType
              ? { mimeType, videoBitsPerSecond: 1_800_000, audioBitsPerSecond: 128_000 }
              : { videoBitsPerSecond: 1_800_000 }
          );

          chunksRef.current = [];
          shouldSendRef.current = true;

          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
          };

          recorder.onstop = () => {
            if (!shouldSendRef.current || chunksRef.current.length === 0) return;
            const actualMime = recorder.mimeType || mimeType || 'video/webm';
            const ext = actualMime.includes('mp4') ? 'mp4' : 'webm';
            const blob = new Blob(chunksRef.current, { type: actualMime });
            onCaptureVideo(blob, ext, actualMime);
          };

          recorder.start(250);
          recorderRef.current = recorder;
          setSeconds(0);
          timerId = window.setInterval(() => setSeconds((s) => s + 1), 1000);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? `Нет доступа к камере: ${err.message}`
            : 'Не удалось открыть камеру'
        );
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      if (timerId) window.clearInterval(timerId);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        shouldSendRef.current = false;
        recorderRef.current.stop();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [facingMode, mode, onCaptureVideo]);

  const handleTakePhoto = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;

    const size = Math.min(video.videoWidth, video.videoHeight, 1080);
    const sx = (video.videoWidth - Math.min(video.videoWidth, video.videoHeight)) / 2;
    const sy = (video.videoHeight - Math.min(video.videoWidth, video.videoHeight)) / 2;
    const cropDim = Math.min(video.videoWidth, video.videoHeight);

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user') {
      ctx.translate(size, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, sx, sy, cropDim, cropDim, 0, 0, size, size);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', 0.9)
    );
    if (blob) {
      onCapturePhoto(blob);
    }
  };

  const handleStopAndSendVideo = () => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      shouldSendRef.current = true;
      rec.stop();
    }
  };

  const handleCancel = () => {
    shouldSendRef.current = false;
    onClose();
  };

  const fmtTime = `00:${String(seconds).padStart(2, '0')}`;

  return (
    <Portal>
      <div className="camera-overlay">
        <div className="camera-top">
          <button type="button" className="camera-icon-btn" onClick={handleCancel} aria-label="Отмена">
            <X size={20} />
          </button>

          {mode === 'video' ? (
            <div className="camera-rec-pill">
              <span className="camera-rec-dot" />
              <span>{fmtTime}</span>
            </div>
          ) : (
            <span style={{ fontSize: '0.875rem', fontWeight: 700, color: '#a1a1aa' }}>
              Фото 1:1
            </span>
          )}

          <button
            type="button"
            className="camera-icon-btn"
            onClick={() => setFacingMode((f) => (f === 'user' ? 'environment' : 'user'))}
            aria-label="Переключить камеру"
          >
            <RefreshCw size={18} />
          </button>
        </div>

        <div className="camera-viewfinder">
          {error ? (
            <div className="camera-error">{error}</div>
          ) : (
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="camera-video"
              style={{
                transform: facingMode === 'user' ? 'scaleX(-1)' : undefined,
              }}
            />
          )}
        </div>

        <div className="camera-bottom">
          {mode === 'photo' ? (
            <button
              type="button"
              className="camera-shutter"
              onClick={handleTakePhoto}
              disabled={Boolean(error)}
              aria-label="Сделать фото"
            >
              <Camera size={26} />
            </button>
          ) : (
            <button
              type="button"
              className="camera-shutter"
              onClick={handleStopAndSendVideo}
              disabled={Boolean(error)}
              aria-label="Отправить видеокружок"
            >
              <ArrowUp size={26} />
            </button>
          )}
        </div>
      </div>
    </Portal>
  );
}

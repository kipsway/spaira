import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Camera, Pause, Play, RefreshCw, Trash2, X } from 'lucide-react';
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
  const videoStreamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const shouldSendRef = useRef(true);
  const isPausedRef = useRef(false);
  const facingRef = useRef<'user' | 'environment'>('user');
  const onCaptureVideoRef = useRef(onCaptureVideo);
  onCaptureVideoRef.current = onCaptureVideo;

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [isPaused, setIsPaused] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    facingRef.current = facingMode;
  }, [facingMode]);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  // 1. Persistent video recording pipeline (survives camera front/back switches!)
  useEffect(() => {
    if (mode !== 'video') return;

    let cancelled = false;
    let rafId = 0;
    let timerId = 0;

    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');

    const drawFrame = () => {
      if (cancelled) return;
      const vid = videoRef.current;
      if (ctx && vid && vid.readyState >= 2 && vid.videoWidth > 0 && !isPausedRef.current) {
        const cropDim = Math.min(vid.videoWidth, vid.videoHeight);
        const sx = (vid.videoWidth - cropDim) / 2;
        const sy = (vid.videoHeight - cropDim) / 2;

        ctx.save();
        if (facingRef.current === 'user') {
          ctx.translate(720, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(vid, sx, sy, cropDim, cropDim, 0, 0, 720, 720);
        ctx.restore();
      }
      rafId = requestAnimationFrame(drawFrame);
    };

    const startPersistentRecorder = async () => {
      try {
        // Acquire persistent audio stream once
        let audioTracks: MediaStreamTrack[] = [];
        try {
          const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (cancelled) {
            audioStream.getTracks().forEach((t) => t.stop());
            return;
          }
          audioStreamRef.current = audioStream;
          audioTracks = audioStream.getAudioTracks();
        } catch {
          // Proceed without audio if microphone permission denied
        }

        const canvasStream = canvas.captureStream(30);
        const combined = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);

        const mimeCandidates = [
          'video/mp4;codecs=avc1',
          'video/mp4',
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm',
        ];
        const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

        const recorder = new MediaRecorder(
          combined,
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
          onCaptureVideoRef.current(blob, ext, actualMime);
        };

        recorder.start(250);
        recorderRef.current = recorder;
        rafId = requestAnimationFrame(drawFrame);

        timerId = window.setInterval(() => {
          if (!isPausedRef.current) {
            setSeconds((s) => s + 1);
          }
        }, 1000);
      } catch (err) {
        setError(
          err instanceof Error
            ? `Ошибка записи: ${err.message}`
            : 'Не удалось запустить запись'
        );
      }
    };

    startPersistentRecorder();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (timerId) window.clearInterval(timerId);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        shouldSendRef.current = false;
        recorderRef.current.stop();
      }
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach((t) => t.stop());
        audioStreamRef.current = null;
      }
    };
  }, [mode]);

  // 2. Camera video feed (can switch front/back anytime WITHOUT restarting recorder!)
  useEffect(() => {
    let cancelled = false;

    const openVideoFeed = async () => {
      try {
        if (videoStreamRef.current) {
          videoStreamRef.current.getTracks().forEach((t) => t.stop());
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode,
            width: { ideal: mode === 'photo' ? 1080 : 720 },
            height: { ideal: mode === 'photo' ? 1080 : 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        videoStreamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? `Нет доступа к камере: ${err.message}`
            : 'Не удалось открыть камеру'
        );
      }
    };

    openVideoFeed();

    return () => {
      cancelled = true;
      if (videoStreamRef.current) {
        videoStreamRef.current.getTracks().forEach((t) => t.stop());
        videoStreamRef.current = null;
      }
    };
  }, [facingMode, mode]);

  const handleTakePhoto = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;

    const cropDim = Math.min(video.videoWidth, video.videoHeight);
    const size = Math.min(cropDim, 1080);
    const sx = (video.videoWidth - cropDim) / 2;
    const sy = (video.videoHeight - cropDim) / 2;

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

  const handleTogglePause = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      setIsPaused(true);
    } else if (rec.state === 'paused') {
      rec.resume();
      setIsPaused(false);
    }
  };

  const handleStopAndSendVideo = () => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      shouldSendRef.current = true;
      rec.stop();
    }
  };

  const handleDiscard = () => {
    shouldSendRef.current = false;
    chunksRef.current = [];
    onClose();
  };

  const fmtTime = `00:${String(seconds).padStart(2, '0')}`;

  return (
    <Portal>
      <div className="camera-overlay">
        <div className="camera-top">
          <button type="button" className="camera-icon-btn" onClick={handleDiscard} aria-label="Отмена">
            <X size={20} />
          </button>

          {mode === 'video' ? (
            <div className="camera-rec-pill">
              <span className={`camera-rec-dot ${isPaused ? 'camera-rec-dot--paused' : ''}`} />
              <span>{isPaused ? `Пауза · ${fmtTime}` : fmtTime}</span>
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
            <>
              <button
                type="button"
                className="camera-ctrl-btn camera-ctrl-btn--danger"
                onClick={handleDiscard}
                aria-label="Удалить запись"
              >
                <Trash2 size={20} />
              </button>

              <button
                type="button"
                className="camera-shutter"
                onClick={handleStopAndSendVideo}
                disabled={Boolean(error)}
                aria-label="Отправить видеокружок"
              >
                <ArrowUp size={26} />
              </button>

              <button
                type="button"
                className="camera-ctrl-btn"
                onClick={handleTogglePause}
                disabled={Boolean(error)}
                aria-label={isPaused ? 'Продолжить запись' : 'Пауза'}
              >
                {isPaused ? <Play size={20} /> : <Pause size={20} />}
              </button>
            </>
          )}
        </div>
      </div>
    </Portal>
  );
}

import { useEffect, useMemo } from 'react';

interface SandboxRunnerProps {
  htmlContent: string;
  runKey: number;
  onScore?: (score: number) => void;
}

/**
 * Strictly isolated sandbox for AI-generated mini-games.
 * Uses sandbox="allow-scripts" WITHOUT allow-same-origin and enforces CSP
 * blocking all network requests, cookies, and parent DOM access.
 */
export function SandboxRunner({ htmlContent, runKey, onScore }: SandboxRunnerProps) {
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; score?: unknown } | null;
      if (data && data.type === 'SPAIRA_SCORE' && typeof data.score === 'number' && Number.isFinite(data.score)) {
        onScore?.(data.score);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onScore]);

  const srcDoc = useMemo(() => {
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:;" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: #000000;
    color: #ffffff;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    display: flex;
    align-items: center;
    justify-content: center;
  }
</style>
</head>
<body>
${htmlContent}
</body>
</html>`;
  }, [htmlContent]);

  return (
    <iframe
      key={runKey}
      title="SPAIRA Sandbox"
      sandbox="allow-scripts"
      srcDoc={srcDoc}
      style={{
        width: '100%',
        height: '100%',
        border: 'none',
        backgroundColor: '#000000',
        borderRadius: 16,
      }}
    />
  );
}

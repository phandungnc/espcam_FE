import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

const RECORDING_FPS = 18

function getSupportedMimeType() {
  if (!window.MediaRecorder?.isTypeSupported) return ''

  return [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ].find(type => window.MediaRecorder.isTypeSupported(type)) || ''
}

function drawWatermark(ctx, canvas, text) {
  const label = text || 'PĐD'
  const padding = Math.max(10, Math.round(canvas.width * 0.015))
  const fontSize = Math.max(18, Math.round(canvas.width * 0.035))
  const radius = Math.round(fontSize * 0.45)

  ctx.save()
  ctx.font = `900 ${fontSize}px Arial, sans-serif`
  ctx.textBaseline = 'middle'

  const metrics = ctx.measureText(label)
  const boxW = Math.ceil(metrics.width + padding * 2)
  const boxH = Math.ceil(fontSize + padding)
  const x = canvas.width - boxW - padding
  const y = padding

  ctx.fillStyle = 'rgba(15, 23, 42, 0.48)'
  ctx.beginPath()
  if (ctx.roundRect) {
    ctx.roundRect(x, y, boxW, boxH, radius)
  } else {
    ctx.rect(x, y, boxW, boxH)
  }
  ctx.fill()

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
  ctx.lineWidth = 1
  ctx.stroke()

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
  ctx.fillText(label, x + padding, y + boxH / 2)
  ctx.restore()
}

const LiveView = forwardRef(function LiveView({ streamUrl, paused = false, watermarkText = 'PĐD' }, ref) {
  const imgRef = useRef(null)
  const canvasRef = useRef(null)
  const recorderRef = useRef(null)
  const chunksRef = useRef([])
  const drawTimerRef = useRef(null)
  const streamRef = useRef(null)

  const online = Boolean(streamUrl)
  const showStream = online && !paused

  function cleanupRecording() {
    if (drawTimerRef.current) {
      window.clearInterval(drawTimerRef.current)
      drawTimerRef.current = null
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop())
      streamRef.current = null
    }

    recorderRef.current = null
  }

  function drawFrame() {
    const img = imgRef.current
    const canvas = canvasRef.current
    if (!img || !canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  }

  async function startRecording() {
    if (recorderRef.current?.state === 'recording') return

    if (!window.MediaRecorder) {
      throw new Error('Trình duyệt không hỗ trợ MediaRecorder')
    }

    const img = imgRef.current
    const canvas = canvasRef.current
    if (!img || !canvas || !showStream) {
      throw new Error('Live stream chưa sẵn sàng')
    }

    if (!canvas.captureStream) {
      throw new Error('Trình duyệt không hỗ trợ canvas.captureStream')
    }

    if (!img.complete || !img.naturalWidth || !img.naturalHeight) {
      throw new Error('Ảnh stream chưa tải xong')
    }

    canvas.width = img.naturalWidth || 640
    canvas.height = img.naturalHeight || 480
    chunksRef.current = []

    try {
      drawFrame()
    } catch (error) {
      cleanupRecording()
      throw new Error(error?.name === 'SecurityError'
        ? 'Không ghi được canvas do lỗi CORS stream ESP32'
        : (error?.message || 'Không vẽ được frame để ghi video'))
    }

    const stream = canvas.captureStream(RECORDING_FPS)
    streamRef.current = stream

    const mimeType = getSupportedMimeType()
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)

    recorder.ondataavailable = event => {
      if (event.data?.size > 0) chunksRef.current.push(event.data)
    }

    recorder.onerror = event => {
      console.error('[Recorder] MediaRecorder error', event.error || event)
    }

    recorder.start(1000)
    recorderRef.current = recorder
    drawTimerRef.current = window.setInterval(drawFrame, 1000 / RECORDING_FPS)
  }

  function stopRecording() {
    return new Promise((resolve, reject) => {
      const recorder = recorderRef.current
      if (!recorder) {
        reject(new Error('Không có phiên quay đang chạy'))
        return
      }

      recorder.onstop = () => {
        const type = recorder.mimeType || 'video/webm'
        const blob = new Blob(chunksRef.current, { type })
        cleanupRecording()
        chunksRef.current = []
        resolve(blob)
      }

      recorder.onerror = event => {
        cleanupRecording()
        reject(event.error || new Error('MediaRecorder lỗi'))
      }

      if (recorder.state === 'inactive') {
        recorder.onstop()
        return
      }

      recorder.stop()
    })
  }

  useImperativeHandle(ref, () => ({
    startRecording,
    stopRecording,
    isRecording: () => recorderRef.current?.state === 'recording',
  }))

  useEffect(() => () => cleanupRecording(), [])

  return (
    <div style={styles.frame}>
      {showStream ? (
        <img key={streamUrl} ref={imgRef} crossOrigin="anonymous" src={streamUrl} alt="ESP32 stream" style={styles.img} />
      ) : (
        <div style={styles.placeholder}>
          <div style={styles.placeholderTitle}>{online && paused ? 'Live preview paused' : 'Camera offline'}</div>
          <div style={styles.placeholderText}>{online && paused ? 'Preview is temporarily paused.' : 'Waiting for stream...'}</div>
        </div>
      )}

      <canvas ref={canvasRef} style={styles.hiddenCanvas} />
      <div style={styles.watermark}>{watermarkText}</div>
    </div>
  )
})

export default LiveView

const styles = {
  frame: {
    position: 'relative',
    width: '100%',
    maxHeight: '100%',
    aspectRatio: '4 / 3',
    background: 'var(--color-surface-muted)',
    border: '1px solid var(--color-border)',
    borderRadius: 24,
    overflow: 'hidden',
    boxShadow: 'var(--shadow-preview)',
  },
  img: {
    width: '100%',
    height: '100%',
    objectFit: 'contain',
    display: 'block',
    background: 'transparent',
  },
  hiddenCanvas: {
    display: 'none',
  },
  placeholder: {
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    color: 'var(--color-muted)',
    textAlign: 'center',
    padding: 24,
  },
  placeholderTitle: {
    fontSize: 20,
    fontWeight: 800,
  },
  placeholderText: {
    fontSize: 13,
    color: 'var(--color-muted)',
  },
  watermark: {
    position: 'absolute',
    right: 16,
    top: 16,
    padding: '6px 11px',
    borderRadius: 999,
    background: 'rgba(15, 23, 42, 0.48)',
    color: 'rgba(255,255,255,0.92)',
    border: '1px solid rgba(255,255,255,0.18)',
    fontSize: 12,
    fontWeight: 900,
    letterSpacing: 1.4,
  },
}

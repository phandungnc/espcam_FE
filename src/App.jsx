import { useState, useEffect, useCallback, useRef } from 'react'
import LiveView from './components/LiveView'
import ControlPanel from './components/ControlPanel'
import Gallery from './components/Gallery'
import { absoluteUrl, getDeviceStatus, getDeviceStatuses, getEsp32Status, getLatest, sendEsp32Control, sendEsp32Command, sendEsp32VideoSync, setDetectConfig, uploadVideo } from './api'

const WATERMARK_TEXT = 'PĐD'
const SELECTED_DEVICE_STORAGE_KEY = 'esp32SelectedDeviceId'

function readStoredDeviceId() {
  try {
    return window.localStorage.getItem(SELECTED_DEVICE_STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

function writeStoredDeviceId(deviceId) {
  try {
    if (deviceId) {
      window.localStorage.setItem(SELECTED_DEVICE_STORAGE_KEY, deviceId)
    } else {
      window.localStorage.removeItem(SELECTED_DEVICE_STORAGE_KEY)
    }
  } catch {
    // Browser có thể chặn localStorage; app vẫn chạy bằng state hiện tại.
  }
}

const PREVIEW_RESOLUTIONS = [
  { id: 'qvga', label: 'QVGA 320×240' },
  { id: 'vga', label: 'VGA 640×480' },
  { id: 'svga', label: 'SVGA 800×600' },
]

const QUALITY_OPTIONS = [
  { id: 10, label: '10' },
  { id: 12, label: '12' },
  { id: 15, label: '15' },
  { id: 18, label: '18' },
]

const VIDEO_BUSY_STATES = new Set(['pending', 'starting', 'stopping'])
const VIDEO_RECORDING_STATES = new Set(['recording'])
const DEVICE_SWITCH_BLOCKED_ACTIVITIES = new Set(['pending', 'capturing', 'uploading', 'processing', 'stopping', 'running'])

function isVideoBusyState(state) {
  return VIDEO_BUSY_STATES.has(state)
}

function isVideoRecordingState(state) {
  return VIDEO_RECORDING_STATES.has(state)
}

function isDeviceSwitchBlocked(status, actionStatus) {
  const videoState = status?.video_request_state

  return Boolean(
    status?.is_timelapse_running ||
    status?.is_video_recording ||
    isVideoRecordingState(videoState) ||
    isVideoBusyState(videoState) ||
    DEVICE_SWITCH_BLOCKED_ACTIVITIES.has(status?.activity) ||
    actionStatus?.type === 'running'
  )
}

export default function App() {
  const liveViewRef = useRef(null)
  const activeTabRef = useRef('camera')
  const lastHandledVideoRequestSeqByDeviceRef = useRef({})
  const inFlightVideoRequestSeqByDeviceRef = useRef({})
  const browserRecordingRef = useRef(false)
  const recordingBusyRef = useRef(false)
  const recordingDeviceIdRef = useRef('')
  const [deviceRegistry, setDeviceRegistry] = useState(null)
  const [deviceStatuses, setDeviceStatuses] = useState([])
  const [selectedDeviceId, setSelectedDeviceId] = useState(() => readStoredDeviceId())
  const [realtimeStatus, setRealtimeStatus] = useState(null)
  const [activeTab, setActiveTab] = useState('camera')
  const [theme, setTheme] = useState('light')
  const [recentMedia, setRecentMedia] = useState(null)
  const [actionStatus, setActionStatus] = useState(null)
  const [detectPrompt, setDetectPrompt] = useState('')
  const [browserRecording, setBrowserRecording] = useState(false)
  const [recordingBusy, setRecordingBusy] = useState(false)
  const realtimeForDevice = realtimeStatus?.device_id && deviceRegistry?.device_id && realtimeStatus.device_id !== deviceRegistry.device_id
    ? null
    : realtimeStatus
  const deviceStatus = deviceRegistry || realtimeForDevice
    ? { ...(deviceRegistry || {}), ...(realtimeForDevice || {}) }
    : null
  const resolvedDeviceId = deviceStatus?.device_id || selectedDeviceId

  useEffect(() => {
    activeTabRef.current = activeTab
  }, [activeTab])

  useEffect(() => {
    browserRecordingRef.current = browserRecording
  }, [browserRecording])

  useEffect(() => {
    recordingBusyRef.current = recordingBusy
  }, [recordingBusy])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    let mounted = true

    async function loadDeviceRegistry() {
      try {
        const data = await getDeviceStatuses()
        const items = Array.isArray(data?.items) ? data.items : []
        const onlineItems = items.filter(item => item.online)
        const selectedOnlineItem = onlineItems.find(item => item.device_id === selectedDeviceId)
        const nextSelectedDeviceId = selectedOnlineItem
          ? selectedDeviceId
          : (onlineItems[0]?.device_id || '')

        if (mounted) setDeviceStatuses(items)

        if (!nextSelectedDeviceId) {
          if (mounted) {
            setDeviceRegistry(null)
            setRealtimeStatus(null)
          }
          return
        }

        if (nextSelectedDeviceId !== selectedDeviceId) {
          writeStoredDeviceId(nextSelectedDeviceId)
          if (mounted) {
            setSelectedDeviceId(nextSelectedDeviceId)
            setRealtimeStatus(null)
          }
        }

        const status = await getDeviceStatus(nextSelectedDeviceId)
        if (mounted && status) setDeviceRegistry(status)
      } catch {
        // Backend có thể chưa sẵn sàng; giữ placeholder.
      }
    }

    loadDeviceRegistry()
    const timer = setInterval(loadDeviceRegistry, 3000)

    return () => {
      mounted = false
      clearInterval(timer)
    }
  }, [selectedDeviceId])

  useEffect(() => {
    const esp32Url = deviceRegistry?.control_url || deviceRegistry?.stream_url
    if (!esp32Url) return

    let mounted = true

    async function loadEsp32Status() {
      try {
        const status = await getEsp32Status(esp32Url)
        if (mounted && status) {
          setRealtimeStatus(prev => ({ ...(prev || {}), ...status }))
          handleEsp32VideoRequest(status)
        }
      } catch {
        // ESP32 có thể đang reboot/offline; backend registry vẫn là fallback URL.
      }
    }

    loadEsp32Status()
    const timer = setInterval(loadEsp32Status, 1000)

    return () => {
      mounted = false
      clearInterval(timer)
    }
  }, [deviceRegistry?.stream_url, deviceRegistry?.control_url])

  const refreshLatest = useCallback(async (captureInfo = null) => {
    try {
      if (!resolvedDeviceId) {
        setRecentMedia(null)
        return
      }

      const latest = await getLatest({ deviceId: resolvedDeviceId, type: 'all' })
      if (!latest?.filename) {
        setRecentMedia(null)
        return
      }

      const info = captureInfo || {
        filename: deviceStatus?.last_file,
        ldr: deviceStatus?.last_media_ldr,
      }

      if (info?.filename && latest.filename === info.filename) {
        latest.ldr_text = info.ldr || '--'
      }

      setRecentMedia(latest)
    } catch {
      setRecentMedia(null)
    }
  }, [resolvedDeviceId, deviceStatus?.last_file, deviceStatus?.last_media_ldr])

  useEffect(() => {
    refreshLatest()
  }, [refreshLatest])

  useEffect(() => {
    if (!deviceStatus?.last_file) return
    refreshLatest({
      filename: deviceStatus.last_file,
      ldr: deviceStatus.last_media_ldr,
    })
  }, [deviceStatus?.last_file, deviceStatus?.last_media_ldr, refreshLatest])

  function handleDeviceSelect(deviceId) {
    if (browserRecordingRef.current || recordingBusyRef.current || isDeviceSwitchBlocked(deviceStatus, actionStatus)) return

    setSelectedDeviceId(deviceId)
    writeStoredDeviceId(deviceId)
    setDeviceRegistry(null)
    setRealtimeStatus(null)
    setRecentMedia(null)
    setActionStatus(null)
  }

  async function handleControl(varName, value) {
    if (!deviceStatus?.stream_url) return
    if (varName === 'mode') setActionStatus(null)

    const result = await sendEsp32Control(deviceStatus.control_url || deviceStatus.stream_url, varName, value)
    if (result?.status) setRealtimeStatus(prev => ({ ...(prev || {}), ...result.status }))
  }

  async function safeSendEsp32VideoSync(url, payload) {
    try {
      return await sendEsp32VideoSync(url, payload)
    } catch {
      return null
    }
  }

  async function handleEsp32VideoRequest(status) {
    const deviceId = status?.device_id || deviceStatus?.device_id || selectedDeviceId
    if (!deviceId) return

    const seq = Number(status?.video_request_seq || 0)
    const lastHandledSeq = lastHandledVideoRequestSeqByDeviceRef.current[deviceId] || 0
    if (!seq || seq <= lastHandledSeq) return
    if (status?.video_request_state !== 'pending') return

    const action = status?.video_request_action
    if (action !== 'start' && action !== 'stop') return
    if (action === 'start' && activeTabRef.current !== 'camera') {
      setActiveTab('camera')
      return
    }
    if (recordingBusyRef.current || inFlightVideoRequestSeqByDeviceRef.current[deviceId] === seq) return

    inFlightVideoRequestSeqByDeviceRef.current[deviceId] = seq
    const syncUrl = status.control_url || status.stream_url || deviceStatus?.control_url || deviceStatus?.stream_url

    try {
      if (action === 'start') {
        await sendEsp32VideoSync(syncUrl, { seq, state: 'starting', message: 'Đang bắt đầu quay' })
        const result = await startBrowserVideoRecording()
        await sendEsp32VideoSync(syncUrl, {
          seq,
          state: result.ok ? 'recording' : 'error',
          message: result.message || (result.ok ? 'Đang quay...' : 'Không bắt đầu quay được'),
        })
        lastHandledVideoRequestSeqByDeviceRef.current[deviceId] = seq
        return
      }

      await sendEsp32VideoSync(syncUrl, { seq, state: 'stopping', message: 'Đang lưu...' })
      const result = await stopBrowserVideoRecording()
      await sendEsp32VideoSync(syncUrl, {
        seq,
        state: result.ok ? 'ok' : 'error',
        message: result.message || (result.ok ? 'VIDEO OK' : 'Không lưu được video'),
      })
      lastHandledVideoRequestSeqByDeviceRef.current[deviceId] = seq
    } catch (error) {
      const syncResult = await safeSendEsp32VideoSync(syncUrl, { seq, state: 'error', message: error?.message || 'Không đồng bộ được web' })
      if (syncResult) lastHandledVideoRequestSeqByDeviceRef.current[deviceId] = seq
    } finally {
      if (inFlightVideoRequestSeqByDeviceRef.current[deviceId] === seq) {
        delete inFlightVideoRequestSeqByDeviceRef.current[deviceId]
      }
    }
  }

  async function startBrowserVideoRecording() {
    if (!deviceStatus?.stream_url) return { ok: false, message: 'Thiếu stream URL' }
    if (!resolvedDeviceId) return { ok: false, message: 'Chưa chọn camera' }
    if (browserRecordingRef.current) return { ok: true, message: 'Đang quay...' }
    if (recordingBusyRef.current) return { ok: false, message: 'Đang xử lý video' }

    setRecordingBusy(true)
    recordingBusyRef.current = true
    setActionStatus({ type: 'running', action: 'start_video', text: pendingTextForAction('start_video') })

    try {
      if (!liveViewRef.current?.startRecording) {
        throw new Error('Live view chưa sẵn sàng')
      }

      await liveViewRef.current.startRecording()
      recordingDeviceIdRef.current = resolvedDeviceId
      setBrowserRecording(true)
      browserRecordingRef.current = true
      setActionStatus({ type: 'running', action: 'stop_video', text: 'Đang quay...' })
      return { ok: true, message: 'Đang quay...' }
    } catch (error) {
      const message = error?.message || 'Không bắt đầu quay được'
      setBrowserRecording(false)
      browserRecordingRef.current = false
      recordingDeviceIdRef.current = ''
      setActionStatus({ type: 'error', action: 'start_video', text: message })
      return { ok: false, message }
    } finally {
      setRecordingBusy(false)
      recordingBusyRef.current = false
    }
  }

  async function stopBrowserVideoRecording() {
    if (!browserRecordingRef.current) return { ok: false, message: 'Không có phiên quay đang chạy' }
    if (recordingBusyRef.current) return { ok: false, message: 'Đang xử lý video' }

    setRecordingBusy(true)
    recordingBusyRef.current = true
    setActionStatus({ type: 'running', action: 'stop_video', text: pendingTextForAction('stop_video') })

    try {
      if (!liveViewRef.current?.stopRecording) {
        throw new Error('Live view chưa sẵn sàng')
      }

      const blob = await liveViewRef.current.stopRecording()
      if (!blob || blob.size === 0) {
        throw new Error('Video trống')
      }

      const uploadDeviceId = recordingDeviceIdRef.current || resolvedDeviceId
      if (!uploadDeviceId) {
        throw new Error('Chưa chọn camera để lưu video')
      }

      const result = await uploadVideo(blob, { deviceId: uploadDeviceId })
      setBrowserRecording(false)
      browserRecordingRef.current = false
      recordingDeviceIdRef.current = ''

      const info = {
        filename: result?.filename,
        ldr: deviceStatus?.last_media_ldr,
      }
      window.setTimeout(() => refreshLatest(info), 300)

      setActionStatus({ type: 'ok', action: 'stop_video', text: 'VIDEO OK' })
      return { ok: true, message: result?.filename || 'VIDEO OK', result }
    } catch (error) {
      const message = error?.message || 'Không lưu được video'
      setActionStatus({ type: 'error', action: 'stop_video', text: message })
      return { ok: false, message }
    } finally {
      setBrowserRecording(false)
      browserRecordingRef.current = false
      recordingDeviceIdRef.current = ''
      setRecordingBusy(false)
      recordingBusyRef.current = false
    }
  }

  async function handleCommand(action) {
    if (!deviceStatus?.stream_url) return

    if (action === 'start_video') {
      const deviceId = resolvedDeviceId
      const lastHandledSeq = lastHandledVideoRequestSeqByDeviceRef.current[deviceId] || 0
      const seq = Math.max(Number(deviceStatus?.video_request_seq || 0), lastHandledSeq) + 1
      lastHandledVideoRequestSeqByDeviceRef.current[deviceId] = seq
      await safeSendEsp32VideoSync(deviceStatus.control_url || deviceStatus.stream_url, { seq, state: 'starting', message: 'Đang bắt đầu quay' })
      const result = await startBrowserVideoRecording()
      if (result?.ok) {
        await safeSendEsp32VideoSync(deviceStatus.control_url || deviceStatus.stream_url, { seq, state: 'recording', message: result.message || 'Đang quay...' })
      } else if (result?.message) {
        await safeSendEsp32VideoSync(deviceStatus.control_url || deviceStatus.stream_url, { seq, state: 'error', message: result.message })
      }
      return
    }

    if (action === 'stop_video') {
      const deviceId = resolvedDeviceId
      const lastHandledSeq = lastHandledVideoRequestSeqByDeviceRef.current[deviceId] || 0
      const seq = Math.max(Number(deviceStatus?.video_request_seq || 0), lastHandledSeq) + 1
      lastHandledVideoRequestSeqByDeviceRef.current[deviceId] = seq
      await safeSendEsp32VideoSync(deviceStatus.control_url || deviceStatus.stream_url, { seq, state: 'stopping', message: 'Đang lưu...' })
      const result = await stopBrowserVideoRecording()
      await safeSendEsp32VideoSync(deviceStatus.control_url || deviceStatus.stream_url, {
        seq,
        state: result?.ok ? 'ok' : 'error',
        message: result?.message || (result?.ok ? 'VIDEO OK' : 'Không lưu được video'),
      })
      return
    }

    setActionStatus({ type: 'running', action, text: pendingTextForAction(action) })

    try {
      if (action === 'detect') {
        await setDetectConfig({ deviceId: resolvedDeviceId, classesText: detectPrompt })
      }

      const result = await sendEsp32Command(deviceStatus.control_url || deviceStatus.stream_url, action)
      if (result?.status) setRealtimeStatus(prev => ({ ...(prev || {}), ...result.status }))

      if (['capture', 'detect', 'stop_timelapse'].includes(action)) {
        const info = {
          filename: result?.status?.last_file,
          ldr: result?.status?.last_media_ldr,
        }
        window.setTimeout(() => refreshLatest(info), action === 'detect' ? 300 : 900)
      }

      const ok = result?.result !== 'error' && result?.status?.activity !== 'error'
      setActionStatus({
        type: ok ? 'ok' : 'error',
        action,
        text: ok
          ? okTextForAction(action, result?.status)
          : (result?.message || result?.status?.message || 'Có lỗi khi gửi lệnh'),
      })
    } catch (error) {
      setActionStatus({ type: 'error', action, text: error?.message || 'Không gửi được lệnh' })
    }
  }

  const isDeviceSwitchDisabled = Boolean(
    browserRecording ||
    recordingBusy ||
    isDeviceSwitchBlocked(deviceStatus, actionStatus)
  )
  const isGalleryDisabled = isDeviceSwitchDisabled
  const videoRequestState = deviceStatus?.video_request_state
  const effectiveStatus = deviceStatus ? {
    ...deviceStatus,
    is_video_recording: Boolean(browserRecording || deviceStatus.is_video_recording || isVideoRecordingState(videoRequestState)),
    is_video_busy: isVideoBusyState(videoRequestState),
  } : deviceStatus
  const isRecording = browserRecording

  useEffect(() => {
    if (isGalleryDisabled && activeTab === 'gallery') {
      setActiveTab('camera')
    }
  }, [isGalleryDisabled, activeTab])

  return (
    <div style={styles.app}>
      <header style={styles.header}>
        <div style={styles.logoText}>ESP32-S3 CAM</div>

        <div style={styles.headerRight}>
          <nav style={styles.nav}>
            {[
              { id: 'camera', label: 'Camera' },
              { id: 'gallery', label: 'Gallery' },
            ].map(tab => {
              const active = activeTab === tab.id
              const disabled = tab.id === 'gallery' && isGalleryDisabled
              return (
                <button
                  key={tab.id}
                  disabled={disabled}
                  onClick={() => {
                    if (!disabled) setActiveTab(tab.id)
                  }}
                  title={disabled ? 'Đang quay/lưu video, vui lòng dừng video trước khi mở Gallery' : undefined}
                  style={{
                    ...styles.navBtn,
                    opacity: disabled ? 0.55 : 1,
                    color: active ? 'var(--color-primary)' : 'var(--color-muted)',
                    background: active ? 'var(--color-primary-soft)' : 'transparent',
                    borderColor: active ? 'var(--color-primary)' : 'transparent',
                  }}
                >
                  {tab.label}
                </button>
              )
            })}
          </nav>
          <button
            type="button"
            onClick={() => setTheme(prev => prev === 'light' ? 'dark' : 'light')}
            style={styles.themeBtn}
            title="Đổi theme sáng/tối"
          >
            {theme === 'light' ? '☾' : '☀'}
          </button>
        </div>
      </header>

      <main style={styles.main}>
        {activeTab === 'camera' ? (
          <div style={styles.cameraLayout}>
            <section style={styles.previewColumn}>
              <LiveView ref={liveViewRef} streamUrl={deviceStatus?.stream_url} watermarkText={WATERMARK_TEXT} />
            </section>

            <aside style={styles.controlColumn}>
              <CameraInfoSettings
                status={deviceStatus}
                deviceStatuses={deviceStatuses}
                selectedDeviceId={selectedDeviceId}
                deviceSelectDisabled={isDeviceSwitchDisabled}
                onDeviceSelect={handleDeviceSelect}
                onControl={handleControl}
              />
              <ControlPanel
                status={effectiveStatus}
                onControl={handleControl}
                onCommand={handleCommand}
                actionStatus={actionStatus}
                detectPrompt={detectPrompt}
                onDetectPromptChange={setDetectPrompt}
              />
              <RecentMediaCard media={recentMedia} />
            </aside>
          </div>
        ) : (
          <Gallery deviceId={resolvedDeviceId} />
        )}
      </main>
    </div>
  )
}

function CameraInfoSettings({ status, deviceStatuses = [], selectedDeviceId, deviceSelectDisabled = false, onDeviceSelect, onControl }) {
  const disabled = !status?.stream_url
  const sensor = status?.sensor || 'Unknown'
  const currentDeviceId = selectedDeviceId || status?.device_id || ''
  const deviceOptions = deviceStatuses.filter(device => device.online)
  const selectedOptionId = deviceOptions.some(device => device.device_id === currentDeviceId)
    ? currentDeviceId
    : ''

  return (
    <section style={styles.card}>
      <div style={styles.infoLine}>
        <span style={styles.infoLabel}>Device ID</span>
        <select
          value={selectedOptionId}
          disabled={!deviceOptions.length || deviceSelectDisabled}
          onChange={e => onDeviceSelect(e.target.value)}
          style={styles.deviceSelect}
        >
          {deviceOptions.length ? deviceOptions.map(device => (
            <option key={device.device_id} value={device.device_id}>
              {device.device_id}
            </option>
          )) : (
            <option value="">Chưa có camera</option>
          )}
        </select>
      </div>
      <div style={styles.infoLine}>
        <span style={styles.infoLabel}>Camera</span>
        <strong style={styles.sensorText}>{sensor}</strong>
      </div>
      <div style={styles.infoLine}>
        <span style={styles.infoLabel}>WiFi</span>
        <span>{status?.wifi_ssid || status?.ssid || '--'}</span>
      </div>
      <div style={styles.infoLine}>
        <span style={styles.infoLabel}>IP</span>
        <span>{status?.ip || '--'}</span>
      </div>
      <div style={styles.infoLine}>
        <span style={styles.infoLabel}>LDR</span>
        <span>{formatLdr(status)}</span>
      </div>

      <div style={styles.settingsGrid}>
        <SettingSelect
          label="Video Resolution"
          value={status?.preview_resolution || 'vga'}
          options={PREVIEW_RESOLUTIONS}
          disabled={disabled}
          onChange={value => onControl('preview_resolution', value)}
        />
        <SettingSelect
          label="JPEG Quality"
          value={String(status?.jpeg_quality || 12)}
          options={QUALITY_OPTIONS.map(o => ({ ...o, id: String(o.id) }))}
          disabled={disabled}
          onChange={value => onControl('jpeg_quality', value)}
        />
        <SettingSelect
          label="Brightness"
          value={String(status?.brightness ?? 0)}
          options={[-2, -1, 0, 1, 2].map(v => ({ id: String(v), label: String(v) }))}
          disabled={disabled}
          onChange={value => onControl('brightness', value)}
        />
      </div>

      <div style={styles.toggleRow}>
        <label style={styles.toggleLabel}>
          <input
            type="checkbox"
            disabled={disabled}
            checked={Boolean(status?.hmirror)}
            onChange={e => onControl('hmirror', e.target.checked ? 1 : 0)}
          />
          H-Mirror
        </label>
        <label style={styles.toggleLabel}>
          <input
            type="checkbox"
            disabled={disabled}
            checked={Boolean(status?.vflip)}
            onChange={e => onControl('vflip', e.target.checked ? 1 : 0)}
          />
          V-Flip
        </label>
      </div>
    </section>
  )
}

function RecentMediaCard({ media }) {
  const src = absoluteUrl(media?.url)
  const isVideo = media?.type === 'video'

  return (
    <section style={styles.card}>
      <div style={styles.cardTitle}>Recent File</div>
      {media ? (
        <div style={styles.recentBody}>
          <div style={styles.recentPreview}>
            {isVideo ? (
              <video src={src} style={styles.recentMedia} controls preload="metadata" />
            ) : (
              <img src={src} alt={media.filename} style={styles.recentMedia} loading="lazy" />
            )}
          </div>
          <div style={styles.recentMode}>{media.type}</div>
          <div style={styles.recentName}>{media.filename}</div>
          <div style={styles.recentMeta}>LDR: {media.ldr_text || '--'}</div>
        </div>
      ) : (
        <div style={styles.emptyRecent}>Chưa có media</div>
      )}
    </section>
  )
}

function SettingSelect({ label, value, options, disabled, onChange }) {
  return (
    <label style={styles.settingItem}>
      <span style={styles.settingLabel}>{label}</span>
      <select value={value} disabled={disabled} onChange={e => onChange(e.target.value)} style={styles.select}>
        {options.map(option => (
          <option key={option.id} value={option.id}>{option.label}</option>
        ))}
      </select>
    </label>
  )
}

function pendingTextForAction(action) {
  if (action === 'capture' || action === 'start_timelapse') return 'Đang chụp và lưu'
  if (action === 'detect') return 'Đang xử lý'
  if (action === 'stop_video') return 'Đang lưu...'
  if (action === 'start_video') return 'Đang quay...'
  //if (action === 'stop_timelapse') return 'Đang dừng...'
  return 'Đang xử lý'
}

function okTextForAction(action, status) {
  const message = status?.message
  if (message && !message.toLowerCase().includes('lệnh')) return message
  if (action === 'start_video') return 'Đang quay...'
  if (action === 'stop_timelapse') return 'Đã dừng'
  return 'OK'
}

function formatLdr(status) {
  if (!status) return '--'
  const left = status.ldr_left ?? status.ldr ?? status.light_left
  const right = status.ldr_right ?? status.light_right
  if (left == null && right == null) return '--'
  if (right == null) return String(left)
  return `L:${left} R:${right}`
}

const styles = {
  app: {
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    maxWidth: 1280,
    margin: '0 auto',
    padding: '0 14px 12px',
    overflow: 'hidden',
  },
  header: {
    height: 52,
    flexShrink: 0,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 16,
  },
  logoText: {
    fontFamily: 'var(--font-ui)',
    fontWeight: 800,
    fontSize: 20,
    letterSpacing: 0.5,
    color: 'var(--color-text)',
  },
  headerRight: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  recBadge: {
    color: 'var(--color-danger)',
    fontSize: 11,
    fontWeight: 900,
    letterSpacing: 1.5,
  },
  nav: {
    display: 'flex',
    gap: 5,
    padding: 3,
    border: '1px solid var(--color-border)',
    borderRadius: 999,
    background: 'var(--color-surface)',
  },
  navBtn: {
    border: '1px solid',
    padding: '7px 13px',
    fontSize: 12,
    fontWeight: 800,
    borderRadius: 999,
  },
  themeBtn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    border: '1px solid var(--color-border)',
    background: 'var(--color-surface)',
    color: 'var(--color-text)',
    fontSize: 15,
  },
  main: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
  },
  cameraLayout: {
    height: '100%',
    display: 'grid',
    gridTemplateColumns: 'minmax(460px, 1fr) 360px',
    gap: 12,
    alignItems: 'start',
  },
  previewColumn: {
    minWidth: 0,
    minHeight: 0,
    display: 'grid',
    alignItems: 'start',
  },
  controlColumn: {
    display: 'flex',
    flexDirection: 'column',
    gap: 9,
    minWidth: 0,
    maxHeight: '100%',
    overflow: 'auto',
    paddingRight: 2,
  },
  card: {
    padding: 11,
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 'var(--radius-card)',
    boxShadow: 'var(--shadow-card)',
  },
  cardTitle: {
    marginBottom: 8,
    color: 'var(--color-muted)',
    fontSize: 11,
    fontWeight: 900,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  infoLine: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 10,
    color: 'var(--color-text)',
    fontSize: 12,
    lineHeight: 1.6,
  },
  infoLabel: {
    color: 'var(--color-muted)',
  },
  deviceSelect: {
    width: '48%',
    minWidth: 0,
    fontSize: 11,
    borderRadius: 10,
    padding: '5px 8px',
  },
  settingsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    gap: 7,
    marginTop: 8,
  },
  settingItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    minWidth: 0,
  },
  settingLabel: {
    color: 'var(--color-muted)',
    fontSize: 10,
    fontWeight: 800,
  },
  select: {
    width: '100%',
    minWidth: 0,
    fontSize: 11,
    borderRadius: 12,
    padding: '7px 8px',
  },
  toggleRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 7,
    marginTop: 8,
  },
  toggleLabel: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    border: '1px solid var(--color-border)',
    borderRadius: 12,
    background: 'var(--color-surface-muted)',
    color: 'var(--color-muted-strong)',
    fontSize: 12,
    fontWeight: 800,
  },
  recentBody: {
    display: 'flex',
    flexDirection: 'column',
    gap: 5,
  },
  recentPreview: {
    aspectRatio: '4 / 3',
    borderRadius: 14,
    overflow: 'hidden',
    background: 'var(--color-surface-muted)',
    border: '1px solid var(--color-border)',
  },
  recentMedia: {
    width: '100%',
    height: '100%',
    objectFit: 'contain',
    display: 'block',
    background: 'transparent',
  },
  recentMode: {
    color: 'var(--color-muted)',
    fontSize: 10,
    textTransform: 'uppercase',
  },
  recentName: {
    color: 'var(--color-text)',
    fontSize: 12,
    fontWeight: 800,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  recentMeta: {
    color: 'var(--color-muted)',
    fontSize: 11,
  },
  emptyRecent: {
    color: 'var(--color-muted)',
    fontSize: 12,
    padding: '14px 0 4px',
  },
}

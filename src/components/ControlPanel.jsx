const MODES = [
  { id: 'photo', label: 'Photo', icon: '◉', color: 'var(--color-primary)' },
  { id: 'video', label: 'Video', icon: '⬤', color: 'var(--color-danger)' },
  { id: 'timelapse', label: 'Timelapse', icon: '◷', color: 'var(--color-warning)' },
  { id: 'detect', label: 'Detect', icon: '✧', color: 'var(--color-success, #16a34a)' },
]

const CAPTURE_RESOLUTIONS = [
  { id: 'vga', label: 'VGA 640×480' },
  { id: 'svga', label: 'SVGA 800×600' },
  { id: 'xga', label: 'XGA 1024×768' },
  { id: 'sxga', label: 'SXGA 1280×1024' },
  { id: 'uxga', label: 'UXGA 1600×1200' },
]

const VIDEO_BUSY_STATES = new Set(['pending', 'starting', 'stopping'])

export default function ControlPanel({ status, onControl, onCommand, actionStatus, detectPrompt = '', onDetectPromptChange }) {
  const mode = status?.mode || 'photo'
  const disabled = !status?.stream_url
  const isTimelapseRunning = Boolean(status?.is_timelapse_running)
  const videoRequestState = status?.video_request_state || 'idle'
  const videoRequestAction = status?.video_request_action || 'none'
  const isVideoBusy = mode === 'video' && VIDEO_BUSY_STATES.has(videoRequestState)
  const isVideoRecording = Boolean(status?.is_video_recording || videoRequestState === 'recording')
  const action = getModeAction(mode, isTimelapseRunning, isVideoRecording, videoRequestState, videoRequestAction)
  const captureOptions = getCaptureResolutions(status?.sensor)
  const inlineStatus = getInlineStatus(status, mode, actionStatus, action.action)
  const modeSwitchDisabled = disabled || isModeSwitchBlocked(status, actionStatus)
  const actionDisabled = disabled || isVideoBusy

  return (
    <section style={styles.container}>
      <div style={styles.modeBar}>
        {MODES.map(m => {
          const active = mode === m.id
          return (
            <button
              key={m.id}
              disabled={modeSwitchDisabled}
              onClick={() => onControl('mode', m.id)}
              style={{
                ...styles.modeBtn,
                opacity: modeSwitchDisabled ? 0.55 : 1,
                borderColor: active ? m.color : 'var(--color-border)',
                color: active ? 'var(--color-text)' : 'var(--color-muted)',
                background: active ? colorSoft(m.id) : 'var(--color-surface)',
                boxShadow: active ? '0 8px 20px rgba(15, 23, 42, 0.10)' : 'none',
              }}
            >
              <span>{m.icon}</span>
              <span>{m.label}</span>
            </button>
          )
        })}
      </div>

      <div style={styles.modeBody}>
        {mode !== 'video' && (
          <SettingSelect
            label="Capture Resolution"
            value={status?.capture_resolution || 'sxga'}
            options={captureOptions}
            disabled={disabled}
            onChange={value => onControl('capture_resolution', value)}
          />
        )}

        {mode === 'timelapse' && (
          <label style={styles.inlineSetting}>
            <span style={styles.label}>Timelapse</span>
            <div style={styles.intervalRow}>
              <input
                type="number"
                min={1}
                max={3600}
                disabled={disabled}
                value={status?.timelapse_interval || 10}
                onChange={e => onControl('timelapse_interval', e.target.value)}
                style={styles.input}
              />
              <span style={styles.unit}>giây / ảnh</span>
            </div>
          </label>
        )}

        {mode === 'detect' && (
          <label style={styles.inlineSetting}>
            <span style={styles.label}>Object Detection - Custom Prompt</span>
            <input
              type="text"
              disabled={disabled}
              value={detectPrompt}
              placeholder="person, helmet, fire"
              onChange={e => onDetectPromptChange?.(e.target.value)}
              style={styles.input}
            />
            <span style={styles.hint}>Để trống để nhận dạng vật thể tổng quát. Nhập từ khóa cách nhau bằng dấu phẩy để nhận dạng theo đối tượng yêu cầu.</span>
          </label>
        )}

        <button
          disabled={actionDisabled}
          onClick={() => onCommand(action.action)}
          style={{
            ...styles.primaryAction,
            opacity: actionDisabled ? 0.55 : 1,
            background: colorSoft(mode),
            borderColor: action.color,
            color: 'var(--color-text)',
          }}
        >
          {action.label}
        </button>

        {inlineStatus && <InlineStatus status={inlineStatus} />}
      </div>
    </section>
  )
}

function getModeAction(mode, isTimelapseRunning, isVideoRecording, videoRequestState = 'idle', videoRequestAction = 'none') {
  if (mode === 'photo') return { label: '◉ CHỤP ẢNH', action: 'capture', color: 'var(--color-primary)' }
  if (mode === 'detect') return { label: '✧ NHẬN DIỆN VẬT THỂ', action: 'detect', color: 'var(--color-success, #16a34a)' }
  if (mode === 'timelapse') {
    return {
      label: isTimelapseRunning ? '■ DỪNG TIMELAPSE' : '◷ BẮT ĐẦU TIMELAPSE',
      action: isTimelapseRunning ? 'stop_timelapse' : 'start_timelapse',
      color: 'var(--color-warning)',
    }
  }
  if ((videoRequestState === 'pending' && videoRequestAction !== 'stop') || videoRequestState === 'starting') {
    return { label: '⏳ ĐANG BẮT ĐẦU VIDEO', action: 'start_video', color: 'var(--color-danger)' }
  }
  if ((videoRequestState === 'pending' && videoRequestAction === 'stop') || videoRequestState === 'stopping') {
    return { label: '⏳ ĐANG LƯU VIDEO', action: 'stop_video', color: 'var(--color-danger)' }
  }
  return {
    label: isVideoRecording ? '■ DỪNG VIDEO' : '⬤ BẮT ĐẦU VIDEO',
    action: isVideoRecording ? 'stop_video' : 'start_video',
    color: 'var(--color-danger)',
  }
}

function getCaptureResolutions(sensor) {
  if (sensor === 'OV5640') {
    return CAPTURE_RESOLUTIONS.filter(option => option.id !== 'uxga')
  }

  return CAPTURE_RESOLUTIONS
}

function isModeSwitchBlocked(status, actionStatus) {
  const activity = status?.activity
  const videoState = status?.video_request_state

  return Boolean(
    status?.is_timelapse_running ||
    status?.is_video_recording ||
    videoState === 'recording' ||
    VIDEO_BUSY_STATES.has(videoState) ||
    ['capturing', 'uploading', 'processing', 'stopping'].includes(activity) ||
    actionStatus?.type === 'running'
  )
}

function getInlineStatus(status, mode, actionStatus, action) {
  const activity = status?.activity
  const message = status?.message
  const statusMode = status?.mode || mode
  const visibleActivities = ['pending', 'capturing', 'uploading', 'processing', 'stopping', 'ok', 'error', 'running']

  if (message && statusMode === mode && visibleActivities.includes(activity)) {
    return { type: typeFromActivity(activity), text: message }
  }

  if (actionStatus?.action === action) return actionStatus
  return null
}

function typeFromActivity(activity) {
  if (activity === 'error') return 'error'
  if (activity === 'ok') return 'ok'
  return 'running'
}

function InlineStatus({ status }) {
  const color = status.type === 'error'
    ? 'var(--color-danger)'
    : status.type === 'ok'
      ? 'var(--color-success, #16a34a)'
      : 'var(--color-primary)'

  return (
    <div style={{ ...styles.inlineStatus, borderColor: color }}>
      <span style={{ color }}>{status.type === 'running' ? '●' : status.type === 'error' ? '!' : '✓'}</span>
      <span>{status.text}</span>
    </div>
  )
}

function colorSoft(mode) {
  if (mode === 'video') return 'rgba(239, 68, 68, 0.16)'
  if (mode === 'timelapse') return 'rgba(245, 158, 11, 0.18)'
  if (mode === 'detect') return 'rgba(22, 163, 74, 0.16)'
  return 'rgba(37, 99, 235, 0.16)'
}

function SettingSelect({ label, value, options, disabled, onChange }) {
  return (
    <label style={styles.settingItem}>
      <span style={styles.label}>{label}</span>
      <select value={value} disabled={disabled} onChange={e => onChange(e.target.value)} style={styles.select}>
        {options.map(option => (
          <option key={option.id} value={option.id}>{option.label}</option>
        ))}
      </select>
    </label>
  )
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: 9,
    padding: 11,
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 'var(--radius-card)',
    boxShadow: 'var(--shadow-card)',
    minWidth: 0,
  },
  modeBar: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(72px, 1fr))',
    gap: 7,
    minWidth: 0,
  },
  modeBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minWidth: 0,
    padding: '10px 5px',
    border: '1px solid',
    borderRadius: 14,
    transition: 'all 0.15s',
    fontSize: 11,
    fontWeight: 900,
    whiteSpace: 'normal',
  },
  modeBody: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    minWidth: 0,
  },
  settingItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    minWidth: 0,
  },
  label: {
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
  inlineSetting: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 4,
    minWidth: 0,
  },
  intervalRow: {
    display: 'grid',
    gridTemplateColumns: '96px minmax(0, 1fr)',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  input: {
    width: '100%',
    minWidth: 0,
    fontSize: 12,
    borderRadius: 12,
    padding: '7px 9px',
  },
  unit: {
    minWidth: 0,
    color: 'var(--color-muted)',
    fontSize: 11,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  hint: {
    color: 'var(--color-muted)',
    fontSize: 10,
    lineHeight: 1.35,
  },
  primaryAction: {
    padding: '11px 12px',
    border: '1px solid',
    borderRadius: 15,
    fontSize: 12,
    letterSpacing: 0.4,
    transition: 'all 0.15s',
    fontWeight: 900,
    whiteSpace: 'normal',
  },
  inlineStatus: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
    padding: '8px 10px',
    border: '1px solid',
    borderRadius: 13,
    background: 'var(--color-surface-muted)',
    color: 'var(--color-text)',
    fontSize: 12,
    fontWeight: 800,
  },
}

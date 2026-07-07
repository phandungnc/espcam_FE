export const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'
export const MEDIA_BASE_PATH = import.meta.env.VITE_MEDIA_BASE_PATH || '/media'

export async function getPhotos(folder = 'all', limit = 24, offset = 0, filters = {}) {
  const params = new URLSearchParams({
    folder,
    limit: String(limit),
    offset: String(offset),
    sort: filters.sort || 'newest',
  })

  if (filters.deviceId) params.set('device_id', filters.deviceId)
  if (filters.date) params.set('date', filters.date)

  const r = await fetch(`${API_BASE}/photos?${params.toString()}`)
  if (!r.ok) return { items: [], total: 0, limit, offset }
  return r.json()
}

export async function getLatest(filters = {}) {
  const params = new URLSearchParams()
  if (filters.deviceId) params.set('device_id', filters.deviceId)
  if (filters.type) params.set('type', filters.type)

  const qs = params.toString()
  const r = await fetch(`${API_BASE}/latest${qs ? `?${qs}` : ''}`)
  if (!r.ok) return null
  return r.json()
}

export async function deletePhoto(folder, filename, options = {}) {
  const params = new URLSearchParams()
  if (options.deviceId) params.set('device_id', options.deviceId)
  if (options.date) params.set('date', options.date)

  const qs = params.toString()
  const r = await fetch(`${API_BASE}/photos/${encodeURIComponent(folder)}/${encodeURIComponent(filename)}${qs ? `?${qs}` : ''}`, { method: 'DELETE' })
  return r.json()
}

export async function uploadVideo(blob, options = {}) {
  if (!options.deviceId) {
    throw new Error('Chưa chọn camera để lưu video')
  }

  const params = new URLSearchParams()
  params.set('device_id', options.deviceId)

  const r = await fetch(`${API_BASE}/upload/video?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': blob.type || 'video/webm' },
    body: blob,
  })

  if (!r.ok) {
    const text = await r.text().catch(() => '')
    throw new Error(text || 'Không upload được video')
  }

  return r.json()
}

export async function setDetectConfig(options = {}) {
  if (!options.deviceId) {
    throw new Error('Chưa chọn camera để nhận diện')
  }

  const params = new URLSearchParams()
  params.set('device_id', options.deviceId)

  const classes = Array.isArray(options.classes)
    ? options.classes
    : String(options.classesText || '')
      .split(/[,;\n\r]+/)
      .map(item => item.trim())
      .filter(Boolean)

  const r = await fetch(`${API_BASE}/detect/config?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classes }),
  })

  if (!r.ok) {
    const text = await r.text().catch(() => '')
    throw new Error(text || 'Không cập nhật được cấu hình nhận diện')
  }

  return r.json()
}

export async function getDeviceStatuses() {
  const r = await fetch(`${API_BASE}/device/statuses`)
  if (!r.ok) return { items: [] }
  return r.json()
}

export async function getDeviceStatus(deviceId) {
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : ''
  const r = await fetch(`${API_BASE}/device/status${qs}`)
  if (!r.ok) return null
  return r.json()
}

function esp32Base(url) {
  if (!url) return ''
  return url
    .replace(/:81\/stream\/?$/, '')
    .replace(/\/stream\/?$/, '')
    .replace(/\/$/, '')
}

export async function getEsp32Status(url) {
  const base = esp32Base(url)
  if (!base) return null
  const r = await fetch(`${base}/status`)
  if (!r.ok) return null
  return r.json()
}

export async function sendEsp32Control(url, varName, value) {
  const base = esp32Base(url)
  if (!base) throw new Error('ESP32 control URL is missing')
  const params = new URLSearchParams({ var: varName, val: String(value) })
  const r = await fetch(`${base}/control?${params.toString()}`)
  return r.json()
}

export async function sendEsp32Command(url, action) {
  const base = esp32Base(url)
  if (!base) throw new Error('ESP32 control URL is missing')
  const params = new URLSearchParams({ action })
  const r = await fetch(`${base}/command?${params.toString()}`)
  return r.json()
}

export async function sendEsp32VideoSync(url, { seq, state, message = '' }) {
  const base = esp32Base(url)
  if (!base) throw new Error('ESP32 control URL is missing')
  const params = new URLSearchParams({
    action: 'video_sync',
    seq: String(seq || 0),
    state: String(state || ''),
    message: String(message || ''),
  })
  const r = await fetch(`${base}/command?${params.toString()}`)
  return r.json()
}

export function absoluteUrl(path) {
  if (!path) return ''
  if (/^https?:\/\//i.test(path)) return path
  return `${API_BASE}${path}`
}

export const mediaUrl = (folder, filename) => absoluteUrl(`${MEDIA_BASE_PATH}/${folder}/${filename}`)

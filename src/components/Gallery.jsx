import { useState, useEffect } from 'react'
import { absoluteUrl, getPhotos } from '../api'

const PAGE_SIZE = 24
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'photo', label: 'Photo' },
  { id: 'video', label: 'Video' },
  { id: 'timelapse', label: 'Timelapse' },
  { id: 'detect', label: 'Detect' },
]

export default function Gallery({ deviceId }) {
  const [typeFilter, setTypeFilter] = useState('all')
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [sort, setSort] = useState('newest')
  const [date, setDate] = useState('')
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState(null)

  async function load(nextOffset = offset) {
    if (!deviceId) {
      setItems([])
      setTotal(0)
      return
    }

    setLoading(true)
    try {
      const data = await getPhotos(typeFilter, PAGE_SIZE, nextOffset, { sort, date, deviceId })
      setItems(data.items || [])
      setTotal(data.total || 0)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load(offset)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeFilter, offset, sort, date, deviceId])

  function updateType(value) {
    setTypeFilter(value)
    setOffset(0)
  }

  function updateSort(value) {
    setSort(value)
    setOffset(0)
  }

  function updateDate(value) {
    setDate(value)
    setOffset(0)
  }

  const canPrev = offset > 0
  const canNext = offset + PAGE_SIZE < total
  const page = Math.floor(offset / PAGE_SIZE) + 1
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div style={styles.container}>
      <section style={styles.toolbar}>
        <div style={styles.filterGroup}>
          {FILTERS.map(filter => {
            const active = typeFilter === filter.id
            return (
              <button
                key={filter.id}
                type="button"
                onClick={() => updateType(filter.id)}
                style={{
                  ...styles.filterBtn,
                  color: active ? 'var(--color-text)' : 'var(--color-muted)',
                  background: active ? 'var(--color-primary-soft)' : 'var(--color-surface)',
                  borderColor: active ? 'var(--color-primary)' : 'var(--color-border)',
                }}
              >
                {filter.label}
              </button>
            )
          })}
        </div>

        <div style={styles.toolbarRight}>
          <label style={styles.filterItem}>
            <span>Ngày</span>
            <input type="date" value={date} onChange={e => updateDate(e.target.value)} style={styles.input} />
          </label>
          <label style={styles.filterItem}>
            <span>Sắp xếp</span>
            <select value={sort} onChange={e => updateSort(e.target.value)} style={styles.input}>
              <option value="newest">Mới nhất</option>
              <option value="oldest">Cũ nhất</option>
            </select>
          </label>
          {date && (
            <button type="button" onClick={() => updateDate('')} style={styles.clearBtn}>Bỏ lọc ngày</button>
          )}
        </div>
      </section>

      <section style={styles.gridWrap}>
        <div style={styles.grid}>
          {loading && <div style={styles.empty}>LOADING...</div>}
          {!loading && items.length === 0 && <div style={styles.empty}>Chưa có media</div>}
          {!loading && items.map(item => (
            <MediaCard key={`${item.device_id}-${item.date}-${item.type}-${item.filename}`} item={item} onSelect={setSelected} />
          ))}
        </div>

        <div style={styles.pagination}>
          <button disabled={!canPrev} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} style={styles.pageBtn}>← Prev</button>
          <span style={styles.pageText}>{page} / {pages}</span>
          <button disabled={!canNext} onClick={() => setOffset(offset + PAGE_SIZE)} style={styles.pageBtn}>Next →</button>
        </div>
      </section>

      {selected && <MediaModal item={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}

function MediaCard({ item, onSelect }) {
  const src = absoluteUrl(item.url)
  const isVideo = item.type === 'video'

  return (
    <button type="button" onClick={() => onSelect(item)} style={styles.card}>
      <div style={styles.thumbWrap}>
        {isVideo ? (
          <>
            <video src={src} style={styles.thumbMedia} preload="metadata" muted playsInline />
            {item.duration_text && <span style={styles.durationBadge}>{item.duration_text}</span>}
          </>
        ) : (
          <img src={src} alt={item.filename} style={styles.thumbMedia} loading="lazy" />
        )}
      </div>
      <div style={styles.filename}>{item.filename}</div>
      <div style={styles.metaLine}>{formatDate(item.created_at)}</div>
    </button>
  )
}

function MediaModal({ item, onClose }) {
  const src = absoluteUrl(item.url)
  const isVideo = item.type === 'video'

  return (
    <div style={styles.modalBackdrop} onClick={onClose}>
      <div style={styles.modal} onClick={e => e.stopPropagation()}>
        <button type="button" onClick={onClose} style={styles.closeBtn}>✕</button>
        <div style={styles.modalInfo}>
          <strong>{item.filename}</strong>
          <span>{formatDate(item.created_at)}</span>
        </div>
        <div style={styles.modalMediaWrap}>
          {isVideo ? (
            <video src={src} controls playsInline preload="metadata" style={styles.modalMedia} />
          ) : (
            <img src={src} alt={item.filename} style={styles.modalMedia} />
          )}
        </div>
      </div>
    </div>
  )
}

function formatDate(value) {
  if (!value) return '--'
  return String(value).replace('T', ' ')
}

const styles = {
  container: {
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    overflow: 'hidden',
  },
  toolbar: {
    flexShrink: 0,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'end',
    gap: 10,
    padding: 10,
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 'var(--radius-card)',
    boxShadow: 'var(--shadow-card)',
  },
  filterGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  filterBtn: {
    border: '1px solid',
    borderRadius: 999,
    padding: '8px 12px',
    fontSize: 12,
    fontWeight: 900,
  },
  toolbarRight: {
    display: 'flex',
    alignItems: 'end',
    justifyContent: 'flex-end',
    gap: 10,
    flexWrap: 'wrap',
  },
  filterItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    color: 'var(--color-muted)',
    fontSize: 10,
    fontWeight: 800,
  },
  input: {
    minWidth: 150,
    fontSize: 12,
    borderRadius: 12,
    padding: '7px 10px',
  },
  clearBtn: {
    padding: '8px 11px',
    borderRadius: 999,
    border: '1px solid var(--color-border)',
    background: 'var(--color-surface-muted)',
    color: 'var(--color-muted)',
    fontSize: 11,
    fontWeight: 800,
  },
  gridWrap: {
    flex: 1,
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    overflow: 'hidden',
  },
  grid: {
  flex: 1,
  minHeight: 0,
  display: 'grid',
  gridTemplateColumns: 'repeat(8, minmax(0, 1fr))',
  gridTemplateRows: 'repeat(3, minmax(0, 1fr))',
  justifyContent: 'stretch',
  alignContent: 'stretch',
  alignItems: 'stretch',
  gap: 9,
  overflow: 'hidden',
},
  empty: {
    gridColumn: '1/-1',
    display: 'grid',
    placeItems: 'center',
    color: 'var(--color-muted)',
    fontSize: 12,
    padding: 32,
    border: '1px dashed var(--color-border)',
    borderRadius: 'var(--radius-card)',
    background: 'var(--color-surface)',
  },
card: {
  display: 'flex',
  flexDirection: 'column',
  gap: 5,
  textAlign: 'left',
  padding: 7,
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 16,
  minWidth: 0,
  minHeight: 0,
  overflow: 'hidden',
},
  thumbWrap: {
    position: 'relative',
    aspectRatio: '4 / 3',
    borderRadius: 12,
    overflow: 'hidden',
    background: 'var(--color-surface-muted)',
    border: '1px solid var(--color-border)',
  },
  thumbMedia: {
    width: '100%',
    height: '100%',
    objectFit: 'contain',
    display: 'block',
    background: 'transparent',
  },
  durationBadge: {
    position: 'absolute',
    right: 7,
    bottom: 7,
    padding: '3px 6px',
    borderRadius: 7,
    background: 'rgba(15, 23, 42, 0.72)',
    color: '#fff',
    fontSize: 10,
    fontWeight: 800,
  },
  filename: {
    color: 'var(--color-text)',
    fontSize: 11,
    fontWeight: 900,
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
  },
  metaLine: {
    color: 'var(--color-muted)',
    fontSize: 10,
  },
  pagination: {
    flexShrink: 0,
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  pageBtn: {
    padding: '7px 11px',
    borderRadius: 999,
    border: '1px solid var(--color-border)',
    background: 'var(--color-surface)',
    color: 'var(--color-text)',
    fontSize: 12,
    fontWeight: 800,
  },
  pageText: {
    color: 'var(--color-muted)',
    fontSize: 12,
  },
  modalBackdrop: {
    position: 'fixed',
    inset: 0,
    zIndex: 40,
    display: 'grid',
    placeItems: 'center',
    padding: 24,
    background: 'rgba(15, 23, 42, 0.55)',
  },
  modal: {
    position: 'relative',
    width: 'min(960px, 94vw)',
    maxHeight: '92vh',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    padding: 12,
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 20,
    boxShadow: '0 24px 80px rgba(0,0,0,0.35)',
  },
  closeBtn: {
    position: 'absolute',
    right: 12,
    top: 12,
    zIndex: 2,
    width: 34,
    height: 34,
    borderRadius: 999,
    border: '1px solid var(--color-border)',
    background: 'var(--color-surface)',
    color: 'var(--color-text)',
  },
  modalInfo: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    paddingRight: 44,
    color: 'var(--color-text)',
    fontSize: 12,
  },
  modalMediaWrap: {
    flex: 1,
    minHeight: 0,
    display: 'grid',
    placeItems: 'center',
    background: 'var(--color-surface-muted)',
    borderRadius: 16,
    overflow: 'hidden',
  },
  modalMedia: {
    maxWidth: '100%',
    maxHeight: '76vh',
    objectFit: 'contain',
    display: 'block',
    background: 'transparent',
  },
}

import { api } from './client'
import type { Facets, Meta, OperatorLite, TimelineEvent } from './types'

const DB_NAME = 'arknights_db_cache'
const STORE_NAME = 'kv'
const DB_VERSION = 1

interface CacheEntry<T> {
  version: string
  data: T
  savedAt: number
}

let dbPromise: Promise<IDBDatabase | null> | null = null
let metaPromise: Promise<Meta> | null = null
let metaMemory: Meta | null = null
let opsMemory: OperatorLite[] | null = null
let opsInFlight: Promise<OperatorLite[]> | null = null
let facetsMemory: Facets | null = null
let facetsInFlight: Promise<Facets> | null = null
let timelineMemory: TimelineEvent[] | null = null
let timelineInFlight: Promise<TimelineEvent[]> | null = null

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
          const db = req.result
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME)
          }
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  }
  return dbPromise
}

async function idbGet<T>(key: string): Promise<CacheEntry<T> | null> {
  const db = await openCacheDb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => {
        const val = req.result as CacheEntry<T> | undefined
        resolve(val && typeof val === 'object' && 'data' in val ? val : null)
      }
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function idbSet<T>(key: string, value: CacheEntry<T>): Promise<void> {
  const db = await openCacheDb()
  if (!db) return
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export function metaFingerprint(meta: Meta): string {
  return `${meta.total_records}:${meta.unique_operators}:${meta.latest_release}:${meta.voice_lines}:${meta.stories?.total_stories ?? 0}`
}

export function getMetaCached(): Promise<Meta> {
  if (metaMemory) return Promise.resolve(metaMemory)
  if (!metaPromise) {
    metaPromise = api
      .meta()
      .then((m) => {
        metaMemory = m
        return m
      })
      .catch((err) => {
        metaPromise = null
        throw err
      })
  }
  return metaPromise
}

function fetchOperatorsDedup(): Promise<OperatorLite[]> {
  if (!opsInFlight) {
    opsInFlight = api
      .operators()
      .then((data) => {
        opsMemory = data
        return data
      })
      .finally(() => {
        opsInFlight = null
      })
  }
  return opsInFlight
}

function fetchFacetsDedup(): Promise<Facets> {
  if (!facetsInFlight) {
    facetsInFlight = api
      .facets()
      .then((data) => {
        facetsMemory = data
        return data
      })
      .finally(() => {
        facetsInFlight = null
      })
  }
  return facetsInFlight
}

/**
 * Stale-While-Revalidate 加载全量干员轻量列表：
 * 1. 优先秒出 IndexedDB / 内存缓存
 * 2. 后台比对 /api/meta 指纹，有版本更新或无缓存时才拉取 /api/operators 并回写缓存
 */
export async function loadOperatorsSWR(
  onData: (ops: OperatorLite[], source: 'cache' | 'network') => void,
): Promise<OperatorLite[]> {
  if (opsMemory) {
    onData(opsMemory, 'cache')
    return opsMemory
  }

  const metaPromiseSafe = getMetaCached().catch(() => null)
  const cached = await idbGet<OperatorLite[]>('operators')
  const hasValidCache = Boolean(cached && Array.isArray(cached.data) && cached.data.length > 0)

  if (hasValidCache && cached) {
    opsMemory = cached.data
    onData(cached.data, 'cache')
    const meta = await metaPromiseSafe
    if (meta && cached.version === metaFingerprint(meta)) {
      return cached.data
    }
  }

  const fresh = await fetchOperatorsDedup()
  onData(fresh, 'network')
  const meta = await metaPromiseSafe
  if (meta) {
    void idbSet('operators', { version: metaFingerprint(meta), data: fresh, savedAt: Date.now() })
  }
  return fresh
}

export async function loadFacetsSWR(onData: (facets: Facets) => void): Promise<Facets> {
  if (facetsMemory) {
    onData(facetsMemory)
    return facetsMemory
  }

  const metaPromiseSafe = getMetaCached().catch(() => null)
  const cached = await idbGet<Facets>('facets')
  const hasValidCache = Boolean(cached && cached.data && Array.isArray(cached.data.sub_profession_tree))

  if (hasValidCache && cached) {
    facetsMemory = cached.data
    onData(cached.data)
    const meta = await metaPromiseSafe
    if (meta && cached.version === metaFingerprint(meta)) {
      return cached.data
    }
  }

  const fresh = await fetchFacetsDedup()
  onData(fresh)
  const meta = await metaPromiseSafe
  if (meta) {
    void idbSet('facets', { version: metaFingerprint(meta), data: fresh, savedAt: Date.now() })
  }
  return fresh
}

export function loadTimelineLazy(): Promise<TimelineEvent[]> {
  if (timelineMemory) return Promise.resolve(timelineMemory)
  if (!timelineInFlight) {
    timelineInFlight = api
      .timeline()
      .then((data) => {
        timelineMemory = data
        return data
      })
      .finally(() => {
        timelineInFlight = null
      })
  }
  return timelineInFlight
}

import type {
  Facets,
  Meta,
  OperatorDetail,
  OperatorLite,
  OperatorStoryGroup,
  StoryGroup,
  StoryReaderData,
  StorySearchHit,
  TimelineEvent,
  VoiceHit,
  VoiceLine,
} from './types'

interface GetOptions {
  signal?: AbortSignal
  credentials?: RequestCredentials
}

async function get<T>(url: string, opts?: AbortSignal | GetOptions): Promise<T> {
  const init: RequestInit =
    opts instanceof AbortSignal ? { signal: opts } : { signal: opts?.signal, credentials: opts?.credentials }
  const res = await fetch(url, init)
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const body = await res.json()
      if (body?.detail) detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {
      /* 非 JSON 响应，保留状态码 */
    }
    throw new Error(detail)
  }
  return res.json() as Promise<T>
}

export const api = {
  meta: () => get<Meta>('/api/meta'),
  operators: () => get<OperatorLite[]>('/api/operators'),
  facets: () => get<Facets>('/api/facets'),
  timeline: () => get<TimelineEvent[]>('/api/timeline'),
  operator: (id: string) => get<OperatorDetail>(`/api/operators/${encodeURIComponent(id)}`),
  voices: (id: string) => get<VoiceLine[]>(`/api/operators/${encodeURIComponent(id)}/voices`),
  operatorStories: (id: string) => get<OperatorStoryGroup[]>(`/api/operators/${encodeURIComponent(id)}/stories`),
  searchVoices: (q: string, offset: number, signal?: AbortSignal) =>
    get<{ total: number; items: VoiceHit[] }>(
      `/api/search/voices?q=${encodeURIComponent(q)}&limit=30&offset=${offset}`,
      signal,
    ),
  storyGroups: (entryType?: string, q?: string) => {
    const p = new URLSearchParams()
    if (entryType) p.set('entry_type', entryType)
    if (q) p.set('q', q)
    const qs = p.toString()
    return get<StoryGroup[]>(`/api/stories/groups${qs ? `?${qs}` : ''}`)
  },
  storyReader: (storyId: string) => get<StoryReaderData>(`/api/stories/${storyId}`),
  searchStories: (
    q: string,
    opts: { entryType?: string; charId?: string; offset?: number },
    signal?: AbortSignal,
  ) => {
    const p = new URLSearchParams({ q, limit: '20', offset: String(opts.offset ?? 0) })
    if (opts.entryType) p.set('entry_type', opts.entryType)
    if (opts.charId) p.set('char_id', opts.charId)
    return get<{ total: number; items: StorySearchHit[] }>(`/api/search/stories?${p.toString()}`, signal)
  },
}

export function avatarUrl(path: string | null): string | undefined {
  return path ? `/${path}` : undefined
}

export function illustUrl(portraitId: string | null | undefined): string | undefined {
  return portraitId ? `/api/illust?id=${encodeURIComponent(portraitId)}` : undefined
}

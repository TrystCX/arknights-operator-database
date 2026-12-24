import type {
  Facets,
  Meta,
  OperatorDetail,
  OperatorLite,
  OperatorStoryGroup,
  StoryGroup,
  StoryReaderData,
  StorySearchResponse,
  TimelineEvent,
  VoiceHit,
  VoiceLine,
  VoiceTitleFacet,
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
  voiceTitles: (signal?: AbortSignal) => get<VoiceTitleFacet[]>('/api/voices/titles', signal),
  searchVoices: (
    opts: { q?: string; voiceTitles?: string[]; charId?: string; offset?: number; limit?: number },
    signal?: AbortSignal,
  ) => {
    const p = new URLSearchParams()
    if (opts.q && opts.q.trim()) p.set('q', opts.q.trim())
    for (const vt of opts.voiceTitles ?? []) {
      if (vt && vt.trim()) p.append('voice_title', vt.trim())
    }
    if (opts.charId) p.set('char_id', opts.charId)
    p.set('limit', String(opts.limit ?? 30))
    p.set('offset', String(opts.offset ?? 0))
    return get<{ total: number; items: VoiceHit[] }>(`/api/search/voices?${p.toString()}`, signal)
  },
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
    return get<StorySearchResponse>(`/api/search/stories?${p.toString()}`, signal)
  },
}

export function avatarUrl(path: string | null): string | undefined {
  return path ? `/${path}` : undefined
}

export function voiceAudioUrl(folder: string, wordKey: string, voiceId: string): string {
  const params = new URLSearchParams({
    folder,
    word_key: wordKey,
    voice_id: voiceId,
  })
  return `/api/voice?${params.toString()}`
}

export function illustUrl(
  portraitId: string | null | undefined,
  opts?: { download?: boolean; filename?: string },
): string | undefined {
  if (!portraitId) return undefined
  const params = new URLSearchParams({ id: portraitId, quality: 'raw' })
  if (opts?.download) params.set('download', 'true')
  if (opts?.filename) params.set('filename', opts.filename)
  return `/api/illust?${params.toString()}`
}

import type { Facets, Meta, OperatorDetail, OperatorLite, TimelineEvent, VoiceHit, VoiceLine } from './types'

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal })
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
  searchVoices: (q: string, offset: number, signal?: AbortSignal) =>
    get<{ total: number; items: VoiceHit[] }>(
      `/api/search/voices?q=${encodeURIComponent(q)}&limit=30&offset=${offset}`,
      signal,
    ),
}

export function avatarUrl(path: string | null): string | undefined {
  return path ? `/${path}` : undefined
}

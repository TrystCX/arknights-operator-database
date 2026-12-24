import type { OperatorLite } from '../api/types'

export interface OperatorMatchResult {
  op: OperatorLite
  matchField: 'code_name' | 'appellation' | 'alias'
  matchedAlias?: string
  score: number
}

function scoreField(value: string, kw: string, baseExact: number, basePrefix: number, baseSub: number): number {
  const low = value.trim().toLowerCase()
  if (!low) return 0
  if (low === kw) return baseExact
  if (low.startsWith(kw)) return basePrefix - Math.min(low.length - kw.length, 10)
  if (low.includes(kw)) return baseSub - Math.min(low.indexOf(kw), 10)
  return 0
}

/**
 * 按干员代号、英文名与社区昵称/别名进行多级匹配排序。
 * - 语音搜索传 `dedupeByPerson: false`（保留异格/升变，因各有独立语音）
 * - 剧情搜索传 `dedupeByPerson: true`（按本体归并，本体优先）
 */
export function matchOperatorsByQuery(
  ops: OperatorLite[],
  rawQuery: string,
  options?: { limit?: number; dedupeByPerson?: boolean },
): OperatorMatchResult[] {
  const kw = rawQuery.trim().toLowerCase()
  if (!kw || ops.length === 0) return []
  const limit = options?.limit ?? 8
  const dedupeByPerson = Boolean(options?.dedupeByPerson)

  const candidates: OperatorMatchResult[] = []
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]
    let bestScore = scoreField(op.code_name, kw, 120, 96, 72)
    let matchField: 'code_name' | 'appellation' | 'alias' = 'code_name'
    let matchedAlias: string | undefined

    const appScore = op.appellation ? scoreField(op.appellation, kw, 108, 86, 62) : 0
    if (appScore > bestScore) {
      bestScore = appScore
      matchField = 'appellation'
      matchedAlias = undefined
    }

    const aliases = op.aliases
    if (aliases && aliases.length > 0) {
      for (let j = 0; j < aliases.length; j++) {
        const alias = aliases[j]
        const s = scoreField(alias, kw, 114, 90, 66)
        if (s > bestScore) {
          bestScore = s
          matchField = 'alias'
          matchedAlias = alias
        }
      }
    }

    if (bestScore > 0) {
      candidates.push({ op, matchField, matchedAlias, score: bestScore })
    }
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (b.op.rarity_num !== a.op.rarity_num) return b.op.rarity_num - a.op.rarity_num
    return a.op.code_name.localeCompare(b.op.code_name, 'zh-Hans-CN')
  })

  if (!dedupeByPerson) {
    return candidates.slice(0, limit)
  }

  const out: OperatorMatchResult[] = []
  const seen = new Set<string>()
  for (const item of candidates) {
    const pid = item.op.alter_base_char_id || item.op.canonical_operator_id
    if (seen.has(pid)) continue
    seen.add(pid)
    out.push(item)
    if (out.length >= limit) break
  }
  return out
}

import { useEffect } from 'react'

const BASE_TITLE = '明日方舟干员资料库'

export function useDocumentTitle(title: string) {
  useEffect(() => {
    const prev = document.title
    document.title = title ? `${title} — ${BASE_TITLE}` : BASE_TITLE
    return () => {
      document.title = prev
    }
  }, [title])
}

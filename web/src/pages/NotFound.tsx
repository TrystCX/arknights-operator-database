import { Link } from 'react-router-dom'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

export function NotFound() {
  useDocumentTitle('页面未找到')
  return (
    <div className="detail-page">
      <div className="empty-box">
        <div className="rhine-kicker mono">[ERR_404 // SECTOR_NOT_FOUND]</div>
        <h1 style={{ marginTop: 6, color: 'var(--rl-ink)' }}>观测节点不存在</h1>
        <p>目标档案坐标无效或尚未编入当前终端目录，请返回干员检索台重新检索。</p>
        <Link to="/" className="btn-accent" style={{ display: 'inline-block' }}>
          返回干员检索台
        </Link>
      </div>
    </div>
  )
}

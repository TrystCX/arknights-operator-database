import { Link } from 'react-router-dom'

export function NotFound() {
  return (
    <div className="detail-page">
      <div className="empty-box">
        <h1 style={{ marginTop: 0, color: '#fff' }}>页面不存在</h1>
        <p>请检查地址是否正确，或返回干员检索台重新查询。</p>
        <Link to="/" className="btn-accent" style={{ display: 'inline-block' }}>
          返回检索台
        </Link>
      </div>
    </div>
  )
}

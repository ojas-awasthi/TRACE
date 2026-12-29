import { pathLabel } from '../utils/categories.js'

export default function CategoryNav({ tree, categories, counts, onNavigate }) {
  const isRoot = categories[0].parentId === null
  return (
    <nav aria-label={isRoot ? 'Top-level categories' : 'Subcategories'}>
      {!isRoot && <h2>Subcategories</h2>}
      <ul className="categories">
        {categories.map(({ id, name, icon, color }) => {
          const total = counts.branch.get(id)
          const kids = tree.children.get(id).length
          return (
            <li key={id}>
              <button onClick={() => onNavigate(id)} title={pathLabel(tree, id)}>
                <span className="glyph" style={{ color }} aria-hidden="true">{icon}</span>
                <span>
                  <strong>{name}</strong>
                  <small>
                    {total} {total === 1 ? 'entry' : 'entries'}
                    {kids > 0 && ' · ' + kids + (kids === 1 ? ' subcategory' : ' subcategories')}
                  </small>
                </span>
                <span className="arrow" aria-hidden="true">›</span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

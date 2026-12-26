import { left } from '../lib/format'
import { Icon } from '../components/icons'

// The solid teal block always means "it is your turn".
export function Turn({ d, role, turn, title, text, actions, children }) {
  return (
    <section className="turn">
      <div className="turn-head">
        <div className="turn-top">
          <span>Your turn, {role.name}</span>
          {turn.until && <span className="with-icon"><Icon name="clock" size={17} />{left(turn.until, d.now)}</span>}
        </div>
        <h2>{title}</h2>
        <p>{text}</p>
        {actions && <div className="row">{actions}</div>}
      </div>
      {children && <div className="turn-body">{children}</div>}
    </section>
  )
}

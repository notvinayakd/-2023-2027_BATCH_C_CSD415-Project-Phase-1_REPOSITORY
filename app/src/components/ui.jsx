import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { short } from '../lib/format'
import { Icon } from './icons'

export function Button({ kind = 'main', icon, full, href, children, ...rest }) {
  const className = `btn btn-${kind}${full ? ' btn-full' : ''}`
  const body = (
    <>
      {icon && <Icon name={icon} size={19} />}
      <span>{children}</span>
    </>
  )
  return href ? (
    <a className={className} href={href} {...rest}>{body}</a>
  ) : (
    <button type="button" className={className} {...rest}>{body}</button>
  )
}

export const Card = ({ children, className = '' }) => <section className={`card ${className}`}>{children}</section>
export const Mono = ({ children }) => <span className="mono">{children}</span>
export const Address = ({ value }) => <span className="mono" title={value}>{short(value)}</span>

export const Tag = ({ tone = 'plain', icon, children }) => (
  <span className={`tag tag-${tone}`}>
    {icon && <Icon name={icon} size={15} />}
    {children}
  </span>
)
export const TestTag = () => <span className="test-tag">Testing phase only</span>

export const Note = ({ tone = 'warn', icon = 'warn', children }) => (
  <div className={`note note-${tone}`}>
    <Icon name={icon} size={21} />
    <div>{children}</div>
  </div>
)

export function Field({ label, hint, error, suffix, mono, multiline, ...input }) {
  const id = useId()
  const Box = multiline ? 'textarea' : 'input'
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="field-row">
        <Box
          id={id}
          className={mono ? 'mono' : ''}
          aria-invalid={!!error}
          aria-describedby={error || hint ? `${id}-note` : undefined}
          {...(multiline ? {} : { type: 'text' })}
          {...input}
        />
        {suffix && <span className="muted">{suffix}</span>}
      </div>
      {(error || hint) && (
        <span id={`${id}-note`} className={error ? 'field-error' : 'hint'}>{error || hint}</span>
      )}
    </div>
  )
}

export function Check({ title, children, ...input }) {
  return (
    <label className="check">
      <input type="checkbox" {...input} />
      <span>
        <strong>{title}</strong>
        {children && <span className="hint block">{children}</span>}
      </span>
    </label>
  )
}

export function Radio({ title, children, ...input }) {
  return (
    <label className="radio">
      <input type="radio" {...input} />
      <span className="grow">
        <strong>{title}</strong>
        {children && <span className="hint block">{children}</span>}
      </span>
    </label>
  )
}

// rows: arrays of cells. With no head, the first cell of a row is its label.
export function Table({ label, head, rows, widths }) {
  return (
    <div className="table-wrap">
      <table aria-label={label} className={head ? 'with-head' : ''}>
        {widths && (
          <colgroup>{widths.map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>
        )}
        {head && <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>}
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) =>
                j === 0 ? <th key={j} scope="row">{cell}</th> : <td key={j} data-head={head?.[j]}>{cell}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// The brand mark: three dots, two filled. Also shows real votes: y, n or -.
export function Votes({ votes }) {
  const count = (v) => votes.filter((x) => x === v).length
  const against = count('n') ? `, ${count('n')} against` : ''
  return (
    <svg role="img" aria-label={`${count('y')} of 3 for${against}`} className="votes" viewBox="0 0 56 16" width="56" height="16">
      {votes.map((v, i) => <circle key={i} cx={8 + 20 * i} cy="8" r="6.5" className={`vote-${v === 'y' ? 'yes' : v === 'n' ? 'no' : 'none'}`} />)}
    </svg>
  )
}

export const Logo = ({ size = 30 }) => (
  <span className="logo">
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 30 30">
      <circle cx="15" cy="15" r="13.5" fill="none" stroke="currentColor" strokeWidth="3" />
      <circle cx="15" cy="9.8" r="3.3" fill="currentColor" />
      <circle cx="10" cy="18.2" r="3.3" fill="currentColor" />
      <circle cx="20" cy="18.2" r="2.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
    </svg>
    <span>TrustLC</span>
  </span>
)

// The engraved pattern of bank paper, drawn from three rings of waves.
export function Rosette({ className = '' }) {
  const path = useMemo(() => {
    let out = ''
    for (const [radius, swing, waves, copies] of [[78, 20, 12, 6], [52, 16, 9, 6], [28, 12, 6, 5]])
      for (let c = 0; c < copies; c++) {
        const points = waves * 26
        for (let i = 0; i < points; i++) {
          const a = (2 * Math.PI * i) / points
          const r = radius + swing * Math.cos(waves * a + (2 * Math.PI * c) / copies)
          out += `${i ? 'L' : 'M'}${(100 + r * Math.cos(a)).toFixed(1)} ${(100 + r * Math.sin(a)).toFixed(1)}`
        }
        out += 'z'
      }
    return out
  }, [])
  return <svg aria-hidden="true" className={`rosette ${className}`} viewBox="0 0 200 200"><path d={path} /></svg>
}

// A button that opens a small panel. Closes on Escape or a click elsewhere.
export function Popover({ label, button, children }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const close = (e) => {
      if (e.key === 'Escape' || (e.type === 'mousedown' && !box.current?.contains(e.target))) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <div className="popover" ref={box}>
      <button type="button" className="header-btn" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {button}
      </button>
      {open && <div className="popover-panel">{children(() => setOpen(false))}</div>}
    </div>
  )
}

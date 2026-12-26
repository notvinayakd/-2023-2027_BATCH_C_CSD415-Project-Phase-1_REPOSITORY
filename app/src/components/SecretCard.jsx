import { useMemo } from 'react'
import { createPortal } from 'react-dom'
import { cardText, qrModules, spaced } from '../lib/card'
import { Logo, Rosette } from './ui'

export function Qr({ text, size, label }) {
  const { size: n, path } = useMemo(() => qrModules(text), [text])
  return (
    <svg role="img" aria-label={label} width={size} height={size} viewBox={`-4 -4 ${n + 8} ${n + 8}`} shapeRendering="crispEdges" className="qr">
      <path d={path} />
    </svg>
  )
}

// The A6 card. It is not on the screen: only printing shows it, and then
// nothing else is printed. See @media print in styles.css.
export function Card({ address, reference, secret }) {
  return createPortal(
    <div className="secret-card" aria-hidden="true">
      <Rosette />
      <Logo size={28} />
      <div className="secret-card-main">
        <Qr text={cardText(address, secret)} size={196} label="Secret QR code" />
        <div>
          <h1>Goods arrived? Scan this to accept</h1>
          <p>Open this escrow in TrustLC and press Scan the card. You choose whether to pay after scanning.</p>
        </div>
      </div>
      <div className="secret-card-foot">
        <div>If the camera fails, type<br /><strong className="mono">{spaced(secret)}</strong></div>
        <div>Escrow<br /><strong className="mono">{reference}</strong></div>
      </div>
    </div>,
    document.body
  )
}

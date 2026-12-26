import { useEffect } from 'react'
import { NETWORK } from '../lib/config'
import { shortHash } from '../lib/format'
import { Icon } from './icons'

// What is happening with the last button pressed. Good news goes away by
// itself; problems stay until closed.
export default function Toasts({ toast, onClose }) {
  useEffect(() => {
    if (!toast || toast.stay || toast.tone !== 'ok') return undefined
    const id = setTimeout(onClose, 9000)
    return () => clearTimeout(id)
  }, [toast, onClose])

  return (
    <div className="toasts" role="status">
      {toast && (
        <div className={`toast toast-${toast.tone ?? 'plain'}`}>
          <Icon name={toast.icon} size={24} />
          <div className="grow">
            <strong>{toast.title}</strong>
            <span className="muted block">{toast.text}</span>
            {toast.tx &&
              (NETWORK.explorer ? (
                <a href={`${NETWORK.explorer}/tx/${toast.tx}`} target="_blank" rel="noreferrer">View the transaction</a>
              ) : (
                <span className="hint block">Transaction <span className="mono">{shortHash(toast.tx)}</span></span>
              ))}
          </div>
          {!toast.stay && (
            <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" size={18} /></button>
          )}
        </div>
      )}
    </div>
  )
}

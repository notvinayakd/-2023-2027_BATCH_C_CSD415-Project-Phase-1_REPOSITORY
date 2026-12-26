import { useEffect, useState } from 'react'
import { useApp } from '../lib/app'
import { about, openFile } from '../lib/files'

// Opens a file by its fingerprint. Until the wallet has signed in, its name is
// not known, so the link says what it does instead.
export function FileLink({ hash, deal, children }) {
  const { account, signedIn, explainTo, noteSignIn } = useApp()
  const [file, setFile] = useState(undefined)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    if (account) about(hash, deal, account).then((f) => current && setFile(f), () => {})
    return () => {
      current = false
    }
    // The fingerprint alone decides which file it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, account, signedIn])
  if (!account) return <span className="muted">Only for the people in this escrow</span>
  if (file === null) return <span className="muted">Not added yet</span>
  const open = async () => {
    setBusy(true)
    try {
      await openFile(hash, deal, account)
      noteSignIn()
    } catch (error) {
      explainTo(error, 'The file did not open')
    } finally {
      setBusy(false)
    }
  }
  return <button type="button" className="link" disabled={busy} onClick={open}>{busy ? 'Opening…' : children ?? file?.name ?? 'Open the file'}</button>
}

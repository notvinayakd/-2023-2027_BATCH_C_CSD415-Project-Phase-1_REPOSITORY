import { useEffect, useState } from 'react'
import { getBundle, PROOF_ACCEPT, readFile, sizeText } from '../lib/files'
import { useApp } from '../lib/app'
import { isSignedIn } from '../lib/session'
import { isSet } from '../lib/turn'
import { FileLink } from './FileLink'
import { FileRow } from './FileRow'
import { Button } from './ui'

const MOST = 5

// Choose several proof files for a claim or an answer.
export function Proof({ files, onChange, hint }) {
  const [error, setError] = useState('')
  const add = async (list) => {
    try {
      const read = await Promise.all(list.map((file) => readFile(file, 'proof')))
      const next = [...files, ...read.filter((r) => !files.some((f) => f.hash === r.hash))]
      setError(next.length > MOST ? `At most ${MOST} files.` : '')
      onChange(next.slice(0, MOST))
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <div className="stack-tight">
      {files.map((f) => (
        <div key={f.hash} className="file-row file-row-filled">
          <div className="grow"><strong>{f.name}</strong><span className="hint block">{sizeText(f.size)}</span></div>
          <Button kind="plain" onClick={() => onChange(files.filter((x) => x !== f))}>Remove</Button>
        </div>
      ))}
      <FileRow title="Photos or other proof" detail={hint} accept={PROOF_ACCEPT} multiple action="Add files" onFiles={add} />
      {error && <span className="field-error" role="alert">{error}</span>}
    </div>
  )
}

// Links to the proof files behind one fingerprint.
export function ProofLinks({ hash, deal }) {
  const { account, signedIn, explainTo, noteSignIn } = useApp()
  const [list, setList] = useState(null)
  const any = isSet(hash)
  useEffect(() => {
    let current = true
    // The names are inside a small list, which only this escrow's people may read.
    if (any && account && isSignedIn(account)) getBundle(hash, deal, account).then((l) => current && setList(l), () => {})
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, account, signedIn])
  if (!any) return <span className="hint">No files added</span>
  if (!account) return <span className="hint">Files are only for the people in this escrow</span>
  if (list) return <>{list.map((f) => <span key={f.hash} className="block"><FileLink hash={f.hash} deal={deal}>{f.name}</FileLink></span>)}</>
  const show = () => getBundle(hash, deal, account).then((l) => { setList(l); noteSignIn() }, (error) => explainTo(error, 'The files did not open'))
  return <button type="button" className="link" onClick={show}>Show the files</button>
}

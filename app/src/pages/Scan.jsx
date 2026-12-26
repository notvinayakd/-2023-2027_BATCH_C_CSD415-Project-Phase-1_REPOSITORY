import { useCallback, useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { NETWORK } from '../lib/config'
import { linkTo, useApp } from '../lib/app'
import { cardHash, escrowAt, PHASE } from '../lib/escrow'
import { cleanSecret, readCard, spaced } from '../lib/card'
import { situation } from '../lib/turn'
import { dayTime, pol, quantity, same } from '../lib/format'
import { Icon } from '../components/icons'
import { Address, Button, Card, Field, Note, Rosette, Table } from '../components/ui'

const Bar = ({ onBack, href }) => (
  <header className="scan-bar">
    {href ? <a href={href}><Icon name="back" />Back</a> : <button type="button" onClick={onBack}><Icon name="back" />Back</button>}
  </header>
)

function readImage(source, width, height) {
  // A smaller picture is read faster, and a card fills most of it anyway.
  const scale = Math.min(1, 900 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  pen.drawImage(source, 0, 0, canvas.width, canvas.height)
  const { data } = pen.getImageData(0, 0, canvas.width, canvas.height)
  return jsQR(data, canvas.width, canvas.height)?.data ?? ''
}

function Camera({ onText }) {
  const video = useRef(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    let stream
    let stopped = false
    let timer
    const look = () => {
      const v = video.current
      if (stopped || !v) return
      if (v.videoWidth) {
        const text = readImage(v, v.videoWidth, v.videoHeight)
        if (text) onText(text)
      }
      timer = setTimeout(look, 200)
    }
    const start = async () => {
      try {
        if (!navigator.mediaDevices) throw new Error('no camera')
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (stopped) return stream.getTracks().forEach((t) => t.stop())
        video.current.srcObject = stream
        await video.current.play()
        look()
      } catch (e) {
        if (!stopped) setProblem(e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for this page in your browser, or type the code.' : 'No camera found here. Type the code instead.')
      }
      return undefined
    }
    start()
    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onText])
  return (
    <div className="camera">
      {problem ? <p>{problem}</p> : <><video ref={video} muted playsInline /><span className="corners"><i /><i /><i /><i /></span></>}
    </div>
  )
}

// Scan -> decide -> paid. Finding the right card pays nothing by itself.
export default function Scan({ d, role }) {
  const { send, setToast } = useApp()
  const [view, setView] = useState('camera') // camera, type or accept
  const [secret, setSecret] = useState('')
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState('')
  const picture = useRef(null)
  const back = linkTo(d.address)
  const canClaim = situation(d) === 'delivered'
  const report = (kind) => canClaim && <Button kind={kind} full href={linkTo(d.address, 'claim')}>Report a problem</Button>

  const matches = useCallback((s) => cardHash(d.address, NETWORK.chainId, s) === d.secretHash, [d.address, d.secretHash])
  const onText = useCallback((text) => {
    const card = readCard(text)
    if (!card) return setProblem('This is not a TrustLC card. Use the paper card from inside the package.')
    if (!same(card.address, d.address)) return setProblem('This card belongs to another escrow.')
    if (!matches(card.secret)) return setProblem('This card does not match this escrow. If it came from the package, report a problem.')
    setProblem('')
    setSecret(card.secret)
    return setView('accept')
  }, [d.address, matches])

  const onPicture = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    try {
      const image = await createImageBitmap(file)
      const text = readImage(image, image.width, image.height)
      if (text) onText(text)
      else setProblem('No code found in this picture.')
    } catch {
      setProblem('This picture could not be opened.')
    }
  }
  const checkTyped = (e) => {
    e.preventDefault()
    const s = cleanSecret(typed)
    if (s.length !== 16) return setProblem('The code has 16 letters and numbers.')
    if (!matches(s)) return setProblem('This code does not match. Check each character. If it is right and still does not match, report a problem.')
    setProblem('')
    setSecret(s)
    return setView('accept')
  }
  const accept = async () => {
    const paid = await send({ contract: escrowAt(d.address), method: 'acceptGoods', args: [secret], done: { title: 'Done. The seller is paid', text: `${pol(d.terms.amount)} POL went to the seller.` } })
    if (paid) setToast(null) // the whole screen says it already
  }

  if (d.phase === PHASE.Paid)
    return (
      <div className="scan scan-done">
        <main>
          <div className="done-mark"><Rosette /><span><Icon name="check" size={50} /></span></div>
          <h1>The seller is paid</h1>
          <p>{pol(d.terms.amount)} POL went to <Address value={d.seller} /> on {dayTime(d.closedAt)}. This escrow is finished.</p>
          <div className="scan-foot"><Button kind="white" full href={back}>See the escrow</Button><Button kind="outline" full href="#/">Back to my escrows</Button></div>
        </main>
      </div>
    )
  if (role.key !== 'buyer' || d.phase !== PHASE.Shipped)
    return (
      <div className="scan"><Bar href={back} /><main>
        <h1>Nothing to accept here</h1>
        <p>{role.key === 'buyer' ? 'The card can be used after the seller has shipped, and before the escrow ends.' : 'Only the buyer’s own wallet can use the card.'}</p>
        <Button kind="plain" full href={back}>Go to the escrow</Button>
      </main></div>
    )

  if (view === 'accept')
    return (
      <div className="scan"><Bar onBack={() => setView('camera')} /><main>
        <span className="right-card"><Icon name="check" size={22} />This is the right card</span>
        <h1>Are these the goods you ordered?</h1>
        <Card>
          <Table label="What you accept" widths={[32, 68]} rows={[
            ['Goods', d.terms.goods],
            ['Quantity', quantity(d.terms)],
            ['Seller', <Address value={d.seller} />],
            ['You pay', <><strong className="big">{pol(d.terms.amount)} POL</strong>, already locked</>],
          ]} />
        </Card>
        <p>Look inside before you accept. Accepting pays the seller now, accepts the documents as they are, and cannot be undone.</p>
        <div className="scan-foot"><Button full onClick={accept}>Accept and pay {pol(d.terms.amount)} POL</Button>{report('danger')}</div>
      </main></div>
    )

  if (view === 'type')
    return (
      <div className="scan"><Bar onBack={() => { setProblem(''); setView('camera') }} /><main>
        <h1>Type the code from the card</h1>
        <p>It is at the bottom of the card, 16 letters and numbers.</p>
        <form className="stack grow" onSubmit={checkTyped}>
          <Field label="Code" mono autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="K7QM-2XPD-9RVA-H4TE" className="mono code-input" value={typed} onChange={(e) => { setTyped(spaced(cleanSecret(e.target.value).slice(0, 16))); setProblem('') }} />
          {problem && <Note tone="bad"><span role="alert">{problem}</span></Note>}
          <div className="scan-foot"><Button full type="submit">Check the code</Button>{report('plain')}</div>
        </form>
      </main></div>
    )

  return (
    <div className="scan scan-dark"><Bar href={back} /><main>
      <div className="scan-title"><h1>Point at the code on the card</h1><p>It is on the paper card inside the package.</p></div>
      <Camera onText={onText} />
      {problem && <Note tone="bad"><span role="alert">{problem}</span></Note>}
      <div className="scan-foot">
        <Button kind="white" full onClick={() => { setProblem(''); setView('type') }}>Type the code instead</Button>
        <input ref={picture} type="file" accept="image/*" hidden aria-label="Picture of the card" onChange={onPicture} />
        <Button kind="outline" full onClick={() => picture.current.click()}>Use a picture of the card</Button>
        {canClaim && <Button kind="outline" full href={linkTo(d.address, 'claim')}>There is no card</Button>}
      </div>
    </main></div>
  )
}

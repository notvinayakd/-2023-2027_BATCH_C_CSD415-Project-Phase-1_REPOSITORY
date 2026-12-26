import { useRef } from 'react'
import { Icon } from './icons'
import { Button } from './ui'

export function FileRow({ title, detail, accept, multiple, filled, action, onFiles }) {
  const input = useRef(null)
  return (
    <div className={`file-row ${filled ? 'file-row-filled' : ''}`}>
      <Icon name={filled ? 'check' : 'doc'} size={24} />
      <div className="grow"><strong>{title}</strong><span className="hint block">{detail}</span></div>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        aria-label={title}
        onChange={(e) => {
          const files = [...e.target.files]
          e.target.value = '' // so the same file can be chosen again
          if (files.length) onFiles(files)
        }}
      />
      <Button kind="plain" icon={filled ? undefined : 'up'} onClick={() => input.current.click()}>{action}</Button>
    </div>
  )
}

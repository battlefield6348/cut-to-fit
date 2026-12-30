import { useEffect, useRef, type ReactNode } from 'react'

/** 使用原生 dialog：焦點鎖定、Esc 關閉由瀏覽器處理。 */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button className="plain" onClick={() => ref.current?.close()} aria-label="關閉">✕</button>
      </header>
      {children}
    </dialog>
  )
}

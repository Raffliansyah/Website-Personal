import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

export default function StudioDialog({ label, className = '', close, children }: {
  label: string
  className?: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return <dialog ref={ref} aria-label={label} className={'studio-dialog ' + className}
    onCancel={event => { event.preventDefault(); close() }}>
    {children}
  </dialog>
}

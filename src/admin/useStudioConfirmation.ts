import { useState } from 'react'

export function useStudioConfirmation() {
  const [pending, setPending] = useState<{ message: string; confirm: () => void }>()
  return { pending, request: (message: string, confirm: () => void) => setPending({ message, confirm }),
    close: () => setPending(undefined) }
}

import type { useStudioConfirmation } from './useStudioConfirmation'
import StudioDialog from './StudioDialog'

export function StudioConfirmation({ confirmation, locale }: {
  confirmation: ReturnType<typeof useStudioConfirmation>
  locale: 'en' | 'id'
}) {
  const { pending, close } = confirmation
  if (!pending) return null
  return <StudioDialog label={pending.message} close={close}>
    <h2>{pending.message}</h2>
    <div className="studio-dialog-actions">
      <button className="admin-button admin-button--secondary" onClick={close} type="button">{locale === 'id' ? 'Batal' : 'Cancel'}</button>
      <button className="admin-button admin-button--primary" onClick={() => { close(); pending.confirm() }} type="button">{locale === 'id' ? 'Konfirmasi' : 'Confirm'}</button>
    </div>
  </StudioDialog>
}

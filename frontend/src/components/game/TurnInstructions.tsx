import { Gamepad2 } from 'lucide-react'
import type { PlayerInputMode } from '../../lib/types'
import { GtaButton } from '../ui/GtaButton'

export function TurnInstructions({ inputMode, onDismiss }: { inputMode: PlayerInputMode; onDismiss: () => void }) {
  return (
    <aside aria-label="Instrucciones de inicio del turno" className="flex shrink-0 items-center gap-3 border-b border-turquoise/35 bg-ink-800 px-3 py-2 text-sm sm:px-4">
      <Gamepad2 className="hidden size-5 shrink-0 text-turquoise sm:block" aria-hidden="true" />
      <div className="grow leading-snug" role="status">
        <p className="font-bold text-turquoise">Ya puedes jugar</p>
        <p className="text-xs text-cream/85">
          {inputMode === 'touch'
            ? 'Usa el stick izquierdo para moverte y el derecho para mirar. Toca △ para entrar o salir de un vehículo. Si prefieres jugar en horizontal, amplía el vídeo.'
            : 'Haz clic en el vídeo para usar el ratón y muévete con WASD. F te permite entrar o salir de un vehículo y B cambia el modo de conducción. Esc libera el ratón.'}
        </p>
      </div>
      <GtaButton variant="ghost" size="sm" className="shrink-0" onClick={onDismiss}>Entendido</GtaButton>
    </aside>
  )
}

'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Pencil } from 'lucide-react'
import { Button, Badge } from '@/components/ui'
import { startActionLoader, stopActionLoader } from '@/lib/action-events'
import { money } from '@/lib/utils'

const STATUS_LABELS: Record<string, string> = {
  UNPAID: 'Non payé',
  PARTIALLY_PAID: 'Partiellement payé',
  PAID: 'Totalement payé',
}

const STATUS_TONES: Record<string, 'red' | 'amber' | 'green'> = {
  UNPAID: 'red',
  PARTIALLY_PAID: 'amber',
  PAID: 'green',
}

export function EditSalePayment({
  saleId,
  totalTTC,
  paidAmount,
  paymentStatus,
  disabled,
  variant = 'inline',
  action,
}: {
  saleId: string
  totalTTC: number
  paidAmount: number
  paymentStatus: string
  disabled?: boolean
  variant?: 'row' | 'inline'
  action: (id: string, paidAmount: number, status: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID') => Promise<{ success: boolean; error?: string }>
}) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(String(paidAmount))
  const [error, setError] = useState<string>()
  const [pending, startTransition] = useTransition()
  const router = useRouter()

  const parsed = Number(value.replace(',', '.'))
  const valid = Number.isFinite(parsed) && parsed >= 0 && parsed <= totalTTC + 0.001
  const remaining = Math.max(0, Math.round((totalTTC - (valid ? parsed : paidAmount)) * 1000) / 1000)

  const openEditor = () => {
    setValue(String(paidAmount))
    setError(undefined)
    setOpen(true)
  }

  const save = (status: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID') => {
    if (!valid) {
      setError('Montant invalide')
      return
    }
    setError(undefined)
    startActionLoader()
    startTransition(async () => {
      try {
        const res = await action(saleId, Math.round(parsed * 1000) / 1000, status)
        if (!res.success) {
          setError(res.error ?? 'Erreur')
          return
        }
        setOpen(false)
        router.refresh()
      } finally {
        stopActionLoader()
      }
    })
  }

  const editorButton = !disabled ? (
    <button
      type="button"
      onClick={openEditor}
      className="text-white/40 hover:text-accent-400"
      aria-label="Modifier le paiement"
      title="Modifier le paiement"
    >
      <Pencil className="h-3.5 w-3.5" />
    </button>
  ) : null

  const label = STATUS_LABELS[paymentStatus] ?? paymentStatus
  const tone = STATUS_TONES[paymentStatus] ?? 'slate'

  return (
    <>
      {variant === 'inline' ? (
        <span className="inline-flex items-center gap-1.5">
          <Badge tone={tone}>{label}</Badge>
          {editorButton}
        </span>
      ) : (
        <div className="flex items-center gap-2">
          <Badge tone={tone}>{label}</Badge>
          {editorButton}
        </div>
      )}

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#2A2A2A] bg-[#151515] p-6 shadow-xl">
            <h3 className="font-display text-base font-semibold text-white">Statut de paiement</h3>
            <p className="mt-1 text-xs text-white/50">
              Le montant encaissé détermine le chiffre d&apos;affaires et le gain TTC réels de l&apos;année.
            </p>
            <div className="mt-4 flex items-center gap-2">
              {(['UNPAID', 'PARTIALLY_PAID', 'PAID'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    if (st === 'UNPAID') setValue('0')
                    else if (st === 'PAID') setValue(String(totalTTC))
                    else if (Number(value) === 0 || Number(value) >= totalTTC) setValue(String(Math.round(totalTTC / 2 * 1000) / 1000))
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                    (parsed >= totalTTC - 0.001 ? 'PAID' : parsed > 0 ? 'PARTIALLY_PAID' : 'UNPAID') === st
                      ? 'border-accent-400 bg-accent-400/15 text-accent-300'
                      : 'border-[#2A2A2A] text-white/60 hover:bg-white/5'
                  }`}
                >
                  {STATUS_LABELS[st]}
                </button>
              ))}
            </div>
            <label className="mt-4 block text-xs font-medium text-white/60" htmlFor="sale-paid">
              Montant payé (DT)
            </label>
            <input
              id="sale-paid"
              type="number"
              min="0"
              max={totalTTC}
              step="0.001"
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (valid) save(parsed >= totalTTC - 0.001 ? 'PAID' : parsed > 0 ? 'PARTIALLY_PAID' : 'UNPAID')
                }
              }}
              className="mt-1 h-10 w-full rounded-lg border border-[#2A2A2A] bg-[#0B0B0B] px-3 text-sm text-white focus:border-accent-400 focus:outline-none"
            />
            <div className="mt-3 space-y-1 text-xs text-white/50">
              <div className="flex justify-between"><span>Total TTC</span><span>{money(totalTTC)}</span></div>
              <div className="flex justify-between"><span>Reste à payer</span><span className="text-amber-400">{money(remaining)}</span></div>
            </div>
            {!valid ? <p className="mt-2 text-xs text-red-400">Montant invalide (entre 0 et {money(totalTTC)}).</p> : null}
            {error ? <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p> : null}
            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>Annuler</Button>
              <Button
                type="button"
                onClick={() => save(parsed >= totalTTC - 0.001 ? 'PAID' : parsed > 0 ? 'PARTIALLY_PAID' : 'UNPAID')}
                disabled={pending || !valid}
              >
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {pending ? 'Enregistrement…' : 'Enregistrer'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}

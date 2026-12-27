'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Save, Lock, RefreshCw } from 'lucide-react'
import { Button, Input, Label } from '@/components/ui'
import { money, dateInputValue } from '@/lib/utils'
import { startActionLoader, stopActionLoader } from '@/lib/action-events'

export interface WeeklyClosingFormData {
  id: string
  weekStart: Date
  revenueTTC: string
  purchasesTTC: string
  otherExpensesTTC: string
  costOfGoodsTTC: string
  cashOnHandTTC: string
  notes: string
}

/**
 * Saisie du bilan hebdomadaire, puis verrouillage.
 *
 * Le chiffre d'affaires et le coût de revient sont pré-remplis automatiquement
 * à partir des ventes de la semaine, les dépenses à partir du module Dépenses.
 * Le report de caisse reprend le reste en caisse de la semaine précédente.
 * La marge brute (CA − coût de revient) et le résultat net (report + CA −
 * achats − dépenses − autres) sont recalculés ici, la base ne les recalcule pas.
 * La clôture est une action séparée pour ne pas verrouiller une semaine par
 * mégarde.
 */
export function WeeklyClosingForm({
  closing,
  defaultWeekStart,
  monthly = false,
  auto,
  autoValuesAction,
  action,
  closeAction,
  reopenAction,
}: {
  closing: WeeklyClosingFormData | null
  /** Début de période proposé quand aucune clôture n'existe encore. */
  defaultWeekStart: Date
  /** Clôture mensuelle (à partir de 2027) au lieu d'hebdomadaire. */
  monthly?: boolean
  /** Valeurs calculées automatiquement à partir des ventes, achats et dépenses de la période. */
  auto: {
    revenueTTC: number
    purchasesTTC: number
    costOfGoodsTTC: number
    expensesTTC: number
    openingCashTTC: number
    missingCostLines: number
  }
  /** Recalcule les valeurs automatiques pour la période choisie. */
  autoValuesAction: (periodStart: string) => Promise<{
    success: boolean
    error?: string
    revenueTTC?: number
    purchasesTTC?: number
    costOfGoodsTTC?: number
    expensesTTC?: number
    openingCashTTC?: number
    missingCostLines?: number
  }>
  action: (fd: FormData) => Promise<{ success: boolean; error?: string }>
  closeAction: (id: string) => Promise<{ success: boolean; error?: string }>
  reopenAction: (id: string) => Promise<{ success: boolean; error?: string }>
}) {
  const router = useRouter()
  const [error, setError] = useState<string>()
  const [pending, startTransition] = useTransition()

  const [autoRevenue, setAutoRevenue] = useState(String(auto.revenueTTC))
  const [autoPurchases, setAutoPurchases] = useState(String(auto.purchasesTTC))
  const [autoCost, setAutoCost] = useState(String(auto.costOfGoodsTTC))
  const [autoExpenses, setAutoExpenses] = useState(String(auto.expensesTTC))
  const [autoOpeningCash, setAutoOpeningCash] = useState(String(auto.openingCashTTC))
  const [missing, setMissing] = useState(auto.missingCostLines)

  const [weekStart, setWeekStart] = useState(dateInputValue(closing?.weekStart ?? defaultWeekStart))
  const [revenue, setRevenue] = useState(closing?.revenueTTC ?? String(auto.revenueTTC))
  const [purchases, setPurchases] = useState(closing?.purchasesTTC ?? String(auto.purchasesTTC))
  const [expenses, setExpenses] = useState(String(auto.expensesTTC))
  const [other, setOther] = useState(closing?.otherExpensesTTC ?? '')
  const [costOfGoods, setCostOfGoods] = useState(closing?.costOfGoodsTTC ?? String(auto.costOfGoodsTTC))
  const [openingCash, setOpeningCash] = useState(String(auto.openingCashTTC))
  const [cashOnHand, setCashOnHand] = useState(closing?.cashOnHandTTC ?? '')

  const num = (v: string) => {
    const n = parseFloat(v)
    return Number.isFinite(n) ? n : 0
  }
  const gain = useMemo(
    () =>
      Math.round(
        (num(openingCash) + num(revenue) - num(purchases) - num(expenses) - num(other)) * 1000,
      ) / 1000,
    [openingCash, revenue, purchases, expenses, other],
  )
  const margin = useMemo(
    () => Math.round((num(revenue) - num(costOfGoods)) * 1000) / 1000,
    [revenue, costOfGoods],
  )
  const resetToAuto = () => {
    setRevenue(autoRevenue)
    if (monthly) setPurchases(autoPurchases)
    setCostOfGoods(autoCost)
    setExpenses(autoExpenses)
    setOpeningCash(autoOpeningCash)
  }
  // Changer de semaine recalcule les valeurs automatiques (création seulement).
  const onWeekStartChange = (value: string) => {
    setWeekStart(value)
    if (closing || !value) return
    startTransition(async () => {
      const res = await autoValuesAction(value)
      if (!res.success) return
      const rev = String(res.revenueTTC ?? 0)
      const pur = String(res.purchasesTTC ?? 0)
      const cost = String(res.costOfGoodsTTC ?? 0)
      const exp = String(res.expensesTTC ?? 0)
      const opening = String(res.openingCashTTC ?? 0)
      setAutoRevenue(rev)
      setAutoPurchases(pur)
      setAutoCost(cost)
      setAutoExpenses(exp)
      setAutoOpeningCash(opening)
      setMissing(res.missingCostLines ?? 0)
      setRevenue(rev)
      if (monthly) setPurchases(pur)
      setCostOfGoods(cost)
      setExpenses(exp)
      setOpeningCash(opening)
    })
  }

  // La date saisie borne la période : on affiche sa date de fin.
  const periodEndLabel = useMemo(() => {
    const [y, m, d] = weekStart.split('-').map(Number)
    if (!y || !m || !d) return ''
    const end = monthly ? new Date(y, m, 0) : new Date(y, m - 1, d + 6)
    return end.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })
  }, [weekStart, monthly])

  const run = (fn: () => Promise<{ success: boolean; error?: string }>) => {
    setError(undefined)
    startActionLoader()
    startTransition(async () => {
      try {
        const res = await fn()
        if (!res.success) {
          setError(res.error ?? 'Erreur')
          return
        }
        router.refresh()
      } finally {
        stopActionLoader()
      }
    })
  }

  return (
    <div className="space-y-5">
      {error ? <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">{error}</p> : null}

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          const fd = new FormData(e.currentTarget)
          if (closing) fd.set('weekStart', dateInputValue(closing.weekStart))
          run(() => action(fd))
        }}
      >
        {closing ? <input type="hidden" name="weekStart" value={dateInputValue(closing.weekStart)} /> : null}

        {closing ? null : (
          <div className="rounded-lg border border-[#2A2A2A] bg-[#151515] p-4">
            <Label htmlFor="weekStart">{monthly ? 'Mois à clôturer (1er du mois) *' : 'Semaine à clôturer (mardi) *'}</Label>
            <Input
              id="weekStart"
              name="weekStart"
              type="date"
              required
              value={weekStart}
              onChange={(e) => onWeekStartChange(e.target.value)}
            />
            <p className="mt-1 text-xs text-white/40">
              {periodEndLabel
                ? (monthly
                    ? `Mois se terminant le ${periodEndLabel}. Choisissez un mois passé pour régulariser une clôture en retard.`
                    : `Du mardi saisi au lundi ${periodEndLabel}. Choisissez une date passée pour régulariser une semaine en retard.`)
                : (monthly ? 'Sélectionnez le 1er du mois à clôturer.' : 'Sélectionnez le mardi de la semaine à clôturer.')}
            </p>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="revenueTTC">Chiffre d&apos;affaires TTC *</Label>
            <Input
              id="revenueTTC"
              name="revenueTTC"
              type="number"
              step="0.001"
              min="0"
              required
              value={revenue}
              onChange={(e) => setRevenue(e.target.value)}
              placeholder="0,000"
            />
            <p className="mt-1 text-xs text-white/40">Pré-rempli avec {monthly ? 'les encaissements du mois' : 'les ventes de la semaine'} (modifiable).</p>
          </div>
          <div>
            <Label htmlFor="costOfGoodsTTC">Prix de revient TTC des articles vendus *</Label>
            <Input
              id="costOfGoodsTTC"
              name="costOfGoodsTTC"
              type="number"
              step="0.001"
              min="0"
              required
              value={costOfGoods}
              onChange={(e) => setCostOfGoods(e.target.value)}
              placeholder="0,000"
            />
            <p className="mt-1 text-xs text-white/40">
              Coût d&apos;achat TTC des articles vendus (modifiable).
              {missing > 0 ? (
                <span className="text-amber-400">
                  {' '}
                  {missing} ligne(s) sans prix de revient : valeur partielle.
                </span>
              ) : null}
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="purchasesTTC">Achats TTC *</Label>
            <Input
              id="purchasesTTC"
              name="purchasesTTC"
              type="number"
              step="0.001"
              min="0"
              required
              readOnly={monthly}
              value={purchases}
              onChange={(e) => setPurchases(e.target.value)}
              className={monthly ? 'cursor-not-allowed opacity-70' : undefined}
              placeholder="0,000"
            />
            {monthly ? (
              <p className="mt-1 text-xs text-white/40">
                Calculé automatiquement : somme des factures d&apos;achat validées du mois (section Achats).
              </p>
            ) : null}
          </div>
          <div>
            <Label htmlFor="expensesTTC">Dépenses TTC *</Label>
            <Input
              id="expensesTTC"
              name="expensesTTC"
              type="number"
              step="0.001"
              min="0"
              required
              readOnly
              value={expenses}
              className="cursor-not-allowed opacity-70"
              placeholder="0,000"
            />
            <p className="mt-1 text-xs text-white/40">
              Calculé automatiquement : somme des dépenses datées dans la {monthly ? 'période' : 'semaine'} (section Dépenses).
              Utilisez « Autres dépenses » pour un montant non enregistré.
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="otherExpensesTTC">Autres dépenses TTC</Label>
            <Input
              id="otherExpensesTTC"
              name="otherExpensesTTC"
              type="number"
              step="0.001"
              min="0"
              value={other}
              onChange={(e) => setOther(e.target.value)}
              placeholder="0,000"
            />
          </div>
          <div className="flex items-end">
            <Button type="button" variant="outline" onClick={resetToAuto}>
              <RefreshCw className="h-4 w-4" />
              Recalculer CA${monthly ? ', achats' : ''}, dépenses et report
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="openingCashTTC">Report de caisse ({monthly ? 'mois précédent' : 'semaine précédente'}, TTC)</Label>
            <Input
              id="openingCashTTC"
              type="number"
              step="0.001"
              min="0"
              readOnly
              value={openingCash}
              className="cursor-not-allowed opacity-70"
              placeholder="0,000"
            />
            <p className="mt-1 text-xs text-white/40">
              Reste en caisse de la {monthly ? 'période' : 'semaine'} précédente, ajouté au résultat de cette {monthly ? 'période' : 'semaine'}.
            </p>
          </div>
          <div>
            <Label htmlFor="cashOnHandTTC">Montant en caisse à la fin de la {monthly ? 'période' : 'semaine'} (TTC)</Label>
            <Input
              id="cashOnHandTTC"
              name="cashOnHandTTC"
              type="number"
              step="0.001"
              min="0"
              value={cashOnHand}
              onChange={(e) => setCashOnHand(e.target.value)}
              placeholder="0,000"
            />
            <p className="mt-1 text-xs text-white/40">
              Espèces physiquement présentes en caisse au dernier jour de la {monthly ? 'période' : 'semaine'}.
            </p>
          </div>
        </div>

        <div>
          <Label htmlFor="notes">Notes</Label>
          <textarea
            id="notes"
            name="notes"
            rows={2}
            defaultValue={closing?.notes ?? ''}
            className="w-full rounded-lg border border-[#2A2A2A] bg-[#151515] px-3 py-2 text-sm text-white focus:border-accent-400 focus:outline-none"
            placeholder="Commentaire sur la semaine…"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between rounded-lg border border-[#2A2A2A] bg-[#151515] px-4 py-3">
            <span className="text-sm text-white/60">Marge brute TTC (CA − prix de revient)</span>
            <span className={`font-display text-lg font-bold ${margin >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {margin >= 0 ? 'Gain' : 'Perte'} : {money(Math.abs(margin))}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-[#2A2A2A] bg-[#151515] px-4 py-3">
            <span className="text-sm text-white/60">
              Résultat net (report + CA − achats − dépenses − autres)
            </span>
            <span className={`font-display text-lg font-bold ${gain >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {gain >= 0 ? 'Gain' : 'Perte'} : {money(Math.abs(gain))}
            </span>
          </div>
        </div>

        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {closing ? 'Enregistrer les montants' : 'Créer la clôture'}
        </Button>
      </form>

      {closing ? (
        <div className="border-t border-[#2A2A2A] pt-4">
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => run(() => closeAction(closing.id))}
          >
            {pending ? null : <Lock className="h-4 w-4" />}
            Clôturer la {monthly ? 'période' : 'semaine'}
          </Button>
          <p className="mt-2 text-xs text-white/40">
            Une {monthly ? 'période' : 'semaine'} clôturée est verrouillée : elle ne peut plus être modifiée sans la rouvrir.
          </p>
        </div>
      ) : null}
    </div>
  )
}
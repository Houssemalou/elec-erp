import Link from 'next/link'
import { Eye, Search, Calendar } from 'lucide-react'
import { db } from '@elec/db'
import { getActiveYear, isYear2027Mode, monthBounds, weekStartOf } from '@elec/services'
import { PageHeader, Card, Badge, Table, THead, TR, TH, TD, Input } from '@/components/ui'
import { Pagination, PAGE_SIZE, pageNumber } from '@/components/ui/pagination'
import { EditSaleDiscount } from '@/components/pos/edit-sale-discount'
import { EditSalePayment } from '@/components/pos/edit-sale-payment'
import { updatePosSaleDiscountAction, updatePosSalePaymentAction } from '@/lib/actions/erp'
import { money, formatDate, dateInputValue, parseDateInput } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  UNPAID: 'Non payé',
  PARTIALLY_PAID: 'Partiellement payé',
  PAID: 'Totalement payé',
}

const PAYMENT_STATUS_TONES: Record<string, 'red' | 'amber' | 'green'> = {
  UNPAID: 'red',
  PARTIALLY_PAID: 'amber',
  PAID: 'green',
}

function extractPayment(notes: string | null): { label: string; tone: 'green' | 'blue' | 'slate' } {
  if (!notes) return { label: '—', tone: 'slate' }
  if (notes.includes('Carte')) return { label: 'Carte', tone: 'blue' }
  if (notes.includes('Espèces')) return { label: 'Espèces', tone: 'green' }
  return { label: notes.slice(0, 30), tone: 'slate' }
}

function saleCostOfGoodsTTC(
  items: { quantity: unknown; product: { costPrice: unknown } | null; taxRate: { rate: unknown } }[],
): { costTTC: number; missing: number } {
  let costTTC = 0
  let missing = 0
  for (const item of items) {
    const costHT = item.product?.costPrice
    if (costHT === null || costHT === undefined) {
      missing += 1
      continue
    }
    costTTC += Number(costHT) * Number(item.quantity) * (1 + Number(item.taxRate.rate) / 100)
  }
  return { costTTC: Math.round(costTTC * 1000) / 1000, missing }
}

function saleDiscountTTC(items: { lineTTC: unknown }[], totalTTC: unknown): number {
  const grossTTC = items.reduce((s, i) => s + Number(i.lineTTC), 0)
  const discount = grossTTC - Number(totalTTC)
  return discount > 0 ? Math.round(discount * 1000) / 1000 : 0
}

export default async function VentesCaissePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; semaine?: string; mois?: string }>
}) {
  const params = await searchParams
  const q = params.q
  const page = pageNumber(params.page)
  const activeYear = await getActiveYear()
  const is2027 = isYear2027Mode(activeYear)

  // Toutes les ventes affichées appartiennent à l'année active.
  const yearStart = new Date(activeYear, 0, 1)
  const yearEnd = new Date(activeYear + 1, 0, 1)

  let periodStart: Date | null = null
  let periodEnd: Date | null = null
  let moisParam: string | undefined
  let semaineParam: string | undefined

  if (is2027) {
    if (params.mois && /^\d{4}-\d{2}$/.test(params.mois)) {
      const y = Number(params.mois.slice(0, 4))
      const m = Number(params.mois.slice(5, 7))
      const b = monthBounds(y, m - 1)
      periodStart = b.start
      periodEnd = b.end
      moisParam = params.mois
    } else if (params.semaine) {
      const monday = weekStartOf(parseDateInput(params.semaine))
      periodStart = monday
      periodEnd = new Date(monday.getTime() + 7 * 86400000)
      semaineParam = dateInputValue(monday)
    }
  } else if (params.semaine) {
    const monday = weekStartOf(parseDateInput(params.semaine))
    periodStart = monday
    periodEnd = new Date(monday.getTime() + 7 * 86400000)
    semaineParam = dateInputValue(monday)
  }

  const where: Record<string, unknown> = { source: 'POS', issueDate: { gte: yearStart, lt: yearEnd } }
  if (periodStart && periodEnd) Object.assign(where, { issueDate: { gte: periodStart, lt: periodEnd } })
  if (q) {
    Object.assign(where, {
      OR: [
        { number: { contains: q, mode: 'insensitive' } },
        { customer: { OR: [{ firstName: { contains: q, mode: 'insensitive' } }, { lastName: { contains: q, mode: 'insensitive' } }] } },
      ],
    })
  }

  const periodWhere = {
    source: 'POS' as const,
    status: { not: 'CANCELLED' as const },
    issueDate: {
      gte: periodStart && periodEnd ? periodStart : yearStart,
      lt: periodStart && periodEnd ? periodEnd : yearEnd,
    },
  }

  const [total, sales, periodAgg, periodItems] = await Promise.all([
    db.deliveryNote.count({ where }),
    db.deliveryNote.findMany({
      where,
      include: {
        customer: true,
        invoice: { select: { id: true, number: true } },
        items: {
          select: {
            quantity: true,
            lineTTC: true,
            product: { select: { costPrice: true } },
            taxRate: { select: { rate: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.deliveryNote.aggregate({
      where: periodWhere,
      _sum: { totalTTC: true, paidAmount: true },
      _count: { _all: true },
    }),
    db.deliveryNoteItem.findMany({
      where: { deliveryNote: periodWhere },
      select: { quantity: true, product: { select: { costPrice: true } }, taxRate: { select: { rate: true } } },
    }),
  ])
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const anyMissingCost = sales.some((sale) => saleCostOfGoodsTTC(sale.items).missing > 0)

  // À partir de 2027, CA et gain TTC reflètent les encaissements réels.
  const periodRevenue = Number(is2027 ? periodAgg._sum.paidAmount ?? 0 : periodAgg._sum.totalTTC ?? 0)
  const periodTotal = Number(periodAgg._sum.totalTTC ?? 0)
  const periodCost = saleCostOfGoodsTTC(periodItems)
  const periodRevenueRatio = is2027 && periodTotal > 0 ? Math.max(0, Math.min(1, periodRevenue / periodTotal)) : 1
  const periodGainTTC = Math.round((periodRevenue - periodCost.costTTC * periodRevenueRatio) * 1000) / 1000

  const now = new Date()
  const thisMonday = weekStartOf(now)
  const prevMonday = new Date(thisMonday.getTime() - 7 * 86400000)
  const currentMonth = `${activeYear}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`
  const qSuffix = q ? `&q=${encodeURIComponent(q)}` : ''

  const periodLabel = is2027
    ? moisParam
      ? `Mois de ${new Date(Number(moisParam.slice(0, 4)), Number(moisParam.slice(5, 7)) - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}`
      : semaineParam
        ? `Semaine du ${formatDate(periodStart!)} au ${formatDate(new Date(periodEnd!.getTime() - 86400000))}`
        : `Année ${activeYear}`
    : semaineParam
      ? `Semaine du ${formatDate(periodStart!)} au ${formatDate(new Date(periodEnd!.getTime() - 86400000))}`
      : `Année ${activeYear}`

  return (
    <div>
      <PageHeader
        title="Ventes en caisse"
        description={`${total} vente${total > 1 ? 's' : ''} · Année ${activeYear}`}
      />
      <Card>
        <form className="flex flex-wrap items-end gap-3 border-b border-[#2A2A2A] p-4">
          <div className="relative max-w-md flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
            <Input name="q" defaultValue={q} placeholder="N° BL, client…" className="pl-9" />
          </div>
          {is2027 ? (
            <div>
              <label htmlFor="mois" className="mb-1 block text-xs text-white/50">Mois</label>
              <Input id="mois" name="mois" type="month" defaultValue={moisParam ?? ''} className="w-44" />
            </div>
          ) : (
            <div>
              <label htmlFor="semaine" className="mb-1 block text-xs text-white/50">Semaine (mardi)</label>
              <Input id="semaine" name="semaine" type="date" defaultValue={semaineParam} className="w-40" />
            </div>
          )}
          <button type="submit" className="rounded-lg border border-[#2A2A2A] bg-[#151515] px-4 py-2 text-sm font-medium text-white/70 hover:bg-[#1A1A1A]">
            Filtrer
          </button>
          <div className="flex items-center gap-3 text-xs text-white/50">
            {is2027 ? (
              <>
                <Link href={`?mois=${currentMonth}${qSuffix}`} className="hover:text-white">Ce mois</Link>
                <Link href={`?mois=${prevMonth}${qSuffix}`} className="hover:text-white">Mois précédent</Link>
              </>
            ) : (
              <>
                <Link href={`?semaine=${dateInputValue(thisMonday)}${qSuffix}`} className="hover:text-white">Cette semaine</Link>
                <Link href={`?semaine=${dateInputValue(prevMonday)}${qSuffix}`} className="hover:text-white">Semaine passée</Link>
              </>
            )}
            <Link href={q ? `?q=${encodeURIComponent(q)}` : '?'} className="hover:text-white">Tout</Link>
          </div>
        </form>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2A2A2A] bg-[#151515] px-4 py-3 text-sm">
          <span className="flex items-center gap-2 text-white/60">
            <Calendar className="h-4 w-4 text-white/40" /> {periodLabel}
          </span>
          <span className="text-white/60">
            {periodAgg._count._all ?? 0} vente{(periodAgg._count._all ?? 0) > 1 ? 's' : ''} ·{' '}
            {is2027 ? 'CA encaissé TTC' : 'CA TTC'}{' '}
            <span className="font-semibold text-white">{money(periodRevenue)}</span>
          </span>
          <span className="text-white/60">
            Gain TTC{' '}
            <span className={`font-semibold ${periodGainTTC >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {money(periodGainTTC)}
              {periodCost.missing > 0 ? <span className="text-amber-400"> *</span> : null}
            </span>
          </span>
        </div>
        <Table>
          <THead>
            <TR>
              <TH>N° BL</TH>
              <TH>Date</TH>
              <TH>Client</TH>
              <TH>{is2027 ? 'Statut paiement' : 'Paiement'}</TH>
              {is2027 ? <TH className="text-right">Encaissé TTC</TH> : null}
              <TH className="text-right">HT</TH>
              <TH className="text-right">TVA</TH>
              <TH className="text-right">Remise TTC</TH>
              <TH className="text-right">TTC</TH>
              <TH className="text-right">Prix de revient TTC</TH>
              <TH className="text-right">Marge TTC</TH>
              <TH>Facture</TH>
              <TH>Statut</TH>
              <TH className="text-right">Actions</TH>
            </TR>
          </THead>
          <tbody>
            {sales.map((sale) => {
              const pay = extractPayment(sale.notes)
              const cancelled = sale.status === 'CANCELLED'
              const customerName = sale.customer
                ? (sale.customer.companyName || [sale.customer.firstName, sale.customer.lastName].filter(Boolean).join(' ') || null)
                : null
              const { costTTC, missing } = saleCostOfGoodsTTC(sale.items)
              const totalTTC = Number(sale.totalTTC)
              const discountTTC = saleDiscountTTC(sale.items, sale.totalTTC)
              const grossTTC = Math.round(sale.items.reduce((s, i) => s + Number(i.lineTTC), 0) * 1000) / 1000
              const paidAmount = Number((sale as any).paidAmount ?? 0)
              const paymentStatus = String((sale as any).paymentStatus ?? 'PAID')
              const paidRatio = is2027 && totalTTC > 0 ? Math.max(0, Math.min(1, paidAmount / totalTTC)) : 1
              const revenueBase = is2027 ? paidAmount : totalTTC
              const marginTTC = Math.round((revenueBase - costTTC * paidRatio) * 1000) / 1000
              return (
                <TR key={sale.id} className={cancelled ? 'opacity-50' : undefined}>
                  <TD className="font-mono text-xs font-medium text-white/70">{sale.number}</TD>
                  <TD>{formatDate(sale.issueDate)}</TD>
                  <TD className="font-medium text-white">{customerName ?? <span className="text-white/40">—</span>}</TD>
                  <TD>
                    {is2027 ? (
                      <EditSalePayment
                        saleId={sale.id}
                        totalTTC={Number(sale.totalTTC)}
                        paidAmount={paidAmount}
                        paymentStatus={paymentStatus}
                        disabled={cancelled}
                        action={updatePosSalePaymentAction}
                      />
                    ) : (
                      <Badge tone={pay.tone}>{pay.label}</Badge>
                    )}
                  </TD>
                  {is2027 ? <TD className="text-right font-semibold text-emerald-400">{money(paidAmount)}</TD> : null}
                  <TD className="text-right">{money(sale.totalHT)}</TD>
                  <TD className="text-right">{money(sale.totalTVA)}</TD>
                  <TD className="text-right">
                    <EditSaleDiscount
                      saleId={sale.id}
                      discountTTC={discountTTC}
                      grossTTC={grossTTC}
                      disabled={cancelled}
                      variant="inline"
                      action={updatePosSaleDiscountAction}
                    />
                  </TD>
                  <TD className="text-right font-semibold">{money(sale.totalTTC)}</TD>
                  <TD className="text-right">
                    {missing > 0 ? <span className="text-amber-400">{money(costTTC)} *</span> : money(costTTC)}
                  </TD>
                  <TD className={`text-right font-semibold ${marginTTC >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    {money(marginTTC)}
                  </TD>
                  <TD>
                    {sale.invoice ? (
                      <Link
                        href={`/factures/${sale.invoice.id}`}
                        className="font-mono text-xs font-medium text-accent-400 hover:text-accent-300"
                      >
                        {sale.invoice.number}
                      </Link>
                    ) : (
                      <span className="text-xs text-white/40">—</span>
                    )}
                  </TD>
                  <TD>
                    <Badge tone={cancelled ? 'red' : 'green'}>{cancelled ? 'Annulée' : 'Validée'}</Badge>
                  </TD>
                  <TD className="text-right">
                    <Link
                      href={`/ventes-caisse/${sale.id}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-white/60 hover:bg-white/5"
                    >
                      <Eye className="h-3.5 w-3.5" /> Voir
                    </Link>
                  </TD>
                </TR>
              )
            })}
            {sales.length === 0 ? (
              <TR>
                <TD colSpan={14} className="py-12 text-center text-white/40">Aucune vente en caisse pour {activeYear}</TD>
              </TR>
            ) : null}
          </tbody>
        </Table>
        {anyMissingCost ? (
          <p className="border-t border-[#2A2A2A] px-4 py-2 text-xs text-amber-400">
            * Prix de revient partiel : certains articles n&apos;ont pas de coût d&apos;achat renseigné.
          </p>
        ) : null}
        <Pagination page={page} totalPages={totalPages} total={total} params={{ q, semaine: semaineParam, mois: moisParam }} />
      </Card>
    </div>
  )
}

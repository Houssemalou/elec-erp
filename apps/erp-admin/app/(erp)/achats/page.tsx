import Link from 'next/link'
import { Plus, Eye, Search } from 'lucide-react'
import { db } from '@elec/db'
import { getActiveYear, monthBounds } from '@elec/services'
import { PageHeader, Card, Badge, Table, THead, TR, TH, TD, Input, Select, Button } from '@/components/ui'
import { Pagination, PAGE_SIZE, pageNumber } from '@/components/ui/pagination'
import { money, formatDate, STATUS_LABELS } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const statusTone: Record<string, 'green' | 'blue' | 'amber' | 'red' | 'slate' | 'accent'> = {
  DRAFT: 'slate',
  VALIDATED: 'green',
  CANCELLED: 'red',
}

export default async function PurchaseInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; mois?: string; page?: string }>
}) {
  const params = await searchParams
  const q = params.q
  const status = params.status
  const mois = params.mois && /^\d{4}-\d{2}$/.test(params.mois) ? params.mois : undefined
  const page = pageNumber(params.page)
  const activeYear = await getActiveYear()
  const yearStart = new Date(activeYear, 0, 1)
  const yearEnd = new Date(activeYear + 1, 0, 1)

  const monthScope = mois
    ? monthBounds(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)) - 1)
    : null
  const periodScope = monthScope
    ? {
        AND: [
          {
            OR: [
              { receivedAt: { gte: monthScope.start, lt: monthScope.end } },
              { receivedAt: null, issueDate: { gte: monthScope.start, lt: monthScope.end } },
            ],
          },
        ],
      }
    : {}

  const where: Record<string, unknown> = {
    issueDate: { gte: yearStart, lt: yearEnd },
    ...periodScope,
  }
  if (status) where.status = status
  if (q) {
    where.OR = [
      { number: { contains: q, mode: 'insensitive' } },
      { supplier: { name: { contains: q, mode: 'insensitive' } } },
    ]
  }

  const [total, invoices, monthSum, yearSum] = await Promise.all([
    db.purchaseInvoice.count({ where }),
    db.purchaseInvoice.findMany({
      where,
      include: { supplier: true, _count: { select: { items: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.purchaseInvoice.aggregate({
      where: { issueDate: { gte: yearStart, lt: yearEnd }, ...periodScope, status: 'VALIDATED' },
      _sum: { totalTTC: true },
    }),
    db.purchaseInvoice.aggregate({
      where: { issueDate: { gte: yearStart, lt: yearEnd }, status: 'VALIDATED' },
      _sum: { totalTTC: true },
    }),
  ])
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const monthLabel = mois
    ? new Date(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)) - 1, 1).toLocaleDateString('fr-FR', {
        month: 'long',
        year: 'numeric',
      })
    : null
  const now = new Date()
  const currentMonth = `${activeYear}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const prevDate = monthScope
    ? new Date(monthScope.start.getFullYear(), monthScope.start.getMonth() - 1, 1)
    : new Date(activeYear, Math.max(0, now.getFullYear() === activeYear ? now.getMonth() - 1 : 0), 1)
  const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`
  const qSuffix = q ? `&q=${encodeURIComponent(q)}` : ''

  return (
    <div>
      <PageHeader
        title="Factures d'achat"
        description={`${total} factures d'achat fournisseurs · Année ${activeYear}`}
        actions={
          <Link href="/achats/nouveau">
            <Button>
              <Plus className="h-4 w-4" /> Nouvelle facture d&apos;achat
            </Button>
          </Link>
        }
      />
      <Card>
        <form className="flex flex-wrap items-center gap-3 border-b border-[#2A2A2A] p-4">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
            <Input name="q" defaultValue={q} placeholder="N° de facture, fournisseur…" className="pl-9" />
          </div>
          <Select name="status" defaultValue={status} className="w-44">
            <option value="">Tous les statuts</option>
            {Object.entries(STATUS_LABELS)
              .filter(([k]) => ['DRAFT', 'VALIDATED', 'CANCELLED'].includes(k))
              .map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
          </Select>
          <Input name="mois" type="month" defaultValue={mois ?? ''} className="w-44" />
          <button type="submit" className="rounded-lg border border-[#2A2A2A] bg-[#151515] px-4 py-2 text-sm font-medium text-white/70 hover:bg-[#1A1A1A]">
            Filtrer
          </button>
          <div className="flex items-center gap-3 text-xs text-white/50">
            <Link href={`?mois=${currentMonth}${qSuffix}`} className="hover:text-white">Ce mois</Link>
            <Link href={`?mois=${prevMonth}${qSuffix}`} className="hover:text-white">Mois précédent</Link>
            <Link href={q ? `?q=${encodeURIComponent(q)}` : '?'} className="hover:text-white">Toute l&apos;année</Link>
          </div>
        </form>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2A2A2A] bg-[#151515] px-4 py-3 text-sm">
          <span className="text-white/60">
            {monthLabel ? `Total achats validés — ${monthLabel}` : `Total achats validés — Année ${activeYear}`}
          </span>
          <span className="font-display text-lg font-bold text-white">
            {money(Number((monthLabel ? monthSum : yearSum)._sum.totalTTC ?? 0))}
          </span>
          {monthLabel ? (
            <span className="text-xs text-white/40">
              Total {activeYear} : {money(Number(yearSum._sum.totalTTC ?? 0))}
            </span>
          ) : null}
        </div>
        <Table>
          <THead>
            <TR>
              <TH>N°</TH>
              <TH>Date</TH>
              <TH>Fournisseur</TH>
              <TH>Échéance</TH>
              <TH className="text-right">Montant</TH>
              <TH>Statut</TH>
              <TH className="text-right">Actions</TH>
            </TR>
          </THead>
          <tbody>
            {invoices.map((o) => (
              <TR key={o.id}>
                <TD className="font-mono text-xs font-medium text-white/70">{o.number}</TD>
                <TD>{formatDate(o.issueDate)}</TD>
                <TD className="font-medium text-white">{o.supplier.name}</TD>
                <TD>{o.dueDate ? formatDate(o.dueDate) : '—'}</TD>
                <TD className="text-right font-semibold">{money(o.totalTTC)}</TD>
                <TD>
                  <Badge tone={statusTone[o.status] ?? 'slate'}>{STATUS_LABELS[o.status] ?? o.status}</Badge>
                </TD>
                <TD className="text-right">
                  <Link href={`/achats/${o.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-white/60 hover:bg-white/5">
                    <Eye className="h-3.5 w-3.5" /> Voir
                  </Link>
                </TD>
              </TR>
            ))}
            {invoices.length === 0 ? (
              <TR>
                <TD colSpan={7} className="py-12 text-center text-white/40">
                  Aucune facture d&apos;achat {monthLabel ? `pour ${monthLabel}` : `pour ${activeYear}`}
                </TD>
              </TR>
            ) : null}
          </tbody>
        </Table>
        <Pagination page={page} totalPages={totalPages} total={total} params={{ q, status, mois }} />
      </Card>
    </div>
  )
}

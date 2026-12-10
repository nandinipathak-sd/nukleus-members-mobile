export type PassCharge = [string, string | number]

export function referencePassQuote(centre: unknown, coupon?: string) {
  // Reception's reference tariff. Use only as a labelled estimate when a live quote is unavailable.
  if (typeof centre !== 'string' || !/^(?:BKT|Barakhamba Tower(?:\s*\(BKT\))?)$/i.test(centre.trim()) ||
      coupon?.trim().toUpperCase() !== 'FLAT100') return
  const gross = 700, discount = 100, net = gross - discount
  const gst = Math.round(net * 18) / 100
  return {gross, discount, net, gst, gstRate:18, total:net + gst}
}

export type PassQuotePrice = {gross:number; discount:number; net:number; gst:number; gstRate?:number; total:number}

export function isDiscountedPassPrice(value: unknown): value is PassQuotePrice {
  if (!value || typeof value !== 'object') return false
  const price = value as Record<string, unknown>
  const fields = ['gross','discount','net','gst','total'] as const
  if (!fields.every(field => typeof price[field] === 'number' && Number.isFinite(price[field]) && price[field] >= 0)) return false
  const [gross,discount,net,gst,total] = fields.map(field => Math.round((price[field] as number) * 100))
  return discount > 0 && gross - discount === net && net + gst === total
}

function currencyAmount(value: unknown) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'string') return undefined
  const cleaned = value.replace(/[₹,\s]/g, '').replace(/^INR/i, '').replace('−', '-')
  return /^[-+]?\d+(\.\d{1,2})?$/.test(cleaned) ? Number(cleaned) : undefined
}

// Only show itemised savings when they reconcile with the payable order.
export function passCharges(raw: unknown, price: unknown, total: unknown, coupon?: string): PassCharge[] | undefined {
  if (typeof total !== 'number' || !Number.isFinite(total)) return
  const rows = Array.isArray(raw) ? raw.filter(row => Array.isArray(row) && typeof row[0] === 'string') : []
  const p = price && typeof price === 'object' ? price as Record<string, unknown> : {}
  const rowValue = (label: RegExp) => currencyAmount(rows.find(row => label.test(row[0].trim()) && !/^discount code$/i.test(row[0].trim()) && currencyAmount(row[1]) !== undefined)?.[1])
  let gross = currencyAmount(p.gross) ?? rowValue(/^(day pass|base price|price before discount|price)$/i)
  const reported = currencyAmount(p.discount) ?? rowValue(/^(?:coupon )?discount\b/i)
  const gst = currencyAmount(p.gst) ?? rowValue(/^gst\b/i) ?? Math.round((total - total / 1.18) * 100) / 100
  const net = currencyAmount(p.net) ?? Math.round((total - gst) * 100) / 100
  const saving = reported === undefined ? (gross === undefined ? undefined : Math.round((gross - net) * 100) / 100) : Math.abs(reported)
  if (saving === undefined || saving <= 0 || net < 0 || gst < 0) return
  gross ??= Math.round((net + saving) * 100) / 100
  if (Math.abs(net + gst - total) > 0.011 || Math.abs(gross - saving - net) > 0.011) return
  const rate = net > 0 ? Math.round(gst / net * 100) : undefined
  let quotedRate = currencyAmount(p.gstRate)
  if (quotedRate !== undefined && quotedRate > 0 && quotedRate < 1) quotedRate *= 100
  const taxRate = quotedRate ?? rate
  const tax = taxRate !== undefined && Math.abs(Math.round(net * taxRate) / 100 - gst) < 0.011 ? 'GST ' + taxRate + '%' : 'GST'
  return [['Day pass', gross], [coupon ? 'Discount · ' + coupon : 'Discount', -saving], [tax + ' on ₹' + net.toLocaleString('en-IN'), gst]]
}

// Testing phase only. Makes the three trade documents from an escrow's terms,
// as small real PDF files, so a demo does not need files prepared by hand.
// The same terms always give exactly the same bytes, and so the same
// fingerprint. No imports: the seed script uses this file too.

const plain = (text) => String(text).replace(/[^\x20-\x7e]/g, '-').replace(/[\\()]/g, '\\$&')

function pdf(title, rows) {
  const lines = [`BT /B 22 Tf 60 770 Td (${plain(title)}) Tj ET`, '60 752 475 1.5 re f']
  rows.forEach(([label, value], i) => {
    const y = 715 - i * 30
    lines.push(`BT /R 11 Tf 60 ${y} Td (${plain(label)}) Tj ET`)
    lines.push(`BT /B 11 Tf 210 ${y} Td (${plain(value)}) Tj ET`)
    lines.push(`60 ${y - 11} 475 0.5 re f`)
  })
  lines.push('BT /R 9 Tf 60 60 Td (Sample document made for testing TrustLC) Tj ET')
  const stream = lines.join('\n')
  const parts = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /R 5 0 R /B 6 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  ]
  let out = '%PDF-1.4\n'
  const starts = parts.map((part, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${part}\nendobj\n`
    return at
  })
  const table = out.length
  out += `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n`
  out += starts.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')
  out += `trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return new TextEncoder().encode(out)
}

// `wrong` makes a packing list that is one package short, to show a refusal.
export function sampleDocuments({ terms: t, buyer, seller, trackingNumber, shippedAt }, wrong = false) {
  const number = t.ref.replace(/[^0-9A-Za-z-]/g, '')
  const shipped = new Date(shippedAt * 1000).toISOString().slice(0, 10)
  const amount = `${Number(t.amount) / 1e18} POL`
  const kg = `${t.weightGrams / 1000} kg`
  const people = [['Seller', seller], ['Buyer', buyer]]
  const make = (name, title, rows) => ({
    name: `${name}-${number}.pdf`,
    type: 'application/pdf',
    bytes: pdf(title, [['Order', t.ref], ...rows]),
  })
  return [
    make('invoice', 'Commercial invoice', [...people, ['Goods', t.goods], ['Quantity', `${t.packages} packages`], ['Amount due', amount]]),
    make('packing', 'Packing list', [...people, ['Goods', t.goods], ['Packages', wrong ? t.packages - 1 : t.packages], ['Total weight', kg]]),
    make('airwaybill', 'Airway bill', [['Tracking number', trackingNumber], ['Shipped on', shipped], ['From', t.origin], ['To', t.destination], ['Packages', t.packages], ['Total weight', kg]]),
  ]
}

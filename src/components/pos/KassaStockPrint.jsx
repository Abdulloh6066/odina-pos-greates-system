import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stockBalanceLabel } from '@/lib/kassa-stock';
import { startReceiptPrint } from '@/lib/receipt-print-lifecycle';
import { formatUzbekistanDateTime } from '@/lib/uzbekistan-time';

export default function KassaStockPrint({ shopName, categoryName, groups, disabled, closedAt, onPrinted }) {
  const [job, setJob] = useState(null);
  const [warning, setWarning] = useState('');
  useEffect(() => {
    if (!job) return;
    let warned = false;
    return startReceiptPrint({ printClass: 'odina-stock-printing',
      onDone: () => { setJob(null); if (!warned) job.onPrinted?.(); },
      onWarning: message => { warned = true; setWarning(message); },
      warningMessage: 'Chop etish oynasi ochilmadi. Qayta urinib ko‘ring.' });
  }, [job]);
  return <>
    <Button type="button" className="min-h-11" disabled={disabled || Boolean(job)} onClick={() => {
      setWarning('');
      setJob({ shopName, categoryName, groups, closedAt, onPrinted, date: formatUzbekistanDateTime(closedAt || Date.now()) });
    }}><Printer aria-hidden="true" />Chop etish</Button>
    {warning && <p role="alert" className="w-full text-sm text-destructive">{warning}</p>}
    {job && createPortal(<article className="receipt-print stock-print-ticket hidden">
      <style>{`@media print {
        @page { size: auto; margin: ${job.closedAt ? '4mm' : '0'}; }
        html, body.odina-stock-printing { width: auto !important; height: auto !important; overflow: visible !important; background: white !important; }
        body.odina-stock-printing > :not(.stock-print-ticket) { display: none !important; }
        body.odina-stock-printing > .stock-print-ticket { display: block !important; position: static !important;
          width: 100% !important; box-sizing: border-box; padding: ${job.closedAt ? '0' : '4mm'}; color: black; background: white; font: 11pt/1.35 sans-serif; }
        .stock-print-ticket h1 { font-size: 14pt; font-weight: bold; }
        .stock-print-ticket h2 { margin-top: 3mm; font-weight: bold; break-after: avoid; }
        .stock-print-ticket table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        .stock-print-ticket tr { break-inside: avoid; }
        .stock-print-ticket td { vertical-align: top; padding: 1mm 0; border-bottom: 1px solid #aaa; overflow-wrap: anywhere; }
        .stock-print-ticket td:last-child { width: 36%; padding-left: 2mm; text-align: right; font-variant-numeric: tabular-nums; }
        .stock-print-ticket .closing-category + .closing-category { page-break-before: always; break-before: page; }
        .closing-category header, .closing-category thead { break-after: avoid; }
        .closing-category th { text-align: left; padding: 2mm 0 1mm; border-bottom: 1px solid black; }
        .closing-category th:first-child { width: 48%; }
        .closing-category th:not(:first-child), .closing-category td:not(:first-child) { text-align: right; }
        .stock-print-ticket .closing-category td:last-child { width: auto; }
      }`}</style>
      {!job.closedAt && <header><h1>Do‘kon qoldig‘i</h1><p>{job.shopName}</p><p>{job.date}</p><p>Kategoriya: {job.categoryName}</p></header>}
      {job.groups.map(group => <section key={group.id} className={job.closedAt ? 'closing-category' : undefined}>
        {job.closedAt ? <header><h1>{group.name}</h1><p>{job.shopName}</p><p>Smena yopilishi · {job.date}</p></header> : <h2>{group.name}</h2>}
        <table>
          {job.closedAt && <thead><tr><th>Mahsulot</th><th>Qoldiq</th><th>Sanaldi</th></tr></thead>}
          <tbody>{group.items.map(item => <tr key={item.id}>
            <td>{item.name}</td><td>{stockBalanceLabel(item)}</td>{job.closedAt && <td />}
          </tr>)}</tbody>
        </table>
      </section>)}
    </article>, document.body)}
  </>;
}

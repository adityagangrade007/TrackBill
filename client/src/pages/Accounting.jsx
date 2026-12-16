import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Section } from '../components/ReportTable'
import DateRange from '../components/DateRange'
import { makeRange } from '../dateRange'
import { useApi } from '../useApi'
import { fmtDate, inr } from '../util'

const BOOKS = [
  ['cash', 'Cash book / Petty cash'], ['stock', 'Item stock ledger'], ['amount', 'Item amount ledger'], ['low', 'Low stock alert'],
  ['pl', 'Profit and loss'], ['inventory', 'Inventory book'], ['salesj', 'Sales journal'], ['purchj', 'Purchase journal'],
  ['clients', 'Client-wise outstanding'], ['vendors', 'Vendor-wise outstanding'], ['recv', 'Invoices receivable'], ['pay', 'Bills payable'],
]
const DATED = ['cash', 'stock', 'amount', 'pl', 'inventory', 'salesj', 'purchj']
const NAMES = { invoice: 'Invoice', credit_note: 'Credit note', purchase_bill: 'Purchase bill', debit_note: 'Debit note' }
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100
const today = () => new Date().toISOString().slice(0, 10)
const Hint = ({ children }) => <p className="small muted" style={{ margin: '0 0 14px', maxWidth: 760 }}>{children}</p>
const Aging = ({ a, total, label }) => (
  <div className="statgrid mb">
    <div className="card stat"><span className="l">{label}</span><span className="v">{inr(total)}</span></div>
    {[['Current', 'Not yet due'], ['1-30', '1–30 days overdue'], ['31-60', '31–60 days overdue'], ['60+', 'Over 60 days overdue']].map(([k, l]) => <div key={k} className={'card stat' + (k === '60+' && a[k] > 0 ? ' bad' : '')}><span className="l">{l}</span><span className="v">{inr(a[k])}</span></div>)}
  </div>
)
const age = (x) => <span className={'badge ' + (x.overdueDays ? 'unpaid' : 'paid')}>{x.bucket}{x.overdueDays ? ` (${x.overdueDays}d)` : ''}</span>

export default function Accounting() {
  const [tab, setTab] = useState('cash'), [rng, setRng] = useState(() => makeRange('fy'))
  const [scope, setScope] = useState('cash'), [itemId, setItemId] = useState('')
  const { from, to } = rng
  const r = `from=${from}&to=${to}`
  const dated = DATED.includes(tab)
  const url = {
    cash: `/accounting/cash-book?${r}&scope=${scope}`,
    stock: `/accounting/stock-ledger?${r}${itemId ? `&item_id=${itemId}` : ''}`,
    amount: `/accounting/amount-ledger?${r}${itemId ? `&item_id=${itemId}` : ''}`,
    low: '/accounting/low-stock', pl: `/accounting/profit-loss?${r}`, inventory: `/accounting/inventory?${r}`,
    salesj: `/accounting/journal?${r}&side=sales`, purchj: `/accounting/journal?${r}&side=purchase`,
    clients: '/accounting/party-outstanding?side=sales', vendors: '/accounting/party-outstanding?side=purchase',
    recv: '/accounting/open-documents?side=sales', pay: '/accounting/open-documents?side=purchase',
  }[tab]
  const { data, error } = useApi(url)
  const { data: items } = useApi('/items')
  const file = (n) => `trackbill-${n}_${dated ? `${from}_to_${to}` : today()}`
  const goods = (items || []).filter((i) => i.track_stock)
  const itemPick = (list) => (
    <div className="row wrap mb"><label className="f" style={{ margin: 0 }}>Item</label>
      <select value={itemId} onChange={(e) => setItemId(e.target.value)} style={{ maxWidth: 280 }}><option value="">All items (summary)</option>{list.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></div>)
  const docLink = (x) => x.doc_id ? <Link to={`/app/d/${x.type || x.doc_type}/${x.doc_id}`}>{x.number || x.ref}</Link> : (x.number || x.ref || '—')

  return (
    <>
      <div className="pagehead"><h1>Accounting</h1>{dated && <DateRange value={rng} onChange={setRng} noAll />}</div>
      <div className="row wrap mb">{BOOKS.map(([k, l]) => <button key={k} className={'btn sm ' + (tab === k ? 'primary' : '')} onClick={() => setTab(k)}>{l}</button>)}</div>
      {error && <div className="alert err">{error}</div>}
      {!data && !error && <div className="empty">Loading…</div>}

      {data && tab === 'cash' && (<>
        <div className="row wrap mb"><label className="f" style={{ margin: 0 }}>Show</label>
          <select value={scope} onChange={(e) => setScope(e.target.value)} style={{ maxWidth: 260 }}><option value="cash">Cash only (cash book)</option><option value="all">All modes (cash + bank + UPI)</option></select></div>
        <div className="grid g4 mb">
          <div className="card stat"><span className="l">Opening balance</span><span className="v">{inr(data.opening)}</span></div>
          <div className="card stat ok"><span className="l">Receipts</span><span className="v">{inr(data.receipts)}</span></div>
          <div className="card stat bad"><span className="l">Payments</span><span className="v">{inr(data.payments)}</span></div>
          <div className="card stat"><span className="l">Closing balance</span><span className="v">{inr(data.closing)}</span></div>
        </div>
        <div className="mb"><Section title={scope === 'cash' ? 'Cash book' : 'Cash & bank book'} file={file('cash-book')} rows={data.rows} empty="No receipts or payments in this period."
          cols={[['Date', (x) => fmtDate(x.date)], ['Particulars', (x) => <>{x.kind}{x.party ? ` · ${x.party}` : ''}</>], ['Ref', (x) => x.doc_id ? docLink(x) : (x.ref || '—')], ['Mode', (x) => x.mode], ['Receipt', (x) => x.receipt ? inr(x.receipt) : '', 1], ['Payment', (x) => x.payment ? inr(x.payment) : '', 1], ['Balance', (x) => inr(x.balance), 1]]}
          csv={[['Date', (x) => x.date], ['Particulars', (x) => x.kind], ['Party', (x) => x.party], ['Reference', (x) => x.ref], ['Mode', (x) => x.mode], ['Receipt', (x) => x.receipt], ['Payment', (x) => x.payment], ['Balance', (x) => x.balance]]}
          totalRow={['Closing balance', '', '', '', '', data.receipts, data.payments, data.closing]} /></div>
        <Section title="Petty cash: cash expenses by category" file={file('petty-cash')} rows={data.petty} empty="No cash expenses in this period."
          cols={[['Category', (x) => x.category], ['Entries', (x) => x.n, 1], ['Amount', (x) => inr(x.amount), 1]]}
          csv={[['Category', (x) => x.category], ['Entries', (x) => x.n], ['Amount', (x) => x.amount]]} />
      </>)}

      {data && tab === 'stock' && (<>
        <Hint>Goods in and out for each item, from invoices, purchase bills, credit notes and debit notes. Opening stock is today's stock with the later movements undone, so manual stock edits are part of the opening figure.</Hint>
        {itemPick(goods)}
        {!itemId ? (
          <Section title="Stock summary" file={file('stock-summary')} rows={data.summary || []} empty="No stock items yet."
            cols={[['Item', (x) => <button className="linkbtn" onClick={() => setItemId(String(x.id))}>{x.name}</button>], ['Opening', (x) => `${x.opening} ${x.unit}`, 1], ['In', (x) => x.in_qty, 1], ['Out', (x) => x.out_qty, 1], ['Closing', (x) => <b>{x.closing} {x.unit}</b>, 1]]}
            csv={[['Item', (x) => x.name], ['Unit', (x) => x.unit], ['Opening', (x) => x.opening], ['In', (x) => x.in_qty], ['Out', (x) => x.out_qty], ['Closing', (x) => x.closing]]} />
        ) : data.item ? (
          <Section title={`${data.item.name}: stock ledger`} file={file(`stock-ledger-${data.item.name}`)} rows={data.rows} empty="No movements in this period."
            cols={[['Date', (x) => fmtDate(x.date)], ['Document', (x) => <>{NAMES[x.type]} {docLink(x)}</>], ['Party', (x) => x.party_name || '—'], ['In', (x) => x.in_qty || '', 1], ['Out', (x) => x.out_qty || '', 1], ['Balance', (x) => `${x.balance} ${data.item.unit}`, 1]]}
            csv={[['Date', (x) => x.date], ['Type', (x) => NAMES[x.type]], ['Number', (x) => x.number], ['Party', (x) => x.party_name], ['In', (x) => x.in_qty], ['Out', (x) => x.out_qty], ['Balance', (x) => x.balance]]}
            totalRow={['', '', 'Opening ' + data.item.opening, '', '', 'Closing ' + data.item.closing]}>
            <p className="small muted" style={{ padding: '0 20px 14px', margin: 0 }}>Opening {data.item.opening} {data.item.unit} · In {data.item.in_qty} · Out {data.item.out_qty} · Closing {data.item.closing} {data.item.unit}</p>
          </Section>
        ) : <div className="empty">Item not found.</div>}
      </>)}

      {data && tab === 'amount' && (<>
        <Hint>Value (before GST) of what was sold and bought, item by item. Returns are shown separately so you can see net figures.</Hint>
        {itemPick((items || []))}
        {!itemId ? (
          <Section title="Item amount summary" file={file('item-amounts')} rows={data.summary || []} empty="No sales or purchases in this period."
            cols={[['Item', (x) => x.item_id ? <button className="linkbtn" onClick={() => setItemId(String(x.item_id))}>{x.name}</button> : x.name], ['Sold qty', (x) => x.sold_qty, 1], ['Net sales', (x) => inr(x.net_sales), 1], ['Bought qty', (x) => x.bought_qty, 1], ['Net purchases', (x) => inr(x.net_purchases), 1]]}
            csv={[['Item', (x) => x.name], ['Sold qty', (x) => x.sold_qty], ['Sales amount', (x) => x.sold_amount], ['Sales returns', (x) => x.sales_return_amount], ['Net sales', (x) => x.net_sales], ['Bought qty', (x) => x.bought_qty], ['Purchase amount', (x) => x.bought_amount], ['Purchase returns', (x) => x.purchase_return_amount], ['Net purchases', (x) => x.net_purchases]]}
            totalRow={['Total', '', r2((data.summary || []).reduce((s, x) => s + x.sold_amount, 0)), '', '', '', r2((data.summary || []).reduce((s, x) => s + x.bought_amount, 0))]}
            foot={<tfoot><tr><td colSpan={2} className="right"><b>Total</b></td><td className="right"><b>{inr((data.summary || []).reduce((s, x) => s + x.net_sales, 0))}</b></td><td /><td className="right"><b>{inr((data.summary || []).reduce((s, x) => s + x.net_purchases, 0))}</b></td></tr></tfoot>} />
        ) : (
          <Section title="Item amount ledger" file={file('item-amount-ledger')} rows={data.rows} empty="No sales or purchases of this item in this period."
            cols={[['Date', (x) => fmtDate(x.date)], ['Document', (x) => <>{NAMES[x.type]} {docLink(x)}</>], ['Party', (x) => x.party_name || '—'], ['Qty', (x) => `${x.qty} ${x.unit || ''}`, 1], ['Rate', (x) => inr(x.rate), 1], ['Amount', (x) => inr(x.taxable), 1], ['With GST', (x) => inr(x.total), 1]]}
            csv={[['Date', (x) => x.date], ['Type', (x) => NAMES[x.type]], ['Number', (x) => x.number], ['Party', (x) => x.party_name], ['Qty', (x) => x.qty], ['Rate', (x) => x.rate], ['Amount', (x) => x.taxable], ['GST', (x) => x.tax], ['Total', (x) => x.total]]} />
        )}
      </>)}

      {data && tab === 'low' && (<>
        <Hint>Goods at or below their minimum stock. Set the minimum for each item on the Items page.</Hint>
        <Section title="Low stock alert" file={file('low-stock')} rows={data} empty="All items are above their minimum level."
          cols={[['Item', (x) => <Link to={`/app/items/${x.id}`}>{x.name}</Link>], ['Status', (x) => <span className={'badge ' + (x.status === 'Out of stock' ? 'unpaid' : 'partial')}>{x.status}</span>], ['In stock', (x) => `${x.stock} ${x.unit}`, 1], ['Minimum', (x) => x.min_stock, 1], ['Short by', (x) => x.shortfall, 1], ['Est. reorder cost', (x) => inr(x.reorder_cost), 1]]}
          csv={[['Item', (x) => x.name], ['Status', (x) => x.status], ['In stock', (x) => x.stock], ['Unit', (x) => x.unit], ['Minimum', (x) => x.min_stock], ['Short by', (x) => x.shortfall], ['Purchase price', (x) => x.purchase_price], ['Estimated reorder cost', (x) => x.reorder_cost]]} />
      </>)}

      {data && tab === 'pl' && (() => {
        const L = (l, a, o = {}) => ({ l, a, ...o })
        const lines = [
          L('Income', null, { head: 1 }), L('Sales (before GST)', data.sales), L('Less: sales returns (credit notes)', data.salesReturns), L('Net sales', data.netSales, { bold: 1 }),
          L('Cost of goods sold', null, { head: 1 }), L('Opening stock', data.openingStock), L('Add: purchases (before GST)', data.purchases), L('Less: purchase returns (debit notes)', data.purchaseReturns), L('Less: closing stock', data.closingStock), L('Cost of goods sold', data.cogs, { bold: 1 }),
          L('Gross profit', data.grossProfit, { bold: 1 }),
          L('Expenses (before GST)', null, { head: 1 }), ...data.expenses.map((e) => L(e.category, e.amount)), L('Total expenses', data.totalExpenses, { bold: 1 }),
          L(data.netProfit >= 0 ? 'Net profit' : 'Net loss', data.netProfit, { bold: 1, big: 1 }),
        ]
        const cell = (x, v) => x.head ? <b className="muted small" style={{ textTransform: 'uppercase', letterSpacing: '.04em' }}>{v}</b> : x.bold ? <b>{v}</b> : v
        return (<>
          <div className="grid g4 mb">
            <div className="card stat"><span className="l">Net sales</span><span className="v">{inr(data.netSales)}</span></div>
            <div className="card stat"><span className="l">Gross profit</span><span className="v">{inr(data.grossProfit)}</span></div>
            <div className="card stat"><span className="l">Expenses</span><span className="v">{inr(data.totalExpenses)}</span></div>
            <div className={'card stat ' + (data.netProfit >= 0 ? 'ok' : 'bad')}><span className="l">{data.netProfit >= 0 ? 'Net profit' : 'Net loss'}</span><span className="v">{inr(Math.abs(data.netProfit))}</span></div>
          </div>
          <Section title="Profit and loss statement" file={file('profit-and-loss')} rows={lines}
            cols={[['Particulars', (x) => cell(x, x.l)], ['Amount', (x) => x.a === null ? '' : cell(x, inr(x.a)), 1]]}
            csv={[['Particulars', (x) => x.l], ['Amount', (x) => x.a]]}>
            <p className="small muted" style={{ padding: '0 20px 14px', margin: 0 }}>Based on invoice and bill dates (not when money moved), excluding GST. Stock is valued at each item's purchase price. Depreciation, interest and tax are not included.</p>
          </Section>
        </>)
      })()}

      {data && tab === 'inventory' && (<>
        <Hint>Stock held, with its value at each item's purchase price, at the start and end of the period.</Hint>
        <div className="grid g4 mb">
          <div className="card stat"><span className="l">Opening stock value</span><span className="v">{inr(data.opening_value)}</span></div>
          <div className="card stat"><span className="l">Closing stock value</span><span className="v">{inr(data.closing_value)}</span></div>
        </div>
        <Section title="Inventory book" file={file('inventory-book')} rows={data.rows} empty="No stock items yet."
          cols={[['Item', (x) => x.name], ['Opening', (x) => x.opening, 1], ['In', (x) => x.in_qty, 1], ['Out', (x) => x.out_qty, 1], ['Closing', (x) => <b>{x.closing} {x.unit}</b>, 1], ['Rate', (x) => inr(x.rate), 1], ['Closing value', (x) => inr(x.closing_value), 1]]}
          csv={[['Item', (x) => x.name], ['HSN/SAC', (x) => x.hsn], ['Unit', (x) => x.unit], ['Opening qty', (x) => x.opening], ['In', (x) => x.in_qty], ['Out', (x) => x.out_qty], ['Closing qty', (x) => x.closing], ['Rate', (x) => x.rate], ['Opening value', (x) => x.opening_value], ['Closing value', (x) => x.closing_value]]}
          totalRow={['Total', '', '', '', '', '', '', '', data.opening_value, data.closing_value]}
          foot={<tfoot><tr><td colSpan={6} className="right"><b>Total closing value</b></td><td className="right"><b>{inr(data.closing_value)}</b></td></tr></tfoot>} />
      </>)}

      {data && (tab === 'salesj' || tab === 'purchj') && (() => {
        const sales = tab === 'salesj'
        return (<Section title={sales ? 'Sales journal' : 'Purchase journal'} file={file(sales ? 'sales-journal' : 'purchase-journal')} rows={data.rows} empty="No entries in this period."
          cols={[['Date', (x) => fmtDate(x.date)], ['Number', (x) => <Link to={`/app/d/${x.type}/${x.id}`}>{x.number}</Link>], [sales ? 'Customer' : 'Vendor', (x) => x.party_name || 'Walk-in'], ['Taxable', (x) => inr(x.taxable), 1], ['CGST', (x) => inr(x.cgst), 1], ['SGST', (x) => inr(x.sgst), 1], ['IGST', (x) => inr(x.igst), 1], ['Total', (x) => <b>{inr(x.total)}</b>, 1]]}
          csv={[['Date', (x) => x.date], ['Type', (x) => NAMES[x.type]], ['Number', (x) => x.number], [sales ? 'Customer' : 'Vendor', (x) => x.party_name], ['GSTIN', (x) => x.party_gstin], ['Place of supply', (x) => x.place_of_supply], ['Taxable', (x) => x.taxable], ['CGST', (x) => x.cgst], ['SGST', (x) => x.sgst], ['IGST', (x) => x.igst], ['Round off', (x) => x.round_off], ['Total', (x) => x.total]]}
          totalRow={['Total', '', '', '', '', '', data.totals.taxable, data.totals.cgst, data.totals.sgst, data.totals.igst, data.totals.round_off, data.totals.total]}
          foot={<tfoot><tr><td colSpan={3} className="right"><b>Total</b></td><td className="right"><b>{inr(data.totals.taxable)}</b></td><td className="right">{inr(data.totals.cgst)}</td><td className="right">{inr(data.totals.sgst)}</td><td className="right">{inr(data.totals.igst)}</td><td className="right"><b>{inr(data.totals.total)}</b></td></tr></tfoot>}>
          <p className="small muted" style={{ padding: '0 20px 14px', margin: 0 }}>{sales ? 'Invoices, less credit notes (shown in negative).' : 'Purchase bills, less debit notes (shown in negative).'}</p>
        </Section>)
      })()}

      {data && (tab === 'clients' || tab === 'vendors') && (() => {
        const c = tab === 'clients', who = c ? 'Customer' : 'Vendor'
        return (<>
          <Aging a={data.aging} total={data.total} label={c ? 'Total receivable' : 'Total payable'} />
          <Section title={`${who}-wise outstanding`} file={file(c ? 'client-outstanding' : 'vendor-outstanding')} rows={data.rows} empty="Nothing outstanding."
            cols={[[who, (x) => x.party_id ? <Link to={`/app/parties/${x.party_id}`}>{x.party_name}</Link> : x.party_name], ['Docs', (x) => x.docs, 1], ['Current', (x) => inr(x.Current), 1], ['1-30 days', (x) => inr(x['1-30']), 1], ['31-60 days', (x) => inr(x['31-60']), 1], ['60+ days', (x) => inr(x['60+']), 1], ['Outstanding', (x) => <b>{inr(x.balance)}</b>, 1]]}
            csv={[[who, (x) => x.party_name], ['Documents', (x) => x.docs], ['Current', (x) => x.Current], ['1-30 days', (x) => x['1-30']], ['31-60 days', (x) => x['31-60']], ['60+ days', (x) => x['60+']], ['Outstanding', (x) => x.balance]]}
            totalRow={['Total', '', data.aging.Current, data.aging['1-30'], data.aging['31-60'], data.aging['60+'], data.total]}
            foot={<tfoot><tr><td colSpan={6} className="right"><b>Total</b></td><td className="right"><b>{inr(data.total)}</b></td></tr></tfoot>} />
        </>)
      })()}

      {data && (tab === 'recv' || tab === 'pay') && (() => {
        const c = tab === 'recv', who = c ? 'Customer' : 'Vendor', kind = c ? 'invoice' : 'purchase_bill'
        return (<>
          <Aging a={data.aging} total={data.total} label={c ? 'Total receivable' : 'Total payable'} />
          <Section title={c ? 'Invoices receivable' : 'Bills payable'} file={file(c ? 'invoices-receivable' : 'bills-payable')} rows={data.rows} empty="Nothing outstanding."
            cols={[['Number', (x) => <Link to={`/app/d/${kind}/${x.id}`}>{x.number}</Link>], [who, (x) => x.party_name || 'Walk-in'], ['Date', (x) => fmtDate(x.date)], ['Due', (x) => fmtDate(x.due_date)], ['Age', age], ['Total', (x) => inr(x.total), 1], ['Balance', (x) => <b>{inr(x.balance)}</b>, 1]]}
            csv={[['Number', (x) => x.number], [who, (x) => x.party_name], ['Date', (x) => x.date], ['Due date', (x) => x.due_date], ['Total', (x) => x.total], ['Paid', (x) => x.paid], ['Balance', (x) => x.balance], ['Days overdue', (x) => x.overdueDays], ['Age', (x) => x.bucket]]}
            totalRow={['Total outstanding', '', '', '', '', '', data.total, '', '']}
            foot={<tfoot><tr><td colSpan={6} className="right"><b>Total outstanding</b></td><td className="right"><b>{inr(data.total)}</b></td></tr></tfoot>} />
        </>)
      })()}
    </>
  )
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { postQarzRepayment } from '../base44/shared/qarz-posting.js';

const actor = { id:'cashier-a', role:'cashier', shop_id:'central' };
const request = { key:'repay-2026-dec-000001', sale_id:'s1', shift_id:'receiving', amount:12000, method:'cash' };
const now = () => '2026-12-02T05:30:00.000Z';
function fixture() {
  const sale = { id:'s1', shop_id:actor.shop_id, status:'completed', shift_id:'original',
    idempotency_key:'created-original', customer_id:'cust-1', qarz_balance:30000, qarz_amount_at_sale:30000 };
  const shift = { id:'receiving', shop_id:actor.shop_id, status:'open', user_id:actor.id,
    expected_cash:80000, cash_sales:70000, total_sales:100000, order_count:5 };
  const origin = { id:'original', status:'closed', sale_request_keys:['sale-completed:created-original'] };
  const faults={calls:0, failAfter:0};
  function entity(rows) {
    return {
      get:async id=> structuredClone(rows[id]),
      updateMany:async(q,u)=>{
        const row=rows[q.id];
        if (!row || !Object.entries(q).every(([k,v]) => v?.$exists === false ? !Object.hasOwn(row,k) : row[k]===v)) return {success:true,updated:0};
        Object.assign(row,u.$set);
        for(const [k,v] of Object.entries(u.$inc||{})) row[k]=(row[k]||0)+v;
        if (++faults.calls===faults.failAfter) throw new Error('lost response after write');
        return {success:true,updated:1};
      },
    };
  }
  const service={entities:{Sale:entity({s1:sale}),Shift:entity({receiving:shift,original:origin})}};
  return {sale,shift,faults, run:(req=request)=>postQarzRepayment(service, actor, req, now)};
}
test('posting is separate from sale and stock and survives a repeated request', async ()=>{
  const {sale,shift,run}=fixture();
  assert.equal((await run()).remaining_balance,18000);
  shift.status='closed';
  assert.equal((await run()).remaining_balance,18000);
  assert.equal(sale.qarz_balance,18000);
  assert.deepEqual([shift.expected_cash,shift.cash_sales,shift.total_sales,shift.order_count,shift.qarz_collected_total],[92000,82000,100000,5,12000]);
  await assert.rejects(run({...request,amount:2}), {status:409});
});
test('two concurrent retries cannot duplicate cash', async ()=>{
  const {sale,shift,run}=fixture();
  const result=await Promise.all([run(),run()]);
  assert.ok(result.every(x=>x.remaining_balance===18000));
  assert.equal(sale.qarz_balance,18000);
  assert.equal(shift.qarz_collected_total,12000);
});
test('a lost backend response after any individual write is resumable', async ()=>{
  for(let i=1;i<=5;i++){
    const {sale,shift,run,faults}=fixture();
    faults.failAfter=i;
    await assert.rejects(run(),/lost response/);
    assert.equal((await run()).remaining_balance,18000);
    assert.equal(shift.qarz_collected_total,12000);
    assert.equal(sale.qarz_balance,18000);
  }
});
test('overpayment before reservation leaves the receiving shift unchanged', async ()=>{
  const {sale,shift,run}=fixture();
  await assert.rejects(run({...request,amount:30001}), {status:409});
  assert.equal(sale.qarz_balance,30000);
  assert.equal(shift.qarz_payment_journal,undefined);
});
test('competing different payments cannot overdraw; reserved loser reconciles without charging', async () => {
  const {sale,shift,run}=fixture();
  const one={...request,amount:20000};
  const two={...one,key:'repay-2026-dec-000002'};
  const results=await Promise.allSettled([run(one),run(two)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const loser=results[0].status==='rejected'?one:two;
  await assert.rejects(run(loser), {status:409});
  assert.equal(sale.qarz_balance,10000);
  assert.equal(shift.qarz_collected_total,20000);
  assert.ok(Object.values(JSON.parse(shift.qarz_payment_journal)).every(x=>['completed','rejected'].includes(x.status)));
});

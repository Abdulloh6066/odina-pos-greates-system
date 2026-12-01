import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutFixture } from './checkout-read-latency.test.mjs';
const entry = 'base44/functions/complete-sale/entry.ts';

function fixture(enabled=true) {
  const f = checkoutFixture(1);
  f.db.Shop[0].qarz_enabled = enabled;
  f.db.Customer = [{id:'buyer',first_name:'Synthetic customer'}];
  const sale = {...f.request, qarz_customer_id:'buyer',payments:[]};
  return { f, sale };
}

test('Kassa credit checkout and later repayment separate sale count, stock and cash shift', async()=>{
  const {f,sale}=fixture();
  const r=await f.invoke(entry,sale);
  assert.equal(r.status,200,JSON.stringify(r));
  assert.equal(f.db.Sale[0].qarz_balance,1000);
  assert.equal(f.db.Payment.length,0);
  assert.deepEqual([f.db.Shift[0].order_count,f.db.Shift[0].total_sales,f.db.Shift[0].expected_cash],[1,1000,0]);
  assert.equal(f.db.ProductStock[0].quantity,9);
  assert.equal((await f.invoke(entry,sale)).data.already_processed,true);
  assert.equal((await f.invoke(entry,{...sale,qarz_customer_id:'different'})).status,409);
  f.db.Shift[0].status = 'closed';
  f.db.Shift.push({id:'shift2',status:'open',user_id:'cashier',shop_id:'shop',expected_cash:0,order_count:0,total_sales:0});
  const lookup=await f.invoke(entry,{action:'qarz_open',shift_id:'shift2',customer_id:'buyer'});
  assert.equal(lookup.status,200,JSON.stringify(lookup));
  assert.equal(lookup.data.debts.length,1);
  const repay={action:'qarz_repay',shift_id:'shift2',sale_id:f.db.Sale[0].id,key:'synthetic-repayment-001',method:'cash',amount:400};
  for (let i=0;i<2;i++){
    const payment=await f.invoke(entry,repay);
    assert.equal(payment.status,200,JSON.stringify(payment));
    assert.equal(payment.data.operation.remaining_balance,600);
  }
  assert.equal(f.db.Sale.length,1);
  assert.equal(f.db.StockMovement.length,1);
  assert.equal(f.db.ProductStock[0].quantity,9);
  assert.deepEqual([f.db.Shift[1].order_count,f.db.Shift[1].total_sales,f.db.Shift[1].expected_cash],[0,0,400]);
});
test('a disabled store cannot issue a Qarz sale',async()=>{
  const {f,sale}=fixture(false);
  assert.equal((await f.invoke(entry,sale)).status,409);
  assert.equal(f.db.Sale.length,0);
  assert.equal(f.db.ProductStock[0].quantity,10);
});

for (const amount of [0, 400]) {
  test(`refund returns only money actually received (${amount}) and restores stock once`, async () => {
    const {f,sale}=fixture();
    f.db.User[0].role='admin';
    assert.equal((await f.invoke(entry,sale)).status,200);
    const sold=f.db.Sale[0];
    if (amount) assert.equal((await f.invoke(entry,{action:'qarz_repay',shift_id:'shift',sale_id:sold.id,
      key:'synthetic-refund-repayment',method:'cash',amount})).status,200);
    const salt='synthetic-qarz-test-salt', pin='1234';
    const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
    const hash=Buffer.from(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',
      salt:new TextEncoder().encode(salt),iterations:100000},key,256)).toString('hex');
    await f.entities.SecuritySettings.create({key:'owner_approval_pin',pin_salt:salt,pin_hash:hash,
      pin_algorithm:'PBKDF2-SHA256',pin_iterations:100000});
    const request={action:'refund_sale',sale_id:sold.id,owner_pin:pin,reason:'Synthetic only'};
    const refund=await f.invoke(entry,request);
    assert.equal(refund.status,200,JSON.stringify(refund));
    assert.equal(f.db.Refund[0].amount,1000);
    assert.equal(f.db.Refund[0].payments.reduce((sum,p)=>sum+p.amount,0),amount);
    assert.equal(f.db.Sale[0].qarz_balance,0);
    assert.equal(f.db.Shift[0].expected_cash,0);
    assert.equal(f.db.ProductStock[0].quantity,10);
    assert.equal((await f.invoke(entry,request)).status,409);
    assert.equal(f.db.ProductStock[0].quantity,10);
  });
}

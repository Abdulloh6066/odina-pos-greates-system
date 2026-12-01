import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { pendingFinancialCloseGuard } from '../base44/shared/shift-pending-financial.ts';

const legacyBundle = fs.readFileSync(new URL('../base44/functions/complete-sale/entry.ts', import.meta.url), 'utf8');
const legacyGuard = new Function(legacyBundle.slice(legacyBundle.indexOf('function pendingFinancialCloseGuard'), legacyBundle.indexOf('// base44/shared/user-helpers.ts')) + '\nreturn pendingFinancialCloseGuard;')();

for (const guard of [pendingFinancialCloseGuard, legacyGuard]) {
  test('shift close compares the repayment journal and refuses incomplete or corrupt journals', () => {
    assert.deepEqual(guard({}).qarz_payment_journal, {$exists:false});
    for (const status of ['reserved','tender_posted']) {
      const row = {qarz_payment_journal: JSON.stringify({key:{status}})};
      assert.throws(()=>guard(row), {status:409});
    }
    assert.throws(()=>guard({qarz_payment_journal:'malformed'}), {status:409});
    const settled = JSON.stringify({payment:{status:'completed'}, cancelled:{status:'rejected'}});
    assert.equal(guard({qarz_payment_journal:settled}).qarz_payment_journal, settled);
  });
}

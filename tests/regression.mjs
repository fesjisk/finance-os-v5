// 无浏览器依赖。模拟表单、时钟和本机存储，用同一组输入运行两个入口。
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import '../scripts/build.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [2026,11,25,12,0,0])); }
}

function storage(values) {
  return {
    open(name, version) {
      assert.equal(name,'FinanceOS_DB');
      assert.equal(version,1);
      const req = {};
      queueMicrotask(() => req.onsuccess({target:{result:{
        transaction(store) {
          assert.equal(store, 'data');
          let aborted = false;
          const tx = {
            abort() { aborted = true; tx.onabort(); },
            objectStore: () => ({
              get(key) {
                const request = {result:structuredClone(values.get(key))};
                queueMicrotask(() => request.onsuccess());
                return request;
              },
              put(data,key) { values.set(key,structuredClone(data)); }
            })
          };
          setImmediate(() => { if(!aborted) tx.oncomplete?.(); });
          return tx;
        }
      }}}));
      return req;
    }
  };
}

async function run(entry) {
  const doc = read(entry);
  const nodes = {};
  const nav = {dataset:{tab:'liabilities'}};
  for (const [, id] of doc.matchAll(/ id="([\w-]+)"/g)) {
    assert(!nodes[id], '重复 ID ' + id);
    nodes[id] = {
      id, value:'', style:{}, options:[], insertAdjacentHTML(){}, click(){}, dataset:{},
      innerHTML:'', textContent:'', classList:{add(){},remove(){},toggle(){}},
      querySelector(){return {}}, querySelectorAll(){return []}, addEventListener(){},
      appendChild(){}, focus(){}, setAttribute(){}, removeAttribute(){}
    };
  }
  const document = {
    getElementById:id=>nodes[id], querySelectorAll:()=>[], querySelector:()=>nav,
    createElement:()=>({style:{}}), addEventListener(){}
  };
  const saved = new Map();
  const errors = [];
  const ctx = vm.createContext({
    document, confirm:()=>true, alert:m=>{throw Error(m)}, addEventListener(){},
    console, setTimeout(){}, clearTimeout(){}, requestAnimationFrame(){}, Date:Clock,
    indexedDB:storage(saved)
  });
  ctx.window = ctx;
  const scripts = [...doc.matchAll(/<script(?: defer src="([^"]+)")?>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,18);
  for(const [, path, body] of scripts) {
    const code = path ? read(path) : body;
    for (const [,id] of code.matchAll(/\$\('([\w-]+)'\)/g)) {
      if(!nodes[id] && !scripts.some(([,src,body]) => (src ? read(src) : body).includes('id="'+id+'"'))) errors.push(id);
    }
    vm.runInContext(code,ctx,{filename:path || entry});
  }
  assert.deepEqual([...new Set(errors)],[]);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await flush();
  const F = ctx.FinanceOS;
  const { $, money } = F.utils;
  const { processLoadedData } = F.models;
  const { renderNow } = F.app;
  const { totalAssets, totalDebt } = F.ledger;
  const { renderAssets } = F.assets;
  const { renderBalanceSheet } = F.reports;
  const { copyBook, checkBackup } = F.database;
  const { addRepay, delRepay, editLiability, saveLiability, resetLiabilityForm, installmentFill } = F.liabilities;
  assert.equal($('month').value,'2026-12');
  assert.equal(typeof $('fillTerms').onclick, 'function');
  assert.equal(F.database.KEY,'finance_os_v4');
  renderNow();
  const results = [];
  processLoadedData({
    liabilities:[{id:'debt',name:'免息分期',type:'消费贷',principal:12000,remaining:9000,monthlyPayment:1000,totalPeriods:12,paidPeriods:3,startDate:'2026-09-01',dueDay:8},
      {id:'card',name:'花呗',type:'花呗/白条',principal:0,remaining:450},
      {id:'zero',name:'已结清',type:'车贷',principal:3600,remaining:0,monthlyPayment:300,paidPeriods:12,totalPeriods:12}],
    accounts:[{id:'bank',initialBalance:12000}],
    transactions:[{id:'aaa1',type:'支出',creditLiabilityId:'card',creditStatus:'pending',amount:300,date:'2026-11-10',creditDueDate:'2026-12-10'},
      {id:'aaa2',type:'支出',creditLiabilityId:'card',creditStatus:'pending',amount:150,date:'2026-12-11',creditDueDate:'2027-01-10'}]});
  function check(m,total,due){
   $('month').value=m;F.state.liabTypeFilter='消费贷';renderNow();renderAssets(totalAssets(),totalDebt(),totalAssets()-totalDebt());renderBalanceSheet();
   results.push([m,totalDebt(),$('liabDue').textContent]);
   assert.equal(totalDebt(),total)
   for(let id of ['liabTotal','debtCard','debtSum'])assert.equal($(id).textContent,money(total))
   assert($('bsSnapshot').innerHTML.includes(money(total)))
   assert.equal($('liabDue').textContent,money(due))
   assert.equal($('networth').textContent,money(totalAssets()-total))
  }
  for(let [m,due] of [['2026-11',1000],['2026-12',1300],['2027-01',1150],['2027-02',1000]]){
   check(m,9450,due);assert($('liabAllRows').innerHTML.includes('花呗'));assert(!$('liabAllRows').innerHTML.includes('已结清'))
  }
  $('rLiability').value='debt';
  $('rDate').value='2026-12-22';
  $('rAmount').value='1000';
  $('rPrincipal').value='1000';
  $('rAccount').value='bank';
  $('rCountPeriod').checked=true;
  $('rPeriods').value='1';addRepay();
  check('2026-12',8450,300);
  await flush();
  assert.equal(saved.get('finance_os_v4').liabilities[0].remaining,8000);
  await F.database.load();
  check('2026-12',8450,300);
  processLoadedData(copyBook(checkBackup(F.state.db)));
  await flush();
  check('2026-12',8450,300)
  delRepay(F.state.db.repayments[0].id);
  await flush();
  check('2026-12',9450,1300)
  editLiability('zero');saveLiability();
  await flush();
  check('2026-12',9450,1300);
  resetLiabilityForm();
  $('lName').value='免息分期';
  $('lType').value='消费贷';
  $('lMonthly').value='500';
  $('lTotal').value='12';
  $('lPaid').value='3';installmentFill();
  assert.equal($('lRemaining').value,'4500.00');
  assert.equal($('lPrincipal').value,'6000.00');saveLiability();
  await flush();
  check('2026-12',13950,1800);
  processLoadedData({
    liabilities:[{id:'old1',name:'旧分期',remaining:100,principal:1200,monthlyPayment:100,totalPeriods:12,paidPeriods:3}]});renderNow();
  assert.equal($('termNotice').hidden,false);
  assert.equal(totalDebt(),100)
  await flush();
  assert(saved.get('finance_os_v4:history').length > 0);
  processLoadedData({
    accounts:[{id:'bank',name:'账户 A',initialBalance:5000}],
    investProducts:[{id:'fund',name:'测试基金',openingDate:'2026-01-01',openingValue:1000}],
    investDaily:[{productId:'fund',date:'2026-12-01',amount:50},{productId:'fund',date:'2026-12-02',amount:-20}]
  });
  assert.equal(F.investment.holdingOf('fund').marketValue,1030);
  F.investment.doInvestBuy({productId:'fund',accountId:'bank',date:'2026-12-03',amount:200,fee:2});
  await flush();
  assert.equal(F.ledger.totalAccountBalance(),4798);
  assert.equal(F.ledger.totalInvestValue(),1230);
  assert.equal(totalAssets(),6028);
  for (const [,tab] of doc.matchAll(/data-tab="(\w+)"/g)) {
    nav.dataset.tab = tab;
    renderNow();
    results.push([tab,totalAssets(),totalDebt()]);
  }
  F.state.privacyMode=true;
  renderNow();
  assert.equal($('assetCard').textContent,'¥****');
  assert.equal(F.database.writeFailed,false, $("v4status").textContent);
  // 账本核对：全为虚构样本，不访问真实账本。
  F.state.privacyMode=false;
  nav.dataset.tab='backup';
  const {commitRepair,planRepair,renderReview}=F.backup;
  const sample=()=>({
    accounts:[{id:'bank',name:'测试账户',initialBalance:1000}],
    liabilities:[{id:'card',name:'卡片 A',type:'信用卡',principal:0,remaining:75}],
    transactions:[
      {id:'bill',date:'2026-05-01',type:'支出',amount:25,item:'日用品',creditLiabilityId:'card',creditStatus:'pending'},
      {id:'lost',date:'2026-05-02',type:'支出',amount:10,item:'还款：卡片 A',accountId:'bank'}
    ]
  });
  async function fixture(book){
    processLoadedData(book);
    await F.database.writeBook(F.state.db);
    await flush();
    renderNow();
  }
  await fixture(sample());
  assert.equal(renderReview().length,2);
  assert.match($('checks4').innerHTML,/预览余额修正/);
  assert.match($('checks4').innerHTML,/重新关联还款/);
  const originalBook=JSON.stringify(F.state.db);
  assert.equal(planRepair('balance','card').next.liabilities[0].remaining,25);
  assert.equal(JSON.stringify(F.state.db),originalBook);
  ctx.confirm=()=>false;
  assert.equal(await commitRepair('balance','card'),false);
  assert.equal(totalDebt(),75);
  ctx.confirm=()=>true;
  assert(await commitRepair('balance','card'));
  assert.equal(totalDebt(),25);
  assert.equal(F.ledger.totalAccountBalance(),990);
  assert.equal(saved.get(F.database.KEY).liabilities[0].remaining,25);
  await F.database.load();
  renderNow();
  assert.match($('checks4').innerHTML,/撤销上次修复/);
  assert(await commitRepair('undo'));
  assert.equal(totalDebt(),75);
  await assert.rejects(commitRepair('undo'),/其他变化/);
  await commitRepair('balance','card');
  assert.throws(()=>planRepair('link','lost','new:card'),/待还挂账/);
  await commitRepair('link','lost','pay:card');
  await F.database.load();
  assert.equal(totalDebt(),15);
  assert.equal(F.ledger.totalAccountBalance(),990);
  assert.equal(F.state.db.transactions.length,2);
  assert.equal(F.state.db.repayments[0].txId,'lost');
  assert.equal(F.state.db.transactions[0].creditStatus,'partial');
  assert.equal(F.state.db.transactions[0].creditRepaidAmount,10);
  assert.equal(renderReview().length,0);
  assert.throws(()=>planRepair('link','lost','pay:card'),/变化/);
  await commitRepair('undo');
  assert.equal(F.state.db.transactions[0].creditStatus,'pending');
  assert.equal(totalDebt(),25);
  const future=sample();
  future.transactions[0].date='2026-05-03';
  await fixture(future);
  assert.throws(()=>planRepair('link','lost','pay:card'),/挂账不足/);
  const dupe=sample();
  dupe.transactions.push({...dupe.transactions[1],id:'also'});
  await fixture(dupe);
  assert.match($('checks4').innerHTML,/疑似重复扣款/);
  await commitRepair('remove','lost');
  assert.equal(F.ledger.totalAccountBalance(),990);
  assert.equal(totalDebt(),75);
  assert.throws(()=>planRepair('remove','also'),/重复扣款/);
  await commitRepair('undo');
  assert.equal(F.ledger.totalAccountBalance(),980);
  const old=sample();
  old.transactions.shift();
  Object.assign(old.liabilities[0],{principal:85,remaining:75});
  old.repayments=[{id:'paid',liabilityId:'card',accountId:'bank',date:'2026-05-02',amount:10,principal:10,interest:0,txId:'gone'}];
  await fixture(old);
  assert.throws(()=>planRepair('link','lost','new:card'),/补关联/);
  await commitRepair('link','lost','old:paid');
  assert.equal(totalDebt(),75);
  assert.equal(F.state.db.repayments.length,1);
  assert.equal(F.ledger.totalAccountBalance(),990);
  assert.equal(renderReview().length,0);
  old.repayments=[];old.liabilities[0].remaining=85;
  await fixture(old);
  await commitRepair('link','lost','new:card','8');
  assert.equal(totalDebt(),77);
  assert.equal(F.ledger.totalAccountBalance(),990);
  assert.equal(F.state.db.repayments[0].interest,2);
  assert.equal(F.state.db.transactions[0].amount,2);
  assert.equal(renderReview().length,0);
  await F.database.writeBook(F.state.db);
  await assert.rejects(commitRepair('undo'),/其他变化/);
  const invalid=sample();
  invalid.liabilities[0].principal=0;
  invalid.repayments=[{id:'paid',liabilityId:'card',accountId:'bank',date:'2026-05-02',amount:10,principal:10,interest:0,txId:'lost'}];
  await fixture(invalid);
  assert.throws(()=>planRepair('balance','card'),/未还挂账/);
  F.state.privacyMode=true;
  renderNow();
  assert(!$('checks4').innerHTML.includes('预览余额修正'));
  await assert.rejects(commitRepair('balance','card'),/显示金额/);
  F.state.privacyMode=false;
  console.log(entry,'核对、预览、撤销、重复、还款关联及余额保护通过');
  // 另一窗口写入后，当前窗口不得覆盖更新后的存储。
  const newer = saved.get(F.database.KEY);
  newer._rev += 1;
  newer.accounts[0].name = '另一窗口';
  await assert.rejects(F.database.writeBook(F.state.db), /其他窗口/);
  assert.equal(saved.get(F.database.KEY).accounts[0].name, '另一窗口');
  assert.equal(F.database.writeFailed,true);
  console.log(entry, '通过。核对月份、还款撤销、存储快照、投资和 11 个导航页');
  return results;
}

assert.deepEqual(await run('index.html'), await run('dist/FINANCE_OS_V5_0.html'));
console.log('两个版本的测试结果一致。');

(function (F) {
'use strict';
const { $, num, round, todayLocal } = F.utils;

/* ---------- 计算 ---------- */
function selectedMonth(){return $('month').value||todayLocal().slice(0,7)}
function repaymentOf(t){
 if(!F.state._cache.payMap)F.state._cache.payMap=new Map(F.state.db.repayments.filter(r=>r.txId).map(r=>[r.txId,r]));
 return F.state._cache.payMap.get(t.id)
}
function creditPurchase(t){return t.type==='支出'&&!!t.creditLiabilityId&&!t.creditRepayTx}
function cashMoves(t){
 if(creditPurchase(t)||!t.accountId)return [];
 const r=repaymentOf(t);
 if(r)return [[t.accountId,-num(r.amount)]];
 if(t.type==='转账'){
 if(t.creditRepayTx)return [[t.accountId,-t.amount]];
 if(!t.toAccountId)return [];
 return [[t.accountId,-t.amount],[t.toAccountId,t.amount]]
 }
 if(t.type==='支出')return [[t.accountId,-t.amount]];
 return ['收入','退款','借款'].includes(t.type)?[[t.accountId,t.amount]]:[]
}
function cashTx(t){return round(cashMoves(t).reduce((s,v)=>s+v[1],0))}
// Single source of movements for statements, account totals, reports and the transaction list.
function accountEvents(){
 if(F.state._cache.events)return F.state._cache.events;
 const ev=[];
 for(const t of F.state.db.transactions)for(const [id,d] of cashMoves(t))
   ev.push({id,date:t.date,time:t.time||'',d,kind:'tx',source:t});
 for(const f of F.state.db.investCashFlows)
   ev.push({id:f.accountId,date:f.date,time:f.time||'',d:f.amount,kind:'invest',source:f});
 for(const a of F.state.db.adjustments)
   ev.push({id:a.accountId,date:a.date,time:a.time||'',d:a.amount,adjust:true,kind:'adjust',source:a});
 return F.state._cache.events=ev;
}
function chronology(){
 if(F.state._cache.chronology)return F.state._cache.chronology;
 const rows=new Map(),byTx=new Map(),events=accountEvents().slice();
 for(const a of F.state.db.accounts){
   rows.set(a.id,[]);
   events.push({id:a.id,date:a.opened||'',time:'',kind:'opening',d:a.initialBalance,source:a});
 }
 // Use the original order for tied timestamps. Undated opening balances precede all activity.
 const rank=e=>e.kind==='opening'?'!':e.time||({tx:'#',invest:'$',adjust:'~'})[e.kind];
 events.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:rank(a)<rank(b)?-1:rank(a)>rank(b)?1:0);
 const sums=new Map();
 for(const e of events){
   const list=rows.get(e.id);if(!list)continue;
   const cents=e.d*100, step=Math.abs(cents-Math.round(cents))<1e-6?Math.round(cents):cents;
   const before=sums.get(e.id)||0, after=before+step;
   sums.set(e.id,after);
   const line={...e,before:Math.round(before)/100,after:Math.round(after)/100};
   list.push(line);
   if(e.kind==='tx'){
     if(!byTx.has(e.source.id))byTx.set(e.source.id,[]);
     byTx.get(e.source.id).push(line);
   }
 }
 return F.state._cache.chronology={rows,byTx};
}
function balancesAt(end){
 const m=Object.create(null);
 for(const [id,rows] of chronology().rows){
   let lo=0,hi=rows.length;
   while(lo<hi){const mid=(lo+hi)>>>1;if(rows[mid].date<=end)lo=mid+1;else hi=mid}
   m[id]=lo?rows[lo-1].after:0;
 }
 return m
}
function afterBalance(t){
 const {money,esc}=F.utils;
 if(creditPurchase(t))return '<span class="muted">挂账 · 消费时未扣</span>';
 if(t.date>todayLocal())return '<span class="muted">尚未入账</span>';
 const moves=chronology().byTx.get(t.id)||[];
 if(!moves.length)return '<span class="amber">未关联扣款</span>';
 return moves.map(e=>{
   const tag=moves.length>1?(e.d<0?'转出 ':'转入 '):'';
   const label=accountNameMap()[e.id];
   return '<button class="balLink '+(e.after<0?'red':'cyan')+'" data-act="traceCard" data-id="'+esc(e.id)+'" data-tx="'+esc(t.id)+'" title="'+esc(label)+' · 查看这笔变动" aria-label="'+esc(label)+' 交易后余额 '+money(e.after)+'，查看流水">'+tag+money(e.after)+'</button>';
 }).join('');
}
function displayAmount(t){
 const {money,moneyByType}=F.utils,r=repaymentOf(t);
 if(r)return '<span class="red">−'+money(r.amount)+'</span><div class="mini">计支出 '+money(t.type==='支出'?t.amount:0)+'</div>';
 if(t.creditRepayTx)return '<span class="red">−'+money(t.amount)+'</span>';
 return moneyByType(t)
}
function balanceMap(){
 const today=todayLocal();
 if(!F.state._cache.balances||F.state._cache.day!==today){F.state._cache.balances=balancesAt(today);F.state._cache.day=today}
 return F.state._cache.balances
}
function debtEvents(){
 if(F.state._cache.debts)return F.state._cache.debts;
 let events=[],base=new Map(F.state.db.liabilities.map(l=>[l.id,l.remaining]));
 function apply(id,date,d){if(!base.has(id))return;base.set(id,round(base.get(id)-d));events.push({date,d,id})}
 for(let t of F.state.db.transactions)if(creditPurchase(t))apply(t.creditLiabilityId,t.date,t.amount);
 for(let r of F.state.db.repayments)apply(r.liabilityId,r.date,-r.principal);
 for(let l of F.state.db.liabilities)events.push({date:l.startDate||'0000-01-01',id:l.id,d:base.get(l.id)});
 return F.state._cache.debts=events
}
function debtAt(end){
 let amounts=new Map();
 for(let e of debtEvents())if(e.date<=end)amounts.set(e.id,(amounts.get(e.id)||0)+e.d);
 return round([...amounts.values()].reduce((s,v)=>s+Math.max(0,v),0))
}
function manualAt(end){
 return round([...F.state.db.assets,...(F.state.db.pastAssets||[])].reduce((s,a)=>s+((!a.since||a.since<=end)&&(!a.until||a.until>end)?a.amount:0),0))
}
function archiveAsset(id){
 let a=F.state.db.assets.find(a=>a.id===id);if(!a)return;
 if(!F.state.db.pastAssets)F.state.db.pastAssets=[];
 if(!a.since||a.since<todayLocal())F.state.db.pastAssets.push({...a,until:todayLocal()});
 F.state.db.assets=F.state.db.assets.filter(x=>x.id!==id)
}

function monthlyCash(m){
 return round(accountEvents().reduce((s,e)=>s+(!e.adjust&&e.date<=todayLocal()&&e.date.slice(0,7)===m?e.d:0),0))
}

function accountBalance(id){return balanceMap()[id]||0}
function accountNameMap(){
  if(F.state._cache.accNames)return F.state._cache.accNames;
  var m={};F.state.db.accounts.forEach(function(a){m[a.id]=a.name});
  F.state._cache.accNames=m;return m;
}
function txByMonthMap(){
  if(F.state._cache.txByMonth)return F.state._cache.txByMonth;
  var m={};
  F.state.db.transactions.forEach(function(t){var k=String(t.date||'').slice(0,7);(m[k]||(m[k]=[])).push(t)});
  F.state._cache.txByMonth=m;return m;
}
function txOfMonth(mon){return (txByMonthMap()[mon]||[]).filter(t=>t.date<=todayLocal())}
function monthTx(){return txOfMonth(selectedMonth())}
function sortedTxDesc(){
  if(F.state._cache.txSorted)return F.state._cache.txSorted;
  var arr=F.state.db.transactions.slice().reverse().sort(function(a,b){return String(b.date||'').localeCompare(String(a.date||''))||String(b.time||'').localeCompare(String(a.time||''))});
  F.state._cache.txSorted=arr;return arr;
}
function sortedRepaysDesc(){
  if(F.state._cache.repaySorted)return F.state._cache.repaySorted;
  var arr=F.state.db.repayments.slice().sort(function(a,b){return String(b.date||'').localeCompare(String(a.date||''))});
  F.state._cache.repaySorted=arr;return arr;
}
function sortedAdjDesc(){
  if(F.state._cache.adjSorted)return F.state._cache.adjSorted;
  var arr=F.state.db.adjustments.slice().sort(function(a,b){return String(b.date||'').localeCompare(String(a.date||''))});
  F.state._cache.adjSorted=arr;return arr;
}
function repayMonthIndex(){
  if(F.state._cache.repayIndex)return F.state._cache.repayIndex;
  var m={};
  F.state.db.repayments.forEach(function(r){m[(r.liabilityId||'')+'|'+String(r.date||'').slice(0,7)]=true});
  F.state._cache.repayIndex=m;return m;
}
function hasRepay(lid,month){return !!repayMonthIndex()[(lid||'')+'|'+month]}

function totalAccountBalance(){var m=balanceMap(),s=0;F.state.db.accounts.forEach(function(a){s+=m[a.id]||0});return round(s)}
function totalManualAssets(){return manualAt(todayLocal())}
function totalInvestValue(){
  return round(F.state.db.investProducts.reduce(function(s,p){return s+F.investment.holdingOf(p.id).marketValue},0));
}
function totalAssets(){return round(totalAccountBalance()+totalManualAssets()+totalInvestValue())}
function openDebts(){
 return F.state.db.liabilities.filter(l=>num(l.remaining)>0).slice().sort((a,b)=>b.remaining-a.remaining)
}
function totalDebt(){
 return openDebts().reduce((cents,l)=>cents+Math.round(100*num(l.remaining)),0)/100
}

function sum(arr){return round(arr.reduce(function(s,x){return s+num(x.amount)},0))}
function monthNetExpense(ts){return round(sum(ts.filter(function(t){return t.type==='支出'}))-sum(ts.filter(function(t){return t.type==='退款'})))}


function netByCategory(ts){
  var m=Object.create(null);
  ts.forEach(function(t){
    var k=t.category||'其他';
    if(t.type==='支出')m[k]=(m[k]||0)+num(t.amount);
    else if(t.type==='退款')m[k]=(m[k]||0)-num(t.amount);
  });
  var out=Object.create(null);Object.keys(m).forEach(function(k){if(Math.abs(m[k])>0.005)out[k]=round(m[k])});return out;
}

F.ledger = Object.freeze({
  accountBalance,
  accountEvents, chronology, afterBalance, displayAmount,
  accountNameMap,
  archiveAsset,
  balanceMap,
  balancesAt,
  cashTx,
  creditPurchase,
  debtAt,
  hasRepay,
  manualAt,
  monthNetExpense,
  monthTx,
  monthlyCash,
  netByCategory,
  openDebts,
  repaymentOf,
  selectedMonth,
  sortedAdjDesc,
  sortedRepaysDesc,
  sortedTxDesc,
  sum,
  totalAccountBalance,
  totalAssets,
  totalDebt,
  totalInvestValue,
  totalManualAssets,
  txOfMonth
});
})(window.FinanceOS);

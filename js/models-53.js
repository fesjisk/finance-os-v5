(function (F) {
'use strict';
const { num, round, safeId, todayLocal, uid, validDay } = F.utils;

/* ---------- 数据模型 ---------- */
var TRANSFER_CATEGORY='内部账户划转';
var EXPENSE_CATS=['餐饮食品','居住生活','交通出行','购物消费','通讯数码','娱乐休闲','游戏充值','教育成长','医疗健康','人情往来','金融支出','花呗还款','信用卡还款','其他'];
var INCOME_CATS=['工资收入','其他'];
var BORROW_CATS=['消费贷','平台贷','房贷','车贷','亲友借款','信用卡','其他'];
function normAccount(a){
  a=a||{};
  return {id:safeId(a.id),opened:a.opened||'',name:a.name||'未命名账户',type:a.type||'其他',initialBalance:num(a.initialBalance,0),note:a.note||'',status:a.status||'active'};
}
function normLiability(l){
  l=l||{};
  var p=num(l.principal,num(l.amount,0));
  return {
    id:safeId(l.id),name:l.name||'未命名负债',type:l.type||'其他',creditor:l.creditor||'',
    principal:p,remaining:num(l.remaining,p),annualRate:num(l.annualRate,0),
    repayMethod:l.repayMethod||'等额本息',billDay:l.billDay||'',dueDay:l.dueDay||'',
    totalPeriods:num(l.totalPeriods,0),paidPeriods:num(l.paidPeriods,0),
    ...(F.liabilities.customLoan(l)?{customOpening:num(l.customOpening,l.principal),customInterest:num(l.customInterest)}:{}),
    monthlyPayment:num(l.monthlyPayment,0),startDate:l.startDate||'',endDate:l.endDate||'',
    repayAsExpense:l.repayAsExpense!==false,note:l.note||'',borrowTxId:l.borrowTxId||''
  };
}
// Preserve calendar dates for balance cutoffs. An empty time means the original time is unknown.
function txTime(value){
  if(value===undefined||value==='')return '';
  if(typeof value!=='string')return null;
  const raw=value.trim().replace(/：/g,':');
  const m=/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw)||/^(\d{2})(\d{2})(\d{2})$/.exec(raw);
  if(!m||+m[1]>23||+m[2]>59||+m[3]>59)return null;
  return m[1].padStart(2,'0')+':'+m[2]+':'+(m[3]||'00');
}
function txStamp(t){return t.date+(t.time?' '+t.time:'')}
function normTx(t){
  t=t||{};
  var txType=t.type||'支出';
  var txCategory=t.category||'其他';
  if(txType==='转账')txCategory=TRANSFER_CATEGORY;
  return {
    id:safeId(t.id),date:t.date||todayLocal(),time:txTime(t.time)||'',type:txType,category:txCategory,
    item:t.item||'',merchant:t.merchant||'',amount:num(t.amount,0),
    qty:num(t.qty,1),payment:t.payment||'其他',necessity:t.necessity||'待判断',
    accountId:t.accountId||'',toAccountId:t.toAccountId||'',borrowLiabilityId:t.borrowLiabilityId||'',
    creditLiabilityId:t.creditLiabilityId||'',creditStatus:t.creditStatus||'',
    creditDueDate:t.creditDueDate||'',creditRepaymentId:t.creditRepaymentId||'',
    creditRepaidDate:t.creditRepaidDate||'',creditRepaidAmount:num(t.creditRepaidAmount,0),
    creditRepaymentIds:Array.isArray(t.creditRepaymentIds)?t.creditRepaymentIds.filter(Boolean):[],
    creditRepayTx:!!t.creditRepayTx,creditRepay:!!t.creditRepay
  };
}

function processLoadedData(x){
  F.state.db={schema:4,pastAssets:[],accounts:[],transactions:[],assets:[],liabilities:[],repayments:[],adjustments:[],budgets:[],
      investDaily:[],investProducts:[],investTxns:[],investValuations:[],investPlans:[],investCashFlows:[]};
  if(x&&typeof x==='object'){
    F.state.db.accounts=Array.isArray(x.accounts)?x.accounts:[];
    F.state.db.transactions=Array.isArray(x.transactions)?x.transactions:[];
    F.state.db.assets=Array.isArray(x.assets)?x.assets:[];
    F.state.db.pastAssets=Array.isArray(x.pastAssets)?x.pastAssets:[];
    F.state.db.liabilities=Array.isArray(x.liabilities)?x.liabilities:[];
    F.state.db.repayments=Array.isArray(x.repayments)?x.repayments:[];
    F.state.db.adjustments=Array.isArray(x.adjustments)?x.adjustments:[];
    F.state.db.budgets=Array.isArray(x.budgets)?x.budgets:[];
    F.state.db.investProducts=Array.isArray(x.investProducts)?x.investProducts:[];
    F.state.db.investTxns=Array.isArray(x.investTxns)?x.investTxns:[];
    F.state.db.investValuations=Array.isArray(x.investValuations)?x.investValuations:[];
    F.state.db.investPlans=Array.isArray(x.investPlans)?x.investPlans:[];
    F.state.db.investCashFlows=Array.isArray(x.investCashFlows)?x.investCashFlows:[];
  }
  if(x&&x.schema===4){F.state.db.pastAssets=F.state.db.pastAssets.map(a=>({...a}))}
  var oldDebts=F.state.db.assets.filter(function(a){return a&&a.type==='负债'});
  if(oldDebts.length){
    F.state.db.liabilities=F.state.db.liabilities.concat(oldDebts.map(function(a){return normLiability({name:a.name,principal:a.amount,remaining:a.amount,type:'其他'})}));
    F.state.db.assets=F.state.db.assets.filter(function(a){return !(a&&a.type==='负债')});
  }
  F.state.db.accounts=F.state.db.accounts.map(normAccount);
  F.state.db.transactions=F.state.db.transactions.map(normTx);
  F.state.db.transactions.forEach(t=>{if(F.ledger.creditPurchase(t))t.accountId=''});
  F.state.db.assets=F.state.db.assets.map(function(a){
    a=a||{};
    return {id:safeId(a.id),since:a.since||'',name:a.name||'未命名资产',type:a.type||'其他',org:a.org||'',note:a.note||'',amount:num(a.amount,0)};
  });
  F.state.db.liabilities=F.state.db.liabilities.map(normLiability);
  F.state.db.repayments=F.state.db.repayments.map(function(r){
    r=r||{};
    return {id:safeId(r.id),accountId:r.accountId||'',liabilityId:r.liabilityId||'',date:r.date||todayLocal(),amount:num(r.amount,0),
      principal:num(r.principal,0),interest:num(r.interest,0),
      ...(r.customMode?{customMode:r.customMode,unsplit:!!r.unsplit,newInterest:r.newInterest??null,pooled:num(r.pooled)}:{}),
      actualDeducted:(r.actualDeducted!==undefined?num(r.actualDeducted,0):num(r.principal,0)),
      countPeriod:!!r.countPeriod,periods:num(r.periods,0),asExpense:!!r.asExpense,txId:r.txId||'',note:r.note||'',
      creditRepay:!!r.creditRepay,creditTxIds:Array.isArray(r.creditTxIds)?r.creditTxIds.filter(Boolean):(r.creditTxId?[r.creditTxId]:[]),
      creditAllocations:Array.isArray(r.creditAllocations)?r.creditAllocations.filter(function(a){return a&&a.txId}):[]};
  });
  F.state.db.adjustments=F.state.db.adjustments.map(function(a){
    a=a||{};
    return {id:safeId(a.id),accountId:a.accountId||'',date:a.date||todayLocal(),amount:num(a.amount,0),note:a.note||'余额调整'};
  });
  F.state.db.budgets=F.state.db.budgets.map(function(b){
    b=b||{};
    return {id:safeId(b.id),month:b.month||todayLocal().slice(0,7),category:b.category||'其他',amount:num(b.amount,0)};
  });
  /* 投资数据归一 */
  F.state.db.investProducts=F.state.db.investProducts.map(function(p){
    p=p||{};
    return {id:safeId(p.id),name:p.name||'未命名产品',code:p.code||'',platform:p.platform||'',category:p.category||'其他',
      byShare:!!p.byShare,accountId:p.accountId||'',note:p.note||'',openingDate:validDay(p.openingDate)?p.openingDate:'',openingValue:round(p.openingValue)};
  });
  F.state.db.investDaily=F.investment.dailyClean(x&&x.investDaily);
  F.state.db.investTxns=F.state.db.investTxns.map(function(t){
    t=t||{};
    return {id:safeId(t.id),productId:t.productId||'',date:t.date||todayLocal(),type:t.type==='sell'?'sell':'buy',
      amount:num(t.amount,0),fee:num(t.fee,0),shares:num(t.shares,0),nav:num(t.nav,0),
      costBasis:num(t.costBasis,0),realized:num(t.realized,0),accountId:t.accountId||'',
      planId:t.planId||'',pending:!!t.pending,note:t.note||''};
  });
  F.state.db.investValuations=F.state.db.investValuations.map(function(v){
    v=v||{};
    return {id:safeId(v.id),productId:v.productId||'',date:v.date||todayLocal(),
      marketValue:num(v.marketValue,0),shares:num(v.shares,0),nav:num(v.nav,0)};
  });
  F.state.db.investPlans=F.state.db.investPlans.map(function(p){
    p=p||{};
    return {id:safeId(p.id),productId:p.productId||'',amount:num(p.amount,0),freq:p.freq||'每月',
      day:num(p.day,1),start:p.start||todayLocal(),lastRun:p.lastRun||'',accountId:p.accountId||'',
      status:p.status||'active'};
  });
  F.state.db.investCashFlows=F.state.db.investCashFlows.map(function(f){
    f=f||{};
    return {id:safeId(f.id),date:f.date||todayLocal(),accountId:f.accountId||'',
      amount:num(f.amount,0),refType:f.refType||'',refId:f.refId||'',note:f.note||''};
  });
  F.state.invalidateCaches();
}


/* ---------- Store ---------- */
var Store={
  findTx:function(id){return F.state.db.transactions.find(function(x){return x.id===id})},
  findLiability:function(id){return F.state.db.liabilities.find(function(x){return x.id===id})},
  addTx:function(data){var tx=normTx(data);F.state.db.transactions.push(tx);return tx},
  addLiability:function(data){var l=normLiability(data);F.state.db.liabilities.push(l);return l},
  addRepayment:function(data){var r=Object.assign({id:uid(),creditRepay:false,creditTxIds:[],creditAllocations:[]},data);F.state.db.repayments.push(r);return r},
  addAccount:function(data){var a=normAccount(data);F.state.db.accounts.push(a);return a}
};

F.models = Object.freeze({
  get BORROW_CATS() { return BORROW_CATS },
  get EXPENSE_CATS() { return EXPENSE_CATS },
  get INCOME_CATS() { return INCOME_CATS },
  get Store() { return Store },
  get TRANSFER_CATEGORY() { return TRANSFER_CATEGORY },
  txTime, txStamp, normTx,
  processLoadedData
});
})(window.FinanceOS);

(function (F) {
'use strict';
const { $, esc, fmtDateObj, money, num, round, showToast, todayLocal, uid, validDay } = F.utils;

function isCreditLiability(l){
  if(F.liabilities.customLoan(l))return false;
  if(!l)return false;
  var t=String(l.type||'');
  if(t.indexOf('信用卡')>=0||t.indexOf('花呗')>=0||t.indexOf('白条')>=0)return true;
  return /信用|花呗|白条|信用卡/.test(String(l.name||''));
}
function creditLiabilityOptions(){return F.state.db.liabilities.filter(isCreditLiability)}
function creditOutstanding(t){return round(Math.max(0,num(t.amount)-num(t.creditRepaidAmount,0)))}
function pendingCreditTxs(lid){
  return F.state.db.transactions.filter(function(t){
    return t.creditLiabilityId&&(t.creditStatus==='pending'||t.creditStatus==='partial')&&creditOutstanding(t)>0.005&&(!lid||t.creditLiabilityId===lid);
  }).sort(function(a,b){return String(a.creditDueDate||a.date||'').localeCompare(String(b.creditDueDate||b.date||''))});
}
function creditBillSummaryData(){
  var all=pendingCreditTxs(),today=todayLocal(),m=F.ledger.selectedMonth();
  var soonDate=new Date();soonDate.setDate(soonDate.getDate()+7);
  var soon=fmtDateObj(soonDate);
  var overdue=all.filter(function(t){return t.creditDueDate&&t.creditDueDate<today});
  var dueSoon=all.filter(function(t){return t.creditDueDate&&t.creditDueDate>=today&&t.creditDueDate<=soon});
  var dueMonth=all.filter(function(t){return t.creditDueDate&&String(t.creditDueDate).slice(0,7)===m});
  function totalOf(arr){return round(arr.reduce(function(s,t){return s+creditOutstanding(t)},0))}
  return {all:all,overdue:overdue,dueSoon:dueSoon,dueMonth:dueMonth,total:totalOf(all),overdueTotal:totalOf(overdue),soonTotal:totalOf(dueSoon),monthTotal:totalOf(dueMonth)};
}
function nextCreditDueDate(dateStr,day){
  var base=dateStr?new Date(dateStr+'T00:00:00'):new Date();
  var y=base.getFullYear(),m=base.getMonth()+1;
  m++;if(m>12){m=1;y++}
  var dim=new Date(y,m,0).getDate();
  var d=num(day,0)>0?Math.min(num(day,0),dim):dim;
  return y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
}
function creditStatusTag(t){
  if(!t||!F.ledger.creditPurchase(t))return '';
  if(t.creditStatus==='repaid')return ' <span class="tag ok">已还</span>';
  if(t.creditStatus==='partial')return ' <span class="tag amber">部分还款 '+money(creditOutstanding(t))+'</span>';
  var overdue=t.creditDueDate&&t.creditDueDate<todayLocal();
  return ' <span class="tag '+(overdue?'bad':'')+'">挂账待还'+(t.creditDueDate?' · '+esc(t.creditDueDate):'')+'</span>';
}

/* ---------- 信用挂账 ---------- */
function renderCreditBills(){
  var summaryEl=$('creditBillSummary'),tableEl=$('creditBillTable');
  if(!summaryEl||!tableEl)return;
  var data=creditBillSummaryData();
  summaryEl.innerHTML='<div class="credit-summary">'+
    '<div class="stat"><span class="label">待还总额</span><b class="red">'+money(data.total)+'</b></div>'+
    '<div class="stat"><span class="label">逾期金额</span><b class="red">'+money(data.overdueTotal)+'</b></div>'+
    '<div class="stat"><span class="label">7天内到期</span><b class="amber">'+money(data.soonTotal)+'</b></div>'+
    '<div class="stat"><span class="label">本月到期</span><b class="amber">'+money(data.monthTotal)+'</b></div>'+
    '<div class="stat"><span class="label">待还笔数</span><b class="cyan">'+data.all.length+'</b></div>'+
  '</div>';
  if(!data.all.length){
    tableEl.innerHTML='<div class="empty">暂无待还信用挂账。在「交易明细」新增支出时勾选「信用挂账」，并选择花呗 / 白条 / 信用卡即可。</div>';
    return;
  }
  var groups={};
  data.all.forEach(function(t){(groups[t.creditLiabilityId]||(groups[t.creditLiabilityId]=[])).push(t)});
  var groupBtns=Object.keys(groups).map(function(lid){
    var l=F.state.db.liabilities.find(function(x){return x.id===lid});
    var total=round(groups[lid].reduce(function(s,t){return s+creditOutstanding(t)},0));
    return '<button data-act="repayCreditLiability" data-id="'+esc(lid)+'">一键还清「'+esc(l?l.name:'已删除负债')+'」'+money(total)+'</button>';
  }).join(' ');
  var rows=data.all.map(function(t){
    var l=F.state.db.liabilities.find(function(x){return x.id===t.creditLiabilityId});
    var due=t.creditDueDate||'未设置';
    var today=todayLocal();
    var soonDate=new Date();soonDate.setDate(soonDate.getDate()+7);
    var soon=fmtDateObj(soonDate);
    var rowClass=t.creditDueDate&&t.creditDueDate<today?'credit-row overdue':(t.creditDueDate&&t.creditDueDate<=soon?'credit-row soon':'');
    var status=t.creditDueDate&&t.creditDueDate<today?'<span class="tag bad">已逾期</span>':(t.creditDueDate&&t.creditDueDate<=soon?'<span class="tag amber">7天内到期</span>':(String(due).slice(0,7)===F.ledger.selectedMonth()?'<span class="tag">本月到期</span>':'<span class="tag ok">待还</span>'));
    if(t.creditStatus==='partial')status='<span class="tag amber">部分还款</span>';
    return '<tr class="'+rowClass+'"><td>'+esc(due)+'</td><td>'+esc(l?l.name:'（已删除负债）')+'</td><td>'+esc(t.item||t.merchant||'挂账消费')+'<div class="mini">'+esc([t.merchant,F.categories.path(t)].filter(Boolean).join(' · '))+'</div></td><td>'+esc(F.models.txStamp(t))+'</td><td class="num red">'+money(creditOutstanding(t))+'<div class="mini">原额 '+money(t.amount)+(num(t.creditRepaidAmount)>0?' · 已还 '+money(t.creditRepaidAmount):'')+'</div></td><td>'+status+'</td><td style="white-space:nowrap"><button data-act="repayCreditTx" data-id="'+esc(t.id)+'">还款</button></td></tr>';
  }).join('');
  tableEl.innerHTML='<div class="actions" style="margin:0 0 12px">'+groupBtns+'</div>'+
    '<div style="overflow:auto"><table><thead><tr><th>预计还款日</th><th>信用负债</th><th>消费说明</th><th>消费日期</th><th>待还金额</th><th>状态</th><th>操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}

var _creditRepayTarget={txIds:[],liabilityId:'',amount:0};
function openCreditRepay(id,mode){
  var txs=mode==='liability'?pendingCreditTxs(id):(function(){var t=F.state.db.transactions.find(function(x){return x.id===id});return t&&(t.creditStatus==='pending'||t.creditStatus==='partial')?[t]:[]})();
  if(!txs.length){alert('没有可还款的待还挂账');return}
  var lid=txs[0].creditLiabilityId;
  var l=F.state.db.liabilities.find(function(x){return x.id===lid});
  if(!l){alert('对应信用负债已被删除，无法还款');return}
  var accs=F.state.db.accounts.filter(function(a){return a.status==='active'});
  if(!accs.length){alert('请先在「账户」页添加扣款账户，例如银行卡或支付宝余额。');return}
  var amount=round(txs.reduce(function(s,t){return s+creditOutstanding(t)},0));
  if(amount>num(l.remaining)+0.005){alert('该负债当前剩余欠款为 '+money(l.remaining)+'，小于待还挂账 '+money(amount)+'。请先检查是否已手动登记过还款。');return}
  _creditRepayTarget={txIds:txs.map(function(t){return t.id}),liabilityId:lid,amount:amount};
  $('crLiability').value=l.name;
  $('crDate').value=todayLocal();
  $('crAmount').value=amount.toFixed(2);
  $('crAmount').max=amount.toFixed(2);
  $('crAccount').innerHTML=accs.map(function(a){return '<option value="'+esc(a.id)+'">'+esc(a.name)+'（余额 '+money(F.ledger.accountBalance(a.id))+'）</option>'}).join('');
  $('crSummary').textContent='共 '+txs.length+' 笔待还挂账，合计 '+money(amount)+'。可直接全额还款，也可修改金额做部分还款；还款只扣减所选账户和负债余额，不会重复计入消费支出。';
  $('creditRepayModal').classList.remove('hidden');
}
function closeCreditRepay(){
  $('creditRepayModal').classList.add('hidden');
  _creditRepayTarget={txIds:[],liabilityId:'',amount:0};
}
function confirmCreditRepay(){
  var target=_creditRepayTarget;
  if(!target.txIds.length)return;
  if(!validDay($('crDate').value||todayLocal())||target.txIds.some(id=>!F.models.Store.findTx(id)||F.models.Store.findTx(id).date>($('crDate').value||todayLocal())||F.models.Store.findTx(id).creditLiabilityId!==target.liabilityId))return alert('请核对挂账记录与还款日期');
  var l=F.state.db.liabilities.find(function(x){return x.id===target.liabilityId});
  var accId=$('crAccount').value;
  var date=$('crDate').value||todayLocal();
  var amount=round(num($('crAmount').value,0));
  if(!l){alert('信用负债不存在');return}
  if(!accId){alert('请选择扣款账户');return}
  if(!(amount>0)){alert('还款金额无效');return}
  var totalOutstanding=round(target.txIds.reduce(function(s,id){var t=F.state.db.transactions.find(function(x){return x.id===id});return s+(t?creditOutstanding(t):0)},0));
  if(amount>totalOutstanding+0.005){alert('还款金额不能超过待还挂账合计 '+money(totalOutstanding));return}
  if(amount>num(l.remaining)+0.005){alert('还款金额不能超过负债剩余欠款');return}
  var repayId=uid(),deductTxId=uid();
  F.models.Store.addTx({id:deductTxId,date:date,time:F.utils.postingTime(date),type:'转账',category:F.models.TRANSFER_CATEGORY,
    item:'信用还款：'+l.name,merchant:l.creditor||'信用还款',amount:amount,qty:1,payment:'其他',necessity:'必要',
    accountId:accId,toAccountId:'',creditRepayTx:true,creditLiabilityId:l.id,creditRepaymentId:repayId,creditRepay:true});
  l.remaining=round(Math.max(0,num(l.remaining)-amount));
  var remaining=amount,allocations=[];
  target.txIds.forEach(function(tid){
    if(remaining<=0.005)return;
    var t=F.state.db.transactions.find(function(x){return x.id===tid});
    if(!t)return;
    var outstanding=creditOutstanding(t);
    var alloc=round(Math.min(outstanding,remaining));
    if(alloc<=0.005)return;
    t.creditRepaidAmount=round(num(t.creditRepaidAmount,0)+alloc);
    if(!Array.isArray(t.creditRepaymentIds))t.creditRepaymentIds=[];
    if(t.creditRepaymentIds.indexOf(repayId)<0)t.creditRepaymentIds.push(repayId);
    if(creditOutstanding(t)<=0.005){t.creditStatus='repaid';t.creditRepaymentId=repayId;t.creditRepaidDate=date}
    else{t.creditStatus='partial';t.creditRepaymentId=repayId}
    allocations.push({txId:tid,amount:alloc});
    remaining=round(remaining-alloc);
  });
  F.models.Store.addRepayment({id:repayId,liabilityId:l.id,date:date,amount:amount,principal:amount,interest:0,
    actualDeducted:amount,accountId:accId,countPeriod:false,asExpense:false,txId:deductTxId,
    note:amount>=totalOutstanding-0.005?'信用挂账一键还款':'信用挂账部分还款',
    creditRepay:true,creditTxIds:allocations.map(function(a){return a.txId}),creditAllocations:allocations});
  closeCreditRepay();F.database.save();
  showToast('已确认还款 '+money(amount)+'，账户和负债余额已更新。','success');
}

F.credit = Object.freeze({
  closeCreditRepay,
  confirmCreditRepay,
  creditBillSummaryData,
  creditLiabilityOptions,
  creditOutstanding,
  creditStatusTag,
  nextCreditDueDate,
  openCreditRepay,
  pendingCreditTxs,
  renderCreditBills
});
})(window.FinanceOS);

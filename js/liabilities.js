(function (F) {
'use strict';
const { $, esc, money, num, round, showToast, todayLocal, uid, validDay } = F.utils;

function addRepay(){
 const l=F.models.Store.findLiability($('rLiability').value),old=F.state.editingRepayId?F.state.db.repayments.find(r=>r.id===F.state.editingRepayId):null;
 if(!l)return alert('请选择负债项目');
 if(F.state.editingRepayId&&(!old||old.creditRepay))return alert('无法修改这笔还款');
 let from=old&&F.models.Store.findLiability(old.liabilityId);
 if(old&&!from)return alert('原负债不存在');
 if(F.credit.pendingCreditTxs(l.id).length)return alert('此项目有未结清的信用挂账，请使用信用账单里的还款按钮。');
 const date=$('rDate').value||todayLocal(),acc=$('rAccount').value;
 if(!validDay(date)||l.startDate&&date<l.startDate)return alert('还款日期不能早于借款日或晚于今天');
 if(!F.state.db.accounts.some(a=>a.id===acc))return alert('请选择付款账户');
 const amount=round($('rAmount').value),pstr=$('rPrincipal').value,principal=pstr===''?amount:round(pstr);
 if(!(amount>0)||principal<0||principal>amount)return alert('还款金额应大于零，本金不得超过还款金额');
 const interest=round(amount-principal),asExpense=$('rAsExpense').checked,countPeriod=$('rCountPeriod').checked;
 let available=round(l.remaining+(l===from?old.principal:0));
 if(principal>available)return alert('偿还本金不能超过剩余欠款 '+money(available));
 let before=Math.max(0,num(l.paidPeriods)-(l===from?repayPeriodsOf(old):0));
 let periods=countPeriod?Math.max(1,Math.floor(num($('rPeriods').value,1))):0;
 if(l.totalPeriods>0){
 if(principal===available&&available>0&&countPeriod)periods=Math.max(0,l.totalPeriods-before);
 if(before+periods>l.totalPeriods)return alert('计入期数不能超过剩余期数')
 }
 if(old){
 from.remaining=round(from.remaining+old.principal);
 from.paidPeriods=Math.max(0,num(from.paidPeriods)-repayPeriodsOf(old));
 if(old.txId)F.state.db.transactions=F.state.db.transactions.filter(t=>t.id!==old.txId)
 }
 l.remaining=round(available-principal);l.paidPeriods=before+periods;
 let exp=asExpense?amount:interest;
 const tx=F.models.Store.addTx({date,type:exp?'支出':'转账',category:'金融支出',item:'还款：'+l.name,merchant:l.creditor||'',amount:exp||amount,accountId:acc,qty:1,payment:'其他',necessity:'必要'});
 let data={liabilityId:l.id,date,amount,principal,interest,actualDeducted:amount,accountId:acc,countPeriod:periods>0,periods,asExpense,txId:tx.id,note:$('rNote').value.trim()};
 if(old)Object.assign(old,data);else F.models.Store.addRepayment(data);
 resetRepayForm();F.database.save();showToast('还款已登记，账户扣款 '+money(amount))
}

function debtSummary(){
 const all=F.ledger.openDebts(),chosen=F.ledger.selectedMonth(),credit=F.credit.creditBillSummaryData();
 $('liabTotal').textContent=money(F.ledger.totalDebt());
 $('liabCount').textContent=all.length+' 项未结清';
 $('liabCredit').textContent=money(credit.total);
 $('dueCaption').textContent=chosen+' 应还未还';
 $('dueMonthTitle').textContent=chosen+' 还款日历';
 const rows=all.map(l=>{
 const n=Math.max(0,num(l.totalPeriods)-num(l.paidPeriods));
 let terms=n?'剩 '+n+' 期':'未分期或期数未知';
 let pay=num(l.monthlyPayment);
 return '<tr><td>'+esc(l.name)+'<div class="mini">'+esc(l.type||'其他')+(l.creditor?' · '+esc(l.creditor):'')+'</div></td><td>'+terms+'</td><td class="num">'+(pay?money(pay):'—')+'</td><td class="num red"><strong>'+money(l.remaining)+'</strong></td><td><button data-act="editLiability" data-id="'+esc(l.id)+'">核对</button></td></tr>'
 }).join('');
 $('liabAllRows').innerHTML=rows?'<div style="overflow:auto"><table><thead><tr><th>负债项目</th><th>分期进度</th><th style="text-align:right">每期还款</th><th style="text-align:right">全部未还</th><th></th></tr></thead><tbody>'+rows+'</tbody><tfoot><tr><td colspan="3">合计 · '+all.length+' 项</td><td class="num red"><strong>'+money(F.ledger.totalDebt())+'</strong></td><td></td></tr></tfoot></table></div>':'<div class="empty">暂无未结清负债</div>';
 const check=F.state.db.liabilities.filter(l=>num(l.monthlyPayment)>0&&num(l.totalPeriods)-num(l.paidPeriods)>1&&num(l.remaining)<=num(l.monthlyPayment)&&!l.borrowTxId);
 $('termNotice').hidden=!check.length;
 $('termNotice').textContent=check.length?'请核对「'+check.map(l=>l.name).join('、')+'」的剩余欠款。这些项目尚有多期，登记的余额却不超过一期还款额。请按实际账单确认，系统未自动改动。':''
}
function installmentFill(){
 let total=num($('lTotal').value),paid=num($('lPaid').value),pay=round($('lMonthly').value),rate=num($('lRate').value);
 if(!(pay>0&&Number.isInteger(total)&&total>0&&Number.isInteger(paid)&&paid>=0&&paid<=total))return alert('请填写每期还款额、总期数与已还期数。');
 if(rate!==0||!['等额本息','等额本金','其他'].includes($('lMethod').value))return alert('仅适用于免息且每期本金相同的分期。请按账单填写全部未还本金。');
 if(F.state.editingLid&&(F.models.Store.findLiability(F.state.editingLid)?.borrowTxId||F.state.db.transactions.some(t=>t.creditLiabilityId===F.state.editingLid)))return alert('该项目有关联借款或挂账，请按实际账单核对，不要重复计算。');
 const principal=round(pay*total),balance=round(pay*(total-paid));
 if(!confirm('仅用于无利息、无手续费且每期相同的分期。按 '+(total-paid)+' 期 × '+money(pay)+' 填入剩余欠款 '+money(balance)+'，并将原始本金填为 '+money(principal)+'。保存后才会生效。'))return;
 $('lPrincipal').value=principal.toFixed(2);$('lRemaining').value=balance.toFixed(2);F.state.monthlyTouched=true;
 $('termHint').textContent='已填入 '+(total-paid)+' 期未还本金，共 '+money(balance)+'。请核对后保存。'
}

function dueList(){
  var m=F.ledger.selectedMonth(),y=num(m.slice(0,4)),mo=num(m.slice(5,7)),dim=new Date(y,mo,0).getDate(),today=todayLocal(),out=[];
  F.credit.pendingCreditTxs().forEach(function(t){
    var due=t.creditDueDate||t.date||today;
    var inMonth=String(due).slice(0,7)===m;
    var overdue=due<today;
    if(!inMonth&&!overdue)return;
    var l=F.state.db.liabilities.find(function(x){return x.id===t.creditLiabilityId});
    out.push({day:inMonth?num(String(due).slice(8,10),0):0,label:due+(overdue?' · 逾期':''),
      name:(l?l.name:'信用负债')+' · '+(t.item||t.merchant||'挂账'),
      pay:F.credit.creditOutstanding(t),creditor:l?l.creditor:'',paid:false,overdue:overdue,
      creditTxId:t.id,creditLiabilityId:t.creditLiabilityId});
  });
  F.state.db.liabilities.forEach(function(l){
    if(num(l.remaining)<=0)return;
    if(l.startDate&&l.startDate.slice(0,7)>m||l.endDate&&l.endDate.slice(0,7)<m)return;
    if(F.credit.pendingCreditTxs(l.id).length)return;
    var d=num(l.dueDay,0);
    var day=d>0?Math.min(Math.max(d,1),dim):99;
    var paidInMonth=round(F.state.db.repayments.filter(r=>r.liabilityId===l.id&&r.date.slice(0,7)===m).reduce((s,r)=>s+r.amount,0));
    var plan=num(l.monthlyPayment);
    var paid=plan>0?paidInMonth>=plan:paidInMonth>0;
    var still=round(Math.max(0,plan-paidInMonth));
    if(!num(l.annualRate))still=Math.min(still,num(l.remaining));
    out.push({day:day,label:d>0?(mo+'月'+day+'日'):'未设日期',name:l.name,pay:still,creditor:l.creditor,paid:paid});
  });
  return out.sort(function(a,b){return a.day-b.day});
}
function debtForecastData(months){
  var m=F.ledger.selectedMonth();
  var base=new Date(num(m.slice(0,4)),num(m.slice(5,7))-1,1);
  var out=[];
  var state=F.state.db.liabilities.filter(function(l){return num(l.remaining)>0}).map(function(l){
    return {remaining:num(l.remaining),pay:num(l.monthlyPayment),skipFirstMonth:F.ledger.hasRepay(l.id,m)};
  });
  for(var i=0;i<months;i++){
    var d=new Date(base.getFullYear(),base.getMonth()+i,1);
    var total=0;
    state.forEach(function(s){
      if(s.remaining<=0)return;
      if(i===0&&s.skipFirstMonth)return;
      var pay=s.pay>0?Math.min(s.pay,s.remaining):0;
      total+=pay;s.remaining-=pay;
    });
    out.push({label:d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'),total:round(total)});
  }
  return out;
}


function jumpToLiabType(type){
  F.state.liabTypeFilter=type||'';
  F.app.switchTab('liabilities');
  setTimeout(function(){var el=$('liabilityTable');if(el)el.scrollIntoView({behavior:'smooth',block:'start'})},320);
}
function clearLiabFilter(){F.state.liabTypeFilter='';renderLiabilities();}

/* ---------- 还款计划表 ---------- */
function amortizeSchedule(principal,annualRate,periods,method){
  principal=num(principal,0);annualRate=num(annualRate,0);periods=Math.floor(num(periods,0));
  if(principal<=0||periods<=0)return [];
  var r=annualRate/100/12,remain=principal,rows=[];
  if(method==='等额本息'){
    var A=r>0?principal*r*Math.pow(1+r,periods)/(Math.pow(1+r,periods)-1):(principal/periods);
    for(var i=1;i<=periods;i++){
      var interest=remain*r;
      var prin=A-interest;
      if(i===periods){prin=remain;interest=Math.max(0,A-prin)}
      remain=Math.max(0,remain-prin);
      rows.push({period:i,total:round(A),principal:round(prin),interest:round(interest),remaining:round(remain)});
    }
  }else if(method==='等额本金'){
    var prinBase=principal/periods;
    for(var j=1;j<=periods;j++){
      var int2=remain*r;
      var pp=j===periods?remain:prinBase;
      remain=Math.max(0,remain-pp);
      rows.push({period:j,total:round(pp+int2),principal:round(pp),interest:round(int2),remaining:round(remain)});
    }
  }else if(method==='先息后本'){
    for(var k=1;k<=periods;k++){
      var int3=remain*r;
      var pp3=k===periods?remain:0;
      var rem3=k===periods?0:remain;
      rows.push({period:k,total:round(int3+pp3),principal:round(pp3),interest:round(int3),remaining:round(rem3)});
      remain=rem3;
    }
  }else if(method==='一次性还'){
    var int4=principal*r*periods;
    rows.push({period:1,total:round(principal+int4),principal:round(principal),interest:round(int4),remaining:0});
  }else{
    return [];
  }
  return rows;
}
var _planSelSig='';
function refreshPlanSelect(){
  var sel=$('planLiability');if(!sel)return;
  var sig=F.state.db.liabilities.map(function(l){return l.id+':'+l.name}).join('|');
  if(sig!==_planSelSig){
    _planSelSig=sig;
    var cur=sel.value;
    sel.innerHTML=F.state.db.liabilities.length?F.state.db.liabilities.map(function(l){
      return '<option value="'+esc(l.id)+'">'+esc(l.name)+'（本金 '+money(l.principal)+'）</option>';
    }).join(''):'<option value="">请先登记负债</option>';
    var ok=false;for(var i=0;i<sel.options.length;i++){if(sel.options[i].value===cur){ok=true;break}}
    if(ok)sel.value=cur;else if(F.state.db.liabilities.length)sel.value=F.state.db.liabilities[0].id;
  }
}
function renderSchedule(){
  var sel=$('planLiability'),box=$('scheduleTable');
  if(!sel||!box)return;
  var l=F.state.db.liabilities.find(function(x){return x.id===sel.value});
  if(!l){box.innerHTML='<div class="empty">请先登记负债</div>';return}
  var rows=amortizeSchedule(l.principal,l.annualRate,l.totalPeriods,l.repayMethod);
  if(!rows.length){
    box.innerHTML='<div class="empty">该负债「'+esc(l.name)+'」的还款方式为「'+esc(l.repayMethod)+'」，或「本金 / 总期数」未填，无法生成计划表（最低还款 / 其他 暂不支持）。</div>';
    return;
  }
  var paid=num(l.paidPeriods,0);
  var html='<div style="overflow:auto"><table><thead><tr><th>期数</th><th>应还金额</th><th>本金</th><th>利息</th><th>剩余本金</th><th>状态</th><th>操作</th></tr></thead><tbody>';
  rows.forEach(function(r){
    var isPaid=r.period<=paid;
    var status=isPaid?'<span class="tag ok">已还</span>':'<span class="tag">未还</span>';
    var action=isPaid?'<span class="mini">—</span>':'<button data-act="fillSchedule" data-id="'+esc(l.id)+'" data-period="'+r.period+'" data-total="'+r.total+'" data-prin="'+r.principal+'">还这期</button>';
    html+='<tr'+(isPaid?' style="opacity:.55"':'')+'><td>'+r.period+'</td><td class="num">'+money(r.total)+'</td><td class="num">'+money(r.principal)+'</td><td class="num">'+money(r.interest)+'</td><td class="num">'+money(r.remaining)+'</td><td>'+status+'</td><td>'+action+'</td></tr>';
  });
  html+='</tbody></table></div>';
  html+='<div class="mini" style="margin-top:8px">计划基于「本金 '+money(l.principal)+'、年利率 '+(num(l.annualRate)).toFixed(2)+'%、总期数 '+l.totalPeriods+'、'+esc(l.repayMethod)+'」生成。点「还这期」会按该期本金+利息自动填入上方登记还款表单。</div>';
  box.innerHTML=html;
}
function fillRepayFromSchedule(lid,period,total,prin){
  var l=F.state.db.liabilities.find(function(x){return x.id===lid});
  if(!l){alert('负债不存在');return}
  $('rLiability').value=lid;
  $('rDate').value=todayLocal();
  $('rAmount').value=num(total).toFixed(2);
  $('rPrincipal').value=num(prin).toFixed(2);
  refreshInterest();
  $('rNote').value='还款第'+period+'期';
  $('rCountPeriod').checked=true;$('rPeriods').value='1';syncRepayPeriodWrap();
  syncRepayHint();
  var el=$('repayPanel');if(el)el.scrollIntoView({behavior:'smooth',block:'start'});
  showToast('已按第 '+period+' 期填入（本金 '+money(prin)+'，利息 '+money(num(total)-num(prin))+'）','success');
}

function renderLiabilities(){
  var debt=F.ledger.totalDebt(),due=dueList();
  var dueTotal=due.filter(function(d){return !d.paid&&d.day!==0&&d.pay>0}).reduce(function(s,d){return s+d.pay},0);
  debtSummary();
  $('liabDue').textContent=money(dueTotal);
  F.credit.renderCreditBills();

  var byType={};F.state.db.liabilities.forEach(function(l){var t=l.type||'其他';byType[t]=(byType[t]||0)+num(l.remaining)});
  var entries=Object.keys(byType).map(function(k){return [k,byType[k]]}).filter(function(e){return e[1]>0}).sort(function(a,b){return b[1]-a[1]});
  F.charts.drawDonut('debtPie','debtLegend',entries,'暂无负债数据');

  $('repayCalendar').innerHTML=due.length?'<div class="calendar">'+due.map(function(d){
    var action=d.creditTxId?'<button data-act="repayCreditTx" data-id="'+esc(d.creditTxId)+'" style="margin-top:7px;padding:4px 9px">确认还款</button>':'';
    return '<div class="cal-item'+(d.paid?' paid':(d.overdue?' bad':''))+'"><div class="mini">'+esc(d.label)+'</div><div style="font-weight:700">'+esc(d.name)+'</div><div class="'+(d.paid?'green':'red')+'">'+(d.paid?'已还':(d.pay?money(d.pay):'未设每期'))+'</div>'+action+'</div>';
  }).join('')+'</div>':'<div class="empty">本月没有需要还款的项目</div>';

  var rows=debtForecastData(12);
  var unset=F.state.db.liabilities.filter(function(l){return num(l.remaining)>0&&num(l.monthlyPayment)<=0});
  var max=Math.max.apply(null,[1].concat(rows.map(function(r){return r.total})));
  var fh='<div style="overflow:auto"><table><thead><tr><th>月份</th><th>预计还款</th><th style="width:140px">占比</th></tr></thead><tbody>';
  rows.forEach(function(r){fh+='<tr><td>'+r.label+'</td><td class="num">'+money(r.total)+'</td><td><div class="track" style="min-width:90px"><div class="fill red" style="width:'+(100*r.total/max)+'%"></div></div></td></tr>'});
  fh+='</tbody></table></div>';
  if(unset.length)fh+='<div class="notice" style="margin-top:10px">⚠️ 有 '+unset.length+' 项负债未设置「每期还款额」，预测中按 0 计算：'+unset.map(function(l){return esc(l.name)}).join('、')+'</div>';
  $('debtForecast').innerHTML=fh;

  var liabList=F.state.liabTypeFilter?F.state.db.liabilities.filter(function(l){return (l.type||'其他')===F.state.liabTypeFilter}):F.state.db.liabilities;
  var liabHint=F.state.liabTypeFilter?'<div class="notice" style="margin-bottom:10px">当前只看「'+esc(F.state.liabTypeFilter)+'」类负债 <button data-act="clearLiabFilter" style="padding:2px 8px;margin-left:8px">清除筛选 ✕</button></div>':'';
  if(!F.state.db.liabilities.length){$('liabilityTable').innerHTML='<div class="empty">还没有登记负债</div>'}
  else if(!liabList.length){$('liabilityTable').innerHTML=liabHint+'<div class="empty">没有「'+esc(F.state.liabTypeFilter)+'」类型的负债</div>'}
  else{
    var tRows=liabList.map(function(l){
      var total=num(l.totalPeriods),paid=num(l.paidPeriods);
      var pct=total>0?Math.min(100,100*paid/total):0;
      var prog=total>0?('<div class="progress"><i style="width:'+pct+'%"></i></div><div class="mini">'+paid+' / '+total+' 期</div>'):'<span class="mini">—</span>';
      return '<tr><td>'+esc(l.name)+(l.note?'<div class="mini">'+esc(l.note)+'</div>':'')+'</td>'+
        '<td><span class="tag">'+esc(l.type)+'</span></td>'+
        '<td>'+esc(l.creditor||'—')+'</td>'+
        '<td class="num red">'+money(l.remaining)+'</td>'+
        '<td class="num">'+money(l.principal)+'</td>'+
        '<td class="num">'+(num(l.annualRate)?num(l.annualRate).toFixed(2)+'%':'—')+'</td>'+
        '<td>'+esc(l.repayMethod)+'</td>'+
        '<td class="num">'+(num(l.monthlyPayment)?money(l.monthlyPayment):'—')+'</td>'+
        '<td>'+prog+'</td>'+
        '<td>'+(l.billDay?('账单'+esc(l.billDay)+'日 / '):'')+(l.dueDay?('还款'+esc(l.dueDay)+'日'):'—')+'</td>'+
        '<td style="white-space:nowrap"><button data-act="editLiability" data-id="'+esc(l.id)+'">编辑</button> <button class="danger" data-act="delLiability" data-id="'+esc(l.id)+'">删除</button></td></tr>';
    }).join('');
    $('liabilityTable').innerHTML=liabHint+'<div style="overflow:auto"><table><thead><tr><th>名称</th><th>类型</th><th>债权人</th><th>剩余欠款</th><th>本金</th><th>年利率</th><th>还款方式</th><th>每期还款</th><th>进度</th><th>还款日</th><th>操作</th></tr></thead><tbody>'+tRows+'</tbody></table></div>';
  }

  var allRp=F.ledger.sortedRepaysDesc(),rp=allRp.slice(0,200);
  if(!rp.length){$('repayTable').innerHTML='<div class="empty">暂无还款记录</div>'}
  else{
    var repayNames=F.ledger.accountNameMap();
    var rRows=rp.map(function(r){
      var l=F.state.db.liabilities.find(function(x){return x.id===r.liabilityId});
      var payTx=r.txId?F.state.db.transactions.find(function(x){return x.id===r.txId}):null;
      var payAcc=payTx?repayNames[payTx.accountId]||'—':'—';
      var repayType=r.creditRepay?'信用还款':(r.asExpense?'全额':'仅利息');
      var repayAction=r.creditRepay?'<span class="mini">一键还款</span>':'<button data-act="editRepay" data-id="'+esc(r.id)+'">编辑</button>';
      return '<tr><td>'+esc(r.date)+'</td><td>'+esc(l?l.name:'（已删除负债）')+'</td><td class="num">'+money(r.amount)+'</td><td>'+esc(payAcc)+'</td><td class="num">'+money(r.principal)+'</td><td class="num">'+money(r.interest)+'</td><td>'+(r.countPeriod?(num(r.periods||1)+'期'):'否')+'</td><td>'+repayType+'</td><td>'+esc(r.note||'')+'</td><td style="white-space:nowrap">'+repayAction+' <button class="danger" data-act="delRepay" data-id="'+esc(r.id)+'">撤销</button></td></tr>';
    }).join('');
    var tip=allRp.length>200?'<div class="mini" style="margin-top:8px">共 '+allRp.length+' 条，仅显示最近 200 条</div>':'';
    $('repayTable').innerHTML='<div style="overflow:auto"><table><thead><tr><th>日期</th><th>负债</th><th>金额</th><th>扣款账户</th><th>本金</th><th>利息</th><th>计期</th><th>类型</th><th>备注</th><th>操作</th></tr></thead><tbody>'+rRows+'</tbody></table></div>'+tip;
  }
  refreshLiabilitySelect();
  refreshPlanSelect();
  renderSchedule();
}

function refreshLiabilitySelect(){
  var sel=$('rLiability');if(!sel)return;
  var sig=F.state.db.liabilities.map(function(l){return l.id+':'+l.name+':'+l.remaining}).join('|');
  if(sig!==F.state._liabSelSig){
    F.state._liabSelSig=sig;
    var cur=sel.value;
    sel.innerHTML=F.state.db.liabilities.length?F.state.db.liabilities.map(function(l){
      return '<option value="'+esc(l.id)+'">'+esc(l.name)+'（剩余 '+money(l.remaining)+'）</option>';
    }).join(''):'<option value="">请先登记负债</option>';
    var ok=false;for(var i=0;i<sel.options.length;i++){if(sel.options[i].value===cur){ok=true;break}}
    if(ok)sel.value=cur;
  }
  syncRepayHint();
}
function syncRepayHint(){
  var l=F.state.db.liabilities.find(function(x){return x.id===$('rLiability').value});
  var hintEl=$('rHint');
  if(l){
    if(!F.state.editingRepayId)$('rAsExpense').checked=(l.repayAsExpense!==false);
    if(hintEl)hintEl.textContent=l.repayAsExpense!==false?'账户扣除全部还款，本息都计入支出':'账户扣除全部还款，只有利息计入支出';
  }else if(hintEl)hintEl.textContent='';
  syncRepayPeriodWrap();
}
function syncRepayPeriodWrap(){
  var wrap=$('rPeriodsWrap');if(!wrap)return;
  var cb=$('rCountPeriod');
  wrap.style.display=cb&&cb.checked?'':'none';
}
function suggestRepayPeriods(){
  var l=F.state.db.liabilities.find(function(x){return x.id===$('rLiability').value});
  if(!l)return;
  var amount=num($('rAmount').value,0);
  var monthly=num(l.monthlyPayment,0);
  if(!(monthly>0.005&&amount>0))return;
  var est=Math.max(1,Math.round(amount/monthly));
  var total=num(l.totalPeriods,0),paid=num(l.paidPeriods,0);
  if(total>0)est=Math.min(est,Math.max(1,total-paid));
  $('rPeriods').value=est;
}
function repayPeriodsOf(r){
  return num(r.periods)>0?num(r.periods):(r.countPeriod?1:0);
}
function repayAll(){
  var lid=$('rLiability').value;
  var l=F.state.db.liabilities.find(function(x){return x.id===lid});
  if(!l){alert('请先选择负债项目');return}
  var rem=num(l.remaining);
  if(rem<=0.005){alert('该负债已还清，无需再还');return}
  $('rAmount').value=rem.toFixed(2);
  $('rPrincipal').value=rem.toFixed(2);
  $('rCountPeriod').checked=true;syncRepayPeriodWrap();
  var total=num(l.totalPeriods,0),paid=num(l.paidPeriods,0);
  $('rPeriods').value=total>0?Math.max(1,total-paid):1;
  refreshInterest();
  $('rDate').value=todayLocal();
  showToast('已按剩余欠款 '+money(rem)+' 填入（利息默认 0，可按需调整），直接点「确认还款」即可还清。','success');
}


function delLiability(id){
  var l=F.state.db.liabilities.find(function(x){return x.id===id});if(!l)return;
  var linked=F.state.db.transactions.filter(function(t){return t.creditLiabilityId===id});
  if(linked.length){alert('该负债已有 '+linked.length+' 笔信用挂账交易，请先删除或撤销对应挂账/还款后再删除负债。');return}
  if(F.state.db.repayments.some(r=>r.liabilityId===id))return alert('请先在还款记录中撤销所有关联还款，再删除该负债。');
  var hasBorrowTx=l.borrowTxId&&F.state.db.transactions.some(function(t){return t.id===l.borrowTxId});
  if(!confirm('确定删除负债「'+l.name+'」？请核对关联记录'+(hasBorrowTx?'，关联的借款入账交易也会一并删除':'')+'。'))return;
  if(l.borrowTxId)F.state.db.transactions=F.state.db.transactions.filter(function(t){return t.id!==l.borrowTxId});
  F.state.db.liabilities=F.state.db.liabilities.filter(function(x){return x.id!==id});
  F.state.db.repayments=F.state.db.repayments.filter(function(r){return r.liabilityId!==id});
  if(F.state.editingLid===id)resetLiabilityForm();
  F.database.save();
}
function delRepay(id){
  var r=F.state.db.repayments.find(function(x){return x.id===id});if(!r)return;
  if(!confirm('撤销这笔还款？欠款余额会恢复，自动生成的账户扣款交易也会删除。'))return;
  var l=F.state.db.liabilities.find(function(x){return x.id===r.liabilityId});
  if(l){
    l.remaining=round(num(l.remaining)+num(r.principal));
    var rp=repayPeriodsOf(r);
    if(rp>0)l.paidPeriods=Math.max(0,num(l.paidPeriods)-rp);
  }
  if(r.txId)F.state.db.transactions=F.state.db.transactions.filter(function(t){return t.id!==r.txId});
  if(F.state.editingRepayId===id)resetRepayForm();
  if(r.creditRepay){
    var allocs=Array.isArray(r.creditAllocations)&&r.creditAllocations.length?r.creditAllocations:(r.creditTxIds||[]).map(function(tid){return {txId:tid,amount:r.amount}});
    allocs.forEach(function(a){
      var t=F.state.db.transactions.find(function(x){return x.id===a.txId});
      if(!t)return;
      t.creditRepaidAmount=round(Math.max(0,num(t.creditRepaidAmount,0)-num(a.amount,0)));
      if(Array.isArray(t.creditRepaymentIds))t.creditRepaymentIds=t.creditRepaymentIds.filter(function(x){return x!==id});
      if(F.credit.creditOutstanding(t)<=0.005){t.creditStatus='repaid'}
      else if(num(t.creditRepaidAmount)>0.005){t.creditStatus='partial';t.creditRepaidDate='';t.creditRepaymentId=t.creditRepaymentIds?.at(-1)||''}
      else{t.creditStatus='pending';t.creditRepaymentId='';t.creditRepaidDate=''}
    });
  }
  F.state.db.repayments=F.state.db.repayments.filter(function(x){return x.id!==id});
  F.database.save();
}

/* ---------- 负债表单与还款 ---------- */
function calcMonthly(){
  var p=num($('lPrincipal').value,0);
  var t=num($('lTotal').value,0);
  var rate=num($('lRate').value,0)/100/12;
  if(!(p>0&&t>0))return;
  var m;
  if(rate>0&&$('lMethod').value==='等额本息'){m=p*rate*Math.pow(1+rate,t)/(Math.pow(1+rate,t)-1)}
  else if(rate>0&&$('lMethod').value==='等额本金'){m=p/t+p*rate}
  else{m=p/t}
  $('lMonthly').value=m.toFixed(2);
}
function calcPeriodsFromMonthly(){
  var p=num($('lPrincipal').value,0);
  var m=num($('lMonthly').value,0);
  var rate=num($('lRate').value,0)/100/12;
  var method=$('lMethod').value;
  if(num($('lTotal').value)>0)return;
  if(p>0&&m>0){
    var t=0;
    if(method==='等额本息'&&rate>0){
      var val=1-(p*rate/m);
      if(val>0)t=-Math.log(val)/Math.log(1+rate);
    }else t=p/m;
    if(t>0&&isFinite(t))$('lTotal').value=Math.ceil(t);
  }
}
function resetLiabilityForm(){
  $('termHint').textContent='免息等额分期可按剩余期数填入。有利息的分期请按账单填写未还本金。';
  F.state.editingLid=null;F.state.monthlyTouched=false;
  ['lName','lCreditor','lPrincipal','lRemaining','lRate','lBillDay','lDueDay','lTotal','lPaid','lMonthly','lStart','lEnd','lNote'].forEach(function(id){$(id).value=''});
  $('lType').value='信用卡';$('lMethod').value='等额本息';$('lAsExpense').value='是';
  $('saveLiability').textContent='＋ 保存负债';
  $('cancelLiabilityEdit').classList.add('hidden');
}
function editLiability(id){
  var l=F.state.db.liabilities.find(function(x){return x.id===id});if(!l)return;
  F.state.editingLid=id;F.state.monthlyTouched=true;F.app.switchTab('liabilities');
  $('termHint').textContent='请核对全部未还本金。每期还款额只用于月度计划。';
  $('lName').value=l.name;
  var types=[];for(var i=0;i<$('lType').options.length;i++)types.push($('lType').options[i].value);
  $('lType').value=types.indexOf(l.type)>=0?l.type:'其他';
  $('lCreditor').value=l.creditor||'';$('lPrincipal').value=l.principal||'';
  $('lRemaining').value=String(l.remaining??l.principal??0);$('lRate').value=l.annualRate||'';
  var methods=[];for(var j=0;j<$('lMethod').options.length;j++)methods.push($('lMethod').options[j].value);
  $('lMethod').value=methods.indexOf(l.repayMethod)>=0?l.repayMethod:'其他';
  $('lBillDay').value=l.billDay||'';$('lDueDay').value=l.dueDay||'';
  $('lTotal').value=l.totalPeriods||'';$('lPaid').value=l.paidPeriods||'';
  $('lMonthly').value=l.monthlyPayment||'';
  $('lStart').value=l.startDate||'';$('lEnd').value=l.endDate||'';
  $('lAsExpense').value=l.repayAsExpense?'是':'否';$('lNote').value=l.note||'';
  $('saveLiability').textContent='保存修改';
  $('cancelLiabilityEdit').classList.remove('hidden');
  setTimeout(()=>$('lName').scrollIntoView({block:'center',behavior:'smooth'}),90);
}
function saveLiability(){
  var name=$('lName').value.trim();
  if(!name){alert('请填写负债名称');return}
  var principal=num($('lPrincipal').value,0);
  var remainingStr=$('lRemaining').value.trim();
  var remaining=remainingStr===''?principal:num(remainingStr,0);
  if(principal<0||remaining<0){alert('金额不能为负数');return}
  var data={name:name,type:$('lType').value,creditor:$('lCreditor').value.trim(),
    principal:principal,remaining:remaining,annualRate:num($('lRate').value,0),
    repayMethod:$('lMethod').value,
    billDay:$('lBillDay').value?num($('lBillDay').value,0):'',
    dueDay:$('lDueDay').value?num($('lDueDay').value,0):'',
    totalPeriods:num($('lTotal').value,0),paidPeriods:num($('lPaid').value,0),
    monthlyPayment:num($('lMonthly').value,0),startDate:$('lStart').value,endDate:$('lEnd').value,
    repayAsExpense:$('lAsExpense').value==='是',note:$('lNote').value.trim()};
  if(!Number.isInteger(data.totalPeriods)||!Number.isInteger(data.paidPeriods)||data.totalPeriods<0||data.paidPeriods<0)return alert('期数请填写非负整数。');
  if(!remainingStr&&data.paidPeriods>0&&principal>0)return alert('已还过部分期数，请核对全部未还本金。免息等额分期可按剩余期数填入。');
  if(!remainingStr&&!principal&&data.monthlyPayment>0)return alert('请填写全部未还本金。免息等额分期可按剩余期数填入。');
  if(data.startDate&&!validDay(data.startDate))return alert('请核对开始日期，未来负债不能提前入账');
  if(data.totalPeriods&&data.paidPeriods>data.totalPeriods)return alert('已还期数超过总期数');
  if(F.state.editingLid){
    let prev=F.models.Store.findLiability(F.state.editingLid),related=F.state.db.repayments.filter(r=>r.liabilityId===F.state.editingLid),pending=round(F.credit.pendingCreditTxs(F.state.editingLid).reduce((s,t)=>s+F.credit.creditOutstanding(t),0));
    if(!prev||remaining<pending)return alert('剩余欠款不能低于未还挂账');
    if(prev.borrowTxId&&(prev.principal!==principal||prev.startDate!==data.startDate||prev.remaining!==remaining))return alert('此借款已关联入账。请从交易页修改原始借款，在还款区管理欠款。');
    if(data.startDate&&(related.some(r=>r.date<data.startDate)||F.state.db.transactions.some(t=>t.creditLiabilityId===F.state.editingLid&&t.date<data.startDate)))return alert('开始日期晚于关联记录');
  }
  if(F.state.editingLid){var l=F.state.db.liabilities.find(function(x){return x.id===F.state.editingLid});if(l)Object.keys(data).forEach(function(k){l[k]=data[k]})}
  else{data.id=uid();F.models.Store.addLiability(data)}
  var wasEditing=!!F.state.editingLid;resetLiabilityForm();F.database.save();
  showToast(wasEditing?'负债已更新':'负债已保存','success');
}
function refreshInterest(){
  var a=num($('rAmount').value,0),pstr=$('rPrincipal').value,p=pstr===''?a:num(pstr,0);
  if(p<0)p=0;if(p>a)p=a;
  $('rInterest').value=Math.max(0,a-p).toFixed(2);
}
function resetRepayForm(){
  F.state.editingRepayId=null;
  $('rAmount').value='';$('rPrincipal').value='';$('rInterest').value='';$('rNote').value='';
  $('rPeriods').value='1';$('rCountPeriod').checked=true;syncRepayPeriodWrap();
  $('rDate').value=todayLocal();
  $('addRepay').textContent='确认还款';
  $('cancelRepayEdit').classList.add('hidden');
}

function editRepay(id){
  var r=F.state.db.repayments.find(function(x){return x.id===id});if(!r)return;
  if(r.creditRepay){alert('信用挂账还款请通过撤销后重新还款来修改');return}
  F.state.editingRepayId=id;F.app.switchTab('liabilities');
  $('rLiability').value=r.liabilityId;
  $('rDate').value=r.date;$('rAmount').value=r.amount;
  $('rPrincipal').value=r.principal;$('rInterest').value=r.interest;
  F.accounts.refreshAccountSelects();
  var payTx=r.txId?F.state.db.transactions.find(function(x){return x.id===r.txId}):null;
  $('rAccount').value=payTx?payTx.accountId:(r.accountId||'');
  $('rNote').value=r.note||'';
  $('rCountPeriod').checked=r.countPeriod;
  $('rPeriods').value=num(r.periods||1,1);syncRepayPeriodWrap();
  $('rAsExpense').checked=r.asExpense;
  $('addRepay').textContent='保存修改';
  $('cancelRepayEdit').classList.remove('hidden');
}

F.liabilities = Object.freeze({
  addRepay,
  calcMonthly,
  calcPeriodsFromMonthly,
  clearLiabFilter,
  delLiability,
  delRepay,
  dueList,
  editLiability,
  editRepay,
  fillRepayFromSchedule,
  installmentFill,
  jumpToLiabType,
  refreshInterest,
  renderLiabilities,
  renderSchedule,
  repayAll,
  resetLiabilityForm,
  resetRepayForm,
  saveLiability,
  suggestRepayPeriods,
  syncRepayHint,
  syncRepayPeriodWrap
});
})(window.FinanceOS);

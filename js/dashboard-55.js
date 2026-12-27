(function (F) {
'use strict';
const { $, esc, money, moneyByType, num, round } = F.utils;

function renderOverview(ts,ex,expense){$('overviewDueTitle').textContent=F.ledger.selectedMonth()+' 还款日历';
  var m=F.ledger.selectedMonth();
  var mBudgets=F.state.db.budgets.filter(function(b){return b.month===m});
  var cats=F.ledger.netByCategory(ts);
  if(!mBudgets.length){$('budgetOverview').innerHTML='<div class="empty">本月尚未设置预算</div>'}
  else{
    $('budgetOverview').innerHTML=mBudgets.map(function(b){
      var used=F.budget.spent(b,ts);
      var pct=b.amount>0?(used/b.amount*100):0;
      var cls=pct>100?'red':(pct>80?'amber':'green');
      return '<div class="barrow"><span>'+esc(F.categories.path(b))+'</span><div class="track"><div class="fill '+cls+'" style="width:'+Math.max(0,Math.min(100,pct))+'%"></div></div><b class="'+cls+'" style="text-align:right">'+money(used)+' / '+money(b.amount)+'</b></div>';
    }).join('');
  }
  var bm=F.ledger.balanceMap();
  var assetEntries=[];
  F.state.db.accounts.filter(function(a){return a.status==='active'}).forEach(function(a){var bal=bm[a.id]||0;if(bal>0.005)assetEntries.push([a.name,bal])});
  F.state.db.assets.forEach(function(a){if(a.amount>0.005)assetEntries.push([a.name,a.amount])});
  F.state.db.investProducts.forEach(function(p){var h=F.investment.holdingOf(p.id);if(h.marketValue>0.005)assetEntries.push(['投资 · '+p.name,h.marketValue])});
  assetEntries.sort(function(a,b){return b[1]-a[1]});
  F.charts.drawDonut('assetPie','assetLegend',assetEntries,'暂无资产数据');

  var sorted=Object.keys(cats).map(function(k){return [k,cats[k]]}).sort(function(a,b){return b[1]-a[1]});
  F.charts.drawDonut('pie','pieLegend',sorted.filter(e=>e[1]>0),'暂无消费数据');
  var maxCat=Math.max.apply(null,[1].concat(sorted.map(function(e){return Math.abs(e[1])})));
  $('expenseBars').innerHTML=sorted.length?sorted.map(function(e){
    var cls=e[1]<0?' red':'';
    return '<div class="barrow clickable" data-act="jumpCat" data-cat="'+esc(e[0])+'" title="点击查看本月「'+esc(e[0])+'」交易明细"><span>'+esc(e[0])+'</span><div class="track"><div class="fill'+cls+'" style="width:'+(100*Math.abs(e[1])/maxCat)+'%"></div></div><b style="text-align:right">'+money(e[1])+'</b></div>';
  }).join(''):'<div class="empty">暂无本月消费数据</div>';

  if(ts.some(t=>F.categories.scope(t.type)==='expense'&&t.subcategory)){
    $('expenseBars').innerHTML+='<details class="catBreak"><summary>查看二级分类</summary>'+F.categories.breakdown(ts,false,true)+'</details>';
  }
  var accEntries=F.state.db.accounts.filter(function(a){return a.status==='active'}).map(function(a){return [a.name,bm[a.id]||0]}).filter(function(e){return Math.abs(e[1])>0.005});
  accEntries.sort(function(a,b){return b[1]-a[1]});
  var maxAcc=Math.max.apply(null,[1].concat(accEntries.map(function(e){return Math.abs(e[1])})));
  $('accountBars').innerHTML=accEntries.length?accEntries.map(function(e){
    var cls=e[1]<0?' red':'';
    return '<div class="barrow"><span>'+esc(e[0])+'</span><div class="track"><div class="fill'+cls+'" style="width:'+(100*Math.abs(e[1])/maxAcc)+'%"></div></div><b style="text-align:right">'+money(e[1])+'</b></div>';
  }).join(''):'<div class="empty">还没有活跃账户</div>';

  var nec=F.ledger.sum(ex.filter(function(t){return t.necessity==='必要'}));
  var unnec=F.ledger.sum(ex.filter(function(t){return t.necessity==='非必要'}));
  var unknown=F.ledger.sum(ex.filter(function(t){return t.necessity==='待判断'}));
  var necTotal=round(nec+unnec+unknown);
  $('necessity').innerHTML=ex.length?[['必要',nec],['非必要',unnec],['待判断',unknown]].map(function(e){
    return '<div class="barrow clickable" data-act="jumpNeed" data-need="'+esc(e[0])+'" title="点击查看本月「'+esc(e[0])+'」交易明细"><span>'+e[0]+'</span><div class="track"><div class="fill" style="width:'+(necTotal?100*e[1]/necTotal:0)+'%"></div></div><b>'+money(e[1])+'</b></div>';
  }).join(''):'<div class="empty">暂无本月消费数据</div>';

  var names=F.ledger.accountNameMap();
  $('recent').innerHTML=F.charts.table(F.ledger.sortedTxDesc().slice(0,8),[
    [t=>esc(F.models.txStamp(t)),'日期'],['type','类型'],[t=>esc(F.categories.path(t)),'分类'],
    [function(r){return esc(r.item||r.merchant||'—')+F.credit.creditStatusTag(r)},'说明'],
    [function(r){return esc(names[r.accountId]||(r.creditLiabilityId?'信用挂账':'—'))},'账户'],
    [function(r){let pay=F.ledger.repaymentOf(r);return pay?'<span class="cyan">−'+money(pay.amount)+'</span><div class="mini">计支出 '+money(r.type==='支出'?r.amount:0)+'</div>':moneyByType(r)},'金额','num']
  ]);

  var byType={};F.state.db.liabilities.forEach(function(l){var t=l.type||'其他';byType[t]=(byType[t]||0)+num(l.remaining)});
  var entries=Object.keys(byType).map(function(k){return [k,byType[k]]}).filter(function(e){return e[1]>0}).sort(function(a,b){return b[1]-a[1]});
  var maxV=Math.max.apply(null,[1].concat(entries.map(function(e){return e[1]})));
  $('debtSnapshot').innerHTML=entries.length?entries.map(function(e){
    return '<div class="barrow clickable" data-act="jumpLiabType" data-type="'+esc(e[0])+'" title="点击查看「'+esc(e[0])+'」类负债明细"><span>'+esc(e[0])+'</span><div class="track"><div class="fill red" style="width:'+(100*e[1]/maxV)+'%"></div></div><b style="text-align:right">'+money(e[1])+'</b></div>';
  }).join(''):'<div class="empty">暂无负债记录</div>';

  var due=F.liabilities.dueList();
  $('dueThisMonth').innerHTML=due.length?'<div class="calendar">'+due.map(function(d){
    var action=d.creditTxId?'<button data-act="repayCreditTx" data-id="'+esc(d.creditTxId)+'" style="margin-top:7px;padding:4px 9px">确认还款</button>':'';
    return '<div class="cal-item'+(d.paid?' paid':(d.overdue?' bad':''))+'"><div class="mini">'+esc(d.label)+'</div><div style="font-weight:700">'+esc(d.name)+'</div><div class="'+(d.paid?'green':'red')+'">'+(d.paid?'已还':(d.pay?money(d.pay):'未设每期'))+'</div>'+action+'</div>';
  }).join('')+'</div>':'<div class="empty">本月没有还款计划</div>';
}

F.dashboard = Object.freeze({
  renderOverview
});
})(window.FinanceOS);

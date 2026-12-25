(function (F) {
'use strict';
const { $, esc, fmtDateObj, money, num, round, todayLocal } = F.utils;

function networthSeries(gran){
 return periodReport(gran).map(r=>{
 let cutoff=periodEndDate(r.key,gran),end=cutoff>todayLocal()?todayLocal():cutoff;
 let acct=round(Object.values(F.ledger.balancesAt(end)).reduce((a,b)=>a+b,0)),manual=F.ledger.manualAt(end),debt=F.ledger.debtAt(end),invest=F.investment.investValueAt(end),assets=round(acct+manual+invest);
 return {key:r.key,label:r.label,short:r.short,acct,debt,invest,manual,assets,networth:round(assets-debt)}
 })
}
function periodReport(gran){
 const map=new Map(),today=todayLocal();
 function rec(date){
 if(!date||date>today||date<'1900-01-01')return;
 let p=periodOf(date,gran);if(!p)return;
 if(!map.has(p.key))map.set(p.key,{...p,income:0,expense:0,borrow:0,refund:0,repayPrincipal:0,net:0});
 return map.get(p.key)
 }
 for(let t of F.state.db.transactions){
 let r=rec(t.date);if(!r)continue;
 if(t.type==='收入')r.income+=t.amount;
 if(t.type==='支出')r.expense+=t.amount;
 if(t.type==='借款')r.borrow+=t.amount;
 if(t.type==='退款')r.refund+=t.amount
 }
 for(let rp of F.state.db.repayments){
 let r=rec(rp.date);if(r&&!rp.creditRepay&&rp.asExpense)r.repayPrincipal+=rp.principal
 }
 for(let e of F.ledger.accountEvents()){let r=rec(e.date);if(r&&!e.adjust)r.net+=e.d}
 for(let x of [...F.state.db.investDaily,...F.state.db.investValuations,...F.state.db.assets,...(F.state.db.pastAssets||[]),...F.state.db.accounts,...F.state.db.liabilities,...F.state.db.investProducts]){
 rec(x.date||x.opened||x.since||x.startDate||x.openingDate);if(x.until)rec(x.until)
 }
 if(F.state.db.accounts.length||F.state.db.assets.length||F.state.db.liabilities.length||F.state.db.investProducts.length)rec(today);
 for(let r of map.values()){
 for(let k of ['income','expense','borrow','refund','repayPrincipal','net'])r[k]=round(r[k]);
 r.netExpense=round(r.expense-r.refund);r.fee=round(r.netExpense-r.repayPrincipal);r.profit=round(r.income-r.fee)
 }
 return [...map.values()].sort((a,b)=>a.sort-b.sort)
}

function forecast(){
  var m=F.ledger.selectedMonth(),base=new Date(num(m.slice(0,4)),num(m.slice(5,7))-1,1),arr=[];
  for(var i=1;i<=3;i++){
    var d=new Date(base.getFullYear(),base.getMonth()-i,1);
    var key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
    arr.push(F.ledger.monthNetExpense(F.ledger.txOfMonth(key)));
  }
  if(arr.filter(function(x){return x>0}).length<3){$('forecast').innerHTML='<div class="empty">至少需要3个有记录的完整月份，才能生成简单月均预测</div>';return}
  var avg=round(arr.reduce(function(a,b){return a+b},0)/3);
  $('forecast').innerHTML='<div class="value cyan">'+money(avg)+'</div><p class="muted">基于前3个完整月的平均净支出，未来3个月参考值均为 '+money(avg)+'。</p>';
}
function renderAnalysisExtra(){
  var ts=F.ledger.monthTx();
  var byMerchant=Object.create(null);
  ts.forEach(function(t){if(t.type==='支出'&&t.merchant)byMerchant[t.merchant]=(byMerchant[t.merchant]||0)+num(t.amount)});
  var entries=Object.keys(byMerchant).map(function(k){return [k,byMerchant[k]]}).sort(function(a,b){return b[1]-a[1]}).slice(0,10);
  var maxV=Math.max.apply(null,[1].concat(entries.map(function(e){return e[1]})));
  $('merchants').innerHTML=entries.length?entries.map(function(e){
    return '<div class="barrow clickable" data-act="jumpMerchant" data-merchant="'+esc(e[0])+'" title="点击查看本月「'+esc(e[0])+'」交易明细"><span>'+esc(e[0])+'</span><div class="track"><div class="fill" style="width:'+(100*e[1]/maxV)+'%"></div></div><b style="text-align:right">'+money(e[1])+'</b></div>';
  }).join(''):'<div class="empty">暂无数据</div>';

  var byItem=Object.create(null);
  ts.forEach(function(t){if(t.type==='支出'&&t.item)byItem[t.item]=(byItem[t.item]||0)+1});
  var items=Object.keys(byItem).map(function(k){return [k,byItem[k]]}).sort(function(a,b){return b[1]-a[1]}).slice(0,15);
  $('frequency').innerHTML=items.length?'<div style="overflow:auto"><table><thead><tr><th>商品</th><th>次数</th></tr></thead><tbody>'+items.map(function(e){return '<tr><td>'+esc(e[0])+'</td><td class="num">'+e[1]+'</td></tr>'}).join('')+'</tbody></table></div>':'<div class="empty">暂无数据</div>';
}

/* ---------- 期间报表 ---------- */
var reportGran='month';
function periodOf(dateStr,gran){
  var s=String(dateStr||''),y=num(s.slice(0,4)),m=num(s.slice(5,7));
  if(!y)return null;
  if(gran==='quarter'){var q=Math.ceil(m/3);return {key:y+'-Q'+q,label:y+'年 Q'+q+'（'+((q-1)*3+1)+'-'+(q*3)+'月）',short:'Q'+q,sort:y*10+q}}
  if(gran==='year')return {key:String(y),label:y+'年',short:String(y),sort:y};
  return {key:y+'-'+String(m).padStart(2,'0'),label:y+'年'+m+'月',short:m+'月',sort:y*100+m};
}

function periodBudgetMap(gran){
  var m={};
  F.state.db.budgets.forEach(function(b){
    var p=periodOf(b.month+'-01',gran);if(!p)return;
    m[p.key]=(m[p.key]||0)+num(b.amount);
  });
  return m;
}
function yoyKey(key,gran){
  if(gran==='year')return null;
  var y=num(key.slice(0,4));
  if(gran==='quarter')return (y-1)+'-Q'+key.slice(-1);
  return (y-1)+'-'+key.slice(5,7);
}
function periodEndDate(key,gran){
  if(gran==='year')return key+'-12-31';
  var y=num(key.slice(0,4));
  if(gran==='quarter'){var em=num(key.slice(-1))*3;var dim=new Date(y,em,0).getDate();return y+'-'+String(em).padStart(2,'0')+'-'+String(dim).padStart(2,'0')}
  var m=num(key.slice(5,7));var dim2=new Date(y,m,0).getDate();return key+'-'+String(dim2).padStart(2,'0');
}

function pctChange(cur,prev){
  if(!prev)return null;
  return (cur-prev)/Math.abs(prev)*100;
}
function chgCell(cur,prev){
  if(prev==null)return '<span class="muted">—</span>';
  var d=round(cur-prev);
  var p=pctChange(cur,prev);
  var amt=(d>0?'+':'')+money(d);
  var pctStr=p==null?'':'（'+(p>0?'+':'')+p.toFixed(1)+'%）';
  var cls=d>=0?'green':'red';
  return '<span class="'+cls+'">'+amt+pctStr+'</span>';
}
function setReportGran(g){
  reportGran=g;
  document.querySelectorAll('[data-act="reportGran"]').forEach(function(b){b.classList.toggle('primary',b.dataset.id===g)});
  renderReports();
}
function renderReports(){
  var rows=periodReport(reportGran);
  var bmap=periodBudgetMap(reportGran);
  var idx={};rows.forEach(function(r){idx[r.key]=r});
  var totInc=0,totExp=0,totBor=0,totNet=0;
  rows.forEach(function(r){totInc+=r.income;totExp+=r.netExpense;totBor+=r.borrow;totNet+=r.net});
  totInc=round(totInc);totExp=round(totExp);totBor=round(totBor);totNet=round(totNet);
  var avg=rows.length?round(totNet/rows.length):0;
  var sumEl=$('reportSummary');
  if(sumEl){
    sumEl.innerHTML='<div class="stat"><span class="label">期间数</span><b>'+rows.length+'</b></div>'+
      '<div class="stat"><span class="label">总收入</span><b class="green">'+money(totInc)+'</b></div>'+
      '<div class="stat"><span class="label">总净支出</span><b class="red">'+money(totExp)+'</b></div>'+
      '<div class="stat"><span class="label">总借款</span><b class="cyan">'+money(totBor)+'</b></div>'+
      '<div class="stat"><span class="label">期均净额</span><b class="'+(avg>=0?'green':'red')+'">'+money(avg)+'</b></div>';
  }
  drawReportChart(rows);
  if(!rows.length){
    $('reportTable').innerHTML='<div class="empty">暂无交易数据</div>';
    $('incomeStatement').innerHTML='<div class="empty">暂无数据</div>';
    renderBalanceSheet();renderPeriodDetail();return;
  }
  var cum=0;
  var html='<div style="overflow:auto"><table><thead><tr><th>期间</th><th>收入</th><th>支出</th><th>借款</th><th>净现金流</th><th>环比</th><th>同比</th><th>预算执行</th><th>累计净额</th></tr></thead><tbody>';
  rows.forEach(function(r,i){
    cum=round(cum+r.net);
    let endPrev=new Date(periodEndDate(r.key,reportGran)+'T12:00:00');
 endPrev.setDate(1);endPrev.setMonth(endPrev.getMonth()-(reportGran==='year'?12:reportGran==='quarter'?3:1));
 var mom=chgCell(r.net,idx[periodOf(fmtDateObj(endPrev),reportGran).key]?.net??null);
    var yk=yoyKey(r.key,reportGran);
    var yoy=yk&&idx[yk]?chgCell(r.net,idx[yk].net):'<span class="muted">—</span>';
    var bgt=bmap[r.key]||0;
    var bcell=bgt?money(r.netExpense)+' / '+money(bgt)+(r.netExpense>bgt?' <span class="tag bad">超</span>':' <span class="tag ok">未超</span>'):'<span class="muted">—</span>';
    html+='<tr><td>'+esc(r.label)+'</td>'+
      '<td class="num green">'+money(r.income)+'</td>'+
      '<td class="num red">'+money(r.netExpense)+'</td>'+
      '<td class="num cyan">'+(r.borrow?money(r.borrow):'<span class="muted">—</span>')+'</td>'+
      '<td class="num '+(r.net>=0?'green':'red')+'">'+money(r.net)+'</td>'+
      '<td class="num">'+mom+'</td>'+
      '<td class="num">'+yoy+'</td>'+
      '<td class="num">'+bcell+'</td>'+
      '<td class="num '+(cum>=0?'green':'red')+'">'+money(cum)+'</td></tr>';
  });
  html+='</tbody></table></div>';
  $('reportTable').innerHTML=html;
  renderIncomeStatement(rows);
  renderBalanceSheet();
  renderPeriodDetail();
}
function renderIncomeStatement(rows){
  var el=$('incomeStatement');if(!el)return;
  if(!rows.length){el.innerHTML='<div class="empty">暂无数据</div>';return}
  var html='<div style="overflow:auto"><table><thead><tr><th>期间</th><th>收入</th><th>费用</th><th>净结余</th></tr></thead><tbody>';
  rows.forEach(function(r){
    html+='<tr><td>'+esc(r.label)+'</td><td class="num green">'+money(r.income)+'</td><td class="num red">'+money(r.fee)+'</td><td class="num '+(r.profit>=0?'green':'red')+'">'+money(r.profit)+'</td></tr>';
  });
  html+='</tbody></table></div>';
  var ti=0,tf=0,tp=0,rp=0;rows.forEach(function(r){ti+=r.income;tf+=r.fee;tp+=r.profit;rp+=r.repayPrincipal});
  html+='<div class="mini" style="margin-top:8px">合计：收入 '+money(round(ti))+' · 费用 '+money(round(tf))+' · 净结余 <b class="'+(tp>=0?'green':'red')+'">'+money(round(tp))+'</b>（费用中已剔除还款本金 '+money(round(rp))+'）</div>';
  el.innerHTML=html;
}
function renderBalanceSheet(){
  var snap=$('bsSnapshot'),trend=$('bsTrend');
  if(!snap||!trend)return;
  var acct=F.ledger.totalAccountBalance(),manual=F.ledger.totalManualAssets(),invest=F.ledger.totalInvestValue(),debt=F.ledger.totalDebt();
  var assets=F.ledger.totalAssets(),nw=round(assets-debt);
  var lby={};F.state.db.liabilities.forEach(function(l){var t=l.type||'其他';lby[t]=(lby[t]||0)+num(l.remaining)});
  var lrows=Object.keys(lby).map(function(k){return '<div class="barrow"><span>'+esc(k)+'</span><div></div><b style="text-align:right" class="red">'+money(lby[k])+'</b></div>'}).join('');
  snap.innerHTML='<div class="barrow"><span>账户余额</span><div></div><b style="text-align:right" class="green">'+money(acct)+'</b></div>'+
    '<div class="barrow"><span>其他资产</span><div></div><b style="text-align:right">'+money(manual)+'</b></div>'+
    '<div class="barrow"><span>投资市值</span><div></div><b style="text-align:right">'+money(invest)+'</b></div>'+
    '<hr style="border-color:var(--line)">'+
    '<div class="barrow"><span>总资产</span><div></div><b style="text-align:right" class="green">'+money(assets)+'</b></div>'+
    '<div class="barrow"><span>总负债</span><div></div><b style="text-align:right" class="red">'+money(debt)+'</b></div>'+
    (lrows?('<div class="mini" style="margin:6px 0 0 0">负债构成</div>'+lrows):'')+
    '<hr style="border-color:var(--line)">'+
    '<div class="barrow"><span>净资产</span><div></div><b style="text-align:right" class="'+(nw>=0?'cyan':'red')+'">'+money(nw)+'</b></div>';
  var series=networthSeries(reportGran);
  if(!series.length){trend.innerHTML='<div class="empty">暂无数据</div>';return}
  var th='<div style="overflow:auto"><table><thead><tr><th>期间</th><th>账户余额</th><th>负债</th><th>净资产</th></tr></thead><tbody>';
  series.forEach(function(s){
    th+='<tr><td>'+esc(s.label)+'</td><td class="num">'+money(s.acct)+'</td><td class="num red">'+money(s.debt)+'</td><td class="num '+(s.networth>=0?'cyan':'red')+'">'+money(s.networth)+'</td></tr>';
  });
  th+='</tbody></table></div>';
  th+='<div class="mini" style="margin-top:8px">净资产 = 账户余额 + 其他资产('+money(manual)+') + 投资(估值) − 负债。按生效日与关联流水回算。缺少日期的旧资产和期初余额按已有记录估算。</div>';
  trend.innerHTML=th;
}
function renderPeriodDetail(){
  var rows=periodReport(reportGran);
  var sel=$('detailPeriod');if(!sel)return;
  var cur=sel.value;
  var sig=rows.map(function(r){return r.key}).join('|');
  if(sel.dataset.sig!==sig){
    sel.dataset.sig=sig;
    sel.innerHTML=rows.length?rows.map(function(r){return '<option value="'+esc(r.key)+'">'+esc(r.label)+'</option>'}).join(''):'<option value="">暂无期间</option>';
    if(cur&&rows.some(function(r){return r.key===cur}))sel.value=cur;else if(rows.length)sel.value=rows[rows.length-1].key;
  }
  var key=sel.value;
  var boxE=$('detailExpense'),boxI=$('detailIncome');
  if(!key||!rows.length){if(boxE)boxE.innerHTML='<div class="empty">暂无数据</div>';if(boxI)boxI.innerHTML='<div class="empty">暂无数据</div>';return}
  var txs=F.state.db.transactions.filter(function(t){var p=periodOf(t.date,reportGran);return t.date<=todayLocal()&&p&&p.key===key});
  var expTxs=txs.filter(function(t){return t.type==='支出'||t.type==='退款'});
  var incTxs=txs.filter(function(t){return t.type==='收入'});
  var cats=F.ledger.netByCategory(expTxs);
  var entries=Object.keys(cats).map(function(k){return [k,cats[k]]}).sort(function(a,b){return b[1]-a[1]});
  var maxC=Math.max.apply(null,[1].concat(entries.map(function(e){return Math.abs(e[1])})));
  if(boxE)boxE.innerHTML=entries.length?entries.map(function(e){
    var cls=e[1]<0?' red':'';
    return '<div class="barrow"><span>'+esc(e[0])+'</span><div class="track"><div class="fill'+cls+'" style="width:'+(100*Math.abs(e[1])/maxC)+'%"></div></div><b style="text-align:right">'+money(e[1])+'</b></div>';
  }).join(''):'<div class="empty">本期无支出</div>';
  var imap={};incTxs.forEach(function(t){var k=t.category||'其他';imap[k]=(imap[k]||0)+num(t.amount)});
  var ientries=Object.keys(imap).map(function(k){return [k,imap[k]]}).sort(function(a,b){return b[1]-a[1]});
  if(boxI)boxI.innerHTML=ientries.length?ientries.map(function(e){
    return '<div class="barrow"><span>'+esc(e[0])+'</span><div class="track"><div class="fill green" style="width:'+(100*e[1]/Math.max(1,ientries[0][1]))+'%"></div></div><b style="text-align:right" class="green">'+money(e[1])+'</b></div>';
  }).join(''):'<div class="empty">本期无收入</div>';
}
function drawReportChart(rows){
  var c=$('reportChart');if(!c)return;
  if(!c.offsetParent)return;
  var s=F.charts.setupCanvas(c),ctx=s.ctx,W=s.W,H=s.H;
  ctx.clearRect(0,0,W,H);
  if(!rows.length){ctx.fillStyle='#91a4bd';ctx.font='15px sans-serif';ctx.textAlign='center';ctx.fillText('暂无数据',W/2,H/2);return}
  var maxAbs=1;
  rows.forEach(function(r){maxAbs=Math.max(maxAbs,Math.abs(r.net))});
  var left=36,right=W-14,top=22,bottom=H-32,plotH=bottom-top;
  var zeroY=top+plotH/2;
  var step=rows.length>1?(right-left)/rows.length:0;
  var bw=Math.min(step*0.55,44);
  ctx.strokeStyle='#31445e';ctx.beginPath();ctx.moveTo(left,zeroY);ctx.lineTo(right,zeroY);ctx.stroke();
  var showVal=rows.length<=18;
  rows.forEach(function(r,i){
    var x=left+(i+0.5)*step;
    var h=(Math.abs(r.net)/maxAbs)*(plotH/2-8);
    if(r.net>=0){ctx.fillStyle='#47d7a0';ctx.fillRect(x-bw/2,zeroY-h,bw,Math.max(h,1))}
    else{ctx.fillStyle='#ff7187';ctx.fillRect(x-bw/2,zeroY,bw,Math.max(h,1))}
    ctx.fillStyle='#91a4bd';ctx.font='11px sans-serif';ctx.textAlign='center';
    ctx.fillText(r.short,x,bottom+16);
    if(showVal&&!F.state.privacyMode){ctx.fillStyle=r.net>=0?'#7ef0bb':'#ff9aaa';ctx.font='10px sans-serif';ctx.fillText(Math.round(r.net),x,r.net>=0?zeroY-h-6:zeroY+h+14)}
  });
}

F.reports = Object.freeze({
  forecast,
  networthSeries,
  renderAnalysisExtra,
  renderBalanceSheet,
  renderPeriodDetail,
  renderReports,
  setReportGran
});
})(window.FinanceOS);

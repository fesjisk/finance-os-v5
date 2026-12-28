(function (F) {
'use strict';
const { $, esc, fmtDateObj, money, num, round, roundShares, showToast, todayLocal, uid, validDay } = F.utils;

/* ---------- 周期推进工具 ---------- */
function nextRunDate(dateStr,freq,day){
  var p=String(dateStr||'').split('-');
  var y=num(p[0],1970),m=num(p[1],1),d=num(p[2],1);
  if(freq==='每周'){var dt=new Date(y,m-1,d);dt.setDate(dt.getDate()+7);return fmtDateObj(dt)}
  var ny=y,nm=m+1;
  if(nm>12){nm=1;ny=y+1}
  var targetDay=num(day,0)>0?num(day,0):d;
  var dim=new Date(ny,nm,0).getDate();
  return ny+'-'+String(nm).padStart(2,'0')+'-'+String(Math.min(targetDay,dim)).padStart(2,'0');
}


/* =========================================================
   投资模块
   ========================================================= */

var pnlDate='',pnlFilter='',pnlDraft=new Map(),pnlEditing='';

function dailyClean(arr){
 let by=new Map(),ids=new Set(F.state.db.investProducts.map(p=>p.id));
 for(let r of Array.isArray(arr)?arr:[]){
 if(!r||!ids.has(r.productId)||!validDay(r.date)||typeof r.amount!=='number'||!Number.isFinite(r.amount))continue;
 by.set(r.productId+'|'+r.date,{productId:r.productId,date:r.date,amount:round(r.amount)});
 }
 return [...by.values()]
}
function holdingOf(pid,end=todayLocal(),days=F.state.db.investDaily){
 const p=F.state.db.investProducts.find(x=>x.id===pid);
 let cost=0,shares=0,realized=0,base=0,open='',cut='',tracked=false,events=[];
 if(p&&p.openingDate&&p.openingDate<=end){cost=base=p.openingValue;open=p.openingDate;tracked=true}
 for(const v of F.state.db.investValuations){
 if(v.productId===pid&&v.date<=end&&v.date>=cut){cut=v.date;base=v.marketValue;tracked=true}
 }
 for(const t of F.state.db.investTxns){
 if(t.productId!==pid||t.pending||t.date>end)continue;
 let buy=t.type==='buy';
 if(!open||t.date<open)open=t.date;
 tracked=true;
 cost+=buy?t.amount:-t.costBasis;
 shares+=buy?t.shares:-t.shares;
 if(!buy)realized+=num(t.realized);
 if(t.date>cut)events.push([t.date,buy?t.amount:-t.amount,!buy]);
 }
 for(const r of days){
 if(r.productId===pid&&r.date<=end&&r.date>cut&&(cut||open&&r.date>=open))events.push([r.date,r.amount,false]);
 }
 let mv=base;
 events.sort((a,b)=>a[0].localeCompare(b[0])||Number(a[2])-Number(b[2]));
 for(let [d,delta,sell] of events){mv=round(mv+delta);if(sell)mv=Math.max(0,mv)}
 cost=round(cost);shares=roundShares(shares);
 const invalid=mv<0;
 mv=Math.max(0,mv);
 if(events.some(x=>x[2])&&cost===0&&(!p?.byShare||shares===0)&&F.state.db.investTxns.some(t=>t.productId===pid&&!t.pending&&t.date<=end&&t.type==='buy'||t.productId===pid&&t.date<=end&&!t.pending&&t.costBasis>0))mv=0;
 return {product:p,cost,shares,marketValue:mv,tracked,invalid,cut,floating:round(mv-cost),realized:round(realized),total:round(mv-cost+realized)}
}
function investValueAt(end){return round(F.state.db.investProducts.reduce((s,p)=>s+holdingOf(p.id,end).marketValue,0))}
function pnlTotal(rows){return rows.reduce((s,r)=>s+Math.round(100*r.amount),0)/100}
function pnlText(n,short=false){
 if(F.state.privacyMode)return '****';
 let abs=Math.abs(n),s=n>0?'+':n<0?'−':'';
 if(short)return s+(abs>=100000000?round(abs/1e8)+'亿':abs>=10000?round(abs/1e4)+'万':String(abs));
 return s+money(abs)
}
function pnlClass(n){return n>0?'up':n<0?'down':''}
function pnlLabel(n){return `<b class="${pnlClass(n)}">${pnlText(n)}</b>`}
function pnlMonth(){return pnlDate.slice(0,7)}
function pnlKey(id){return id+'|'+pnlDate}
function pnlGo(d){
 if(!validDay(d)){$('pDay').value=pnlDate;return}
 pnlDate=d;$('month').value=pnlMonth();F.app.render()
}
function pnlHop(n,month=false){
 let t=new Date(pnlDate+'T12:00:00');
 if(month){t.setDate(1);t.setMonth(t.getMonth()+n)}else t.setDate(t.getDate()+n);
 pnlGo(fmtDateObj(t))
}
function pnlValue(d){
 if(!d||!d.v.trim())return undefined;
 if(!/^(?:\d{1,10}(?:\.\d{0,2})?|\.\d{1,2})$/.test(d.v.trim()))return NaN;
 return round(Number(d.v.trim())*d.sign)
}
function pnlChanges(){
 let next=F.state.db.investDaily.slice(),count=0,error='';
 for(let p of F.state.db.investProducts){
 let n=pnlValue(pnlDraft.get(pnlKey(p.id)));if(n===undefined)continue;
 if(!Number.isFinite(n)){error=p.name+' 的金额格式有误，请保留最多两位小数。';break}
 let i=next.findIndex(x=>x.productId===p.id&&x.date===pnlDate);
 if(i!==-1&&next[i].amount===n)continue;
 let rec={productId:p.id,date:pnlDate,amount:n};
 if(i===-1)next.push(rec);else next[i]=rec;
 count++;
 if(holdingOf(p.id,pnlDate,next).invalid||holdingOf(p.id,undefined,next).invalid){error=p.name+' 的市值将低于零，请核对持仓或补录期初市值。';break}
 }
 return {next,count,error}
}
function pnlPreview(){
 let {next,count,error}=pnlChanges();
 $('pMsg').textContent=F.state.privacyMode?'请先显示金额再编辑。':error;
 $('pDraft').innerHTML=F.state.privacyMode?'':`当日合计　${pnlLabel(pnlTotal(next.filter(r=>r.date===pnlDate)))} <span class="mini">${count?' · '+count+' 项待保存':''}</span>`;
 $('pSave').disabled=F.state.privacyMode||!!error||!count;
 $('pCancel').disabled=F.state.privacyMode||!F.state.db.investProducts.some(p=>pnlDraft.has(pnlKey(p.id)))
}
function pnlReset(){
 F.state.db.investProducts.forEach(p=>pnlDraft.delete(pnlKey(p.id)))
}
function pnlSave(){
 let {next,count,error}=pnlChanges();
 if(!count||error||F.state.privacyMode)return;
 F.state.db.investDaily=next;pnlReset();F.database.save();showToast('已更新 '+count+' 项盈亏 · '+pnlDate)
}
function pnlRemove(id,date){
 let p=F.state.db.investProducts.find(p=>p.id===id);
 if(!p||F.state.privacyMode)return;
 let next=F.state.db.investDaily.filter(r=>r.productId!==id||r.date!==date);
 if(holdingOf(id,undefined,next).invalid)return showToast('市值将低于零，请先核对后续记录','warn');
 if(!confirm('删除「'+p.name+'」'+date+' 的盈亏记录？'))return;
 F.state.db.investDaily=next;pnlDraft.delete(id+'|'+date);F.database.save();showToast('记录已删除')
}
function pnlRender(){
 $('pCreate').querySelector('summary').textContent=pnlEditing?'修改产品资料':'新增基金、股票或其他产品';
 let today=todayLocal(),month=F.ledger.selectedMonth();
 if(month>today.slice(0,7)){$('month').value=today.slice(0,7);month=F.ledger.selectedMonth()}
 if(!pnlDate||pnlMonth()!==month)pnlDate=month>=today.slice(0,7)?today:month+'-01';
 if(!validDay(pnlDate))pnlDate=today;
 month=pnlMonth();
 $('pDay').value=pnlDate;$('pDay').max=today;$('pDay').min='1900-01-01';
 $('pNext').disabled=pnlDate>=today;$('pForward').disabled=month>=today.slice(0,7);
 $('pMonth').textContent=month.replace('-',' 年 ')+' 月';
 let recs=F.state.db.investDaily,day=recs.filter(r=>r.date===pnlDate),m=recs.filter(r=>r.date.startsWith(month)),
 products=F.state.db.investProducts,all=products.map(p=>holdingOf(p.id)),tracked=all.filter(h=>h.tracked).length;
 let tile=(k,v,tip)=>`<article><span class="label">${k}</span>${v}<span class="mini">${tip}</span></article>`;
 $('pScores').innerHTML=tile(pnlDate===today?'今日盈亏':pnlDate.slice(5)+' 盈亏',day.length?pnlLabel(pnlTotal(day)):'<b>—</b>',day.length?'已记 '+day.length+' 项':'尚未记录')+
 tile(month===today.slice(0,7)?'本月盈亏':month+' 盈亏',m.length?pnlLabel(pnlTotal(m)):'<b>—</b>',new Set(m.map(r=>r.date)).size+' 天有记录')+
 tile('累计盈亏',pnlLabel(pnlTotal(recs)),'全部手记 · '+recs.length+' 笔')+tile('当前持仓市值','<b class="cyan">'+money(F.ledger.totalInvestValue())+'</b>',tracked+' 项计入资产');
 if(!products.length)$('pCreate').open=true;
 $('pCount').textContent='已记 '+day.length+' / '+products.length+' 项';
 $('pEntryTitle').textContent=pnlDate.slice(5).replace('-',' 月 ')+' 日 · 填写涨跌金额';
 let sums=new Map();for(let r of recs)sums.set(r.productId,round((sums.get(r.productId)||0)+r.amount));
 $('pRows').innerHTML=all.map(h=>{
 let p=h.product,r=day.find(r=>r.productId===p.id),d=pnlDraft.get(pnlKey(p.id))||{sign:r?.amount<0?-1:1,v:r?Math.abs(r.amount).toFixed(2):''},name=esc(p.name);
 return `<div class="dayentry" data-pid="${esc(p.id)}"><div><strong>${name}</strong><small>${esc([p.category,p.code,p.platform].filter(Boolean).join(' · '))}</small></div>
 <div>${h.tracked?money(h.marketValue):'仅记盈亏'}<small>${h.tracked?'当前市值':'未计入资产'}</small></div>
 <div>${pnlLabel(sums.get(p.id)||0)}<small>累计盈亏</small></div>
 <div class="signbox"><button data-sign="1" aria-label="${name} 涨" aria-pressed="${d.sign===1}">涨</button><button data-sign="-1" aria-label="${name} 跌" aria-pressed="${d.sign===-1}">跌</button><input aria-label="${name} 当日盈亏金额" inputmode="decimal" autocomplete="off" value="${F.state.privacyMode?'':esc(d.v)}" ${F.state.privacyMode?'disabled':''} placeholder="${F.state.privacyMode?'****':'0.00 元'}"></div>
 ${r?'<button class="remove danger" data-remove="1" title="删除当天记录">删除</button>':'<span class="mini" style="text-align:right">未记</span>'}</div>`
 }).join('')||'<div class="empty">先添加一只基金或股票，只填名称也可以。</div>';
 if(!products.some(p=>p.id===pnlFilter))pnlFilter='';
 $('pScope').innerHTML='<option value="">全部产品</option>'+products.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
 $('pScope').value=pnlFilter;
 pnlPreview();pnlPlots()
}

function pnlPlots(){
 const month=pnlMonth(),first=new Date(month+'-01T12:00:00'),days=new Date(first.getFullYear(),first.getMonth()+1,0).getDate(),today=todayLocal();
 let rows=F.state.db.investDaily.filter(r=>r.date.startsWith(month)&&(!pnlFilter||r.productId===pnlFilter)).sort((a,b)=>b.date.localeCompare(a.date));
 let totals=new Map();
 for(let r of rows)totals.set(r.date,round((totals.get(r.date)||0)+r.amount));
 let html=Array.from('一二三四五六日',x=>`<span class="mini">${x}</span>`).join('')+'<i></i>'.repeat((first.getDay()+6)%7);
 let series=[],sum=0,pos=0,neg=0,flat=0,byDay=$('pMode').value==='daily';
 for(let i=1;i<=days;i++){
 let date=month+'-'+String(i).padStart(2,'0'),n=totals.get(date),has=n!==undefined;
 html+=`<button data-date="${date}" ${date>today?'disabled':''} class="${pnlClass(n)} ${date===pnlDate?'chosen':''}" title="${date} ${has?pnlText(n):'未记录'}" aria-pressed="${date===pnlDate}">${i}<b>${has?pnlText(n,true):'·'}</b></button>`;
 if(has){sum=round(sum+n);if(n>0)pos++;else if(n<0)neg++;else flat++;
 series.push({i,n,v:byDay?n:sum,date})}
 }
 $('pcal').innerHTML=html;
 $('pStats').innerHTML=`<span class="up">盈利 ${pos} 天</span><span class="down">亏损 ${neg} 天</span><span class="muted">持平 ${flat} 天</span>`;
 $('pTrend').innerHTML=series.length?'当月合计　'+pnlLabel(sum):'';
 $('pRange').textContent='';
 if(!series.length||F.state.privacyMode)$('pchart').innerHTML='<div class="empty">'+(F.state.privacyMode?'金额已隐藏':'记录一笔盈亏后，这里会显示当月走势。')+'</div>';
 else{
 let values=series.map(r=>r.v),hi=Math.max(...values,0),lo=Math.min(...values,0);if(hi===lo)hi=1;
 let x=i=>83+((i-1)/(days-1))*480,y=v=>26+184*(hi-v)/(hi-lo),z=y(0);
 let svg='<svg viewBox="0 0 586 260" role="img" aria-label="当月收益走势，单位元" font-size="16" fill="#a9bfd5">';
 for(let v of new Set([hi,0,lo]))svg+=`<line x1="77" x2="574" y1="${y(v)}" y2="${y(v)}" stroke="${v?'#29425b':'#607d99'}" stroke-dasharray="${v?'4 5':'none'}"/><text x="70" y="${y(v)+5}" text-anchor="end">${pnlText(v,true)}</text>`;
 for(let i of [1,7,14,21,days])svg+=`<text x="${x(i)}" y="240" text-anchor="middle">${i}日</text>`;
 if(!byDay&&series.length>1){
 let points=series.map(r=>x(r.i)+','+y(r.v)).join(' ');
 svg+=`<defs><linearGradient id="pInk" x2="0" y2="1"><stop stop-color="#52ceff" stop-opacity=".26"/><stop offset="1" stop-color="#52ceff" stop-opacity=".015"/></linearGradient></defs><polygon points="${x(series[0].i)},${z} ${points} ${x(series.at(-1).i)},${z}" fill="url(#pInk)"/><polyline points="${points}" fill="none" stroke="#62d0ff" stroke-linejoin="round" stroke-width="3"/>`
 }
 for(let r of series){
 let color=r.v>0?'#ff8595':r.v<0?'#55dcb2':'#b6cce5',u=x(r.i),v=y(r.v);
 svg+=`<g data-date="${r.date}" style="cursor:pointer"><title>${r.date}　${pnlText(r.v)}</title>`+(byDay?`<rect x="${u-5}" y="${Math.min(z,v)}" width="10" height="${Math.max(2,Math.abs(v-z))}" fill="${color}" rx="2"/>`:`<circle cx="${u}" cy="${v}" r="${r.date===pnlDate?6:4}" fill="${color}" stroke="#14263d" stroke-width="1.5"/>`)+`<rect x="${u-7}" y="14" width="14" height="204" fill="transparent"/></g>`
 }
 $('pchart').innerHTML=svg+'</svg>';
 let a=series.slice().sort((a,b)=>b.n-a.n);
 $('pRange').textContent='单日最高 '+pnlText(a[0].n)+'（'+a[0].i+'日）　最低 '+pnlText(a.at(-1).n)+'（'+a.at(-1).i+'日）'
 }
 $('pN').textContent=rows.length+' 条记录';
 let names=new Map(F.state.db.investProducts.map(p=>[p.id,p.name]));
 $('pLedger').innerHTML=rows.length?`<table><thead><tr><th>日期</th><th>产品</th><th style="text-align:right">当日盈亏</th><th>操作</th></tr></thead><tbody>`+rows.map(r=>`<tr data-pid="${esc(r.productId)}"><td>${r.date.slice(5)}</td><td>${esc(names.get(r.productId))}</td><td class="num">${pnlLabel(r.amount)}</td><td><button data-edit="${r.date}">修改</button> <button class="danger" data-clear="${r.date}">删除</button></td></tr>`).join('')+'</tbody></table>':'<div class="empty">该月暂无记录</div>'
}
function pnlBind(){
 $('pStopEdit').onclick=closePnlEdit;
 $('pNew').onclick=()=>{if(pnlEditing)closePnlEdit();$('pCreate').open=true;$('ipName').focus()};
 $('pDay').onchange=e=>pnlGo(e.target.value);
 $('pPrev').onclick=()=>pnlHop(-1);$('pNext').onclick=()=>pnlHop(1);
 $('pBack').onclick=()=>pnlHop(-1,true);$('pForward').onclick=()=>pnlHop(1,true);
 $('pToday').onclick=()=>pnlGo(todayLocal());
 $('pScope').onchange=e=>{pnlFilter=e.target.value;pnlPlots()};
 $('pMode').onchange=pnlPlots;
 $('pSave').onclick=pnlSave;
 $('pCancel').onclick=()=>{pnlReset();pnlRender()};
 $('pRows').onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();pnlSave()}};
 function setrow(e){
 let row=e.target.closest('[data-pid]');if(!row||F.state.privacyMode)return;
 let id=row.dataset.pid,input=row.querySelector('input'),signs=row.querySelectorAll('[data-sign]');
 if(e.target.dataset.remove){pnlRemove(id,pnlDate);return}
 if(e.type==='click'&&!e.target.dataset.sign)return;
 let sign=Number(e.target.dataset.sign)||(signs[1].getAttribute('aria-pressed')==='true'?-1:1);
 let v=input.value.trim().replace(/[−－]/g,'-').replace(/＋/g,'+').replace(/。/g,'.');
 if(/^[+-]/.test(v)){sign=v[0]==='-'?-1:1;v=v.slice(1)}
 if(v!==input.value)input.value=v;
 signs.forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.sign)===sign)));
 let draft={v,sign};pnlDraft.set(pnlKey(id),draft);
 input.setAttribute('aria-invalid',String(Number.isNaN(pnlValue(draft))));
 if(e.type==='click')input.focus();pnlPreview()
 }
 $('pRows').oninput=setrow;$('pRows').onclick=setrow;
 function edit(date,id){
 pnlGo(date);
 requestAnimationFrame(()=>{
 let row=Array.from($('pRows').children).find(el=>el.dataset.pid===id);
 (row||$('pEntryTitle')).scrollIntoView({block:'center',behavior:'smooth'});
 if(row&&!F.state.privacyMode)row.querySelector('input').focus({preventScroll:true})
 })
 }
 $('pcal').onclick=$('pchart').onclick=e=>{let b=e.target.closest('[data-date]');if(b)edit(b.dataset.date,pnlFilter)};
 $('pLedger').onclick=e=>{let d=e.target.dataset,r=e.target.closest('[data-pid]');if(!r)return;
 if(d.edit)edit(d.edit,r.dataset.pid);if(d.clear)pnlRemove(r.dataset.pid,d.clear)};
 window.addEventListener('beforeunload',e=>{if([...pnlDraft.values()].some(x=>x.v)){e.preventDefault();e.returnValue=''}});
}

function fillInvestSelects(){
  var popts='<option value="">请选择产品</option>'+F.state.db.investProducts.map(function(p){
    return '<option value="'+esc(p.id)+'">'+esc(p.name)+(p.code?' ['+esc(p.code)+']':'')+(p.platform?' @'+esc(p.platform):'')+'</option>';
  }).join('');
  ['ibProduct','isProduct','ivProduct','iplProduct'].forEach(function(id){
    var sel=$(id);if(!sel)return;var cur=sel.value;
    sel.innerHTML=popts;if(cur)sel.value=cur;
  });
  var aopts='<option value="">请选择账户</option>'+F.state.db.accounts.filter(function(a){return a.status==='active'})
    .map(function(a){return '<option value="'+esc(a.id)+'">'+esc(a.name)+'</option>'}).join('');
  ['ipAccount','ibAccount','isAccount','iplAccount'].forEach(function(id){
    var sel=$(id);if(!sel)return;var cur=sel.value;
    sel.innerHTML=aopts;if(cur)sel.value=cur;
  });
  var bp=F.state.db.investProducts.find(function(x){return x.id===$('ibProduct').value});
  $('ibShareWrap').classList.toggle('hidden',!bp||!bp.byShare);
  var sp=F.state.db.investProducts.find(function(x){return x.id===$('isProduct').value});
  $('isShareWrap').classList.toggle('hidden',!sp||!sp.byShare);
}
function syncSellCost(){
  var h=holdingOf($('isProduct').value);
  if(!h.product)return;
  var amount=num($('isAmount').value,0),fee=num($('isFee').value,0);
  var net=round(amount-fee);
  var pct=h.marketValue>0?Math.min(1,amount/h.marketValue):0;
  if(h.product.byShare){
    var sh=num($('isShares').value,0);
    if(sh>0&&h.shares>0)pct=Math.min(1,sh/h.shares);
  }
  $('isCost').value=pct>0?round(h.cost*pct).toFixed(2):'';
  $('isHint').textContent='持仓成本 '+money(h.cost)+' · 市值 '+money(h.marketValue)+(h.product.byShare?' · 份额 '+h.shares:'');
}
function renderInvest(){
  pnlRender();
  var list=F.state.db.investProducts.map(function(p){return holdingOf(p.id)});
  var mv=round(list.reduce(function(s,h){return s+h.marketValue},0));
  var cost=round(list.reduce(function(s,h){return s+h.cost},0));
  var fl=round(mv-cost);
  var real=round(list.reduce(function(s,h){return s+h.realized},0));
  $('ivMv').textContent=money(mv);
  $('ivCost').textContent=money(cost);
  $('ivFloat').textContent=money(fl);$('ivFloat').className='value '+(fl>=0?'green':'red');
  $('ivTotal').textContent=money(round(fl+real));$('ivTotal').className='value '+(fl+real>=0?'green':'red');

  var pend=F.state.db.investTxns.filter(function(t){return t.pending});
  if(pend.length){
    $('ivPending').classList.remove('hidden');
    $('ivPending').innerHTML='⏳ 有 '+pend.length+' 笔定投待确认（确认后才扣款、计入持仓）：'+pend.map(function(t){
      var p=F.state.db.investProducts.find(function(x){return x.id===t.productId});
      return '<div style="margin-top:8px">'+esc(t.date)+' · '+esc(p?p.name:'已删除产品')+' <b>'+money(t.amount)+'</b> '+
        '<button data-act="ivConfirmPending" data-id="'+esc(t.id)+'" style="padding:4px 9px">确认</button> '+
        '<button class="danger" data-act="ivIgnorePending" data-id="'+esc(t.id)+'" style="padding:4px 9px">忽略</button></div>';
    }).join('');
  }else{$('ivPending').classList.add('hidden');$('ivPending').innerHTML=''}

  if(!list.length){$('ivHoldingTable').innerHTML='<div class="empty">还没有投资产品，先在下方添加，或用「迁移旧资产」导入</div>'}
  else{
    var rows=list.map(function(h){
      var p=h.product;
      return '<tr><td>'+esc(p.name)+(p.platform?'<div class="mini">'+esc(p.platform)+'</div>':'')+'</td>'+
        '<td class="mini">'+(p.code?esc(p.code):'<span class="muted">—</span>')+'</td>'+
        '<td><span class="tag">'+esc(p.category)+'</span>'+(p.byShare?' <span class="tag off">份额</span>':'')+'</td>'+
        '<td class="num">'+money(h.cost)+'</td>'+
        '<td class="num cyan">'+money(h.marketValue)+'</td>'+
        '<td class="num '+(h.floating>=0?'green':'red')+'">'+money(h.floating)+'</td>'+
        '<td class="num '+(h.realized>=0?'green':'red')+'">'+money(h.realized)+'</td>'+
        '<td class="num">'+(p.byShare?h.shares:'—')+'</td>'+
        '<td style="white-space:nowrap"><button data-act="ivEditProduct" data-id="'+esc(p.id)+'">编辑</button> <button class="danger" data-act="ivDelProduct" data-id="'+esc(p.id)+'">删除</button></td></tr>';
    }).join('');
    $('ivHoldingTable').innerHTML='<div style="overflow:auto"><table><thead><tr><th>产品</th><th>代码</th><th>类型</th><th>持仓成本</th><th>市值</th><th>浮动盈亏</th><th>已实现</th><th>份额</th><th>操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
  }

  var txns=F.state.db.investTxns.slice().sort(function(a,b){return String(b.date||'').localeCompare(String(a.date||''))}).slice(0,200);
  if(!txns.length){$('ivTxnTable').innerHTML='<div class="empty">暂无投资流水</div>'}
  else{
    var names=F.ledger.accountNameMap();
    var trs=txns.map(function(t){
      var p=F.state.db.investProducts.find(function(x){return x.id===t.productId});
      var tag=t.type==='buy'?'<span class="tag ok">申购</span>':'<span class="tag bad">赎回</span>';
      if(t.pending)tag+=' <span class="tag amber">待确认</span>';
      return '<tr><td>'+esc(t.date)+'</td><td>'+esc(p?p.name:'（已删除）')+'</td><td>'+tag+'</td>'+
        '<td class="num">'+money(t.amount)+'</td><td class="num">'+money(t.fee)+'</td>'+
        '<td class="num">'+(t.shares?t.shares:'—')+'</td><td>'+esc(names[t.accountId]||'—')+'</td>'+
        '<td class="num '+(num(t.realized)>=0?'green':'red')+'">'+(t.type==='sell'?money(t.realized):'—')+'</td>'+
        '<td><button class="danger" data-act="ivDelTxn" data-id="'+esc(t.id)+'">删除</button></td></tr>';
    }).join('');
    $('ivTxnTable').innerHTML='<div style="overflow:auto"><table><thead><tr><th>日期</th><th>产品</th><th>类型</th><th>金额</th><th>手续费</th><th>份额</th><th>账户</th><th>已实现</th><th>操作</th></tr></thead><tbody>'+trs+'</tbody></table></div>';
  }
  renderInvestPlans();
  fillInvestSelects();
}
function renderInvestPlans(){
  if(!F.state.db.investPlans.length){$('ivPlanTable').innerHTML='<div class="empty">暂无定投计划</div>';return}
  var rows=F.state.db.investPlans.map(function(pl){
    var pr=F.state.db.investProducts.find(function(x){return x.id===pl.productId});
    return '<tr><td>'+esc(pr?pr.name:'（已删除）')+'</td><td class="num">'+money(pl.amount)+'</td>'+
      '<td>'+esc(pl.freq)+'</td><td class="mini">'+esc(pl.lastRun||pl.start)+'</td>'+
      '<td>'+(pl.status==='active'?'<span class="tag ok">运行中</span>':'<span class="tag off">已暂停</span>')+'</td>'+
      '<td style="white-space:nowrap"><button data-act="ivTogglePlan" data-id="'+esc(pl.id)+'">'+(pl.status==='active'?'暂停':'启用')+'</button> '+
      '<button class="danger" data-act="ivDelPlan" data-id="'+esc(pl.id)+'">删除</button></td></tr>';
  }).join('');
  $('ivPlanTable').innerHTML='<div style="overflow:auto"><table><thead><tr><th>产品</th><th>每期</th><th>频率</th><th>下次</th><th>状态</th><th>操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}
function addInvestProduct(){
  const v=$('ipOpening').value.trim();
  if(v&&(!/^\d{1,10}(\.\d{1,2})?$/.test(v)||Number(v)<=0))return showToast('期初市值应大于零，最多保留两位小数','warn');
  if(v&&$('ipByShare').checked)return showToast('按份额记账请留空期初市值，通过申购登记份额','warn');
  var name=$('ipName').value.trim();
  if(!name)return showToast('请填写产品名称','warn');
  if(F.state.db.investProducts.some(p=>p.name===name&&p.id!==pnlEditing))return showToast('已有同名产品，请换个名称','warn');
  if(pnlEditing){
    const p=F.state.db.investProducts.find(x=>x.id===pnlEditing);
    if(!p)return closePnlEdit();
    const data={name,code:$('ipCode').value.trim(),platform:$('ipPlatform').value.trim(),category:$('ipCategory').value,accountId:$('ipAccount').value,note:$('ipNote').value.trim(),openingDate:v?(p.openingDate||pnlDate):'',openingValue:num(v)};
    const previous={...p};Object.assign(p,data);
    if(holdingOf(p.id).invalid){Object.assign(p,previous);return showToast('市值将低于零，请核对期初金额','warn')}
    closePnlEdit();F.database.save();showToast('产品资料已更新');return
  }
  F.state.db.investProducts.push({id:uid(),openingValue:num(v),openingDate:v?pnlDate:'',name:name,code:$('ipCode').value.trim(),platform:$('ipPlatform').value.trim(),
    category:$('ipCategory').value,byShare:$('ipByShare').checked,
    accountId:$('ipAccount').value||'',note:$('ipNote').value.trim()});
  ['ipName','ipCode','ipPlatform','ipNote'].forEach(function(id){$(id).value=''});
  $('ipByShare').checked=false;$('ipOpening').value='';$('pCreate').open=false;
  requestAnimationFrame(()=>{let ins=$('pRows').querySelectorAll('input');if(ins.length)ins[ins.length-1].focus()});
  F.database.save();showToast('产品已添加','success');
}
function doInvestBuy(opts){
  opts=opts||{};
  var pid=opts.productId||$('ibProduct').value;
  var p=F.state.db.investProducts.find(function(x){return x.id===pid});
  if(!p)return alert('请先选择投资产品');
  var date=opts.date||$('ibDate').value||todayLocal();
  var amount=opts.amount!==undefined?round(opts.amount):round(num($('ibAmount').value,0));
  var fee=opts.fee!==undefined?round(opts.fee):round(num($('ibFee').value,0));
  if(!validDay(date)||p.openingDate&&date<p.openingDate)return alert('请核对申购日期');if(!(amount>0))return alert('申购金额无效');
  var acc=opts.accountId||$('ibAccount').value;
  if(!acc)return alert('请选择扣款账户');
  var shares=opts.shares!==undefined?roundShares(opts.shares):(p.byShare?roundShares($('ibShares').value):0);
  if(p.byShare&&!(shares>0))return alert('按份额记账的产品请填写买入份额');
  var deduct=round(amount+fee);
  var txnId=uid();
  F.state.db.investTxns.push({id:txnId,productId:pid,date:date,type:'buy',amount:amount,fee:fee,shares:shares,
    nav:p.byShare&&shares>0?round(amount/shares):0,accountId:acc,planId:opts.planId||'',pending:false,
    note:opts.note!==undefined?opts.note:$('ibNote').value.trim()});
  F.state.db.investCashFlows.push({id:uid(),date:date,time:F.utils.postingTime(date),accountId:acc,amount:-deduct,refType:'buy',refId:txnId,note:'申购 '+p.name});
  if(!opts.silent){['ibAmount','ibShares','ibNote'].forEach(function(id){$(id).value=''});$('ibFee').value='0'}
  F.database.save();showToast('申购成功，账户扣款 '+money(deduct),'success');
}
function doInvestSell(){
  var pid=$('isProduct').value;
  var p=F.state.db.investProducts.find(function(x){return x.id===pid});
  if(!p)return alert('请先选择投资产品');
  var date=$('isDate').value||todayLocal();if(!validDay(date))return alert('请核对赎回日期');var h=holdingOf(pid,date);if(!h.tracked)return alert('该日尚无持仓');if(F.state.db.investTxns.some(t=>t.productId===pid&&!t.pending&&t.type==='sell'&&t.date>date))return alert('该日后已有卖出，请先核对后续赎回记录');
  var amount=round(num($('isAmount').value,0));
  var fee=round(num($('isFee').value,0));
  if(!(amount>0))return alert('赎回金额无效');
  var net=round(amount-fee);
  if(net<=0)return alert('赎回费不能大于等于赎回金额');
  var shares=p.byShare?roundShares($('isShares').value):0;
  if(p.byShare){
    if(!(shares>0))return alert('请填写卖出份额');
    if(shares>h.shares+0.00005)return alert('卖出份额超过持仓 '+h.shares);
  }
  var costBasis=round(num($('isCost').value,0));
  if(amount>h.marketValue+.005&&!(costBasis===h.cost&&h.cost>0))return alert('赎回金额超出市值，请核对当日盈亏与持仓成本');
  if(costBasis<0)return alert('本次赎回成本无效');
  if(costBasis>h.cost+0.005)return alert('本次赎回成本不能超过持仓成本 '+money(h.cost));
  var acc=$('isAccount').value;
  if(!acc)return alert('请选择到账账户');
  var realized=round(net-costBasis);
  var txnId=uid();
  F.state.db.investTxns.push({id:txnId,productId:pid,date:date,type:'sell',amount:amount,fee:fee,shares:shares,
    nav:p.byShare&&shares>0?round(amount/shares):0,costBasis:costBasis,realized:realized,
    accountId:acc,planId:'',pending:false,note:$('isNote').value.trim()});
  F.state.db.investCashFlows.push({id:uid(),date:date,time:F.utils.postingTime(date),accountId:acc,amount:net,refType:'sell',refId:txnId,note:'赎回 '+p.name});
  ['isAmount','isShares','isCost','isNote'].forEach(function(id){$(id).value=''});$('isFee').value='0';
  F.database.save();showToast('赎回成功，到账 '+money(net)+'，已实现 '+money(realized),realized>=0?'success':'warn');
}
function doInvestValuation(){
  var pid=$('ivProduct').value;
  var p=F.state.db.investProducts.find(function(x){return x.id===pid});
  if(!p)return alert('请选择产品');
  const v=$('ivMvInput').value,date=$('ivDate').value||todayLocal();
  if(!validDay(date)||!v||!Number.isFinite(Number(v))||Number(v)<0)return alert('请填入有效的日期和市值');
  if(p.openingDate&&date<p.openingDate)return alert('校准日期不能早于期初日期');
  F.state.db.investValuations=F.state.db.investValuations.filter(x=>x.productId!==pid||x.date!==date);
  F.state.db.investValuations.push({id:uid(),productId:pid,date,marketValue:round(v),shares:p.byShare?roundShares($('ivShares').value):0});
  $('ivMvInput').value='';$('ivShares').value='';
  F.database.save();showToast('市值已更新','success');
}
function addInvestPlan(){
  var pid=$('iplProduct').value;
  if(!pid)return alert('请选择产品');
  var amount=round(num($('iplAmount').value,0));
  if(!(amount>0))return alert('每期金额无效');
  F.state.db.investPlans.push({id:uid(),productId:pid,amount:amount,freq:$('iplFreq').value,
    day:num($('iplDay').value,1),start:$('iplStart').value||todayLocal(),lastRun:'',
    accountId:$('iplAccount').value||'',status:'active'});
  $('iplAmount').value='';
  F.database.save();showToast('定投计划已添加','success');
}
function runInvestPlans(){
  var today=todayLocal(),added=0;
  F.state.db.investPlans.forEach(function(pl){
    if(pl.status!=='active'||!pl.start)return;
    if(!pl.lastRun)pl.lastRun=pl.start;
    var guard=0;
    while(pl.lastRun<=today&&guard++<24){
      var dup=F.state.db.investTxns.some(function(t){return t.planId===pl.id&&t.date===pl.lastRun});
      if(!dup){
        F.state.db.investTxns.push({id:uid(),productId:pl.productId,date:pl.lastRun,type:'buy',
          amount:num(pl.amount),fee:0,shares:0,nav:0,accountId:pl.accountId,
          planId:pl.id,pending:true,note:'定投待确认'});
        added++;
      }
      var nx=nextRunDate(pl.lastRun,pl.freq,num(pl.day,0));
      if(nx===pl.lastRun){pl.lastRun='9999-12-31';break}
      pl.lastRun=nx;
    }
  });
  if(added>0){F.database.save();showToast('生成 '+added+' 笔待确认定投，请到「投资」页处理','warn')}
}
function confirmInvestPending(id){
  var t=F.state.db.investTxns.find(function(x){return x.id===id});
  if(!t||!t.pending)return;
  var p=F.state.db.investProducts.find(function(x){return x.id===t.productId});
  if(!p)return alert('产品已删除，无法确认');
  var shares=t.shares;
  if(p.byShare&&!(shares>0)){
    var s=prompt('「'+p.name+'」按份额记账，请输入本次定投买入份额：','');
    if(s===null)return;
    shares=roundShares(s);
    if(!(shares>0))return alert('份额无效');
  }
  if(!validDay(t.date)||p.openingDate&&t.date<p.openingDate||!t.accountId||!(t.amount>0))return alert('请核对定投日期、账户与金额');
  F.state.db.investTxns=F.state.db.investTxns.filter(function(x){return x.id!==id});
  doInvestBuy({productId:t.productId,date:t.date,amount:t.amount,fee:t.fee,shares:shares,
    accountId:t.accountId,planId:t.planId,note:t.note,silent:true});
}
function ignoreInvestPending(id){if(!confirm('忽略这笔待确认定投？'))return;F.state.db.investTxns=F.state.db.investTxns.filter(function(x){return x.id!==id});F.database.save()}
function delInvestTxn(id){
  const old=F.state.db.investTxns.find(t=>t.id===id);
  if(old?.type==='buy'&&F.state.db.investTxns.some(t=>t.productId===old.productId&&!t.pending&&t.type==='sell'&&t.date>=old.date))return alert('请先撤销这次买入之后的卖出记录，避免成本或份额出现负值');
  if(!confirm('删除这笔投资流水？关联的账户余额变动会一并回退。'))return;
  F.state.db.investTxns=F.state.db.investTxns.filter(function(x){return x.id!==id});
  F.state.db.investCashFlows=F.state.db.investCashFlows.filter(function(f){return f.refId!==id});
  F.database.save();
}
function closePnlEdit(){
 pnlEditing='';
 ['ipName','ipCode','ipPlatform','ipNote','ipAccount','ipOpening'].forEach(id=>$(id).value='');
 $('ipByShare').disabled=false;$('ipByShare').checked=false;$('ipCategory').value='基金';
 $('ipOpening').disabled=false;$('pEditHint').textContent='';$('addInvestProduct').textContent='添加产品';
 $('pStopEdit').hidden=true;$('pCreate').open=false
}
function editInvestProduct(id){
 const p=F.state.db.investProducts.find(x=>x.id===id);if(!p||F.state.privacyMode)return;
 pnlEditing=id;
 $('ipName').value=p.name;$('ipCode').value=p.code;$('ipPlatform').value=p.platform;
 $('ipAccount').value=p.accountId;$('ipCategory').value=p.category;$('ipNote').value=p.note;
 $('ipByShare').checked=p.byShare;$('ipByShare').disabled=true;$('ipOpening').value=p.openingDate?String(p.openingValue):'';
 $('ipOpening').disabled=p.byShare||F.state.db.investTxns.some(t=>t.productId===id&&!t.pending);
 $('pEditHint').textContent=$('ipOpening').disabled?'已登记交易或按份额记账，请通过校准市值更新持仓。':(p.openingDate?'期初日期 '+p.openingDate:'新增期初市值按当前所选日期生效');
 $('addInvestProduct').textContent='保存修改';$('pStopEdit').hidden=false;$('pCreate').open=true;
 $('ipName').focus()
}
function delInvestProduct(id){
  var p=F.state.db.investProducts.find(function(x){return x.id===id});if(!p)return;
  var n=F.state.db.investTxns.filter(function(t){return t.productId===id}).length;
  if(!confirm('删除「'+p.name+'」及其全部盈亏、估值、定投和 '+n+' 笔流水？关联账户变动会回退。'))return;
  if(pnlEditing===id)closePnlEdit();F.state.db.investDaily=F.state.db.investDaily.filter(r=>r.productId!==id);
  for(let k of pnlDraft.keys())if(k.startsWith(id+'|'))pnlDraft.delete(k);
  var ids={};F.state.db.investTxns.forEach(function(t){if(t.productId===id)ids[t.id]=1});
  F.state.db.investTxns=F.state.db.investTxns.filter(function(t){return t.productId!==id});
  F.state.db.investCashFlows=F.state.db.investCashFlows.filter(function(f){return !ids[f.refId]});
  F.state.db.investValuations=F.state.db.investValuations.filter(function(v){return v.productId!==id});
  F.state.db.investPlans=F.state.db.investPlans.filter(function(pl){return pl.productId!==id});
  F.state.db.investProducts=F.state.db.investProducts.filter(function(x){return x.id!==id});
  F.database.save();showToast('产品已删除','success');
}
function toggleInvestPlan(id){var pl=F.state.db.investPlans.find(function(x){return x.id===id});if(!pl)return;pl.status=pl.status==='active'?'paused':'active';F.database.save()}
function delInvestPlan(id){if(!confirm('删除这个定投计划？已生成的待确认记录不会删除。'))return;F.state.db.investPlans=F.state.db.investPlans.filter(function(x){return x.id!==id});F.database.save()}
function migrateInvestAssets(){
  var targets=F.state.db.assets.filter(function(a){return a.type==='理财'||a.type==='基金股票'});
  if(!targets.length){$('migrateResult').textContent='没有可迁移的资产（其他资产里类型为「理财 / 基金股票」的记录为空）。';return}
  $('migrateResult').innerHTML='找到 '+targets.length+' 条：<br>'+targets.map(function(a){return '· '+esc(a.name)+' '+money(a.amount)}).join('<br>')+'<br><br><button class="primary" id="migrateConfirmBtn">确认迁移</button>';
  $('migrateConfirmBtn').onclick=function(){
    var ok=0,skip=0;
    targets.forEach(function(a){
      if(F.state.db.investProducts.some(function(p){return p.name===a.name})){skip++;return}
      F.state.db.investProducts.push({id:uid(),openingValue:num(a.amount),openingDate:todayLocal(),name:a.name,code:'',platform:a.org||'',
        category:a.type==='基金股票'?'基金':'银行理财',byShare:false,accountId:'',note:'由其他资产迁移'});
      F.ledger.archiveAsset(a.id);
      ok++;
    });
    F.database.save();$('migrateResult').textContent='已迁移 '+ok+' 条'+(skip?'，同名跳过 '+skip+' 条':'');
    showToast('迁移完成：'+ok+' 条','success');
  };
}

F.investment = Object.freeze({
  addInvestPlan,
  addInvestProduct,
  closePnlEdit,
  confirmInvestPending,
  dailyClean,
  delInvestPlan,
  delInvestProduct,
  delInvestTxn,
  doInvestBuy,
  doInvestSell,
  doInvestValuation,
  editInvestProduct,
  fillInvestSelects,
  holdingOf,
  ignoreInvestPending,
  investValueAt,
  migrateInvestAssets,
  pnlBind,
  get pnlEditing() { return pnlEditing },
  renderInvest,
  runInvestPlans,
  syncSellCost,
  toggleInvestPlan
});
})(window.FinanceOS);

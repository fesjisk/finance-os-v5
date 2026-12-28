(function(F){
'use strict';
const {$,money,esc,num,round,todayLocal}=F.utils;
const names={Spend:'消费分析',Assets:'资产分布',Needs:'消费必要性',Due:'还款提醒',Recent:'最近交易',Debt:'负债构成'};
const keys=Object.keys(names),storageKey='finance_os_overview_layout_v1';
const defaults=()=>({order:keys.slice(),hidden:[],folded:['Debt']});
let layout=defaults();
try{
 const data=JSON.parse(localStorage.getItem(storageKey));
 if(data&&['order','hidden','folded'].every(k=>Array.isArray(data[k])&&data[k].every(x=>keys.includes(x)))){
   layout={order:[...new Set([...data.order,...keys])],hidden:[...new Set(data.hidden)],folded:[...new Set(data.folded)]};
   if(layout.hidden.length===keys.length)layout.hidden=[];
 }
}catch{}
function applyLayout(save=false){
 if(save)try{localStorage.setItem(storageKey,JSON.stringify(layout))}catch{$('layoutStatus').textContent='当前浏览器不能保存布局，本次调整仅在当前页面生效。'}
 const visible=layout.order.filter(k=>!layout.hidden.includes(k));
 const full=new Set(['Recent','Debt',...layout.folded]);
 let pair=null;
 for(const k of visible){
   if(full.has(k)){if(pair)full.add(pair);pair=null}
   else pair=pair?null:k;
 }
 if(pair)full.add(pair);
 layout.order.forEach((k,i)=>{
   const el=$('ov'+k),folded=layout.folded.includes(k);
   el.style.order=i;
   if(el.parentNode===$('overviewGrid'))$('overviewGrid').appendChild(el);
   el.hidden=layout.hidden.includes(k);el.style.gridColumn=full.has(k)?'1/-1':'auto';
   el.classList.toggle('is-folded',folded);
   $(k.toLowerCase()+'Body').hidden=folded;
   el.querySelector('[data-fold]')?.setAttribute?.('aria-expanded',String(!folded));
 });
 $('layoutRows').innerHTML=layout.order.map((k,i)=>{
   const on=visible.includes(k);
   return '<div class="ovbar"><label><input type="checkbox" data-pick="'+k+'" '+(on?'checked ':'')+(on&&visible.length===1?'disabled':'')+'>'+names[k]+'</label><div>'+
    '<button aria-label="上移'+names[k]+'" data-move="'+k+'" data-step="-1" '+(!i?'disabled':'')+'>↑</button>'+
    '<button aria-label="下移'+names[k]+'" data-move="'+k+'" data-step="1" '+(i===keys.length-1?'disabled':'')+'>↓</button></div></div>'
 }).join('');
}
const toggle=(list,k)=>list.includes(k)?list.filter(x=>x!==k):list.concat(k);
function bind(){
 applyLayout();
 $('openLayout').onclick=()=>{
   const editor=$('layoutEditor');editor.hidden=!editor.hidden;
   $('openLayout').setAttribute('aria-expanded',String(!editor.hidden));
 };
 $('restoreLayout').onclick=()=>{layout=defaults();applyLayout(true)};
 $('layoutRows').addEventListener('change',e=>{
   const k=e.target.dataset.pick;if(!keys.includes(k))return;
   layout.hidden=toggle(layout.hidden,k);applyLayout(true);
 });
 $('layoutRows').addEventListener('click',e=>{
   const k=e.target.dataset.move,i=layout.order.indexOf(k),j=i+Number(e.target.dataset.step);
   if(i<0||!layout.order[j])return;
   [layout.order[i],layout.order[j]]=[layout.order[j],layout.order[i]];applyLayout(true);
 });
 $('overviewGrid').addEventListener('click',e=>{
   const k=e.target.closest('[data-fold]')?.dataset.fold;
   if(keys.includes(k)){layout.folded=toggle(layout.folded,k);applyLayout(true)}
 });
 $('allRecent').onclick=()=>{F.transactions.clearTxFilter();F.app.switchTab('transactions','txTable')};
}
const palette=['#4bd0fc','#4adbb0','#ffc168','#af99ff','#ff899f','#7189a6'];
const muted=txt=>'<div class="ovempty">'+esc(txt)+'</div>';
const pct=(v,total)=>F.state.privacyMode?'••':total>0&&v>=0?(v/total*100).toFixed(1)+'%':'—';
function spending(ts,expense){
 const sorted=Object.entries(F.ledger.netByCategory(ts)).sort((a,b)=>b[1]-a[1]);
 const top=sorted.slice(0,5),tail=sorted.slice(5);
 const base=round(sorted.reduce((s,[,v])=>s+Math.max(v,0),0)),netRefund=sorted.some(([,v])=>v<0);
 let current=0;
 const parts=top.map(([,v])=>Math.max(v,0));parts.push(Math.max(0,base-parts.reduce((a,b)=>a+b,0)));
 const stops=parts.map((v,i)=>{
   const start=current;current+=base?v/base*100:0;
   return palette[i]+' '+start+'% '+current+'%';
 });
 const masked=F.state.privacyMode;
 const ring='<div class="ovring" style="background:'+(base&&!masked?'conic-gradient('+stops.join(',')+')':'#2b445b')+'"><div><span>净支出</span><b>'+money(expense)+'</b></div></div>';
 const info=(label,v,i,share=v)=>'<i style="background:'+palette[Math.min(5,i)]+'"></i><span>'+esc(label)+'</span><b>'+money(v)+'</b><small>'+pct(share,base)+'</small>';
 const line=([label,v],i)=>'<button class="ovcat" data-act="jumpCat" data-cat="'+esc(label)+'">'+info(label,v,i)+'</button>';
 const more=tail.length?'<details><summary class="ovcat">'+info('其余 '+tail.length+' 项 ›',round(tail.reduce((s,[,v])=>s+v,0)),5,parts[5])+'</summary>'+tail.map(x=>line(x,5)).join('')+'</details>':'';
 $('expenseBars').innerHTML=sorted.length?'<div class="ovmix">'+ring+'<div class="ovlist">'+top.map(line).join('')+more+'</div></div>'+(netRefund?'<div class="mini">净退款计入总额，圆环和比例仅按正净支出计算。</div>':''):muted('本月暂无净支出');
 $('expenseDetails').innerHTML=ts.some(t=>F.categories.scope(t.type)==='expense'&&t.subcategory)?
   '<details class="catBreak"><summary>查看二级分类</summary>'+F.categories.breakdown(ts,false,true)+'</details>':'';
}
function assets(){
 const bm=F.ledger.balanceMap(),all=new Map(),total=F.ledger.totalAssets(),db=F.state.db;
 const put=(key,name,item)=>{
   if(!all.has(key))all.set(key,{name,total:0,rows:[]});
   const g=all.get(key);g.rows.push(item);g.total=round(g.total+item.amount);
 };
 for(const a of db.accounts){
   const bank=a.type==='银行卡',name=bank?(a.bank||a.name):a.name;
   const label=(bank?[a.cardAlias,a.cardTail?'尾号 '+a.cardTail:''].filter(Boolean).join(' · ')||'未设尾号':a.name)+(a.status==='disabled'?'（已停用）':'');
   put(bank?'bank:'+name:'acc:'+a.id,name,{label,amount:bm[a.id]||0,id:a.id,bank});
 }
 for(const p of db.investProducts){
   const amount=F.investment.holdingOf(p.id).marketValue;
   if(amount)put('invest','投资持仓',{label:p.name,amount});
 }
 for(const a of [...db.assets,...(db.pastAssets||[])])if((!a.since||a.since<=todayLocal())&&(!a.until||a.until>todayLocal()))put('manual','其他资产',{label:a.name,amount:a.amount});
 const groups=[...all.values()].filter(g=>g.rows.some(r=>r.amount!==0)).sort((a,b)=>b.total-a.total);
 const canShare=total>0&&!groups.some(g=>g.total<0);
 const content=(label,v,extra='')=>'<span>'+esc(label)+extra+'</span><b class="'+(v<0?'red':'')+'">'+money(v)+'</b><small>'+(canShare?pct(v,total):'—')+'</small>';
 const child=r=>r.id?'<button class="ovacc" data-act="traceCard" data-id="'+esc(r.id)+'">'+content(r.label,r.amount)+'</button>':'<div class="ovacc">'+content(r.label,r.amount)+'</div>';
 const group=g=>{
   const first=g.rows[0],bank=first.bank;
   if(first.id&&!bank)return child(first);
   const count=bank?g.rows.length+' 张':g.rows.length+' 项';
   return '<details class="ovbank"'+(bank&&g.rows.length>1&&g.rows.length<=3?' open':'')+'><summary class="ovacc">'+content(g.name,g.total,' <em>'+count+'</em>')+'</summary>'+g.rows.sort((a,b)=>b.amount-a.amount).map(child).join('')+'</details>';
 };
 $('accountBars').innerHTML=groups.length?groups.map(group).join('')+'<div class="ovacc ovtotal"><span>资产合计</span><b>'+money(total)+'</b><small>'+(canShare&&!F.state.privacyMode?'100%':'—')+'</small></div>':muted('暂无非零余额资产');
}
function necessity(ex){
 const rows=['必要','非必要','待判断'].map(n=>[n,F.ledger.sum(ex.filter(t=>(['必要','非必要'].includes(t.necessity)?t.necessity:'待判断')===n))]);
 const total=F.ledger.sum(ex),colors=[palette[1],palette[2],palette[5]];
 const stats=rows.map(([n,v],i)=>'<button data-act="jumpNeed" data-need="'+n+'"><span><i style="background:'+colors[i]+'"></i>'+n+'</span><b>'+money(v)+'</b><small>'+pct(v,total)+'</small></button>').join('');
 const stripes=F.state.privacyMode?'':rows.map(([,v],i)=>'<div style="flex:'+v+';background:'+colors[i]+'"></div>').join('');
 $('necessity').innerHTML=total?'<div class="ovstripe">'+stripes+'</div><div class="ovstats">'+stats+'</div>':muted('本月暂无消费');
}
function dues(){
 const m=F.ledger.selectedMonth(),today=todayLocal();
 const due=F.liabilities.dueList().map(d=>{
   const overdue=!d.paid&&(d.overdue||!d.creditTxId&&d.day>0&&d.day<99&&d.pay>0&&m+'-'+String(d.day).padStart(2,'0')<today);
   return {...d,late:!!overdue};
 }).sort((a,b)=>Number(a.paid)-Number(b.paid)||Number(b.late)-Number(a.late)||a.day-b.day);
 const open=due.filter(d=>!d.paid),done=due.filter(d=>d.paid);
 $('overviewDueTitle').textContent=m+' · '+open.length+' 项待还';
 const row=d=>'<div class="ovdue"><span class="'+(d.late?'red':'muted')+'">'+esc(d.label)+(d.late&&!d.overdue?' · 逾期':'')+'</span><b>'+esc(d.name)+'</b><strong class="'+(d.paid?'green':d.late?'red':'amber')+'">'+(d.paid?'已还':d.pay?money(d.pay):'未设金额')+'</strong>'+(d.creditTxId?'<button data-act="repayCreditTx" data-id="'+esc(d.creditTxId)+'">还款</button>':'')+'</div>';
 $('dueThisMonth').innerHTML=(open.length?open.map(row).join(''):muted('所选月暂无待还计划'))+(done.length?'<details><summary>已还 '+done.length+' 项</summary>'+done.map(row).join('')+'</details>':'');
}
function renderOverview(ts,ex,expense){
 $('viewPeriod').textContent=F.ledger.selectedMonth()+' · 收支按月统计，资产负债为当前值';
 spending(ts,expense);assets();necessity(ex);dues();
 const map=F.ledger.accountNameMap();
 $('recent').innerHTML=F.charts.table(F.ledger.sortedTxDesc().filter(t=>t.date<=todayLocal()).slice(0,5),[
   [t=>esc(F.models.txStamp(t)),'日期'],['type','类型'],[t=>esc(F.categories.path(t)),'分类'],
   [t=>esc(t.item||t.merchant||'—')+F.credit.creditStatusTag(t),'说明'],
   [t=>esc((map[t.accountId]||(t.creditLiabilityId?'信用挂账':'—'))+(t.toAccountId?' → '+(map[t.toAccountId]||'—'):'')),'账户'],
   [F.ledger.displayAmount,'金额','num'],[F.ledger.afterBalance,'交易后余额','num']
 ]);
 const debts=new Map();
 for(const l of F.ledger.openDebts())debts.set(l.type,round((debts.get(l.type)||0)+l.remaining));
 $('debtSnapshot').innerHTML=[...debts].sort((a,b)=>b[1]-a[1]).map(([key,v])=>'<button class="ovacc" data-act="jumpLiabType" data-type="'+esc(key)+'"><span>'+esc(key)+'</span><b>'+money(v)+'</b><small>查看 ›</small></button>').join('')||muted('暂无未结清负债');
}
F.dashboard=Object.freeze({bind,renderOverview});
})(window.FinanceOS);

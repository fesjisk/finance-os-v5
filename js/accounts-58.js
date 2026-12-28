(function (F) {
'use strict';
const { $, esc, money, num, round, showToast, todayLocal, uid, validDay } = F.utils;

function renderAccounts(){
  bankTotals();statement();
  $('accountTotal').textContent=money(F.ledger.totalAccountBalance());
  $('accountCount').textContent=F.state.db.accounts.filter(function(a){return a.status==='active'}).length;
  $('manualAssetValue').textContent=money(F.ledger.totalManualAssets());
  if(!F.state.db.accounts.length){$('accountTable').innerHTML='<div class="empty">还没有账户，先添加银行卡、微信、支付宝、现金等</div>'}
  else{
    var bm=F.ledger.balanceMap();
    var rows=F.state.db.accounts.map(function(a){
      var bal=bm[a.id]||0;var isOff=a.status==='disabled';
      return '<tr>'+(isOff?'<td style="opacity:0.5"><span class="tag off">已停用</span> '+esc(a.name)+'</td>':'<td>'+esc(a.name)+'</td>')+
        '<td><span class="tag">'+esc(a.type)+'</span></td>'+
        '<td class="num '+(isOff?'muted':'')+'">'+money(a.initialBalance)+'</td>'+
        '<td class="num '+(isOff?'muted':(bal<0?'red':'green'))+'">'+money(bal)+'</td>'+
        '<td style="white-space:nowrap"><button class="primary" data-act="traceCard" data-id="'+esc(a.id)+'">对账</button> '+
        (a.type==='银行卡'?'<button data-act="editCard" data-id="'+esc(a.id)+'">改标识</button> ':'')+
        '<button data-act="adjust" data-id="'+esc(a.id)+'">校准</button> '+
        (isOff?'<button data-act="toggleAcc" data-id="'+esc(a.id)+'">启用</button>':'<button class="warn" data-act="toggleAcc" data-id="'+esc(a.id)+'">停用</button>')+
        ' <button class="danger" data-act="delAcc" data-id="'+esc(a.id)+'">删除</button></td></tr>';
    }).join('');
    $('accountTable').innerHTML='<div style="overflow:auto"><table><thead><tr><th>账户</th><th>类型</th><th>初始余额</th><th>当前余额</th><th>操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
  }
  var adj=F.ledger.sortedAdjDesc().slice(0,20);
  $('adjustTable').innerHTML=adj.length?F.charts.table(adj,[
    ['date','日期'],
    [function(r){var a=F.state.db.accounts.find(function(x){return x.id===r.accountId});return esc(a?a.name:'（已删除）')},'账户'],
    [function(r){return (r.amount>0?'+':'')+money(r.amount)},'调整金额','num'],
    [function(r){return esc(r.note||'')},'备注']
  ]):'<div class="empty">暂无余额调整记录</div>';
}


function refreshAccountSelects(){
  var activeAccs=F.state.db.accounts.filter(function(a){return a.status==='active'});
  const editing=F.state.editingTxId?F.models.Store.findTx(F.state.editingTxId):null;
  const history=F.state.db.accounts.filter(a=>a.status==='disabled'&&editing&&(a.id===editing.accountId||a.id===editing.toAccountId));
  var sig=JSON.stringify([...activeAccs,...history].map(a=>[a.id,a.name,a.status]));
  if(sig===F.state._accSig)return;
  F.state._accSig=sig;
  var opts='<option value="">请选择账户</option>'+activeAccs.map(function(a){return '<option value="'+esc(a.id)+'">'+esc(a.name)+'</option>'}).join('');
  function keep(sel){
    const extra=sel.id==='rAccount'?[]:history;
    var cur=sel.value;sel.innerHTML=opts+extra.map(a=>'<option value="'+esc(a.id)+'">'+esc(a.name)+'（已停用）</option>').join('');
    if(cur&&activeAccs.concat(extra).some(function(a){return a.id===cur}))sel.value=cur;else sel.value='';
  }
  ['tAccount','tToAccount','rAccount'].forEach(function(id){var sel=$(id);if(sel)keep(sel)});
}


function adjustAccount(id){
  var a=F.state.db.accounts.find(function(x){return x.id===id});if(!a)return;
  var cur=F.ledger.accountBalance(id);
  var shown=F.state.privacyMode?'****':cur.toFixed(2);
  var def=F.state.privacyMode?'':cur.toFixed(2);
  var input=prompt('账户「'+a.name+'」当前系统余额：'+shown+'\n请输入实际余额（元）：',def);
  if(input===null)return;
  if(!/^-?\d+(\.\d{1,2})?$/.test(input.trim()))return alert('请填写有效余额');var target=num(input,cur);var diff=round(target-cur);
  if(Math.abs(diff)<0.005){alert('余额一致，无需调整');return}
  if(!confirm('将生成一笔余额调整：'+(diff>0?'+':'')+diff.toFixed(2)+' 元。继续？'))return;
  F.state.db.adjustments.push({id:uid(),accountId:id,date:todayLocal(),time:new Date().toTimeString().slice(0,8),amount:diff,note:'余额调整'});
  F.database.save();
}
function toggleAccount(id){var a=F.state.db.accounts.find(function(x){return x.id===id});if(!a)return;a.status=a.status==='active'?'disabled':'active';F.database.save()}
function delAccount(id){
  var a=F.state.db.accounts.find(function(x){return x.id===id});if(!a)return;
  var used=F.state.db.transactions.some(function(t){return t.accountId===id||t.toAccountId===id})
        ||F.state.db.investCashFlows.some(function(f){return f.accountId===id})
        ||F.state.db.investPlans.some(function(p){return p.accountId===id});
  if(used||F.state.db.adjustments.some(a=>a.accountId===id)||F.state.db.repayments.some(r=>r.accountId===id)||F.state.db.investProducts.some(p=>p.accountId===id)){alert('账户「'+a.name+'」已有交易、校准、还款或投资引用，不能直接删除。\n你可以选择「停用」它。');return}
  if(!confirm('确定彻底删除账户「'+a.name+'」？'))return;
  F.state.db.accounts=F.state.db.accounts.filter(function(x){return x.id!==id});F.database.save();
}

let editing='',focusTx='',traceLimit=80;
function cardFields(){
 const card=$('accType').value==='银行卡';
 $('cardFields').hidden=!card;
 $('accNameLabel').textContent=card?'银行名称 *':'账户名称 *';
 $('accName').placeholder=card?'例如：中国建设银行':'例如：微信零钱';
}
function resetCard(){
 editing='';
 for(const id of ['accName','accInit','accNote','cardTail','cardAlias'])$(id).value='';
 $('accType').disabled=$('accountSince').disabled=$('accInit').disabled=false;
 $('accountSince').value=todayLocal();
 $('cancelCard').hidden=true;$('addAccount').textContent='添加账户';$('accFormTitle').textContent='新增账户';
 cardFields();
}
function editCard(id){
 const a=F.state.db.accounts.find(a=>a.id===id);if(!a)return;
 editing=id;
 $('accType').value=a.type;$('accType').disabled=true;cardFields();
 $('accName').value=a.bank||a.name;
 $('cardAlias').value=a.cardAlias||'';$('cardTail').value=a.cardTail||'';
 $('accNote').value=a.note;$('accountSince').value=a.opened;
 $('accInit').value='';$('accountSince').disabled=$('accInit').disabled=true;
 $('cancelCard').hidden=false;$('addAccount').textContent='保存标识';$('accFormTitle').textContent='修改银行卡标识 · 保留余额和流水';
 $('accName').focus();
}
function addAccount(){
 const base=$('accName').value.trim(),type=$('accType').value||'银行卡',card=type==='银行卡';
 const tail=card?$('cardTail').value.trim():'',alias=card?$('cardAlias').value.trim():'';
 if(!base)return alert(card?'请填写银行名称':'请填写账户名称');
 if(card&&/\d{12,}/.test((base+alias).replace(/[ -]/g,'')))return alert('请勿填写完整卡号，只需填写尾号。');
 if(tail&&!/^\d{4}$/.test(tail))return alert('尾号应为 4 位数字，可留空。');
 const name=[base,alias,tail?'尾号 '+tail:''].filter(Boolean).join(' · ');
 const rest=F.state.db.accounts.filter(a=>a.id!==editing);
 if(rest.some(a=>a.name===name||a.formerNames?.includes(name)))return alert(card?'已有同名账户或旧名称，请填写另一张卡的尾号或别名，避免旧账单匹配错误。':'已存在同名账户');
 if(card&&tail&&rest.some(a=>a.type==='银行卡'&&(a.bank||a.name)===base&&a.cardTail===tail)){
   if(!alias)return alert('这家银行已有相同尾号。如为不同的卡，请填写别名。');
   if(!confirm('这家银行已有相同尾号。请确认是另一张卡，以免重复计算余额。'))return;
 }
 const fields={name,bank:card?base:'',cardTail:tail,cardAlias:alias,note:$('accNote').value.trim()};
 if(editing){
   const old=F.state.db.accounts.find(a=>a.id===editing);if(!old)return resetCard();
   if(name!==old.name)old.formerNames=[...new Set([...(old.formerNames||[]),old.name])].filter(n=>n!==name);
   Object.assign(old,fields);
 }else{
   if(!validDay($('accountSince').value||todayLocal()))return alert('请核对初始余额日期');
   const raw=$('accInit').value.trim();
   if(raw&&!/^\d{1,11}(?:\.\d{1,2})?$/.test(raw))return alert('初始余额请填写非负金额，最多两位小数。');
   F.models.Store.addAccount({...fields,opened:$('accountSince').value||todayLocal(),type,initialBalance:num(raw,0)});
 }
 const message=editing?'已更新标识，原账户余额和流水保留':'账户已添加';
 resetCard();F.database.save();showToast(message,'success');
}
function bankTotals(){
 const banks=new Map();
 for(const a of F.state.db.accounts){
   if(a.type!=='银行卡')continue;
   const bank=a.bank||a.name;
   if(!banks.has(bank))banks.set(bank,{count:0,total:0});
   const row=banks.get(bank);row.count++;row.total+=F.ledger.accountBalance(a.id);
 }
 $('bankTotals').innerHTML=[...banks].map(([bank,r])=>'<div class="bankRow"><span>'+esc(bank)+' <small class="muted">'+r.count+' 张</small></span><b>'+money(round(r.total))+'</b></div>').join('');
 $('bankPanel').hidden=!banks.size;
}
function fillAccounts(id,first){
 const el=$(id),prev=el.value,rows=F.state.db.accounts;
 const opts=(first?'<option value="">全部账户</option>':'')+rows.map(a=>'<option value="'+esc(a.id)+'">'+esc(a.name)+(a.status==='disabled'?'（已停用）':'')+'</option>').join('');
 if(el.dataset.options!==opts){
   el.innerHTML=opts;el.dataset.options=opts;
   el.value=rows.some(a=>a.id===prev)?prev:first?'':rows[0]?.id||'';
 }
}
function traceCard(id,tx){
 fillAccounts('traceSelect',false);$('traceSelect').value=id;
 focusTx=tx||'';traceLimit=80;$('realBalance').value='';
 statement();
 if(F.app.currentTab()!=='accounts')F.app.switchTab('accounts','tracePanel');
 else $('tracePanel').scrollIntoView({block:'start',behavior:'smooth'});
}
function compare(){
 const raw=$('realBalance').value.trim(),el=$('traceDiff');
 if(!raw||F.state.privacyMode){el.textContent='';return}
 if(!/^-?\d{1,11}(\.\d{1,2})?$/.test(raw)){el.textContent='请输入最多两位小数的金额';return}
 const delta=round(Number(raw)-F.ledger.accountBalance($('traceSelect').value));
 el.textContent=delta===0?'实际余额与账本一致':('账本比实际余额'+(delta>0?'少 ':'多 ')+money(Math.abs(delta)));
 el.className=delta?'amber':'green';
}
function statement(){
 fillAccounts('traceSelect',false);
 const id=$('traceSelect').value,acc=F.state.db.accounts.find(a=>a.id===id);
 $('tracePanel').hidden=!acc;if(!acc)return;
 const today=todayLocal(),names=F.ledger.accountNameMap();
 const list=F.ledger.chronology().rows.get(id).filter(e=>e.date<=today).reverse();
 const selected=e=>e.kind==='adjust'?('adjust:'+e.source.id)===focusTx:e.kind==='tx'&&e.source.id===focusTx;
 const idx=focusTx?list.findIndex(selected):-1;
 if(idx<0)focusTx='';
 const start=idx<0?0:Math.max(0,idx-2),show=list.slice(start,start+traceLimit);
 let plus=0,minus=0,prior=0;
 for(const e of list){
   if(e.kind==='opening')continue;
   if(e.d>0)plus+=e.d;else minus-=e.d;
   if(acc.opened&&e.date<acc.opened)prior++;
 }
 $('traceSummary').innerHTML=[['初始余额',acc.opened>today?0:acc.initialBalance],['累计入账',plus],['累计扣款',minus],['当前余额',F.ledger.accountBalance(id)]].map(([n,v])=>'<div><span class="mini">'+n+'</span><b>'+money(round(v))+'</b></div>').join('');
 $('traceWarn').textContent=prior?'有 '+prior+' 笔变动早于初始余额生效日，仍按旧账本计入。若初始余额已包含它们，请核对是否重复记账。':'';
 $('traceHome').hidden=!focusTx;$('traceMore').hidden=start+show.length>=list.length;
 $('traceCount').textContent='截至 '+today+' · 共 '+list.length+' 条'+(focusTx?' · 已定位所选记录':'');
 $('realBalance').hidden=F.state.privacyMode;if(F.state.privacyMode||$('realBalance').dataset.acc!==id)$('realBalance').value='';$('realBalance').dataset.acc=id;compare();
 const describe=e=>{
   const t=e.source;
   if(e.kind==='opening')return '初始余额';
   if(e.kind==='adjust')return '校准 · '+(t.note||'余额调整');
   if(e.kind==='invest')return '投资 · '+(t.note||(e.d<0?'申购':'赎回'));
   if(F.ledger.repaymentOf(t)||t.creditRepayTx)return '还款扣款 · '+(t.item||'负债');
   if(t.type==='转账')return (e.d<0?'转至 '+(names[t.toAccountId]||'其他账户'):'来自 '+(names[t.accountId]||'其他账户'))+(t.item?' · '+t.item:'');
   return [t.type,t.item||t.category,t.merchant].filter(Boolean).join(' · ');
 };
 $('traceRows').innerHTML=F.charts.table(show,[
   [e=>esc(e.date||'期初')+(e.time?'<div class="mini">'+esc(e.time)+'</div>':''),'日期 / 时间'],
   [e=>(selected(e)?'<span class="tag ok">所选</span> ':'')+esc(describe(e))+(e.kind!=='opening'&&e.date<acc.opened?' <span class="amber">早于期初</span>':''),'资金变动'],
   [e=>money(e.before),'变动前','num'],
   [e=>'<b class="'+(e.d<0?'red':'green')+'">'+(e.d<0?'−':'+')+money(Math.abs(e.d))+'</b>','变动金额','num'],
   [e=>'<b class="'+(e.after<0?'red':'cyan')+'">'+money(e.after)+'</b>','变动后','num']
 ]);
}
function bindCards(){
 cardFields();$('accType').addEventListener('change',cardFields);
 $('cancelCard').onclick=resetCard;
 $('traceSelect').addEventListener('change',()=>{focusTx='';traceLimit=80;$('realBalance').value='';statement()});
 $('realBalance').addEventListener('input',compare);
 $('traceHome').onclick=()=>{focusTx='';traceLimit=80;statement()};
 $('traceMore').onclick=()=>{traceLimit+=100;statement()};
 $('traceTransactions').onclick=()=>{
   F.transactions.clearTxFilter();$('filterAccount').value=$('traceSelect').value;
   F.app.switchTab('transactions','txTable');F.transactions.renderTx();
 };
}
F.accounts = Object.freeze({
  fillAccounts, bindCards, editCard, traceCard, statement,
  addAccount,
  adjustAccount,
  delAccount,
  refreshAccountSelects,
  renderAccounts,
  toggleAccount
});
})(window.FinanceOS);

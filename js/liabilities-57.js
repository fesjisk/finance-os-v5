(function (F) {
'use strict';
const { $, esc, money, num, round, showToast, todayLocal, uid, validDay } = F.utils;

// 自定义还款：本金与预计利息分开记账，只使用用户填写的账单金额。
// 金额计算均以分为单位；分拆、撤销均由原始本金和实际还款记录重算。
const CUSTOM='自定义还款';
const customLabels={normal:'正常还款',partial:'部分提前还款',close:'提前结清'};
function customLoan(l){return l?.repayMethod===CUSTOM}
function cAssert(ok,message){if(!ok)throw Error(message)}
function toFen(v){
  const n=Number(v);
  cAssert(Number.isFinite(n)&&n>=0&&n<=1e13&&round(n)===n,'请填写非负金额，最多两位小数。');
  return Math.round(n*100);
}
function customRows(l){return F.state.db.repayments.filter(r=>r.liabilityId===l.id)}
function customLedger(l,records=customRows(l)){
  let principal=toFen(l.customOpening),interest=toFen(l.customInterest),pending=0,paid=0,paidInterest=0;
  let settled=false,previous='',poolExpense=null;
  const rows=[];
  for(const item of records){
    const r={...item};
    const cash=toFen(r.amount);
    cAssert(!settled&&cash>0,'已结清的贷款不能继续还款。');
    cAssert(r.date>=previous&&(!l.startDate||r.date>=l.startDate),'还款日期须按实际先后顺序，且不早于贷款起始日。');
    previous=r.date;
    const mode=r.customMode;
    cAssert(['normal','partial','close'].includes(mode)&&!r.creditRepay,'自定义还款记录类型无效。');
    r.pooled=0;
    if(mode==='close'){
      cAssert(!pending||poolExpense===r.asExpense,'合并结清时请使用和待拆分还款一致的支出口径，或先补录本金。');
      const charges=cash+pending-principal;
      cAssert(charges>=0,'结清金额不足以覆盖未还本金，请核对金额或选择部分提前还款。');
      r.pooled=pending/100;
      r.principal=principal/100;
      r.interest=charges/100;
      r.unsplit=false;
      principal=interest=pending=0;
      paidInterest+=charges;
      settled=true;
    }else if(r.unsplit){
      cAssert(mode==='normal'&&cash<=principal+interest-pending,'还款超过预计剩余金额，若已还清请用提前结清。');
      cAssert(!pending||poolExpense===r.asExpense,'请先拆分之前的还款，或选用相同的支出口径。');
      r.principal=0;r.interest=0;pending+=cash;poolExpense=r.asExpense;
    }else{
      const p=toFen(r.principal);
      cAssert(p<=cash&&p<=principal,'本次本金不能大于扣款金额或剩余本金。');
      cAssert(mode!=='partial'||(!pending&&p>0&&p<principal),'部分提前还款须先补齐待拆分记录，并偿还部分本金。全额还清请选提前结清。');
      const cost=cash-p;
      r.interest=cost/100;
      principal-=p;paidInterest+=cost;
      interest=mode==='partial'&&r.newInterest!=null?toFen(r.newInterest):Math.max(0,interest-cost);
      cAssert(principal+interest>=pending,'当前剩余金额不足，请核对待拆分的还款。');
      if(!principal){
        cAssert(!pending&&!interest,'仍有待拆分金额或预计利息。若平台确认已还清，请选择提前结清。');
        settled=true;
      }
    }
    paid+=cash;rows.push(r);
  }
  const delta=toFen(l.customInterest)-paidInterest-interest;
  return {rows,principal:principal/100,interest:interest/100,pending:pending/100,paid:paid/100,paidInterest:paidInterest/100,
    remaining:(principal+interest-pending)/100,saved:Math.max(0,delta)/100,extra:Math.max(0,-delta)/100,settled};
}
function customSummary(l){
  const map=F.state._cache.customLoans||(F.state._cache.customLoans=new Map());
  if(!map.has(l.id))map.set(l.id,customLedger(l));
  return map.get(l.id);
}
function customStats(){
  const all=F.state.db.liabilities.filter(customLoan);
  let interest=0,pending=0,remainder=0,saved=0;
  for(const l of all){
    const s=customSummary(l);
    interest+=toFen(s.interest);pending+=toFen(s.pending);remainder+=toFen(s.remaining);saved+=toFen(s.saved);
  }
  return {count:all.length,interest:interest/100,pending:pending/100,remainder:remainder/100,saved:saved/100};
}
function customMetric(label,value,cls=''){
  return '<div><span>'+label+'</span><b class="'+cls+'">'+value+'</b></div>';
}
function renderCustomTotals(){
  const s=customStats();
  const hint=s.pending?'有 '+money(s.pending)+' 已扣款待拆分。预计剩余还款已扣除该金额；总负债和净资产暂按拆分前本金计算。':'未发生的预计利息不计入总负债。';
  const summary='<div class="customMetrics">'+
    customMetric('总负债'+(s.pending?' · 待核实':''),money(F.ledger.totalDebt()),'red')+
    customMetric('预计剩余利息',s.pending?'待拆分':money(s.interest),'amber')+
    customMetric('预计剩余还款',money(s.remainder),'cyan')+
    customMetric('累计节省利息',money(s.saved),'green')+
    '</div><div class="mini">总负债包含全部项目，其他三项仅统计自定义贷款。'+hint+'</div>';
  for(const id of ['customHome','customTotals']){
    $(id).hidden=!s.count;
    $(id).innerHTML=s.count?summary:'';
  }
  $('customPending').hidden=!s.pending;
  $('customPending').textContent=s.pending?hint:'';
}
function customEntrySummary(l){
  const s=customSummary(l);
  const metric=(a,b)=>customMetric(a,money(b));
  const unresolved=s.rows.filter(r=>r.unsplit);
  return '<section class="customBox"><div class="customTitle"><strong>'+esc(l.name)+'</strong><span class="tag '+(s.settled?'ok':'')+'">'+(s.settled?'已结清':s.pending?'待拆分':'还款中')+'</span></div>'+
    '<div class="customMetrics">'+metric('登记本金',l.customOpening)+metric('原预计利息',l.customInterest)+metric('累计实还',s.paid)+metric('已确认利息 / 费用',s.paidInterest)+
    customMetric('剩余本金',s.pending?'待拆分':money(s.principal))+customMetric('预计剩余利息',s.pending?'待拆分':money(s.interest))+
    customMetric('预计剩余还款',money(s.remaining),'cyan')+
    customMetric(s.extra?'超出原预计':'累计节省利息',money(s.extra||s.saved),s.extra?'amber':'green')+'</div>'+
    (s.pending?'<p class="amber">已还 '+money(s.pending)+' 待拆分。补录后会更新本金与利息，不再扣款。</p>':'')+
    (unresolved.length&&s.settled?'<p class="mini">结清时已合并核算未拆分还款，补录历史本金可细分每笔利息。</p>':'')+
    '<div class="actions">'+(s.settled?'':Object.entries(customLabels).map(([k,v])=>'<button class="'+(k==='normal'?'primary':'')+'" data-act="customPay" data-id="'+esc(l.id)+'" data-kind="'+k+'">'+v+'</button>').join(''))+
    unresolved.map(r=>'<button data-act="editRepay" data-id="'+esc(r.id)+'">补录本金 · '+esc(r.date)+' '+money(r.amount)+'</button>').join('')+
    (s.rows.length?'<button data-act="delRepay" data-id="'+esc(s.rows.at(-1).id)+'">撤销最近还款</button>':'')+'</div></section>';
}
function renderCustomList(){
  const loans=F.state.db.liabilities.filter(customLoan);
  $('customList').hidden=!loans.length;
  $('customList').innerHTML=loans.map(customEntrySummary).join('');
}

function syncCustomEntry(){
  const enabled=$('lMethod').value===CUSTOM;
  $('customSetup').hidden=!enabled;
  for(const id of ['lRateWrap','fixedTip','lTotalWrap','lPaidWrap','lMonthlyWrap','lBillWrap','lDueWrap','lEndWrap','lRemainingWrap'])$(id).hidden=enabled;
  if(!enabled)return;
  const initial=$('lPrincipal').value;
  $('customInitial').textContent=initial!==''&&$('lEstimate').value!==''?
    '预计总还款 '+money(round(num(initial)+num($('lEstimate').value)))+' · 本金和预计利息分别记录。':'填写平台显示的预计总利息，免息填 0。无需年利率或期数。';
}
function activateCustom(){
  $('lMethod').value=CUSTOM;
  if(!F.state.editingLid&&$('lType').value==='信用卡')$('lType').value='消费贷';
  syncCustomEntry();$('lName').focus();
}
function configureCustom(data,prev){
  const records=prev?customRows(prev):[];
  if(!customLoan(data)){
    cAssert(!customLoan(prev)||!records.length,'自定义贷款已有还款，请先撤销关联还款再更换方式。');
    if(customLoan(prev)){data.customOpening=undefined;data.customInterest=undefined}
    return;
  }
  cAssert($('lEstimate').value!==''&&data.principal>0,'请填写本金及预计总利息，免息填 0。');
  toFen(data.principal);
  const estimated=toFen($('lEstimate').value)/100;
  cAssert(!prev||!F.state.db.transactions.some(t=>t.creditLiabilityId===prev.id),'已有关联挂账，请使用单独的贷款项目。');
  cAssert(!records.length||customLoan(prev),'原项目已有还款记录，不能直接改变其计息方式。');
  if(records.length){
    cAssert(prev.principal===data.principal&&prev.customInterest===estimated,'已有还款，请保留最初本金和预计利息，或撤销还款后再改。');
  }
  Object.assign(data,{customOpening:data.principal,customInterest:estimated,remaining:records.length?prev.remaining:data.principal,
    annualRate:0,monthlyPayment:0,paidPeriods:0,totalPeriods:0,billDay:'',dueDay:'',endDate:''});
}
function currentCustomForm(l){
  const old=F.state.editingRepayId?F.state.db.repayments.find(r=>r.id===F.state.editingRepayId):null;
  const mode=$('customMode').value,raw=$('rPrincipal').value,rev=$('customRevised').value;
  const amount=toFen($('rAmount').value)/100;
  cAssert(amount>0,'请输入平台实际扣款金额。');
  const unsplit=mode==='normal'&&raw==='';
  const principal=mode==='close'||unsplit?0:raw===''?amount:toFen(raw)/100;
  const row={id:old?.id||'',liabilityId:l.id,accountId:$('rAccount').value,date:$('rDate').value,amount,principal,interest:0,
    actualDeducted:amount,periods:0,countPeriod:false,asExpense:$('rAsExpense').checked,txId:old?.txId||'',note:$('rNote').value.trim(),
    customMode:mode,unsplit,newInterest:mode==='partial'&&rev!==''?toFen(rev)/100:null};
  const list=customRows(l);
  const i=old?list.findIndex(x=>x.id===old.id):list.length;
  cAssert(i>=0,'原还款记录已变更，请重新打开。');
  if(i<list.length-1)cAssert(old.unsplit&&mode==='normal'&&!unsplit&&row.amount===old.amount&&row.date===old.date&&row.accountId===old.accountId&&row.asExpense===old.asExpense,
    '这笔还款已有后续记录，当前只能补录本金，其他项目请从最后一笔开始修改。');
  list[i]=row;
  const result=customLedger(l,list);
  return {old,result,row:result.rows[i]};
}
function showCustomQuote(){
  const l=F.models.Store.findLiability($('rLiability').value);
  if(!customLoan(l))return;
  const mode=$('customMode').value,close=mode==='close';
  $('customRevision').hidden=mode!=='partial';
  $('rPrincipal').readOnly=close;
  $('repayPrincipalLabel').textContent=close?'结清本金（自动）':mode==='partial'?'偿还本金（留空视为全额本金）':'其中本金（可稍后补录）';
  $('repayAmountLabel').textContent=close?'平台实际结清金额（元）':'实际还款金额（元）';
  $('rInterest').placeholder='待拆分';
  $('customExplain').textContent=close?'按实际结清金额核算，剩余预计利息清零。如有待拆分款项，将合并计算。':
    mode==='partial'?'本金单独扣减。若平台更新了预计剩余利息，请填写新金额。留空保留原估算并扣除本次利息。':
    '只填实际还款金额也可保存。填入本金后，差额自动计作利息。';
  const box=$('customQuote');
  try{
    const {result:s,row:r,old}=currentCustomForm(l);
    if(close)$('rPrincipal').value=r.principal.toFixed(2);
    $('rInterest').value=r.unsplit?'':r.interest.toFixed(2);
    box.textContent=(old?'替换原记录，不重复扣款。':'')+(r.pooled?'合并此前待拆分 '+money(r.pooled)+' 核算本金和利息。':'')+
      (s.pending?'待拆分 '+money(s.pending):'还款后本金 '+money(s.principal)+' · 预计剩余利息 '+money(s.interest))+
      ' · 预计剩余还款 '+money(s.remaining)+(s.extra?' · 超出原预计 '+money(s.extra):' · 累计节省 '+money(s.saved));
  }catch(err){
    if(close)$('rPrincipal').value='';
    $('rInterest').value='';box.textContent=err.message;
  }
}
let customActive='';
function syncCustomPayment(force=false){
  const l=F.models.Store.findLiability($('rLiability').value);
  const active=customLoan(l);
  const old=F.state.editingRepayId?F.state.db.repayments.find(r=>r.id===F.state.editingRepayId):null;
  const key=active?l.id+'|'+(F.state.editingRepayId||''):'';
  $('customPayment').hidden=!active;
  $('customRevision').hidden=!active;
  $('rCountLabel').hidden=active;
  $('rLiability').disabled=!!(old&&old.customMode);
  $('repayAllBtn').textContent=active?'提前结清':'一键还清';
  if(!active){
    if(customActive&&!old)for(const id of ['rAmount','rPrincipal','rInterest','rNote'])$(id).value='';
    customActive='';$('rPrincipal').readOnly=false;$('rInterest').placeholder='';
    $('repayPrincipalLabel').textContent='其中本金（元，留空等于金额）';$('repayAmountLabel').textContent='还款金额（元）';
    syncRepayPeriodWrap();return;
  }
  if(force||key!==customActive){
    customActive=key;$('customMode').value=old?.customMode||'normal';
    $('customRevised').value=old?.newInterest??'';
    if(!old){
      for(const id of ['rAmount','rPrincipal','rInterest','rNote'])$(id).value='';
      $('rAsExpense').checked=l.repayAsExpense!==false;
      $('rDate').value=todayLocal();
    }else if(old.unsplit)$('rPrincipal').value='';
  }
  $('rPeriodsWrap').style.display='none';
  showCustomQuote();
}
function switchCustomMode(){
  $('rPrincipal').value='';$('customRevised').value='';
  showCustomQuote();
}
function startCustomPayment(id,kind){
  if(F.state.editingRepayId)return alert('请先保存或取消当前还款修改。');
  $('rLiability').value=id;syncRepayHint();syncCustomPayment(true);
  $('customMode').value=kind;switchCustomMode();
  $('repayPanel').scrollIntoView({block:'center',behavior:'smooth'});
  $('rAmount').focus({preventScroll:true});
}
function bookCustomPayment(l){
  try{
    const {old,result,row}=currentCustomForm(l);
    cAssert(validDay(row.date),'请填写不晚于今天的还款日期。');
    cAssert(F.state.db.accounts.some(a=>a.id===row.accountId),'请选择付款账户。');
    cAssert(!F.state.editingRepayId||old?.customMode,'原记录已变化，请重新选择。');
    if(old)cAssert(old.liabilityId===l.id,'不能跨贷款修改还款。');
    if(row.customMode!=='normal'||row.unsplit){
      const message=[l.name+' · '+customLabels[row.customMode],(old?'修改后本笔金额 ':'本次扣款 ')+money(row.amount),
        row.unsplit?'本金与利息待拆分。':(row.pooled?'合并此前待拆分 '+money(row.pooled)+' 后，':'')+'本金 '+money(row.principal)+'，利息 / 费用 '+money(row.interest),
        '预计剩余还款 '+money(result.remaining),result.extra?'超出原预计 '+money(result.extra):'累计节省利息 '+money(result.saved)];
      if(!confirm(message.join('\n')+'\n确认登记？'))return;
    }
    if(!old){row.id=uid();row.txId=uid()}
    const updates=[];
    for(const r of result.rows){
      const original=F.state.db.repayments.find(v=>v.id===r.id);
      if(original&&r!==row&&r.interest===original.interest&&r.principal===original.principal&&r.pooled===original.pooled)continue;
      const tx=original?F.models.Store.findTx(original.txId):null;
      if(original)cAssert(tx&&F.ledger.repaymentOf(tx)?.id===r.id,'未找到唯一关联的扣款流水，请先核对原记录。');
      const charge=r.asExpense?r.amount:r.interest;
      const entry=F.models.normTx({id:r.txId,date:r.date,time:F.utils.postingTime(r.date,tx),type:charge?'支出':'转账',category:F.categories.role('金融支出'),item:'还款：'+l.name,merchant:l.creditor||'',
        amount:charge||r.amount,accountId:r.accountId,qty:1,payment:'其他',necessity:'必要'});
      F.categories.include([entry]);
      updates.push({original,tx,entry,r});
    }
    for(const {original,tx,entry,r} of updates){
      if(original){Object.assign(original,r);F.state.db.transactions[F.state.db.transactions.indexOf(tx)]=entry}
      else{F.state.db.transactions.push(entry);F.models.Store.addRepayment(r)}
    }
    l.remaining=result.principal;
    F.state.invalidateCaches();resetRepayForm();F.database.save();
    showToast(old?'已更新还款，未重复扣款':result.settled?'已结清，后续预计利息已清零':'还款已登记','success');
  }catch(err){alert(err.message)}
}
function undoCustom(l,r){
  const rows=customRows(l);
  if(rows.at(-1)?.id!==r.id)return alert('后续还款依赖这笔记录，请先撤销最近一笔还款。');
  if(!confirm('撤销「'+l.name+'」最近一笔 '+money(r.amount)+' 的还款？将恢复账户余额、本金、预计利息和节省金额。'))return;
  const before=customLedger(l,rows.slice(0,-1));
  F.state.db.repayments=F.state.db.repayments.filter(x=>x.id!==r.id);
  F.state.db.transactions=F.state.db.transactions.filter(t=>t.id!==r.txId);
  l.remaining=before.principal;
  F.state.invalidateCaches();resetRepayForm();F.database.save();showToast('已恢复还款前的账本','success');
}
function validateCustomBook(book,fail){
  const ids=new Set(book.liabilities.filter(customLoan).map(l=>l.id));
  for(const r of book.repayments){
    if(r.customMode&&!ids.has(r.liabilityId))fail('自定义还款缺少贷款项目');
  }
  for(const l of book.liabilities.filter(customLoan)){
    if(l.principal!==l.customOpening||!(l.principal>0)||!Number.isFinite(l.customInterest))fail('自定义贷款本金或利息无效');
    if(book.transactions.some(t=>t.creditLiabilityId===l.id))fail('自定义贷款不能关联信用挂账');
    const rows=book.repayments.filter(r=>r.liabilityId===l.id);
    const result=customLedger(l,rows);
    if(result.principal!==l.remaining)fail('自定义贷款本金与还款记录不一致');
    result.rows.forEach((r,i)=>{
      const saved=rows[i];
      if(saved.principal!==r.principal||saved.interest!==r.interest||saved.pooled!==r.pooled||
        typeof saved.unsplit!=='boolean'||saved.unsplit!==r.unsplit||!Number.isFinite(saved.pooled)||
        (saved.newInterest!=null&&!Number.isFinite(saved.newInterest)))fail('自定义还款拆分不匹配');
    });
  }
}
function bindCustom(){
  $('customStart').onclick=activateCustom;
  for(const id of ['lMethod','lPrincipal','lEstimate'])for(const evt of ['input','change'])$(id).addEventListener(evt,syncCustomEntry);
  $('customMode').onchange=switchCustomMode;
  for(const id of ['rDate','rAmount','rPrincipal','rAsExpense','customRevised','rAccount'])for(const evt of ['input','change'])$(id).addEventListener(evt,showCustomQuote);
  syncCustomEntry();
}

function addRepay(){
 const l=F.models.Store.findLiability($('rLiability').value),old=F.state.editingRepayId?F.state.db.repayments.find(r=>r.id===F.state.editingRepayId):null;
 if(!l)return alert('请选择负债项目');
 if(F.state.editingRepayId&&(!old||old.creditRepay))return alert('无法修改这笔还款');
 let from=old&&F.models.Store.findLiability(old.liabilityId);
 if(old&&!from)return alert('原负债不存在');
 if(customLoan(l))return bookCustomPayment(l);
 if(old?.customMode)return alert('自定义还款不可跨项目修改。');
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
 const payTime=F.utils.postingTime(date,old&&F.models.Store.findTx(old.txId));
 if(old){
 from.remaining=round(from.remaining+old.principal);
 from.paidPeriods=Math.max(0,num(from.paidPeriods)-repayPeriodsOf(old));
 if(old.txId)F.state.db.transactions=F.state.db.transactions.filter(t=>t.id!==old.txId)
 }
 l.remaining=round(available-principal);l.paidPeriods=before+periods;
 let exp=asExpense?amount:interest;
 const tx=F.models.Store.addTx({date,time:payTime,type:exp?'支出':'转账',category:F.categories.role('金融支出'),item:'还款：'+l.name,merchant:l.creditor||'',amount:exp||amount,accountId:acc,qty:1,payment:'其他',necessity:'必要'});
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
 let terms=customLoan(l)?(customSummary(l).pending?'自定义 · 待拆分':'自定义还款'):n?'剩 '+n+' 期':'未分期或期数未知';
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
    if(customLoan(l)||num(l.remaining)<=0)return;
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
  var state=F.state.db.liabilities.filter(function(l){return !customLoan(l)&&num(l.remaining)>0}).map(function(l){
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
  var sig=String(F.state.privacyMode)+F.state.db.liabilities.map(function(l){return l.id+':'+l.name+':'+l.principal}).join('|');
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
  if(customLoan(l)){
    box.innerHTML='<div class="mini">自定义还款以实际账单为准，不推算月供。可在本页顶部查看余额，或在下方记录中补录本金。</div>';
    return;
  }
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
  renderCustomList();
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
  var unset=F.state.db.liabilities.filter(function(l){return !customLoan(l)&&num(l.remaining)>0&&num(l.monthlyPayment)<=0});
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
      var repayType=r.customMode?(customLabels[r.customMode]+(r.unsplit?' · 未拆分':r.pooled?' · 本息含前笔 '+money(r.pooled):'')):r.creditRepay?'信用还款':(r.asExpense?'全额':'仅利息');
      var repayAction=r.creditRepay?'<span class="mini">一键还款</span>':'<button data-act="editRepay" data-id="'+esc(r.id)+'">'+(r.unsplit?'补录本金':'编辑')+'</button>';
      return '<tr><td>'+esc(r.date)+'</td><td>'+esc(l?l.name:'（已删除负债）')+'</td><td class="num">'+money(r.amount)+'</td><td>'+esc(payAcc)+'</td><td class="num">'+(r.unsplit?'待拆分':money(r.principal))+'</td><td class="num">'+(r.unsplit?'待拆分':money(r.interest))+'</td><td>'+(r.countPeriod?(num(r.periods||1)+'期'):'否')+'</td><td>'+repayType+'</td><td>'+esc(r.note||'')+'</td><td style="white-space:nowrap">'+repayAction+' <button class="danger" data-act="delRepay" data-id="'+esc(r.id)+'">撤销</button></td></tr>';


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
  var sig=String(F.state.privacyMode)+F.state.db.liabilities.map(function(l){return l.id+':'+l.name+':'+l.remaining}).join('|');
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
    if(!F.state.editingRepayId&&!customLoan(l))$('rAsExpense').checked=(l.repayAsExpense!==false);
    if(hintEl)hintEl.textContent=l.repayAsExpense!==false?'账户扣除全部还款，本息都计入支出':'账户扣除全部还款，只有利息计入支出';
  }else if(hintEl)hintEl.textContent='';
  syncRepayPeriodWrap();syncCustomPayment();
}
function syncRepayPeriodWrap(){
  var wrap=$('rPeriodsWrap');if(!wrap)return;
  if(customLoan(F.models.Store.findLiability($('rLiability').value))){wrap.style.display='none';return}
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
  if(customLoan(l)){
    if(F.state.editingRepayId)return alert('请先完成当前还款修改。');
    $('customMode').value='close';$('rAmount').value='';switchCustomMode();$('rAmount').focus();return;
  }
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
  const loan=F.models.Store.findLiability(r.liabilityId);
  if(customLoan(loan))return undoCustom(loan,r);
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
  if($('lMethod').value===CUSTOM)return;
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
  $('lEstimate').value='';syncCustomEntry();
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
  if(customLoan(l))$('lMethod').value=CUSTOM;
  $('lEstimate').value=customLoan(l)?String(l.customInterest):'';syncCustomEntry();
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
  const prevLoan=F.state.editingLid?F.models.Store.findLiability(F.state.editingLid):null;
  try{configureCustom(data,prevLoan)}catch(e){return alert(e.message)}
  if(customLoan(data)){remaining=data.remaining;remainingStr=String(remaining)}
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
  if(customLoan(data)){
    const selected=F.state.editingLid||data.id;
    F.state.invalidateCaches();_planSelSig='';refreshPlanSelect();refreshLiabilitySelect();
    $('planLiability').value=selected;
    if(!F.state.editingRepayId){$('rLiability').value=selected;syncRepayHint();syncCustomPayment(true)}
  }
  var wasEditing=!!F.state.editingLid;resetLiabilityForm();F.database.save();
  showToast(wasEditing?'负债已更新':'负债已保存','success');
}
function refreshInterest(){
  if(customLoan(F.models.Store.findLiability($('rLiability').value)))return showCustomQuote();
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
  syncCustomPayment(true);
}

function editRepay(id){
  var r=F.state.db.repayments.find(function(x){return x.id===id});if(!r)return;
  if(r.creditRepay){alert('信用挂账还款请通过撤销后重新还款来修改');return}
  if(r.customMode&&!r.unsplit&&customRows(F.models.Store.findLiability(r.liabilityId)).at(-1)?.id!==r.id)return alert('已有后续还款，请从最近一笔开始修改。');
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
  syncCustomPayment(true);
  if(r.customMode)setTimeout(()=>$('repayPanel').scrollIntoView({block:'center',behavior:'smooth'}),120);
}

F.liabilities = Object.freeze({
  addRepay,
  bindCustom,
  calcMonthly,
  calcPeriodsFromMonthly,
  clearLiabFilter,
  customLoan,
  delLiability,
  delRepay,
  dueList,
  editLiability,
  editRepay,
  fillRepayFromSchedule,
  installmentFill,
  jumpToLiabType,
  refreshInterest,
  renderCustomTotals,
  renderLiabilities,
  renderSchedule,
  repayAll,
  resetLiabilityForm,
  resetRepayForm,
  saveLiability,
  startCustomPayment,
  suggestRepayPeriods,
  syncRepayHint,
  syncRepayPeriodWrap,
  validateCustomBook
});
})(window.FinanceOS);

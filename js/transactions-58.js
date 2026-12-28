(function (F) {
'use strict';
const { $, esc, money, moneyByType, num, round, showToast, todayLocal, validDay } = F.utils;

// The form uses local wall time. Keep the ledger's calendar day separate from its optional time.
let automatic=false, clockTimer, lastDay='';
function readStamp(){
  const raw=$('tDate').value.trim();
  const m=/^(\d{4}-\d{2}-\d{2})(?:[T ](.+))?$/.exec(raw);
  return {date:m?m[1]:'',time:m?F.models.txTime(m[2]):null};
}
function setStamp(day,time){
  const el=$('tDate');
  // A date-only legacy entry has no known time. Mobile pickers can omit seconds.
  const textMode=!time||window.matchMedia?.('(pointer: coarse)').matches;
  const kind=textMode?'text':'datetime-local';
  if(el.type!==kind)el.type=kind;
  el.value=day+(time?(el.type==='datetime-local'?'T':' ')+time:'');
}
function pauseClock(){automatic=false;clearTimeout(clockTimer)}
function syncCreditDay(){
  const {date}=readStamp();
  if(date===lastDay||!validDay(date))return;
  lastDay=date;
  const l=F.models.Store.findLiability($('tCreditLiability').value);
  if(l&&$('tCredit').checked)$('tCreditDue').value=F.credit.nextCreditDueDate(date,l.dueDay);
}
function updateClock(){
  clearTimeout(clockTimer);
  if(!automatic||F.state.editingTxId)return;
  const now=new Date();
  const time=[now.getHours(),now.getMinutes(),now.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':');
  setStamp(F.utils.fmtDateObj(now),time);
  syncCreditDay();
  if(F.app.currentTab()==='transactions')clockTimer=setTimeout(updateClock,1000);
}
function resetClock(){
  automatic=true;
  updateClock();
}
function bindClock(){
  const el=$('tDate');
  for(const evt of ['focus','input','change'])el.addEventListener(evt,pauseClock);
  el.addEventListener('change',syncCreditDay);
  resetClock();
}
function verifyTx(t){
 if(t&&(t.creditRepayTx||F.ledger.repaymentOf(t))){alert('该流水关联还款，请在负债页编辑或撤销还款。');return false}
 return true
}

/* ---------- 交易明细 ---------- */
var TX_PAGE=100,txPage=1;
function necessityTag(n){
  if(n==='必要')return '<span class="tag ok">必要</span>';
  if(n==='非必要')return '<span class="tag bad">非必要</span>';
  return '<span class="tag off">待判断</span>';
}
function jumpToNecessity(need){
  F.app.switchTab('transactions');
  $('showAdjustments').checked=false;$('filterAccount').value='';$('searchTx').value='';F.categories.filters('全部','');$('filterNeed').value=need;$('filterType').value='支出';$('filterMonth').value=F.ledger.selectedMonth();
  txPage=1;renderTx();
  setTimeout(function(){var el=$('txTable');if(el)el.scrollIntoView({behavior:'smooth',block:'start'})},320);
}
function jumpToCategory(cat,sub){
  F.app.switchTab('transactions');
  $('showAdjustments').checked=false;$('filterAccount').value='';$('searchTx').value='';$('filterType').value='支出和退款';F.categories.filters(cat,sub||'');$('filterNeed').value='全部';$('filterMonth').value=F.ledger.selectedMonth();
  txPage=1;renderTx();
  setTimeout(function(){var el=$('txTable');if(el)el.scrollIntoView({behavior:'smooth',block:'start'})},320);
}
function jumpToMerchant(m){
  F.app.switchTab('transactions');
  $('showAdjustments').checked=false;$('filterAccount').value='';$('searchTx').value=m;F.categories.filters('全部','');$('filterNeed').value='全部';$('filterType').value='支出';$('filterMonth').value=F.ledger.selectedMonth();
  txPage=1;renderTx();
  setTimeout(function(){var el=$('txTable');if(el)el.scrollIntoView({behavior:'smooth',block:'start'})},320);
}

function clearTxFilter(){
  $('showAdjustments').checked=false;$('filterAccount').value='';$('searchTx').value='';F.categories.filters('全部','');$('filterNeed').value='全部';$('filterType').value='全部';$('filterMonth').value='';
  txPage=1;renderTx();
}
function renderTx(){
  updateClock();
  var q=($('searchTx').value||'').trim().toLowerCase();
  F.categories.filters();
  var fs=$('filterSub').value;
  var fc=$('filterCat').value,fn=$('filterNeed').value,ft=$('filterType').value,fm=$('filterMonth').value;
  F.accounts.fillAccounts('filterAccount',true);
  const fa=$('filterAccount').value;
  var all=F.ledger.sortedTxDesc(),list;
  if(fa||q||fs||fc!=='全部'||fn!=='全部'||ft!=='全部'||fm){
    list=all.filter(function(t){
      if(fa&&t.accountId!==fa&&t.toAccountId!==fa)return false;
      if(fc!=='全部'&&F.categories.filterKey(t)!==fc)return false;
      if(fn!=='全部'&&t.necessity!==fn)return false;
      if(fs&&(fs==='__none__'?(!F.categories.scope(t.type)||t.subcategory):t.subcategoryId!==fs))return false;
      if(ft==='支出和退款'?F.categories.scope(t.type)!=='expense':ft!=='全部'&&t.type!==ft)return false;
      if(fm&&String(t.date||'').slice(0,7)!==fm)return false;
      if(!q)return true;
      var creditL=t.creditLiabilityId?F.state.db.liabilities.find(function(l){return l.id===t.creditLiabilityId}):null;
      return ((t.item||'')+' '+(t.merchant||'')+' '+F.categories.path(t)+' '+(creditL?creditL.name:'')).toLowerCase().indexOf(q)>=0;
    });
  }else list=all;

  const countTransactions=list.length;
  if($('showAdjustments').checked&&ft==='全部'&&fn==='全部'&&fc==='全部'&&!fs){
    const extra=[];
    for(const [id,rows] of F.ledger.chronology().rows){
      if(fa&&id!==fa)continue;
      for(const e of rows){
        if(e.kind!=='adjust'||e.date>todayLocal()||fm&&e.date.slice(0,7)!==fm)continue;
        const note=e.source.note||'账户余额校准';
        if(q&&!('余额校准 '+note+' '+F.ledger.accountNameMap()[id]).toLowerCase().includes(q))continue;
        extra.push({isAdjustment:true,id:e.source.id,accountId:id,date:e.date,time:e.time||'',item:note,type:'余额校准',category:'—',amount:e.d,after:e.after});
      }
    }
    // Old adjustments without a timestamp follow all other movements on that day.
    const key=x=>x.date+(x.time||(x.isAdjustment?'~':'#'));
    if(extra.length)list=extra.reverse().concat(list).sort((a,b)=>key(a)>key(b)?-1:key(a)<key(b)?1:0);
  }
  var total=list.length;
  var sumExp=0,sumInc=0,sumBorrow=0,sumRefund=0;
  list.forEach(function(t){
    if(t.isAdjustment||t.date>todayLocal())return;let flow=fa?(F.ledger.chronology().byTx.get(t.id)||[]).reduce((s,e)=>s+(e.id===fa?e.d:0),0):F.ledger.cashTx(t);if(flow<0)sumExp-=flow;else sumInc+=flow;

  });
  var inFlow=round(sumInc+sumBorrow+sumRefund);
  var outFlow=round(sumExp);
  var netFlow=round(inFlow-outFlow);
  var pages=Math.max(1,Math.ceil(total/TX_PAGE));
  if(txPage>pages)txPage=pages;if(txPage<1)txPage=1;
  var view=list.slice((txPage-1)*TX_PAGE,txPage*TX_PAGE);
  var names=F.ledger.accountNameMap();

  var html=F.charts.table(view,[
    [r=>'<span class="txStamp">'+esc(r.date)+(r.time?'<time>'+esc(r.time)+'</time>':'')+'</span>','日期 / 时间'],['type','类型'],
    [function(r){if(r.isAdjustment)return esc(r.item)+'<div class="mini">不计收支</div>';return esc(r.item||'—')+F.credit.creditStatusTag(r)+(r.creditRepayTx?' <span class="tag ok">还款流水</span>':'')+(r.type==='借款'?' <span class="tag amber">借款</span>':'')},'说明 / 商品'],
    [function(r){return esc(r.merchant||'—')},'商家'],
    [function(r){return esc(F.categories.path(r))},'分类'],
    [function(r){return (r.type==='支出'||r.type==='退款')?num(r.qty,1):'<span class="muted">—</span>'},'数量'],
    [function(r){return (r.type==='支出'||r.type==='退款')?esc(r.payment||'其他'):'<span class="muted">—</span>'},'支付方式'],
    [function(r){return (r.isAdjustment||r.type==='转账'||r.type==='借款')?'<span class="muted">—</span>':necessityTag(r.necessity)},'必要性'],
    [function(r){
      if(r.type==='转账'){
        if(F.ledger.repaymentOf(r)&&!r.creditRepayTx)return esc((names[r.accountId]||'—')+' → 还款');
        if(r.creditRepayTx){var cl=F.state.db.liabilities.find(function(x){return x.id===r.creditLiabilityId});return esc((names[r.accountId]||'—')+' → '+(cl?cl.name:'信用负债'))}
        return esc((names[r.accountId]||'—')+' → '+(names[r.toAccountId]||'—'));
      }
      if(F.ledger.creditPurchase(r))return '<span class="tag '+(r.creditStatus==='partial'?'amber':'bad')+'">信用挂账</span>';
      return esc(names[r.accountId]||'—');
    },'账户'],
    [r=>r.isAdjustment?'<b class="cyan">'+(r.amount>0?'+':'')+money(r.amount)+'</b>':F.ledger.displayAmount(r),'金额','num'],
    [r=>r.isAdjustment?money(r.after):F.ledger.afterBalance(r),'交易后余额','num'],
    [function(r){
      if(r.isAdjustment)return '<button data-act="traceCard" data-id="'+esc(r.accountId)+'" data-tx="adjust:'+esc(r.id)+'">查看校准</button>';
      if(F.ledger.repaymentOf(r)||r.creditRepayTx)return '<button data-act="managePay">去负债页管理</button>';
      var actions='<button data-act="editTx" data-id="'+esc(r.id)+'">编辑</button> <button class="danger" data-act="delTx" data-id="'+esc(r.id)+'">删除</button>';
      if(r.creditStatus==='pending'||r.creditStatus==='partial')actions='<button data-act="repayCreditTx" data-id="'+esc(r.id)+'">还款</button> '+actions;
      if(r.creditStatus==='repaid')actions+=' <span class="tag ok">已还</span>';
      return actions;
    },'操作']
  ]);
  if(total){
    var summary='共 '+total+' 条'+(total>countTransactions?'（含 '+(total-countTransactions)+' 条校准，不计收支）':'')+' · 流入 <b class="green">'+money(inFlow)+'</b> · 流出 <b class="red">'+money(outFlow)+'</b> · 净额 <b class="'+(netFlow>=0?'cyan':'red')+'">'+money(netFlow)+'</b>';
    var sizeBtns=[50,100,200,500].map(function(s){return '<button data-act="setPageSize" data-id="'+s+'"'+(TX_PAGE===s?' class="primary"':'')+' style="padding:3px 7px">'+s+'</button>'}).join('');
    html+='<div class="actions" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px">'
      +'<span class="mini">'+summary+'</span>'
      +'<span class="mini" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">'
      +'每页 '+sizeBtns
      +'<button data-act="txPage" data-id="prev"'+(txPage<=1?' disabled':'')+'>上一页</button>'
      +'<input id="txJumpInput" type="number" min="1" max="'+pages+'" value="'+txPage+'" style="width:58px;display:inline-block;padding:5px">'
      +'<span>/ '+pages+' 页</span>'
      +'<button data-act="txJump">跳转</button>'
      +'<button data-act="txPage" data-id="next"'+(txPage>=pages?' disabled':'')+'>下一页</button>'
      +'</span></div>';
  }
  $('txTable').innerHTML=html;

  var hp=[];
  if($('showAdjustments').checked)hp.push(ft==='全部'&&fn==='全部'&&fc==='全部'&&!fs?'含余额校准':'收支类型、分类或必要性筛选会排除校准');
  if(fa)hp.push(names[fa]);
  if(fm)hp.push(fm);
  if(ft!=='全部')hp.push(ft);
  if(fn!=='全部')hp.push(fn);
  if(fc!=='全部')hp.push($('filterCat').selectedOptions?.[0]?.textContent||'分类');
  if(fs)hp.push($('filterSub').selectedOptions?.[0]?.textContent||'二级分类');
  if(q)hp.push('“'+q+'”');
  var hintEl=$('txFilterHint');
  if(hintEl){
    if(hp.length){hintEl.classList.remove('hidden');hintEl.innerHTML='当前筛选：'+hp.map(esc).join(' · ')+' <button data-act="clearTxFilter" style="padding:2px 8px;margin-left:8px;vertical-align:middle">清除筛选 ✕</button>'}
    else{hintEl.classList.add('hidden');hintEl.innerHTML=''}
  }
}


/* ---------- 交易表单 ---------- */
function refreshCreditLiabilitySelect(selectedId){
  var sel=$('tCreditLiability');if(!sel)return;
  var cur=selectedId||sel.value;
  var opts=F.credit.creditLiabilityOptions();
  sel.innerHTML=opts.length
    ?'<option value="">请选择信用负债项目</option>'+opts.map(function(l){return '<option value="'+esc(l.id)+'">'+esc(l.name)+'（剩余 '+money(l.remaining)+'）</option>'}).join('')
    :'<option value="">请先在「负债」页登记花呗 / 白条 / 信用卡</option>';
  sel.value=cur&&opts.some(function(l){return l.id===cur})?cur:'';
}
function updateTxFormFields(){
  var type=$('tType').value;
  var isInc=type==='收入';
  var isTrans=type==='转账';
  var isBorrow=type==='借款';
  if(type!=='支出')$('tCredit').checked=false;
  var isCredit=type==='支出'&&$('tCredit').checked;

  F.categories.entry(type);

  $('wrapCategory').classList.toggle('hidden',isTrans);
  $('wrapItem').classList.toggle('hidden',isTrans);
  $('tItemLabel').textContent=isBorrow?'借款说明（选填）':(isInc?'收入说明（选填）':(isTrans?'转账备注':'商品 / 服务'));
  $('tItem').placeholder=isBorrow?'如：装修借款 / 资金周转':(isInc?'如：工资、奖金、红包':(isTrans?'如：提现':'例如：洗衣液 1kg / 午餐'));
  $('tMerchantLabel').textContent=isBorrow?'借款平台 / 债权人':'商家 / 平台';
  $('tMerchant').placeholder=isBorrow?'微粒贷、借呗、招商银行、朋友':(isTrans?'如：提现':'淘宝、便利店、公司');
  $('wrapMerchant').classList.toggle('hidden',isInc||isTrans);
  $('wrapQty').classList.toggle('hidden',isInc||isTrans||isBorrow);
  $('wrapPayment').classList.toggle('hidden',isInc||isTrans||isBorrow);
  $('wrapNeed').classList.toggle('hidden',isInc||isTrans||isBorrow);
  $('tAccountLabel').textContent=isBorrow?'进账账户':(isInc?'进账账户':(isTrans?'转出账户':'出账账户'));
  $('wrapToAccount').classList.toggle('hidden',!isTrans);
  $('wrapCredit').classList.toggle('hidden',type!=='支出');
  $('wrapCreditLiability').classList.toggle('hidden',!isCredit);
  $('wrapCreditDue').classList.toggle('hidden',!isCredit);
  $('wrapAccount').classList.toggle('hidden',isCredit);
  $('wrapBorrowRate').classList.toggle('hidden',!isBorrow);
  $('wrapBorrowMonthly').classList.toggle('hidden',!isBorrow);
  $('wrapBorrowDue').classList.toggle('hidden',!isBorrow);
  refreshCreditLiabilitySelect();
  if(isCredit){
    var creditL=F.state.db.liabilities.find(function(l){return l.id===$('tCreditLiability').value});
    if(creditL&&!$('tCreditDue').value&&validDay(readStamp().date))$('tCreditDue').value=F.credit.nextCreditDueDate(readStamp().date,creditL.dueDay);
    var paySel=$('tPayment');
    if(paySel&&!Array.prototype.some.call(paySel.options,function(o){return o.value==='信用挂账'}))paySel.insertAdjacentHTML('beforeend','<option>信用挂账</option>');
    paySel.value='信用挂账';
    $('txHint').textContent='挂账消费在本月计入支出；现在不扣账户余额，下月在「负债」页一键还款。';
  }else if(isBorrow){
    $('txHint').textContent='借款到账会增加账户余额，并自动登记一笔负债；借款不计入本月收入，会在现金流中单独体现。';
  }else{
    $('txHint').textContent=isTrans?'转账不计入收入或支出，只移动账户余额':'';
  }
}

function editTx(id){if(!verifyTx(F.models.Store.findTx(id)))return;
  var t=F.state.db.transactions.find(function(x){return x.id===id});
  if(!t)return;
  if(t.creditStatus==='repaid'||t.creditStatus==='partial'||num(t.creditRepaidAmount)>0){alert('该信用挂账已有还款记录，请先在「负债」页撤销对应还款后再编辑。');return}
  if(t.borrowLiabilityId){
    var bl=F.state.db.liabilities.find(function(x){return x.id===t.borrowLiabilityId});
    if(F.liabilities.customLoan(bl))return alert('请在负债页管理自定义贷款。');
    if(bl&&(F.state.db.repayments.some(function(r){return r.liabilityId===bl.id})||F.state.db.transactions.some(t=>t.creditLiabilityId===bl.id))){alert('该借款已登记还款，无法直接编辑。请在「负债」页撤销还款后重试。');return}
  }
  F.state.editingTxId=id;F.app.switchTab('transactions');
  pauseClock();lastDay=t.date;setStamp(t.date,t.time);
  $('tType').value=t.type;
  $('tCredit').checked=t.type==='支出'&&t.creditStatus==='pending'&&!!t.creditLiabilityId;
  updateTxFormFields();
  F.categories.entry(t.type,t.category,t.subcategory||'');
  $('tItem').value=t.item||'';$('tMerchant').value=t.merchant||'';$('tAmount').value=t.amount;$('tQty').value=t.qty;
  var pays=[];for(var j=0;j<$('tPayment').options.length;j++)pays.push($('tPayment').options[j].value);
  $('tPayment').value=pays.indexOf(t.payment)>=0?t.payment:'其他';
  $('tNeed').value=t.necessity;
  F.accounts.refreshAccountSelects();
  $('tAccount').value=t.accountId||'';$('tToAccount').value=t.toAccountId||'';
  refreshCreditLiabilitySelect(t.creditLiabilityId);
  $('tCreditLiability').value=t.creditLiabilityId||'';
  $('tCreditDue').value=t.creditDueDate||'';
  if(t.borrowLiabilityId){
    var bl2=F.state.db.liabilities.find(function(x){return x.id===t.borrowLiabilityId});
    if(bl2){$('tBorrowRate').value=bl2.annualRate||'';$('tBorrowMonthly').value=bl2.monthlyPayment||'';$('tBorrowDue').value=bl2.dueDay||'';}
  }else{$('tBorrowRate').value='';$('tBorrowMonthly').value='';$('tBorrowDue').value=''}
  updateTxFormFields();
  $('txFormTitle').innerHTML='编辑交易 <span>EDIT ENTRY</span>';
  $('addTx').textContent='保存修改';
  $('cancelTxEdit').classList.remove('hidden');
  setTimeout(function(){var el=$('transactions');if(el)el.scrollIntoView({behavior:'smooth'})},60);
}
function resetTxForm(){
  F.state.editingTxId=null;
  $('tItem').value='';$('tMerchant').value='';$('tAmount').value='';$('tQty').value='1';
  resetClock();$('tType').value='支出';F.categories.entry('支出','','');
  $('tCredit').checked=false;$('tCreditLiability').value='';$('tCreditDue').value='';
  $('tBorrowRate').value='';$('tBorrowMonthly').value='';$('tBorrowDue').value='';
  updateTxFormFields();
  $('txFormTitle').innerHTML='新增交易 <span>MANUAL ENTRY</span>';
  $('addTx').textContent='＋ 保存交易';
  $('cancelTxEdit').classList.add('hidden');
}
function saveTx(){
  var type=$('tType').value;
  var amount=round($('tAmount').value);
  let priorTx=F.state.editingTxId?F.models.Store.findTx(F.state.editingTxId):null;
  if(F.state.editingTxId&&(!priorTx||!verifyTx(priorTx)))return;
  if(priorTx&&(priorTx.creditRepaidAmount||priorTx.borrowLiabilityId&&F.state.db.repayments.some(r=>r.liabilityId===priorTx.borrowLiabilityId)))return alert('已有还款，请先撤销关联还款');
  updateClock();
  const {date,time}=readStamp();
  if(!validDay(date)){alert('请选择有效的交易日期，不可晚于今天。');$('tDate').focus();return}
  if(time===null){alert('请检查时间格式，例如 14:30:25。');$('tDate').focus();return}
  if(!(amount>0)){alert('请填写有效金额');return}
  var isCredit=type==='支出'&&$('tCredit').checked;
  var isBorrow=type==='借款';
  var accId=$('tAccount').value;
  var toAccId=$('tToAccount').value;
  if(!isCredit&&!accId){alert('请选择账户');return}
  if(type==='转账'){
    if(!toAccId){alert('请选择转入账户');return}
    if(accId===toAccId){alert('转出与转入账户不能相同');return}
  }
  var creditLid='',creditDue='';
  if(isCredit){
    creditLid=$('tCreditLiability').value;
    if(!creditLid){alert('请选择信用负债项目');return}
    let cl=F.models.Store.findLiability(creditLid);
    if(F.liabilities.customLoan(cl))return alert('自定义贷款不支持信用挂账。');
    if(!cl||cl.startDate&&cl.startDate>date)return alert('请核对挂账日期与负债起始日期');
    creditDue=$('tCreditDue').value||F.credit.nextCreditDueDate(date,cl.dueDay);
    if(creditDue<date)return alert('还款日不能早于消费日期');
    accId='';
  }
  var borrowLid='';
  if(isBorrow){
    var borFields={name:($('tItem').value.trim()||$('tMerchant').value.trim()||'借款'),
      type:$('tCategory').value,creditor:$('tMerchant').value.trim(),
      principal:amount,remaining:amount,annualRate:num($('tBorrowRate').value,0),
      monthlyPayment:num($('tBorrowMonthly').value,0),
      dueDay:$('tBorrowDue').value?num($('tBorrowDue').value,0):'',
      startDate:date,repayAsExpense:true,note:'由借款入账自动创建'};
    if(F.state.editingTxId){
      var et=F.state.db.transactions.find(function(x){return x.id===F.state.editingTxId});
      var oldBor=et&&et.borrowLiabilityId?F.state.db.liabilities.find(function(x){return x.id===et.borrowLiabilityId}):null;
      if(oldBor){Object.keys(borFields).forEach(function(k){oldBor[k]=borFields[k]});borrowLid=oldBor.id}
      else{borrowLid=F.models.Store.addLiability(borFields).id}
    }else{
      borrowLid=F.models.Store.addLiability(borFields).id;
    }
  }
  var data={
    date,time,type:type,category:$('tCategory').value,subcategory:F.categories.scope(type)?$('tSub').value:'',
    item:$('tItem').value.trim(),merchant:$('tMerchant').value.trim(),
    amount:amount,qty:num($('tQty').value,1),payment:isCredit?'信用挂账':($('tPayment').value==='信用挂账'?'其他':$('tPayment').value),
    necessity:$('tNeed').value,accountId:accId,toAccountId:type==='转账'?toAccId:'',
    borrowLiabilityId:isBorrow?borrowLid:'',
    creditLiabilityId:isCredit?creditLid:'',
    creditStatus:isCredit?'pending':'',
    creditDueDate:isCredit?creditDue:'',
    creditRepaidAmount:0,creditRepaymentId:'',creditRepaidDate:'',creditRepaymentIds:[]
  };
  if(F.state.editingTxId){
    var t=F.state.db.transactions.find(function(x){return x.id===F.state.editingTxId});
    if(t){
      // 回退旧挂账对负债的影响
      if(t.creditLiabilityId&&(t.creditStatus==='pending'||t.creditStatus==='partial')){
        var oldL=F.state.db.liabilities.find(function(x){return x.id===t.creditLiabilityId});
        if(oldL)oldL.remaining=round(Math.max(0,num(oldL.remaining)-F.credit.creditOutstanding(t)));
      }
      // 原为借款、现在改为非借款：删除无还款记录的关联负债
      if(t.borrowLiabilityId&&!isBorrow){
        var ob=F.state.db.liabilities.find(function(x){return x.id===t.borrowLiabilityId});
        if(ob&&!F.state.db.repayments.some(function(r){return r.liabilityId===ob.id})){
          F.state.db.liabilities=F.state.db.liabilities.filter(function(x){return x.id!==ob.id});
        }
      }
      const next=F.models.normTx({...t,...data,categoryId:'',subcategoryId:''});
      F.categories.include([next]);
      F.state.db.transactions[F.state.db.transactions.indexOf(t)]=next;
      if(isCredit){var nl=F.state.db.liabilities.find(function(x){return x.id===creditLid});if(nl)nl.remaining=round(num(nl.remaining)+amount)}
      if(isBorrow){var bl3=F.state.db.liabilities.find(function(x){return x.id===borrowLid});if(bl3)bl3.borrowTxId=t.id}
    }
    resetTxForm();
  }else{
    var tx=F.models.Store.addTx(data);
    if(isCredit){var l=F.state.db.liabilities.find(function(x){return x.id===creditLid});if(l)l.remaining=round(num(l.remaining)+amount)}
    if(isBorrow){var bl4=F.state.db.liabilities.find(function(x){return x.id===borrowLid});if(bl4)bl4.borrowTxId=tx.id}
    $('tItem').value='';$('tMerchant').value='';$('tAmount').value='';$('tQty').value='1';
    $('tCredit').checked=false;$('tCreditLiability').value='';$('tCreditDue').value='';
    $('tBorrowRate').value='';$('tBorrowMonthly').value='';$('tBorrowDue').value='';
    $('tSub').value='';
    if(date===todayLocal())resetClock();
    updateTxFormFields();
  }
  F.database.save();showToast(isBorrow?'借款已入账并登记负债':'交易已保存','success');
}

/* ---------- 删除操作 ---------- */
function delTx(id){if(!verifyTx(F.models.Store.findTx(id)))return;
  var t=F.state.db.transactions.find(function(x){return x.id===id});
  if(!t)return;
  if(t.creditStatus==='repaid'||t.creditStatus==='partial'||num(t.creditRepaidAmount)>0){alert('该信用挂账已有还款记录，请先在「负债」页撤销对应还款。');return}
  if(t.borrowLiabilityId){
    var bl=F.state.db.liabilities.find(function(x){return x.id===t.borrowLiabilityId});
    if(bl&&(F.state.db.repayments.some(function(r){return r.liabilityId===bl.id})||F.state.db.transactions.some(t=>t.creditLiabilityId===bl.id))){alert('该借款已登记还款，请先在「负债」页撤销还款或删除对应负债。');return}
  }
  if(!confirm('删除这条交易？账户余额会自动回退；未还信用挂账会同步减少负债欠款，借款会一并删除关联负债。'))return;
  if(t.creditStatus==='pending'&&t.creditLiabilityId){
    var l=F.state.db.liabilities.find(function(x){return x.id===t.creditLiabilityId});
    if(l)l.remaining=round(Math.max(0,num(l.remaining)-num(t.amount)));
  }
  if(t.borrowLiabilityId){
    F.state.db.liabilities=F.state.db.liabilities.filter(function(x){return x.id!==t.borrowLiabilityId});
  }
  F.state.db.transactions=F.state.db.transactions.filter(function(x){return x.id!==id});
  if(F.state.editingTxId===id)resetTxForm();
  if(txPage>1)txPage--;
  F.database.save();
}

F.transactions = Object.freeze({
  get TX_PAGE() { return TX_PAGE }, set TX_PAGE(value) { TX_PAGE = value },
  clearTxFilter,
  delTx,
  bindClock, readStamp, editTx,
  jumpToCategory,
  jumpToMerchant,
  jumpToNecessity,
  renderTx,
  resetTxForm,
  saveTx,
  get txPage() { return txPage }, set txPage(value) { txPage = value },
  updateTxFormFields
});
})(window.FinanceOS);

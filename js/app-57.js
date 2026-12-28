(function (F) {
'use strict';
const { $, esc, money, num, round, todayLocal, validDay } = F.utils;

/* ---------- 渲染 ---------- */
function currentTab(){var b=document.querySelector('nav button.active');return b?b.dataset.tab:'overview'}
var _renderQueued=false;
function render(){
  if(_renderQueued)return;
  _renderQueued=true;
  requestAnimationFrame(function(){_renderQueued=false;renderNow()});
}
function updateCreditNavBadge(){
  var badge=$('creditNavBadge');if(!badge)return;
  var data=F.credit.creditBillSummaryData();
  var count=data.overdue.length;
  badge.textContent=String(count);
  badge.classList.toggle('hidden',count<=0);
}
function renderNow(){
 let enhanced=currentTab()==="backup"&&F.backup.renderReview;
 let warnings=enhanced?F.backup.renderReview():F.backup.auditLedger(),note=$('auditNote');
 note.hidden=!warnings.length;
 note.innerHTML=warnings.length?'<b>有 '+warnings.length+' 项记录需要核对</b>　<button data-act="checkLedger">查看记录</button>':'';
 if(!F.backup.renderReview)$('checks4').innerHTML=warnings.length?warnings.map(w=>'<p class="amber">'+esc(w)+'</p>').join(''):'<span class="green">未发现缺失的还款流水、账户引用或欠款差额。</span>';
 
  var ts=F.ledger.monthTx();
  var ex=ts.filter(function(t){return t.type==='支出'});
  var expense=F.ledger.monthNetExpense(ts);
  var income=F.ledger.sum(ts.filter(function(t){return t.type==='收入'}));
  var borrow=F.ledger.sum(ts.filter(function(t){return t.type==='借款'}));
  var assets=F.ledger.totalAssets(),debt=F.ledger.totalDebt(),net=round(assets-debt);
  $('income').textContent=money(income);
  $('expense').textContent=money(expense);
  var cf=F.ledger.monthlyCash(F.ledger.selectedMonth());
  $('cashflow').textContent=money(cf);
  $('cashflow').className='value '+(cf>=0?'cyan':'red');
  var bn=$('borrowNote');if(bn)bn.textContent=borrow>0.005?'（含借款流入 '+money(borrow)+'）':'';
  $('assetCard').textContent=money(assets);
  $('debtCard').textContent=money(debt);
  $('allDebtCount').textContent=F.ledger.openDebts().length+' 项未结清 · 查看全部 ›';
  $('networth').textContent=money(net);
  $('networth').className='value '+(net>=0?'cyan':'red');
  F.liabilities.renderCustomTotals();
  var tab=currentTab();
  if(tab==='overview')F.dashboard.renderOverview(ts,ex,expense);
  else if(tab==='transactions')F.transactions.renderTx();
  else if(tab==='accounts')F.accounts.renderAccounts();
  else if(tab==='assets')F.assets.renderAssets(assets,debt,net);
  else if(tab==='liabilities')F.liabilities.renderLiabilities();
  else if(tab==='invest')F.investment.renderInvest();
  else if(tab==='budget')F.budget.renderBudget();
  else if(tab==='reports')F.reports.renderReports();
  else if(tab==='import'){}
  else if(tab==='analysis'){F.charts.drawTrend();F.reports.forecast();F.reports.renderAnalysisExtra()}
  updateCreditNavBadge();
  F.accounts.refreshAccountSelects();
}


function switchTab(id,anchor){
  document.querySelectorAll('nav button').forEach(function(x){x.classList.toggle('active',x.dataset.tab===id)});
  document.querySelectorAll('.tabscreen').forEach(function(x){x.classList.toggle('active',x.id===id)});
  render();
  setTimeout(function(){var el=document.getElementById(anchor||id);if(el)el.scrollIntoView({behavior:'smooth'})},30);
}

/* ---------- 事件绑定 ---------- */
function bindAllEvents(){
 F.liabilities.bindCustom();
 F.transactions.bindClock();
 F.categories.bind();F.accounts.bindCards();
 $('fillTerms').onclick=F.liabilities.installmentFill;
 $('debtShortcut').onclick=()=>{F.state.liabTypeFilter='';switchTab('liabilities')};
 for(let id of ['lTotal','lPaid','lMonthly','lPrincipal','lRemaining','lRate','lMethod'])$(id).addEventListener('input',()=>{$('termHint').textContent='每期还款额只用于月度计划。请在上方填写全部剩余本金。'})
 $('inspect4').onclick=F.backup.inspectSaved;
 $('accountSince').value=$('assetSince').value=todayLocal();
 $('migrateV3').onclick=()=>{if(F.database.oldCopy)F.backup.replaceBook(F.database.oldCopy,'复制旧版前')};
 $('dismiss4').onclick=()=>{$('oldNote').hidden=true};
 $('rAsExpense').addEventListener('change',()=>{$('rHint').textContent=$('rAsExpense').checked?'全部扣款计入支出。':'账户扣除本息，只有利息计入支出。'});

 
  /* 隐私 */
  $('privacyToggle').addEventListener('click',function(){
    F.state.privacyMode=!F.state.privacyMode;$('realBalance').value='';$('traceDiff').textContent='';if(F.state.privacyMode&&F.investment.pnlEditing)F.investment.closePnlEdit();
    $('privacyToggle').textContent=F.state.privacyMode?'👁 显示金额':'👁 隐藏金额';
    render();
  });
  /* 月份 */
  $('month').addEventListener('change',function(){if(currentTab()==='invest'&&F.ledger.selectedMonth()>todayLocal().slice(0,7))$('month').value=todayLocal().slice(0,7);render()});
  /* 导航 */
  document.querySelectorAll('nav button').forEach(function(btn){
    btn.addEventListener('click',function(){if(btn.dataset.tab==='liabilities')F.state.liabTypeFilter='';switchTab(btn.dataset.tab)});
  });
  /* 交易表单 */
  $('tType').addEventListener('change',F.transactions.updateTxFormFields);
  $('tCredit').addEventListener('change',F.transactions.updateTxFormFields);
  $('tCreditLiability').addEventListener('change',function(){
    var cl=F.state.db.liabilities.find(function(l){return l.id===$('tCreditLiability').value});
    const {date}=F.transactions.readStamp();
    if(cl&&validDay(date))$('tCreditDue').value=F.credit.nextCreditDueDate(date,cl.dueDay);
  });
  $('addTx').addEventListener('click',F.transactions.saveTx);
  $('cancelTxEdit').addEventListener('click',F.transactions.resetTxForm);
  /* 交易筛选 */
  ['searchTx','filterCat','filterSub','filterNeed','filterType','filterMonth','filterAccount'].forEach(function(id){
    var el=$(id);if(!el)return;
    el.addEventListener(id==='searchTx'?'input':'change',function(){F.transactions.txPage=1;F.transactions.renderTx()});
  });
  /* 账户 / 资产 / 负债 */
  $('addAccount').addEventListener('click',F.accounts.addAccount);
  $('addAsset').addEventListener('click',F.assets.addAsset);
  $('saveLiability').addEventListener('click',F.liabilities.saveLiability);
  $('cancelLiabilityEdit').addEventListener('click',F.liabilities.resetLiabilityForm);
  ['lPrincipal','lTotal','lRate','lMethod'].forEach(function(id){
    var el=$(id);if(el)el.addEventListener('change',function(){if(!F.state.monthlyTouched)F.liabilities.calcMonthly()});
  });
  $('lMonthly').addEventListener('change',function(){F.state.monthlyTouched=true;F.liabilities.calcPeriodsFromMonthly()});
  /* 还款 */
  $('addRepay').addEventListener('click',F.liabilities.addRepay);
  $('cancelRepayEdit').addEventListener('click',F.liabilities.resetRepayForm);
  $('rLiability').addEventListener('change',F.liabilities.syncRepayHint);
  $('planLiability').addEventListener('change',F.liabilities.renderSchedule);
  $('detailPeriod').addEventListener('change',F.reports.renderPeriodDetail);
  $('rAmount').addEventListener('input',F.liabilities.refreshInterest);
  $('rAmount').addEventListener('input',F.liabilities.suggestRepayPeriods);
  $('rPrincipal').addEventListener('input',F.liabilities.refreshInterest);
  $('rCountPeriod').addEventListener('change',F.liabilities.syncRepayPeriodWrap);
  $('repayAllBtn').addEventListener('click',F.liabilities.repayAll);
  /* 信用还款 modal */
  $('crCancel').addEventListener('click',F.credit.closeCreditRepay);
  $('crConfirm').addEventListener('click',F.credit.confirmCreditRepay);
  /* 预算 */
  $('bMonth').addEventListener('change',()=>{if($('bMonth').value){$('month').value=$('bMonth').value;render()}});
  $('saveBudget').addEventListener('click',F.budget.saveBudget);
  /* 导入导出 */
  $('importCsv').addEventListener('click',F.backup.importCsv);
  $('downloadTemplate').addEventListener('click',F.backup.downloadTemplate);
  $('exportJson').addEventListener('click',F.backup.exportJson);
  $('exportCsv').addEventListener('click',F.backup.exportCsv);
  $('restoreJson').addEventListener('click',F.backup.restoreJson);
  $('clearData').addEventListener('click',F.backup.clearData);
  /* 投资模块按钮 */
  if($('invest')){
    F.investment.pnlBind();
    $('addInvestProduct').addEventListener('click',F.investment.addInvestProduct);
    $('doInvestBuyBtn').addEventListener('click',function(){F.investment.doInvestBuy()});
    $('doInvestSellBtn').addEventListener('click',F.investment.doInvestSell);
    $('doInvestValuationBtn').addEventListener('click',F.investment.doInvestValuation);
    $('addInvestPlanBtn').addEventListener('click',F.investment.addInvestPlan);
    $('migrateInvestAssets').addEventListener('click',F.investment.migrateInvestAssets);
    ['isProduct','isAmount','isFee','isShares'].forEach(function(id){
      var el=$(id);if(!el)return;
      el.addEventListener('input',F.investment.syncSellCost);
      el.addEventListener('change',F.investment.syncSellCost);
    });
    ['ibProduct','isProduct','ivProduct','iplProduct'].forEach(function(id){
      var el=$(id);if(el)el.addEventListener('change',F.investment.fillInvestSelects);
    });
  }
  /* data-act 委托 */
  document.addEventListener('click',function(e){
    var btn=e.target.closest('[data-act]');
    if(!btn)return;
    var act=btn.dataset.act,id=btn.dataset.id;
    if(act==='checkLedger')switchTab('backup');else if(act==='managePay')switchTab('liabilities');
    else if(act==='jumpNeed')F.transactions.jumpToNecessity(btn.dataset.need);
    else if(act==='jumpCat')F.transactions.jumpToCategory(btn.dataset.cat,btn.dataset.sub);
    else if(act==='jumpMerchant')F.transactions.jumpToMerchant(btn.dataset.merchant);
    else if(act==='jumpLiabType')F.liabilities.jumpToLiabType(btn.dataset.type);
    else if(act==='clearLiabFilter')F.liabilities.clearLiabFilter();
    else if(act==='editTx')F.transactions.editTx(id);
    else if(act==='delTx')F.transactions.delTx(id);
    else if(act==='txPage'){if(id==='prev'&&F.transactions.txPage>1)F.transactions.txPage--;else if(id==='next')F.transactions.txPage++;F.transactions.renderTx()}
    else if(act==='txJump'){var ji=$('txJumpInput');F.transactions.txPage=ji?num(ji.value,1):1;F.transactions.renderTx()}
    else if(act==='setPageSize'){F.transactions.TX_PAGE=num(id,100);if(F.transactions.TX_PAGE<1)F.transactions.TX_PAGE=100;F.transactions.txPage=1;F.transactions.renderTx()}
    else if(act==='clearTxFilter')F.transactions.clearTxFilter();
    else if(act==='traceCard')F.accounts.traceCard(id,btn.dataset.tx);
    else if(act==='editCard')F.accounts.editCard(id);
    else if(act==='adjust')F.accounts.adjustAccount(id);
    else if(act==='toggleAcc')F.accounts.toggleAccount(id);
    else if(act==='delAcc')F.accounts.delAccount(id);
    else if(act==='delAsset')F.assets.delAsset(id);
    else if(act==='editLiability')F.liabilities.editLiability(id);
    else if(act==='delLiability')F.liabilities.delLiability(id);
    else if(act==='editRepay')F.liabilities.editRepay(id);
    else if(act==='delRepay')F.liabilities.delRepay(id);
    else if(act==='repayCreditTx')F.credit.openCreditRepay(id);
    else if(act==='repayCreditLiability')F.credit.openCreditRepay(id,'liability');
    else if(act==='customPay')F.liabilities.startCustomPayment(id,btn.dataset.kind);
    else if(act==='fillSchedule')F.liabilities.fillRepayFromSchedule(id,btn.dataset.period,btn.dataset.total,btn.dataset.prin);
    else if(act==='reportGran')F.reports.setReportGran(id);
    else if(act==='delBudget')F.budget.delBudget(id);
    else if(act==='ivEditProduct')F.investment.editInvestProduct(id);
    else if(act==='ivConfirmPending')F.investment.confirmInvestPending(id);
    else if(act==='ivIgnorePending')F.investment.ignoreInvestPending(id);
    else if(act==='ivDelTxn')F.investment.delInvestTxn(id);
    else if(act==='ivDelProduct')F.investment.delInvestProduct(id);
    else if(act==='ivTogglePlan')F.investment.toggleInvestPlan(id);
    else if(act==='ivDelPlan')F.investment.delInvestPlan(id);
  });
}

F.app = Object.freeze({
  bindAllEvents,
  currentTab,
  render,
  renderNow,
  switchTab
});
})(window.FinanceOS);

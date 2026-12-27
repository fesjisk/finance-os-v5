(function (F) {
'use strict';
const { $, esc, money, num, round, showToast, uid } = F.utils;

/* ---------- 预算 / 分析 ---------- */
function spent(b,ts){
  return F.ledger.monthNetExpense(ts.filter(t=>t.categoryId===b.categoryId&&(!b.subcategoryId||b.subcategoryId===t.subcategoryId)));
}
function periodCoverage(){
  const monthly=new Map();
  for(const b of F.state.db.budgets){
    const key=JSON.stringify([b.month,b.categoryId]);
    if(!monthly.has(key))monthly.set(key,{month:b.month,cap:0,subs:new Map(),used:0});
    const g=monthly.get(key);
    if(b.subcategoryId)g.subs.set(b.subcategoryId,b.amount);
    else g.cap=b.amount;
  }
  for(const t of F.state.db.transactions){
    if(t.date>F.utils.todayLocal()||F.categories.scope(t.type)!=='expense')continue;
    const g=monthly.get(JSON.stringify([t.date.slice(0,7),t.categoryId]));
    if(g&&(g.cap||g.subs.has(t.subcategoryId)))g.used+=Math.round(t.amount*100)*(t.type==='退款'?-1:1);
  }
  return [...monthly.values()].map(g=>({month:g.month,amount:g.cap||round([...g.subs.values()].reduce((a,b)=>a+b,0)),used:g.used/100}));
}
function renderBudget(){
  F.categories.budgets();
  var m=F.ledger.selectedMonth();
  $('bMonth').value=m;
  var list=F.state.db.budgets.filter(function(b){return b.month===m});
  if(!list.length){$('budgetTable').innerHTML='<div class="empty">本月尚未设置分类预算</div>';return}
  var rows=list.map(function(b){return '<tr><td>'+esc(F.categories.path(b))+'</td><td class="num">'+money(spent(b,F.ledger.txOfMonth(m)))+'</td><td class="num">'+money(b.amount)+'</td><td style="white-space:nowrap"><button data-act="delBudget" data-id="'+esc(b.id)+'">删除</button></td></tr>'}).join('');
  $('budgetTable').innerHTML='<div style="overflow:auto"><table><thead><tr><th>分类</th><th>已用</th><th>预算金额</th><th>操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}

function delBudget(id){if(!confirm('删除这条预算设置？'))return;F.state.db.budgets=F.state.db.budgets.filter(function(b){return b.id!==id});F.database.save()}

function saveBudget(){
    var m=$('bMonth').value||F.ledger.selectedMonth(),cat=$('bCategory').value,sub=$('bSub').value,amt=round(num($('bAmount').value,0));
    if(!cat)return alert('请先选择分类');
    if(!(amt>0))return alert('请填写预算金额');
    const candidate={id:uid(),month:m,category:cat,subcategory:sub,amount:amt};
    F.categories.include([candidate],'expense');
    const exist=F.state.db.budgets.find(b=>b.month===m&&b.categoryId===candidate.categoryId&&b.subcategoryId===candidate.subcategoryId);
    if(exist)exist.amount=amt;else F.state.db.budgets.push(candidate);
    $('bAmount').value='';F.database.save();showToast('预算已保存','success');
}

F.budget = Object.freeze({
  spent, periodCoverage, delBudget,
  renderBudget,
  saveBudget
});
})(window.FinanceOS);

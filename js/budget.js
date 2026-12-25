(function (F) {
'use strict';
const { $, esc, money, num, round, showToast, uid } = F.utils;

/* ---------- 预算 / 分析 ---------- */
function renderBudget(){
  var m=F.ledger.selectedMonth();
  $('bMonth').value=m;
  var list=F.state.db.budgets.filter(function(b){return b.month===m});
  if(!list.length){$('budgetTable').innerHTML='<div class="empty">本月尚未设置分类预算</div>';return}
  var rows=list.map(function(b){return '<tr><td>'+esc(b.category)+'</td><td class="num">'+money(b.amount)+'</td><td style="white-space:nowrap"><button data-act="delBudget" data-id="'+esc(b.id)+'">删除</button></td></tr>'}).join('');
  $('budgetTable').innerHTML='<div style="overflow:auto"><table><thead><tr><th>分类</th><th>预算金额</th><th>操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}

function delBudget(id){if(!confirm('删除这条预算设置？'))return;F.state.db.budgets=F.state.db.budgets.filter(function(b){return b.id!==id});F.database.save()}

function saveBudget(){
    var m=$('bMonth').value||F.ledger.selectedMonth(),cat=$('bCategory').value,amt=round(num($('bAmount').value,0));
    if(!(amt>0))return alert('请填写预算金额');
    var exist=F.state.db.budgets.find(function(b){return b.month===m&&b.category===cat});
    if(exist)exist.amount=amt;else F.state.db.budgets.push({id:uid(),month:m,category:cat,amount:amt});
    $('bAmount').value='';F.database.save();showToast('预算已保存','success');
}

F.budget = Object.freeze({
  delBudget,
  renderBudget,
  saveBudget
});
})(window.FinanceOS);

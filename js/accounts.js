(function (F) {
'use strict';
const { $, esc, money, num, round, showToast, todayLocal, uid, validDay } = F.utils;

function renderAccounts(){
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
        '<td style="white-space:nowrap"><button data-act="adjust" data-id="'+esc(a.id)+'">校准</button> '+
        (isOff?'<button data-act="toggleAcc" data-id="'+esc(a.id)+'">启用</button>':'<button class="warn" data-act="toggleAcc" data-id="'+esc(a.id)+'">停用</button>')+
        ' <button class="danger" data-act="delAcc" data-id="'+esc(a.id)+'">删除</button></td></tr>';
    }).join('');
    $('accountTable').innerHTML='<div style="overflow:auto"><table><thead><tr><th>账户</th><th>类型</th><th>初始余额</th><th>当前余额</th><th>操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
  }
  var adj=F.ledger.sortedAdjDesc().slice(0,20);
  $('adjustTable').innerHTML=adj.length?F.charts.table(adj,[
    ['date','日期'],
    [function(r){var a=F.state.db.accounts.find(function(x){return x.id===r.accountId});return esc(a?a.name:'（已删除）')},'账户'],
    [function(r){return money(r.amount)},'调整金额','num'],
    [function(r){return esc(r.note||'')},'备注']
  ]):'<div class="empty">暂无余额调整记录</div>';
}


function refreshAccountSelects(){
  var activeAccs=F.state.db.accounts.filter(function(a){return a.status==='active'});
  var sig=activeAccs.map(function(a){return a.id+':'+a.name}).join('|');
  if(sig===F.state._accSig)return;
  F.state._accSig=sig;
  var opts='<option value="">请选择账户</option>'+activeAccs.map(function(a){return '<option value="'+esc(a.id)+'">'+esc(a.name)+'</option>'}).join('');
  function keep(sel){
    var cur=sel.value;sel.innerHTML=opts;
    if(cur&&activeAccs.some(function(a){return a.id===cur}))sel.value=cur;else sel.value='';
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
  F.state.db.adjustments.push({id:uid(),accountId:id,date:todayLocal(),amount:diff,note:'余额调整'});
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

function addAccount(){
    var name=$('accName').value.trim();
    if(!name)return alert('请填写账户名称');
    if(F.state.db.accounts.some(function(a){return a.name===name}))return alert('已存在同名账户');
    if(!validDay($('accountSince').value||todayLocal()))return alert('请核对初始余额日期');
    F.models.Store.addAccount({opened:$('accountSince').value||todayLocal(),name:name,type:$('accType').value,initialBalance:num($('accInit').value,0),note:$('accNote').value.trim()});
    ['accName','accInit','accNote'].forEach(function(id){$(id).value=''});
    F.database.save();showToast('账户已添加','success');
}

F.accounts = Object.freeze({
  addAccount,
  adjustAccount,
  delAccount,
  refreshAccountSelects,
  renderAccounts,
  toggleAccount
});
})(window.FinanceOS);

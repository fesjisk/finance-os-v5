(function (F) {
'use strict';
const { $, esc, money, num, showToast, todayLocal, uid, validDay } = F.utils;

function renderAssets(assets,debt,net){
  $('accSum').textContent=money(F.ledger.totalAccountBalance());
  $('manualSum').textContent=money(F.ledger.totalManualAssets());
  var inv=$('investSum');if(inv)inv.textContent=money(F.ledger.totalInvestValue());
  $('debtSum').textContent=money(debt);
  $('debtRatio').textContent=assets>0?(100*debt/assets).toFixed(1)+'%':'—';
  $('net2').textContent=money(net);
  $('net2').className='value '+(net>=0?'cyan':'red');
  if(!F.state.db.assets.length){$('assetTable').innerHTML='<div class="empty">暂无其他资产</div>';return}
  var rows=F.state.db.assets.map(function(a){
    return '<tr><td>'+esc(a.name)+(a.note?'<div class="mini">'+esc(a.note)+'</div>':'')+'</td><td><span class="tag">'+esc(a.type)+'</span></td><td>'+esc(a.org||'—')+'</td><td class="num">'+money(a.amount)+'</td><td><button class="danger" data-act="delAsset" data-id="'+esc(a.id)+'">删除</button></td></tr>';
  }).join('');
  $('assetTable').innerHTML='<div style="overflow:auto"><table><thead><tr><th>项目</th><th>类型</th><th>机构</th><th>金额</th><th>操作</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}


function delAsset(id){if(!confirm('删除这条资产记录？'))return;F.ledger.archiveAsset(id);F.database.save()}

function addAsset(){
    var name=$('aName').value.trim();
    if(!name)return alert('请填写资产名称');
    if(!$('aAmount').value||!validDay($('assetSince').value||todayLocal()))return alert('请核对金额和登记日期');
    F.state.db.assets.push({id:uid(),since:$('assetSince').value||todayLocal(),name:name,type:$('aType').value,org:$('aOrg').value.trim(),note:$('aNote').value.trim(),amount:num($('aAmount').value,0)});
    ['aName','aOrg','aAmount','aNote'].forEach(function(id){$(id).value=''});
    F.database.save();showToast('资产已添加','success');
}

F.assets = Object.freeze({
  addAsset,
  delAsset,
  renderAssets
});
})(window.FinanceOS);

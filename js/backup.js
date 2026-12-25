(function (F) {
'use strict';
const { $, esc, money, num, round, showToast, todayLocal, validDay } = F.utils;

async function listCopies(){
 if(!F.database.idb)return;
 let group=await F.database.readKey(F.database.KEY+':history')||[];
 $('history4').innerHTML=group.length?group.map((e,i)=>`<div class="actions"><span>${esc(e.time)} · ${esc(e.reason)} · ${e.data.transactions.length} 笔交易</span> <button data-version="${i}">恢复此版</button></div>`).join(''):'<div class="mini">首次修改已保存的账本时生成快照。</div>';
 $('history4').onclick=e=>{let v=e.target.dataset.version;if(v!==undefined&&group[v])replaceBook(group[v].data,'回滚前')}
}
function previewBook(raw){
 const prior=F.state.db,cache=F.state._cache,acc=F.state._accSig,liab=F.state._liabSelSig;
 try{
 F.models.processLoadedData(F.database.copyBook(F.database.checkBackup(raw)));
 return {book:F.state.db,issues:auditLedger(),cash:F.ledger.totalAccountBalance(),debt:F.ledger.totalDebt()}
 }finally{F.state.db=prior;F.state._cache=cache;F.state._accSig=acc;F.state._liabSelSig=liab}
}
async function replaceBook(raw,reason){
 if(!F.database.idb)return alert('本地数据库尚未就绪，请先检查浏览器存储权限。');
 if(F.database.pendingReplace||F.database.busyWrite||F.database.writeFailed)return alert('当前有未完成的保存操作，请先查看顶部状态。');
 try{
 let {book,issues,cash,debt}=previewBook(raw);
 let msg='目标账本有 '+book.accounts.length+' 个账户、'+book.transactions.length+' 笔交易、'+book.repayments.length+' 笔还款、'+book.investDaily.length+' 条每日盈亏。\n账户合计 '+money(cash)+'，负债 '+money(debt)+'。';
 if(issues.length)msg+='\n有 '+issues.length+' 条需要核对。\n'+issues.slice(0,3).join('\n');
 msg+='\n系统将保存当前已存账本的快照并替换 V5.0 数据。确认继续？';
 if(!confirm(msg))return;
 F.database.pendingReplace=true;$('finRoot').inert=true;
 await F.database.writeBook(book,reason);
 location.reload()
 }catch(e){F.database.pendingReplace=false;$('finRoot').inert=false;alert('未替换账本。'+e.message)}
}
async function restoreJson(){
 let f=$('restoreFile').files[0];if(!f)return alert('请选择完整的 JSON 备份');
 try{await replaceBook(JSON.parse((await f.text()).replace(/^\uFEFF/,'')),'导入 JSON 前')}catch(e){alert('无法读取备份。'+e.message)}
}
function clearData(){
 if(!confirm('确认清空 V5.0 当前账本？本机快照仍会保留。'))return;
 let empty={schema:4};
 for(let k of Object.keys(F.state.db))if(Array.isArray(F.state.db[k]))empty[k]=[];
 replaceBook(empty,'清空前')
}


function normalizedForCheck(book){
 let x=F.database.copyBook(book);
 delete x._rev;
 return JSON.stringify(x,function(k,v){
 if(v&&typeof v==='object'&&!Array.isArray(v))return Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]]));
 return v
 })
}
async function inspectSaved(){
 const el=$('inspectResult');el.textContent='正在核对…';
 try{
 if(F.database.writeFailed||F.database.busyWrite||F.database.pendingReplace)throw Error('保存尚未完成或发生冲突，请先查看顶部状态。');
 const checked=previewBook(F.state.db);
 let chart=F.reports.networthSeries('month').at(-1),warn=auditLedger(),status=[];
 if(chart&&(chart.acct!==F.ledger.totalAccountBalance()||chart.debt!==F.ledger.totalDebt()||chart.networth!==round(F.ledger.totalAssets()-F.ledger.totalDebt())))throw Error('期末报表与当前余额存在差异，请检查交易日期。');
 if(checked.cash!==F.ledger.totalAccountBalance()||checked.debt!==F.ledger.totalDebt())throw Error('重新读取账本时余额不一致。');
 status.push('余额与期末报表一致','JSON 结构检查通过');
 if(F.database.idb){
 const rev=F.database.revision,stored=await F.database.readKey(F.database.KEY);
 if(F.database.busyWrite||rev!==F.database.revision)throw Error('正在保存新记录，请稍后再核对。');
 if(stored){
 if(stored._rev!==F.database.revision||normalizedForCheck(previewBook(stored).book)!==normalizedForCheck(checked.book))throw Error('浏览器保存的版本与当前页面不一致。请先导出 JSON 备份并核对其他窗口。');
 status.push('本机已存数据一致')
 }else status.push('尚无本机保存记录')
 }else status.push('数据库未连接，未写入本机');
 status.push(warn.length?warn.length+' 项需要人工核对':'未发现关联异常');el.className=warn.length?'amber':'green';el.textContent=status.join(' · ')
 }catch(e){el.className='amber';el.textContent='请检查账本。'+e.message}
}
function auditLedger(){
 let issues=[];
 for(let r of F.state.db.repayments){
 let t=F.models.Store.findTx(r.txId);
 if(!t||!F.state.db.accounts.some(a=>a.id===t.accountId))issues.push(r.date+' · '+(F.models.Store.findLiability(r.liabilityId)?.name||'旧还款')+' '+money(r.amount)+' 缺少扣款流水，请核对后在负债页编辑或撤销重记。')
 }
 for(let t of F.state.db.transactions){
 if(!F.ledger.creditPurchase(t)&&!F.state.db.accounts.some(a=>a.id===t.accountId))issues.push(t.date+' · '+t.item+' 缺少有效账户。');
 if(t.type==='转账'&&!t.toAccountId&&!F.ledger.repaymentOf(t))issues.push(t.date+' · '+t.item+' 无对应转入账户或还款记录。');
 if(t.type==='借款'&&!t.borrowLiabilityId)issues.push(t.date+' · '+t.item+' 借款缺少对应负债。');
 if(t.type==='支出'&&!F.ledger.repaymentOf(t)&&String(t.item).startsWith('还款：'))issues.push(t.date+' · '+t.item+' 未关联还款，请核对是否有多余扣款。')
 }
 for(let l of F.state.db.liabilities){
 let pending=round(F.credit.pendingCreditTxs(l.id).reduce((s,t)=>s+F.credit.creditOutstanding(t),0));
 let real=round(l.principal+F.state.db.transactions.filter(t=>F.ledger.creditPurchase(t)&&t.creditLiabilityId===l.id).reduce((s,t)=>s+t.amount,0)-F.state.db.repayments.filter(r=>r.liabilityId===l.id).reduce((s,r)=>s+r.principal,0));
 if(pending>l.remaining||real!==l.remaining)issues.push(l.name+' · 当前欠款 '+money(l.remaining)+'，本金与流水推算 '+money(real)+'，待还挂账 '+money(pending)+'。请核对期初欠款及历史还款。')
 }
 return issues
}

/* ---------- 导入 / 导出 / 备份 ---------- */
function parseCSV(raw){
 let s=raw.replace(/^\uFEFF/,''),rows=[],row=[],val='',quoted=false,closed=false;
 function field(){row.push(val);val='';closed=false}
 function line(){field();if(row.some(x=>x.trim()))rows.push(row);row=[]}
 for(let i=0;i<s.length;i++){
 let c=s[i];
 if(quoted){if(c==='"'){if(s[i+1]==='"'){val+='"';i++}else{quoted=false;closed=true}}else val+=c}
 else if(c===',')field();
 else if(c==='\r'||c==='\n'){line();if(c==='\r'&&s[i+1]==='\n')i++}
 else if(c==='"'&&!val&&!closed)quoted=true;
 else if(closed||c==='"')throw Error('CSV 引号格式异常，请检查第 '+(rows.length+1)+' 条记录');
 else val+=c
 }
 if(quoted)throw Error('CSV 中有未闭合的引号');line();return rows
}
function csvText(){
 let names=F.ledger.accountNameMap(),q=s=>'"'+String(s??'').replace(/"/g,'""')+'"';
 let lines=['日期,类型,分类,商品,商家,金额,数量,支付方式,必要性,账户,转入账户,关联类型,记录编号'];
 for(let t of F.ledger.sortedTxDesc()){
 let linked=F.ledger.repaymentOf(t)||t.creditRepayTx?'还款':t.creditLiabilityId?'信用挂账':t.borrowLiabilityId||t.type==='借款'?'借款':'';
 lines.push([t.date,t.type,t.category,t.item,t.merchant,t.amount,t.qty,t.payment,t.necessity,names[t.accountId]||'',names[t.toAccountId]||'',linked,t.id].map(q).join(','))
 }
 return '\uFEFF'+lines.join('\r\n')
}
function inspectCSV(raw){
 let rows=parseCSV(raw),head=rows[0]?.[0]?.trim()==='日期',start=head?1:0;
 const acc=new Map(F.state.db.accounts.map(a=>[a.name,a.id])),items=[],errors=[],known=new Set(F.state.db.transactions.map(t=>t.id)),seen=new Map(),local=new Map(),fileIds=new Set();
 let duplicates=0,linked=0;
 const key=t=>JSON.stringify([t.date,t.type,t.category,t.item,t.merchant,round(t.amount),num(t.qty,1),t.payment,t.necessity,t.accountId,t.toAccountId||'']);
 for(let t of F.state.db.transactions){let k=key(t);seen.set(k,1+(seen.get(k)||0))}
 for(let i=start;i<rows.length;i++){
 let a=rows[i],err=m=>errors.push('第 '+(i+1)+' 条 · '+m);
 if(a.length<10||a.length>13){err('字段数量不符');continue}
 let [date,type,category,item,merchant,amount,qty,payment,necessity,name,to,kind,id]=a;
 if(kind||type==='借款'||payment==='信用挂账'||/^还款：|^信用还款：/.test(item)){linked++;continue}
 if(!validDay(date)||!['支出','收入','退款','转账'].includes(type)){err('日期或交易类型错误');continue}
 if(!acc.has(name)||type==='转账'&&(!acc.has(to)||name===to)){err('账户不匹配，请先建立同名账户并核对转入账户');continue}
 if(!/^\d{1,11}(\.\d{1,2})?$/.test(amount)||!(+amount>0)||qty&&!(Number.isFinite(+qty)&&+qty>0)){err('金额或数量错误');continue}
 if(id&&(!/^[a-zA-Z0-9_-]{4,}$/.test(id)||id in Object.prototype)){err('记录编号不合法');continue}
 let t=F.models.normTx({id,date,type,category,item,merchant,amount:+amount,qty:qty?+qty:1,payment,necessity,accountId:acc.get(name),toAccountId:type==='转账'?acc.get(to):''});
 let k=key(t),prior=local.get(k)||0;local.set(k,prior+1);
 if(id&&(known.has(id)||fileIds.has(id))||!id&&(seen.has(k)||prior)){duplicates++;continue}
 if(id)fileIds.add(id);items.push(t)
 }
 return {items,duplicates,linked,errors}
}
async function importCsv(){
 let f=$('csvFile').files[0];if(!f)return alert('请选择 CSV 文件');
 try{
 let {items,duplicates,linked,errors}=inspectCSV(await f.text());
 let msg='可导入 '+items.length+' 笔，跳过重复 '+duplicates+' 笔、关联流水 '+linked+' 笔，格式或账户错误 '+errors.length+' 笔。';
 $('csvResult').textContent=msg+' '+errors.slice(0,6).join(' / ');
 if(!items.length||!confirm(msg+'\n仅导入可用记录，确认继续？'))return;
 for(let t of items)F.state.db.transactions.push(t);
 F.database.save();$('csvResult').textContent='已导入 '+items.length+' 笔。'+$('csvResult').textContent;showToast('导入完成')
 }catch(e){$('csvResult').textContent='导入失败。'+e.message}
}
function exportCsv(){
 let url=URL.createObjectURL(new Blob([csvText()],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');
 a.href=url;a.download='finance_os_tx_'+todayLocal()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
function downloadTemplate(){
  var csv='日期,收支类型,分类,商品/服务,商家,金额,数量,支付方式,必要性,账户名\n2024-01-01,支出,餐饮食品,午餐,便利店,25.00,1,微信支付,必要,微信零钱\n';
  var blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'});
  var url=URL.createObjectURL(blob);var a=document.createElement('a');a.href=url;a.download='finance_os_template.csv';a.click();URL.revokeObjectURL(url);
}
function exportJson(){
  var blob=new Blob([JSON.stringify(F.state.db,null,2)],{type:'application/json'});
  var url=URL.createObjectURL(blob);var a=document.createElement('a');a.href=url;a.download='finance_os_backup_'+todayLocal()+'.json';a.click();URL.revokeObjectURL(url);
}

F.backup = Object.freeze({
  auditLedger,
  clearData,
  downloadTemplate,
  exportCsv,
  exportJson,
  importCsv,
  inspectSaved,
  listCopies,
  replaceBook,
  restoreJson
});
})(window.FinanceOS);

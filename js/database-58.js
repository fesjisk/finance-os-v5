(function (F) {
'use strict';
const { $, fmtDateObj, num, round, showToast, todayLocal, validDay } = F.utils;

var KEY='finance_os_v4';
var DB_NAME='FinanceOS_DB';
var idb=null;

/* ---------- IndexedDB ---------- */
function initDB(){
  return new Promise(function(resolve,reject){
    var req=indexedDB.open(DB_NAME,1);
    req.onupgradeneeded=function(e){
      var database=e.target.result;
      if(!database.objectStoreNames.contains('data'))database.createObjectStore('data');
    };
    req.onsuccess=function(e){idb=e.target.result;resolve()};
    req.onerror=function(e){reject(e)};
  });
}
let revision=0,busyWrite=0,writeFailed=false,pendingReplace=false,oldCopy=null;
function copyBook(data){return JSON.parse(JSON.stringify(data))}
function isDate4(d){return typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&d>='1900-01-01'&&fmtDateObj(new Date(d+'T12:00:00'))===d}
function checkBackup(x){
 const fail=m=>{throw Error(m)};
 if(!x||typeof x!=='object'||Array.isArray(x))fail('文件不是完整账本');
 if(x.schema&&x.schema!==4)fail('备份版本不兼容');

 const base=['accounts','transactions','liabilities','repayments','budgets','assets','adjustments','investProducts','investTxns','investValuations','investPlans','investCashFlows'];
 if(x.schema===4)base.push('pastAssets','investDaily');else if('investDaily' in x)base.push('investDaily');
 let ids={},daily=new Set();
 for(const k of base){
 if(!Array.isArray(x[k]))fail('缺少有效数据表 '+k);
 ids[k]=new Set();
 for(let r of x[k]){
 if(!r||typeof r!=='object'||Array.isArray(r))fail(k+' 含空记录');
 if(k!=='investDaily'){
 if(typeof r.id!=='string'||!/^[A-Za-z0-9_-]{4,}$/.test(r.id)||r.id in Object.prototype||ids[k].has(r.id))fail(k+' 记录编号无效或重复');
 ids[k].add(r.id)
 }
 for(let field of ['amount','principal','remaining','initialBalance','interest','fee','marketValue','openingValue','creditRepaidAmount','shares','costBasis','annualRate','monthlyPayment','totalPeriods','paidPeriods','qty','realized','nav']){
 if(field in r&&(!Number.isFinite(r[field])||Math.abs(r[field])>1e13))fail(k+' 数值无效')
 }
 for(let field of ['name','item','merchant','note','category','subcategory','payment','type','status','accountId','toAccountId','code','platform','creditor','necessity','org','creditStatus','creditLiabilityId'])if(field in r&&typeof r[field]!=='string')fail(k+' 文本字段异常');
 for(let f of ['since','until','opened','startDate','endDate','creditDueDate','openingDate'])if(r[f]&&!isDate4(r[f]))fail(k+' 日期错误');
 if(['transactions','repayments','adjustments','investDaily','investValuations','investTxns','investCashFlows'].includes(k)&&!isDate4(r.date))fail(k+' 日期无效');
 if(k==='investPlans'&&(!isDate4(r.start)||r.lastRun&&r.lastRun!=='9999-12-31'&&!isDate4(r.lastRun)))fail('计划日期无效');
 if(k==='budgets'&&!isDate4(r.month+'-01'))fail('旧账本月份无效');
 if(k==='pastAssets'&&!isDate4(r.until))fail('资产历史缺少日期');
 if(['transactions','assets','pastAssets','repayments','adjustments','budgets','investDaily','investPlans','investTxns','investCashFlows'].includes(k)&&!Number.isFinite(r.amount))fail(k+' 缺少金额');
 if(k==='accounts'&&(r.cardTail&&!/^\d{4}$/.test(r.cardTail)||['bank','cardTail','cardAlias'].some(key=>key in r&&typeof r[key]!=='string')))fail('银行卡标识异常');
 if(k==='accounts'&&!Number.isFinite(r.initialBalance))fail('账户缺少初始余额');
 if(k==='investValuations'&&!(r.marketValue>=0))fail('估值错误');
 if(k==='liabilities'&&(!(r.principal>=0)||!(r.remaining>=0)))fail('负债余额无效');
 if(k==='repayments'&&(!(r.amount>0)||!(r.principal>=0)||!(r.interest>=0)||(r.customMode&&r.unsplit?(r.principal!==0||r.interest!==0):round(r.principal+r.interest)!==round(r.amount+(r.customMode?num(r.pooled):0)))))fail('还款本金与利息不匹配');
 if(['transactions','investCashFlows','adjustments'].includes(k)&&F.models.txTime(r.time)===null)fail('交易时间无效，请检查时、分、秒');
 if(k==='transactions'&&r.creditRepaidAmount>r.amount)fail('已还金额超出消费金额');
 if(k==='transactions'&&(!(r.amount>0)||!['支出','收入','退款','转账','借款'].includes(r.type)))fail('交易金额或类型错误');
 if(k==='investDaily'){let key=r.productId+'|'+r.date;if(!validDay(r.date)||daily.has(key))fail('每日盈亏日期无效或重复');daily.add(key)}
 }
 }
 for(let t of x.transactions){
 if(t.accountId&&!ids.accounts.has(t.accountId)||t.toAccountId&&!ids.accounts.has(t.toAccountId))fail('交易引用了不存在的账户');
 if(t.creditLiabilityId&&!ids.liabilities.has(t.creditLiabilityId)||t.borrowLiabilityId&&!ids.liabilities.has(t.borrowLiabilityId))fail('交易关联的负债不存在')
 }
 let used=new Set();
 for(let r of x.repayments){
 if(!ids.liabilities.has(r.liabilityId))fail('还款对应的负债不存在');
 if(r.txId&&used.has(r.txId))fail('多笔还款共用同一条扣款记录');
 if(r.txId)used.add(r.txId);
 if(r.creditRepay&&r.creditAllocations?.length&&round(r.creditAllocations.reduce((s,a)=>s+num(a.amount),0))!==round(r.amount))fail('还款分配金额不匹配');
 if(r.creditAllocations&&(!Array.isArray(r.creditAllocations)||r.creditAllocations.some(a=>!a||!ids.transactions.has(a.txId)||!(a.amount>0))))fail('还款分配明细无效')
 }
 for(let k of ['investDaily','investPlans','investTxns','investValuations'])for(let r of x[k]||[])if(!ids.investProducts.has(r.productId))fail('找不到对应投资产品');
 for(let f of x.investCashFlows)if(!ids.accounts.has(f.accountId)||!ids.investTxns.has(f.refId))fail('投资扣款缺少关联记录');
 F.categories.validate(x.categoryTree,fail,x);
 F.liabilities.validateCustomBook(x,fail);
 return x
}
function storageStatus(msg,bad=false){
 let el=$('v4status');el.textContent=msg;el.className=bad?'amber':'mini';
 if(bad){$('writeWarning').hidden=false;$('writeWarning').textContent=msg}
}
function readKey(key){
 return new Promise((resolve,reject)=>{
 let req=idb.transaction('data','readonly').objectStore('data').get(key);
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
 })
}
async function load(source){
 if(source){F.models.processLoadedData(copyBook(source));return}
 let data=await readKey(KEY);
 if(data!==undefined){revision=num(data._rev);F.models.processLoadedData(data)}
 else{
 F.models.processLoadedData({});
 oldCopy=await readKey('finance_os_v4_custom');
 if(!oldCopy)oldCopy=await readKey('finance_os_pnl_v3');
 if(!oldCopy)oldCopy=await readKey('finance_os_local_v1');
 if(oldCopy){$('migrateV3').hidden=false;$('oldNote').hidden=false}
 }
 storageStatus('本地账本 · V5.8');await F.backup.listCopies()
}
function writeBook(data,reason=''){
 if(!idb)return Promise.reject(Error('本地数据库尚未就绪'));
 if(writeFailed)return Promise.reject(Error('上次保存失败，请导出当前 JSON 后刷新'));
 let before=revision,payload=copyBook(data);
 payload._rev=++revision;payload.schema=4;
 busyWrite++;storageStatus('正在保存…');
 return new Promise((resolve,reject)=>{
 let tx=idb.transaction('data','readwrite'),s=tx.objectStore('data'),error='',read=s.get(KEY);
 tx.oncomplete=()=>{resolve()};
 tx.onabort=()=>reject(Error(error||tx.error?.message||'写入失败'));
 read.onsuccess=()=>{
 let old=read.result;
 if(num(old?._rev)!==before){error='其他窗口已改过账本，未覆盖其数据。请先导出本页 JSON 再刷新。';tx.abort();return}
 if(old){
 let saved=s.get(KEY+':history');
 saved.onsuccess=()=>{
 let history=saved.result||[],stamp=todayLocal();
 if(!reason&&old.categoryTree?.version!==2&&payload.categoryTree?.version===2)reason='升级分类编号前';
 if(reason||!history.length||history[0].day!==stamp){
 history.unshift({day:stamp,time:new Date().toLocaleString('zh-CN'),reason:reason||'当天首次修改前',data:old});
 s.put(history.slice(0,6),KEY+':history')
 }
 s.put(payload,KEY)
 }
 }else s.put(payload,KEY)
 }
 }).then(()=>{if(!writeFailed)storageStatus('已保存到本机');if(F.app.currentTab()==='backup')F.backup.listCopies()}).catch(e=>{
 writeFailed=true;storageStatus('未保存 · '+e.message+' 请立即下载 JSON 备份。',true);throw e
 }).finally(()=>{busyWrite--})
}
function save(){
 F.state.invalidateCaches();
 $('inspectResult').textContent='';
 if(idb&&!pendingReplace)writeBook(F.state.db).catch(e=>showToast(e.message,'error'));
 F.app.render()
}
window.addEventListener('beforeunload',e=>{if(writeFailed||busyWrite){e.preventDefault();e.returnValue=''}});

F.database = Object.freeze({
  get KEY() { return KEY },
  get busyWrite() { return busyWrite },
  checkBackup,
  copyBook,
  get idb() { return idb },
  initDB,
  load,
  get oldCopy() { return oldCopy },
  get pendingReplace() { return pendingReplace }, set pendingReplace(value) { pendingReplace = value },
  readKey,
  get revision() { return revision },
  save,
  writeBook,
  get writeFailed() { return writeFailed }
});
})(window.FinanceOS);

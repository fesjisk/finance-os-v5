(function (F) {
'use strict';
const { $, esc, money, num, round, showToast, todayLocal, validDay } = F.utils;

async function listCopies(){
 if(!F.database.idb)return;
 let group=await F.database.readKey(F.database.KEY+':history')||[];
 const recent=group[0];
 undoRev=recent?.reason===snapshotReason&&recent.data?._rev===F.database.revision-1?F.database.revision:null;
 if(F.app.currentTab()==='backup')renderReview();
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
 if(raw.liabilities?.some(l=>l.interestMode==='actual360'))issues.unshift('检测到按日计息贷款。本版仅保留原有余额和还款记录，不再按日计息，请核实后再确认。');
 let msg='目标账本有 '+book.accounts.length+' 个账户、'+book.transactions.length+' 笔交易、'+book.repayments.length+' 笔还款、'+book.investDaily.length+' 条每日盈亏。\n账户合计 '+money(cash)+'，负债 '+money(debt)+'。';
 if(issues.length)msg+='\n有 '+issues.length+' 条需要核对。\n'+issues.slice(0,3).join('\n');
 msg+='\n系统将保存当前已存账本的快照并替换 V5.7 数据。确认继续？';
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
 if(!confirm('确认清空 V5.7 当前账本？本机快照仍会保留。'))return;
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
// 核对只生成建议。保留旧的文本接口，供导入预览、余额检查和旧入口使用。
function auditLedger(){return reviewItems().map(row=>row.title+" · "+row.text)}
function debitKey(t){
  return [t.date,t.accountId,Math.round(-100*F.ledger.cashTx(t))].join('|');
}
function canLink(t){
  return t.type==='支出' && !t.creditLiabilityId && !t.creditRepayTx && !t.creditRepay &&
    !t.creditStatus && !t.creditRepaymentId && !t.creditRepaymentIds?.length &&
    !t.creditRepaidAmount && !t.borrowLiabilityId && !t.toAccountId &&
    !F.ledger.repaymentOf(t) && validDay(t.date) && t.amount>0 &&
    F.state.db.accounts.some(a=>a.id===t.accountId);
}
function openingCheck(l){
  const {transactions,repayments}=F.state.db;
  const pending=round(F.credit.pendingCreditTxs(l.id).reduce((s,t)=>s+F.credit.creditOutstanding(t),0));
  const purchases=transactions.filter(t=>F.ledger.creditPurchase(t)&&t.creditLiabilityId===l.id);
  const principalPaid=repayments.filter(r=>r.liabilityId===l.id).reduce((s,r)=>s+r.principal,0);
  const real=round(l.principal+purchases.reduce((s,t)=>s+t.amount,0)-principalPaid);
  return {pending,real};
}
function reviewItems(){
  const db=F.state.db, rows=[], groups=new Map();
  const accounts=new Map(db.accounts.map(a=>[a.id,a.name]));
  const byTx=new Map(db.transactions.map(t=>[t.id,t]));
  const label=t=>F.models.txStamp(t)+' · '+(t.item||t.category)+' · '+money(t.amount);
  const missing=new Map();
  for(const r of db.repayments){
    const t=byTx.get(r.txId);
    if(!t||!accounts.has(t.accountId)){
      if(!t){
        const key=r.date+'|'+Math.round(100*r.amount);
        if(!missing.has(key))missing.set(key,[]);
        missing.get(key).push(r);
      }
      const name=F.models.Store.findLiability(r.liabilityId)?.name||'旧还款';
      rows.push({kind:'missing',id:r.id,title:'还款缺少扣款流水',text:r.date+' · '+name+' · '+money(r.amount)+'，请核对原扣款账户和交易。'});
    }
  }
  for(const t of db.transactions){
    if(t.type==='支出'&&/^(信用)?还款\s*[:：]/.test(t.item)&&!F.ledger.repaymentOf(t)&&!canLink(t)){
      rows.push({kind:'tx',id:t.id,title:'未关联还款',text:label(t)+'。请先核对账户或已有挂账关系。'});
    }else if(!F.ledger.creditPurchase(t)&&!accounts.has(t.accountId)){
      rows.push({kind:'tx',id:t.id,title:'缺少有效账户',text:label(t)});
    }
    if(t.type==='转账'&&!t.toAccountId&&!F.ledger.repaymentOf(t)){
      rows.push({kind:'tx',id:t.id,title:'缺少转入账户或还款记录',text:label(t)});
    }
    if(t.type==='借款'&&!t.borrowLiabilityId){
      rows.push({kind:'tx',id:t.id,title:'借款缺少对应负债',text:label(t)});
    }
    if(accounts.has(t.accountId)&&F.ledger.cashTx(t)<0&&(!t.toAccountId||F.ledger.repaymentOf(t))){
      const key=debitKey(t);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(t);
    }
  }
  for(const entries of groups.values()){
    const looksLikePayment=t=>/^(信用)?还款\s*[:：]/.test(t.item)||['花呗还款','信用卡还款'].some(c=>F.categories.role(c)===t.category);
    const linked=entries.filter(t=>F.ledger.repaymentOf(t));
    const suspects=entries.filter(t=>(looksLikePayment(t)||linked.length&&/还款/.test(t.item)||
      missing.get(t.date+'|'+Math.round(100*t.amount))?.some(r=>matchingPayment(t,r)))&&canLink(t));
    for(const t of suspects){
      const others=entries.filter(u=>u!==t&&(looksLikePayment(u)||F.ledger.repaymentOf(u)||suspects.includes(u)));
      rows.push({kind:'orphan',id:t.id,others:others.map(u=>u.id),
        title:others.length?'疑似重复扣款 · 未关联还款':'未关联还款',
        text:label(t)+' · '+accounts.get(t.accountId)+' · '+t.id.slice(-5)});
    }
    if(linked.length>1){
      rows.push({kind:'twins',id:linked[0].id,others:linked.slice(1).map(t=>t.id),
        title:'疑似重复还款',text:linked[0].date+' · '+accounts.get(linked[0].accountId)+' · '+linked.length+' 笔同额扣款，各 '+money(-F.ledger.cashTx(linked[0]))+'。可能是不同还款，请逐笔核实。'});
    }
  }
  for(const l of db.liabilities){
    const {real,pending}=openingCheck(l);
    if(pending>l.remaining||real!==round(l.remaining)){
      const delta=round(l.remaining-real);
      rows.push({kind:'balance',id:l.id,title:l.name+' · 欠款不一致',real,pending,
        allowed:real>=pending&&real>=0&&real!==round(l.remaining)&&!l.borrowTxId,
        text:'当前欠款 '+money(l.remaining)+'　流水推算 '+money(real)+'　待还挂账 '+money(pending)+
          (delta?'　差额 '+money(Math.abs(delta)):'')});
    }
  }
  return rows;
}

function requireReview(ok,message){if(!ok)throw Error(message)}
function matchingPayment(t,r){
  return !F.models.Store.findTx(r.txId)&&r.date===t.date&&round(r.amount)===round(t.amount)&&
    (!r.accountId||r.accountId===t.accountId)&&F.models.Store.findLiability(r.liabilityId);
}
function setPaymentType(t,r){
  t.type=r.asExpense||r.interest>0?'支出':'转账';
  t.category=t.type==='转账'?F.models.TRANSFER_CATEGORY:F.categories.role('金融支出');t.subcategory='';
  t.categoryId='';t.subcategoryId='';F.categories.include([t]);
  t.amount=r.asExpense?r.amount:r.interest||r.amount;
  if(r.creditRepay){
    t.creditRepayTx=true;t.creditRepay=true;t.creditLiabilityId=r.liabilityId;t.creditRepaymentId=r.id;
  }
}
// 在副本上预演，不触碰当前账本；信用还款只分配给还款日之前已发生的挂账。
function planRepair(action,id,target='',principalText=''){
  const db=F.state.db, next=F.database.copyBook(db);
  const row=reviewItems().find(x=>x.id===id&&x.kind===(action==='balance'?'balance':'orphan'));
  requireReview(row,'这条提示已变化，请重新核对。');
  const lines=[row.title,row.text];
  if(action==='balance'){
    requireReview(row.allowed,'请先核对期初欠款、关联借款和未还挂账。');
    const l=next.liabilities.find(l=>l.id===id);
    lines.push('全部未还欠款：'+money(l.remaining)+' → '+money(row.real),
      '只修改账本欠款，不改变本金、流水、账户或已还期数。仅在平台全部未还金额与推算一致时确认。');
    l.remaining=row.real;
  }else{
    const original=F.models.Store.findTx(id);
    requireReview(original&&canLink(original),'该交易已关联或不支持直接修复。');
    const t=next.transactions.find(t=>t.id===id);
    const amount=round(t.amount);
    requireReview(amount>0&&amount===t.amount,'请先核对流水金额的小数位。');
    if(action==='remove'){
      requireReview(row.others.length,'未找到可比对的重复扣款。');
      next.transactions=next.transactions.filter(u=>u.id!==id);
      lines.push('移除此笔未关联的支出，其他记录不变。','账面账户余额增加 '+money(amount)+'，支出减少 '+money(amount)+'。请先核实银行实际只扣款一次。');
    }else{
      requireReview(action==='link'&&target,'请选择要关联的还款或负债。');
      const existing=target.startsWith('old:');
      const old=existing?next.repayments.find(r=>r.id===target.slice(4)):null;
      if(existing)requireReview(old&&matchingPayment(t,old),'这笔还款已有扣款，或日期、金额、账户不匹配。');
      const l=next.liabilities.find(l=>l.id===(existing?old.liabilityId:target.slice(4)));
      requireReview(l&&(existing||/^(new|pay):/.test(target)),'请选择有效的负债。');
      requireReview(existing||!F.liabilities.customLoan(l),'请在负债页管理自定义还款。');
      requireReview(!l.startDate||l.startDate<=t.date,'交易日期早于该负债起始日期。');
      if(row.others.length)lines.push('注意：还有同日同账户同额扣款。仅在确认这是另一笔真实还款后关联。');
      lines.push('关联至「'+l.name+'」。沿用原扣款，账户余额不变。');
      if(existing){
        old.txId=id;old.accountId=t.accountId;old.actualDeducted=amount;
        setPaymentType(t,old);
        lines.push('补齐已登记还款的关联，不再冲减欠款。');
      }else{
        requireReview(!db.repayments.some(r=>r.liabilityId===l.id&&matchingPayment(t,r)),'已有匹配的还款记录，请选择「补关联」，不要重复登记。');
        const isCredit=target.startsWith('pay:');
        const principal=isCredit?amount:principalText===''?amount:round(Number(principalText));
        requireReview(isCredit||principalText===''||/^\d+(\.\d{1,2})?$/.test(principalText),'本金请填写非负金额，最多两位小数。');
        requireReview(principal>=0&&principal<=amount&&principal<=round(l.remaining),'偿还本金不能超过扣款金额或当前欠款。');
        const r={id:F.utils.uid(),liabilityId:l.id,date:t.date,amount,principal,interest:round(amount-principal),
          actualDeducted:amount,accountId:t.accountId,countPeriod:false,periods:0,asExpense:false,txId:id,
          note:'由已有扣款关联',creditRepay:isCredit,creditTxIds:[],creditAllocations:[]};
        const {pending,real}=openingCheck(l);
        if(isCredit){
          let rest=amount;
          for(const src of F.credit.pendingCreditTxs(l.id)){
            if(rest<=0)break;
            if(src.date>t.date||!F.ledger.creditPurchase(src))continue;
            const u=next.transactions.find(x=>x.id===src.id);
            const applied=round(Math.min(rest,F.credit.creditOutstanding(u)));
            u.creditRepaidAmount=round(u.creditRepaidAmount+applied);
            u.creditRepaymentIds.push(r.id);u.creditRepaymentId=r.id;
            u.creditStatus=F.credit.creditOutstanding(u)>0?'partial':'repaid';
            if(u.creditStatus==='repaid')u.creditRepaidDate=t.date;
            r.creditTxIds.push(u.id);r.creditAllocations.push({txId:u.id,amount:applied});
            lines.push('冲抵 '+u.date+' '+u.item+' '+money(applied));
            rest=round(rest-applied);
          }
          requireReview(rest===0,'还款当日可冲抵的挂账不足，请核对原账单及日期。');
        }
        const floor=round(pending-(isCredit?amount:0));
        requireReview(round(l.remaining-principal)>=floor&&round(real-principal)>=floor,
          '这笔还款将使账面或推算欠款低于待还挂账。请核对期初本金、历史还款，或改选冲抵信用挂账。');
        const before=l.remaining;
        l.remaining=round(l.remaining-principal);
        setPaymentType(t,r);next.repayments.push(r);
        lines.push('新增一条还款记录，不增加已还期数。','本金 '+money(principal)+'，利息 '+money(r.interest),
          '全部未还欠款：'+money(before)+' → '+money(l.remaining));
      }
      lines.push('该流水计入支出：'+money(amount)+' → '+money(t.type==='支出'?t.amount:0));
    }
  }
  F.database.checkBackup(next);
  return {next,summary:lines.join('\n')};
}

const snapshotReason='账本修复前';
let undoRev=null;
function ensureWritable(){
  requireReview(!F.state.privacyMode,'请先显示金额，再核对修复前后的变化。');
  requireReview(F.database.idb&&!F.database.busyWrite&&!F.database.pendingReplace&&!F.database.writeFailed,'正在保存或未连接数据库，请检查保存状态。');
  requireReview(!F.state.editingTxId&&!F.state.editingLid&&!F.state.editingRepayId,'请先完成或取消正在编辑的交易、还款或负债。');
}
async function commitRepair(action,id,target='',principalText=''){
  ensureWritable();
  const rev=F.database.revision;
  const undo=action==='undo';
  const history=undo?await F.database.readKey(F.database.KEY+':history'):null;
  const snapshot=history?.[0];
  if(undo)requireReview(snapshot?.reason===snapshotReason&&snapshot.data?._rev===rev-1,'修复后账本已有其他变化，请在本机快照中核对。');
  const plan=undo?{next:F.database.copyBook(snapshot.data),summary:'撤销最近一次修复，恢复至 '+snapshot.time+' 的账本。'}:
    planRepair(action,id,target,principalText);
  const stored=await F.database.readKey(F.database.KEY);
  ensureWritable();
  requireReview(stored&&stored._rev===rev&&rev===F.database.revision&&
    normalizedForCheck(previewBook(stored).book)===normalizedForCheck(previewBook(F.state.db).book),
    '本页与已存账本不同。请先下载完整备份并检查其他窗口。');
  F.database.checkBackup(plan.next);
  if(!confirm(plan.summary+'\n\n将自动保存修改前的本机快照。确认'+(undo?'撤销':'修复')+'？'))return false;
  F.database.pendingReplace=true;$('finRoot').inert=true;
  try{
    await F.database.writeBook(plan.next,undo?'撤销修复前':snapshotReason);
    F.models.processLoadedData(plan.next);
    if(F.app.currentTab()!=='backup')listCopies().catch(()=>showToast('请刷新查看快照','warn'));
    undoRev=undo?null:F.database.revision;
    $('inspectResult').textContent='';
    F.app.render();
    showToast(undo?'已撤销上次修复':'已保存修复，可撤销','success');
    return true;
  }finally{
    F.database.pendingReplace=false;$('finRoot').inert=false;
  }
}

function locateReview(kind,id){
  let panel,idx;
  if(kind==='debt'){
    F.state.liabTypeFilter='';
    F.app.switchTab('liabilities');
    panel='liabilityTable';
  }else if(kind==='repay'){
    F.app.switchTab('liabilities');
    panel='repayTable';
    idx=F.ledger.sortedRepaysDesc().findIndex(r=>r.id===id);
  }else{
    const t=F.models.Store.findTx(id);
    if(!t)return;
    F.transactions.clearTxFilter();
    $('filterMonth').value=t.date.slice(0,7);
    const ordered=F.ledger.sortedTxDesc().filter(u=>u.date.slice(0,7)===$('filterMonth').value);
    const pos=ordered.findIndex(u=>u.id===id);
    F.transactions.txPage=Math.floor(pos/F.transactions.TX_PAGE)+1;
    idx=pos%F.transactions.TX_PAGE;
    panel='txTable';
    F.app.switchTab('transactions');
  }
  setTimeout(()=>{
    const root=$(panel);
    const row=kind==='debt'?[...root.querySelectorAll('[data-act="editLiability"]')].find(b=>b.dataset.id===id)?.closest('tr'):root.querySelectorAll('tbody tr')[idx];
    (row||root).scrollIntoView({block:'center',behavior:'smooth'});
    if(row){
      row.style.outline='2px solid var(--cyan)';row.style.outlineOffset='-2px';
      setTimeout(()=>{row.style.outline=''},6500);
    }else showToast('请在对应列表中核对。还款列表仅展示最近 200 条。','warn');
  },150);
}
function linkOptions(t){
  const {repayments,liabilities}=F.state.db;
  const options=repayments.filter(r=>matchingPayment(t,r)).map(r=>
    '<option value="old:'+esc(r.id)+'">补关联 · '+esc(F.models.Store.findLiability(r.liabilityId).name)+' · '+esc(r.date)+' · '+money(r.amount)+' · '+esc(r.note||r.id.slice(-5))+'</option>');
  for(const l of liabilities){
    if(F.liabilities.customLoan(l))continue;
    const label=esc(l.name)+' · 欠款 '+money(l.remaining)+' · '+esc(l.id.slice(-5));
    if(F.credit.pendingCreditTxs(l.id).length)options.push('<option value="pay:'+esc(l.id)+'">冲抵信用挂账 · '+label+'</option>');
    options.push('<option value="new:'+esc(l.id)+'">补记普通还款 · '+label+'</option>');
  }
  return options.join('');
}
function renderReview(){
  const rows=reviewItems(),box=$('checks4');
  const hidden=F.state.privacyMode;
  const btn=(op,label,id='',cls='')=>'<button type="button" class="'+cls+'" data-review="'+op+'" data-ref="'+esc(id)+'">'+esc(label)+'</button>';
  const links=(ids)=>ids.map((id,i)=>{
    const t=F.models.Store.findTx(id);
    return btn('tx','对照 '+(i+1)+' · '+(t?.item||'交易')+(F.ledger.repaymentOf(t)?'（已关联）':'')+' · '+id.slice(-5),id);
  }).join('');
  const cards=rows.map(row=>{
    const {kind,id}=row;
    let actions='',detail='';
    if(kind==='balance'){
      actions=btn('debt','定位负债',id);
      if(row.allowed&&!hidden)actions+=btn('balance','预览余额修正',id,'primary');
      detail=row.allowed?'先与平台全部未还金额核对。推算不符时，请核对期初本金和遗漏的交易。':'请先核对关联借款、期初本金和待还挂账，当前不宜按推算值修正。';
    }else if(kind==='missing'){
      actions=btn('repay','定位还款',id);
    }else if(kind==='twins'){
      actions=links([id,...row.others]);
    }else{
      actions=btn('tx','定位交易',id);
      if(kind==='orphan'){
        const t=F.models.Store.findTx(id);
        if(row.others.length){
          detail='以下交易同日、同账户、同金额。请核实实际扣款次数。';
          actions+=links(row.others);
          if(!hidden)actions+=btn('remove','预览移除本笔重复支出',id,'danger');
        }
        if(!hidden){
          const opts=linkOptions(t);
          detail+='<details style="margin-top:10px"><summary style="cursor:pointer;color:var(--cyan);font-weight:600">重新关联还款</summary>'+
            (opts?'<p>已有还款优先选「补关联」。仅有扣款时再补记。信用挂账按到期先后冲抵，请核对预览中的明细。</p>'+
            '<label>关联目标<select data-target><option value="">请选择还款记录或负债</option>'+opts+'</select></label>'+
            '<label hidden data-split>偿还本金（元）<input data-principal inputmode="decimal" placeholder="留空按全额本金，差额计为利息"></label>'+
            '<div class="actions">'+btn('link','预览关联',id,'primary')+'</div>':'<p>请先在负债页登记对应负债。</p>')+'</details>';
        }
      }
    }
    return '<article class="notice" style="margin:12px 0;line-height:1.65"><strong class="amber">'+esc(row.title)+'</strong>'+
      '<div>'+esc(row.text)+'</div><div class="actions" style="margin:8px 0">'+actions+'</div>'+detail+'</article>';
  });
  const undo=undoRev===F.database.revision&&!hidden;
  box.innerHTML='<div class="actions" style="justify-content:space-between"><b class="'+(rows.length?'amber':'green')+'">'+
    (rows.length?rows.length+' 项待核对':'未发现关联异常')+'</b><span class="mini">修复前自动保存快照</span>'+
    (undo?btn('undo','撤销上次修复'):'')+'</div>'+
    (hidden?'<p class="mini">显示金额后可预览和修复。</p>':'')+cards.join('');
  box.onchange=e=>{
    if(e.target.matches('[data-target]'))e.target.closest('details').querySelector('[data-split]').hidden=!e.target.value.startsWith('new:');
  };
  box.onclick=async e=>{
    const b=e.target.closest('button[data-review]');
    if(!b||b.disabled)return;
    const {review:op,ref:id}=b.dataset;
    if(['tx','debt','repay'].includes(op))return locateReview(op,id);
    const form=b.closest('details');
    const choice=form?.querySelector('[data-target]').value||'';
    const principal=choice.startsWith('new:')?form.querySelector('[data-principal]').value.trim():'';
    b.disabled=true;
    try{await commitRepair(op,id,choice,principal)}
    catch(err){alert('未完成修复。'+err.message)}
    finally{b.disabled=false}
  };
  return rows;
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
 let lines=['日期,类型,一级分类,二级分类,商品,商家,金额,数量,支付方式,必要性,账户,转入账户,关联类型,记录编号,一级分类编号,二级分类编号'];
 for(let t of F.ledger.sortedTxDesc()){
 let linked=F.ledger.repaymentOf(t)||t.creditRepayTx?'还款':t.creditLiabilityId?'信用挂账':t.borrowLiabilityId||t.type==='借款'?'借款':'';
 lines.push([F.models.txStamp(t),t.type,t.category,t.subcategory||'',t.item,t.merchant,t.amount,t.qty,t.payment,t.necessity,names[t.accountId]||'',names[t.toAccountId]||'',linked,t.id,t.categoryId||'',t.subcategoryId||''].map(q).join(','))
 }
 return '\uFEFF'+lines.join('\r\n')
}
function inspectCSV(raw){
 let rows=parseCSV(raw),head=rows[0]?.[0]?.trim()==='日期',start=head?1:0;
 const acc=new Map();
 for(const a of F.state.db.accounts)for(const key of [a.name,...(a.formerNames||[])]){
   acc.set(key,acc.has(key)&&acc.get(key)!==a.id?null:a.id);
 }
 const items=[],errors=[],known=new Set(F.state.db.transactions.map(t=>t.id)),seen=new Map(),local=new Map(),fileIds=new Set();
 const twoLevels=head&&rows[0][3]?.trim()==='二级分类';
 let duplicates=0,linked=0;
 const suspects=[],similar=new Set();
 const base=t=>[t.date,t.time||'',t.type,t.item,t.merchant,round(t.amount),num(t.qty,1),t.payment,t.necessity,t.accountId,t.toAccountId||''];
 const key=t=>JSON.stringify([...base(t),t.categoryId||t.category,t.subcategoryId||t.subcategory||'']);
 for(const t of F.state.db.transactions){seen.set(key(t),true);similar.add(JSON.stringify(base(t)))}
 for(let i=start;i<rows.length;i++){
 let a=rows[i],err=m=>errors.push('第 '+(i+1)+' 条 · '+m);
 const layered=twoLevels||!head&&[14,16].includes(a.length);
 const numbered=layered&&(head?rows[0][14]==='一级分类编号':a.length===16);
 const [pid,cid]=numbered?a.splice(14,2):[];
 if(layered&&a.length<11){err('缺少二级分类列，请按模板填写');continue}
 const subcategory=layered?a.splice(3,1)[0].trim():'';
 if(a.length<10||a.length>13){err('字段数量不符');continue}
 let [date,type,category,item,merchant,amount,qty,payment,necessity,name,to,kind,id]=a;
 if(kind||type==='借款'||payment==='信用挂账'||/^还款：|^信用还款：/.test(item)){linked++;continue}
 const stamp=/^(\d{4}-\d{2}-\d{2})(?:[ T](.+))?$/.exec(date.trim());
 const time=stamp?F.models.txTime(stamp[2]):null;
 if(time===null){err('日期或时间格式错误，请使用 YYYY-MM-DD HH:MM:SS');continue}
 date=stamp[1];
 if(!validDay(date)||!['支出','收入','退款','转账'].includes(type)){err('日期或交易类型错误');continue}
 if(acc.get(name)===null||type==='转账'&&acc.get(to)===null){err('账户名对应多张卡，请填写完整账户名称和尾号');continue}
 if(!acc.has(name)||type==='转账'&&(!acc.has(to)||acc.get(name)===acc.get(to))){err('账户不匹配，请先建立同名账户并核对转入账户');continue}
 if(!/^\d{1,11}(\.\d{1,2})?$/.test(amount)||!(+amount>0)||qty&&!(Number.isFinite(+qty)&&+qty>0)){err('金额或数量错误');continue}
 if(id&&(!/^[a-zA-Z0-9_-]{4,}$/.test(id)||id in Object.prototype)){err('记录编号不合法');continue}
 if(subcategory&&(!category.trim()||type==='转账'||['__none__','未细分'].includes(subcategory))){err('请检查一级和二级分类');continue}
 let t=F.models.normTx({id,date,time,type,category,subcategory,item,merchant,amount:+amount,qty:qty?+qty:1,payment,necessity,accountId:acc.get(name),toAccountId:type==='转账'?acc.get(to):''});
 try{F.categories.imported(t,pid,cid)}catch(e){err(e.message);continue}
 let k=key(t),prior=local.get(k)||0;local.set(k,prior+1);
 if(id&&(known.has(id)||fileIds.has(id))||!id&&(seen.has(k)||prior)){duplicates++;continue}
 const signature=JSON.stringify(base(t));
 if(!id&&similar.has(signature)){suspects.push(i+1);continue}
 similar.add(signature);
 if(id)fileIds.add(id);items.push(t)
 }
 return {items,duplicates,linked,errors,suspects}
}
async function importCsv(){
 let f=$('csvFile').files[0];if(!f)return alert('请选择 CSV 文件');
 try{
 let {items,duplicates,linked,errors,suspects}=inspectCSV(await f.text());
 let msg='可导入 '+items.length+' 笔，跳过重复 '+duplicates+' 笔、关联流水 '+linked+' 笔，格式或账户错误 '+errors.length+' 笔。';
 if(suspects.length)msg+=' 已暂跳过 '+suspects.length+' 笔疑似重复（第 '+suspects.join('、')+' 条）。无记录编号，除分类外信息相同，请核对。';
 $('csvResult').textContent=msg+' '+errors.slice(0,6).join(' / ');
 if(!items.length||!confirm(msg+'\n仅导入可用记录，确认继续？'))return;
 F.categories.include(items);
 for(let t of items)F.state.db.transactions.push(t);
 F.categories.filters();F.categories.budgets();F.categories.entry($('tType').value);
 F.database.save();$('csvResult').textContent='已导入 '+items.length+' 笔。'+$('csvResult').textContent;showToast('导入完成')
 }catch(e){$('csvResult').textContent='导入失败。'+e.message}
}
function exportCsv(){
 let url=URL.createObjectURL(new Blob([csvText()],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');
 a.href=url;a.download='finance_os_tx_'+todayLocal()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
function downloadTemplate(){
  var csv='日期,收支类型,一级分类,二级分类,商品/服务,商家,金额,数量,支付方式,必要性,账户名\n2024-01-01 12:30:15,支出,餐饮食品,午餐,便当,便利店,25.00,1,微信支付,必要,微信零钱\n';
  var blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'});
  var url=URL.createObjectURL(blob);var a=document.createElement('a');a.href=url;a.download='finance_os_template.csv';a.click();URL.revokeObjectURL(url);
}
function exportJson(){
  var blob=new Blob([JSON.stringify(F.state.db,null,2)],{type:'application/json'});
  var url=URL.createObjectURL(blob);var a=document.createElement('a');a.href=url;a.download='finance_os_backup_'+todayLocal()+'.json';a.click();URL.revokeObjectURL(url);
}

F.backup = Object.freeze({
  auditLedger, renderReview, planRepair, commitRepair,
  clearData,
  downloadTemplate,
  csvText, inspectCSV, exportCsv,
  exportJson,
  importCsv,
  inspectSaved,
  listCopies,
  replaceBook,
  restoreJson
});
})(window.FinanceOS);

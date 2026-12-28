(function (F) {
'use strict';
const { num, round, safeId, todayLocal, uid, validDay } = F.utils;

/* ---------- 数据模型 ---------- */
var TRANSFER_CATEGORY='内部账户划转';
var EXPENSE_CATS=['餐饮食品','居住生活','交通出行','购物消费','通讯数码','娱乐休闲','游戏充值','教育成长','医疗健康','人情往来','金融支出','花呗还款','信用卡还款','其他'];
var INCOME_CATS=['工资收入','其他'];
var BORROW_CATS=['消费贷','平台贷','房贷','车贷','亲友借款','信用卡','其他'];
function normAccount(a){
  a=a||{};
  return {id:safeId(a.id),opened:a.opened||'',bank:a.bank||'',cardTail:a.cardTail||'',cardAlias:a.cardAlias||'',
    formerNames:Array.isArray(a.formerNames)?a.formerNames.filter(x=>typeof x==='string'&&x):[],name:a.name||'未命名账户',type:a.type||'其他',initialBalance:num(a.initialBalance,0),note:a.note||'',status:a.status||'active'};
}
function normLiability(l){
  l=l||{};
  var p=num(l.principal,num(l.amount,0));
  return {
    id:safeId(l.id),name:l.name||'未命名负债',type:l.type||'其他',creditor:l.creditor||'',
    principal:p,remaining:num(l.remaining,p),annualRate:num(l.annualRate,0),
    repayMethod:l.repayMethod||'等额本息',billDay:l.billDay||'',dueDay:l.dueDay||'',
    totalPeriods:num(l.totalPeriods,0),paidPeriods:num(l.paidPeriods,0),
    ...(F.liabilities.customLoan(l)?{customOpening:num(l.customOpening,l.principal),customInterest:num(l.customInterest)}:{}),
    monthlyPayment:num(l.monthlyPayment,0),startDate:l.startDate||'',endDate:l.endDate||'',
    repayAsExpense:l.repayAsExpense!==false,note:l.note||'',borrowTxId:l.borrowTxId||''
  };
}
// Preserve calendar dates for balance cutoffs. An empty time means the original time is unknown.
function txTime(value){
  if(value===undefined||value==='')return '';
  if(typeof value!=='string')return null;
  const raw=value.trim().replace(/：/g,':');
  const m=/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw)||/^(\d{2})(\d{2})(\d{2})$/.exec(raw);
  if(!m||+m[1]>23||+m[2]>59||+m[3]>59)return null;
  return m[1].padStart(2,'0')+':'+m[2]+':'+(m[3]||'00');
}
function txStamp(t){return t.date+(t.time?' '+t.time:'')}
function normTx(t){
  t=t||{};
  var txType=t.type||'支出';
  var txCategory=t.category||'其他';
  if(txType==='转账')txCategory=TRANSFER_CATEGORY;
  return {
    id:safeId(t.id),date:t.date||todayLocal(),time:txTime(t.time)||'',type:txType,category:txCategory,
    categoryId:t.categoryId||'',subcategoryId:t.subcategoryId||'',
    subcategory:F.categories.scope(txType)&&typeof t.subcategory==='string'?t.subcategory:'',
    item:t.item||'',merchant:t.merchant||'',amount:num(t.amount,0),
    qty:num(t.qty,1),payment:t.payment||'其他',necessity:t.necessity||'待判断',
    accountId:t.accountId||'',toAccountId:t.toAccountId||'',borrowLiabilityId:t.borrowLiabilityId||'',
    creditLiabilityId:t.creditLiabilityId||'',creditStatus:t.creditStatus||'',
    creditDueDate:t.creditDueDate||'',creditRepaymentId:t.creditRepaymentId||'',
    creditRepaidDate:t.creditRepaidDate||'',creditRepaidAmount:num(t.creditRepaidAmount,0),
    creditRepaymentIds:Array.isArray(t.creditRepaymentIds)?t.creditRepaymentIds.filter(Boolean):[],
    creditRepayTx:!!t.creditRepayTx,creditRepay:!!t.creditRepay
  };
}

function processLoadedData(x){
  F.state.db={schema:4,pastAssets:[],accounts:[],transactions:[],assets:[],liabilities:[],repayments:[],adjustments:[],budgets:[],
      investDaily:[],investProducts:[],investTxns:[],investValuations:[],investPlans:[],investCashFlows:[]};
  if(x&&typeof x==='object'){
    F.state.db.accounts=Array.isArray(x.accounts)?x.accounts:[];
    F.state.db.transactions=Array.isArray(x.transactions)?x.transactions:[];
    F.state.db.assets=Array.isArray(x.assets)?x.assets:[];
    F.state.db.pastAssets=Array.isArray(x.pastAssets)?x.pastAssets:[];
    F.state.db.liabilities=Array.isArray(x.liabilities)?x.liabilities:[];
    F.state.db.repayments=Array.isArray(x.repayments)?x.repayments:[];
    F.state.db.adjustments=Array.isArray(x.adjustments)?x.adjustments:[];
    F.state.db.budgets=Array.isArray(x.budgets)?x.budgets:[];
    F.state.db.investProducts=Array.isArray(x.investProducts)?x.investProducts:[];
    F.state.db.investTxns=Array.isArray(x.investTxns)?x.investTxns:[];
    F.state.db.investValuations=Array.isArray(x.investValuations)?x.investValuations:[];
    F.state.db.investPlans=Array.isArray(x.investPlans)?x.investPlans:[];
    F.state.db.investCashFlows=Array.isArray(x.investCashFlows)?x.investCashFlows:[];
  }
  if(x&&x.schema===4){F.state.db.pastAssets=F.state.db.pastAssets.map(a=>({...a}))}
  var oldDebts=F.state.db.assets.filter(function(a){return a&&a.type==='负债'});
  if(oldDebts.length){
    F.state.db.liabilities=F.state.db.liabilities.concat(oldDebts.map(function(a){return normLiability({name:a.name,principal:a.amount,remaining:a.amount,type:'其他'})}));
    F.state.db.assets=F.state.db.assets.filter(function(a){return !(a&&a.type==='负债')});
  }
  F.state.db.accounts=F.state.db.accounts.map(normAccount);
  F.state.db.transactions=F.state.db.transactions.map(normTx);
  F.state.db.transactions.forEach(t=>{if(F.ledger.creditPurchase(t))t.accountId=''});
  F.state.db.assets=F.state.db.assets.map(function(a){
    a=a||{};
    return {id:safeId(a.id),since:a.since||'',name:a.name||'未命名资产',type:a.type||'其他',org:a.org||'',note:a.note||'',amount:num(a.amount,0)};
  });
  F.state.db.liabilities=F.state.db.liabilities.map(normLiability);
  F.state.db.repayments=F.state.db.repayments.map(function(r){
    r=r||{};
    return {id:safeId(r.id),accountId:r.accountId||'',liabilityId:r.liabilityId||'',date:r.date||todayLocal(),amount:num(r.amount,0),
      principal:num(r.principal,0),interest:num(r.interest,0),
      ...(r.customMode?{customMode:r.customMode,unsplit:!!r.unsplit,newInterest:r.newInterest??null,pooled:num(r.pooled)}:{}),
      actualDeducted:(r.actualDeducted!==undefined?num(r.actualDeducted,0):num(r.principal,0)),
      countPeriod:!!r.countPeriod,periods:num(r.periods,0),asExpense:!!r.asExpense,txId:r.txId||'',note:r.note||'',
      creditRepay:!!r.creditRepay,creditTxIds:Array.isArray(r.creditTxIds)?r.creditTxIds.filter(Boolean):(r.creditTxId?[r.creditTxId]:[]),
      creditAllocations:Array.isArray(r.creditAllocations)?r.creditAllocations.filter(function(a){return a&&a.txId}):[]};
  });
  F.state.db.adjustments=F.state.db.adjustments.map(function(a){
    a=a||{};
    return {id:safeId(a.id),accountId:a.accountId||'',date:a.date||todayLocal(),time:txTime(a.time)||'',amount:num(a.amount,0),note:a.note||'余额调整'};
  });
  F.state.db.budgets=F.state.db.budgets.map(function(b){
    b=b||{};
    return {id:safeId(b.id),month:b.month||todayLocal().slice(0,7),category:b.category||'其他',subcategory:b.subcategory||'',categoryId:b.categoryId||'',subcategoryId:b.subcategoryId||'',amount:num(b.amount,0)};
  });
  /* 投资数据归一 */
  F.state.db.investProducts=F.state.db.investProducts.map(function(p){
    p=p||{};
    return {id:safeId(p.id),name:p.name||'未命名产品',code:p.code||'',platform:p.platform||'',category:p.category||'其他',
      byShare:!!p.byShare,accountId:p.accountId||'',note:p.note||'',openingDate:validDay(p.openingDate)?p.openingDate:'',openingValue:round(p.openingValue)};
  });
  F.state.db.investDaily=F.investment.dailyClean(x&&x.investDaily);
  F.state.db.investTxns=F.state.db.investTxns.map(function(t){
    t=t||{};
    return {id:safeId(t.id),productId:t.productId||'',date:t.date||todayLocal(),type:t.type==='sell'?'sell':'buy',
      amount:num(t.amount,0),fee:num(t.fee,0),shares:num(t.shares,0),nav:num(t.nav,0),
      costBasis:num(t.costBasis,0),realized:num(t.realized,0),accountId:t.accountId||'',
      planId:t.planId||'',pending:!!t.pending,note:t.note||''};
  });
  F.state.db.investValuations=F.state.db.investValuations.map(function(v){
    v=v||{};
    return {id:safeId(v.id),productId:v.productId||'',date:v.date||todayLocal(),
      marketValue:num(v.marketValue,0),shares:num(v.shares,0),nav:num(v.nav,0)};
  });
  F.state.db.investPlans=F.state.db.investPlans.map(function(p){
    p=p||{};
    return {id:safeId(p.id),productId:p.productId||'',amount:num(p.amount,0),freq:p.freq||'每月',
      day:num(p.day,1),start:p.start||todayLocal(),lastRun:p.lastRun||'',accountId:p.accountId||'',
      status:p.status||'active'};
  });
  F.state.db.investCashFlows=F.state.db.investCashFlows.map(function(f){
    f=f||{};
    return {id:safeId(f.id),date:f.date||todayLocal(),time:txTime(f.time)||'',accountId:f.accountId||'',
      amount:num(f.amount,0),refType:f.refType||'',refId:f.refId||'',note:f.note||''};
  });
  F.categories.load(x?.categoryTree);
  F.state.invalidateCaches();
}


/* ---------- Store ---------- */
var Store={
  findTx:function(id){return F.state.db.transactions.find(function(x){return x.id===id})},
  findLiability:function(id){return F.state.db.liabilities.find(function(x){return x.id===id})},
  addTx:function(data){var tx=normTx(data);F.categories.include([tx]);F.state.db.transactions.push(tx);return tx},
  addLiability:function(data){var l=normLiability(data);F.state.db.liabilities.push(l);return l},
  addRepayment:function(data){var r=Object.assign({id:uid(),creditRepay:false,creditTxIds:[],creditAllocations:[]},data);F.state.db.repayments.push(r);return r},
  addAccount:function(data){var a=normAccount(data);F.state.db.accounts.push(a);return a}
};

F.models = Object.freeze({
  get BORROW_CATS() { return BORROW_CATS },
  get EXPENSE_CATS() { return EXPENSE_CATS },
  get INCOME_CATS() { return INCOME_CATS },
  get Store() { return Store },
  get TRANSFER_CATEGORY() { return TRANSFER_CATEGORY },
  txTime, txStamp, normTx,
  processLoadedData
});
})(window.FinanceOS);

// 分类目录按收支类型隔离。账本保留原一级分类字段，未细分的记录用空字符串。
(function(F){
'use strict';
const {$,esc,money,showToast}=F.utils;
const seeds={
  '餐饮食品':'早餐 午餐 晚餐 外卖 零食 饮料 买菜',
  '居住生活':'房租 水费 电费 燃气费 物业费 日用品',
  '交通出行':'公交 地铁 打车 加油 停车',
  '购物消费':'衣服 鞋子 电子产品 家居用品',
  '通讯数码':'话费 宽带 数码配件','娱乐休闲':'电影 旅游 会员订阅',
  '游戏充值':'月卡 道具','教育成长':'书籍 课程 考试报名 AI工具',
  '医疗健康':'门诊 药品 体检','人情往来':'礼物 红包 聚餐',
  '金融支出':'贷款利息 手续费 违约金','工资收入':'基本工资 奖金 津贴 加班费'
};
const scope=type=>type==='收入'?'income':type==='支出'||type==='退款'?'expense':'';
const find=(rows,name)=>rows.find(row=>row.name===name);
const child=name=>({id:F.utils.uid(),name,hidden:false});
const parent=name=>({...child(name),children:[]});
const tree=()=>F.state.db.categoryTree;
const path=t=>t.category+(t.subcategory?' / '+t.subcategory:'');
const roleNames=['金融支出','信用卡还款','花呗还款'];
function initial(names){
  return names.map(name=>({...parent(name),...(roleNames.includes(name)?{role:name}:{}),
    children:(seeds[name]||'').split(' ').filter(Boolean).map(child)}));
}
// A legacy book must produce the same IDs when previewed, audited or opened in another tab.
// The legacy path is used once only. New categories (including reused names) get fresh IDs.
function legacyId(group,...names){
  return 'old_'+group+'_'+names.map(name=>Array.from(name,ch=>ch.codePointAt(0).toString(16)).join('_')).join('--');
}
const byId=(list,id)=>id?list.find(x=>x.id===id):null;
function validate(data,fail,book){
  const ids=new Set(),index=new Map();
  function check(rows,group,p){
    if(!Array.isArray(rows)||!p&&!rows.some(x=>x&&!x.hidden))fail('分类目录无效或没有可用的一级分类');
    const names=new Set(),roles=new Set();
    for(const row of rows){
      if(!row||typeof row.name!=='string'||!row.name.trim()||names.has(row.name)||typeof row.hidden!=='boolean')fail('分类名称无效或重复');
      names.add(row.name);
      if(data.version===2||row.id!==undefined){
        if(typeof row.id!=='string'||!/^[-_a-zA-Z0-9]{4,}$/.test(row.id)||ids.has(row.id))fail('分类编号无效或重复');
        ids.add(row.id);index.set(row.id,{group,parent:p?.id||''});
      }
      if(row.aliases!==undefined&&(!Array.isArray(row.aliases)||row.aliases.some(x=>typeof x!=='string'||!x.trim())))fail('分类旧名称格式不正确');
      if(!p){
        if(row.role!==undefined){
          if(!roleNames.includes(row.role)||roles.has(row.role))fail('还款分类配置无效');
          roles.add(row.role);
        }
        check(row.children,group,row);
      }
    }
  }
  if(data!==undefined){
    if(data?.version!==undefined&&data.version!==2)fail('分类目录版本不兼容');
    for(const group of ['expense','income'])check(data?.[group],group,null);
  }
  if(!book)return;
  for(const key of ['transactions','budgets'])for(const row of book[key]){
    const group=key==='budgets'?'expense':scope(row.type);
    if(!row.categoryId&&!row.subcategoryId){
      if(group&&data?.version===2)fail('缺少交易或预算的一级分类编号');
      continue;
    }
    const p=index.get(row.categoryId),c=index.get(row.subcategoryId);
    if(!p||p.parent||p.group!==group)fail('一级分类编号与收支类型不符');
    if(row.subcategoryId?(!c||c.parent!==row.categoryId):row.subcategory)fail('二级分类编号与所属分类不符');
  }
}
// Bind once. Existing views and backups can still read the current names, even after a rename.
function attach(row,p,c){
  row.categoryId=p.id;row.subcategoryId=c?.id||'';
  Object.defineProperties(row,{
    category:{enumerable:true,configurable:true,get:()=>p.name},
    subcategory:{enumerable:true,configurable:true,get:()=>c?.name||''}
  });
  return row;
}
function include(rows,group,legacy=false){
  for(const row of rows){
    const kind=group||scope(row.type),list=tree()[kind];
    if(!list)continue;
    let p=row.categoryId?byId(list,row.categoryId):find(list,row.category);
    if(!p){
      if(row.categoryId)throw Error('无法匹配一级分类编号');
      p=parent(row.category||'其他');
      if(legacy)p.id=legacyId(kind,p.name);
      list.push(p);
    }
    let c=row.subcategoryId?byId(p.children,row.subcategoryId):find(p.children,row.subcategory);
    if(!c&&row.subcategoryId)throw Error('无法匹配二级分类编号');
    if(!c&&row.subcategory){
      c=child(row.subcategory);
      if(legacy)c.id=legacyId(kind,p.name,c.name);
      p.children.push(c);
    }
    attach(row,p,c);
  }
}
function load(saved){
  validate(saved,msg=>{throw Error(msg)});
  const db=F.state.db;
  db.categoryTree=saved?JSON.parse(JSON.stringify(saved)):
    {expense:initial(F.models.EXPENSE_CATS),income:initial(F.models.INCOME_CATS)};
  const legacy=saved?.version!==2;
  if(legacy){
    for(const kind of ['expense','income'])for(const p of tree()[kind]){
      p.id=legacyId(kind,p.name);
      for(const c of p.children)c.id=legacyId(kind,p.name,c.name);
    }
  }
  tree().version=2;
  include(db.transactions,null,legacy);include(db.budgets,'expense',legacy);
}
function imported(row,pid,cid){
  const list=tree()[scope(row.type)];
  if(!list)return row;
  function lookup(rows,id,name){
    const direct=byId(rows,id);
    if(direct&&(direct.name===name||direct.aliases?.includes(name)))return direct;
    const exact=find(rows,name);
    if(!name)return exact;
    const aliases=rows.filter(x=>x.aliases?.includes(name));
    if(aliases.length+(exact?1:0)>1)throw Error('旧分类名称有多个匹配，请核对分类');
    return exact||aliases[0];
  }
  const p=lookup(list,pid,row.category);
  if(p){
    const c=lookup(p.children,cid,row.subcategory);
    row.category=p.name;row.categoryId=p.id;
    if(c){row.subcategory=c.name;row.subcategoryId=c.id}
  }
  return row;
}
function role(name){return tree()?.expense.find(p=>p.role===name)?.name||name}
function options(id,rows,desired,first){
  const el=$(id);
  const opts=rows.map(x=>typeof x==='string'?[x,x]:[x.name,x.label||x.name+(x.hidden?'（已停用）':'')]);
  if(first)opts.unshift(first);
  const html=opts.map(([v,label])=>'<option value="'+esc(v)+'">'+esc(label)+'</option>').join('');
  if(el.dataset.choices!==html){el.innerHTML=html;el.dataset.choices=html}
  el.value=opts.some(r=>r[0]===desired)?desired:(opts[0]?.[0]||'');
  return el.value;
}
function entry(type,cat=$('tCategory').value,sub=$('tSub').value){
  const group=scope(type),old=F.state.db.transactions.find(t=>t.id===F.state.editingTxId);
  const keep=old&&scope(old.type)===group?old:null;
  let list=group?tree()[group].filter(p=>!p.hidden||p.name===keep?.category):
    type==='转账'?[F.models.TRANSFER_CATEGORY]:F.models.BORROW_CATS.slice();
  if(type==='借款'&&old?.type==='借款'&&!list.includes(old.category))list.push(old.category);
  const name=options('tCategory',list,cat);
  const p=group&&find(list,name);
  $('wrapSub').hidden=!group;
  const children=p?p.children.filter(c=>!c.hidden||keep?.category===name&&keep.subcategory===c.name):[];
  options('tSub',children,sub,['','不细分']);
}
function budgets(cat=$('bCategory').value,sub=$('bSub').value){
  const list=tree().expense.filter(p=>!p.hidden);
  const name=options('bCategory',list,cat);
  options('bSub',find(list,name)?.children.filter(c=>!c.hidden)||[],sub,['','整个一级分类']);
}
function filters(cat=$('filterCat').value,sub=$('filterSub').value){
  const ft=$('filterType').value||'全部';
  const parents=[],kids=[];
  function add(group,label){
    if(ft!=='全部'&&(ft==='支出和退款'?'expense':scope(ft))!==group)return;
    for(const p of tree()[group]){
      parents.push({name:p.id,label:p.name,kind:label});
      for(const c of p.children)kids.push({name:c.id,label:c.name,kind:label+' / '+p.name,parent:p.id});
    }
  }
  add('expense','支出');add('income','收入');
  if(ft==='借款'||ft==='全部'){
    const names=new Set(F.models.BORROW_CATS);
    for(const t of F.state.db.transactions)if(t.type==='借款')names.add(t.category);
    for(const n of names)parents.push({name:'loan:'+n,label:n,kind:'借款'});
  }
  if(ft==='全部'||ft==='转账')parents.push({name:'transfer',label:F.models.TRANSFER_CATEGORY,kind:'转账'});
  function choices(list){
    const counts=new Map();
    for(const r of list)counts.set(r.label,(counts.get(r.label)||0)+1);
    return list.map(r=>({name:r.name,label:r.label+(counts.get(r.label)>1?' · '+r.kind:'')}));
  }
  // Select values are IDs. Text is also accepted by the existing overview shortcuts.
  const key=(rows,v)=>rows.find(x=>x.name===v)?.name||rows.find(x=>x.label===v)?.name||v;
  const parent=options('filterCat',choices(parents),cat==='全部'?cat:key(parents,cat),['全部','全部']);
  const visible=kids.filter(x=>parent==='全部'||x.parent===parent);
  options('filterSub',[{name:'__none__',label:'未细分'},...choices(visible)],key(visible,sub),['','全部']);
}
function filterKey(t){
  return t.type==='转账'?'transfer':t.type==='借款'?'loan:'+t.category:t.categoryId;
}
function form(group,cat,sub){
  const list=tree()[group];
  $('catGroup').value=group;
  const p=find(list,options('catParent',list,cat));
  options('catChild',p.children,sub,['','选择二级分类']);
  const c=find(p.children,$('catChild').value);
  $('catDrop').textContent=p.hidden?'恢复一级':'删除一级';
  $('subDrop').textContent=c?.hidden?'恢复二级':'删除二级';
  $('subDrop').disabled=$('subRename').disabled=!c;
  $('subAdd').disabled=p.hidden;
  $('catName').value='';$('subName').value='';
  $('catName').placeholder='一级名称';
  $('subName').placeholder='二级名称';
  $('catMsg').textContent=p.hidden?'一级已停用。恢复后可以继续使用。':'分类编号固定。改名后历史交易和预算同步显示新名称，已使用的分类停用后可恢复。';
}
function manager(){
  form($('catGroup').value||'expense',$('catParent').value,$('catChild').value);
}
function edit(group,level,action,cat,sub,raw){
  const list=tree()[group],p=find(list,cat);
  if(!p)throw Error('请先选择一级分类。');
  const nested=level===2,rows=nested?p.children:list;
  const target=nested?find(rows,sub):p;
  const name=raw.trim();
  const matches=r=>r.categoryId===p.id&&(!nested||r.subcategoryId===target?.id);
  const tx=F.state.db.transactions.filter(t=>scope(t.type)===group&&matches(t));
  const bs=group==='expense'?F.state.db.budgets.filter(matches):[];
  const refs=tx.concat(bs);
  const label=cat+(nested?' / '+sub:'');
  let nextCat=cat,nextSub=sub,message;
  if(action==='add'||action==='rename'){
    if(!name||name.length>32||/[\x00-\x1f]/.test(name))throw Error('请填写 1 至 32 个字符的分类名。');
    if(['全部','未细分','__none__',F.models.TRANSFER_CATEGORY].includes(name))throw Error('此名称用于系统筛选，请换一个名称。');
    if(find(rows,name))throw Error('同一层级已有此名称，请换一个名称或恢复已停用的分类。');
    if(action==='add'){
      if(nested&&p.hidden)throw Error('请先恢复一级分类。');
      rows.push(nested?child(name):parent(name));message='已添加 '+name;
    }else{
      if(!target)throw Error('请选择要改名的分类。');
      if(refs.length&&!confirm('将「'+label+'」改名为「'+name+'」？同步更新 '+tx.length+' 笔交易和 '+bs.length+' 条预算，金额保持不变。'))return;
      target.aliases=[...new Set([...(target.aliases||[]),target.name])].filter(x=>x!==name);
      target.name=name;
      message='已更新分类名称';
    }
    if(nested)nextSub=name;else{nextCat=name;if(action==='add')nextSub=''}
  }else{
    if(!target)throw Error('请选择分类。');
    if(target.hidden){target.hidden=false;message='已恢复 '+label}
    else{
      if(!nested&&rows.filter(r=>!r.hidden).length===1)throw Error('请至少保留一个可用的一级分类。');
      const archive=refs.length>0||target.role;
      const why=refs.length?'关联 '+tx.length+' 笔交易和 '+bs.length+' 条预算。':'此分类用于自动还款记账。';
      if(!confirm(archive?'「'+label+'」'+why+'将从新增选项中停用，保留原记录，可恢复。继续？':
        '删除未使用的「'+label+'」'+(!nested?'及其 '+target.children.length+' 个二级分类':'')+'？'))return;
      if(archive){target.hidden=true;message='已停用，历史记录保留'}
      else{rows.splice(rows.indexOf(target),1);message='已删除未使用的分类'}
    }
  }
  function pair(main,minor){
    const a=$(main).value,b=$(minor).value;
    if(action!=='rename'||a!==cat)return [a,b];
    return nested?[a,b===sub?name:b]:[name,b];
  }
  const type=$('tType').value;
  const selected=scope(type)===group?pair('tCategory','tSub'):[$('tCategory').value,$('tSub').value];
  if(action==='add'&&!F.state.editingTxId&&scope(type)===group)entry(type,nextCat,nextSub);
  else entry(type,...selected);
  if(group==='expense')budgets(...pair('bCategory','bSub'));
  filters();
  form(group,nextCat,nextSub);
  $('catMsg').textContent=message;
  F.database.save();
  showToast(message,'success');
}
function bind(){
  $('tCategory').addEventListener('change',()=>entry($('tType').value,$('tCategory').value,''));
  $('tType').addEventListener('change',()=>entry($('tType').value,'',''));
  $('bCategory').addEventListener('change',()=>budgets($('bCategory').value,''));
  $('filterCat').addEventListener('change',()=>filters($('filterCat').value,''));
  $('catGroup').addEventListener('change',()=>form($('catGroup').value,'',''));
  $('catParent').addEventListener('change',()=>form($('catGroup').value,$('catParent').value,''));
  $('catChild').addEventListener('change',manager);
  $('catGroup').addEventListener('change',()=>{$('catName').focus()});
  $('catManage').addEventListener('toggle',()=>{
    if($('catManage').open)form(scope($('tType').value)||'expense',$('tCategory').value,$('tSub').value);
  });
  for(const prefix of ['cat','sub'])for(const op of ['Add','Rename','Drop']){
    $(prefix+op).onclick=()=>{
      try{edit($('catGroup').value,prefix==='cat'?1:2,op.toLowerCase(),$('catParent').value,$('catChild').value,$(prefix+'Name').value)}
      catch(e){$('catMsg').textContent=e.message}
    };
  }
  filters();budgets();manager();
}
function breakdown(ts,income=false,links=false){
  const map=new Map();
  for(const t of ts){
    if(scope(t.type)!==(income?'income':'expense'))continue;
    const name=t.category||'其他',sub=t.subcategory||'';
    if(!map.has(name))map.set(name,{name,total:0,kids:new Map()});
    const p=map.get(name),cents=Math.round(t.amount*100)*(t.type==='退款'?-1:1);
    p.total+=cents;p.kids.set(sub,(p.kids.get(sub)||0)+cents);
  }
  const max=[...map.values()].reduce((v,p)=>Math.max(v,Math.abs(p.total)),1);
  return [...map.values()].sort((a,b)=>b.total-a.total).map(p=>{
    const kids=[...p.kids].sort((a,b)=>b[1]-a[1]);
    const percentVisible=!F.state.privacyMode&&p.total>0&&kids.every(k=>k[1]>=0);
    const bar=F.state.privacyMode?'':'<div class="catTrack"><i style="width:'+(100*Math.abs(p.total)/max)+'%;background:'+(income?'#42d6a4':p.total<0?'#ffbd66':'#35b9e8')+'"></i></div>';
    return '<details class="catBreak"'+(map.size===1?' open':'')+'><summary>'+esc(p.name)+'<b>'+money(p.total/100)+'</b>'+bar+'</summary>'+
      kids.map(([sub,cents])=>{
        const tag=links?'button':'div';
        const pct=percentVisible?(cents*100/p.total).toFixed(1)+'%':'';
        return '<'+tag+' class="catLine"'+(links?' type="button" data-act="jumpCat" data-cat="'+esc(p.name)+'" data-sub="'+esc(sub||'__none__')+'"':'')+'><span>'+esc(sub||'未细分')+'</span><small>'+pct+'</small><b>'+money(cents/100)+'</b></'+tag+'>';
      }).join('')+'</details>';
  }).join('')||'<div class="empty">暂无记录</div>';
}
F.categories=Object.freeze({scope,path,role,validate,load,include,imported,filterKey,entry,budgets,filters,bind,edit,breakdown});
})(window.FinanceOS);

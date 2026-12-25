window.FinanceOS = {};

(function (F) {
'use strict';

var privacyMode=false;
var editingLid=null, editingTxId=null, editingRepayId=null;
var monthlyTouched=false;
var liabTypeFilter='';
var db={schema:4,pastAssets:[],
  accounts:[],transactions:[],assets:[],liabilities:[],repayments:[],adjustments:[],budgets:[],
  investDaily:[],investProducts:[],investTxns:[],investValuations:[],investPlans:[],investCashFlows:[]
};

/* ========== 缓存层 ========== */
var _cache={balances:null,accNames:null,txSorted:null,txByMonth:null,repayIndex:null,repaySorted:null,adjSorted:null};
var _accSig='';
var _liabSelSig='';
function invalidateCaches(){
  _cache={balances:null,accNames:null,txSorted:null,txByMonth:null,repayIndex:null,repaySorted:null,adjSorted:null};
  _accSig='';_liabSelSig='';
}

F.state = Object.freeze({
  get _accSig() { return _accSig }, set _accSig(value) { _accSig = value },
  get _cache() { return _cache }, set _cache(value) { _cache = value },
  get _liabSelSig() { return _liabSelSig }, set _liabSelSig(value) { _liabSelSig = value },
  get db() { return db }, set db(value) { db = value },
  get editingLid() { return editingLid }, set editingLid(value) { editingLid = value },
  get editingRepayId() { return editingRepayId }, set editingRepayId(value) { editingRepayId = value },
  get editingTxId() { return editingTxId }, set editingTxId(value) { editingTxId = value },
  invalidateCaches,
  get liabTypeFilter() { return liabTypeFilter }, set liabTypeFilter(value) { liabTypeFilter = value },
  get monthlyTouched() { return monthlyTouched }, set monthlyTouched(value) { monthlyTouched = value },
  get privacyMode() { return privacyMode }, set privacyMode(value) { privacyMode = value }
});
})(window.FinanceOS);

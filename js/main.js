(function (F) {
'use strict';
const { $, bindMoneyInputs, todayLocal } = F.utils;

/* ---------- 启动 ---------- */
F.database.initDB().then(function(){return F.database.load()}).then(function(){
  $('month').value=todayLocal().slice(0,7);
  $('tDate').value=todayLocal();
  $('rDate').value=todayLocal();
  $('ibDate').value=todayLocal();
  $('isDate').value=todayLocal();
  $('ivDate').value=todayLocal();
  $('iplStart').value=todayLocal();
  bindMoneyInputs();
  F.app.bindAllEvents();
  F.transactions.updateTxFormFields();
  F.investment.runInvestPlans();
  F.app.render();
}).catch(function(err){
  console.error(err);
  alert('数据库初始化失败：'+(err&&err.message||err)+'\n请检查浏览器是否支持 IndexedDB。');
});
})(window.FinanceOS);

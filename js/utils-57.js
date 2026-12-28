(function (F) {
'use strict';

function $(id){return document.getElementById(id)}
function uid(){return (window.crypto&&typeof crypto.randomUUID==='function')?crypto.randomUUID():'id'+Date.now().toString(36)+Math.random().toString(36).slice(2,8)}
function num(v,d){var n=Number(v);return isFinite(n)?n:(d===undefined?0:d)}
function round(v){return Math.round(num(v)*100)/100}
function roundShares(v){return Math.round(num(v)*10000)/10000}
function money(n){
  if(F.state.privacyMode)return '¥****';
  return '¥'+Number(n||0).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
}
function moneyByType(r){
  var t=r.type||'支出';
  if(t==='收入'||t==='退款')return '<span class="green">+'+money(r.amount)+'</span>';
  if(t==='借款')return '<span class="cyan">+'+money(r.amount)+'</span>';
  if(t==='转账')return '<span class="muted">'+money(r.amount)+'</span>';
  return '<span class="red">-'+money(r.amount)+'</span>';
}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function safeId(x){return (typeof x==='string'&&/^[A-Za-z0-9_-]{4,}$/.test(x))?x:uid()}
function postingTime(date,old){
 if(old)return old.date===date?old.time||'':'';
 return date===todayLocal()?new Date().toTimeString().slice(0,8):'';
}
function todayLocal(){return fmtDateObj(new Date())}
function fmtDateObj(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function showToast(message,type){
  var wrap=$('toastWrap');if(!wrap)return;
  var el=document.createElement('div');el.className='toast '+(type||'success');el.textContent=message;
  wrap.appendChild(el);
  setTimeout(function(){el.style.opacity='0';el.style.transform='translateY(6px)';el.style.transition='all .18s ease';setTimeout(function(){el.remove()},220)},2400);
}
function sanitizeMoneyInput(value){
  var v=String(value==null?'':value).replace(/[^\d.]/g,'');
  var firstDot=v.indexOf('.');
  if(firstDot>=0)v=v.slice(0,firstDot+1)+v.slice(firstDot+1).replace(/\./g,'');
  var parts=v.split('.');
  if(parts.length===2)v=parts[0]+'.'+parts[1].slice(0,2);
  return v;
}
function bindMoneyInputs(){
  document.querySelectorAll('input[type="number"]').forEach(function(input){
    input.setAttribute('inputmode','decimal');
    input.addEventListener('input',function(){
      var clean=sanitizeMoneyInput(input.value);
      if(clean!==input.value)input.value=clean;
    });
    if(/Amount|Principal|Remaining|Monthly|Init|Rate/.test(input.id)){
      input.addEventListener('blur',function(){
        if(input.value!==''&&isFinite(Number(input.value)))input.value=num(input.value,0).toFixed(2);
      });
    }
  });
}


function validDay(d){return typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&d>='1900-01-01'&&d<=todayLocal()&&fmtDateObj(new Date(d+'T12:00:00'))===d}

F.utils = Object.freeze({
  postingTime,
  $,
  bindMoneyInputs,
  esc,
  fmtDateObj,
  money,
  moneyByType,
  num,
  round,
  roundShares,
  safeId,
  showToast,
  todayLocal,
  uid,
  validDay
});
})(window.FinanceOS);

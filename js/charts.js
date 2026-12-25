(function (F) {
'use strict';
const { $, esc, money, num } = F.utils;

/* ---------- 表格 / 图表 ---------- */
function table(rows,cols){
  if(!rows.length)return '<div class="empty">暂无记录</div>';
  return '<div style="overflow:auto"><table><thead><tr>'+cols.map(function(c){return '<th>'+c[1]+'</th>'}).join('')+'</tr></thead><tbody>'+
    rows.map(function(r){return '<tr>'+cols.map(function(c){
      var v=typeof c[0]==='function'?c[0](r):esc(r[c[0]]);
      return '<td class="'+(c[2]||'')+'">'+v+'</td>';
    }).join('')+'</tr>'}).join('')+'</tbody></table></div>';
}
function setupCanvas(c){
  var dpr=window.devicePixelRatio||1;
  var cssW=c.clientWidth||(c.parentElement?c.parentElement.clientWidth:0)||500;
  var cssH=230;
  var w=Math.round(cssW*dpr),h=Math.round(cssH*dpr);
  if(c.width!==w||c.height!==h){c.width=w;c.height=h}
  var ctx=c.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);
  return {ctx:ctx,W:cssW,H:cssH};
}
function drawDonut(canvasId,legendId,entries,emptyText){
  var c=$(canvasId);if(!c)return;
  if(!c.offsetParent){if($(legendId))$(legendId).textContent='';return}
  var s=setupCanvas(c),ctx=s.ctx,W=s.W,H=s.H;
  ctx.clearRect(0,0,W,H);
  var total=entries.reduce(function(sum,e){return sum+e[1]},0);
  var cx=W/2,cy=H/2-8,r1=Math.min(W,H)*0.34,r2=r1*0.56;
  if(!total){ctx.fillStyle='#91a4bd';ctx.font='16px sans-serif';ctx.textAlign='center';ctx.fillText(emptyText||'暂无数据',W/2,H/2);if($(legendId))$(legendId).textContent='';return}
  var colors=['#35b9e8','#42d6a4','#ffbd66','#a78bfa','#fb7185','#67e8f9','#c4b5fd','#fda4af','#93c5fd'];
  var a=-Math.PI/2;
  entries.forEach(function(e,i){
    var b=a+e[1]/total*Math.PI*2;
    ctx.beginPath();ctx.arc(cx,cy,r1,a,b);ctx.arc(cx,cy,r2,b,a,true);ctx.closePath();
    ctx.fillStyle=colors[i%colors.length];ctx.fill();a=b;
  });
  ctx.fillStyle='#e7eef8';ctx.font='bold 15px sans-serif';ctx.textAlign='center';ctx.fillText(money(total),cx,cy+5);
  if($(legendId))$(legendId).innerHTML=entries.map(function(e,i){
    return '<span style="margin-right:12px;display:inline-block;margin-bottom:4px"><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:'+colors[i%colors.length]+'"></i> '+esc(e[0])+' '+money(e[1])+' · '+Math.round(e[1]/total*100)+'%</span>';
  }).join('');
}
function drawTrend(){
  var c=$('trend');if(!c)return;if(!c.offsetParent)return;
  var s=setupCanvas(c),ctx=s.ctx,W=s.W,H=s.H;
  ctx.clearRect(0,0,W,H);
  var m=F.ledger.selectedMonth(),base=new Date(num(m.slice(0,4)),num(m.slice(5,7))-1,1),months=[];
  for(var i=5;i>=0;i--){
    var d=new Date(base.getFullYear(),base.getMonth()-i,1);
    var key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
    months.push({key:key,label:(d.getMonth()+1)+'月',v:F.ledger.monthNetExpense(F.ledger.txOfMonth(key))});
  }
  var max=Math.max.apply(null,[1].concat(months.map(function(x){return x.v})));
  var left=35,right=W-25,top=30,bottom=H-30,plotH=bottom-top;
  ctx.strokeStyle='#31445e';ctx.beginPath();ctx.moveTo(left,bottom);ctx.lineTo(right,bottom);ctx.stroke();
  var step=months.length>1?(right-left)/(months.length-1):0;
  ctx.strokeStyle='#54c8f5';ctx.lineWidth=3;ctx.beginPath();
  months.forEach(function(mm,i){var x=left+i*step,y=bottom-mm.v/max*plotH;if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y)});
  ctx.stroke();
  months.forEach(function(mm,i){
    var x=left+i*step,y=bottom-mm.v/max*plotH;
    ctx.fillStyle='#54c8f5';ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#91a4bd';ctx.font='12px sans-serif';ctx.textAlign='center';
    ctx.fillText(mm.label,x,bottom+18);
    ctx.fillText(F.state.privacyMode?'****':(mm.v?Math.round(mm.v):'0'),x,y-12);
  });
}

F.charts = Object.freeze({
  drawDonut,
  drawTrend,
  setupCanvas,
  table
});
})(window.FinanceOS);

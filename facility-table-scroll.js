(function(global){
  'use strict';
  let host,bar,range,left,right,hint,observer;
  function refresh(){
    if(!host){host=document.getElementById('facility-results');bar=document.getElementById('facility-scroll-controls');range=document.getElementById('facility-scroll-position');left=document.getElementById('facility-scroll-left');right=document.getElementById('facility-scroll-right');hint=document.getElementById('facility-scroll-hint');if(!host||!bar)return;
      host.addEventListener('scroll',refresh,{passive:true});range.addEventListener('input',()=>{host.scrollLeft=Number(range.value)/1000*Math.max(0,host.scrollWidth-host.clientWidth);refresh();});
      left.addEventListener('click',()=>{host.scrollLeft-=Math.max(180,host.clientWidth*.65);refresh();});right.addEventListener('click',()=>{host.scrollLeft+=Math.max(180,host.clientWidth*.65);refresh();});
      if(global.ResizeObserver){observer=new ResizeObserver(refresh);observer.observe(host);}global.addEventListener('resize',refresh);
    }
    const max=Math.max(0,host.scrollWidth-host.clientWidth),x=host.scrollLeft;bar.hidden=!host.clientWidth||max<=2;
    if(bar.hidden)return;
    range.value=String(Math.round(x/max*1000));range.setAttribute('aria-valuetext',Math.round(x/max*100)+'%');left.disabled=x<=2;right.disabled=x>=max-2;
    hint.textContent=left.disabled?'右に情報が続きます →':right.disabled?'← 左に戻れます':'← 左右に情報が続きます →';
  }
  global.FacilityTableScroll=Object.freeze({refresh});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh);else refresh();
})(window);

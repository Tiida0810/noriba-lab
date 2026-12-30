(function(root){
'use strict';
// Grid coordinates are from the 2020 census (JGD2011), joined on the half-mesh code.
function join(data,region){
  const layer=region.populationLayers.find(l=>l.source==='census'&&l.year===2020&&l.resolutionM===500&&l.scope==='municipal_centres');
  if(region.officialCode!=='40215'||!data||!layer||layer.points.length!==59||Object.keys(data.cells).length!==59)throw Error('経済センサスと国勢調査の対象範囲を確認できません。');
  const seen=new Set();
  return layer.points.map(p=>{
    const code=p.meshId, vals=data.cells[code], {lon,lat}=p;
    if(seen.has(code)||!vals||vals.length!==1+2*data.industry.length||vals[0]!==p.population||
        !vals.every(v=>v===null||Number.isInteger(v)&&v>=0)||!Number.isFinite(lon)||!Number.isFinite(lat))
      throw Error('統計資料を照合できません。地図を再読み込みしてください。');
    seen.add(code);
    const dx=1/320,dy=1/480;
    return {id:code,lon,lat,population:p.population,vals,polygon:[[lon-dx,lat-dy],[lon+dx,lat-dy],[lon+dx,lat+dy],[lon-dx,lat+dy]]};
  });
}
function evaluate(grid,targets,evaluator,radius){
  const report=evaluator.evaluate({populationPoints:grid,targets:targets.map(t=>({...t,mode:'mp'})),modes:['mp'],radiiM:{mp:radius}});
  const names=new Map(targets.map(t=>[String(t.id),t.name]));
  return report.pointResults.map((p,i)=>({...grid[i],status:p.status,distance:p.distanceM,nearest:names.get(p.nearestTargetId)}));
}
function summarize(rows,industry){
  const groups={};
  for(const k of ['total','inside','outside','unknown'])groups[k]={count:0,population:0,sites:0,jobs:0,candidates:0};
  const cells=rows.map(c=>{
    const sites=c.vals[1+industry*2],jobs=c.vals[2+industry*2],candidate=c.status==='outside'&&jobs>0;
    for(const group of [groups.total,groups[c.status]||groups.unknown]){
      group.count++;group.population+=c.population;
      for(const [key,value] of [['jobs',jobs],['sites',sites]])group[key]=value===null||group[key]===null?null:group[key]+value;
      if(candidate)group.candidates++;
    }
    return {...c,jobs,sites,candidate};
  });
  return {groups,cells};
}
const bands={
 jobs:[1,20,50,100,300,500],sites:[1,5,10,20,40,80],population:[1,100,300,500,1000,1500]
};
const colors={jobs:['#ffedc4','#ffd592','#fbae5a','#ed7636','#c7401b','#80220e'],
 sites:['#e1f4eb','#a9e2cf','#66c5b7','#269a8a','#08766b','#004b48'],
 population:['#e5f0fb','#c1dcf5','#90c4eb','#509ed2','#2665a9','#133c78']};
const names={jobs:'従業者数',sites:'事業所数',population:'居住人口'};
const source='総務省・経済産業省「令和3年経済センサス‐活動調査」';
const fmt=v=>Number.isFinite(v)?v.toLocaleString('ja-JP'):'不明';
function color(key,value){
 if(value===null)return '#969fa9';
 if(!value)return '#fff';
 return colors[key][bands[key].filter(n=>value>=n).length-1];
}
// Local ellipsoid scale. Integrate a circle clipped by each grid rectangle.
// Each job contributes the fraction of its cell inside the disc, once per radius.
function scales(lat){
 const rad=lat*Math.PI/180;
 return [111412.84*Math.cos(rad)-93.5*Math.cos(3*rad)+.118*Math.cos(5*rad),
  111132.92-559.82*Math.cos(2*rad)+1.175*Math.cos(4*rad)-.0023*Math.cos(6*rad)];
}
function rectangleArea(x0,y0,x1,y1,r){
 function primitive(t){return .5*(t*Math.sqrt(Math.max(0,r*r-t*t))+r*r*Math.asin(t/r))}
 function quarter(x,y){
  const a=Math.min(Math.abs(x),r),b=Math.min(Math.abs(y),r);
  const split=Math.min(a,Math.sqrt(Math.max(0,r*r-b*b)));
  return Math.sign(x*y)*(split*b+primitive(a)-primitive(split));
 }
 return Math.max(0,Math.min((x1-x0)*(y1-y0),quarter(x1,y1)-quarter(x1,y0)-quarter(x0,y1)+quarter(x0,y0)));
}
function meshCode(i,j){
 return ''+Math.floor(i/160)+(Math.floor(j/160)-100)+Math.floor(i%160/20)+Math.floor(j%160/20)+Math.floor(i%20/2)+Math.floor(j%20/2)+(1+i%2*2+j%2);
}
function estimate(data,p,industry,r){
 if(!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||!Number.isInteger(industry)||!data.industry[industry]||![300,500].includes(r))throw Error('推計条件を確認してください。');
 const [mx,my]=scales(p.lat),parts=[];
 let total=0,area=0,missing=false;
 for(let i=Math.floor((p.lat-r/my)*240);i<=Math.floor((p.lat+r/my)*240);i++){
  for(let j=Math.floor((p.lon-r/mx)*160);j<=Math.floor((p.lon+r/mx)*160);j++){
   const x=(j/160-p.lon)*mx,y=(i/240-p.lat)*my,w=mx/160,h=my/240;
   const overlap=rectangleArea(x,y,x+w,y+h,r);
   if(overlap<.00001)continue;
   const id=meshCode(i,j),base=data.cells[id],jobs=base?base[2+industry*2]:data.neighbours?.[id]?.[industry];
   const fraction=Math.min(1,overlap/(w*h));
   parts.push({id,fraction,jobs,adjacent:!base});
   if(Number.isFinite(jobs))total+=jobs*fraction;else missing=true;
   area+=overlap;
  }
 }
 return {jobs:missing?null:Math.round(total),parts,area};
}
function mount(api){
 const $=id=>document.getElementById(id),data=root.NakamaEconomy;
 const panel=document.createElement('div'),compare=document.createElement('section');
 panel.id='econ-controls';compare.id='econ-compare';panel.hidden=compare.hidden=true;
 $('mesh-fade').after(panel);$('scenario-cards').after(compare);
 const note=document.createElement('div');note.id='econ-note';note.hidden=true;note.setAttribute('aria-live','polite');
 note.innerHTML='<strong></strong><span></span><span></span><button type="button" aria-label="地図の選択を解除">×</button>';
 $('planner-map').parentElement.append(note);
 note.lastChild.onclick=()=>{clear();api.redraw()};
 const industries=(data?.industry||[]).map((label,i)=>'<option value="'+i+'">'+label+'</option>').join('');
 const controls=prefix=>'<div class="econ-controls"><label>産業<select id="'+prefix+'-industry">'+industries+'</select></label><label>交通空白の判定距離（MPからマス中心）<select id="'+prefix+'-radius">'+[100,200,250,300,400,500,600,800,1000].map(n=>'<option value="'+n+'">'+n+' m</option>').join('')+'</select></label></div>';
 panel.innerHTML='<label><input type="checkbox" id="econ-on"> 経済センサス（500m）</label>'+
  '<div id="econ-body" hidden><label>色で見る項目<select id="econ-mode"><option value="jobs">従業者数</option><option value="sites">事業所数</option><option value="population">居住人口（2020年）</option></select></label>'+
  controls('econ')+'<label><input type="checkbox" id="econ-gap"> 就業地域の交通空白候補</label>'+
  '<small>従業者がいて、マスの中心がどのMPからも指定距離を超える場所を紫の枠で表示します。</small>'+
  '<label id="econ-alpha-label">色の濃さ<input type="range" min="10" max="90" step="5" value="60" id="econ-alpha"><output id="econ-percent" for="econ-alpha">60%</output></label>'+
  '<div id="econ-summary" aria-live="polite"></div><label id="econ-list-label">候補を地図で確認<select id="econ-list"></select></label>'+
  '<small>マスを選ぶと居住人口と従業者数を確認できます。従業者数は乗車人数を示しません。人口メッシュとは切り替え表示です。バス停・駅を含む円や道路評価とは別に集計します。</small></div>';
 compare.innerHTML='<h3>経済センサスで乗り場から離れた地域を比べる</h3><p>中間市の500mメッシュで、各案の有効なMPから指定距離を超えるマスを比べます。居住人口は全産業共通です。</p>'+
   controls('econ-plan')+'<div id="econ-table" aria-live="polite"></div>'+
   '<small>マスの中心までの直線距離で判定。実際の入口や歩行経路、運行時間、利用人数を示すものではありません。人口倍率・年齢係数は使いません。市域に中心がある59マスを対象とします。</small>'+
   '<p class="econ-source">出典　総務省統計局「2020年国勢調査」／<a href="https://www.e-stat.go.jp/help/data-definition-information/downloaddata/T001162.pdf" target="_blank" rel="noopener">'+source+'（e-Stat、加工）</a></p>';
 let strength=.60,radius=300,industry=0,metric='jobs',gap=false,selection='',actual=null,error='',loading=false,previous=null,grid=null;
 const enabled={search:false,edit:false},cache=new Map();
 const available=()=>api.region()?.key==='nakama'&&!api.region().importMetadata;
 const mode=()=>api.search()?'search':'edit';
 const active=()=>available()&&enabled[mode()]&&!!grid;
 const ratio=(v,total)=>total>0&&Number.isFinite(v)?(v*100/total).toFixed(2)+'%':'算出不可';
 const label=()=>mode()==='search'?'登録済み実MP':api.plan()+'案のMP';
 function ensureGrid(){
   if(previous!==api.region()){
     grid=null;cache.clear();clear();
     grid=join(data,api.region());previous=api.region();
   }
 }
 function model(id,targets){
   const key=JSON.stringify([radius,targets.map(t=>[t.id,t.lat,t.lon,t.name])]);
   let entry=cache.get(id);
   if(!entry||entry.key!==key){
     entry={key,rows:evaluate(grid,targets,root.CircleGapModel,radius)};
     cache.set(id,entry);
   }
   if(entry.industry!==industry){entry.industry=industry;entry.result=summarize(entry.rows,industry)}
   return entry.result;
 }
 const box=document.createElement('section');
 box.id='econ-near';
 box.innerHTML='<strong>乗り場周辺の従業者数</strong><label>中心にするMP<select id="econ-mp"></select></label><div id="econ-around" hidden><label>近くの施設（代表点）<select id="econ-fac"></select></label><div id="econ-estimate" aria-live="polite"></div><button type="button" id="econ-center">乗り場を地図の中心に戻す</button><details><summary>推計方法と対象マス</summary><small>2021年の各マスに従業者が均等にいると仮定し、円と重なる面積の割合を掛けて合計。市外に中心がある隣接マスも対象です。500m圏は300m圏を含みます。個別施設の職員数や乗車人数は分かりません。円同士の重複があるためMP間の合算はできません。</small><div id="econ-breakdown"></div></details></div>';
 $('econ-industry').closest('label').after(box);
 const mpSelect=$('econ-mp'),facSelect=$('econ-fac');
 let mpId='',pair=null,menuKey='',pairKey='',lastMode='';
 const estimateLabel=e=>e.jobs==null?'資料不足':e.jobs===0&&e.parts.some(t=>t.jobs>0)?'1人未満':'約'+fmt(e.jobs)+'人';
 const contrast=document.createElement('div');
 contrast.id='econ-contrast';contrast.hidden=true;note.lastChild.before(contrast);
 function explain(mp,f){
   const id=p=>meshCode(Math.floor(p.lat*240),Math.floor(p.lon*160));
   const key=JSON.stringify([id(mp),f&&id(f),f?.id,industry,metric,strength]);
   if(contrast._key===key&&!contrast.hidden)return;
   contrast._key=key;contrast.hidden=false;
   const unit=metric==='sites'?'事業所':'人';
   function row(title,p){
     const v=data.cells[id(p)];
     if(!v)return '<div>'+title+'　地図の着色範囲外</div>';
     const jobs=v[2+industry*2],sites=v[1+industry*2];
     const value=metric==='population'?v[0]:metric==='jobs'?jobs:sites;
     const suffix=metric==='jobs'?'（'+fmt(sites)+'事業所）':'';
     return '<div><i style="background:'+color(metric,value)+';opacity:'+strength+'"></i>'+title+'　'+fmt(value)+unit+suffix+'</div>';
   }
   const same=f&&id(f)===id(mp);
   contrast.innerHTML='<b>色はマス全体の'+names[metric]+'</b>'+row(same?'MP・施設代表点のマス':'MPのマス',mp)+(f&&!same?row('施設代表点のマス',f):'')+
    (metric==='jobs'?'<small>'+(f?.id==='lm:dcf34da5e311c9f5'?'市役所職員がどのマスに計上されたかは特定できません。':'個別施設の従業者数は特定できません。')+'</small>':'');
 }
 function resetPair(){
   contrast.hidden=true;
   pair=null;pairKey='';mpId='';mpSelect.value='';$('econ-around').hidden=true;
 }
 function centerPair(){
   if(pair){api.centerMP(pair.mp);api.redraw()}
 }
 $('econ-center').onclick=centerPair;
 function chooseMP(id){
   clear();mpId=id;mpSelect.value=id;
   if(id){nearby(mode()==='search'?actual:api.targets());centerPair()}
   api.redraw();
 }
 mpSelect.onchange=()=>chooseMP(mpSelect.value);
 facSelect.onchange=()=>{if(pair){pair.facility=pair.facilities.find(f=>f.id===facSelect.value);api.redraw()}};
 // Keep the existing photo and facility actions on map markers.
 document.addEventListener('click',e=>{
   if(!active()||!api.search()||!actual)return;
   const target=e.target.closest?.('.lg-marker,[data-nf-map-stop],[data-nf-select-stop],[data-nf-stop]');
   if(!target)return;
   const id=target.dataset.nfMapStop||target.dataset.nfSelectStop||target.dataset.nfStop||target.getAttribute('aria-label')?.match(/^実MP (\d+) /)?.[1];
   if(id&&actual.some(t=>t.id===id))chooseMP(id);
 },true);
 function nearby(targets){
   const valid=targets.filter(t=>Number.isFinite(t.lat)&&Number.isFinite(t.lon));
   const context=mode()==='search'?'actual':api.plan();
   if(lastMode!==context){clear();lastMode=context}
   const signature=JSON.stringify(valid.map(t=>[t.id,t.name]));
   if(signature!==menuKey){
     menuKey=signature;
     mpSelect.replaceChildren(new Option('乗り場を選ぶ',''),...valid.map(t=>new Option(t.name,String(t.id))));
   }
   const mp=valid.find(t=>String(t.id)===mpId);
   if(!mp){if(mpId)clear();return}
   mpSelect.value=mpId;
   const sk=JSON.stringify([mp,industry]);
   if(sk===pairKey)return;
   const [mx,my]=scales(mp.lat);
   const facilities=api.region().facilities.filter(f=>Number.isFinite(f.lat)&&Number.isFinite(f.lon)&&!f.evaluationHold)
    .map(f=>({...f,distance:Math.hypot((f.lon-mp.lon)*mx,(f.lat-mp.lat)*my)})).filter(f=>f.distance<=500).sort((a,b)=>a.distance-b.distance);
   const same=pair&&String(pair.mp.id)===mpId,preferred=same?facSelect.value:facilities[0]?.id;
   const facility=facilities.find(f=>f.id===preferred);
   facSelect.replaceChildren(new Option(facilities.length?'施設を表示しない':'500m以内の登録施設なし',''),...facilities.map(f=>new Option(f.name+'（直線 '+Math.round(f.distance)+'m）',f.id)));
   facSelect.value=facility?.id||'';
   const inner=estimate(data,mp,industry,300),outer=estimate(data,mp,industry,500);
   pair={mp,inner,outer,facilities,facility};pairKey=sk;
   $('econ-around').hidden=false;
   $('econ-estimate').innerHTML='<b>'+data.industry[industry]+'・面積で推計</b><div>300m圏 <strong>'+estimateLabel(inner)+'</strong></div><div>500m圏 <strong>'+estimateLabel(outer)+'</strong></div><small>隣接マスも面積に応じて集計。施設ごとの人数ではありません。</small>';
   const percent=t=>t?(t.fraction<.0005?'0.1%未満':(t.fraction*100).toFixed(1)+'%'):'—';
   $('econ-breakdown').innerHTML='<table><caption>各マスの従業者数と円に入る面積の割合</caption><thead><tr><th>マス</th><th>人</th><th>300m</th><th>500m</th></tr></thead><tbody>'+outer.parts.map(t=>'<tr><td>'+t.id+(t.adjacent?'※':'')+'</td><td>'+fmt(t.jobs)+'</td><td>'+percent(inner.parts.find(a=>a.id===t.id))+'</td><td>'+percent(t)+'</td></tr>').join('')+'</tbody></table>'+(outer.parts.some(t=>t.adjacent)?'<small>※ 市外に中心があるマス。地図の着色と市内59マスの比較対象外。</small>':'');
 }
 function drawPair(ctx){
   if(!active()||!pair||!mpId)return;
   const {mp,inner,outer,facility:f}=pair,[x,y]=api.xy(mp),[mx,my]=scales(mp.lat);
   const dx=api.xy({lat:mp.lat,lon:mp.lon+1/mx})[0]-x,dy=y-api.xy({lat:mp.lat+1/my,lon:mp.lon})[1];
   ctx.save();
   ctx.font='bold 13px sans-serif';ctx.lineJoin='round';ctx.textAlign='left';ctx.textBaseline='middle';
   const blocked=(api.search()?actual:api.targets()).map(t=>api.xy(t));
   function label(s,a,b,c){
     const width=ctx.measureText(s).width;
     const tries=[[0,0],[-width-18,0],[0,-14],[-width-18,-14],[0,14],[-width-18,14]];
     const shift=tries.find(([u,v])=>a+u>2&&a+u+width<ctx.canvas.width-2&&!blocked.some(([px,py])=>px>a+u-9&&px<a+u+width+9&&Math.abs(py-b-v)<15));
     if(shift){a+=shift[0];b+=shift[1]}
     ctx.strokeStyle='#fff';ctx.lineWidth=4;ctx.strokeText(s,a,b);ctx.fillStyle=c;ctx.fillText(s,a,b);
   }
   for(const r of [500,300]){
     const c=r===300?'#004795':'#503077';
     ctx.beginPath();ctx.ellipse(x,y,dx*r,dy*r,0,0,2*Math.PI);
     ctx.lineWidth=4;ctx.strokeStyle='#ffffffde';ctx.stroke();ctx.strokeStyle=c;ctx.lineWidth=2.4;
     if(r===500)ctx.setLineDash([8,4]);ctx.stroke();ctx.setLineDash([]);
     label(r+'m',x+dx*r*.82,y+dy*r*.57,c);
   }
   if(f){
     const [a,b]=api.xy(f);
     ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.strokeStyle='#fff';ctx.lineWidth=5;ctx.stroke();
     ctx.strokeStyle='#006352';ctx.lineWidth=2;ctx.stroke();
     ctx.fillStyle='#006352';ctx.fillRect(a-6,b-6,12,12);ctx.strokeStyle='#fff';ctx.strokeRect(a-6,b-6,12,12);
     label(f.name,a+9,b-13,'#004237');
   }
   ctx.beginPath();ctx.arc(x,y,11,0,2*Math.PI);ctx.strokeStyle='#fff';ctx.lineWidth=6;ctx.stroke();ctx.strokeStyle='#003e7d';ctx.lineWidth=3;ctx.stroke();
   label(mp.name.split(' ').slice(0,2).join(' '),x+13,y+17,'#003e7d');
   ctx.restore();
   explain(mp,f);
   const lines=[mp.name+' 周辺 ／ '+(industry===16?'公務':data.industry[industry]),'300m圏 '+estimateLabel(inner)+'　500m圏 '+estimateLabel(outer)+'（推計）',f?f.name+'の代表点まで直線約'+Math.round(f.distance)+'m':'各マスの面積比で推計'];
   note.hidden=false;
   lines.forEach((s,i)=>{if(note.children[i].textContent!==s)note.children[i].textContent=s});
 }
 const basis=()=>data.industry[industry]+' ／ '+radius+'m';
 function planTable(){
   compare.hidden=!available();if(compare.hidden)return;
   const node=$('econ-table');
   try{
     ensureGrid();
     const rows=api.plans().map((targets,i)=>{
       const g=model('ABC'[i],targets).groups,o=g.outside;
       const show=v=>g.unknown.count?'未評価':fmt(v);
       return '<tr><th scope="row">'+'ABC'[i]+'案</th><td>'+targets.length+'</td><td>'+show(o.count)+'</td><td>'+show(o.population)+'</td><td>'+show(o.sites)+'</td><td>'+show(o.jobs)+'</td><td>'+(g.unknown.count?'未評価':ratio(o.jobs,g.total.jobs))+'</td><td>'+show(o.candidates)+'</td></tr>';
     });
     const totals=summarize(grid,industry).groups.total;
     const html='<p class="econ-total">対象59マスの合計　居住人口 '+fmt(totals.population)+'人 ／ '+fmt(totals.sites)+'事業所 ／ 従業者 '+fmt(totals.jobs)+'人</p><div class="econ-scroll" tabindex="0"><table><caption>'+basis()+'超のマスに含まれる統計値</caption><thead><tr><th>案</th><th>有効MP</th><th>圏外マス</th><th>居住人口（人）</th><th>事業所数</th><th>従業者数（人）</th><th>従業者の圏外割合</th><th>就業あり（マス）</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
     if(node._html!==html){node.innerHTML=html;node._html=html}
   }catch(e){node._html=null;node.textContent='比較できません。'+e.message}
 }
 function load(){
   if(loading||actual)return;
   loading=true;error='';
   root.LandmarkGuide.loadComparisonData().then(bundle=>{
     if(!bundle.stops.length)throw Error('登録地点がありません。');
     actual=bundle.stops.map(p=>({id:p.id,lon:p.lon,lat:p.lat,name:'MP '+p.id+' '+p.name}));
   }).catch(()=>{error='登録MPを取得できません。チェックを入れ直してください。'}).finally(()=>{loading=false;api.redraw()});
 }
 function returnToNormal(){
   if(legend.dataset.economic){delete legend.dataset.economic;legend.hidden=true;legend._content=null}
 }
 function sync(){
   panel.hidden=!available();
   if(panel.hidden||!enabled[mode()]){if(selection||mpId)clear();returnToNormal()}
   if(panel.hidden)return;
   const on=enabled[mode()];$('econ-on').checked=on;$('econ-body').hidden=!on;
   if(!on)return;
   try{ensureGrid()}catch(e){$('econ-summary').textContent=e.message;return}
   if(mode()==='search'&&!error)load();
   const legend=$('nw-map-legend');
   if(legend&&mode()==='search')legend.textContent+=' ／ '+names[metric]+'（500m）';
 }
 function refresh(){
   for(const prefix of ['econ','econ-plan']){
     $(prefix+'-industry').value=industry;$(prefix+'-radius').value=radius;
   }
   planTable();api.redraw();
 }
 for(const prefix of ['econ','econ-plan']){
   $(prefix+'-industry').onchange=e=>{industry=Number(e.target.value);refresh()};
   $(prefix+'-radius').onchange=e=>{radius=Number(e.target.value);refresh()};
 }
 function clear(){
   resetPair();note.hidden=true;selection='';if($('point-detail').querySelector('.econ-detail'))$('point-detail').replaceChildren();
 }
 $('econ-on').onchange=e=>{
   const on=e.target.checked;
   if(on&&$('layer-population').checked)$('layer-population').click();
   enabled[mode()]=on;error='';clear();sync();api.redraw();
 };
 $('layer-population').addEventListener('change',e=>{
   if(e.target.checked){enabled[mode()]=false;clear();sync();api.redraw()}
 });
 $('econ-alpha').oninput=e=>{strength=Number(e.target.value)/100;$('econ-percent').value=e.target.value+'%';api.redraw()};
 $('econ-mode').onchange=e=>{metric=e.target.value;api.redraw()};
 $('econ-gap').onchange=e=>{gap=e.target.checked;api.redraw()};
 $('econ-list').onchange=e=>{
   resetPair();selection=e.target.value;
   if(selection){gap=true;$('econ-gap').checked=true;api.focus(grid.find(c=>c.id===selection))}
   else clear();
   api.redraw();
 };
 const legend=$('mesh-key');
 function key(){
   const title='マス全体の'+names[metric]+'（'+(metric==='sites'?'事業所':'人')+'／500mマス）';
   const ranges=bands[metric],items=ranges.map((n,i)=>'<span><i style="--tint:'+colors[metric][i]+'"></i>'+fmt(n)+(i===5?'以上':'〜'+fmt(ranges[i+1]-1))+'</span>');
   const html='<div class="mesh-bands">'+items.join('')+'</div><div class="mesh-special"><span><i style="--tint:white"></i>0</span>'+(gap?'<span><i style="border:2px solid #742582"></i>就業あり・MP '+radius+'m超</span>':'')+'</div>'+
    '<div class="mesh-source">'+(metric==='population'?'総務省統計局「2020年国勢調査」':data.industry[industry]+' ／ '+source)+'（e-Stat、加工）'+(gap?'<br>'+label()+'からマス中心への直線距離'+(metric==='population'?' ／ 就業は2021年経済センサス・'+data.industry[industry]:''):'')+'</div>';
   if(!legend.dataset.economic)legend.open=true;
   legend.dataset.economic='1';
   legend.hidden=false;if(legend.style.getPropertyValue('--strength')!==String(strength))legend.style.setProperty('--strength',strength);
   if(legend._content!==html){legend._content=html;legend.firstElementChild.textContent=title;legend.lastElementChild.innerHTML=html}
 }
 function update(result){
   const g=result.groups,o=g.outside;
   const msg=g.unknown.count?'MPの位置が未登録・不明のため圏外は未評価です。':
     label()+'から'+radius+'m超の'+o.count+'マス<br>居住人口 '+fmt(o.population)+'人 ／ '+fmt(o.sites)+'事業所<br>従業者 '+fmt(o.jobs)+'人 ／ 就業あり '+o.candidates+'マス'+
     '<br>圏外の割合　居住 '+ratio(o.population,g.total.population)+' ／ 就業 '+ratio(o.jobs,g.total.jobs);
   const summary=$('econ-summary');if(summary._value!==msg){summary._value=msg;summary.innerHTML=msg}
   const candidates=result.cells.filter(c=>c.candidate).sort((a,b)=>b.jobs-a.jobs);
   const list=$('econ-list'),opts=JSON.stringify(candidates.map(c=>[c.id,c.jobs,c.nearest]));
   if(list._opts!==opts){
     list._opts=opts;
     list.replaceChildren(new Option('従業者数の多い順',''),...candidates.map(c=>new Option(fmt(c.jobs)+'人 ／ '+c.nearest+' 周辺（'+c.id+'）',c.id)));
   }
   list.value=candidates.some(c=>c.id===selection)?selection:'';
   $('econ-list-label').hidden=!candidates.length;
 }
 function detail(c){
   const el=$('point-detail');
   const info='<div class="econ-detail"><strong>500mメッシュ '+c.id+' ／ '+data.industry[industry]+'・従業者 '+fmt(c.jobs)+'人・'+fmt(c.sites)+'事業所</strong><br>2020年 居住人口 '+fmt(c.population)+'人　2021年 '+fmt(c.sites)+'事業所・従業者 '+fmt(c.jobs)+'人<br><span></span><br>マス全体の集計です。個別施設の職員数や乗車人数は分かりません。<br>出典　2020年国勢調査、2021年経済センサス‐活動調査（e-Stat、加工）</div>';
   const text=Number.isFinite(c.distance)?'マス中心から '+c.nearest+' まで直線約'+fmt(Math.round(c.distance))+'m。'+(c.status==='outside'?radius+'m圏外':c.status==='inside'?radius+'m圏内':'未評価'):'MPまでの距離は未評価です。';
   const lines=['マス全体 ／ '+data.industry[industry]+' ／ '+c.id,'従業者 '+fmt(c.jobs)+'人・'+fmt(c.sites)+'事業所 ／ 居住 '+fmt(c.population)+'人',Number.isFinite(c.distance)?'マス中心から '+c.nearest+' まで約'+fmt(Math.round(c.distance))+'m（直線）':'最寄りMP 未評価'];
   note.hidden=false;
   lines.forEach((line,i)=>{if(note.children[i].textContent!==line)note.children[i].textContent=line});
   if(!el.querySelector('.econ-detail')||el._econ!==info+text){
     el.innerHTML=info;el.querySelector('span').textContent=text;el._econ=info+text;
     if($('workspace-map-point-details'))$('workspace-map-point-details').open=true;
   }
 }
 function draw(ctx){
   if(!active())return;
   $('mesh-fade').hidden=true;
   const search=mode()==='search';
   if(search&&!actual){$('econ-summary').textContent=error||'登録MPを読み込んでいます…';if(!error)root.NoribaStartup?.showBus?.($('econ-summary'));$('econ-summary')._value=null;$('econ-list-label').hidden=true;legend.hidden=true;return}
   try{
     const result=model(search?'actual':api.plan(),search?actual:api.targets());
     nearby(search?actual:api.targets());key();update(result);
     for(const c of result.cells){
       if(c.id===selection)detail(c);
       const polygon=api.screen(c);if(!api.visible(polygon))continue;
       const [x,y]=api.xy(c),selected=selection===c.id,mark=c.candidate&&gap;
       ctx.save();api.path(ctx,polygon);ctx.globalAlpha=strength;ctx.fillStyle=color(metric,c[metric]);ctx.fill();
       ctx.globalAlpha=1;ctx.strokeStyle=mark?'#742582':'#375c795c';ctx.lineWidth=mark?2.6:.7;ctx.stroke();
       if(selected){ctx.strokeStyle='#003a77';ctx.setLineDash([6,3]);ctx.lineWidth=3;ctx.stroke()}
       ctx.restore();
       api.hit({x,y,kind:'population',radius:0,meshPolygon:polygon,point:{...c,economic:true,name:names[metric]+' '+fmt(c[metric])+' ／ '+c.id}});
     }
   }catch(e){legend.hidden=true;$('econ-summary')._value=null;$('econ-summary').textContent='経済センサスを表示できません。'+e.message}
 }
 refresh();
 return {active,sync,draw,drawPair,planTable,key,clear,select(c){resetPair();selection=c.id;detail(c);api.redraw()}};
}
const exported={mount,join,evaluate,summarize,color,estimate,rectangleArea};
if(typeof module==='object'&&module.exports)module.exports=exported;else root.EconomicMesh=exported;
})(globalThis);

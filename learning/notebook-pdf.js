'use strict';
// Render Japanese with the browser's fonts. Each A4 page is a self-contained JPEG.
async function makeLearningPDF(doc){
  const a=areas[doc.choice[2]],rte=routes[doc.choice[3]],m=age[doc.choice[4]],plan=plans[doc.choice[5]];
  const lines=[
    ['乗り場 '+mpids[doc.mark]+'　'+places[doc.mark],'地図と現地写真で、目印や待つ場所を確認。'],
    ['市の推計　2025年 37,969人 → 2035年 32,979人',groupNames[doc.group-1]+'　'+num(city[1][doc.group])+'人 → '+num(city[3][doc.group])+'人'],
    [a.name+'から最寄りまで約'+a.m+'m（半径'+doc.radius+'mの円の'+(a.m>doc.radius?'外':'中')+'）','学校の近くから'+rte.name+'　'+summary(3,rte)],
    [m.name+'　2020年・周囲の65歳以上 '+m.age+'人','約500mのマスの推計　'+m.future.map(f=>f.year+'年 約'+num(Math.round(f.n))+'人').join(' → ')],
    ['中間南小学校 ＋ '+plan.name+'　'+summary(5,plan),'大切にすること　'+priorities[doc.policy]],
    ['写真 '+mpids[doc.picked]+'　'+places[doc.picked],'第'+doc.proof+'回の資料　'+['','','市全体の人口推計',summary(3,rte),m.name+'の推計',summary(5,plan)][doc.proof]]
  ];
  const refs=['写真は現地調査時の様子。現在の待つ位置や安全は別に確認します。','中間市「統計なかま」令和５年版。２つの年はともに2020年基準の推計。','直線距離は登録した213地点での比較。道の上りは道路・標高データからの試算。','2020年の国勢調査と国土数値情報の将来推計。年と集計範囲は異なります。','2020年国勢調査。半径300mで重なるマスを１回だけ集計。利用者数とは異なります。','2036年の暮らしは自分の考え。市全体の人口は2025年と2035年の推計を比較。'];
  const pageImages=[];
  const cv=document.createElement('canvas');cv.width=1240;cv.height=1754;
  const ctx=cv.getContext('2d');
  const paint=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
  const text=(v,x,y,sz=30,color='#16324f',bold=false,w=1070)=>{
    ctx.fillStyle=color;ctx.font=(bold?'bold ':'')+sz+'px Meiryo, "Yu Gothic", sans-serif';ctx.fillText(v,x,y,w)
  };
  await document.fonts.ready;
  for(let i=0;i<6;i++){
    if(i===0){pageImages.push(...await makeFirstLessonPages(doc));continue;}
    const started=doc.steps[i]>=0;
    paint(0,0,1240,1754,'white');paint(0,0,1240,18,'#1451b5');
    text('のりば設計室　／　わたしのまちの交通探究ノート',80,90,29,'#1853a8',true);
    text((i+1)+'  /  6',1050,90,28);
    text('第'+(i+1)+'回　'+lessons[i][0],80,187,55,'#112d4c',true,865);
    text(Grade6State.status(doc,i),1000,181,31,'#086a60',true,154);
    paint(80,242,1080,202,'#edf4ff');
    if(started){
      text('この回で選んだ資料・条件',110,292,24,'#1551b4',true);
      lines[i].forEach((v,j)=>text(v,110,351+53*j,30,'#12375c',true,813));
      const idx=[doc.mark,null,0,[4,2,3][doc.choice[4]],[1,3,4][doc.choice[5]],doc.picked][i];
      if(idx!==null){
        const img=new Image();img.src=photos[idx][0];
        try{await img.decode();const factor=Math.min(175/img.width,178/img.height);ctx.drawImage(img,1046-img.width*factor/2,343-img.height*factor/2,img.width*factor,img.height*factor)}catch{text('写真 '+mpids[idx],955,349,24)}
      }else{
        [37969,32979].forEach((k,j)=>{paint(950,292+62*j,175*k/37969,32,j?'#09776c':'#1551b4');text(2025+10*j,950,284+62*j,19)})
      }
    }else text('この回はまだ始めていません。',110,353);
    const questions=prompts[i].concat(i===5?['友達からどんな質問があった？','意見を聞いて、何を考え直した？']:[]);
    const cell=1090/questions.length;
    questions.forEach((v,j)=>{
      const y=518+j*cell;
      text((j+1)+'　'+v,80,y,31,'#144ca7',true);
      const answer=doc.notes[i][j].replace(/\s+/gu,' ').trim();
      const chunks=Array.from(answer||'（未記入）');
      for(let k=0;chunks.length;k++){
        let count=chunks.length<=35?chunks.length:Math.min(32,Math.ceil(chunks.length/Math.ceil(chunks.length/32)));
        while(count<chunks.length&&'、。，．！？）」』】'.includes(chunks[count]))count++;
        text(chunks.splice(0,count).join(''),104,y+52+42*k,31,answer?'#172f4d':'#61758b',false,1030);
      }
      paint(80,y+cell-52,1080,2,'#cedbeb');
    });
    text(refs[i],80,1650,23,'#395572');
    text('福岡県 中間市　｜　10年後の中間市を考えよう',80,1712,23,'#395572');
    const img=await new Promise(resolve=>cv.toBlob(resolve,'image/jpeg',0.94));pageImages.push(new Uint8Array(await img.arrayBuffer()));
  }
  const pieces=[],offsets=[0],enc=new TextEncoder();let size=0;
  function emit(v){const b=typeof v==='string'?enc.encode(v):v;pieces.push(b);size+=b.length}
  function obj(id,body,stream){
    offsets[id]=size;emit(id+' 0 obj\n<< '+body+(stream?' /Length '+stream.length:'')+' >>\n');
    if(stream){emit('stream\n');emit(stream);emit('\nendstream\n')}emit('endobj\n');
  }
  emit('%PDF-1.4\n');obj(1,'/Type /Catalog /Pages 2 0 R');
  obj(2,'/Type /Pages /Count '+pageImages.length+' /Kids ['+pageImages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+']');
  pageImages.forEach((img,i)=>{
    const p=3+i*3;
    obj(p,'/Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Img '+(p+1)+' 0 R >> >> /Contents '+(p+2)+' 0 R');
    obj(p+1,'/Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',img);
    obj(p+2,'',enc.encode('q 595 0 0 842 0 0 cm /Img Do Q'));
  });
  const xref=size;emit('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for(const v of offsets.slice(1))emit(String(v).padStart(10,'0')+' 00000 n \n');
  emit('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
  return new Blob(pieces,{type:'application/pdf'});
}

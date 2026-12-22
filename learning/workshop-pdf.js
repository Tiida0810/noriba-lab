'use strict';
// Render Japanese with the browser's fonts. Each A4 page is a self-contained JPEG.
async function makeLearningPDF(doc){
  const pageImages=[];
  const cv=document.createElement('canvas');cv.width=1240;cv.height=1754;
  const ctx=cv.getContext('2d');
  const paint=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
  const text=(v,x,y,sz=30,color='#16324f',bold=false,w=1070)=>{
    ctx.fillStyle=color;ctx.font=(bold?'bold ':'')+sz+'px Meiryo, "Yu Gothic", sans-serif';ctx.fillText(v,x,y,w)
  };
  await document.fonts.ready;
  pageImages.push(...await makeFirstLessonPages({...doc,notes:[[]]}));
  for(let i=1;i<6;i++){
    let y,page=0;
    function begin(){
      paint(0,0,1240,1754,'white');paint(0,0,1240,16,'#1451b5');
      text('のりば設計室　／　地域の交通を学ぶ　　'+(++page)+' ページ',80,85,26,'#1551b4',true);
      text('第'+(i+1)+'回　'+lessons[i][0],80,166,46,'#17385a',true,852);
      text(WorkshopState.status(doc,i),990,166,30,'#086a60',true,170);y=248;
    }
    async function finish(){
      const blob=await new Promise(r=>cv.toBlob(r,'image/jpeg',0.93));
      pageImages.push(new Uint8Array(await blob.arrayBuffer()));
    }
    begin();
    for(const id of order[i]){
      const a=activities[id];
      if(y>1470){await finish();begin()}
      paint(80,y-43,1080,64,'#edf4ff');text(a.label+'　／　'+a.mode,100,y,27,'#144ca7',true,1040);y+=70;
      for(const [k,title] of Object.entries(a.fields)){
        if(y>1540){await finish();begin()}
        text(title,90,y,28,'#1451a6',true);y+=45;
        const chars=Array.from(answerText(doc.answers,k).replace(/\s+/gu,' ').trim()||'（未記入）');
        while(chars.length){
          if(y>1640){await finish();begin()}
          text(chars.splice(0,33).join(''),110,y,30,'#183452',false,1030);y+=43;
        }
        y+=25;
      }
      y+=26;
    }
    await finish();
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

const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
test('grade 6 module and production entry',()=>{
 const app=read('learning/course.js'),page=read('learning/index.html'),shell=read('workspace-shell.js');
 new Function(app);assert.match(shell,/learning\/index.html\?v=8.37.0/);assert.match(page,/workshop.js\?v=8.37.0/);assert.match(read('learning/legacy.html'),/course.js\?v=8.36.4/);
 const data=JSON.parse(app.slice(app.indexOf('{"city":'),app.indexOf('};',app.indexOf('{"city":'))+1));
 assert.equal(data.all.length,213);assert.equal(data.city[1][1]-data.city[3][1],4990);
 for(const year of data.city.slice(1))assert.equal(year[1],year[2]+year[3]+year[4]);
 for(const p of data.age)assert.equal(p.future[0].id,p.future[1].id);
 for(const f of data.photos.flat())assert(fs.existsSync(path.join(__dirname,'../learning',f)));
 assert(!/localStorage|sessionStorage|indexedDB|fetch\(|試作|@@DATA@@/.test(app));
});

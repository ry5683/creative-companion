const run=require('./run.js'),fs=require('fs');const idx=JSON.parse(fs.readFileSync('idx.json'));
run(async p=>{const r=await p.evaluate(async idx=>{
 const enc=G=>{const out=[];for(const x of G){const o=new Float32Array(20);for(let r=0;r<20;r++)for(let q=0;q<12;q++)o[((r/4)|0)*4+((q/3)|0)]+=x.g[r*12+q]/12;for(let i=0;i<20;i+=2){const a=Math.round(Math.min(1,o[i])*15),b=Math.round(Math.min(1,o[i+1])*15);out.push(a<<4|b)}out.push(Math.max(0,Math.min(255,Math.round((Math.log(x.wr)+3)*40))))}return out};
 const V=[];for(let fi=0;fi<idx.length;fi++){const f=idx[fi];for(const[w,s,fn]of f.v){if(!await loadVar(f.id,w,s,fn))continue;let L=alphaGlyphs(fam(fn),w,s==="italic",20,false);if(!L||L.length<20){console.log("skip",fn,L&&L.length);continue}L=L.slice(0,64);V.push([fi,w,s==="italic"?1:0,enc(L),L.length])}}return V},idx);
 const fams=idx.map(f=>[f.f,f.cat[0],f.ws.join(","),f.it?1:0]);
 const bytes=Buffer.from(r.flatMap(v=>v[3]));fs.writeFileSync('glyphs.bin',bytes);
 fs.writeFileSync('vars.json',JSON.stringify({fams,vars:r.map(v=>[v[0],v[1],v[2],v[4]])}));
 console.log('vars',r.length,'bytes',bytes.length)});

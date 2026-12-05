const run=require('./run.js'),fs=require('fs');const idx=JSON.parse(fs.readFileSync('idx.json'));
run(async p=>{const out=await p.evaluate(async idx=>{const K=["slant","weight","contrast","xr","pack","cover","irr","core"];const res={};let n=0;
 for(const f of idx){for(const[w,s,fn]of f.v){if(!await loadVar(f.id,w,s,fn))continue;const L=renderAt(fam(fn),w,s==="italic",false,20),C=renderAt(fam(fn),w,s==="italic",true,20);if(L&&C)res[fn]=[...K.map(k=>L[k]),...K.map(k=>C[k])];if(++n%300==0)console.log(n)}}return res},idx);
 fs.writeFileSync('feats.json',JSON.stringify(out));console.log('done',Object.keys(out).length)});

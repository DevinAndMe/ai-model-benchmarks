// Builds us-name-ranks.json from the SSA national baby-name counts, 1880–2017,
// via the TidyTuesday mirror (ssa.gov blocks scripted downloads):
// https://raw.githubusercontent.com/rfordatascience/tidytuesday/master/data/2022/2022-03-22/babynames.csv
// Run with that CSV saved as tt.csv in the working directory.
const fs=require("fs");
const want=new Set("Adam Steve Steven Stephen Jayden Billy Isaac Gary Michael Tyler Liam Ezra Mohammed Muhammad Emma Alex Jason Edward Chris Josh Robert David Brian Matt Austin Jacob Brandon Justin Noah Logan Aiden Milo Mason Julian Jasper Theo Elliot Omar Mehmet Felix Kwame Arjun Hiroshi Dmitri Ethan Ashley Olivia Jessica Harper Madison Jordan Taylor Charlie Sam Erin Nora Christopher Joshua Matthew Alexander Samuel Joshua".split(" "));
const byYS={};
const lines=fs.readFileSync("tt.csv","utf8").split("\n");
for(let i=1;i<lines.length;i++){const [y,s,n,c]=lines[i].split(",");if(!y)continue;const k=y+s;(byYS[k]=byYS[k]||[]).push([n,+c]);}
const out={};
for(const k in byYS){const y=+k.slice(0,4),s=k[4];const arr=byYS[k];arr.sort((a,b)=>b[1]-a[1]);arr.forEach(([n,c],i)=>{if(want.has(n)){(out[n+"|"+s]=out[n+"|"+s]||[]).push([y,i+1,c])}})}
const res={};
for(const k in out){const [n,s]=k.split("|");const a=out[k];const tot=a.reduce((x,r)=>x+r[2],0);if(tot<2000)continue;
 const best=Math.min(...a.map(r=>r[1]));const bestYears=a.filter(r=>r[1]===best).map(r=>r[0]);
 const peakBirths=a.reduce((m,r)=>r[2]>m[2]?r:m);
 const top10=a.filter(r=>r[1]<=10).map(r=>r[0]);const top100=a.filter(r=>r[1]<=100).map(r=>r[0]);
 const r2017=(a.find(r=>r[0]===2017)||[])[1]??null;const first=a[0][0];
 (res[n]=res[n]||{})[s]={total:tot,bestRank:best,bestYears:[bestYears[0],bestYears.at(-1)],peakBirthsYear:peakBirths[0],peakBirths:peakBirths[2],top10:top10.length?[top10[0],top10.at(-1),top10.length]:null,top100:top100.length?[top100[0],top100.at(-1)]:null,rank2017:r2017,firstYear:first};}
fs.writeFileSync("ranks.json",JSON.stringify(res,null,1));
for(const n of Object.keys(res).sort()){for(const s in res[n]){const r=res[n][s];if(r.total<20000)continue;console.log(n,s,r.total,"best#"+r.bestRank,r.bestYears.join("-"),"peakYr",r.peakBirthsYear,"top10",JSON.stringify(r.top10),"top100",JSON.stringify(r.top100),"2017#"+r.rank2017)}}

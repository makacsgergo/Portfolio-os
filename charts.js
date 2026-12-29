// Chart drawing. Each function fills an element with an SVG sized to the space it has.
(function(){
"use strict";
const NS="http://www.w3.org/2000/svg";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const css=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const r1=n=>n.toFixed(1);

/* Tooltip: elements carry data-tip, first line is the value. */
let tip;
function tipEl(){if(!tip||!tip.isConnected){tip=document.createElement("div");tip.className="tip";tip.setAttribute("role","status")}
 const host=document.querySelector("dialog[open]")||document.body;if(tip.parentNode!==host)host.append(tip);return tip}
function showTip(lines,x,y){
 const el=tipEl();el.replaceChildren(...lines.map((l,i)=>{
  const row=document.createElement(i?"span":"b");
  if(l.color){const k=document.createElement("i");k.style.background=l.color;row.append(k)}
  row.append(l.text??l);return row}));
 el.style.display="block";
 const b=el.getBoundingClientRect(),pad=8;
 el.style.left=Math.max(pad,Math.min(innerWidth-b.width-pad,x-b.width/2))+"px";
 el.style.top=(y-b.height-14<pad?y+18:y-b.height-14)+"px";
}
function hideTip(){if(tip)tip.style.display="none"}
const tipTarget=e=>e.target.closest?.("[data-tip]");
document.addEventListener("pointermove",e=>{const t=tipTarget(e);if(t)showTip(t.dataset.tip.split("\n"),e.clientX,e.clientY);else if(!e.target.closest?.(".plot"))hideTip()});
document.addEventListener("focusin",e=>{const t=tipTarget(e);if(t&&t.matches(":focus-visible")){const b=t.getBoundingClientRect();showTip(t.dataset.tip.split("\n"),b.left+b.width/2,b.top)}});
document.addEventListener("focusout",hideTip);
document.addEventListener("scroll",hideTip,true);

function ticks(min,max,n=4){
 const raw=(max-min||1)/n,p=10**Math.floor(Math.log10(raw)),step=[1,2,2.5,5,10].map(m=>m*p).find(s=>s>=raw*0.999);
 const out=[];for(let v=Math.floor(min/step+1e-9)*step;v<max+step*0.999;v+=step)out.push(Math.abs(v)<step/1e6?0:v);
 return out;
}
const dateLabel=(d,long)=>new Date(d+"T12:00:00").toLocaleDateString("en-GB",long?{day:"numeric",month:"short",year:"numeric"}:{day:"numeric",month:"short"});
function dateTicks(dates,width){
 const span=(Date.parse(dates.at(-1))-Date.parse(dates[0]))/864e5,want=Math.max(2,Math.floor(width/90));
 if(span>75){
  const months=[];dates.forEach((d,i)=>{if(i&&d.slice(0,7)!==dates[i-1].slice(0,7))months.push(i)});
  const every=Math.ceil(months.length/want)||1;
  return months.filter((_,k)=>k%every===0).map(i=>({i,text:new Date(dates[i]+"T12:00:00").toLocaleDateString("en-GB",dates[i].slice(5,7)==="01"?{month:"short",year:"2-digit"}:{month:"short"})}));
 }
 const n=Math.min(want,dates.length);
 return Array.from({length:n},(_,k)=>{const i=Math.round(k*(dates.length-1)/Math.max(1,n-1));return{i,text:dateLabel(dates[i])}});
}

// opts: dates, series [{name,color,values,thin,area,step}], fmt, tickFmt, height, marks {date:[text]}, refs [{value,name}], zero, label
function line(el,o){
 const W=el.clientWidth,H=o.height||280,font=12;
 if(!W||o.dates.length<2){el.textContent="Not enough price history yet.";el.classList.add("nodata");return}
 const all=o.series.flatMap(s=>s.values).concat((o.refs||[]).map(r=>r.value)).filter(Number.isFinite);
 if(o.zero)all.push(0);
 const ys=ticks(Math.min(...all),Math.max(...all),H<200?3:4),lo=ys[0],hi=ys.at(-1);
 const labels=ys.map(o.tickFmt||o.fmt),L=Math.max(...labels.map(s=>s.length))*font*0.58+10,R=10,T=10,B=26;
 const t0=Date.parse(o.dates[0]),t1=Date.parse(o.dates.at(-1));
 const X=i=>L+(Date.parse(o.dates[i])-t0)/(t1-t0)*(W-L-R),Y=v=>T+(hi-v)/(hi-lo||1)*(H-T-B);
 const path=s=>{let d="",pen=false,py=0;s.values.forEach((v,i)=>{if(!Number.isFinite(v)){pen=false;return}
  const x=r1(X(i)),y=r1(Y(v));d+=!pen?`M${x},${y}`:s.step?`H${x}V${y}`:`L${x},${y}`;pen=true;py=y});return d};
 const base=Y(Math.max(lo,Math.min(hi,0)));
 el.classList.add("plot");el.classList.remove("nodata");
 el.innerHTML=`<svg width="${W}" height="${H}" tabindex="0" role="img" aria-label="${esc(o.label)}. Use the arrow keys to read values.">
 ${ys.map((v,i)=>`<line x1="${L}" x2="${W-R}" y1="${r1(Y(v))}" y2="${r1(Y(v))}" class="${v===0&&lo<0?"axis":"grid"}"/><text x="${L-8}" y="${r1(Y(v)+4)}" text-anchor="end">${esc(labels[i])}</text>`).join("")}
 ${dateTicks(o.dates,W-L-R).map(t=>{const x=X(t.i);return `<text x="${r1(x)}" y="${H-6}" text-anchor="${x<L+20?"start":x>W-R-24?"end":"middle"}">${esc(t.text)}</text>`}).join("")}
 ${o.series.map(s=>s.area?`<path d="${path(s)}L${r1(X(o.dates.length-1))},${r1(base)}L${r1(X(0))},${r1(base)}Z" fill="${s.color}" opacity=".1"/>`:"").join("")}
 ${o.series.map(s=>`<path d="${path(s)}" fill="none" stroke="${s.color}" stroke-width="${s.thin?1.5:2.5}" stroke-linejoin="round" stroke-linecap="round"/>`).reverse().join("")}
 ${(o.refs||[]).map(r=>`<line x1="${L}" x2="${W-R}" y1="${r1(Y(r.value))}" y2="${r1(Y(r.value))}" class="ref"/>`).join("")}
 ${Object.keys(o.marks||{}).map(d=>{const i=o.dates.indexOf(d);if(i<0||!Number.isFinite(o.series[0].values[i]))return"";return `<circle cx="${r1(X(i))}" cy="${r1(Y(o.series[0].values[i]))}" r="4.5" class="trade"/>`}).join("")}
 <g class="cross" visibility="hidden"><line y1="${T}" y2="${H-B}" class="axis"/>${o.series.map(s=>`<circle r="4.5" fill="${s.color}" class="ring"/>`).join("")}</g></svg>`;
 const svg=el.firstElementChild,cross=svg.querySelector(".cross"),dots=[...cross.querySelectorAll("circle")];let at=o.dates.length-1;
 const show=i=>{at=i;const x=X(i),b=svg.getBoundingClientRect();cross.setAttribute("visibility","visible");
  cross.firstElementChild.setAttribute("x1",x);cross.firstElementChild.setAttribute("x2",x);
  dots.forEach((c,k)=>{const v=o.series[k].values[i];c.setAttribute("visibility",Number.isFinite(v)?"inherit":"hidden");if(Number.isFinite(v)){c.setAttribute("cx",x);c.setAttribute("cy",Y(v))}});
  showTip([dateLabel(o.dates[i],true),...o.series.filter(s=>Number.isFinite(s.values[i])).map(s=>({text:`${o.fmt(s.values[i])}  ${s.name}`,color:s.color})),...((o.marks||{})[o.dates[i]]||[])],b.left+x,b.top+Y(Math.max(...o.series.map(s=>s.values[i]).filter(Number.isFinite))))};
 const hide=()=>{cross.setAttribute("visibility","hidden");hideTip()};
 svg.addEventListener("pointermove",e=>{const x=e.clientX-svg.getBoundingClientRect().left,want=t0+(x-L)/(W-L-R)*(t1-t0);
  let best=0,gap=Infinity;o.dates.forEach((d,i)=>{const g=Math.abs(Date.parse(d)-want);if(g<gap){gap=g;best=i}});show(best)});
 svg.addEventListener("pointerleave",hide);svg.addEventListener("blur",hide);
 svg.addEventListener("keydown",e=>{const s={ArrowLeft:-1,ArrowRight:1}[e.key];if(s){e.preventDefault();show(Math.max(0,Math.min(o.dates.length-1,at+s)))}});
}

function spark(values){
 const v=(values||[]).filter(Number.isFinite);if(v.length<2)return'<span class="muted">No data</span>';
 const w=96,h=28,lo=Math.min(...v),hi=Math.max(...v),up=v.at(-1)>=v[0];
 return `<svg class="spark" width="${w}" height="${h}" aria-hidden="true"><path d="${v.map((y,i)=>`${i?"L":"M"}${r1(1+i*(w-2)/(v.length-1))},${r1(h-3-(y-lo)/(hi-lo||1)*(h-6))}`).join("")}" fill="none" stroke="var(--${up?"gain":"loss"})" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
}

/* Colour for a signed value: neutral at zero, full strength at the limit. */
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
function shade(v,limit){
 if(!Number.isFinite(v))return{bg:css("--well"),ink:css("--muted")};
 const k=Math.min(1,Math.abs(v)/limit)**0.8,a=rgb(css("--mid")),b=rgb(css(v<0?"--loss-deep":"--gain-deep"));
 const c=a.map((x,i)=>Math.round(x+(b[i]-x)*k)),lum=c.map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4}).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
 return{bg:`rgb(${c})`,ink:lum>0.18?"#0d1526":"#ffffff"};
}

// items: {ticker,size,change,text,tip,group?}
function map(el,items,o){
 const W=el.clientWidth,H=o.height;el.style.height=H+"px";el.replaceChildren();
 const tile=(r,parent)=>{const b=document.createElement("button"),c=shade(r.change,o.limit);
  b.className="tile";b.dataset.stock=r.ticker;b.dataset.tip=r.tip;b.setAttribute("aria-label",r.tip.replace(/\n/g,", "));
  Object.assign(b.style,{left:r.x+"px",top:r.y+"px",width:Math.max(1,r.w-2)+"px",height:Math.max(1,r.h-2)+"px",background:c.bg,color:c.ink});
  const size=Math.min(30,Math.sqrt(r.w*r.h)/4.6,r.w/(r.ticker.length*0.78));
  if(size>=9&&r.h>size*1.5){const t=document.createElement("b");t.textContent=r.ticker;t.style.fontSize=size+"px";b.append(t);
   if(r.h>size*1.3+26&&r.w>52&&r.text){const s=document.createElement("span");s.textContent=r.text;b.append(s)}}
  parent.append(b)};
 if(!items.some(i=>i.group)){Calc.treemap(items,0,0,W,H).forEach(r=>tile(r,el));return}
 const groups={};items.forEach(i=>(groups[i.group]??=[]).push(i));
 Calc.treemap(Object.entries(groups).map(([name,list])=>({name,list,size:list.reduce((s,i)=>s+i.size,0)})),0,0,W,H).forEach(g=>{
  const head=g.h>46&&g.w>70?20:0;
  if(head){const l=document.createElement("div");l.className="group";l.textContent=g.name;Object.assign(l.style,{left:g.x+"px",top:g.y+"px",width:g.w-6+"px"});el.append(l)}
  Calc.treemap(g.list,g.x,g.y+head,g.w-3,g.h-head-3).forEach(r=>tile(r,el));
 });
}

// Two values per row on one scale: a hollow dot and a filled dot joined by a line.
function dumbbell(rows,o){
 const max=Math.max(...rows.flatMap(r=>[r.a,r.b]),0.01);
 return `<div class="keys"><span><i class="dot hollow"></i>${esc(o.a)}</span><span><i class="dot"></i>${esc(o.b)}</span></div><div class="dumb">${rows.map(r=>{
  const a=Math.max(0,r.a/max*100),b=Math.max(0,r.b/max*100);
  return `<div class="dumb-row" tabindex="0" data-tip="${esc(`${r.name}\n${o.a}: ${o.fmt(r.a)}\n${o.b}: ${o.fmt(r.b)}`)}"><b>${esc(r.name)}</b><div class="dumb-track"><u style="left:${Math.min(a,b)}%;width:${Math.abs(a-b)}%"></u><i class="dot hollow" style="left:${a}%"></i><i class="dot" style="left:${b}%"></i></div><span>${o.fmt(r.a)}</span><span>${o.fmt(r.b)}</span></div>`}).join("")}</div>`;
}

// Signed horizontal bars around a shared zero line.
function bars(rows,fmt){
 const lo=Math.min(0,...rows.map(r=>r.value)),hi=Math.max(0,...rows.map(r=>r.value)),span=hi-lo||1,zero=-lo/span*100;
 return `<div class="bars">${rows.map(r=>{const w=Math.abs(r.value)/span*100,neg=r.value<0;
  return `<button class="bar-row" ${r.stock?`data-stock="${esc(r.name)}"`:"disabled"}><b>${esc(r.name)}</b><div class="bar-track"><i class="${neg?"neg":"pos"}" style="left:${neg?zero-w:zero}%;width:${w}%"></i><u style="left:${zero}%"></u></div><span>${esc(fmt(r.value))}</span></button>`}).join("")}</div>`;
}

// points: {name,x,y,kind}
function scatter(el,points,o){
 const W=el.clientWidth,H=o.height||340,L=52,R=16,T=14,B=42;if(!W)return;
 const xs=ticks(0,Math.max(...points.map(p=>p.x)),W<480?3:5),ys=ticks(Math.min(0,...points.map(p=>p.y)),Math.max(0,...points.map(p=>p.y)),4);
 const X=v=>L+v/xs.at(-1)*(W-L-R),Y=v=>T+(ys.at(-1)-v)/(ys.at(-1)-ys[0]||1)*(H-T-B);
 const boxes=points.map(p=>({x:X(p.x)-7,y:Y(p.y)-7,w:14,h:14}));
 const hit=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
 const order=[...points].sort((a,b)=>(b.kind?1:0)-(a.kind?1:0)),names=[];
 for(const p of order){const w=p.name.length*7.2+4,x=X(p.x),y=Y(p.y);
  for(const b of [{x:x+9,y:y-8,w,h:16},{x:x-9-w,y:y-8,w,h:16},{x:x-w/2,y:y-25,w,h:16},{x:x-w/2,y:y+9,w,h:16}]){
   if(b.x<L||b.x+b.w>W||b.y<0||b.y+b.h>H-B||boxes.some(o=>hit(b,o)))continue;boxes.push(b);names.push({p,b});break}}
 el.innerHTML=`<svg width="${W}" height="${H}" role="group" aria-label="${esc(o.label)}">
 ${ys.map(v=>`<line x1="${L}" x2="${W-R}" y1="${r1(Y(v))}" y2="${r1(Y(v))}" class="${v===0?"axis":"grid"}"/><text x="${L-8}" y="${r1(Y(v)+4)}" text-anchor="end">${esc(o.yFmt(v))}</text>`).join("")}
 ${xs.map(v=>`<text x="${r1(X(v))}" y="${H-B+18}" text-anchor="middle">${esc(o.xFmt(v))}</text>`).join("")}
 <text x="${(W+L-R)/2}" y="${H-4}" text-anchor="middle">${esc(o.xName)}</text>
 ${names.map(({p,b})=>`<text x="${r1(b.x+2)}" y="${r1(b.y+12)}" class="name ${p.kind?"strong":""}">${esc(p.name)}</text>`).join("")}
 ${points.map(p=>`<g tabindex="0" data-tip="${esc(p.tip)}"><circle cx="${r1(X(p.x))}" cy="${r1(Y(p.y))}" r="13" fill="transparent"/><circle cx="${r1(X(p.x))}" cy="${r1(Y(p.y))}" r="${p.kind?7:5}" class="pt ${p.kind||""}"/></g>`).join("")}</svg>`;
}

function columns(el,years,values,fmt,label){
 const W=el.clientWidth,H=230,T=24,B=26;if(!W)return;
 const nums=values.filter(Number.isFinite),lo=Math.min(0,...nums),hi=Math.max(0,...nums),span=hi-lo||1;
 const bottom=lo<0?20:0,Y=v=>T+(hi-v)/span*(H-T-B-bottom),slot=W/years.length,bw=Math.min(44,slot*0.62);
 el.innerHTML=`<svg width="${W}" height="${H}" role="group" aria-label="${esc(label)}">${years.map((y,i)=>{
  const v=values[i],x=slot*i+slot/2;if(!Number.isFinite(v))return `<text x="${r1(x)}" y="${H-6}" text-anchor="middle">${esc(y)}</text>`;
  const top=Math.min(Y(v),Y(0)),h=Math.max(1,Math.abs(Y(v)-Y(0))),s=fmt(v);
  return `<g tabindex="0" data-tip="${esc(s+"\n"+y)}"><rect x="${r1(slot*i)}" y="0" width="${r1(slot)}" height="${H}" fill="transparent"/><rect x="${r1(x-bw/2)}" y="${r1(top)}" width="${r1(bw)}" height="${r1(h)}" rx="3" class="${v<0?"neg":"col"}"/>${s.length*7<slot?`<text x="${r1(x)}" y="${r1(v<0?top+h+14:top-7)}" text-anchor="middle" class="name">${esc(s)}</text>`:""}<text x="${r1(x)}" y="${H-6}" text-anchor="middle">${esc(slot<44?"’"+y.slice(-2):y)}</text></g>`}).join("")}
  <line x1="0" x2="${W}" y1="${r1(Y(0))}" y2="${r1(Y(0))}" class="axis"/></svg>`;
}

window.Charts={line,spark,shade,map,dumbbell,bars,scatter,columns,esc,dateLabel,hideTip};
})();

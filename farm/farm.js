"use strict";
const D=window.FARM_DATA;
const PARCEL_NOTE='The white lines come from county parcel records.\u00a0 Use a survey to locate a property line.\u00a0 A fence may follow a different path.\u00a0 Near the edges, tree labels, land cover colors and acreage figures can follow the old lines, up to 18 ft away.';
const HWD=D.hw;
const $=id=>document.getElementById(id);
const u8=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const u16=s=>new Uint16Array(u8(s).buffer);
const fmt=v=>{v=Math.round(v);return v<10000?String(v):v.toLocaleString('en-US')};
const X=u16(D.x),Y=u16(D.y),R=u8(D.r),K=u8(D.k),T=u8(D.t),SP=u16(D.s),J=u8(D.j),n=X.length;
// dead pines are grouped by how sure we are: 0 likely, 5 possible.  Red or bare crown is kept beside it.  NEW: added in December 2026, so not read on any other photo.
const LG=new Set(D.lp),LE=new Set(D.le),LF=new Set(D.lf),PE=new Set(D.pe),MV=new Set(D.mv),FB=new Set(D.fb),LK=new Set(D.lk),BARE=new Set(),NEW=new Set();for(let i=0;i<n;i++)if(K[i]===0||K[i]===5||K[i]===9){if(K[i]===5)BARE.add(i);if(K[i]===9)NEW.add(i);K[i]=LK.has(i)?0:5}
const crown=i=>NEW.has(i)?'':K[i]===0||K[i]===5?(BARE.has(i)?', bare crown':', red crown'):'';

// ---- figures: each count or size is its own item, "name: number", with clear space between and no break inside.  In stored text, {{a: 1|b: 2}} makes such a list.
const FG=a=>'<span class="fg">'+a.filter(Boolean).map(v=>{const i=v.lastIndexOf(': ')+2;return'<span>'+v.slice(0,i)+'<b>'+v.slice(i)+'</b></span>'}).join(' ')+'</span>',rich=t=>t.replace(/\{\{(.+?)\}\}/g,(m,a)=>FG(a.split('|')));

// ---- Title Case for headings made from a layer or area name
const SMALL=new Set('a an and as at by for from in of on or per the to with'.split(' ')),title=t=>t.split(' ').map((w,i)=>i&&SMALL.has(w)?w:w.charAt(0).toUpperCase()+w.slice(1)).join(' ');

// ---- layers. k is the code stored for each tree.
const LAYERS=[
 {k:0,y:'dec',name:'likely dead pines',keyName:'likely dead pine dots',one:'likely dead pine',col:'#ff5a26',on:1,dead:1},
 {k:5,y:'dec',name:'possible dead pines',keyName:'possible dead pine dots',one:'possible dead pine',col:'#ff8af0',on:0,dead:1,fade:35},
 {k:1,y:'dec',name:'live pine dots',one:'live pine',col:'#35e0c0',on:1},
 {k:8,y:'dec',name:'possible dead, outside the tracts',one:'possible dead pine outside the tracts',col:'#ffb199',on:0,dead:1},
 {k:7,y:'dec',name:'live pine dots outside the tracts',one:'live pine outside the tracts',col:'#d7f56a',on:0},
 {k:6,y:'dec',name:'possible pines lost since 2022',one:'possible pine in 2022, not seen now',col:'#5aa0ff',on:0},
 {k:3,y:'dec',name:'hardwood dots, not a tree count',one:'hardwood crown, or part of one',col:'#c98a2a',on:0},
 {k:2,y:'dec',name:'bare dots, not a tree count',one:'bare crown, hardwood or old snag',col:'#ffffff',on:0},
 {k:4,y:'dec',name:'red crowns, maybe not pine',one:'red crown that may not be a pine',col:'#bdbdbd',on:0}];
const BYK=[];LAYERS.forEach(l=>BYK[l.k]=l);
const ORDER=[3,2,4,6,7,1,8,5,0];           // drawn in this order, dead pines last so they sit on top
const count=new Array(11).fill(0);for(let i=0;i<n;i++)count[K[i]]++;

// ---- topography: bare ground from a USGS laser survey.  Both files are fetched only when turned on.  Contours are tenths of a meter, each line a start and then steps.
const topo={m83:false,m58:false,hill:false,cont:false,chg:false},CEL=250,FINE=1.3;let HILL=null,CONT=null,fineNow=null;
// two old paper maps, scanned by the USGS, on the same frame as the photos.  The 1958 one is drawn first, so the 1983 one is on top when both are on.
const OLDMAP={m58:{n:'1958 Topographic Map',f:'topo/map-1958.jpg',d:'20 ft lines',w:'1954',i0:'Drawn from aerial photos taken in 1954.  Its roads sit within ~50 ft of the 2017 survey, and its creeks are less exact.'},m83:{n:'1983 Topographic Map',f:'topo/map-1983.jpg',d:'10 ft lines',w:'1975–77',i0:'Drawn from aerial photos taken in 1975 and checked on the ground in 1977.  It is the last one from before the pines in Tracts 2 to 4 were planted.  Its roads and ponds sit within ~25 ft of the 2017 survey.'}},COARSE='The old maps are too coarse to show small changes in the ground.';
// level ground becomes middle gray, which leaves the photo as it is.  Slopes away from the light then darken it and slopes toward the light brighten it.
function hillInk(i){const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const u=c.getContext('2d',{willReadFrequently:true});u.drawImage(i,0,0);const m=u.getImageData(0,0,c.width,c.height),d=m.data,T=new Uint8ClampedArray(256).map((_,v)=>v<177?128-(177-v)*.95:128+(v-177)*2.4);for(let p=0;p<d.length;p+=4)d[p]=d[p+1]=d[p+2]=T[d[p]];u.putImageData(m,0,0);return c}
function topoBad(k,n){topo[k]=false;legend();draw();say('The '+n+' could not be loaded.  Check your connection and turn it on again.',7000)}
function topoSet(k,v){topo[k]=v;const M=OLDMAP[k];if(v&&M&&!M.i){const i=M.i=new Image();i.onload=draw;i.onerror=()=>{M.i=null;topoBad(k,M.n)};i.src=M.f}if(v&&k==='hill'&&!HILL){const H=HILL={},i=new Image();i.onload=()=>{H.c=hillInk(i);draw()};i.onerror=()=>{HILL=null;topoBad(k,'hillshade')};i.src='topo/hillshade.jpg'}
 if(v&&k==='cont'&&!CONT){const F=CONT={};fetch('topo/contours.json').then(r=>{if(!r.ok)throw 0;return r.json()}).then(j=>{F.p=[new Map(),new Map()];F.l=[];for(const e in j)for(const a of j[e]){const big=+(e%10===0),m=F.p[big],P=[];let x=0,y=0,d=0,path=null,at=-1;for(let i=0;i<a.length;i+=2){const X0=x,Y0=y;x+=a[i]/10;y+=a[i+1]/10;const c=Math.floor(y/CEL)*64+Math.floor(x/CEL);if(i&&path)path.lineTo(x,y);if(c!==at){at=c;path=m.get(c);if(!path)m.set(c,path=new Path2D());path.moveTo(x,y)}if(big){if(i)d+=Math.hypot(x-X0,y-Y0);P.push([x,y,d])}}if(big&&d>60)F.l.push([e,P,d])}F.ready=true;draw()}).catch(()=>{CONT=null;topoBad(k,'contour lines')})}
 legend();draw()}
// the color of the contour lines and their heights.  Kept in this browser like the sliders.  The edge is dark around a light color and light around a dark one, so both stay readable on any photo.
const CCK='farm-contour-color',CCS=[['#ffd28a','sand'],['#ffffff','white'],['#fff200','yellow'],['#ff7ad9','pink'],['#6fb7ff','blue']],CC0=CCS[0][0],isCol=v=>/^#[0-9a-f]{6}$/.test(v);let contCol=CC0;try{const v=localStorage.getItem(CCK);if(isCol(v))contCol=v}catch(e){}
const contLit=()=>{const[r,g,b]=[1,3,5].map(i=>{const v=parseInt(contCol.slice(i,i+2),16)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b>.18};
function contSet(v){if(!isCol(v))return;contCol=v;try{localStorage.setItem(CCK,v)}catch(e){}contShow();legend();draw()}
function contShow(){const own=!CCS.some(c=>c[0]===contCol);document.querySelectorAll('[data-cc]').forEach(e=>e.setAttribute('aria-pressed',e.dataset.cc===contCol));document.querySelectorAll('[data-cp]').forEach(e=>{if(e.value!==contCol)e.value=contCol;e.parentNode.classList.toggle('own',own);e.parentNode.style.setProperty('--c',contCol);e.setAttribute('aria-label',own?'other contour line color, in use':'other contour line color')});document.querySelectorAll('.cl').forEach(e=>e.style.borderTopColor=contCol)}
const contPick=()=>'<div class="cc" role="group" aria-label="contour line color">'+CCS.map(c=>'<button data-cc="'+c[0]+'" aria-label="'+c[1]+'" title="'+c[1]+'" style="--c:'+c[0]+'"></button>').join('')+'<label class="cp" title="other color"><input type="color" data-cp="1" value="'+contCol+'"></label></div>';
// every 10 ft when zoomed out, every 2 ft closer in
function contPaint(){if(!CONT||!CONT.ready)return;const[x0,y0,x1,y1]=landBox(0).map((v,i)=>Math.floor(v/CEL)+(i<2?-1:1)),see=[];for(const b of s>=FINE?[0,1]:[1])for(const[c,p]of CONT.p[b]){const cx=c%64,cy=(c-cx)/64;if(cx>=x0&&cx<=x1&&cy>=y0&&cy<=y1)see.push([b,p])}
 const lit=contLit();g.save();spin(g);g.transform(s,0,0,s,ox,oy);for(const[w,col]of[[1.7,lit?'#0009':'#fffc'],[0,contCol]])for(const[b,p]of see){g.lineWidth=((b?2:1)+w)/s;g.strokeStyle=col;g.stroke(p)}g.restore();
 // heights sit on the 10 ft lines, spaced by zoom so they hold still while the map moves
 const D0=300/s,D1=2**Math.ceil(Math.log2(D0)),used=[];g.font='700 12px "Segoe UI",sans-serif';g.textAlign='center';g.textBaseline='middle';for(const[e,P,len]of CONT.l){if(len*s<110)continue;for(let d=len<D1?len/2:D1/2;d<len;d+=D1){let a=0,b=P.length-1;while(b-a>1){const m=a+b>>1;P[m][2]<=d?a=m:b=m}const A=P[a],B=P[b],t=(d-A[2])/(B[2]-A[2]||1),u=A[0]+(B[0]-A[0])*t,v=A[1]+(B[1]-A[1])*t,x=mapX(u,v),y=mapY(u,v);if(x<16||y<16||x>W-16||y>Hh-16||used.some(p=>Math.hypot(p[0]-x,p[1]-y)<64))continue;used.push([x,y]);let k=a,j=b;while(k>0&&(d-P[k][2])*s<12)k--;while(j<P.length-1&&(P[j][2]-d)*s<12)j++;let r=wrap(Math.atan2(P[j][1]-P[k][1],P[j][0]-P[k][0])+turn);if(r>Math.PI/2)r-=Math.PI;if(r<-Math.PI/2)r+=Math.PI;g.save();g.translate(x,y);g.rotate(r);g.lineJoin='round';g.lineWidth=4;g.strokeStyle=lit?'#000d':'#fffe';g.strokeText(e,0,0);g.fillStyle=contCol===CC0?'#ffe3b3':contCol;g.fillText(e,0,0);g.restore()}}g.textAlign='start';g.textBaseline='alphabetic'}
// the day the laser survey was flown over these tracts, from the GPS time stored with each point.  Both forms on the page come from this one date.
const FLOWN=new Date(2017,1,25),DAY=FLOWN.toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'}),DAY2=FLOWN.toLocaleDateString('en-US',{month:'numeric',day:'numeric',year:'2-digit'});
const TOPO_WHEN='Bare ground from USGS laser data flown '+DAY+'.\u00a0 Ground heights are spaced ~3 ft apart.',TOPO_CR='Elevation: U.S. Geological Survey, 3D Elevation Program.',contKey=()=>s>=FINE?'every 2 ft':'every 10 ft';
const contSw=()=>'<span class="dot cl" style="border-top-color:'+contCol+'"></span>',hillSw='<span class="dot" style="border-radius:4px;background:linear-gradient(135deg,#f2f2f2 35%,#555 65%)"></span>';
const oldSw='<span class="dot" style="border-radius:4px;background:linear-gradient(90deg,#fffef2 50%,#c5ec9f 50%);border:1px solid #a0522d"></span>';
const DV='<i>, </i>',TL=(d,w)=>'<span class="tl">Topo<small>'+d+DV+w+'</small></span>',topoLab=()=>TL('3 ft',DAY2),oldLab=k=>TL(OLDMAP[k].d,OLDMAP[k].w);
// ---- places where the ground changed since the laser survey:  a thin dashed outline each, or a small diamond while the place is too small to see.  Round marks are trees.
const CHG=D.changes||[],CHC='#ffe600',chgSw='<span class="dot" style="background:'+CHC+';border:2px solid #000c;border-radius:1px;transform:rotate(45deg) scale(.8)"></span>';
// the outline on screen, its middle on the ground and on screen, and whether it is too small to see there.  Middle and size are the ground's, so a turning map never moves a diamond off its place or swaps it for the outline.
function chgAt(c){const[a,u,b,v]=bb(c.r),at=[(a+b)/2,(u+v)/2];return{P:c.r.map(p=>[mapX(p[0],p[1]),mapY(p[0],p[1])]),at,x:mapX(...at),y:mapY(...at),small:Math.max(b-a,v-u)*s<12}}
function chgPaint(){g.save();g.lineJoin='round';for(const c of CHG){const q=chgAt(c);if(q.small){g.beginPath();g.moveTo(q.x,q.y-7);g.lineTo(q.x+7,q.y);g.lineTo(q.x,q.y+7);g.lineTo(q.x-7,q.y);g.closePath()}else ring(c.r);g.fillStyle=CHC+(q.small?'':'1f');g.fill();g.setLineDash([]);g.lineWidth=4;g.strokeStyle='#000c';g.stroke();if(!q.small){g.setLineDash([9,4]);g.lineWidth=2.2;g.strokeStyle=CHC;g.stroke()}}g.restore()}
// Inside an outline or on its diamond wins over the tree dots, which are all around when zoomed out.  A tree drawn to size under the tap keeps it, and so does any mark near an edge from outside.
function chgPick(px,py,tch,i,dt){if(!topo.chg||AL('chg')<=0||i>=0&&s>4&&Math.hypot(mapX(X[i]/10,Y[i]/10)-px,mapY(X[i]/10,Y[i]/10)-py)<=Math.max(R[i]/10*s,tch?12:6))return null;const m=tch?12:7;return CHG.find(c=>{const{P,x,y,small}=chgAt(c);if(small)return Math.hypot(px-x,py-y)<6+m;let inn=false;for(let k=1;k<P.length;k++){const[a,b]=P[k-1],[d,e]=P[k],t=Math.max(0,Math.min(1,((px-a)*(d-a)+(py-b)*(e-b))/((d-a)**2+(e-b)**2||1)));if(i<0&&!dt&&Math.hypot(px-a-t*(d-a),py-b-t*(e-b))<m)return true;if(b>py!==e>py&&px<(d-a)*(py-b)/(e-b)+a)inn=!inn}return inn})||null}
function chgCard(c){sel=-1;hwSel=null;openCard('<h3>'+c.title+'</h3><p style="margin:0;padding-top:8px;clear:right">Tract '+c.tract+'.\u00a0 '+c.how+'.</p><p class="mut" style="margin:6px 0 0">'+c.when+'.\u00a0 From photos and laser data, not measured on the ground.</p>',chgAt(c).at);draw()}
const topoKey=()=>['m83','m58'].filter(k=>topo[k]).map((k,i,a)=>'<div class="dk">'+oldLab(k)+'<div class="lg">'+oldSw+'<span>'+OLDMAP[k].n+'</span></div>'+(i===a.length-1?'<div class="hn">'+COARSE+'</div>':'')+'</div>').join('')+(topo.hill||topo.cont?'<div class="dk">'+topoLab()+(topo.hill?'<div class="lg">'+hillSw+'<span>hillshade</span></div>':'')+(topo.cont?'<div class="lg">'+contSw()+'<span>contour lines, '+contKey()+'</span></div>':'')+'<div class="hn">'+TOPO_WHEN+'</div></div>':'')+(topo.chg&&CHG.length?'<div class="dk"><div class="lg">'+chgSw+'<span>ground changes since 2017</span></div></div>':'');

// ---- water.  Modeled flow and low spots from the 2017 bare ground, and ponds as the photos show them.  One file, fetched when the first of the three is turned on.
const wat={flow:false,low:false,pond:false},FC=['#a8ecff','#4fc3ff','#2f8dff'],FW=[1.6,2.6,3.8],FN2=['small draw','draw','creek'],LOWC='#ffb347';let WAT=null,wSel=null;
// the year of the overlay in use, to show only what was built by then.  A flow line can have a year it starts from and a year it ends at, where a pond or dam took its place.
const wYear=()=>{const m=/\d{4}/.exec(YEARS[yr].name);return m?+m[0]:2026},pondOn=p=>p[3]<=wYear()&&(!p[4]||wYear()<=p[4]),flowOn=f=>wYear()>=f[3]&&(!f[4]||wYear()<f[4]);
function watSet(k,v){wat[k]=v;if(!v&&wSel&&(wSel[0]===k||k==='flow'&&wSel[0]==='pipe'))closeCard();if(v&&!WAT){const F=WAT={};fetch('topo/water.json').then(r=>{if(!r.ok)throw 0;return r.json()}).then(j=>{
  F.flow=j.flow.map(f=>{const P=[];let x=0,y=0,d=0;for(let i=0;i<f[5].length;i+=2){const a=f[5][i]/10,b=f[5][i+1]/10;x+=a;y+=b;if(i)d+=Math.hypot(a,b);P.push([x,y,d])}const X=P.map(p=>p[0]),Y=P.map(p=>p[1]);return[...f.slice(0,5),P,d,Math.min(...X),Math.min(...Y),Math.max(...X),Math.max(...Y)]});
  F.low=j.low.map(l=>{const P=[];for(let i=0;i<l[3].length;i+=2)P.push([l[3][i]/10,l[3][i+1]/10]);return[...l.slice(0,3),P]});F.ponds=j.ponds;F.pipes=j.pipes||[];F.ready=true;legend();draw()}).catch(()=>{WAT=null;for(const n in wat)wat[n]=false;legend();draw();say('The water layers could not be loaded.\u00a0 Check your connection and turn them on again.',7000)})}
 legend();draw()}
function flowPaint(){const z=Math.max(.75,Math.min(1.7,s/1.4)),[x0,y0,x1,y1]=landBox(12/s),L=WAT.flow.filter(f=>flowOn(f)&&f[9]>x0&&f[7]<x1&&f[10]>y0&&f[8]<y1);g.save();g.lineCap='round';g.lineJoin='round';
 for(const top of[0,1])for(const c of[0,1,2])for(const sure of[1,0]){g.beginPath();for(const f of L)if(f[0]===c&&!!f[1]===!!sure)trace(g,f[5]);const w=FW[c]*z;g.setLineDash(sure?[]:[w*2.2,w*2.4]);g.lineWidth=top?w:w+2.4;g.strokeStyle=top?FC[c]:'#001a33b0';g.stroke()}
 // arrows point downstream, spaced by zoom so they hold still while the map moves
 g.setLineDash([]);const D=2**Math.ceil(Math.log2(90/s)),A=4.2+1.2*z;for(const f of L){const P=f[5],len=f[6];if(len*s<26)continue;for(let d=len<D?len/2:D/2;d<len;d+=D){let a=0,b=P.length-1;while(b-a>1){const m=a+b>>1;P[m][2]<=d?a=m:b=m}const t=(d-P[a][2])/(P[b][2]-P[a][2]||1),u=P[a][0]+(P[b][0]-P[a][0])*t,v=P[a][1]+(P[b][1]-P[a][1])*t,x=mapX(u,v),y=mapY(u,v);if(x<-9||y<-9||x>W+9||y>Hh+9)continue;let k=a,j=b;while(k>0&&(d-P[k][2])*s<9)k--;while(j<P.length-1&&(P[j][2]-d)*s<9)j++;
  const r=Math.atan2(P[j][1]-P[k][1],P[j][0]-P[k][0])+turn,q=A+f[0];g.save();g.translate(x,y);g.rotate(r);g.beginPath();g.moveTo(q,0);g.lineTo(-q*.7,-q*.75);g.lineTo(-q*.25,0);g.lineTo(-q*.7,q*.75);g.closePath();g.lineWidth=2.5;g.strokeStyle='#001a33';g.stroke();g.fillStyle='#fff';g.fill();g.restore()}}g.restore()}
function lowPaint(){for(const l of WAT.low){ring(l[3]);g.fillStyle=LOWC+'80';g.fill();g.lineWidth=4;g.strokeStyle='#000a';g.stroke();g.lineWidth=2;g.strokeStyle=LOWC;g.stroke()}}
// a culvert is a white bar across the road, drawn from one pipe end to the other but never shorter than it can be seen
const pipeOn=c=>c[5]<=wYear(),pipeXY=c=>{const a=mapX(c[1],c[2]),b=mapY(c[1],c[2]),d=mapX(c[3],c[4]),e=mapY(c[3],c[4]),l=Math.hypot(d-a,e-b)||1,k=Math.max(l,16)/l/2,x=(a+d)/2,y=(b+e)/2,u=(d-a)*k,v=(e-b)*k;return[x-u,y-v,x+u,y+v]};
function pipePaint(){g.save();g.lineCap='butt';for(const c of WAT.pipes){if(!pipeOn(c))continue;const[a,b,d,e]=pipeXY(c),l=Math.hypot(d-a,e-b),u=(d-a)/l,v=(e-b)/l;for(const[w,t,k]of[[8,6.5,'#001a33'],[4,4.5,'#fff']]){const o=w===8?2:0;g.beginPath();g.moveTo(a-u*o,b-v*o);g.lineTo(d+u*o,e+v*o);g.lineWidth=w;g.strokeStyle=k;g.stroke();g.beginPath();for(const[x,y]of[[a,b],[d,e]]){g.moveTo(x-v*t,y+u*t);g.lineTo(x+v*t,y-u*t)}g.lineWidth=w-1;g.stroke()}}g.restore()}
const pondTx=p=>p[4]?p[3]+'–'+p[4]:'by '+p[3];
function pondPaint(){g.save();g.font='700 13px "Segoe UI",sans-serif';g.textAlign='center';g.textBaseline='middle';for(const p of WAT.ponds){if(!pondOn(p))continue;const x=mapX(p[1],p[2]),y=mapY(p[1],p[2]),t=pondTx(p),w=g.measureText(t).width/2;g.beginPath();if(s>=.75){g.fillStyle='#07365ce0';g.strokeStyle='#fff';g.lineWidth=1.5;g.roundRect(x-w-7,y-11,w*2+14,22,11);g.fill();g.stroke();g.fillStyle='#fff';g.fillText(t,x,y+1)}else{g.arc(x,y,6,0,7);g.fillStyle='#07365c';g.fill();g.strokeStyle='#fff';g.lineWidth=2;g.stroke()}}g.restore()}
function watPaint(){if(!WAT||!WAT.ready)return;if(wat.low)layer('low',lowPaint);if(wat.flow)layer('flow',()=>{flowPaint();if(wSel&&wSel[0]==='flow'){g.beginPath();trace(g,wSel[1][5]);g.lineWidth=2;g.strokeStyle='#fff';g.stroke()}pipePaint()});if(wat.pond)layer('pond',pondPaint)}
// a pond label first, then a culvert, then the nearest line, then a low spot.  Where a tree is under the pointer too, only a pond label, a culvert or a tap right on a line counts as water.
function watPick(px,py,tch,tree){if(!WAT||!WAT.ready)return null;const x=landX(px,py),y=landY(px,py),m=tree?tch?4:2:tch?12:7;let b=null,bd=m;
 if(wat.pond&&AL('pond')>0)for(const p of WAT.ponds)if(pondOn(p)&&Math.abs(mapX(p[1],p[2])-px)<(s>=.75?36:Math.max(m,8))&&Math.abs(mapY(p[1],p[2])-py)<Math.max(m+4,11))return['pond',p];
 if(wat.flow&&AL('flow')>0)for(const c of WAT.pipes)if(pipeOn(c)){const[a,e,d,f]=pipeXY(c),t=Math.max(0,Math.min(1,((px-a)*(d-a)+(py-e)*(f-e))/((d-a)**2+(f-e)**2)));if(Math.hypot(px-a-t*(d-a),py-e-t*(f-e))<Math.max(m,8))return['pipe',c]}
 if(wat.flow&&AL('flow')>0)for(const f of WAT.flow){if(!flowOn(f))continue;const P=f[5];for(let i=1;i<P.length;i++){const dx=P[i][0]-P[i-1][0],dy=P[i][1]-P[i-1][1],t=Math.max(0,Math.min(1,((x-P[i-1][0])*dx+(y-P[i-1][1])*dy)/(dx*dx+dy*dy||1))),d=Math.hypot(x-P[i-1][0]-t*dx,y-P[i-1][1]-t*dy)*s;if(d<bd){bd=d;b=['flow',f]}}}
 if(b)return b;
 if(wat.low&&!tree&&AL('low')>0)for(const l of WAT.low){const P=l[3];let c=false;for(let i=0,j=P.length-1;i<P.length;j=i++)if(P[i][1]>y!==P[j][1]>y&&x<(P[j][0]-P[i][0])*(y-P[i][1])/(P[j][1]-P[i][1])+P[i][0])c=!c;if(c||Math.hypot(mapX(P[0][0],P[0][1])-px,mapY(P[0][0],P[0][1])-py)<m)return['low',l]}
 return null}
const WMODEL='Modeled from the ground as it was on '+DAY+', not seen water.',WCULV='Pipes under roads do not show in the laser data.\u00a0 Five were found on photos and opened in the model by hand.',WWHY='Every line drains 2 acres or more.\u00a0 Dashed lines moved when the heights were changed by the laser’s own error, so they are less sure.';
function watCard(w,px,py){const[k,v]=w,ll=toLL(landX(px,py),landY(px,py));let h;
 if(k==='flow')h=v[1]===2?'<h3>Old Draw, Before the Dam</h3><p style="margin:0">This draw shows on the 1968 and 1984 photos.\u00a0 A dam was built across it between 1984 and 1995.</p>':'<h3>'+title(FN2[v[0]])+(v[1]?'':' <span class="mut">Less Sure</span>')+'</h3><p style="margin:0">'+FG(['land draining here: ~'+fmt(v[2])+' acres'])+WMODEL+(v[3]>0?'\u00a0 This way around the dam dates from when the dam was built, between 1984 and 1995.':'')+'</p>';
 else if(k==='low')h='<h3>Low Spot</h3><p style="margin:0">'+FG(['deepest: ~'+v[1].toFixed(1)+' ft','size: ~'+v[0].toFixed(1)+' acres'])+'Water would stand here if it has no way out.\u00a0 '+WCULV+'\u00a0 '+WMODEL+'</p>';
 else if(k==='pipe')h='<h3>Culvert &middot; Tract '+v[0]+'</h3><p style="margin:0">'+FG(['road built here: '+(v[5]===2006?'spring 2006':'early 2007')])+'A pipe that carries water under the road.\u00a0 It was found on photos.\u00a0 Its size and condition were not checked on the ground.</p>';
 else h='<h3>Pond &middot; Tract '+v[0]+'</h3><p style="margin:0">'+FG(['first seen: '+v[3],...(v[4]?['last seen: '+v[4]]:[]),...(v[5]?['land draining to it: ~'+v[5]+' acres']:[])])+'First seen means the first photo that clearly shows it.\u00a0 It may have been built years before.'+(v[4]?'\u00a0 By January 2009 the spot was dry, bare ground.':'')+(v[5]?'\u00a0 The acres are modeled from the 2017 ground.':'')+'</p>';
 sel=-1;hwSel=null;openCard(h+posLine(ll[0],ll[1]),[landX(px,py),landY(px,py)]);wSel=w;draw()}
const flSw='<span class="dot ln" style="border-top:3px solid '+FC[1]+'"></span>',lowSw='<span class="dot" style="border-radius:4px;background:'+LOWC+'"></span>',pipeSw='<span class="dot ln" style="width:16px;height:0;border-top:4px solid #fff;box-shadow:0 0 0 2px #001a33"></span>',pdSw='<span class="dot" style="background:#07365c;border:2px solid #fff;box-shadow:0 0 0 1px #0009"></span>';
const watKey=()=>!wat.flow&&!wat.low&&!wat.pond?'':'<div class="dk"><span class="tl">Water</span>'+(wat.flow?FN2.map((n,c)=>'<div class="lg"><span class="dot ln" style="width:16px;height:0;border-top:'+(c+2)+'px solid '+FC[c]+'"></span><span>'+n+', '+['2 to 10','10 to 60','over 60'][c]+' acres</span></div>').join('')+'<div class="lg"><span class="dot ln" style="width:16px;height:0;box-shadow:none;border-top:3px dashed '+FC[2]+'"></span><span>less sure</span></div>'+(WAT&&WAT.pipes&&WAT.pipes.some(pipeOn)?'<div class="lg">'+pipeSw+'<span>culvert</span></div>':''):'')+(wat.low?'<div class="lg">'+lowSw+'<span>low spot</span></div>':'')+(wat.pond?'<div class="lg">'+pdSw+'<span>pond, by first photo</span></div>':'')+(wat.flow||wat.low?'<div class="hn">'+WMODEL+'</div>':'')+'</div>';

// ---- overlays.  One entry for each, and the layer list, the sliders and Photo Only all come from this table, so a new layer is one entry here.
// g group; n name; d the small gray detail; sw color sample; has: drawn for this overlay date; on, put: its switch; set: what a tap does, if more than put; v: where its slider starts;
// fill: how high it lies among the ones that cover the ground; subs: kinds inside it that can be left out; extra: more controls under the slider; i: the note behind the info button; more: kept behind "more tree layers"; x: closes an open card
const GROUPS=[['trees','Trees'],['areas','Areas'],['topo','Elevation & Old Maps'],['water','Water'],['lines','Lines and Labels']],isDec=()=>yr==='dec',two=(a,b)=>'<span class="dot" style="border-radius:4px;background:linear-gradient(90deg,'+a+' 50%,'+b+' 50%)"></span>',lineOn={tract:true,names:true};let readOn=true;
const DI={0:'Zoomed in, likely dead pines have a cross.  In Tracts 2 to 4, 82% (74–89) of them are right.',5:'Zoomed in, possible dead pines have a slash.  They are right about a third of the time.  Some are likely hardwoods in Fall color.',1:()=>FEWER,8:'Pines outside the tracts are not in any total.',7:'Pines outside the tracts are not in any total.',6:'This has not been checked tree by tree.',3:'Hardwood dots can mark parts of a crown.',2:'Bare dots can mark parts of a crown.',4:'These crowns are red but may not be pines.'};
const OV=[
 ...LAYERS.map(l=>({k:'d'+l.k,g:'trees',n:l.name,d:()=>fmt(count[l.k]),sw:()=>swatch(l),has:isDec,on:()=>on[l.k],put:v=>on[l.k]=v,set:v=>{on[l.k]=v;if(hwHid)hwHid=hwHid.filter(n=>n!==l.k)},v:l.fade||0,more:!l.on&&!l.fade,i:DI[l.k]})),
 {k:'surv',g:'trees',n:'pine survival',d:()=>isDec()?'Tracts 2 to 4':'Tract 3',sw:()=>svSw(0),extra:()=>isDec()?svPickStart():'',has:()=>isDec()||!!SV2.n[yr],on:()=>svOn,put:v=>svOn=v,set:v=>svSet(v),v:0,x:1,i:()=>(isDec()?'Each dot is a pine seen on an older photo, marked by what is at that spot in December 2026.':'Each dot is a Tract 3 pine seen in '+SV2.from+', marked by what was at that spot in '+svWhen()+'.  '+SVDEAD)+'  This hides the tree dots.  You can turn them back on.  '+SVMOST+'  '+SVNONE},
 {k:'read',g:'trees',n:'December 2026 dead pines',d:()=>'as read in '+RD[yr].when,sw:()=>swatch(BYK[0]),has:()=>!!RD[yr],on:()=>readOn,put:v=>readOn=v,v:0,x:1,subs:()=>RD[yr].cat.map(w=>({c:w,sw:swR(RD[yr].w[w]),n:RD[yr].w[w].name,d:fmt(rc(yr,-1)[w]),on:()=>!!RD[yr].on[w],put:v=>RD[yr].on[w]=v?1:0})),i:()=>'These are the December 2026 dead pines that were read on the '+RD[yr].when+' photo, colored by how they read.  It is not a count from that date.'+(RD[yr].no?'  Those with no usable photo were not read.':'')},
 {k:'pine',g:'trees',n:'pine dots',d:()=>fmt(dotSum(yr)),sw:()=>dotSw('p'),has:()=>!!DOTS[yr]&&DOTS[yr].pine.length>0,on:()=>dotOn.p,put:v=>dotOn.p=v,v:0,x:1,i:()=>'Pines are '+INSIDE.toLowerCase()+MORE(yr)+'  '+LOWER},
 {k:'back',g:'trees',n:()=>carBoth()?'pines seen before and after':carBack()?'carried-back pine rings':'live crown rings',d:()=>fmt(carSum())+(s<RZ?DV+'zoom in':''),sw:()=>carSw,has:()=>!!CAR[yr],on:()=>carOn,put:v=>carOn=v,v:0,x:1,i:()=>carNote()},
 {k:'hard',g:'trees',n:()=>DOTS[yr].seen?'hardwood dots':'hardwood rings',d:()=>fmt(DOTS[yr].hardwood[6]),sw:()=>dotSw('h'),has:()=>hasH(yr),on:()=>dotOn.h,put:v=>dotOn.h=v,v:0,x:1,i:()=>CLEAR+(DOTS[yr].seen?'':'  '+RINGS)},
 {k:'areas',g:'areas',n:'area colors',d:()=>YEARS[yr].name,sw:()=>two(AREAC[1].col,AREAC[2].col),has:()=>!!AREAS[yr],on:()=>areasOn,put:v=>areasOn=v,v:50,fill:3,x:1,subs:()=>AREAS[yr].c.map((c,j)=>({c,sw:areaSw(c),n:aName(yr,c),d:AREAS[yr].a[6][j].toFixed(1)+' acres',on:()=>aOn[c],put:v=>aOn[c]=v})),i:()=>'Tap an area on the map for its type and acres.'+(hNote()?'  '+hNote():'')},
 {k:'hw',g:'areas',n:'hardwood areas',d:()=>HWD.a[6][0].toFixed(1)+' acres likely',sw:()=>two(HWC[1].col,HWC[2].col),has:isDec,on:()=>hwOn,put:v=>hwOn=v,set:v=>hwSet(v),v:40,fill:4,x:1,i:'This hides the tree dots, which would cover the areas.  You can turn the dots back on.  Tap an area for its type and acres.'},
 {k:'den',g:'areas',n:'live pine dots per acre',d:()=>'66 ft squares',sw:()=>two(SHADES.den.cols[1],SHADES.den.cols[3]),has:isDec,on:()=>!!shade,put:v=>shade=v?'den':'',v:38,fill:3,i:()=>SHADES.den.note},
 {k:'can',g:'areas',n:'canopy height',d:()=>HDT[yr]?'from '+HDT[yr].w:HDS.map(h=>h.w).join(', '),sw:()=>canRamp(),has:()=>HDS.length>0,on:()=>canOn&&!!HDT[yr],put:v=>{canOn=v;if(v){canAgain();if(HDT[yr])canLoad(yr)}},set:v=>canSet(v),v:35,fill:3,x:1,i:()=>canNote()},
 {k:'hill',g:'topo',n:'hillshade',d:()=>'3 ft'+DV+DAY2,sw:()=>hillSw,has:()=>true,on:()=>topo.hill,put:v=>topo.hill=v,set:v=>topoSet('hill',v),v:10,i:()=>TOPO_WHEN+'  The ground may have changed since.'},
 {k:'cont',g:'topo',n:'contour lines',d:()=>contKey()+DV+DAY2,sw:contSw,extra:contPick,has:()=>true,on:()=>topo.cont,put:v=>topo.cont=v,set:v=>topoSet('cont',v),v:0,i:()=>'Lines are 2 ft apart, with a heavier labeled line every 10 ft.  Zoomed out, only the 10 ft lines show.  Heights are feet above sea level, from USGS laser data flown '+DAY+'.'},
 ...['m83','m58'].map(k=>({k,g:'topo',n:OLDMAP[k].n,d:()=>OLDMAP[k].d+DV+OLDMAP[k].w,sw:()=>oldSw,has:()=>true,on:()=>topo[k],put:v=>topo[k]=v,set:v=>topoSet(k,v),v:30,fill:k==='m58'?1:2,i:()=>OLDMAP[k].i0+'  '+COARSE})),
 {k:'chg',g:'topo',n:'Ground Changes Since 2017',d:()=>CHG.length+' places',sw:()=>chgSw,has:()=>CHG.length>0,on:()=>topo.chg,put:v=>topo.chg=v,set:v=>topoSet('chg',v),v:0,x:1,i:'Open ground only, because cameras can’t see the ground under trees.\u00a0 Changes under ~1.5 ft are left out, because they could be survey error.\u00a0 Photos from before and after show these places too.\u00a0 One more possible place, in Tract 6, was too unsure to show.'},
 {k:'flow',g:'water',n:'water flow',d:()=>'modeled'+DV+DAY2,sw:()=>flSw,has:()=>true,on:()=>wat.flow,put:v=>watSet('flow',v),set:v=>watSet('flow',v),v:0,x:1,i:()=>'Where rain would run off, with arrows pointing downstream.\u00a0 '+WMODEL+'\u00a0 '+WWHY+'\u00a0 '+WCULV},
 {k:'low',g:'water',n:'low spots',d:()=>'modeled'+DV+DAY2,sw:()=>lowSw,has:()=>true,on:()=>wat.low,put:v=>watSet('low',v),set:v=>watSet('low',v),v:0,x:1,i:()=>'Hollows at least 6 inches deep, outside the ponds and main creeks, where water would stand if it has no way out.\u00a0 '+WMODEL+'\u00a0 '+WCULV},
 {k:'pond',g:'water',n:'ponds by first photo',d:()=>'seen on photos',sw:()=>pdSw,has:()=>true,on:()=>wat.pond,put:v=>watSet('pond',v),set:v=>watSet('pond',v),v:0,x:1,i:'The year on each label is the first photo that clearly shows the pond.\u00a0 A second year is the last photo that shows it.\u00a0 Pick an older overlay date to see only the ponds that show by then.'},
 {k:'tract',g:'lines',n:'tract lines',sw:()=>'<span class="dot ln" style="border-top:3px solid #fff"></span>',has:()=>true,on:()=>lineOn.tract,put:v=>lineOn.tract=v,v:0,i:PARCEL_NOTE},
 {k:'names',g:'lines',n:'tract labels',sw:()=>'<span class="dot tx">T</span>',has:()=>true,on:()=>lineOn.names,put:v=>lineOn.names=v,v:0},
 {k:'clus',g:'lines',n:'cluster outlines and numbers',d:()=>String(D.spots.length),sw:()=>'<span class="dot" style="background:none;border:2px solid #d98f73;border-radius:4px"></span>',has:isDec,on:()=>clus,put:v=>clus=v,set:v=>{clus=v;if(!v){selSpot=-1;closeCard()}},v:0,i:'Tap an outline or number for details.  More numbers show as you zoom in.'}];
const BYO={};OV.forEach(o=>BYO[o.k]=o);const live=o=>o.has()&&!!o.on(),val=v=>typeof v==='function'?v():v||'';

// ---- translucency of each overlay, in percent: 0 is solid, 100 is invisible.  Only values the person set are kept, and only in this browser.  A set value stays even where it equals the start value, because that can change with the layers under it.
const TRK='farm-sliders',PAIR=55;let trs={};
try{const now=localStorage.getItem(TRK),v=JSON.parse(now||localStorage.getItem('farm-translucency')||'{}');
 // settings from before each tree layer and the tract labels had their own slider
 if(!now){if('dots'in v)for(const o of OV)if(/^d\d|^read$/.test(o.k))v[o.k]=v.dots;if('tract'in v)v.names=v.tract}
 for(const k in BYO)if(Number.isInteger(v[k])&&v[k]>=0&&v[k]<=100)trs[k]=v[k]}catch(e){}
// one that covers the ground starts lighter while another lies under it, so both can be seen
const trDef=k=>{const o=BYO[k];return o.fill&&OV.some(p=>p.fill&&p.fill<o.fill&&live(p))?Math.max(o.v,PAIR):o.v},trOf=k=>k in trs?trs[k]:trDef(k),AL=k=>1-trOf(k)/100;
const trSave=()=>{try{localStorage.setItem(TRK,JSON.stringify(trs))}catch(e){}},trTo=(k,v)=>{trs[k]=v};
// A solid layer is drawn straight on the map.  A translucent one is drawn whole on its own sheet first, so its outlines and fills fade together.
let printRatio=0,printUnit=1,printMask=null;
function maskCanvas(screen){
 if(!printRatio)return screen;
 // The canopy, shade and area passes never overlap, so share one temporary mask.
 if(!printMask)printMask=document.createElement('canvas');
 return printMask;
}
const renderRatio=()=>printRatio||window.devicePixelRatio||1;
let sheet=null;
function layer(k,fn){
 const a=AL(k);
 if(a<=0)return;
 if(a>=1)return fn();
 const main=g,q=renderRatio();
 sheet=sheet||document.createElement('canvas');
 if(sheet.width!==main.canvas.width||sheet.height!==main.canvas.height){
  sheet.width=0;sheet.height=main.canvas.height;sheet.width=main.canvas.width;
 }
 const pen=sheet.getContext('2d');
 if(!pen||pen.isContextLost?.()){
  if(printRatio)throw Error('Layer surface unavailable');
  sheet=null;return
 }
 pen.setTransform(1,0,0,1,0,0);pen.clearRect(0,0,sheet.width,sheet.height);
 pen.setTransform(q,0,0,q,0,0);pen.lineJoin='round';
 try{g=pen;fn()}finally{g=main}
 if(pen.isContextLost?.()){
  if(printRatio)throw Error('Layer surface lost');
  sheet=null;return
 }
 g.save();
 try{g.setTransform(1,0,0,1,0,0);g.globalAlpha=a;g.drawImage(sheet,0,0)}
 finally{g.restore()}
}

// ---- the list.  The same one is in the Layers tab and in the panel on the map.
let more=false,hid=null;const kinds=new Set(),notes=new Set();
const RESET='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5v5h5M4.6 10a8 8 0 1 1-.4 4"/></svg>',EYE='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
function ovRow(o){const n=val(o.n),K=o.subs&&kinds.has(o.k),N=o.i&&notes.has(o.k);
 return'<div class="ov" data-row="'+o.k+'"><div class="or"><label><input class="tg" type="checkbox" role="switch" data-ov="'+o.k+'">'+o.sw()+'<span class="nm">'+n+' <small></small></span></label>'+(o.i?'<button class="ib" data-i="'+o.k+'" aria-expanded="'+!!N+'" aria-label="about '+n+'"><b>i</b></button>':'')+'</div>'
 +(N?'<p class="nt">'+val(o.i)+'</p>':'')
 +'<div class="ts"><i class="so" title="solid"></i><input type="range" min="0" max="100" step="1" data-tr="'+o.k+'" aria-label="fade of '+n+'"><i class="st" title="see-through"></i><button class="tv" data-rs="'+o.k+'"><span></span>'+RESET+'</button></div>'+(o.extra?o.extra():'')
 +(o.subs?'<button class="kb" data-kb="'+o.k+'" aria-expanded="'+!!K+'">Choose Kinds</button>'+(K?'<div class="ks" role="group" aria-label="kinds of '+n+'">'+o.subs().map(q=>'<label><input type="checkbox" data-sub="'+o.k+':'+q.c+'">'+q.sw+'<span class="nm">'+q.n+' <small>'+q.d+'</small></span></label>').join('')+'</div>':''):'')+'</div>'}
function ovHtml(H){return GROUPS.map(([g,t])=>{const A=OV.filter(o=>o.g===g&&o.has()),a=A.filter(o=>!o.more),b=A.filter(o=>o.more),n=b.length;
 return'<section data-g="'+g+'"><'+H+'>'+t+'</'+H+'>'+(A.length?a.map(ovRow).join('')+(n?b.filter(o=>more||o.on()).map(ovRow).join('')+'<button class="kb mo" data-mo="1" aria-expanded="'+more+'">'+(more?'Fewer Tree Layers':'More Tree Layers')+'</button>':''):'<p class="mut">None for this overlay date.</p>')+(g==='trees'&&!isDec()?'<p class="mut">Live pines, clusters, hardwood areas and shading come with the December 2026 overlay.</p>':'')+'</section>'}).join('')+'<button class="btn" data-trr>Reset All Sliders</button>'}
// what the rows are made of.  They are built again only when this changes, so a switch or slider in use is never replaced.
const ovKey=()=>yr+'|'+more+'|'+[...kinds]+'|'+[...notes]+'|'+[dotOn.h,OV.filter(o=>o.more&&!more&&live(o)).map(o=>o.k)];
function ovSync(){const key=ovKey();document.querySelectorAll('.ovs').forEach(b=>{if(b.dataset.k===key)return;b.dataset.k=key;const a=document.activeElement,q=b.contains(a)&&['ov','tr','i','rs','kb','sub','mo','cc','cp'].find(d=>a.dataset[d]!=null),v=q&&a.dataset[q],t=b.scrollTop;b.innerHTML=ovHtml(b.dataset.h);b.scrollTop=t;const f=q&&b.querySelector('[data-'+q+'="'+v+'"]');if(f)f.focus({preventScroll:true})});
 document.querySelectorAll('.ov').forEach(r=>{const o=BYO[r.dataset.row],v=live(o);r.classList.toggle('lit',v);r.querySelector('[data-ov]').checked=v;const d=val(o.d),m=r.querySelector('small');if(m.dataset.t!==d){m.dataset.t=d;m.innerHTML=d}
  r.querySelector('.ts').hidden=!v;const cc=r.querySelector('.cc,.sg');if(cc)cc.hidden=!v;const kb=r.querySelector('.kb'),ks=r.querySelector('.ks');if(kb)kb.hidden=!v;if(ks){ks.hidden=!v;const S=o.subs();ks.querySelectorAll('input').forEach((e,i)=>e.checked=!!S[i].on())}trShow(r,o)});
 contShow();document.querySelectorAll('[data-sv]').forEach(e=>e.setAttribute('aria-pressed',(e.dataset.sv==='1')===svEarly));document.querySelectorAll('[data-trr]').forEach(e=>e.hidden=!Object.keys(trs).length);
 document.querySelectorAll('[data-po]').forEach(e=>{e.innerHTML=EYE+(hid?'Show Overlays':'Photo Only');e.classList.toggle('hot',!!hid)});
 document.querySelectorAll('[data-go]').forEach(e=>{const c=OV.filter(o=>o.g===e.dataset.go&&live(o)).length;e.classList.toggle('has',c>0);const name=GROUPS.find(g=>g[0]===e.dataset.go)[1],label=name+', '+c+' on';e.setAttribute('aria-label',label);$('layerSection').querySelector('option[value='+e.dataset.go+']').textContent=c?label:name})}
function trShow(r,o){const v=trOf(o.k),e=r.querySelector('[data-tr]'),b=r.querySelector('.tv'),own=o.k in trs,t=v===0?'solid':v===100?'invisible':v+'%';if(+e.value!==v)e.value=v;e.setAttribute('aria-valuetext',v&&v<100?v+'% see-through':t);b.firstChild.textContent=t;b.disabled=!own;b.setAttribute('aria-label',own?'reset '+val(o.n)+' to '+(trDef(o.k)?trDef(o.k)+'%':'solid'):t)}
const trRows=k=>document.querySelectorAll('.ov[data-row="'+k+'"]').forEach(r=>trShow(r,BYO[k]));
function trReset(k){delete trs[k];trSave();ovSync();draw()}
function ovSet(o,v){if(v)restoreOverlays();(o.set||o.put)(v);if(o.x)closeCard();refresh()}
// Photo Only turns every overlay off and remembers which were on.  The next tap brings those back.
function restoreOverlays(){if(!hid)return;const h=hid;hid=null;OV.forEach(o=>{if(h.has(o.k)){if(o.g==='topo')topoSet(o.k,true);else o.put(true)}});if(hwOn)hwLoad()}
function photoOnly(){if(hid)restoreOverlays();else{const a=OV.filter(o=>o.on()).map(o=>o.k);if(!a.length)return;hid=new Set(a);OV.forEach(o=>o.put(false));selSpot=-1;closeCard()}tip.style.display='none';refresh()}
const showOn=()=>{if(hid)photoOnly()};
// while a slider moves, the rest of the panel fades wherever it lies over the map
let held=null,tapAt=0,tapK='';const letGo=()=>{if(held){held.classList.remove('live');$('tp').classList.remove('drag');held=null}};
document.addEventListener('pointerdown',e=>{const k=e.target.dataset&&e.target.dataset.tr;if(!k){tapK='';return}const r=e.target.closest('.ov'),t=e.timeStamp;letGo();if(tapK===k&&t-tapAt<350){tapK='';e.preventDefault();setTimeout(()=>trReset(k));return}tapK=k;tapAt=t;if($('tp').contains(r)&&(!phone()||side()||document.body.classList.contains('full')))held=r});
for(const t of['pointerup','pointercancel','blur'])addEventListener(t,letGo);
document.addEventListener('input',e=>{const k=e.target.dataset&&e.target.dataset.tr;if(e.target.dataset&&e.target.dataset.cp)contSet(e.target.value);if(!k)return;if(held){held.classList.add('live');$('tp').classList.add('drag')}trTo(k,+e.target.value);trRows(k);document.querySelectorAll('[data-trr]').forEach(b=>b.hidden=!Object.keys(trs).length);draw()});
document.addEventListener('change',e=>{const d=e.target.dataset;if(!d)return;if(d.tr){letGo();trSave()}else if(d.ov)ovSet(BYO[d.ov],e.target.checked);else if(d.sub){const[k,c]=d.sub.split(':');BYO[k].subs().find(q=>q.c===+c).put(e.target.checked);closeCard();refresh()}});
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('button');if(!b)return;const d=b.dataset,flip=(S,k)=>{S.has(k)?S.delete(k):S.add(k);ovSync()};
 if('po'in d)photoOnly();else if(d.cc)contSet(d.cc);else if(d.sv)svStart(d.sv==='1');else if(d.i)flip(notes,d.i);else if(d.kb)flip(kinds,d.kb);else if(d.mo){more=!more;ovSync()}else if(d.rs){const s=b.closest('.ov').querySelector('[data-tr]');trReset(d.rs);s.focus({preventScroll:true})}
 else if('trr'in d){const s=b.closest('.ovs').querySelector('[data-ov]');trs={};trSave();ovSync();if(s)s.focus({preventScroll:true});draw()}
 else if(d.go)goLayer(d.go);else if('open'in d)tpSet(true)});
function navAt(g){
 document.querySelectorAll('[data-go]').forEach(e=>e.setAttribute('aria-current',e.dataset.go===g));
 $('layerSection').value=g
}
function goLayer(g){
 const L=$('tp').querySelector('.ovs'),q=L.querySelector('[data-g='+g+']');
 L.scrollTop+=q.getBoundingClientRect().top-L.getBoundingClientRect().top;
 navAt(g)
}

// ---- a coarse grid so only the trees in view are touched
const GS=50;let mxX=0,mxY=0;for(let i=0;i<n;i++){if(X[i]>mxX)mxX=X[i];if(Y[i]>mxY)mxY=Y[i]}
const GW=Math.floor(mxX/10/GS)+1,GH=Math.floor(mxY/10/GS)+1,grid=[];for(let k=0;k<11;k++)grid.push(new Array(GW*GH));
for(let i=0;i<n;i++){const c=Math.floor(Y[i]/10/GS)*GW+Math.floor(X[i]/10/GS),g=grid[K[i]];(g[c]||(g[c]=[])).push(i)}

// ---- hardwood areas, from the December 2026 map.  Each cell is 1 m: ten times (tract*4 + class).
const HWC=[0,{name:'likely hardwood',col:'#ff9417'},{name:'possible hardwood',col:'#fff06a'},{name:'can’t tell',col:'#cdb0ff'}];
let hwOn=false,HW=null,hwSel=null;
// ---- areas drawn on older photos.  Each date is a picture of 1 m cells, five times (tract*8 + class), fetched only when that date is picked.
const AREAC=[0,{name:'pine',col:'#25d3b0'},{name:'hardwood',col:'#ff9417'},{name:'mixed trees',col:'#7fb2ff',p:'stripe'},{name:'trees',col:'#7ddc6a'},{name:'cleared or open',col:'#ffe9b0'},{name:'water',col:'#2f62ff'},{name:'can’t tell',col:'#cdb0ff',p:'dots'}];
HWC[2].p='stripe';HWC[3].p='dots';
const AREAS=D.areas||{},aName=(id,c)=>((AREAS[id]||{}).n||{})[c]||AREAC[c].name,aOn=AREAC.map(()=>true),AIM={};
function areaTile(C,q){const z=Math.round(8*q),t=document.createElement('canvas');t.width=t.height=z;const h=t.getContext('2d');h.fillStyle=C.col;h.fillRect(0,0,z,z);h.fillStyle=h.strokeStyle='#000';
 if(C.p==='stripe'){h.lineWidth=z*.2;h.beginPath();for(const d of[-z,0,z]){h.moveTo(d-1,z+1);h.lineTo(d+z+1,-1)}h.stroke()}
 if(C.p==='dots'){h.beginPath();h.arc(z/2,z/2,z*.2,0,7);h.fill()}return t}
function areaImage(A,src,w,h,step,per,C,bad){const i=new Image();A.w=w;A.h=h;A.per=per;A.C=C;A.ready=false;i.onload=()=>{const t=document.createElement('canvas');t.width=w;t.height=h;const u=t.getContext('2d',{willReadFrequently:true});u.drawImage(i,0,0);const d=u.getImageData(0,0,w,h).data,v=new Uint8Array(w*h);for(let k=0;k<v.length;k++)v[k]=Math.round(d[k*4]/step);
  A.v=v;A.m=C.map((c,n)=>{if(!c)return 0;const e=document.createElement('canvas');e.width=w;e.height=h;const f=e.getContext('2d'),a=f.createImageData(w,h);let some=false;for(let k=0;k<v.length;k++)if(v[k]&&v[k]%per===n){a.data[k*4+3]=255;some=true}if(!some)return 0;f.putImageData(a,0,0);return e});A.s=document.createElement('canvas');A.ready=true;draw()};i.onerror=bad||null;i.src=src}
function hwLoad(){if(HW)return;HW={};areaImage(HW,'data:image/png;base64,'+HWD.d,HWD.w,HWD.h,10,4,HWC)}
function oldLoad(id){if(AIM[id])return;AIM[id]={};areaImage(AIM[id],'areas/'+id+'.png',2016,1880,5,8,AREAC,()=>{delete AIM[id];if(yr===id)say('The '+YEARS[id].name+' areas could not be loaded.  Check your connection and pick the date again.',7000)})}
// the areas on the map now, if any
const areaNow=()=>{const A=yr==='dec'?(hwOn?HW:null):AREAS[yr]&&areasOn?AIM[yr]:null;return A&&A.ready&&AL(yr==='dec'?'hw':'areas')>0?A:null};
function hwBlit(ctx,m,q,A){const[l,t,r,b]=landBox(0),x0=Math.max(0,Math.floor(l)),y0=Math.max(0,Math.floor(t)),x1=Math.min(A.w,Math.ceil(r)),y1=Math.min(A.h,Math.ceil(b));if(x1<=x0||y1<=y0)return false;ctx.save();spin(ctx,q);ctx.drawImage(m,x0,y0,x1-x0,y1-y0,sx(x0)*q,sy(y0)*q,(x1-x0)*s*q,(y1-y0)*s*q);ctx.restore();return true}
// Fills the whole canvas with the pattern in use.  The pattern keeps its place on the ground, so it moves and turns with the map.
function hatchFill(h,q,z){const[l,t,r,b]=screenBox();spin(h,q);h.translate(((ox*q)%z+z)%z-z,((oy*q)%z+z)%z-z);if(turn)h.fillRect(l*q,t*q,(r-l)*q+2*z,(b-t)*q+2*z);else h.fillRect(0,0,h.canvas.width+2*z,h.canvas.height+2*z)}
function areaPaint(q){const A=areaNow();if(!A)return;const S=maskCanvas(A.s);if(S.width!==g.canvas.width||S.height!==g.canvas.height){S.width=g.canvas.width;S.height=g.canvas.height}const h=S.getContext('2d');
 for(let c=1;c<A.C.length;c++){if(!A.m[c]||A!==HW&&!aOn[c])continue;h.setTransform(1,0,0,1,0,0);h.globalCompositeOperation='source-over';h.clearRect(0,0,S.width,S.height);if(!hwBlit(h,A.m[c],q,A))return;const t=areaTile(A.C[c],q),z=t.width;h.globalCompositeOperation='source-in';
  // A turned pattern is slow to fill with, and a plain area needs none.
  if(turn&&!A.C[c].p){h.fillStyle=A.C[c].col;h.fillRect(0,0,S.width,S.height)}else{h.fillStyle=h.createPattern(t,'repeat');hatchFill(h,q,z)}
  g.save();g.setTransform(1,0,0,1,0,0);g.globalAlpha=AL(A===HW?'hw':'areas');g.drawImage(S,0,0);g.restore()}
 if(hwSel){g.save();spin(g);g.imageSmoothingEnabled=false;g.drawImage(hwSel.c,sx(hwSel.x),sy(hwSel.y),hwSel.c.width*s,hwSel.c.height*s);g.restore()}}
const hwCell=(px,py)=>{const A=areaNow();if(!A)return-1;const x=Math.floor(landX(px,py)),y=Math.floor(landY(px,py));if(x<0||y<0||x>=A.w||y>=A.h)return-1;const v=A.v[y*A.w+x];return !v||A!==HW&&!aOn[v%A.per]?-1:y*A.w+x};
// a patch is every touching cell of one class inside one tract
function hwPatch(at){const A=areaNow(),w=A.w,h=A.h,v=A.v,c=v[at],seen=new Uint8Array(w*h),st=[at],cells=[];seen[at]=1;let x0=w,y0=h,x1=0,y1=0;while(st.length){const k=st.pop(),x=k%w,y=(k-x)/w;cells.push(k);if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;for(let b=-1;b<2;b++)for(let a=-1;a<2;a++){const X=x+a,Y=y+b;if(X<0||Y<0||X>=w||Y>=h)continue;const j=Y*w+X;if(!seen[j]&&v[j]===c){seen[j]=1;st.push(j)}}}
 const e=document.createElement('canvas');e.width=x1-x0+1;e.height=y1-y0+1;const f=e.getContext('2d'),a=f.createImageData(e.width,e.height);for(const k of cells){const x=k%w,y=(k-x)/w;if(x&&y&&x<w-1&&y<h-1&&seen[k-1]&&seen[k+1]&&seen[k-w]&&seen[k+w])continue;a.data.fill(255,((y-y0)*e.width+x-x0)*4,((y-y0)*e.width+x-x0)*4+4)}f.putImageData(a,0,0);
 return{c:e,x:x0,y:y0,cls:c%A.per,name:A===HW?HWC[c%A.per].name:aName(yr,c%A.per),t:(c-c%A.per)/A.per+1,ac:cells.length/4046.86,m2:cells.length}}
function hwCard(at,px,py){hwSel=hwPatch(at);sel=-1;const p=hwSel,ll=toLL(landX(px,py),landY(px,py));openCard('<h3>'+title(p.name)+' &middot; Tract '+p.t+(yr==='dec'?'':' <span class="mut">'+YEARS[yr].name+'</span>')+'</h3><p style="margin:0">'+FG(p.ac<.1?['this patch: ~'+fmt(Math.round(p.m2*10.7639/10)*10)+' sq ft','acres: '+(p.ac<.01?'under 0.01':p.ac.toFixed(2))]:['this patch: '+p.ac.toFixed(p.ac<10?2:1)+' acres'])+(yr!=='dec'?OLD[yr].sat?'Judged from coarse satellite pictures, not on the ground.  Edges can be off by 100 to 200 ft.'+(p.cls===3?'  Mixed trees here means hardwood, mixed woods or the edge of the pines.':''):'Judged from '+(OLD[yr].areas||'this one photo')+', not on the ground.':p.cls===3?'It may be pine or hardwood.':D.txt.patch[p.t]||'Judged from photos, not on the ground.')+'</p>'+posLine(ll[0],ll[1]),[landX(px,py),landY(px,py)]);draw()}
const hwSw=c=>'<span class="dot hw" style="background-image:url('+areaTile(HWC[c],2).toDataURL()+')"></span>';
const areaSw=c=>'<span class="dot hw" style="background-image:url('+areaTile(AREAC[c],2).toDataURL()+')"></span>';
const hwTable=()=>'<table><thead><tr><th>tract</th>'+[1,2,3].map(c=>'<th>'+hwSw(c)+'<br>'+HWC[c].name+', acres</th>').join('')+'</tr></thead><tbody>'+HWD.a.map((r,i)=>'<tr'+(i===6?' style="font-weight:600"':'')+'><td>'+(i===6?'all':i+1)+'</td>'+r.map(v=>'<td>'+v.toFixed(1)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
let hwHid=null;function dotsAway(v){if(v){hwHid=(hwHid||[]).concat(LAYERS.filter(l=>on[l.k]).map(l=>l.k));hwHid.forEach(k=>on[k]=false)}if(!v&&hwHid&&!hwOn&&!svOn){hwHid.forEach(k=>on[k]=true);hwHid=null}}
function hwSet(v){hwOn=v;dotsAway(v);if(v)hwLoad();else{hwSel=null;closeCard()}layPane();legend();draw()}
// ---- canopy height in ranges.  Each date is its own overlay date with no photo, so the heights draw over whichever photo is picked.  One picture per date, in heights/, fetched only when that date is picked.
// A pixel is 25 x its range number, 0 to 8, because a browser hands back the color of a palette entry and not its number.  0 is no height for that date, which is not the same as open ground.
const CAN=D.canopy,HED=CAN?CAN.e:[],HCOL=CAN?CAN.c:[],HDS=CAN?Object.keys(CAN.d).map(id=>({id,...CAN.d[id]})):[],HDT={};HDS.forEach(h=>HDT[h.id]=h);
const HN=2016*1880,HR=11.35;                      // a tenth of an acre is a circle of this radius, in meters
const RGB=HCOL.map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)));
const hLab=(n,d)=>!n?'no height':n===1?'under '+HED[0]+' ft':n===8?'over '+HED[6]+' ft':HED[n-2]+(d?'–':' to ')+HED[n-1]+' ft';
let canOn=false,canSel=null;const CANF={};
function hatchTile(q){const z=Math.max(4,Math.round(6*q)),t=document.createElement('canvas');t.width=t.height=z;const h=t.getContext('2d');h.strokeStyle='#8c8c8c';h.lineWidth=Math.max(1,z/4);h.beginPath();for(const d of[-z,0,z]){h.moveTo(d-1,z+1);h.lineTo(d+z+1,-1)}h.stroke();return t}
const canSw=n=>'<span class="dot" style="background:'+HCOL[n]+';box-shadow:0 0 0 1px #0006"></span>',noSw=()=>'<span class="dot hw" style="background-image:url('+hatchTile(2).toDataURL()+')"></span>';
const canRamp=()=>'<span class="dot hw" style="background-size:100% 100%;background-image:linear-gradient(90deg,'+HCOL.slice(1).join(',')+')"></span>';
const canNote=()=>HDT[yr]?HDT[yr].a+'  Heights are in ranges, not single feet.  Tap the map for the range at a spot.  No growth or change figure is given between dates.':'Tree heights in ranges, drawn over any photo.  Turn it on, then pick one of its dates as the overlay date: '+HDS.map(h=>h.w).join(', ')+'.  '+HDS.map(h=>h.w+': '+h.a).join('  ');
// the picture is read once into range numbers, then into one sheet of the colors and one of the ground with no height.  A picture of another size, or with a pixel that is not a range number, is refused.
function canRead(i){const w=i.naturalWidth,h=i.naturalHeight;if(w!==2016||h!==1880)throw 0;const c=document.createElement('canvas');c.width=w;c.height=h;const u=c.getContext('2d',{willReadFrequently:true});u.drawImage(i,0,0);const d=u.getImageData(0,0,w,h).data,v=new Uint8Array(w*h),a=u.createImageData(w,h);let zero=false;
 for(let k=0,p=0;k<v.length;k++,p+=4){const r=d[p],n=Math.round(r/25);if(d[p+1]!==r||d[p+2]!==r||n>8||Math.abs(r-25*n)>3)throw 0;v[k]=n;if(!n){zero=true;continue}const C=RGB[n];a.data[p]=C[0];a.data[p+1]=C[1];a.data[p+2]=C[2];a.data[p+3]=255}
 u.putImageData(a,0,0);const z=document.createElement('canvas');z.width=w;z.height=h;const f=z.getContext('2d');if(zero){const b=f.createImageData(w,h);for(let k=0,p=0;k<v.length;k++,p+=4)if(!v[k])b.data[p]=b.data[p+1]=b.data[p+2]=b.data[p+3]=255;f.putImageData(b,0,0)}return{v,c,z,w,h,ready:1}}
function canBad(id){if(yr===id)say('The canopy heights for '+HDT[id].w+' could not be loaded.  Check your connection and pick the date again.',7000)}
// a picture is asked for once per visit.  A failed one is marked, not kept as read, and is asked for again when its date is picked again or the layer is turned on again.
const canAt=id=>!CANF[id]?0:CANF[id].ready?2:CANF[id].bad?3:1,canAgain=()=>{for(const k in CANF)if(CANF[k].bad)delete CANF[k]};
function canLoad(id){if(!canOn||!HDT[id])return;const F=CANF[id];if(F){if(F.ready){delete CANF[id];CANF[id]=F}return}CANF[id]={};const i=new Image(),bad=()=>{CANF[id]={bad:1};if(yr===id){refresh();canBad(id)}else legend()};i.onload=()=>{let r=null;try{r=canRead(i)}catch(e){r=null}if(!r){bad();return}Object.assign(CANF[id],r);CANF[id].s=document.createElement('canvas');canKeep(id);refresh(id===yr)};i.onerror=bad;i.src='heights/'+id+'.png'}
// after a picture is read: that date, the date on screen and any still loading stay, and of the other dates read, the last one only.  A date asked for again moves to the front, so the order is the order of use.
function canKeep(id){const read=Object.keys(CANF).filter(k=>CANF[k].ready&&k!==id&&k!==yr);for(const k of read.slice(0,Math.max(0,read.length-1)))delete CANF[k]}
const canLive=()=>canOn&&!!HDT[yr]&&!!CANF[yr]&&!!CANF[yr].ready;
// nothing outside the tracts is colored
function tractCut(h,q){h.setTransform(1,0,0,1,0,0);h.fillStyle='#000';h.globalCompositeOperation='destination-in';h.setTransform(q,0,0,q,0,0);h.beginPath();for(const p of D.tracts)for(const r of p.r)trace(h,r);h.fill();h.setTransform(1,0,0,1,0,0);h.globalCompositeOperation='source-over'}
function canPaint(q){if(!canLive())return;const F=CANF[yr],S=maskCanvas(F.s);if(S.width!==g.canvas.width||S.height!==g.canvas.height){S.width=g.canvas.width;S.height=g.canvas.height}const h=S.getContext('2d'),t=hatchTile(q),z=t.width;
 layer('can',()=>{for(const[m,hatch]of[[F.c,0],[F.z,1]]){h.setTransform(1,0,0,1,0,0);h.imageSmoothingEnabled=false;h.clearRect(0,0,S.width,S.height);if(!hwBlit(h,m,q,F))continue;
  if(hatch){h.globalCompositeOperation='source-in';h.fillStyle=h.createPattern(t,'repeat');hatchFill(h,q,z);h.setTransform(1,0,0,1,0,0);h.globalCompositeOperation='source-over'}
  tractCut(h,q);
  g.save();g.setTransform(1,0,0,1,0,0);g.drawImage(S,0,0);g.restore()}});
 if(canSel){g.beginPath();g.arc(mapX(canSel.x,canSel.y),mapY(canSel.x,canSel.y),Math.max(8,HR*s),0,7);g.strokeStyle='#000';g.lineWidth=5;g.stroke();g.strokeStyle='#fff';g.lineWidth=3;g.stroke()}}
function tractAt(x,y){for(let i=0;i<D.tracts.length;i++){let inn=false;for(const r of D.tracts[i].r)for(let a=0,b=r.length-1;a<r.length;b=a++){if(r[a][1]>y!==r[b][1]>y&&x<(r[b][0]-r[a][0])*(y-r[a][1])/(r[b][1]-r[a][1])+r[a][0])inn=!inn}if(inn)return i}return-1}
// a spot is the tract times the cell, so one number carries both
function canCell(px,py){if(!canLive()||AL('can')<=0)return-1;const x=Math.floor(landX(px,py)),y=Math.floor(landY(px,py));if(x<0||y<0||x>=2016||y>=1880)return-1;const t=tractAt(x+.5,y+.5);return t<0?-1:y*2016+x+t*HN}
function canNear(F,x,y){const R=new Array(9).fill(0);let all=0;for(let b=Math.max(0,y-12);b<=Math.min(1879,y+12);b++)for(let a=Math.max(0,x-12);a<=Math.min(2015,x+12);a++){const dx=a-x,dy=b-y;if(dx*dx+dy*dy>HR*HR)continue;R[F.v[b*2016+a]]++;all++}let best=0;for(let n=1;n<9;n++)if(R[n]>R[best])best=n;return[best,all?R[best]/all:0]}
function canCard(cc,px,py){const F=CANF[yr],t=Math.floor(cc/HN),at=cc%HN,x=at%2016,y=(at-x)/2016,h=HDT[yr],c=F.v[at],r=canNear(F,x,y),ll=toLL(x+.5,y+.5);sel=-1;hwSel=null;
 openCard('<h3>Canopy Height &middot; Tract '+(t+1)+' <span class="mut">'+h.w+'</span></h3><p style="margin:0">'+FG([c?'height: '+hLab(c,1):'tested height: none at this spot','most common within 37 ft: '+hLab(r[0])+', '+Math.round(r[1]*100)+'% of that ground'])+'</p><p style="margin:0">'+h.a+'  '+(h.t[t+1]&&h.t[t+1][1]<1?'Part of this tract has no tested height.  ':'')+'Heights are in ranges, not single feet.</p>'+posLine(ll[0],ll[1]),[x+.5,y+.5]);canSel={x:x+.5,y:y+.5,at:cc};draw()}
const hFt=v=>Math.round(v)+' ft';
function hTop(T){let j=0;T[5].forEach((a,i)=>{if(a>T[5][j])j=i});return hLab(j+1)+' ('+T[5][j].toFixed(1)+' acres)'}
function hAcre(n,ids){let a=0;for(const id of ids)for(const k in HDT[id].t){const T=HDT[id].t[k];a+=n?T[5][n-1]:T[1]<1?T[0]*(1-T[1]):0}return a}
const canMid=(h,k)=>h.t[k][4]==null?'shown by range below':hFt(h.t[k][4]);
// the tracts whose acres are in the key
const canFor=h=>{const k=Object.keys(h.t).map(Number).sort();return k.length===6?'all six tracts':k.length===1?'Tract '+k[0]:'Tracts '+k.slice(0,-1).join(', ')+' and '+k[k.length-1]};
function canKey(){const h=HDT[yr];return'<b>Canopy Height, '+h.w+'</b>'+[0,1,2,3,4,5,6,7,8].filter(n=>n?hAcre(n,[yr])>0:hAcre(0,[yr])>=.05).map(n=>'<div class="lg">'+(n?canSw(n):noSw())+FN(hLab(n),hAcre(n,[yr]).toFixed(1)+' acres')+'</div>').join('')+'<div class="hn">'+h.a+'  '+'Acres are for '+canFor(h)+'.  '+(hAcre(0,[yr])>=.05?'Striped ground has no tested height.  ':'')+'Heights are in ranges.  Tap the map for the range at a spot.</div>'}
function canTable(){const h=HDT[yr],ks=Object.keys(h.t).sort(),sum=f=>ks.reduce((a,n)=>a+f(h.t[n]),0),all=hAcre(0,[yr]);let j=0;for(let n=1;n<9;n++)if(hAcre(n,[yr])>hAcre(j,[yr]))j=n;
 return'<table><thead><tr><th>tract</th><th>acres</th><th>measured</th><th>median where trees stand over 15 ft</th><th>tallest 5% reach</th></tr></thead><tbody>'+ks.map(n=>{const T=h.t[n];return'<tr><td>'+n+'</td><td>'+T[0].toFixed(1)+'</td><td>'+Math.round(T[1]*100)+'%</td><td>'+canMid(h,n)+'</td><td>'+hFt(T[3])+'</td></tr>'}).join('')+'<tr style="font-weight:600"><td>all</td><td>'+sum(T=>T[0]).toFixed(1)+'</td><td>'+Math.round(sum(T=>T[0]*T[1])/sum(T=>T[0])*100)+'%</td><td></td><td></td></tr></tbody></table>'
 +'<p class="mut" style="margin-top:8px">'+ks.map(n=>h.t[n][6]).filter(Boolean).join('  ')+(ks.some(n=>h.t[n][6])?'  ':'')+'Measured is the share of the tract with a tested height.  The tallest 5% reach is the height that 95% of the measured ground stays below.  We count whole square meters for canopy height, so the acreage can differ slightly from the tract boundary.'+(h.n?'  '+h.n:ks.length<6?'  Tracts '+[1,2,3,4,5,6].filter(n=>!h.t[n]).join(', ')+' have no tested height for this date.':'')+'  Most acres over all: '+hLab(j)+'.  No growth or change figure is given between dates.</p>'
 +'<h3>Acres by Range</h3><table class="ar"><thead><tr><th>range</th>'+ks.map(n=>'<th>'+n+'</th>').join('')+'<th>all</th></tr></thead><tbody>'+[0,1,2,3,4,5,6,7,8].filter(c=>c||hAcre(0,[yr])>=.05).map(c=>'<tr><td><span class="an">'+(c?canSw(c):noSw())+hLab(c)+'</span></td>'+ks.map(n=>{const T=h.t[n];return'<td>'+(c?T[5][c-1]:T[1]<1?T[0]*(1-T[1]):0).toFixed(1)+'</td>'}).join('')+'<td>'+hAcre(c,[yr]).toFixed(1)+'</td></tr>').join('')+'</tbody></table>'}
function canSum(){const h=HDT[yr],ks=Object.keys(h.t).sort();return'<p class="mut">Tracts with tested heights, '+h.w+'</p><h2>Canopy Height</h2><h3>Median Where Trees Stand Over 15 ft</h3>'+FG(ks.map(n=>'Tract '+n+': '+canMid(h,n)))+(hAcre(0,[yr])>=.05?'<p>'+FG(['ground with no tested height: '+hAcre(0,[yr]).toFixed(1)+' acres'])+'</p>':'')+'<p>'+h.a+'  Heights are in ranges, not single feet.  No growth or change figure is given between dates.</p><button class="btn" id="b-can">'+(canOn?'Hide Canopy Heights':'Show Canopy Heights on the Map')+'</button>'+canTable()}
// turning it on over a date of its own picks the first height date as the overlay date
function canSet(v){canOn=v;if(v){canAgain();if(!HDT[yr]&&HDS.length)ov=HDS[0].id}}
function canPick(id){if(!HDT[id])return;canOn=true;canAgain()}

// ---- single trees on older photos.  Each date's dots are one file, fetched only when that date is picked.  Positions are tenths of a meter.
const DOTS=D.singles||{},DOTF={},dotOn={p:true,h:true},DC={p:'#ffe600',h:'#8a2be2'};let selDot=null,areasOn=true;
const dotSum=id=>DOTS[id].pine.reduce((a,p)=>a+p[1],0),hasH=id=>!!DOTS[id]&&!!DOTS[id].hardwood,dotAny=()=>!!DOTS[yr]&&(dotOn.h&&hasH(yr)||dotOn.p&&DOTS[yr].pine.length>0);
// a date that shows one tract only has a likely total, the day it was flown and no areas
const onlyT=id=>{const A=DOTS[id];return A&&A.est?A:null},GAPS='The total is higher than the dots because 3% of the planted ground has no photo.';
// likely totals by tract, on a date where they were counted apart from the dots
const totOf=(id,t)=>((DOTS[id]||{}).tot||[]).find(p=>p[0]===t),onlyTot=id=>{const A=DOTS[id];return A&&A.tot&&!A.pine.length?A:null},TOT4='Tract 4 has a total only, because its crowns touch.',SEP='Small pines in green weeds make this date a little less certain than December 2019.';
function dotLoad(id){if(DOTF[id]||!DOTS[id]||!dotAny())return;const F=DOTF[id]={};fetch('dots/'+id+'.json').then(r=>{if(!r.ok)throw 0;return r.json()}).then(j=>{const g=F.g=[];F.p=[];for(const t in j.pine){const a=j.pine[t];for(let i=0;i<a.length;i+=2){const x=a[i]/10,y=a[i+1]/10,c=Math.floor(y/GS)*64+Math.floor(x/GS);(g[c]||(g[c]=[])).push(F.p.length);F.p.push([x,y,+t])}}
  F.h=[];for(let i=0;i<j.hardwood.length;i+=3)F.h.push([j.hardwood[i]/10,j.hardwood[i+1]/10,j.hardwood[i+2]]);F.o=j.outlines;F.ready=true;draw()}).catch(()=>{delete DOTF[id];if(yr===id)say('The '+YEARS[id].name+' tree dots could not be loaded.  Check your connection and pick the date again.',7000)})}
const dotNow=()=>DOTF[yr]&&DOTF[yr].ready?DOTF[yr]:null;
function dotEach(F,x0,y0,x1,y1,fn){for(let b=Math.max(0,Math.floor(y0/GS));b<=Math.floor(y1/GS);b++)for(let a=Math.max(0,Math.floor(x0/GS));a<=Math.min(63,Math.floor(x1/GS));a++){if(turn&&!cellSeen(a,b))continue;const c=F.g[b*64+a];if(c)for(const i of c)fn(F.p[i])}}
const dotR=()=>[Math.max(.7,Math.min(5,s*.62)),Math.max(3,Math.min(9,s*1.5))];
function dotPaint(){const F=dotNow();if(!F)return;const[r,R2]=dotR();
 if(dotOn.p&&F.p.length)layer('pine',()=>{for(const o of F.o){ring(o);g.lineWidth=4.5;g.strokeStyle='#000b';g.stroke();g.setLineDash([9,6]);g.lineWidth=2.2;g.strokeStyle=DC.p;g.stroke();g.setLineDash([])}
  const e=r+(r<1.6?.5:1);g.beginPath();g.fillStyle='#000b';const V=landBox(2),sq=r<2.2;
  if(sq){if(r>1.3)dotEach(F,...V,p=>g.fillRect(mapX(p[0],p[1])-e,mapY(p[0],p[1])-e,e*2,e*2));g.fillStyle=DC.p;g.globalAlpha=Math.max(.42,Math.min(1,s*.95));dotEach(F,...V,p=>g.fillRect(mapX(p[0],p[1])-r,mapY(p[0],p[1])-r,r*2,r*2));g.globalAlpha=1}
  else{const q=renderRatio(),z=Math.ceil(e)+1,t=document.createElement('canvas');t.width=t.height=2*z*q;const h=t.getContext('2d');h.scale(q,q);for(const[c,w]of[['#000c',e],[DC.p,r]]){h.beginPath();h.arc(z,z,w,0,7);h.fillStyle=c;h.fill()}dotEach(F,...V,p=>g.drawImage(t,mapX(p[0],p[1])-z,mapY(p[0],p[1])-z,2*z,2*z))}});
 if(dotOn.h)layer('hard',()=>{const seen=DOTS[yr].seen;g.beginPath();for(const p of F.h){const x=mapX(p[0],p[1]),y=mapY(p[0],p[1]);if(x<-12||y<-12||x>W+12||y>Hh+12)continue;g.moveTo(x+R2,y);g.arc(x,y,R2,0,7)}
  if(seen){g.lineWidth=3.4;g.strokeStyle='#fff';g.stroke();g.fillStyle=DC.h;g.fill()}else{g.lineWidth=R2<4?3.6:5;g.strokeStyle='#fff';g.stroke();g.lineWidth=R2<4?1.8:2.4;g.strokeStyle=DC.h;g.stroke()}});
 if(selDot&&selDot[3]!=='c'){g.beginPath();g.arc(mapX(selDot[0],selDot[1]),mapY(selDot[0],selDot[1]),(selDot[3]==='p'?r+5:R2+8),0,7);g.strokeStyle='#000';g.lineWidth=5;g.stroke();g.strokeStyle='#fff';g.lineWidth=3;g.stroke()}}
// a dot is picked only when it is big enough to aim at; inside an area the tap must be on the dot
function dotPick(px,py,t){if(svNow())return svPick(px,py,t);const F=dotNow(),C=carNow();if(!F&&!C||s<2)return null;const x=landX(px,py),y=landY(px,py),[r,R2]=dotR(),pad=hwCell(px,py)>=0?0:t?8:4;let b=null,bd=1e9;const see=(p,k,m)=>{const d=Math.hypot(p[0]-x,p[1]-y)*s;if(d<=m&&d/m<bd){bd=d/m;b=[p[0],p[1],p[2],k]}};
 if(C&&AL('back')>0)gridEach(C.g,x-20/s,y-20/s,x+20/s,y+20/s,p=>see(p,'c',carR()+(t?5:2)+pad));if(!F)return b;
 if(dotOn.h&&AL('hard')>0)for(const p of F.h)see(p,'h',R2+(t?5:2)+pad);if(dotOn.p&&AL('pine')>0)dotEach(F,x-20/s,y-20/s,x+20/s,y+20/s,p=>see(p,'p',r+(t?5:2)+pad));return b}
const RINGS='A violet ring is the same tree seen on a Winter photo.  Trees lean differently on each photo, so it can sit ~25 feet off.',CLEAR='Only the clearest hardwoods are marked, not all of them.',LOWER='Growing crowns hide smaller trees, so a lower count later doesn’t mean trees died.',INSIDE='Counted only inside the outline.',MORE=y=>onlyT(y)?'  The other tracts are not on this date.':y==='p2020'?'  In Tract 3, older trees that weren’t cut in 2016 aren’t counted.  '+SEP+'  '+TOT4:y==='p2018a'?'  Tract 4 is the least certain.':['jan','p2024'].includes(y)?'  In Tract 3, older trees that weren’t cut in 2016 aren’t counted.':'';
function dotCard(d){if(d[3]==='v')return svCard(d);if(d[3]==='c')return carCard(d);const p=d[3]==='p',ll=toLL(d[0],d[1]),A=onlyT(yr);sel=-1;hwSel=null;openCard('<h3>'+(A||p&&DOTS[yr].day?'Live Pine':p?'Pine':'Hardwood')+' &middot; Tract '+d[2]+' <span class="mut">'+YEARS[yr].name+'</span></h3><p style="margin:0">'+(A||p&&DOTS[yr].day?'Seen '+DOTS[yr].day+'.  Read from photos, not checked on the ground.':(p?'Marked as one tree on this photo.'+(yr==='p2018a'&&d[2]===4?'  Tract 4 is the least certain.':''):DOTS[yr].seen?'Its bare crown shows on this photo.  Some marks are part of a bigger crown, or a few crowns together.':RINGS)+'  This is from photos, not a ground check.')+'</p>'+posLine(ll[0],ll[1]),[d[0],d[1]]);selDot=d;draw()}
const dotSw=(k,c)=>'<span class="dot" style="'+(k==='h'&&!DOTS[yr].seen?'background:none;border:3px solid '+DC.h:'background:'+DC[k]+';border:1.5px solid '+(k==='h'?'#fff':'#000')+(k==='h'?';box-shadow:0 0 0 1px #0008':''))+'"></span>';
const hNote=()=>AREAS[yr]&&AREAS[yr].h?AREAS[yr].h.replace('{rings}',dotOn.h?'  Violet rings mark ones seen on Winter photos.':''):'';
function dotKey(){const A=DOTS[yr],C=carLive();if(!C&&!(A&&dotAny()))return'';const P=A&&A.pine.length&&dotOn.p,H=hasH(yr)&&dotOn.h,E=P&&onlyT(yr),n=[P?INSIDE+(A.tot?'  '+SEP:MORE(yr))+(E?'  '+GAPS:''):'',C?(s<RZ?'Zoom in to see the rings.  ':'')+(carRow()?'In Tract 3 only the planted rows show on this photo, not single seedlings.  ':'')+(carBoth()?'These pines were seen on other dates, not counted on this photo.'+carCrown():carBack()?CARL:CARX)+'  Read from photos, not checked on the ground.':'',H?CLEAR:''].filter(Boolean).join('  ');
 return'<div class="dk"><b>'+(yr==='jan'?'Trees Seen in January 2022':'Single Trees')+'</b><div class="dr">'+(P?'<span>'+dotSw('p')+FN('pine',fmt(dotSum(yr)))+'</span>':'')+(E?'<span>Tract '+E.pine[0][0]+' in all: <b>'+est(E.est)+'</b></span>':'')+(P&&A.tot?A.tot.map(p=>'<span>Tract '+p[0]+' in all: <b>'+est(p.slice(1))+'</b></span>').join(''):'')+(C?'<span>'+carSw+FN(carName(),fmt(carSum()))+'</span>':'')+(H?'<span>'+dotSw('h')+FN('hardwood',fmt(A.hardwood[6]))+'</span>':'')+'</div><div class="hn">'+n+'</div></div>'}
function dotText(){const A=DOTS[yr];if(!A)return carText();return'<h2>'+(yr==='jan'?'Trees Seen in January 2022':'Single Trees')+'</h2>'+FG([A.pine.length&&'pine: '+fmt(dotSum(yr)),hasH(yr)&&'hardwood: '+fmt(A.hardwood[6])])+(A.tot?'<h3>Live Pines in All</h3>'+FG(A.tot.map(p=>'Tract '+p[0]+': '+est(p.slice(1))))+'<p>'+A.without+'</p>':'')
 +(A.pine.length?'<table class="dt"><thead><tr><th>tract</th><th>pines</th><th>acres counted</th><th>clear trees found</th><th>dots on a real tree</th></tr></thead><tbody>'+A.pine.map(p=>'<tr><td>'+p[0]+'</td><td>'+fmt(p[1])+'</td><td>'+p[2].toFixed(1)+'</td><td>'+p[3]+'</td><td>'+p[4]+'</td></tr>').join('')+'</tbody></table><p style="margin-top:10px">Pines are '+INSIDE.toLowerCase()+MORE(yr)+'  The last two columns come from test squares the counters never saw, where other AI readers marked trees by eye.  '+A.note+'</p><p>'+LOWER+'</p>':'')
 +(!hasH(yr)?'':'<p>'+CLEAR+'  '+(A.seen?'Each was bare on at least two Winter photos.':RINGS)+'  An outside AI reader checked 48 random trees from an earlier, slightly longer list:'+FG(['hardwood: 45 of 48','one separate crown: 34 of 48'])+(yr==='jan'?'Nothing was checked on the ground.':'')+'</p>')+carText()}

// ---- pines known from another photo.  'back': not seen on this one, but seen on a later one, so it was already standing.  'both': seen on an earlier and a later one, and not looked for on this one.  'live': seen in January 2018, and a live crown covers the spot here.
// Always open rings, never in the count of seen pines.  Each date is one file in carried/, and the page data lists the dates, so a new date needs only its file.  Closer than RZ pixels per meter they would cover each other and the photo.
const CAR=D.car||{},CARF={},CARC='#5fe8ff',RZ=2.5,CARW={2:'January 2018',3:'January 2022',4:'January 2018'};let carOn=true,carNear=null;
const carIs=k=>!!CAR[yr]&&CAR[yr].k===k,carBack=()=>carIs('back'),carBoth=()=>carIs('both'),andList=a=>a.join(', ').replace(/, (?=[^,]*$)/,' and '),carSum=()=>CAR[yr].n.reduce((a,p)=>a+p[1],0),carLive=()=>carOn&&!!CAR[yr],carName=()=>carBoth()?'seen before and after':carBack()?'carried back':'live crown',carHead=()=>carBoth()?'Seen Before and After':carBack()?'Carried-Back Pine':'Live Crown',CARL='Carried-back rings cover only trees that lived to be seen later, so they are not a count of what stood then.',CARX='Each ring is a pine seen in January 2018 whose spot has a live crown on this photo.  It can be a neighbor’s crown.';
// A 'both' date's file says which photos its pines were seen on, by tract: t tracts, b before, a after, c only a live crown was seen after.
const carSeen=()=>CAR[yr].s.map(q=>'Tract '+andList(q.t)+' pines '+(q===CAR[yr].s[0]?'were seen ':'')+'in '+q.b+' and '+q.a).join(', and ')+'.',carCrown=()=>CAR[yr].s.filter(q=>q.c).map(q=>'  In Tract'+(q.t.length>1?'s ':' ')+andList(q.t)+' seen after means a live crown at that spot in '+q.a+', which can be a neighbor’s.').join('');
const carRow=()=>yr==='p2018a'||yr==='p2018b',carNote=()=>!CAR[yr]?'':carBoth()?'Each ring is a pine seen before and after '+YEARS[yr].name+'.  It is not a tree counted on this photo.  '+carSeen()+carCrown():carRow()?'These pines were not seen on this photo.  They are carried back from January 2022 and were planted in 2017.  Only the planted rows show on it, not single seedlings, so a ring can sit a few feet off.  '+CARL:carBack()?'These pines were not seen on this photo.  They were seen in '+CARW[CAR[yr].n[0][0]]+', so they were already standing.  '+CARL:CARX;
function carLoad(id){if(!carOn||CARF[id]||!CAR[id])return;const F=CARF[id]={};fetch('carried/'+id+'.json').then(r=>{if(!r.ok)throw 0;return r.json()}).then(j=>{if(!j||!j.pine||typeof j.pine!=='object')throw 0;F.g=[];for(const t in j.pine){const a=j.pine[t];if(!Array.isArray(a)||a.length%2||a.some(v=>!Number.isFinite(v)))throw 0;for(let i=0;i<a.length;i+=2){const x=a[i]/10,y=a[i+1]/10,k=Math.floor(y/GS)*64+Math.floor(x/GS);(F.g[k]||(F.g[k]=[])).push([x,y,+t])}}F.ready=true;draw()}).catch(()=>{delete CARF[id];if(yr===id)say('The '+YEARS[id].name+' pine rings could not be loaded.  Check your connection and pick the date again.',7000)})}
const carNow=()=>carLive()&&s>=RZ&&CARF[yr]&&CARF[yr].ready?CARF[yr]:null,carR=()=>Math.max(2.6,Math.min(7,s*.85));
function carDot(h,x,r){const w=r<4?1.4:2.2;h.beginPath();h.arc(x,x,r+w/2+.5,0,7);h.lineWidth=1.4;h.strokeStyle='#000c';h.stroke();h.beginPath();h.arc(x,x,r,0,7);h.lineWidth=w;h.strokeStyle=CARC;h.stroke()}
let carS={};function carStamp(r,z,q){const k=r+' '+q;if(carS.k!==k){const t=document.createElement('canvas');t.width=t.height=2*z*q;const h=t.getContext('2d');h.scale(q,q);carDot(h,z,r);carS={k,t}}return carS.t}
function carPaint(){if(carLive()&&carNear!==s>=RZ){carNear=s>=RZ;legend()}const F=carNow();if(!F)return;const r=carR(),z=Math.ceil(r)+3,t=carStamp(r,z,renderRatio()),m=z/s;layer('back',()=>gridEach(F.g,...landBox(m),p=>g.drawImage(t,mapX(p[0],p[1])-z,mapY(p[0],p[1])-z,2*z,2*z)));
 if(selDot&&selDot[3]==='c'){g.beginPath();g.arc(mapX(selDot[0],selDot[1]),mapY(selDot[0],selDot[1]),r+6,0,7);g.strokeStyle='#000';g.lineWidth=5;g.stroke();g.strokeStyle='#fff';g.lineWidth=3;g.stroke()}}
const carSw='<span class="dot" style="background:none;border:3px solid '+CARC+';box-shadow:0 0 0 1px #000b"></span>';
function carCard(d){const ll=toLL(d[0],d[1]);sel=-1;hwSel=null;openCard('<h3>'+carHead()+' &middot; Tract '+d[2]+' <span class="mut">'+YEARS[yr].name+'</span></h3><p style="margin:0">'+(carBoth()?(q=>'Seen in '+q.b+(q.c?'.  In '+q.a+' a live crown covered the spot.  It can be a neighbor’s crown.':' and '+q.a+'.'))(CAR[yr].s.find(q=>q.t.includes(d[2])))+'  It was not counted on this photo.':carRow()?'Carried back from January 2022, not seen on this photo.  Planted in 2017.  The ring can sit a few feet off.':carBack()?'Carried back, not seen on this photo.  Seen in '+CARW[d[2]]+(d[2]===3?', planted in 2017.':'.'):'Seen in January 2018.  A live crown covers the spot on this photo.  It can be a neighbor’s crown.')+'  This is from photos, not a ground check.</p>'+posLine(ll[0],ll[1]),[d[0],d[1]]);selDot=d;draw()}
const carH2=()=>carBoth()?'Pines Seen Before and After':carBack()?'Pines Carried Back':'Live Crown',carText=()=>CAR[yr]?'<h2>'+carH2()+'</h2>'+FG(CAR[yr].n.map(p=>'Tract '+p[0]+': '+fmt(p[1])))+'<p>'+carNote()+'  They are not part of the '+((DOTS[yr]||{}).tot?'totals':'pine count')+' above.  Read from photos, not checked on the ground.</p>':'';

// ---- pines followed from an older photo to December 2026.  One file, fetched only when turned on.  The four labels are never "survived" or "died".
const SV=D.surv||[],SVC=[{name:'live crown',col:'#35a7ff'},{name:'edge of a live crown',col:'#ffffff'},{name:'no live crown',col:'#ffc400'},{name:'dead pine',col:'#e6007a'}],SVMOST='A live crown can be a neighbor’s, so some of these pines may have died.',SVNONE='No live crown can mean the tree died and fell, is in shade, or is hidden under taller trees.',THIN='Tract 4, and likely the same-age pines in Tract 2, were thinned twice: every third row and every fifth row.';let svOn=false,SVF=null;
// Tract 3 can also be followed from December 2019, to January 2022, early 2024 and December 2026.  On the first two dates the layer shows only that.  One file, fetched when needed.
const SV2=D.sv2||{n:{}},SVD={jan:'January 2022',p2024:'early 2024',dec:'December 2026'},SVDEAD='Dead pines were not looked for on this date.',svWhen=()=>SVD[yr],svTwo=()=>!isDec()||svEarly;let svEarly=false,SVF2=null,svAside=null;
function svLoad(){if(!BYO.surv.has())return;if(svTwo())svLoad2();if(SVF||!isDec())return;const F=SVF={};fetch('survival.json').then(r=>{if(!r.ok)throw 0;return r.json()}).then(j=>{F.g=SVC.map(()=>[]);for(const t in j)j[t].forEach((a,c)=>{for(let i=0;i<a.length;i+=2){const x=a[i]/10,y=a[i+1]/10,k=Math.floor(y/GS)*64+Math.floor(x/GS);(F.g[c][k]||(F.g[c][k]=[])).push([x,y,+t,c,(a[i]*7+a[i+1]*13)%16])}});F.ready=true;draw()}).catch(()=>{SVF=null;svSet(false);say('The survival dots could not be loaded.  Check your connection and turn them on again.',7000)})}
function svLoad2(){if(SVF2)return;const F=SVF2={g:{}};fetch('survival-2019.json').then(r=>{if(!r.ok)throw 0;return r.json()}).then(j=>{const n=j.at.length;if(!n||n%2||j.move.length!==n||Object.keys(SV2.n).some(d=>typeof j[d]!=='string'||j[d].length*2!==n))throw 0;F.j=j;F.ready=true;draw()}).catch(()=>{SVF2=null;svSet(false);say('The survival dots could not be loaded.  Check your connection and turn them on again.',7000)})}
// each later date has its own code for every pine.  In December 2026 a pine is drawn at its place on that map, a few inches from where it was.
function svGrid(){const F=SVF2;if(!F.g[yr]){const G=F.g[yr]=SVC.map(()=>[]),{at,move,tract}=F.j,q=F.j[yr],m=isDec()?1:0;for(let i=0;i<q.length;i++){const a=at[2*i]+m*move[2*i],b=at[2*i+1]+m*move[2*i+1],c=+q[i],k=Math.floor(b/10/GS)*64+Math.floor(a/10/GS);(G[c][k]||(G[c][k]=[])).push([a/10,b/10,tract,c,(a*7+b*13)%16,1])}}return F.g[yr]}
// on the older dates the dots of that date would hide these, so they step aside and come back after
function svClear(){if(hid)return;const v=svOn&&!isDec()&&BYO.surv.has();if(v&&!svAside){svAside=['read','pine','hard','back'].filter(k=>BYO[k].on());svAside.forEach(k=>BYO[k].put(false))}else if(!v&&svAside){svAside.forEach(k=>BYO[k].put(true));svAside=null}}
function svSet(v){svOn=v;dotsAway(v);svClear();if(v)svLoad();else{dotLoad(yr);carLoad(yr)}closeCard();layPane();legend();draw()}
function svStart(v){svEarly=v;if(svOn)svLoad();closeCard();legend();draw()}
const svPickStart=()=>'<div class="sg" role="group" aria-label="Tract 3 followed from"><span>Tract 3 from</span><button data-sv="0">'+svFrom(3)+'</button><button data-sv="1">'+SV2.from+'</button></div>';
const svNow=()=>svOn&&BYO.surv.has()&&(!isDec()||!!SVF&&!!SVF.ready)&&(!svTwo()||!!SVF2&&!!SVF2.ready);
const svEach=(c,x0,y0,x1,y1,fn)=>{const two=svTwo();if(isDec())gridEach(SVF.g[c],x0,y0,x1,y1,two?p=>{if(p[2]!==3)fn(p)}:fn);if(two)gridEach(svGrid()[c],x0,y0,x1,y1,fn)};
function gridEach(G,x0,y0,x1,y1,fn){for(let b=Math.max(0,Math.floor(y0/GS));b<=Math.floor(y1/GS);b++)for(let a=Math.max(0,Math.floor(x0/GS));a<=Math.min(63,Math.floor(x1/GS));a++){if(turn&&!cellSeen(a,b))continue;const q=G[b*64+a];if(q)for(const p of q)fn(p)}}
// 0 filled, 1 filled and small, 2 an open ring, 3 filled with a cross, so the kinds differ by shape as well as color once zoomed in
function svDot(h,c,x,r){const C=SVC[c].col;h.beginPath();h.arc(x,x,c===2?r-1:c===1?r*.8:r,0,7);if(c===2){h.lineWidth=5.5;h.strokeStyle='#000c';h.stroke();h.lineWidth=2.8;h.strokeStyle=C;h.stroke()}else{h.lineWidth=2.6;h.strokeStyle='#000c';h.stroke();h.fillStyle=C;h.fill()}if(c===3){const d=r*.5;h.beginPath();h.moveTo(x-d,x-d);h.lineTo(x+d,x+d);h.moveTo(x-d,x+d);h.lineTo(x+d,x-d);h.lineWidth=2;h.strokeStyle='#fff';h.stroke()}}
const svR=()=>Math.max(.8,Math.min(7,s*.8));
// the four marks are drawn once for each dot size and screen, then stamped
let svS={};function svStamps(r,z,q){const k=r+' '+q;if(svS.k!==k)svS={k,t:SVC.map((_,c)=>{const t=document.createElement('canvas');t.width=t.height=2*z*q;const h=t.getContext('2d');h.scale(q,q);svDot(h,c,z,r);return t})};return svS.t}
function svPaint(){if(!svNow())return;const r=svR(),V=landBox(2);
 layer('surv',()=>{if(r<3.2){if(r>1.3){g.fillStyle='#000b';for(const c of[0,1,2,3])svEach(c,...V,p=>g.fillRect(mapX(p[0],p[1])-r-.7,mapY(p[0],p[1])-r-.7,r*2+1.4,r*2+1.4))}const Q=[];for(const c of[0,1,2,3])svEach(c,...V,p=>(Q[p[4]*4+c]||(Q[p[4]*4+c]=[])).push(p));Q.forEach((q,i)=>{g.fillStyle=SVC[i%4].col;for(const p of q)g.fillRect(mapX(p[0],p[1])-r,mapY(p[0],p[1])-r,r*2,r*2)})}
  else{const q=renderRatio(),z=Math.ceil(r)+3,T=svStamps(r,z,q);for(const c of[0,1,2,3])svEach(c,...V,p=>g.drawImage(T[c],mapX(p[0],p[1])-z,mapY(p[0],p[1])-z,2*z,2*z))}});
 if(selDot&&selDot[3]==='v'){g.beginPath();g.arc(mapX(selDot[0],selDot[1]),mapY(selDot[0],selDot[1]),r+6,0,7);g.strokeStyle='#000';g.lineWidth=5;g.stroke();g.strokeStyle='#fff';g.lineWidth=3;g.stroke()}}
function svPick(px,py,t){if(s<2||AL('surv')<=0)return null;const x=landX(px,py),y=landY(px,py),m=svR()+(t?12:6);let b=null,bd=m;for(const c of[3,2,1,0])svEach(c,x-m/s,y-m/s,x+m/s,y+m/s,p=>{const d=Math.hypot(p[0]-x,p[1]-y)*s;if(d<bd){bd=d;b=[p[0],p[1],p[2],'v',c,p[5]]}});return b}
const svFrom=(t,two)=>two?SV2.from:SV.find(v=>v[0]===t)[1],svSw=c=>{const t=document.createElement('canvas');t.width=t.height=36;const h=t.getContext('2d');h.scale(2,2);svDot(h,c,9,6);return'<span class="dot sv" style="background-image:url('+t.toDataURL()+')"></span>'};
function svCard(d){const ll=toLL(d[0],d[1]);sel=-1;hwSel=null;const at='A pine stood at this spot in '+svFrom(d[2],d[5])+'.  ',D6=isDec();openCard('<h3>'+title(SVC[d[4]].name)+' &middot; Tract '+d[2]+(D6?'':' <span class="mut">'+YEARS[yr].name+'</span>')+'</h3><p style="margin:0">'+at+['In '+svWhen()+' a live crown '+(D6?'covers':'covered')+' the spot.  It can be a neighbor’s crown.','In '+svWhen()+' the spot '+(D6?'is':'was')+' at the edge of a live crown, so we can’t tell.',(D6?'':'In '+svWhen()+' no live crown covered it.  ')+SVNONE,'The December 2026 map marks it as a likely dead pine.'][d[4]]+'  This is from photos, not a ground check.</p>'+posLine(ll[0],ll[1]),[d[0],d[1]]);selDot=d;draw()}
// The photo counts and the registered follow-up use different boundaries.
function followUpScope(){
 const dots=DOTS.p2018a?.pine.find(([tract])=>tract===2)?.[1];
 const followed=SV.find(([tract])=>tract===2)?.[2].reduce((n,count)=>n+count,0);
 if(dots!==6717||followed!==6716)return '';
 return '<p class="mut">The January 2018 photo shows '+fmt(dots)+' pine marks in Tract 2.\u00a0 After the photos were lined up, one mark fell outside the area checked again.\u00a0 We followed the other '+fmt(followed)+' spots.</p>'
}
const svTable=()=>{const sum=v=>v[2].reduce((a,b)=>a+b,0),row=(n,f)=>'<tr><td><span class="an">'+n+'</span></td>'+SV.map(v=>'<td>'+f(v)+'</td>').join('')+'</tr>';return'<table class="dt"><thead><tr><th></th>'+SV.map(v=>'<th>Tract '+v[0]+'</th>').join('')+'</tr></thead><tbody>'+row('followed from',v=>v[1])+row('pines followed',v=>fmt(sum(v)))+SVC.map((c,i)=>row(svSw(i)+c.name,v=>fmt(v[2][i])+'<br>'+Math.round(v[2][i]/sum(v)*100)+'%')).join('')+'</tbody></table>'},svWords=l=>'<p class="mut" style="margin-top:10px">'+SVMOST+'</p><p class="mut">'+SVNONE+'</p>'+followUpScope()+(l?'<p class="mut">'+THIN+'  Both thinnings look finished before January 2018, where Tracts 2 and 4 start.</p>':'');
// the pines of December 2019, date by date.  Each column stands alone; the count of that day is never set against a later one
const svTable2=()=>{const K=Object.keys(SV2.n);if(!K.length)return'';const N=SV2.n.dec.reduce((a,b)=>a+b,0);return'<h2>Tract 3 From '+SV2.from+'</h2>'+FG(['pines followed: '+fmt(N)])+(isDec()?'<p class="mut">These are the pines seen on the December 2019 photo, a different set from the Tract 3 column above.</p>':'')+'<table class="dt"><thead><tr><th></th>'+K.map(k=>'<th>'+SVD[k]+'</th>').join('')+'</tr></thead><tbody>'+SVC.map((c,i)=>'<tr><td><span class="an">'+svSw(i)+c.name+'</span></td>'+K.map(k=>'<td>'+(SV2.n[k].length>i?fmt(SV2.n[k][i])+'<br>'+Math.round(SV2.n[k][i]/N*100)+'%':'not looked for')+'</td>').join('')+'</tr>').join('')+'</tbody></table>'},svKey=()=>'<div style="margin-top:8px"><b>Pine Survival</b></div>'+SVC.map((c,i)=>i===3&&!isDec()?'':'<div class="lg">'+svSw(i)+'<span>'+c.name+'</span></div>').join('')+'<div class="hn">'+(svTwo()?'Tract 3 is followed from '+SV2.from+'.  ':'')+SVMOST+'</div>';
/* rows were taken out of Tracts 2 and 4, so a lower count there says nothing about deaths */
// likely trees are shown as ~number with the range in smaller type; a dot count is always called dots
const rng=e=>'<span class="rg">('+fmt(e[1])+'–'+fmt(e[2])+')</span>',est=e=>'~'+fmt(e[0])+' '+rng(e),FEWER='In Tracts 2 and 4 some big crowns have more than one dot, so there are fewer trees than dots.  In Tract 3 the dots miss ~1 pine in 6, so there are more trees than dots.';

// ---- 66 ft squares that are mostly pine, shaded by live pine dots per acre.  Likely hardwood and ground outside the tracts are cut out when drawn.
const CX=u16(D.cells.x),CY=u16(D.cells.y),CL=u8(D.cells.l),CZ=D.cells.size,CAC=CZ*CZ/4046.856;
const SHADES={den:{name:'live pine dots per acre',note:'Each square is 66 ft wide and mostly pine.  Likely hardwood is left out.  '+FEWER,cols:['#e7e1fb','#bcaeee','#8f77e0','#5b3fc4','#2c1a70'],labs:['0','100','150','200','250+'],cut:[100,150,200,250]}};
const cls=(v,cut)=>{let c=0;while(c<cut.length&&v>=cut[c])c++;return c};
const CELLS={den:Array.from(CX,(x,i)=>[x*CZ,CY[i]*CZ,cls(CL[i]/CAC,SHADES.den.cut)])};
function shadePaint(q){if(!HW||!HW.ready){hwLoad();return}const S=maskCanvas(HW.s);if(S.width!==g.canvas.width||S.height!==g.canvas.height){S.width=g.canvas.width;S.height=g.canvas.height}const h=S.getContext('2d'),z=CZ*s;h.setTransform(1,0,0,1,0,0);h.globalCompositeOperation='source-over';h.clearRect(0,0,S.width,S.height);h.setTransform(q,0,0,q,0,0);spin(h);
 const[left,top,right,bottom]=screenBox();for(const c of CELLS[shade]){const x=sx(c[0]),y=sy(c[1]);if(x>right||y>bottom||x+z<left||y+z<top)continue;h.fillStyle=SHADES[shade].cols[c[2]];h.fillRect(x,y,z+.5,z+.5)}
 h.setTransform(1,0,0,1,0,0);h.globalCompositeOperation='destination-out';hwBlit(h,HW.m[1],q,HW);h.setTransform(q,0,0,q,0,0);h.globalCompositeOperation='destination-in';h.beginPath();for(const p of D.tracts)for(const r of p.r)trace(h,r);h.fill();
 g.save();g.setTransform(1,0,0,1,0,0);g.globalAlpha=AL('den');g.drawImage(S,0,0);g.restore()}

// ---- what the January 2022 photo shows at each possible dead pine: 1 not green, 2 green, 3 unclear
let clus=false,CLB=[];
const CLUSTER_FONT='700 14px "Segoe UI",sans-serif';
const clusterHalfWidth=n=>g.measureText(String(n)).width/2+4;
const RD={jan:{when:'January 2022',g:u8(D.g),cat:[2,1,3],draw:[2,3,1],on:[0,1,1,1],w:[0,{name:'not green',col:'#ff4fd8'},{name:'green',col:'#4dff88'},{name:'unclear',col:'#c9d2dc'}]},
 feb:{when:'February 2026',no:5,g:u8(D.f),cat:[1,2,3,4,5],draw:[5,4,1,3,2],on:[0,1,1,1,1,1],w:[0,{name:'green',col:'#4dff88'},{name:'bare',col:'#ff4fd8'},{name:'brown',col:'#ffb000'},{name:'unclear',col:'#c9d2dc'},{name:'no usable photo',short:'no photo',col:'#7f8b98'}]}};
// a spot with no usable photo was not read, so it is counted apart
const RCN={},rcNo=(y,t)=>RD[y].no?rc(y,t)[RD[y].no]:0,rcN=(y,t)=>rc(y,t).slice(1).reduce((a,b)=>a+b,0)-rcNo(y,t),febGreen=k=>{let c=0;for(let i=0;i<n;i++)if(K[i]===k&&T[i]<6&&RD.feb.g[i]===1)c++;return c};function rc(y,t){if(!RCN[y]){const a=RCN[y]=[];for(let j=0;j<7;j++)a.push([0,0,0,0,0,0]);for(let i=0;i<n;i++)if((K[i]===0||K[i]===5)&&T[i]<6){a[T[i]][RD[y].g[i]]++;a[6][RD[y].g[i]]++}}return RCN[y][t<0?6:t]}
const swR=c=>'<span class="dot" style="background:'+c.col+';box-shadow:0 0 0 1px #0006"></span>';

// ---- state
let g=$('c').getContext('2d');
const cv=$('c'),map=$('map'),tip=$('tip'),card=$('card');
// s, ox, oy and turn are the camera:  pixels per meter, where the ground's corner is on the screen, and how far the map is turned.  turn is in radians, clockwise, and 0 is north up.
let W=0,Hh=0,s=.4,ox=0,oy=0,turn=0,turnC=1,turnS=0,raf=0,sel=-1,selSpot=-1,selTract=-1,shade='',photo='dec',yr='dec',ov='',gps=null,meas=null,moved=0;
const on=[];LAYERS.forEach(l=>on[l.k]=!!l.on);const vis=k=>RD[yr]?readOn&&(k===0||k===5):yr==='dec'&&on[k];
const imgs={},OLD={};D.old.forEach(o=>OLD[o.id]=o);
// b: the part of the map a photo covers, when that is not all of it.  lv: sets of pieces from coarse to sharp, each with its size in meters, the zoom that asks for it and the pieces that hold no photo.
function piecesOf(a,o,d,x){const[X0,Y0,BW,BH]=o.b||[0,0,2016,1880];(o.lv||(o.z?[[o.z,1.3,[]]]:[])).forEach(([z,at,none],l)=>{for(let r=0;r*z<BH;r++)for(let c=0;c*z<BW;c++)if(!none.includes(c+'_'+r))a.push({x:X0+c*z,y:Y0+r*z,w:Math.min(z,BW-c*z),h:Math.min(z,BH-r*z),u:d+(o.lv?l+'/':'')+c+'_'+r+x,i:null,at,top:l>0})})}
// Some dates have a sharper photo laid over the first one.  Its pieces are clear where it has no photo and fade out at the edge, so the first one shows there.  first: a small picture of all of it, for the whole map; without one the first photo shows until you zoom in, and nothing more is fetched.
const SHARP=D.sharp||{};
function layOver(id,a,start){
 const o=SHARP[id];if(!o)return a;
 const d='photos/'+o.dir+'/';
 if(o.first){
  const [x,y,w,h]=o.b,t={x,y,w,h};
  a.push(t);start(t,d+'o.webp',id);
 }
 const k=a.length;piecesOf(a,o,d,'.webp');
 if(!o.first)a.slice(k).forEach(t=>t.zoomed=true);
 return a;
}
// A failed piece stays failed until Retry or a date change.  Panning and
// repainting never start an automatic retry loop.
const detailMissing='Some photo detail is missing.';
function photoStatus(message=''){
 const status=$('photoState');
 status.hidden=!message;
 $('photoMessage').textContent=message;
 $('photoIssue').textContent=message?(message===detailMissing?'Detail missing':'Photo failed'):'';
 status.title=message;
 refreshTractBadges();
}
function releasePiece(t){
 clearTimeout(t.timer);
 if(t.i){
  t.i.onload=t.i.onerror=null;
  if(!t.i.complete)t.i.removeAttribute('src');
 }
 t.i=t.m=null;
}
function forgetPhoto(id){
 if(!imgs[id])return;
 imgs[id].forEach(releasePiece);
 delete imgs[id];
}
// At 300 kbps six large pieces can share the connection for over a minute.
const PHOTO_TIMEOUT=150000;
let detailLimit=6;
function loadPhotoPiece(t,src,id){
 const i=t.i=new Image();
 const finish=()=>{
  clearTimeout(t.timer);i.onload=i.onerror=null;
  if(t.i!==i||photo!==id)return false;
  if(t.main){
   cv.setAttribute('aria-busy','false');
   if(say.w===id){say.w='';if(!meas)hush()}
  }
  return true;
 };
 const failed=(timeout=false)=>{
  if(!finish())return;
  if(timeout)detailLimit=2;
  releasePiece(t);t.failed=true;
  if(!t.u)t.retrySrc=src;
  const missing=imgs[id]?.some(o=>o.main&&o.failed);
  photoStatus(missing?'Photo unavailable.':detailMissing);
  draw();
 };
 i.onload=()=>{
  if(!finish())return;
  if(t.mask)t.m=blank(i,t);
  draw();
 };
 i.onerror=()=>failed();
 t.timer=setTimeout(()=>failed(true),PHOTO_TIMEOUT);
 i.src=src;
}
$('retryPhoto').onclick=()=>{
 photoStatus();
 for(const t of imgs[photo]||[]){
  if(!t.failed)continue;
  t.failed=false;
  // Detail pieces rejoin the visible queue. Keep every successful image.
  if(t.u)continue;
  if(t.main)cv.setAttribute('aria-busy','true');
  const src=t.retrySrc;delete t.retrySrc;
  loadPhotoPiece(t,src,photo);
 }
 draw();
 const back=$('tp').classList.contains('on')?$('tp').querySelector('button.x'):
  photoAlert.parentNode===$('msg')?$('md'):
  card.style.display==='block'&&cardPoint?card:$('ph').querySelector('[data-s=photo]');
 back.focus({preventScroll:true});
};
function overview(src,rect,mask,id,start){
 const [x,y,w,h]=rect,main={x,y,w,h,main:true,mask};
 start(main,src,id);
 return [main];
}
function oldOf(o,start){
 const folder='photos/'+o.id+'/',ext=o.b?'.webp':'.jpg';
 const a=overview(folder+'o'+ext,o.b||[0,0,2016,1880],false,o.id,start);
 piecesOf(a,o,folder,ext);
 return layOver(o.id,a,start);
}
// Whether a box of the ground reaches the screen.  The box is given as sx and sy place it, and seen is screenBox().
// On a turned map the box has to reach the screen, and the box around the turned screen has to reach the box.  Together these are exact, so few extra pieces load.
function reaches(x0,y0,x1,y1,seen){
 if(x0>=seen[2]||y0>=seen[3]||x1<=seen[0]||y1<=seen[1])return false;
 if(!turn)return true;
 const x=(x0+x1)/2-ox,y=(y0+y1)/2-oy,w=(x1-x0)/2,h=(y1-y0)/2,c=Math.abs(turnC),n=Math.abs(turnS),a=w*c+h*n,b=w*n+h*c,mx=x*turnC-y*turnS+ox,my=x*turnS+y*turnC+oy;
 return mx+a>0&&mx-a<W&&my+b>0&&my-b<Hh
}
const inView=t=>reaches(sx(t.x),sy(t.y),sx(t.x+t.w),sy(t.y+t.h),screenBox());
const detailVisible=(t,z)=>z>=t.at&&!(t.zoomed&&home!=null)&&inView(t);
function sharpen(){
 const pieces=imgs[photo];
 if(!pieces||pieces.some(t=>t.main&&(!t.i||!t.i.complete)))return detailCue(0);
 const z=s*(window.devicePixelRatio||1);
 let pending=0,spare=0;
 for(const t of pieces){
  if(!t.u||!t.i)continue;
  if(detailVisible(t,z)){
   if(!t.i.complete)pending++;
  }else if(!t.i.complete||++spare>8)releasePiece(t);
 }
 // Start near the center, interleaving original and sharper coverage.
 // Otherwise the entire base grid can queue ahead of the point in view.
 const waiting=pieces.filter(t=>t.u&&!t.i&&!t.failed&&detailVisible(t,z));
 detailCue(pending+waiting.length);
 if(pending>=detailLimit)return;
 const distance=t=>(mapX(t.x+t.w/2,t.y+t.h/2)-W/2)**2+(mapY(t.x+t.w/2,t.y+t.h/2)-Hh/2)**2;
 waiting.sort((a,b)=>distance(a)-distance(b));
 for(const t of waiting.slice(0,detailLimit-pending))loadPhotoPiece(t,t.u,photo);
}
// On a slow line close-up pieces can wait half a minute with nothing on the
// page saying so.  After three seconds a quiet cue names the wait.  It takes no
// tap, sits below any message, and leaves when the last piece arrives or fails.
const CUE_MS=3000;
let cueTimer=0;
function detailCue(waiting){
 const cue=$('detailCue');
 if(!waiting){clearTimeout(cueTimer);cueTimer=0;cue.hidden=true;return}
 // This runs on every painted frame.  A cue already up is placed again by refreshTractBadges, when something around it changes.
 if(!cueTimer&&cue.hidden)cueTimer=setTimeout(()=>{cueTimer=0;placeCue()},CUE_MS);
}
function placeCue(){
 const cue=$('detailCue'),msg=$('msg'),tl=$('tl');
 const under=tl.offsetHeight?tl.getBoundingClientRect().bottom-map.getBoundingClientRect().top+6:0;
 // Places to try, best first: a message's place (below a message that is up),
 // then under the date box, then at the foot of the map.
 for(const place of [
  {top:'',bottom:'',left:'',right:'',transform:'',marginTop:msg.style.display==='block'?msg.offsetHeight+6+'px':''},
  {top:under?under+'px':'',bottom:'auto',left:'50%',right:'auto',transform:'translateX(-50%)',marginTop:''},
  {top:'auto',bottom:'calc(var(--ib) + '+(peekView.matches?'var(--strip,0px) + ':'')+'6px)',left:'50%',right:'auto',transform:'translateX(-50%)',marginTop:''}
 ]){
  Object.assign(cue.style,place);
  cue.hidden=false;
  // The ruler or a drawer has the map: the page's own rules decide.
  if(!cue.offsetWidth)return;
  const r=cue.getBoundingClientRect();
  // With no clear place the cue stays out of the way instead of covering something.
  const covered=['card','ph','phn','photoState','gpsFull',...(peekView.matches?['mapTools','zoomPair']:['zc']),'zn','tl','msg','ml','full','sc','tp','peekFigures'].some(id=>{
   const e=$(id),b=e.getBoundingClientRect();
   return e.offsetWidth&&e.offsetHeight&&getComputedStyle(e).visibility==='visible'&&r.left<b.right&&r.right>b.left&&r.top<b.bottom&&r.bottom>b.top
  });
  if(!covered)return;
 }
 cue.hidden=true;
}
// Both map and comparison use the same extent, overview and detail definitions.
function photoPieces(id,start){
 if(OLD[id])return oldOf(OLD[id],start);
 const p=D.photos.find(p=>p.id===id),o=p?.overview;
 if(o){
  const a=overview(o.src,[0,0,o.w,o.h],true,id,start);
  for(const t of p.tiles)a.push({x:t.x,y:t.y,w:t.w,h:t.h,u:t.src,mask:true,at:.9});
  return layOver(id,a,start);
 }
 // Also open earlier single-file editions and the photo-free test map.
 const a=(p?.tiles||[]).map(t=>{
  const piece={x:t.x,y:t.y,w:t.w,h:t.h,mask:true};
  start(piece,'data:image/jpeg;base64,'+t.d,id);
  return piece;
 });
 return layOver(id,a,start);
}
function tilesOf(id){
 if(imgs[id])return imgs[id];
 return imgs[id]=photoPieces(id,(t,src,key)=>{
  if(t.main){
   if(!meas)say('Loading the '+YEARS[key].name+' photo&hellip;',0,key);
   cv.setAttribute('aria-busy','true');
  }
  loadPhotoPiece(t,src,key)
 })
}
// ---- photos come with flat white or gray filler where nothing was flown.  A small mask per piece covers it, so the map has one background.
const BG='#20261f';
// where a photo covers only part of the map, thin slanted lines mark the ground it does not show
function noPhoto(q){const z=Math.round(9*q),t=document.createElement('canvas');t.width=t.height=z;const h=t.getContext('2d');h.strokeStyle='#4a5749';h.lineWidth=q;h.beginPath();for(const d of[-z,0,z]){h.moveTo(d-1,z+1);h.lineTo(d+z+1,-1)}h.stroke();g.save();g.setTransform(1,0,0,1,0,0);g.fillStyle=g.createPattern(t,'repeat');hatchFill(g,q,z);g.restore()}
// ---- the land around the map's edge, from the public photos.  A date with none of its own, or with gaps, shows the nearest one that has it, darker, and the key names that date.
const WIDE=D.wide||{own:{},near:{}},DARKER=.55,wideMasks=new WeakMap();
// A wider photo that failed is asked for again after WIDE_SOON, then every WIDE_AGAIN.  The map does so on its own
// this many times, then waits for the visitor to move or choose another date.
const WIDE_SOON=4000,WIDE_AGAIN=15000,WIDE_TRIES=3;
let wideIm={},wideShown='';
const mainReady=()=>{const a=(imgs[photo]||[]).filter(t=>t.main);return a.length>0&&a.every(t=>t.i?.complete&&t.i.naturalWidth)};
// Whether the screen reaches past a photo's own land:  by default the map's edge, or the four distances beyond it.
const pastEdge=([l,r,u,d]=[0,0,0,0])=>{const[a,b,c,e]=screenBox();return ox-l*s>a||oy-u*s>b||ox+(2016+r)*s<c||oy+(1880+d)*s<e};
// Part of a picture as rows of runs, so the map can tell whether any of it is on screen.
function runsOf(w,h,on){
 const r=[];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(on(y*w+x)){const a=x;while(x<w&&on(y*w+x))x++;r.push(y,a,x)}
 return {w,h,r};
}
function runsInView(t,{w,h,r}){
 const zx=t.w*s/w,zy=t.h*s/h,x=sx(t.x),y=sy(t.y),seen=screenBox();
 for(let i=0;i<r.length;i+=3)if(reaches(x+r[i+1]*zx,y+r[i]*zy,x+r[i+2]*zx,y+(r[i]+1)*zy,seen))return true;
 return false;
}
// The see-through places of a photo that covers only part of the map.
function gapOf(t){
 if(t.gap)return t.gap;
 const c=document.createElement('canvas'),w=c.width=Math.ceil(t.i.naturalWidth/4),h=c.height=Math.ceil(t.i.naturalHeight/4),u=c.getContext('2d',{willReadFrequently:true});
 u.drawImage(t.i,0,0,w,h);const d=u.getImageData(0,0,w,h).data;
 return t.gap=runsOf(w,h,k=>d[4*k+3]<128);
}
// Whether the screen holds ground this date doesn't show:  outside a part photo, in its see-through places, or in a photo's filler.
function bareInView(){
 const b=OLD[photo]?.b,z=s*(window.devicePixelRatio||1);
 if(b&&pastEdge([-b[0],b[0]+b[2]-2016,-b[1],b[1]+b[3]-1880]))return true;
 return imgs[photo].some(t=>t.i?.complete&&t.i.naturalWidth&&inView(t)&&(!t.u||detailVisible(t,z))&&
  (t.m?runsInView(t,t.m.runs):b&&t.main&&runsInView(t,gapOf(t))));
}
// The other date in view, if any.
function wideWanted(){
 const near=WIDE.near[photo];
 return near&&mainReady()&&(pastEdge(WIDE.own[photo])||bareInView())?near:'';
}
const wideNear=()=>{const k=wideWanted();return k&&wideIm[k]?.ok?k:''};
function wideStop(w){clearTimeout(w.timer);w.timer=0;w.i.onload=w.i.onerror=null;if(!w.i.complete)w.i.removeAttribute('src')}
// The next paint asks again, and only if the land is still wanted then.
function wideWait(w){
 if(!w.timer&&w.tries<WIDE_TRIES)w.timer=setTimeout(()=>{w.timer=0;draw()},Math.max(0,w.again-performance.now()));
}
function wideLoad(k){
 const was=wideIm[k];let tries=0;
 if(was){
  if(was.ok)return;
  const moved=was.x!==ox||was.y!==oy||was.s!==s||was.turn!==turn;
  if(moved){was.x=ox;was.y=oy;was.s=s;was.turn=turn;was.tries=0}
  if(!was.again||was.tries>=WIDE_TRIES)return;
  if(performance.now()<was.again){wideWait(was);return}
  wideStop(was);if(!moved)tries=was.tries+1;
 }
 const w=wideIm[k]={i:new Image(),x:ox,y:oy,s,turn,tries,wait:was?WIDE_AGAIN:WIDE_SOON},failed=()=>{wideStop(w);w.i.removeAttribute('src');w.again=performance.now()+w.wait;wideWait(w)};
 w.i.onload=()=>{wideStop(w);w.ok=true;draw()};
 w.i.onerror=failed;w.timer=setTimeout(failed,PHOTO_TIMEOUT);
 w.i.src='photos/wide/'+k+'.webp';
}
function wideDraw(c,k,x0,y0,zx,zy){
 const [l,r,u,d]=WIDE.own[k];
 c.drawImage(wideIm[k].i,x0-l*zx,y0-u*zy,(2016+l+r)*zx,(1880+u+d)*zy);
}
function widePaint(){
 const near=WIDE.near[photo],own=WIDE.own[photo]&&photo;
 for(const k in wideIm)if(k!==near&&k!==own){wideStop(wideIm[k]);delete wideIm[k]}
 // The key names the other date only while it is in view.
 if(wideShown!==wideNear()){wideShown=wideNear();legend()}
 // The date's own photo always comes first.
 if(!mainReady())return;
 const past=pastEdge(),other=wideWanted();
 // Land that went out of view is asked for afresh when it comes back.
 if(!printRatio){
 if(other)wideLoad(other);else if(wideIm[near])wideIm[near].s=0;
 if(own&&past)wideLoad(own);else if(wideIm[own])wideIm[own].s=0;
 }
 if(wideNear()){g.save();spin(g);g.globalAlpha=DARKER;wideDraw(g,near,ox,oy,s,s);g.restore()}
 if(own&&past&&wideIm[own]?.ok){
  // Only outside the map's edge:  the picture is plain inside it.
  const[l,u,r,d]=screenBox();
  g.save();spin(g);g.beginPath();g.rect(l,u,r-l,d-u);g.rect(ox+1,oy+1,2016*s-2,1880*s-2);g.clip('evenodd');
  wideDraw(g,own,ox,oy,s,s);g.restore();
 }
 landEnd(near,own);
}
// The tone past the last land photo:  the middle color of that photo's rim, as dark as the darker land.
const wideTones=new WeakMap();
function wideTone(i){
 let tone=wideTones.get(i);
 if(tone)return tone;
 const n=12,c=document.createElement('canvas');c.width=c.height=n;
 const u=c.getContext('2d',{willReadFrequently:true});u.drawImage(i,0,0,n,n);
 const d=u.getImageData(0,0,n,n).data,sum=[0,0,0];let count=0;
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(!x||!y||x===n-1||y===n-1){for(let j=0;j<3;j++)sum[j]+=d[4*(y*n+x)+j];count++}
 tone=[32,38,31].map((v,j)=>Math.round(sum[j]/count*DARKER+v*(1-DARKER)));wideTones.set(i,tone);
 return tone;
}
// Zoomed out far enough, as with large text on a phone, the screen reaches past the last land photo.
// It fades there into one plain tone, so the end of the photo doesn't look like a fault, and nothing looks like land that isn't.
function landEnd(near,own){
 const other=wideNear(),mine=own&&wideIm[own]?.ok?own:'',k=other||mine;
 if(!k)return;
 const a=other?WIDE.own[other]:[0,0,0,0],b=mine?WIDE.own[mine]:[0,0,0,0],reach=a.map((v,i)=>Math.max(v,b[i]));
 if(!pastEdge(reach))return;
 const[l,r,u,d]=reach,tone=wideTone(wideIm[k].i).join(),x=ox-l*s,y=oy-u*s,w=(2016+l+r)*s,h=(1880+u+d)*s,f=Math.min(48,w/8,h/8),[x0,y0,x1,y1]=screenBox();
 g.save();spin(g);g.fillStyle=`rgb(${tone})`;
 g.beginPath();g.rect(x0,y0,x1-x0,y1-y0);g.rect(x+1,y+1,w-2,h-2);g.fill('evenodd');
 for(const[ax,ay,bx,by,...strip]of[[x,0,x+f,0,x,y,f,h],[x+w,0,x+w-f,0,x+w-f,y,f,h],[0,y,0,y+f,x,y,w,f],[0,y+h,0,y+h-f,x,y+h-f,w,f]]){
  const fade=g.createLinearGradient(ax,ay,bx,by);fade.addColorStop(0,`rgb(${tone})`);fade.addColorStop(1,`rgba(${tone},0)`);
  g.fillStyle=fade;g.fillRect(...strip);
 }
 g.restore();
}
// The cover over a photo's filler, with the darker photo showing in it.
function wideMask(t,k){
 let c=wideMasks.get(t.m);
 if(c?.near===k)return c;
 c=document.createElement('canvas');c.width=t.m.width;c.height=t.m.height;c.near=k;
 const u=c.getContext('2d'),zx=c.width/t.w,zy=c.height/t.h;
 u.drawImage(t.m,0,0);u.globalCompositeOperation='source-atop';u.globalAlpha=DARKER;
 wideDraw(u,k,-t.x*zx,-t.y*zy,zx,zy);wideMasks.set(t.m,c);
 return c;
}
// The wide 2020 background uses the public aerial, without the drone images in the main mosaic.
function wideKey(){
 const id=wideNear();
 if(!id)return '';
 const credit=OLD[id]?.cr||'';
 const source=credit.includes('USDA National Agriculture Imagery Program')?'USDA NAIP':credit.split(',')[0];
 return '<div class="lg wd">Surrounding imagery from '+esc(YEARS[id].name)+(source?' ('+esc(source)+')':'')+'</div>';
}
const noKey=()=>OLD[photo]&&OLD[photo].b?'<div class="lg np"><span class="dot np"></span><span>no photo on this date</span></div>':'';
function blank(i,t){const w=Math.ceil(i.naturalWidth/4),h=Math.ceil(i.naturalHeight/4),c=document.createElement('canvas');c.width=w;c.height=h;const u=c.getContext('2d',{willReadFrequently:true});u.drawImage(i,0,0,w,h);const m=u.getImageData(0,0,w,h),d=m.data,f=new Uint8Array(w*h),out=new Uint8Array(w*h);let any=false;
 for(let k=0,p=0;k<f.length;k++,p+=4){const lo=Math.min(d[p],d[p+1],d[p+2]),hi=Math.max(d[p],d[p+1],d[p+2]);f[k]=lo>=249||lo>=137&&hi<=144&&hi-lo<4?1:0}
 for(let k=0;k<f.length;k++){if(f[k]!==1)continue;const st=[k],cells=[];let rim=false;f[k]=2;while(st.length){const a=st.pop(),x=a%w;cells.push(a);if(!x&&!t.x||a<w&&!t.y||x===w-1&&t.x+t.w>2016||a>=f.length-w&&t.y+t.h>1880)rim=true;if(x&&f[a-1]===1){f[a-1]=2;st.push(a-1)}if(x<w-1&&f[a+1]===1){f[a+1]=2;st.push(a+1)}if(a>=w&&f[a-w]===1){f[a-w]=2;st.push(a-w)}if(a+w<f.length&&f[a+w]===1){f[a+w]=2;st.push(a+w)}}
  if(cells.length<(rim?12:300))continue;any=true;for(const a of cells){const x=a%w,y=(a-x)/w;for(let q=Math.max(0,y-1);q<=Math.min(h-1,y+1);q++)for(let r=Math.max(0,x-1);r<=Math.min(w-1,x+1);r++)out[q*w+r]=1}}
 if(!any)return null;for(let k=0,p=0;k<out.length;k++,p+=4){d[p]=32;d[p+1]=38;d[p+2]=31;d[p+3]=out[k]?255:0}u.putImageData(m,0,0);c.runs=runsOf(w,h,k=>out[k]);return c}
function draw(){markerFrame=null;if(!raf)raf=requestAnimationFrame(paint)}
// ---- from the ground to the screen and back
// mapX and mapY give the place of a spot on the ground on the screen, and landX and landY the ground under a place on the screen.
// turnX and turnY are the turn alone, in meters.  With north up, all of them are the plain sums they were before the map could turn.
const turnX=(x,y)=>turn?x*turnC-y*turnS:x,turnY=(x,y)=>turn?x*turnS+y*turnC:y;
const mapX=(x,y)=>turnX(x,y)*s+ox,mapY=(x,y)=>turnY(x,y)*s+oy;
const landX=(px,py)=>turn?((px-ox)*turnC+(py-oy)*turnS)/s:(px-ox)/s,landY=(px,py)=>turn?((py-oy)*turnC-(px-ox)*turnS)/s:(py-oy)/s;
// Photos, filled areas and patterns are drawn as if north were up, with sx and sy, on a canvas that spin has turned.  q is 1, or the pixel ratio on a canvas that counts its own pixels.
const sx=x=>x*s+ox,sy=y=>y*s+oy;
function spin(h,q=1){if(turn){h.translate(ox*q,oy*q);h.rotate(turn);h.translate(-ox*q,-oy*q)}}
// The box around the screen as seen on such a canvas:  the screen itself while north is up.  landBox is the same box in meters, with m to spare.
function screenBox(){
 if(!turn)return[0,0,W,Hh];
 const x=[0,W,0,W].map((px,i)=>sx(landX(px,i<2?0:Hh))),y=[0,W,0,W].map((px,i)=>sy(landY(px,i<2?0:Hh)));
 return[Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)]
}
function landBox(m){const[l,t,r,b]=screenBox();return[(l-ox)/s-m,(t-oy)/s-m,(r-ox)/s+m,(b-oy)/s+m]}
// The box around a turned view has empty corners.  Their squares of trees are left out.
function cellSeen(cx,cy){const x=mapX((cx+.5)*GS,(cy+.5)*GS),y=mapY((cx+.5)*GS,(cy+.5)*GS),m=GS*s*.71+30;return x>-m&&x<W+m&&y>-m&&y<Hh+m}
// The box around some points of the ground, or around a box, as it lies on the turned map.
const turnedBox=(b,points)=>turn?bb((points||[[b[0],b[1]],[b[2],b[1]],[b[0],b[3]],[b[2],b[3]]]).map(v=>[turnX(v[0],v[1]),turnY(v[0],v[1])])):b;
const wrap=a=>Math.abs(a)>Math.PI?a-2*Math.PI*Math.round(a/2/Math.PI):a;
function trace(h,r){r.forEach((v,i)=>h[i?'lineTo':'moveTo'](mapX(v[0],v[1]),mapY(v[0],v[1])))}

function eachOf(k,fn){const[l,t,r,b]=landBox(0),x0=Math.max(0,Math.floor(l/GS)),x1=Math.min(GW-1,Math.floor(r/GS)),y0=Math.max(0,Math.floor(t/GS)),y1=Math.min(GH-1,Math.floor(b/GS)),gr=grid[k];
 for(let cy=y0;cy<=y1;cy++)for(let cx=x0;cx<=x1;cx++){if(turn&&!cellSeen(cx,cy))continue;const a=gr[cy*GW+cx];if(a)for(let j=0;j<a.length;j++)fn(a[j])}}
function ring(r){g.beginPath();trace(g,r);g.closePath()}
// The full labels need 56 × 19 CSS pixels including their outline.
// At closer spacing, use numbered tract badges distinct from plain cluster numbers.
const badgeLimit=()=>D.tracts.reduce((limit,a,i)=>D.tracts.slice(i+1).reduce((z,b)=>
 Math.max(z,Math.min(56/Math.abs(turnX(a.x,a.y)-turnX(b.x,b.y)),19/Math.abs(turnY(a.x,a.y)-turnY(b.x,b.y)))),limit),0);
let badgeScale=badgeLimit();
const tractBadgeRadius=8,tractBadgeStroke=1.5;
const compactTractBadges=()=>s<badgeScale&&phone();
let concealedTractBadges=0,badgeControls=null;
// Store map-relative boxes so page scrolling and camera movement need no layout reads.
function measureBadgeControls(){
 const box=map.getBoundingClientRect();
 return [$('msg'),$('gpsFull'),$('photoState')].filter(e=>e.offsetWidth&&e.offsetHeight&&getComputedStyle(e).visibility==='visible')
  .map(e=>{
   const r=e.getBoundingClientRect();
   return {left:r.left-box.left,right:r.right-box.left,top:r.top-box.top,bottom:r.bottom-box.top}
  })
}
// How far a point is from a box, and 0 inside it.
const boxGap=(r,x,y)=>Math.hypot(Math.max(r.left-x,0,x-r.right),Math.max(r.top-y,0,y-r.bottom));
function badgeObstructions(){
 if(!compactTractBadges()||!lineOn.names||AL('names')<=0||map.classList.contains('printing'))return 0;
 const controls=badgeControls??=measureBadgeControls();
 if(!controls.length)return 0;
 const radius=tractBadgeRadius+tractBadgeStroke/2;
 return D.tracts.reduce((mask,p,i)=>{
  const x=mapX(p.x,p.y),y=mapY(p.x,p.y);
  const obscured=controls.some(r=>boxGap(r,x,y)<radius);
  return obscured?mask|(1<<i):mask
 },0);
}
function refreshTractBadges(){
 if(!$('detailCue').hidden)placeCue();
 badgeControls=null;
 // Rebuild the cached map only when a transient panel changes which badges are visible.
 if(compactTractBadges()&&badgeObstructions()!==concealedTractBadges)draw();
 // A panel that came or went changes which map controls have room.
 clearControls()
}
function tractLabels(){
 if(printRatio){
  g.save();g.textAlign='center';g.textBaseline='middle';
  for(const p of D.tracts){
   g.save();g.translate(mapX(p.x,p.y),mapY(p.x,p.y));g.scale(printUnit,printUnit);
   label(p.n,0,0,CLUSTER_FONT);g.restore()
  }
  g.restore();return
 }
 concealedTractBadges=badgeObstructions();
 if(s>=badgeScale){for(const p of D.tracts)label(p.n,mapX(p.x,p.y)-24,mapY(p.x,p.y),CLUSTER_FONT);return}
 g.save();g.font='700 12px "Segoe UI",sans-serif';g.textAlign='center';g.textBaseline='middle';g.lineWidth=tractBadgeStroke;
 for(const [i,p] of D.tracts.entries()){
  if(concealedTractBadges&(1<<i))continue;
  const x=mapX(p.x,p.y),y=mapY(p.x,p.y);
  g.beginPath();g.arc(x,y,tractBadgeRadius,0,Math.PI*2);g.fillStyle='#153c31';g.fill();
  g.strokeStyle='#fff';g.stroke();g.fillStyle='#fff';g.fillText(p.n.replace(/^Tract /,''),x,y+.5)
 }
 g.restore()
}
function label(txt,x,y,f){g.font=f;g.lineWidth=4;g.lineJoin='round';g.strokeStyle='#000c';g.strokeText(txt,x,y);g.fillStyle='#fff';g.fillText(txt,x,y)}

// Only marker updates can reuse the previous opaque map. Keep the original
// pixels under their old extent, so antialiased marks are restored exactly.
const markerPixelBudget=131072; // At most 512 KiB of RGBA backing pixels.
let markerPatch=null,markerFrame=null;
function drawMarkers(){if(!raf)raf=requestAnimationFrame(updateMarkers)}
function markerExtent(q){
 let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
 function include(x,y,r){
  left=Math.min(left,x-r);top=Math.min(top,y-r);right=Math.max(right,x+r);bottom=Math.max(bottom,y+r);
 }
 if(sel>=0)include(mapX(X[sel]/10,Y[sel]/10),mapY(X[sel]/10,Y[sel]/10),Math.max(8,R[sel]/10*s+4)+3);
 if(meas)for(const p of meas)include(mapX(p[0],p[1]),mapY(p[0],p[1]),5);
 if(gps)include(mapX(gps.x,gps.y),mapY(gps.x,gps.y),Math.max(10,gps.acc*s));
 if(left===Infinity)return {x:0,y:0,w:0,h:0};
 const x=Math.max(0,Math.floor(left*q)-2),y=Math.max(0,Math.floor(top*q)-2);
 return {x,y,w:Math.max(0,Math.min(cv.width,Math.ceil(right*q)+2)-x),h:Math.max(0,Math.min(cv.height,Math.ceil(bottom*q)+2)-y)};
}
function captureMarkerBackground(q){
 markerFrame=null;
 if(s>2||yr!=='dec'||!vis(1)||Math.round(W*q)!==cv.width||Math.round(Hh*q)!==cv.height||map.classList.contains('printing')){markerPatch=null;return}
 const box=markerExtent(q),pixels=box.w*box.h;
 if(!Number.isFinite(pixels)||pixels>markerPixelBudget){markerPatch=null;return}
 if(pixels){
  markerPatch=markerPatch||document.createElement('canvas');
  // Drop the previous allocation before changing dimensions. A long narrow
  // patch followed by a tall patch must also stay within the pixel budget.
  if(markerPatch.width!==box.w||markerPatch.height!==box.h){
   markerPatch.width=0;markerPatch.height=box.h;markerPatch.width=box.w;
  }
  markerPatch.getContext('2d').drawImage(cv,box.x,box.y,box.w,box.h,0,0,box.w,box.h);
 }
 markerFrame={s,ox,oy,turn,q,width:cv.width,height:cv.height,photo,yr,box};
}
function updateMarkers(){
 raf=0;
 const f=markerFrame,q=window.devicePixelRatio||1;
 if(!f||f.s!==s||f.ox!==ox||f.oy!==oy||f.turn!==turn||f.q!==q||f.width!==cv.width||f.height!==cv.height||
  f.photo!==photo||f.yr!==yr||map.classList.contains('printing')){paint(true);return}
 if(f.box.w&&f.box.h){
  g.save();g.setTransform(1,0,0,1,0,0);g.drawImage(markerPatch,f.box.x,f.box.y);g.restore();
 }
 captureMarkerBackground(q);
 g.setTransform(q,0,0,q,0,0);paintMarkers();
}
function paintMarkers(){
 if(sel>=0){g.beginPath();g.arc(mapX(X[sel]/10,Y[sel]/10),mapY(X[sel]/10,Y[sel]/10),Math.max(8,R[sel]/10*s+4),0,7);g.strokeStyle='#000';g.lineWidth=5;g.stroke();g.strokeStyle='#fff';g.lineWidth=3;g.stroke()}
 // measuring line
 if(meas&&meas.length){g.beginPath();trace(g,meas);g.lineWidth=5;g.strokeStyle='#000a';g.stroke();g.lineWidth=2.5;g.strokeStyle='#ffe58a';g.stroke();for(const v of meas){g.beginPath();g.arc(mapX(v[0],v[1]),mapY(v[0],v[1]),5,0,7);g.fillStyle='#ffe58a';g.fill();g.lineWidth=1.5;g.strokeStyle='#000';g.stroke()}}
 // my position
 if(gps&&!map.classList.contains('printing')){
  const x=mapX(gps.x,gps.y),y=mapY(gps.x,gps.y),radius=Math.min(gps.acc*s,Math.hypot(x,y)+W+Hh);
  g.beginPath();g.arc(x,y,radius,0,7);g.fillStyle=gps.last?'#66666622':'#2f7bff33';g.fill();
  g.beginPath();g.arc(x,y,8,0,7);g.fillStyle=gps.last?'#666':'#2f7bff';g.fill();g.lineWidth=3;g.strokeStyle='#fff';g.stroke();
 }
}

function paint(keepMarkers=false){
 raf=0;const q=renderRatio();
 // Clear every backing pixel, including fractional CSS edges rounded up by size().
 g.setTransform(1,0,0,1,0,0);g.fillStyle=BG;g.fillRect(0,0,g.canvas.width,g.canvas.height);
 g.setTransform(q,0,0,q,0,0);g.imageSmoothingEnabled=true;
 widePaint();
 if(OLD[photo]&&OLD[photo].b)noPhoto(q);
 if(!printRatio)sharpen();
 const near=wideNear();
 g.save();spin(g);
 for(const t of imgs[photo]||[]){
  if(!t.i?.complete||!t.i.naturalWidth||!inView(t)||(t.u&&!detailVisible(t,s*(window.devicePixelRatio||1))))continue;
  const x=sx(t.x),y=sy(t.y);
  // Pieces meet on whole pixels while north is up.  Turned ones cannot, so they overlap by half a pixel and no seam shows.
  const x0=turn?x:Math.round(x*q)/q,y0=turn?y:Math.round(y*q)/q;
  const w=turn?t.w*s+.5:Math.round((x+t.w*s)*q)/q-x0,h=turn?t.h*s+.5:Math.round((y+t.h*s)*q)/q-y0;
  g.drawImage(t.i,x0,y0,w,h);
  if(!t.m)continue;
  // A turned piece has soft edges, and the white of its empty part would show there as a thin line.  So its cover is first drawn one pixel past them.
  // That stretches it a little, and white would show where the photo ends.  The second one, exactly in place, hides that.
  const cover=near?wideMask(t,near):t.m;
  if(turn)g.drawImage(cover,x0-1,y0-1,w+2,h+2);
  g.drawImage(cover,x0,y0,w,h);
 }
 for(const k in OLDMAP){const i=OLDMAP[k].i;if(topo[k]&&i&&i.complete&&i.naturalWidth&&AL(k)>0){g.save();g.globalAlpha=AL(k);g.drawImage(i,ox,oy,2016*s,1880*s);g.restore()}}
 if(topo.hill&&HILL&&HILL.c&&AL('hill')>0){g.save();g.globalCompositeOperation='hard-light';g.globalAlpha=AL('hill');g.drawImage(HILL.c,ox,oy,2016*s,1880*s);g.restore()}
 g.restore();
 canPaint(q);
 if(shade&&yr==='dec')shadePaint(q);
 areaPaint(q);
 if(topo.cont)layer('cont',contPaint);if(topo.cont&&fineNow!==s>=FINE){fineNow=s>=FINE;legend()}
 // tract lines
 g.lineJoin='round';if(lineOn.tract)layer('tract',()=>D.tracts.forEach((p,i)=>{for(const r of p.r){ring(r);g.lineWidth=printUnit*(i===selTract?5:3.5);g.strokeStyle='#000a';g.stroke();g.lineWidth=printUnit*(i===selTract?3:1.8);g.strokeStyle=i===selTract?'#ffe58a':'#fff';g.stroke()}}));
 carPaint();dotPaint();svPaint();
 // trees
 // Neighbors with the same translucency share one sheet, so a screen is never blended more often than it has to be.
 const runs=[];for(const k0 of ORDER){if(!vis(k0))continue;const k=RD[yr]?'read':'d'+k0,l=runs[runs.length-1];if(l&&trOf(l[0])===trOf(k))l[1].push(k0);else runs.push([k,[k0]])}
 for(const[lk,ks]of runs)layer(lk,()=>{for(const k0 of ks){const rd=RD[yr];for(const w of rd?rd.draw.filter(w=>rd.on[w]):[0]){const k=k0,L=w?rd.w[w]:BYK[k],dead=!!BYK[k].dead,open=dead&&k!==0,each=(k,f)=>eachOf(k,w?i=>{if(rd.g[i]===w)f(i)}:f);
  // At farm scale many crowns share a pixel.  Smaller marks keep the image and tract edges visible.
  if(s<=4){const u=Math.min(1,printUnit),minimum=dead?Math.min(1.6*u,.7*u+1.1*s):Math.min(1.1*u,.28*u+.88*s);
   const r=Math.max(minimum,s*(dead?1.2:.85));g.fillStyle=L.col;
   if(r<2.3){const w=r*2;each(k,i=>g.fillRect(mapX(X[i]/10,Y[i]/10)-r,mapY(X[i]/10,Y[i]/10)-r,w,w))}
   else{g.beginPath();each(k,i=>{const x=mapX(X[i]/10,Y[i]/10),y=mapY(X[i]/10,Y[i]/10);g.moveTo(x+r,y);g.arc(x,y,r,0,7)});if(open){g.lineWidth=4;g.strokeStyle='#000b';g.stroke();g.fillStyle='#0007';g.fill();g.lineWidth=2;g.strokeStyle=L.col;g.stroke()}else{g.fill();if(dead){g.lineWidth=1;g.strokeStyle='#000b';g.stroke()}}}}
  else{g.beginPath();each(k,i=>{const x=mapX(X[i]/10,Y[i]/10),y=mapY(X[i]/10,Y[i]/10),r=R[i]/10*s;g.moveTo(x+r,y);g.arc(x,y,r,0,7)});
   if(dead){g.lineWidth=5;g.strokeStyle='#000a';g.stroke();g.lineWidth=3}else g.lineWidth=1.7;g.strokeStyle=L.col;g.stroke();
   if(dead){g.beginPath();each(k,i=>{const x=mapX(X[i]/10,Y[i]/10),y=mapY(X[i]/10,Y[i]/10),c=Math.min(R[i]/10*s*.42,10);g.moveTo(x-c,y-c);g.lineTo(x+c,y+c);if(!open){g.moveTo(x-c,y+c);g.lineTo(x+c,y-c)}});g.lineWidth=2;g.stroke()}}}}})
 // water lies over the dots, which would hide its lines
 watPaint();
 if(topo.chg)layer('chg',chgPaint);
 // cluster outlines and numbers, from the December 2026 dots; numbers that would overlap wait until you zoom in
 CLB=[];if(yr==='dec'&&(clus||selSpot>=0))layer('clus',()=>{const L=D.spots.map((p,i)=>i).filter(i=>clus&&i!==selSpot);if(selSpot>=0)L.push(selSpot);
  for(const i of L){const p=D.spots[i],hit=i===selSpot;ring(p.r);g.lineWidth=printUnit*(hit?6:4);g.strokeStyle='#000a';g.stroke();g.lineWidth=printUnit*(hit?3:1.8);g.strokeStyle=hit?'#fff':'#ffd9c9';g.stroke()}
  const u=printUnit;
  g.font=CLUSTER_FONT;const used=(lineOn.names?D.tracts:[]).map(p=>{
   const x=mapX(p.x,p.y),y=mapY(p.x,p.y);
   if(!printRatio)return [x-26,y-14,x+30,y+5];
   const half=clusterHalfWidth(p.n)*u;
   return [x-half,y-10*u,x+half,y+10*u]
  });
  for(const i of L.reverse().sort((a,b)=>(b===selSpot)-(a===selSpot)||a-b)){const p=D.spots[i],w=clusterHalfWidth(p.n)*u,x=mapX(p.x,p.y),y=mapY(p.x,p.y),b=[x-w,y-10*u,x+w,y+10*u,i];
   if(b[2]<0||b[0]>W||b[3]<0||b[1]>Hh||i!==selSpot&&used.some(u=>b[0]<u[2]&&b[2]>u[0]&&b[1]<u[3]&&b[3]>u[1]))continue;used.push(b);CLB.push(b);
   if(!printRatio)label(String(p.n),x-w+4,y+5,CLUSTER_FONT);
   else{
    g.save();g.translate(x,y);g.scale(u,u);
    g.textAlign='center';g.textBaseline='middle';
    label(String(p.n),0,0,CLUSTER_FONT);g.restore()
   }
  }});
 concealedTractBadges=0;
 if(lineOn.names)layer('names',tractLabels);
 // A moving camera should never copy pixels on each pan. Capture a patch
 // only for a marker repaint, or record that the map has no markers to erase.
 if(printRatio){paintMarkers();return}
 if(keepMarkers===true||(sel<0&&!gps&&!meas?.length))captureMarkerBackground(q);
 else {markerFrame=null;markerPatch=null}
 paintMarkers();
 const opt=[10,20,50,100,200,500,1000,2000],limit=side()&&W<640?W<267?40:68:W<360?80:150;
 let ft=opt[0];for(const o of opt)if(o*.3048*s<limit)ft=o;
 $('scl').textContent=fmt(ft)+' ft';$('scb').style.width=ft*.3048*s+'px';
}
const boxW=()=>$('ph').offsetWidth,boxH=()=>$('ph').offsetHeight;
const side=()=>matchMedia('(max-height:500px)').matches;
const compactView=matchMedia('(max-width:780px),(max-height:500px)');
const peekView=matchMedia('(max-width:780px) and (min-height:501px)');
// Large text on a phone.  The stylesheet moves the ruler's readout into Layers at the same width.
const slimView=matchMedia('(max-width:319px)');
// the order in which the map controls on an upright phone keep their room, most needed first (clearControls)
// a card has the whole width, and the key opens over the foot of the map: each answers only to the controls named for it
const CONTROL_ORDER=['tl','mapTools','zn','msg','peekFigures','card','full','ml','zoomPair','sc'],ANSWERS_TO={card:['tl','mapTools','msg'],ml:['tl','mapTools','msg','card']};
const phone=()=>compactView.matches;
function size(){W=map.clientWidth;Hh=map.clientHeight;map.classList.toggle('room',W>=1000);map.classList.toggle('slim',W<720);if(photo){positionPhotoAlert();boxFit()}const q=window.devicePixelRatio||1;cv.width=Math.round(W*q);cv.height=Math.round(Hh*q);draw();clearControls()}
// the edges of the map that are covered: l and u by the date box, r and b by the open panel on a phone.  home is the margin while the whole farm is in view, and null once it is moved
let home=null;
// the whole farm as a zoom left it, so that zooming back to the same place makes it the whole farm again
let homeWas=null;
function ins(){
 const p=phone(),t=$('tp'),o=p&&t.classList.contains('on')&&t.getBoundingClientRect(),m=map.getBoundingClientRect();
 const compact=side()&&$('zc').offsetHeight>$('zc').offsetWidth;
 if(compact&&!o){
  // The ruler hides the round button, and then nothing covers the foot of the map.
  const toolbar=$('zc').getBoundingClientRect(),dates=$('ph').getBoundingClientRect();
  const note=$('phn').getBoundingClientRect(),narrow=note.width&&matchMedia('(max-height:359px)').matches;
  return {l:narrow?note.right-m.left:0,u:narrow?dates.bottom-m.top:$('tl').getBoundingClientRect().bottom-m.top,r:m.right-toolbar.left,b:$('full').offsetHeight?m.bottom-$('full').getBoundingClientRect().top:0}
 }
 // an upright phone keeps the tract names above the strip of headline numbers
 return {l:p?(side()?boxW()+16:0):90,u:p?(side()?0:$('tl').offsetHeight+14):90,r:o&&side()&&o.width<W*.8?Math.max(0,m.right-o.left):0,b:o&&!side()?Math.max(0,m.bottom-o.top):peekView.matches&&!$('peekFigures').classList.contains('cut')?$('peekFigures').offsetHeight:0}
}
// Try the centered position first.  Shift before shrinking the farm and check
// the whole label, including its halo, against the visible map controls.
const placesOf=slots=>slots.flatMap(x=>slots.map(y=>[x,y])).sort(([x,y],[u,v])=>
 Math.abs(x-.5)+Math.abs(y-.5)-Math.abs(u-.5)-Math.abs(v-.5));
const placements=placesOf([.5,.3,.7,.15,.85,0,1]);
// The gaps between the controls of a small map are narrow, so its numbers try places closer together.
const numberPlacements=placesOf(Array.from({length:21},(_,i)=>i/20));
function coversLabel(r,x,y){return x>=r.left-31&&x<=r.right+28&&y>=r.top-10&&y<=r.bottom+16}
// With numbers it does the same for the numbered badges, which need less room, at a scale that shows them.
// The box around the map buttons is partly empty on an upright phone, so a number only keeps clear of the two groups in it.
// The scale line grows and shrinks with the scale, so it counts even where it has no room yet.
function clearLabels(b,m,L,U,Q,B,numbers){
 const mapBox=map.getBoundingClientRect(),room=tractBadgeRadius+tractBadgeStroke/2+2;
 const controls=['full','ml','sc',...(numbers&&peekView.matches?['mapTools','zoomPair']:['zc']),...(turn?['zn']:[]),'ph','phn','photoState','gpsFull','peekFigures'].map($)
  .filter(e=>e.offsetWidth&&e.offsetHeight&&(getComputedStyle(e).visibility==='visible'||numbers&&e.id==='sc'))
  .map(e=>e.getBoundingClientRect());
 const edge=Math.min(m,8);
 const top=numbers?Math.min(badgeScale*.99,(W-L-Q-edge*2)/(b[2]-b[0]),(Hh-U-B-m*2)/(b[3]-b[1])):s;
 const [l,r,u,d]=numbers?[room,room,room,room]:[28,31,16,10],covers=numbers?(q,x,y)=>boxGap(q,x,y)<room:coversLabel;
 if(numbers&&top<.05)return;
 for(let step=0;step<=13;step++){
  const z=top*(1-step*.03);
  const w=W-L-Q-edge*2-(b[2]-b[0])*z,h=Hh-U-B-m*2-(b[3]-b[1])*z;
  for(const [fx,fy] of numbers?numberPlacements:placements){
   const x=L+edge+w*fx-b[0]*z,y=U+m+h*fy-b[1]*z;
   const clear=D.tracts.every(t=>{
    const X=mapBox.left+turnX(t.x,t.y)*z+x,Y=mapBox.top+turnY(t.x,t.y)*z+y;
    return X>=mapBox.left+l&&X<=mapBox.right-r&&Y>=mapBox.top+u&&Y<=mapBox.bottom-d&&controls.every(q=>!covers(q,X,Y));
   });
   if(clear){s=z;ox=x;oy=y;return true}
  }
 }
}
// Shows a box of the ground.  On a turned map the points inside it give a closer fit than its corners.
function fit(ground,m,points){endTurn();m=m==null?40:m;const all=ground===ALLB,b=turnedBox(ground,all?ALLP:points);home=all?m:null;const{l:L,u:U,r:Q,b:B}=ins();s=Math.max(.05,Math.min(30,(W-L-Q-m*2)/(b[2]-b[0]),(Hh-U-B-m*2)/(b[3]-b[1])));ox=L+(W-L-Q)/2-(b[0]+b[2])/2*s;oy=U+(Hh-U-B)/2-(b[1]+b[3])/2*s;if(all){
 // Allow imagery under the date bar only if the labels still clear every control.
 const named=clearLabels(b,m,L,U,Q,B)||(L||U)&&clearLabels(b,m,0,0,Q,B);
 // A map under 320 px wide can have no clear place for the names at all, or show numbers at the scale the names would need.
 // Then the farm takes the largest place that keeps its numbers clear, and goes under the date bar only for a clear gain.
 if(slimView.matches&&(!named||compactTractBadges())){
  let best=named?[s,ox,oy]:null;
  for(const [l,u] of L||U?[[L,U],[0,0]]:[[0,0]])if(clearLabels(b,m,l,u,Q,B,true)&&(!best||s>best[0]*(l===L&&u===U?1:1.15)))best=[s,ox,oy];
  if(best)[s,ox,oy]=best
 }
}tip.style.display='none';draw()}
function zoom(f,x,y){endTurn();if(home!=null)homeWas={home,s,ox,oy,turn,W,Hh};home=null;x=x==null?W/2:x;y=y==null?Hh/2:y;const z=Math.max(.05,Math.min(24,s*f));ox=x-(x-ox)*z/s;oy=y-(y-oy)*z/s;s=z;if(backHome())home=homeWas.home;tip.style.display='none';draw()}
const backHome=()=>{const h=homeWas;return!!h&&h.W===W&&h.Hh===Hh&&h.turn===turn&&Math.abs(s/h.s-1)<1e-6&&Math.hypot(ox-h.ox,oy-h.oy)<.5};
const bb=r=>{let a=1e9,b=1e9,c=-1e9,d=-1e9;for(const v of r){if(v[0]<a)a=v[0];if(v[1]<b)b=v[1];if(v[0]>c)c=v[0];if(v[1]>d)d=v[1]}return[a,b,c,d]};
const ALLP=D.tracts.flatMap(p=>p.r.flat()),ALLB=bb(ALLP);

// ---- turning the map
const DEG=Math.PI/180,TWIST=10*DEG,NEAR=6*DEG,calm=matchMedia('(prefers-reduced-motion:reduce)');
let turning=null;
function setTurn(a){turn=a;turnC=Math.cos(a);turnS=Math.sin(a);badgeScale=badgeLimit()}
// Turns the map to an angle, and the spot under x, y stays where it is.
function turnTo(a,x=W/2,y=Hh/2){
 a=wrap(a);if(a===turn)return;
 const c=Math.cos(a-turn),n=Math.sin(a-turn),dx=ox-x,dy=oy-y;
 ox=x+dx*c-dy*n;oy=y+dx*n+dy*c;setTurn(a);turned()
}
// What follows every change of the angle.
function turned(){
 const button=$('zn'),needle=turn?'rotate('+turn+'rad)':'';
 if(!turn&&document.activeElement===button)cv.focus({preventScroll:true});
 button.firstElementChild.style.transform=$('sn').style.transform=needle;
 if(button.hidden===!!turn){button.hidden=!turn;if(!$('detailCue').hidden)placeCue();clearControls()}
 tip.style.display='none';draw()
}
// The spot the compass and the keys turn around:  the one an open card is about, so it stays clear of the card, or the middle of the map that shows.
function turnCenter(){
 if(cardPoint&&card.offsetWidth){
  const x=mapX(...cardPoint),y=mapY(...cardPoint);
  if(x>=0&&x<=W&&y>=0&&y<=Hh)return[x,y]
 }
 const{l,u,r,b}=phone()&&$('tp').classList.contains('on')?ins():{l:0,u:0,r:0,b:0};
 return[(l+W-r)/2,(u+Hh-b)/2]
}
// Turns north back up the short way around.  The whole farm, if that is the view, is fitted again on the way.
function northUp(x,y,ms){
 endTurn();if(!turn)return;
 const from=turn,anchored=cardCamera&&sameCamera(cardCamera);
 let end=null;
 if(home!=null){
  const now=[s,ox,oy],[cx,cy]=[landX(W/2,Hh/2),landY(W/2,Hh/2)];
  setTurn(0);fit(ALLB,home);
  end={now:[now[0],cx,cy],to:[s,landX(W/2,Hh/2),landY(W/2,Hh/2)],camera:[s,ox,oy]};
  [s,ox,oy]=now;setTurn(from)
 }
 // t runs from 0 to 1.  At 1 the angle is exactly 0.
 function step(t){
  const k=t<1?1-(1-t)**3:1,a=from*(1-k);
  if(!end){turnTo(k<1?a:0,x,y)}
  else if(k<1){
   const[z,cx,cy]=end.now.map((v,i)=>v+(end.to[i]-v)*k);
   setTurn(a);s=z;ox=W/2-turnX(cx,cy)*z;oy=Hh/2-turnY(cx,cy)*z;turned()
  }else{setTurn(0);[s,ox,oy]=end.camera;turned()}
  if(k===1&&anchored)revealCardPoint()
 }
 if(calm.matches){step(1);return}
 let first=0;
 const frame=now=>{
  first=first||now;const t=Math.min(1,(now-first)/ms);
  if(t<1)turning.frame=requestAnimationFrame(frame);else turning=null;
  step(t)
 };
 turning={frame:requestAnimationFrame(frame),step}
}
// Anything else that moves the map first lets a turn that is under way arrive.
function endTurn(){if(turning){const{frame,step}=turning;turning=null;cancelAnimationFrame(frame);step(1)}}
const sameCamera=c=>c[0]===ox&&c[1]===oy&&c[2]===s&&c[3]===turn;

// ---- position on the ground
const A=D.aff,det=A[1]*A[5]-A[2]*A[4];
const toLL=(x,y)=>[A[0]+A[1]*x+A[2]*y,A[3]+A[4]*x+A[5]*y];
const toXY=(la,lo)=>[((la-A[0])*A[5]-A[2]*(lo-A[3]))/det,(A[1]*(lo-A[3])-A[4]*(la-A[0]))/det];
const gmap=(la,lo)=>'https://www.google.com/maps/search/?api=1&query='+la.toFixed(6)+'%2C'+lo.toFixed(6);
// while the ruler is on, a message sits above its buttons and goes away without taking them with it
function say(html,ms,loading=''){say.w=loading;clearTimeout(say.t);if(meas){say.n=html;measText()}else sayBox(html);if(ms)say.t=setTimeout(hush,ms)}
function sayBox(html){const m=$('msg');m.classList.toggle('loadingPhoto',!!say.w&&!meas);$('msgText').innerHTML=html;m.style.display='block';refreshTractBadges()}
function hush(){say.n='';if(meas)measText();else{$('msg').classList.remove('loadingPhoto');$('msg').style.display='none';refreshTractBadges()}}
function copy(txt){const ok=()=>{if(detailSheet.open)$('detailResult').textContent='Position copied.';else say('copied '+txt,1800)};try{navigator.clipboard.writeText(txt).then(ok,()=>window.prompt('copy this position',txt))}catch(e){window.prompt('copy this position',txt)}}
const ann=t=>{const e=$('ann');if(e){e.textContent='';requestAnimationFrame(()=>e.textContent=t)}};
let cardBack=null,cardScroll=0,cardPoint=null,cardCamera=null;
function posLine(la,lo){const t=la.toFixed(6)+', '+lo.toFixed(6);return'<p class="mut at">'+t+'</p><div class="go"><button class="btn" data-copy="'+t+'">Copy Position</button><a class="btn" target="_blank" rel="noopener" href="'+gmap(la,lo)+'">Open in Google\u00A0Maps</a></div>'}
// Move only enough to uncover the marker. Honor a deliberate pan or zoom.
function revealCardPoint(){
 if(!cardPoint||!card.offsetWidth||(!phone()&&selSpot<0))return;
 endTurn();
 let padX=14;
 if(selSpot>=0){
  g.save();g.font=CLUSTER_FONT;
  padX=Math.max(padX,Math.ceil(clusterHalfWidth(D.spots[selSpot].n)));
  g.restore()
 }
 uncoverPoint(mapX(...cardPoint),mapY(...cardPoint),false,padX);
 cardCamera=[ox,oy,s,turn];
}
// A late Retry, location notice or line of text can obscure an already open selection.
// Never adjust the camera under an active finger or after a manual move.
function holdCardPoint(){
 if(cardCamera&&!PT.size&&sameCamera(cardCamera))revealCardPoint();
}
function uncoverPoint(px,py,centerOutside=false,padX=14){
 const {left,top}=map.getBoundingClientRect(),padY=14;
 const center=centerOutside&&(px<0||px>W||py<0||py>Hh);
 const x=center?W/2:px,y=center?Hh/2:py;
 const boxes=['card','ph','phn','photoState','gpsFull','zc','zn','msg','ml','full','sc','tp','peekFigures'].map($)
  .filter(e=>e.offsetWidth&&e.offsetHeight&&getComputedStyle(e).visibility==='visible')
  .map(e=>{
   const r=e.getBoundingClientRect();
   return [r.left-left-padX,r.top-top-padY,r.right-left+padX,r.bottom-top+padY]
  });
 const xs=[x,padX,W-padX,...boxes.flatMap(r=>[r[0],r[2]])];
 const ys=[y,padY,Hh-padY,...boxes.flatMap(r=>[r[1],r[3]])];
 let best=null,dist=Infinity;
 for(const a of xs)for(const b of ys){
  if(a<padX||a>W-padX||b<padY||b>Hh-padY)continue;
  const d=(a-x)**2+(b-y)**2;
  if(d>=dist||boxes.some(([l,t,r,f])=>a>l&&a<r&&b>t&&b<f))continue;
  best=[a,b];dist=d
 }
 if(best&&(center||dist>0)){home=null;ox+=best[0]-px;oy+=best[1]-py;draw()}
 return !!best
}
// Keep the same Retry control when switching between details and the map.
const photoAlert=$('photoState');
function positionPhotoAlert(){
 clearControls();
 const pinned=phone()&&!document.body.classList.contains('sheet')&&card.style.display==='block'&&cardPoint;
 // A late Retry belongs in the reserved portrait row, clear of the map.
 const drawer=$('tp'),sheet=drawer.classList.contains('on');
 // On a small short screen Layers covers the whole map.  On a screen under 320 px wide the map above it has no room for the readout beside the map buttons.
 const over=sheet&&phone()&&(side()||slimView.matches)&&drawer.offsetWidth>=W*.8;
 // A narrow desktop has no clear space between Layers and the date panel.
 // Move the existing readout so rotation preserves the measurement and focus.
 const msg=$('msg'),dock=sheet&&meas&&(phone()?over:!map.classList.contains('room'));
 if(msg.parentNode!==(dock?drawer:map)){
  const active=msg.contains(document.activeElement)?document.activeElement:null;
  // Over the whole map the readout stays first in the Tab order, as it is on the map, and CSS shows it under the heading.
  if(dock&&over)drawer.prepend(msg);
  else if(dock)drawer.querySelector('.th').after(msg);
  else $('hiddenOverlays').before(msg);
  if(active)active.focus({preventScroll:true});
  clearControls()
 }
 // The date stack is hidden by the ruler on phones and covered by some drawers.
 const inDrawer=sheet&&(meas||over&&side()||!$('tl').offsetWidth||(!phone()&&map.clientWidth<760));
 const target=inDrawer?drawer:phone()&&meas?$('msg'):phone()&&!side()?$('ph'):pinned?card:$('tl');
 if(photoAlert.parentNode===target)return;
 const focused=photoAlert.contains(document.activeElement)?document.activeElement:null;
 if(target===drawer)drawer.querySelector('.ovs').before(photoAlert);
 else if(target===card)card.querySelector('.cardTop').after(photoAlert);
 else target.append(photoAlert);
 if(focused)focused.focus({preventScroll:true});
 // A move can change the covered tract without changing the warning's size.
 refreshTractBadges();
}
// Keep the preview's camera, focus
// return target and scroll position while reading the full details.
const detailSheet=$('detailSheet');
$('backToPoint').onclick=()=>detailSheet.close();
detailSheet.addEventListener('keydown',e=>{if(e.key==='Escape')e.stopPropagation()});
detailSheet.addEventListener('close',()=>{
 if(!detailSheet.open){$('detailBody').replaceChildren();$('detailResult').textContent=''}
});
function bindDetails(root){
 root.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>copy(b.dataset.copy));
 root.querySelectorAll('[data-spot]').forEach(b=>b.onclick=e=>{
  e.preventDefault();if(detailSheet.open)detailSheet.close();goSpot(+b.dataset.spot)
 })
}
function showDetails(html){
 const body=$('detailBody');
 body.innerHTML=html;heightLines();bindDetails(body);
 const title=body.querySelector('h3');
 detailSheet.setAttribute('aria-label',title?title.textContent:'Map Details');
 $('detailResult').textContent='';
 detailSheet.showModal();detailSheet.scrollTop=0
}
// On a phone the details can be longer than their card.  Decide what stays in view, and say when the text goes on.
// With Safari's 200% text a phone on its side is too low for a row of buttons at both ends of a card.
const lowView=matchMedia('(max-height:299px) and (min-width:400px)'),thinView=matchMedia('(max-height:500px) and (max-width:239px)');
const cardSize=new ResizeObserver(()=>requestAnimationFrame(()=>{fitCard();holdCardPoint()}));
function fitCard(){
 const top=card.querySelector('.cardTop'),name=$('card-h'),go=card.querySelector('.go');
 if(!top||!card.offsetWidth)return;
 const low=lowView.matches,at=card.scrollTop,two=2*parseFloat(getComputedStyle(card).lineHeight);
 // All four buttons share the top row there, and the name scrolls with the text.
 if(go&&(go.parentNode===top)!==low){
  const held=go.contains(document.activeElement)?document.activeElement:null;
  if(low)top.prepend(go);else card.append(go);
  if(held)held.focus({preventScroll:true})
 }
 const bar=go&&!low?go.offsetHeight:0;
 if(name&&low){if(top.nextElementSibling!==name)top.after(name)}
 else if(name&&name.parentNode!==top)top.append(name);
 // A long name in large text would leave nothing to read, so it scrolls with the text instead.
 const long=phone()&&card.scrollHeight>card.clientHeight+1;
 if(name&&!low&&long&&(card.clientHeight-top.offsetHeight-bar<two||thinView.matches&&top.offsetHeight>50))top.after(name);
 const pinned=!!go&&!low&&phone()&&(!long||card.clientHeight-top.offsetHeight-bar>=two);
 card.classList.toggle('pinned',pinned);
 card.style.setProperty('--go',(pinned?bar:0)+'px');
 card.style.scrollPadding=phone()?top.offsetHeight+'px 0 '+(pinned?bar:0)+'px':'';
 card.scrollTop=at;cardEdges()
}
function cardEdges(){
 card.classList.toggle('above',card.scrollTop>1);
 card.classList.toggle('below',phone()&&card.scrollHeight-card.clientHeight-card.scrollTop>1)
}
card.addEventListener('scroll',cardEdges,{passive:true});
function openCard(html,point=null){
 if(phone()){dismissKey();tpSet(false)}
 // An overview can still be loading when the cluster opens. Its temporary
 // banner must not push the selected outline underneath the details.
 if(say.w&&!meas)hush();
 const active=document.activeElement;
 if(!card.contains(active)){cardBack=active===document.body?cv:active;cardScroll=scrollY}
 cardCamera=null;cardPoint=point;card.classList.toggle('hasPoint',!!point);
 selDot=null;canSel=null;wSel=null;card.scrollTop=0;card.style.maxHeight=card.style.overflow='';
 card.innerHTML='<div class="cardTop"><button class="x" aria-label="close">&times;</button><button class="more" aria-label="More Details" aria-haspopup="dialog">More</button></div>'+html;
 const h3=card.querySelector('h3');
 if(h3){h3.id='card-h';card.setAttribute('aria-labelledby','card-h')}else card.removeAttribute('aria-labelledby');
 card.style.display='block';card.scrollTop=0;positionPhotoAlert();
 if(!$('detailCue').hidden)placeCue();
 card.querySelector('.x').onclick=()=>closeCard(true);
 card.querySelector('.more').onclick=()=>showDetails(html);
 bindDetails(card);
 fitCard();cardSize.disconnect();for(const e of [card,...card.querySelectorAll('.cardTop,.go')])cardSize.observe(e);
 revealCardPoint();
 card.focus({preventScroll:true});ann((h3?h3.textContent:'Details')+' details opened.')
}
function clusterAt(px,py,edge){if(!clus||yr!=='dec'||AL('clus')<=0)return-1;const pd=edge||0;if(edge)for(const b of CLB){if(px>b[0]-pd&&px<b[2]+pd&&py>b[1]-pd&&py<b[3]+pd)return b[4]}
 let inn=-1,best=pd,hit=-1;D.spots.forEach((p,i)=>{let c=false;const r=p.r;for(let a=0,b=r.length-1;a<r.length;b=a++){const x1=mapX(r[a][0],r[a][1]),y1=mapY(r[a][0],r[a][1]),x2=mapX(r[b][0],r[b][1]),y2=mapY(r[b][0],r[b][1]);if(y1>py!==y2>py&&px<(x2-x1)*(py-y1)/(y2-y1)+x1)c=!c;
  const dx=x2-x1,dy=y2-y1,t=Math.max(0,Math.min(1,((px-x1)*dx+(py-y1)*dy)/(dx*dx+dy*dy||1))),d=Math.hypot(px-x1-t*dx,py-y1-t*dy);if(d<best){best=d;hit=i}}if(c)inn=i});return edge?hit:inn}
const nearbyNote='Nearby live dots are inside or within ~50 ft (15 m) of the outline.';
const spotHtml=p=>'<h3>Cluster '+p.n+' &middot; Tract '+p.t+(yr==='dec'?'':' <span class="mut">From December 2026</span>')+'</h3><p style="margin:0">'+FG(['likely dead pines: '+p.k,'possible dead pines inside: '+(p.d-p.k),'live pine dots nearby: '+p.l,p.j&&'read in January 2022: '+p.j,p.j&&'not green then: '+p.w,'size: ~'+p.a.toFixed(1)+' acres'])+(p.q?'It may hold hardwoods.':'')+'</p><p class="mut">'+nearbyNote+'</p>'+posLine(p.la,p.lo);
function spotCard(i){const p=D.spots[i];selSpot=i;sel=-1;hwSel=null;openCard(spotHtml(p),[p.x,p.y]);document.querySelectorAll('#sp tr').forEach(e=>e.classList.toggle('sel',+e.dataset.n===p.n));draw()}
function clearSpot(){
 selSpot=-1;
 document.querySelectorAll('#sp tr.sel').forEach(e=>e.classList.remove('sel'));
}
function closeCard(returnFocus=false){
 if(detailSheet.open)detailSheet.close();
 const was=card.style.display==='block',had=card.contains(document.activeElement),back=cardBack;
 card.style.display='none';positionPhotoAlert();sel=-1;clearSpot();
 hwSel=null;selDot=null;canSel=null;wSel=null;cardBack=null;cardPoint=null;cardCamera=null;
 if(was)ann('Details closed.');
 if(was&&(had||returnFocus)){
  const target=back?.isConnected&&back.getClientRects().length?back:cv;
  target.focus({preventScroll:true});
  if(phone()&&$('side').contains(target))scrollTo({top:cardScroll,behavior:'instant'})
 }
 draw()
}

function pick(px,py,touch){const x=landX(px,py),y=landY(px,py),pad=(touch?16:9)/s;let b=-1,bd=1e9;
 const cx0=Math.max(0,Math.floor((x-15)/GS)),cx1=Math.min(GW-1,Math.floor((x+15)/GS)),cy0=Math.max(0,Math.floor((y-15)/GS)),cy1=Math.min(GH-1,Math.floor((y+15)/GS));
 for(let k=0;k<11;k++){if(!vis(k)||AL(RD[yr]?'read':'d'+k)<=0)continue;const pen=BYK[k].dead?0:.2;for(let cy=cy0;cy<=cy1;cy++)for(let cx=cx0;cx<=cx1;cx++){const a=grid[k][cy*GW+cx];if(!a)continue;for(let j=0;j<a.length;j++){const i=a[j];if(RD[yr]&&!RD[yr].on[RD[yr].g[i]])continue;const d=Math.hypot(X[i]/10-x,Y[i]/10-y),l=Math.max(R[i]/10,pad);if(d<l&&d/l+pen<bd){bd=d/l+pen;b=i}}}}
 return b}
// inside a hardwood area a dot is picked only when circles are drawn to size and the tap is on one
function pickIn(px,py,t){const i=pick(px,py,t);if(i<0||hwCell(px,py)<0)return i;return s>4&&Math.hypot(mapX(X[i]/10,Y[i]/10)-px,mapY(X[i]/10,Y[i]/10)-py)<=Math.max(R[i]/10*s,t?12:6)?i:-1}
// judged by color on the smeared February map, kept apart from the readings made on the sharp photos
const blurLine=i=>FB.has(i)?'<p style="margin:0">Probably green in February 2026, judged by color on the blurred map.</p>':'';
const feb26=k=>'It read as green in February 2026'+(k===0?', so if it is a dead pine, it died or browned between then and December 2026.':'.');
// ---- canopy height around each December 2026 dot:  one byte per dot, feet divided by 5, 0 where there is no reading.  Fetched with the first card.
let TREEH=null;
function treeHeight(i){
 const v=TREEH?.v;
 return ' &middot; '+(v&&!v[i]?'no height reading':'canopy here: <b>'+(v?'~'+v[i]*5+' ft':'&hellip;')+'</b>');
}
// A card and its More Details can both show the line, and either can open before the heights arrive.
function heightLines(){
 document.querySelectorAll('.canopyHere').forEach(e=>{if(TREEH)e.innerHTML=treeHeight(+e.dataset.i);else e.remove()});
}
function treeHeightsLoad(){
 if(TREEH)return;
 const F=TREEH={},stop=new AbortController(),timer=setTimeout(()=>stop.abort(),DL_WAIT);
 // Only the file this page was packed with:  an older one can be the same length.
 fetch('tree-heights.json?v='+D.tall.slice(0,12),{signal:stop.signal}).then(r=>{if(!r.ok)throw 0;return r.json()}).then(async j=>{
  const v=u8(j.feet5),sum=new Uint8Array(await crypto.subtle.digest('SHA-256',v));
  if(v.length!==n||Array.from(sum,b=>b.toString(16).padStart(2,'0')).join('')!==D.tall)throw 0;
  F.v=v;heightLines()
 }).catch(()=>{TREEH=null;heightLines()}).finally(()=>clearTimeout(timer));
}
function treeCard(i){const rd=RD[yr],x=X[i]/10,y=Y[i]/10,ll=toLL(x,y);if(rd){const c=rd.g[i];openCard('<h3>'+rd.when+': '+title(rd.w[c].name)+'</h3><p style="margin:0">This spot is mapped as a '+BYK[K[i]].one+' in December 2026'+(T[i]<6?', in '+D.tn[T[i]]:'')+'.  '+(yr==='feb'&&FB.has(i)?'The sharp February 2026 photos do not show it well enough to read.':rd.w[c].name==='no usable photo'?'The '+rd.when+' photos do not show it well enough to read.':'The color shows how it read in the '+rd.when+' photo.\u00a0 '+(yr==='feb'?'One AI reader':'Software')+' made this reading, and it can be wrong for a single tree.')+'</p>'+(yr==='feb'?blurLine(i):'')+posLine(ll[0],ll[1]),[x,y]);return}
 const k=K[i],t=T[i]<7?D.tn[T[i]]:'';let h='<h3>'+title(BYK[k].one+(yr==='dec'?crown(i):''))+'</h3><p style="margin:0">'+t+(yr==='dec'&&SP[i]?' &middot; <a href="#" data-spot="'+SP[i]+'">cluster '+SP[i]+'</a>':'')+(D.tall&&yr==='dec'&&k!==6?'<span class="canopyHere" data-i="'+i+'">'+treeHeight(i)+'</span>':'')+'</p>';
 if(D.tall&&yr==='dec'&&k!==6)treeHeightsLoad();
 const d=K[i]===0||K[i]===5||K[i]===8;
 if(k===6)h+='<p style="margin:0">A pine crown seems to have stood at this spot in January 2022.  This has not been checked tree by tree.</p>';
 else if(MV.has(i))h+='<p style="margin:0">It was bare in two or more Winters and still held leaves in December, so it was moved from possible dead pine to hardwood.  This is from photos, not a ground check.</p>';
 else if(d)h+=(k===8?'':'<p style="margin:0">'+(T[i]<1||T[i]>3?'Too few dots were checked in this tract to say how often they are right.':k===0?'In Tracts 2 to 4, 82% (74–89) of the likely ones are right.':'Possible ones are right about a third of the time.')+'  This is from photos, not a ground check.</p>')+(NEW.has(i)?'':'<p style="margin:0">'+(LE.has(i)?'An AI reader looked at this tree on photos from five dates.  It was green in two or more Winters and is '+(BARE.has(i)?'bare':'red')+' now.'+(LF.has(i)?'  '+feb26(k):''):LG.has(i)?feb26(k):(PE.has(i)?'An AI reader looked at this tree on photos from five dates and could not settle it.  ':'')+['It may be a hardwood in Fall color.',(D.txt.young[T[i]+1]||'This spot was not green in January 2022.  The owner says pines here were old enough to show then.  It may be a hardwood, a pine already dead by then, or a poor match between photos.'),'This spot was green in January 2022, as a pine would be.  That alone does not prove it is a dead pine.','The January 2022 photo is unclear at this spot, so it may be a hardwood or a pine.'][RD.jan.g[i]])+(RD.feb.g[i]===1&&!LE.has(i)&&!LG.has(i)?'  '+feb26(k):'')+'</p>'+blurLine(i));
 openCard(h+posLine(ll[0],ll[1]),[x,y])}
function hover(i,px,py){const d=i<0?dotPick(px,py):null;if(i<0&&!d){tip.style.display='none';return}tip.innerHTML=(d?'<b>'+(d[3]==='v'?title(SVC[d[4]].name):d[3]==='c'?carHead():d[3]==='p'?(DOTS[yr].day?'Live Pine':'Pine'):'Hardwood')+'</b><br>'+(d[3]==='v'?'followed from '+svFrom(d[2],d[5]):YEARS[yr].name)+'<br>':'<b>'+title(BYK[K[i]].one+crown(i))+'</b><br>'+(RD[yr]?RD[yr].when+': '+RD[yr].w[RD[yr].g[i]].name+'<br>':''))+'<span class="mut">click for details</span>';tip.style.display='block';tip.style.left=Math.min(px+14,W-tip.offsetWidth-12)+'px';tip.style.top=Math.min(py+14,Hh-tip.offsetHeight-12)+'px'}

// ---- measuring
function measText(){if(!meas)return;let d=0,ar='';for(let i=1;i<meas.length;i++)d+=Math.hypot(meas[i][0]-meas[i-1][0],meas[i][1]-meas[i-1][1]);let t=meas.length<2?'<span>Tap two or more points on the map.</span>':'';
 if(meas.length>2){let a=0;for(let i=0;i<meas.length;i++){const p=meas[i],q=meas[(i+1)%meas.length];a+=p[0]*q[1]-q[0]*p[1]}ar=(Math.abs(a)/2/4046.856).toFixed(2)}
 if(meas.length>1)t=FG(['distance: '+fmt(d*3.28084)+' ft',ar&&'area if closed: '+ar+' acres']);
 const active=document.activeElement.id;
 sayBox((say.n?'<div style="margin-bottom:8px">'+say.n+'</div>':'')+'<div class="rulerReadout">'+t+(meas.length?'<button id="mu">Undo</button>':'')+'<button id="md">Done</button></div><div class="measureHelp">Allow location in browser settings to retry.</div>');
 const u=$('mu'),done=$('md');
 if(u)u.onclick=()=>{meas.pop();measText();drawMarkers()};
 done.onclick=()=>{setMeas(false);$('zm').focus({preventScroll:true})};
 if(active==='mu'||active==='md')($(active)||done).focus({preventScroll:true})
}
function setMeas(v){if(v){dismissKey();tpSet(false)}map.classList.toggle('measuring',!!v);meas=v?[]:null;say.n='';clearTimeout(say.t);$('zm').setAttribute('aria-pressed',v?'true':'false');cv.classList.toggle('meas',!!v);if(v){closeCard();measText()}else{hush();positionPhotoAlert()}draw()}

// ---- pointer, wheel and keys
const PT=new Map();let mv=0,pinch=null,swing=null;
// Where two fingers are:  the spot between them, how far apart they are and which way one lies from the other.
function fingers(){const[a,b]=[...PT.values()];return{x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,far:Math.hypot(b[0]-a[0],b[1]-a[1]),way:Math.atan2(b[1]-a[1],b[0]-a[0])}}
// The ground between the fingers stays between them while they move, spread and twist.
// A twist takes hold after 10 degrees, and those are then left out, so a plain pinch never turns the map and nothing jumps.
function twoFingers(){
 const was=pinch,now=pinch={...was,...fingers()};
 const z=Math.max(.05,Math.min(24,was.far?s*now.far/was.far:s));
 ox=now.x+(ox-was.x)*z/s;oy=now.y+(oy-was.y)*z/s;s=z;home=null;
 // Fingers that almost touch give no steady direction.
 if(was.far>=30&&now.far>=30){
  now.twist+=wrap(now.way-was.way);
  if(!now.held&&Math.abs(now.twist)>TWIST){now.held=true;now.twist-=Math.sign(now.twist)*TWIST}
  if(now.held){turnTo(turn+now.twist,now.x,now.y);now.twist=0}
 }
 tip.style.display='none';draw()
}
// The mouse with Shift held turns the map around its middle.
function swingTo(px,py){
 const{x,y,way}=swing,far=Math.hypot(px-x,py-y);
 swing.way=far<30?null:Math.atan2(py-y,px-x);
 if(swing.way!=null&&way!=null){home=null;turnTo(turn+wrap(swing.way-way),x,y)}
}
// Let go close to north, and north goes all the way up.
const settle=(x,y)=>{if(turn&&Math.abs(turn)<NEAR)northUp(x,y,120)};
function keyTurn(way){endTurn();const a=wrap(turn+way*15*DEG);home=null;turnTo(Math.abs(a)<NEAR?0:a,...turnCenter());ann(turn?'Map turned.':'North is up.')}
$('zn').onclick=()=>{northUp(...turnCenter(),250);ann('North is up.')};
// Shift with a click would otherwise select the text of the page.
cv.addEventListener('mousedown',e=>{if(e.shiftKey){e.preventDefault();cv.focus({preventScroll:true})}});
// A map tap is handled on pointerup.  A follow-up touch click can land
// on Close, Copy or a link that appeared under that very same finger.
cv.addEventListener('touchend',e=>{if(e.cancelable)e.preventDefault()},{passive:false});
cv.onpointerdown=e=>{endTurn();cv.setPointerCapture(e.pointerId);PT.set(e.pointerId,[e.offsetX,e.offsetY]);mv=0;
 pinch=PT.size===2?{...fingers(),twist:0,held:false}:null;swing=null;
 if(e.shiftKey&&e.pointerType==='mouse'&&PT.size===1){const[x,y]=turnCenter();swing={x,y,way:null};swingTo(e.offsetX,e.offsetY)}};
cv.onpointermove=e=>{const o=PT.get(e.pointerId);
 if(!o){if(!meas&&e.pointerType==='mouse'&&s>=1.5&&canLive()){const cc=canCell(e.offsetX,e.offsetY);if(cc>=0){tip.innerHTML='<b>'+hLab(CANF[yr].v[cc%HN],1)+'</b><br>'+HDT[yr].w+'<br><span class="mut">click for details</span>';tip.style.display='block';tip.style.left=Math.min(e.offsetX+14,W-tip.offsetWidth-12)+'px';tip.style.top=Math.min(e.offsetY+14,Hh-tip.offsetHeight-12)+'px';return}}if(!meas&&s>1.5&&e.pointerType==='mouse')hover(pickIn(e.offsetX,e.offsetY),e.offsetX,e.offsetY);return}
 if(PT.size===1){if(swing)swingTo(e.offsetX,e.offsetY);else{home=null;ox+=e.offsetX-o[0];oy+=e.offsetY-o[1]}mv+=Math.abs(e.offsetX-o[0])+Math.abs(e.offsetY-o[1]);if(mv>4)tip.style.display='none';draw()}
 PT.set(e.pointerId,[e.offsetX,e.offsetY]);
 if(PT.size===2){if(pinch)twoFingers();mv=99}};
function inspectAt(px,py,tch){const ce=clusterAt(px,py,tch?9:5),i=ce>=0?-1:pickIn(px,py,tch),dt=ce<0&&i<0?dotPick(px,py,tch):null,hc=hwCell(px,py),cc=ce<0&&i<0&&!dt&&hc<0?canCell(px,py):-1,ci=ce>=0?ce:i<0?clusterAt(px,py):-1,wt=ce>=0?null:watPick(px,py,tch,i>=0||!!dt),ch=ce<0&&(!wt||wt[0]==='low')?chgPick(px,py,tch,i,dt):null;tip.style.display='none';
 if(!ch&&!wt&&ci>=0){spotCard(ci);return true}
 // A different feature replaces the cluster in the drawing, table and shared link.
 const leftSpot=selSpot>=0;
 if(leftSpot)clearSpot();
 if(ch){chgCard(ch);return true}
 if(wt){watCard(wt,px,py);return true}
 if(i>=0){const sceneChanged=leftSpot||hwSel||selDot||canSel||wSel;sel=i;hwSel=null;treeCard(i);if(sceneChanged)draw();else drawMarkers();return true}if(dt){dotCard(dt);return true}if(hc>=0){hwCard(hc,px,py);return true}if(cc>=0){if(canSel&&canSel.at===cc)closeCard();else canCard(cc,px,py);return true}if(sel>=0||card.style.display==='block')closeCard();return false}
cv.onpointerup=cv.onpointercancel=e=>{const was=PT.size;PT.delete(e.pointerId);
 if(pinch?.held)settle(pinch.x,pinch.y);else if(swing)settle(swing.x,swing.y);
 pinch=PT.size===2?{...fingers(),twist:0,held:false}:null;swing=null;
 if(mv<6&&was===1&&e.type==='pointerup'){
 if(meas){meas.push([landX(e.offsetX,e.offsetY),landY(e.offsetX,e.offsetY)]);measText();drawMarkers();return}
 if(inspectAt(e.offsetX,e.offsetY,e.pointerType!=='mouse')&&card.style.display==='block')cardBack=cv
}};
cv.onpointerleave=e=>{if(e.pointerType==='mouse'&&!PT.size)tip.style.display='none'};
cv.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(-e.deltaY*.0015),e.offsetX,e.offsetY)},{passive:false});
function panZoomKey(e,point){
 if(e.altKey||e.ctrlKey||e.metaKey)return false;
 endTurn();
 const k=e.key,step=70;
 if(k==='ArrowLeft')ox+=step;
 else if(k==='ArrowRight')ox-=step;
 else if(k==='ArrowUp')oy+=step;
 else if(k==='ArrowDown')oy-=step;
 else if(k==='+'||k==='='||k==='-'||k==='_'){
  const factor=k==='+'||k==='='?1.5:1/1.5;
  let x,y;
  if(point){
   const r=cv.getBoundingClientRect(),px=mapX(...point),py=mapY(...point);
   if(document.elementFromPoint(r.left+px,r.top+py)===cv){x=px;y=py}
  }
  e.preventDefault();zoom(factor,x,y);return true
 }else return false;
 home=null;e.preventDefault();draw();return true
}
card.addEventListener('keydown',e=>{if(e.target===card)panZoomKey(e,cardPoint)});
cv.addEventListener('keydown',e=>{if(e.altKey||e.ctrlKey||e.metaKey)return;const k=e.key;if(e.shiftKey&&(k==='ArrowLeft'||k==='ArrowRight')){e.preventDefault();keyTurn(k==='ArrowLeft'?1:-1);return}if(panZoomKey(e))return;if(k==='0')return wholeFarm();if(k==='Enter'||k===' '){e.preventDefault();if(meas){meas.push([landX(W/2,Hh/2),landY(W/2,Hh/2)]);measText();drawMarkers();return}if(!inspectAt(W/2,Hh/2,false))ann('No feature at map center.  Zoom in or pan to a tree, cluster, or layer.');return}if(k==='Escape'){if(meas){e.stopPropagation();setMeas(false)}closeCard()}});
$('zi').onclick=()=>zoom(1.6);$('zo').onclick=()=>zoom(1/1.6);$('zf').onclick=wholeFarm;$('zm').onclick=()=>setMeas(!meas);
// A watch belongs to one foreground session. A callback already queued by the
// browser can arrive after clearWatch, including after a new session starts.
let gpsSession=null,gpsWanted=false,privateView=false;
// A user can zoom in on an already visible fix without an automatic pan.
// Only an explicit return to the whole farm after stopping location clears it.
function wholeFarm(){
 dismissKey();if(selTract>=0){selTract=-1;tractPane()}closeCard();fit(ALLB,phone()?10:20);
 if(!gpsWanted)privateView=false;
}
function gpsStatus(short,text){
 const button=$('zg');
 const badge=button.querySelector('small');
 map.classList.toggle('gpsDenied',short==='Denied');
 if(!text)$('ann').textContent='Location stopped.';
 else if(badge.textContent.replace(/^±.*/, 'Current')!==short.replace(/^±.*/, 'Current'))$('ann').textContent=text;
 badge.textContent=short;
 $('gpsPeek').textContent=text===GPS_BLOCKED?'Allow location':short?'Location · '+short:'';
 button.setAttribute('aria-pressed',String(gpsWanted));
 button.title=text||'My Location';
 if($('gpsStatus').textContent!==text){
  $('gpsStatus').textContent=text;
  $('gpsFull').textContent=short==='Denied'||text===GPS_BLOCKED?'Allow location in browser settings.':text;
  // A transient notice hides only intersecting badges in the compact view.
  // Full tract names in other layouts keep the existing home fit.
  if(text&&home!=null&&!meas&&!compactTractBadges()&&document.body.classList.contains('full')){
   const r=$('gpsFull').getBoundingClientRect(),box=map.getBoundingClientRect();
   if(D.tracts.some(t=>{
    const x=box.left+mapX(t.x,t.y),y=box.top+mapY(t.x,t.y);
    return coversLabel(r,x,y);
   }))fit(ALLB,home);
  }
 }
 refreshTractBadges();
}
function endGps(){
 const session=gpsSession;
 gpsSession=null;
 if(session){
  clearTimeout(session.timer);
  if(session.watch!=null)navigator.geolocation.clearWatch(session.watch);
  if(session.permission)session.permission.removeEventListener?.('change',session.onPermission);
 }
 gps=null;
 drawMarkers();
}
function gpsErrorField(error,key){
 // A missing or unreadable error means location is unavailable, never permission denied.
 try{return error?.[key]}catch{return}
}
// iPhone Safari can answer "denied" while its own question is still on screen, so that first answer is only a doubt.
const GPS_LOOKING='Looking for your location…',GPS_DOUBT=8000;
const gpsDoubt=session=>session.permission?.state==='denied'&&session.latest===-Infinity;
const GPS_BLOCKED='Location may be blocked.\u00a0 Allow it in your browser settings.';
function gpsWait(session,ms){
 clearTimeout(session.timer);
 session.timer=setTimeout(()=>{
  if(gpsSession===session&&!gps)gpsStatus('Waiting',gpsDoubt(session)?GPS_BLOCKED:'Still looking for your location…');
 },ms);
}
function gpsError(session,code){
 if(gpsSession!==session)return;
 if(code===1){
  gpsWanted=false;
  endGps();
  gpsStatus('Denied','Location access is blocked.\u00a0 Allow it in your browser settings, then tap My Location to retry.');
  return;
 }
 gps=null;
 clearTimeout(session.timer);
 gpsStatus('Waiting',gpsDoubt(session)?GPS_BLOCKED:code===3?'Location timed out.\u00a0 Waiting for a new fix.':'Location unavailable.\u00a0 Waiting for a new fix.');
 drawMarkers();
}
function ageGps(session){
 if(gpsSession!==session||!gps)return;
 clearTimeout(session.timer);
 // Elapsed time keeps expiring fixes through a clock rollback.  Wall time
 // also covers devices that suspend their monotonic clock while asleep.
 const age=Math.max(0,Date.now()-gps.time,Math.floor(performance.now()-gps.fixAt));
 if(age>=30000){
  gps=null;
  gpsStatus('Waiting','Last location expired.\u00a0 Waiting for a new fix.');
 }else{
  const fresh=age<=5000,last=age>15000;
  gps.last=last;
  const label=fresh?'Current location':last?'Last location (over 15 seconds old)':'Recent location (over 5 seconds old)';
  const feet=gps.acc/0.3048;
  const accuracy=Number.isFinite(feet)?fmt(feet)+' ft':'unavailable';
  const position=gps.tract>=0?' · Tract '+(gps.tract+1)+' on map':gps.inside?' · outside tract outlines':' · outside mapped tract bounds';
  const precision=gps.acc>30?' · approximate':'';
  gpsStatus(fresh?(feet<1000?'±'+fmt(feet)+' ft':'±1k+ ft'):last?'Last':'Recent',
   label+' · estimated radius '+accuracy+precision+position);
  const next=fresh?5001:last?30000:15001;
  session.timer=setTimeout(()=>ageGps(session),next-age);
 }
 drawMarkers();
}
// Read the browser's position once.  Only validated numbers may affect the watch or map.
function readPosition(p){
 try{
  if(!p||typeof p!=='object')return;
  const {coords,timestamp:time}=p;
  if(!coords||typeof coords!=='object')return;
  const {latitude,longitude,accuracy}=coords;
  if(![latitude,longitude,accuracy,time].every(Number.isFinite)||Math.abs(latitude)>90||
     Math.abs(longitude)>180||accuracy<0||time<0)return;
  return {latitude,longitude,accuracy,time}
 }catch{return} // A browser position getter may be unavailable.
}
function receiveGps(session,p){
 if(gpsSession!==session)return;
 const fix=readPosition(p);
 if(!fix)return;
 const {latitude,longitude,accuracy,time}=fix,now=Date.now(),tick=performance.now();
 const clockOffset=now-tick;
 // After a wall-clock rollback, older and newer timestamps can overlap.
 // Start an uncached watch so queued callbacks from the old clock cannot be reused.
 if(clockOffset+1000<session.clockOffset){
  endGps();startGps(false);return
 }
 session.clockOffset=Math.max(session.clockOffset,clockOffset);
 if(time<=session.latest||time<session.earliest||time>now+1000||now-time>=30000)return;
 const [x,y]=toXY(latitude,longitude);
 if(!Number.isFinite(x)||!Number.isFinite(y))return;
 session.latest=time;
 privateView=true;
 const inside=x>=ALLB[0]&&x<=ALLB[2]&&y>=ALLB[1]&&y<=ALLB[3];
 gps={x,y,acc:accuracy,time,fixAt:tick-Math.max(0,now-time),inside,last:false,tract:inside?tractAt(x,y):-1};
 // Check the requested camera before laying out the new location status.
 // Wait for a fresh in-bounds fix and a clear spot.  User navigation cancels the request.
 const c=session.center;
 const reveal=c&&now-time<=5000&&!meas&&inside&&sameCamera(c);
 ageGps(session);
 if(reveal&&uncoverPoint(mapX(x,y),mapY(x,y),true))session.center=null;
}
function startGps(center){
 if(!gpsWanted||gpsSession||document.hidden)return;
 if(!navigator.geolocation){
  gpsWanted=false;
  gpsStatus('Off','Location is unavailable in this browser.');
  return;
 }
 const now=Date.now();
 if(center)endTurn();
 const session={watch:null,timer:null,permission:null,latest:-Infinity,earliest:now-(center?5000:0),clockOffset:now-performance.now(),center:center?[ox,oy,s,turn]:null};
 gpsSession=session;
 gpsStatus('Finding',GPS_LOOKING);
 gpsWait(session,20000);
 if(navigator.permissions?.query){
  Promise.resolve().then(()=>navigator.permissions.query({name:'geolocation'})).then(permission=>{
   if(gpsSession!==session)return;
   session.permission=permission;
   session.onPermission=()=>{
    if(permission.state==='denied')gpsError(session,1);
    else if(!gps){gpsStatus('Finding',GPS_LOOKING);gpsWait(session,20000)}
   };
   permission.addEventListener?.('change',session.onPermission);
   // Only the watch's own error, or a later change, ends the session.
   if(gpsDoubt(session))gpsWait(session,GPS_DOUBT);
  }).catch(()=>{}); // Browsers without this permission descriptor still report watch errors.
 }
 try{
  const id=navigator.geolocation.watchPosition(p=>receiveGps(session,p),e=>gpsError(session,gpsErrorField(e,'code')),
   {enableHighAccuracy:true,maximumAge:center?5000:0,timeout:20000});
  if(gpsSession===session)session.watch=id;
  else navigator.geolocation.clearWatch(id);
 }catch(error){
  const name=gpsErrorField(error,'name');
  if(name==='SecurityError'||name==='NotAllowedError'){gpsError(session,1);return}
  gpsWanted=false;endGps();gpsStatus('Retry','Location could not start.\u00a0 Tap My Location to retry.');
 }
}
$('zg').onclick=()=>{
 if(gpsWanted){gpsWanted=false;endGps();gpsStatus('','');return}
 gpsWanted=true;startGps(true);
};
function pauseGps(){
 if(!gpsWanted)return;
 endGps();
 gpsStatus('Paused','Location paused while the map is hidden.');
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseGps();else startGps(false)});
window.addEventListener('pagehide',pauseGps);
window.addEventListener('pageshow',()=>startGps(false));

// ---- one choice of year drives the photo, trees, shading, figures and legend.  A new flight is added here and in LAYERS.
const YEARS={dec:{name:'December 2026'},feb:{name:'February 2026',why:'The photo is smeared in places, and dark where it is missing.'},jan:{name:'January 2022'}};
function photoResolution(o){
 if(o.id==='p2024'||o.id==='p2018a'){
  const source='The original photos have 6-inch pixels.\u00a0 This map shows 20 cm per pixel, about 8 inches.';
  return source+(o.id==='p2024'?'\u00a0 The flight date for each tract is unknown.':'\u00a0 The state’s source tiles over these tracts are dated January 23, 2018.')
 }
 if(o.id==='p1984')return 'The original scan shows about 2.5 feet per pixel.\u00a0 This map shows about 3.3 feet per pixel.';
 return 'Each pixel of the original photo covers '+o.px+(o.px.includes('ground')?'':' on the ground')+'.'
}
D.old.forEach(o=>YEARS[o.id]={name:o.name,old:o,why:o.when+'\u00a0 '+photoResolution(o)+'\u00a0 '+(o.sat?'It is too coarse to show single trees, paths or ponds.  The colors are not natural, because this satellite did not record blue light.':DOTS[o.id]&&DOTS[o.id].pine.length?'Single pines can be counted only inside the outline.':onlyTot(o.id)?'Its pines were counted in sample squares and were not marked one by one.':'Single trees in this photo are not reliable.')+'  Use it to see how the stands, clearings and ponds changed.'+(o.fc?'  In false color, living plants look red or purple, not green.':'')});
HDS.forEach(h=>YEARS[h.id]={name:'heights, '+h.w});
const HAS=id=>id==='dec'||!!RD[id]||!!AREAS[id]||!!DOTS[id]||!!HDT[id],SHORT=id=>YEARS[id].name+(OLD[id]&&OLD[id].fc?', False Color':'');
function dateField(name,label,options,compact){
 const choices=options.map(k=>'<option value="'+k+'">'+(k?SHORT(k):'')+'</option>').join('');
 const face=compact?'<span class="dateFace" aria-hidden="true"><span class="dateCaption"></span><span class="dateValue"></span></span>':'<span>'+label+'</span>';
 return '<label'+(compact?' class="dateChoice"':'')+'>'+face+'<select data-s="'+name+'" aria-label="'+label+' date">'+choices+'</select></label>';
}
const dates=(compact=false)=>dateField('photo','photo',D.order,compact)+dateField('ov','overlay',['',...D.order.filter(HAS),...HDS.map(h=>h.id)],compact)+'<button class="po" data-po></button>';
function setOverlayDate(id){restoreOverlays();ov=id;canPick(ov);refresh()}
function bindDates(r){r.querySelectorAll('select[data-s]').forEach(e=>e.onchange=()=>{if(e.dataset.s==='photo')setPhoto(e.value);else setOverlayDate(e.value)})}
// the overlay follows the photo until another date is picked; its first choice always leads back
function syncDateFace(select){
 const face=select.parentElement.querySelector('.dateFace');
 if(!face)return;
 const isPhoto=select.dataset.s==='photo',id=select.value;
 face.querySelector('.dateCaption').textContent=isPhoto?(OLD[id]?.fc?'False Color':'Photo'):(HDT[id]?'Height Overlay':'Overlay');
 const name=id?YEARS[id].name.replace(/^heights, /,''):'';
 face.querySelector('.dateValue').textContent=!isPhoto&&hid?'Hidden':id?name.replace(/^(January|February|March|April|May|June|July|August|September|October|November|December)(?= )/,month=>month.slice(0,3)):(HAS(photo)?'Same Date':'No Overlay');
}
function syncDates(){
 document.querySelectorAll('select[data-s=photo]').forEach(e=>{e.value=photo;syncDateFace(e)});
 document.querySelectorAll('select[data-s=ov]').forEach(e=>{
  e.options[0].textContent=ov||HAS(photo)?'same as photo':'no overlay for this date';
  if(hid)e.setAttribute('aria-describedby','hiddenOverlays');else e.removeAttribute('aria-describedby');
  e.value=ov;e.classList.toggle('off',!!hid||!HAS(yr));syncDateFace(e);
 });
 boxFit()
}
function boxFit(){
 map.style.setProperty('--pw',boxW()+'px');
 map.style.setProperty('--ph',boxH()+'px');
 syncControlHeights();
}
function syncControlHeights(){
 const stack=$('tl'),dates=$('ph'),note=$('phn');
 if(!stack.offsetHeight)return;
 // A 94 px button fits below the date note.  Leave 10 px for font differences,
 // then use the side-by-side layout when larger text needs more room.
 stack.classList.toggle('largeRetry',photoAlert.parentNode===stack&&photoAlert.offsetWidth>104);
 // A late warning can move the key, but it must never move the ground under a tap.
 const stable=Math.max(dates.offsetTop+dates.offsetHeight,note.offsetTop+note.offsetHeight);
 map.style.setProperty('--date-height',stable+'px');
 map.style.setProperty('--tl',stack.offsetHeight+'px');
 refreshTractBadges();
 holdCardPoint();
}
// Defer changes to the parent map until the next frame after a font or layout change.
const controlResize=new ResizeObserver(()=>requestAnimationFrame(syncControlHeights));
for(const id of ['tl','ph','phn','photoState','msg','gpsFull'])controlResize.observe($(id));
// On a phone on its side Full Screen stands beside the Key button, however wide its word is.
new ResizeObserver(()=>{const key=$('ml');if(key.offsetWidth&&key.classList.contains('min'))map.style.setProperty('--key',key.offsetWidth+'px')}).observe($('ml'));
function setPhoto(id){
 if(photo!==id){
  for(const k in wideIm)if(wideIm[k].again){wideStop(wideIm[k]);delete wideIm[k]}else wideIm[k].tries=0;
  forgetPhoto(photo);photoStatus();detailCue(0);
  cv.setAttribute('aria-busy','false');
  if(say.w){say.w='';hush()}
 }
 photo=id;tilesOf(id);refresh(true);
}
function refresh(refit=false){const was=yr;yr=ov||photo;svClear();if(svOn)svLoad();if(AREAS[yr]&&areasOn)oldLoad(yr);dotLoad(yr);carLoad(yr);if(was!==yr)canAgain();if(canOn)canLoad(yr);
 if(was!==yr){sel=-1;selDot=null;clearSpot();hwSel=null;canSel=null;wSel=null;card.style.display='none';cardPoint=null;cardCamera=null;positionPhotoAlert();tip.style.display='none'}
 const alone=OLD[photo]&&OLD[photo].b&&onlyT(photo),nt=HDT[yr]?(canLive()?'The canopy heights are from '+HDT[yr].w+'.':canOn?(canAt(yr)===1?'':'The canopy heights for '+HDT[yr].w+' could not be loaded.'):hid&&hid.has('can')?'':'The canopy height layer is off.  Turn it on under Layers.'):!OV.some(o=>!['topo','water','lines'].includes(o.g)&&live(o))?(hid||HAS(yr)?'':'No overlay for this date.'):svOn&&!isDec()&&BYO.surv.has()?'The dots are pines seen in '+SV2.from+', marked by what was at each spot in '+svWhen()+'.':yr==='dec'?(photo==='dec'?'':'The dots are from December 2026.'):RD[yr]?(yr==='jan'&&dotAny()?'Large marks track December 2026 dead pines.\u00A0 Yellow and violet show 2022 trees.':'Colors show December 2026 trees as seen in '+RD[yr].when+'.\u00A0 Not a count for that date.'):AREAS[yr]?(photo===yr?'':'The '+[areasOn&&'areas',dotAny()&&'dots',carLive()&&'rings'].filter(Boolean).join(', ').replace(/, (?=[^,]*$)/,' and ')+' are from '+YEARS[yr].name+'.').replace('The  are','The overlay is'):onlyT(yr)?(photo===yr?'':'The dots are from '+YEARS[yr].name+' and cover Tract 3 only.'):onlyTot(yr)&&carBoth()?(photo===yr?'':'The rings are pines seen before and after '+YEARS[yr].name+'.'):'No overlay for this date.';
 $('phn').textContent=nt+(alone?(nt?'\u00a0 ':'')+'This photo covers Tract 3 only.':'');
 sumPane();layPane();tractPane();legend();syncDates();
 // The date note can change the map height as soon as a layer loads.
 // Update the canvas in the same frame so a later resize cannot shift a tap.
 if(W&&map.clientHeight!==Hh&&!matchMedia('print').matches&&!map.classList.contains('printing'))size();
 // A layer switch must not move the map between before/after views.
 if(home!=null&&!meas&&(refit||was!==yr))fit(ALLB,home);else draw()}
$('ph').innerHTML=dates(true);bindDates($('ph'));

// ---- side panel
const TABS=[['sum','Summary'],['lay','Layers'],['spots','Clusters'],['tracts','Tracts'],['help','Help']];
function tab(id){TABS.forEach(t=>{$('p-'+t[0]).classList.toggle('on',t[0]===id);const button=$('t-'+t[0]);button.setAttribute('aria-selected',t[0]===id?'true':'false');button.tabIndex=t[0]===id?0:-1});if(phone()&&scrollY>map.offsetHeight)scrollTo(0,map.offsetHeight)}
// A tab the reader picks while the sheet is less than half lifted lifts it all the way, as the handle does.
const pickTab=id=>{tab(id);if(peekView.matches&&scrollY<map.offsetHeight/2)scrollTo(0,map.offsetHeight)};
$('tabs').innerHTML=TABS.map(t=>'<button role="tab" id="t-'+t[0]+'" aria-controls="p-'+t[0]+'" data-t="'+t[1]+'">'+t[1]+'</button>').join('');
TABS.forEach((t,i)=>{const b=$('t-'+t[0]);$('p-'+t[0]).setAttribute('aria-labelledby',b.id);b.onclick=()=>pickTab(t[0]);b.onkeydown=e=>{let j=-1;if(e.key==='ArrowRight')j=(i+1)%TABS.length;else if(e.key==='ArrowLeft')j=(i-1+TABS.length)%TABS.length;else if(e.key==='Home')j=0;else if(e.key==='End')j=TABS.length-1;if(j>=0){e.preventDefault();const n=$('t-'+TABS[j][0]);pickTab(TABS[j][0]);n.focus()}}});
const activeTab=()=>$('tabs').querySelector('[aria-selected=true]');
function readingOrder(){
 positionPhotoAlert();
 const panel=$('side'),app=$('app'),active=document.activeElement;
 const first=compactView.matches?map:panel;
 if(app.firstElementChild!==first){
  if(compactView.matches)app.append(panel);else app.prepend(panel);
  if(panel.contains(active))(active.getClientRects().length?active:activeTab())?.focus({preventScroll:true})
 }
 $('zl').setAttribute('aria-label',compactView.matches?'Map Layers and Zoom':'Map Layers');
 clearControls()
}
matchMedia('(max-height:500px)').addEventListener('change',positionPhotoAlert);
slimView.addEventListener('change',positionPhotoAlert);
compactView.addEventListener('change',readingOrder);readingOrder();
// The five tab names share one row on a phone.  Where a wide font leaves less than about a space between two of them, the row gives way a little.  Larger text that has no room even then keeps its size and wraps.
function fitTabs(){
 const tabs=$('tabs'),names=[...tabs.children];
 const crowded=()=>{
  const c=getComputedStyle(tabs),room=tabs.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight);
  return room-names.reduce((w,b)=>w+b.getBoundingClientRect().width,0)<(names.length-1)*.3*parseFloat(getComputedStyle(names[0]).fontSize)
 };
 tabs.classList.remove('tight');
 if(crowded()){tabs.classList.add('tight');if(crowded())tabs.classList.remove('tight')}
}
// Large text can make the header taller than three fifths of the screen.  Then only its tabs stay over the text, and the title row scrolls away.
const navStays=()=>{const all=$('panelNav').offsetHeight;return phone()&&all>document.documentElement.clientHeight*.6?all-$('tabs').offsetTop:all};
function fitNav(){
 const stays=navStays();
 $('side').style.setProperty('--nav-top',stays-$('panelNav').offsetHeight+'px');
 $('side').style.setProperty('--panel-nav-height',stays+'px')
}
fitTabs();
const tabFit=new ResizeObserver(()=>requestAnimationFrame(fitTabs));
for(const e of [$('tabs'),...$('tabs').children])tabFit.observe(e);
new ResizeObserver(fitNav).observe($('panelNav'));
addEventListener('resize',fitNav);
// Large text can leave less than one line of the title under the map.  Part of a word looks like a mistake, so only the handle shows there until the page is scrolled.  Screen readers find the title either way.
function fitTitle(){
 const words=document.createRange();words.selectNodeContents($('top').querySelector('h1'));
 const line=words.getClientRects()[0];
 document.body.classList.toggle('handleOnly',phone()&&scrollY<=0&&!!line&&line.bottom+scrollY>document.documentElement.clientHeight+1)
}
const titleFit=new ResizeObserver(fitTitle);
for(const e of [map,$('panelNav')])titleFit.observe(e);
addEventListener('resize',fitTitle);
// The foot controls and a card sit above the strip of headline numbers, so they follow when it changes size.
new ResizeObserver(clearControls).observe($('peekFigures'));
function focusMap(){
 if(phone())scrollTo(0,0);
 cv.focus({preventScroll:true})
}
// The handle lifts the sheet over the map and folds it back to its peek.
const sheetHandle=$('sheetHandle');let pull=null;
// Focus scrolls a handle that is partly below the screen into view.  That little is not a lifted sheet.
const sheetLifted=()=>phone()&&scrollY>sheetHandle.offsetHeight;
sheetHandle.onclick=e=>{
 const after=pull?.by&&e.timeStamp-pull.end<500;pull=null;
 if(e.detail&&after)return;   // the end of a pull is not a tap, but a later click with no touch before it, as from a screen reader, is one
 if(sheetLifted())return focusMap();
 scrollTo(0,map.offsetHeight);
 activeTab()?.focus({preventScroll:true})
};
// A pull on the handle moves the sheet with the finger, and it goes on to its peek or all the way up when let go.
sheetHandle.addEventListener('pointerdown',e=>{
 if(pull&&!pull.done&&sheetHandle.hasPointerCapture(pull.id))return;   // a second finger does not take the pull over
 pull=null;
 if(!peekView.matches||e.button)return;
 pull={id:e.pointerId,y:e.clientY,from:Math.min(scrollY,map.offsetHeight),by:0};
 sheetHandle.setPointerCapture(e.pointerId)
});
sheetHandle.addEventListener('pointermove',e=>{
 if(pull?.id!==e.pointerId||pull.done)return;
 const by=pull.y-e.clientY,top=map.offsetHeight;
 // with the text open there is nothing further up, so only a pull down counts
 if(!pull.by&&(Math.abs(by)<8||by>0&&scrollY>=top))return;
 pull.by=by||1;scrollTo({top:Math.max(0,Math.min(top,pull.from+by)),behavior:'instant'})
});
for(const type of ['pointerup','pointercancel'])sheetHandle.addEventListener(type,e=>{
 if(pull?.id!==e.pointerId||pull.done)return;
 pull.done=true;pull.end=e.timeStamp;
 if(!pull.by)return;
 const top=map.offsetHeight,up=Math.abs(pull.by)<40?pull.from>top/2:pull.by>0;
 scrollTo({top:up?top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
});
// On small screens the reading panel can cover controls that still have
// viewport coordinates inside the sticky map.
map.addEventListener('focusin',e=>{
 if(phone()&&scrollY>0&&e.target.matches(':focus-visible')&&!document.body.classList.contains('full')){
  const control=e.target.getBoundingClientRect();
  if(control.bottom>$('side').getBoundingClientRect().top)scrollTo({top:0,behavior:'instant'})
 }
});
$('skipMap').onclick=e=>{e.preventDefault();dismissKey();tpSet(false);focusMap()};
$('skipDetails').onclick=e=>{e.preventDefault();dismissKey();tpSet(false);activeTab()?.focus()};
// ---- on a wide screen a divider on the panel's right edge sets its width.  The width is kept on this device and
// pulled inside its limits when the window changes.  "Wider for reading" is one more width inside the same limits.
const SIDE_MIN=280,SIDE_HOME=330,SIDE_STEP=16,SIDE_KEY='farm-side-width',sideGrip=$('sideGrip');
let sideW=(()=>{try{const v=parseFloat(localStorage.getItem(SIDE_KEY));return v>=SIDE_MIN?v:SIDE_HOME}catch(e){return SIDE_HOME}})();
const sideMax=()=>Math.max(SIDE_MIN,Math.floor(innerWidth/2)),sideClamp=w=>Math.round(Math.max(SIDE_MIN,Math.min(sideMax(),w)));
function sideApply(){
 const wide=document.body.classList.contains('wide'),w=sideClamp(wide?Math.min(760,innerWidth*.66):sideW);
 $('side').style.setProperty('--side-w',w+'px');
 sideGrip.setAttribute('aria-valuemin',SIDE_MIN);sideGrip.setAttribute('aria-valuemax',sideMax());sideGrip.setAttribute('aria-valuenow',w);sideGrip.setAttribute('aria-valuetext',w+' pixels');
 return w}
const sideSave=()=>{try{localStorage.setItem(SIDE_KEY,String(sideW))}catch(e){}};
const sideSet=w=>{sideW=sideClamp(w);sideSave();return sideApply()};
// a move starts from the width on screen, which stays on screen, and leaves "wider for reading"
function sideManual(){const now=sideClamp(parseFloat(getComputedStyle($('side')).width));sideW=now;if(document.body.classList.contains('wide'))wideSet(false);return sideApply()}
sideGrip.addEventListener('keydown',e=>{
 const k=e.key;let w=null;
 if(k==='ArrowRight')w=sideManual()+SIDE_STEP;else if(k==='ArrowLeft')w=sideManual()-SIDE_STEP;
 else if(k==='Home')w=SIDE_MIN;else if(k==='End')w=sideMax();else if(k==='Enter')w=SIDE_HOME;
 if(w===null)return;
 e.preventDefault();sideSet(w)});
sideGrip.addEventListener('dblclick',()=>{sideManual();sideSet(SIDE_HOME)});
let sideGrab=0;
sideGrip.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button!==0)return;sideManual();sideGrab=e.clientX-$('side').getBoundingClientRect().right;sideGrip.setPointerCapture(e.pointerId);sideGrip.focus();e.preventDefault()});
sideGrip.addEventListener('pointermove',e=>{if(!sideGrip.hasPointerCapture(e.pointerId))return;sideW=sideClamp(e.clientX-sideGrab-$('side').getBoundingClientRect().left);sideApply()});
sideGrip.addEventListener('lostpointercapture',sideSave);
addEventListener('resize',sideApply);
const wideSet=w=>{const b=$('wide'),t=w?'make this panel narrower':'make this panel wider for reading';document.body.classList.toggle('wide',w);b.title=t;b.setAttribute('aria-label',t);b.setAttribute('aria-pressed',w);sideApply()};wideSet(false);$('wide').onclick=()=>wideSet(!document.body.classList.contains('wide'));
// ---- the text slides over the map on phones; full screen is done with CSS because iPhone Safari limits the browser's own
const EXPAND='<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>Full Screen',SHRINK='<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>Exit Full Screen';
// One turn of the phone can arrive as several changes of size.  Judge them all by the view the person left:
// turning back returns it, and a farm that was all in view is fitted again if the turn would cut it off.
// So is a view the person moved themself, if the turn would leave the farm mostly out of sight.  A view closer
// than the whole farm, where the farm was bigger than the map they left, is theirs to keep, and so is a small farm that still shows whole.
// A change of text size changes a phone's width with no turn:  a view of the whole farm is fitted to the new size,
// and going back returns it.  A closer view, and a change of height alone, stay as they are.
// The map keeps its angle through all of this.
const farmShows=()=>{const b=turnedBox(ALLB,ALLP);return b[0]*s+ox>=0&&b[1]*s+oy>=0&&b[2]*s+ox<=W&&b[3]*s+oy<=Hh};
const closer=v=>{const b=turnedBox(ALLB,ALLP);return(b[2]-b[0])*s>v.w||(b[3]-b[1])*s>v.h};
// The share of the farm, or of the free part of the map when that is the smaller, where the two overlap.
const farmShare=()=>{const b=turnedBox(ALLB,ALLP),i=ins(),across=(a,z,o,l,h)=>Math.max(0,Math.min(z*s+o,h)-Math.max(a*s+o,l));
 return across(b[0],b[2],ox,i.l,W-i.r)*across(b[1],b[3],oy,i.u,Hh-i.b)/Math.min((b[2]-b[0])*(b[3]-b[1])*s*s,(W-i.l-i.r)*(Hh-i.u-i.b))};
const screenSize=()=>[document.documentElement.clientWidth,document.documentElement.clientHeight];
let leftView=null,screenWas=screenSize();
function keepView(w,h){
 const v=leftView,[a,b]=screenSize(),shifted=[ox+(W-w)/2,oy+(Hh-h)/2,s];
 // The keyboard, Safari's bars and Full Screen change the height alone.  Only a turn swaps the long side.
 const turned=a!==v.screen[0]&&a>b!==v.screen[0]>v.screen[1];
 ox=v.x+(W-v.w)/2;oy=v.y+(Hh-v.h)/2;s=v.s;
 if(v.whole&&turned&&!farmShows()){
  [ox,oy,s]=shifted;
  if(!farmShows()){fit(ALLB,phone()?10:20);home=null;return true}
 }else if(v.whole&&!turned&&a!==v.screen[0]&&phone()&&W!==v.w){fit(ALLB,phone()?10:20);home=null;return true}
 else if(turned&&!farmShows()&&selTract<0&&card.style.display!=='block'&&!closer(v)&&farmShare()<.5){fit(ALLB,phone()?10:20);home=null;return true}
}
function resized(){
 if(matchMedia('print').matches||map.classList.contains('printing'))return;
 legend();covers();
 const w=W,h=Hh;
 if(map.clientWidth===w&&map.clientHeight===h)return;
 endTurn();
 // Keep an automatically placed tree or cluster visible across successive rotations.
 // A user who deliberately panned or zoomed keeps their own center instead.
 const anchored=cardCamera&&sameCamera(cardCamera);
 // size() synchronizes the controls before the new center is known.
 // Suspend the old anchor until the canvas and camera agree.
 if(anchored)cardCamera=null;
 if(!leftView||!sameCamera(leftView.at))leftView={x:ox,y:oy,s,w,h,whole:farmShows(),screen:screenWas};
 screenWas=screenSize();
 size();
 if(home!=null||!moved){leftView=null;fit(ALLB,phone()?10:20)}
 else{
  if(keepView(w,h)||anchored)revealCardPoint();
  leftView.at=[ox,oy,s,turn];
  draw()
 }
}
let backTo=0;function setFull(v){keyMin=true;if(v)backTo=scrollY;document.body.classList.toggle('full',v);$('full').innerHTML=v?SHRINK:EXPAND;$('full').setAttribute('aria-pressed',v);$('full').setAttribute('aria-label',v?'Exit Full Screen':'Full Screen');resized();if(!v)scrollTo(0,Math.min(backTo,map.offsetHeight))}
$('full').innerHTML=EXPAND;$('full').setAttribute('aria-label','Full Screen');$('full').onclick=()=>setFull(!document.body.classList.contains('full'));
$('tp').innerHTML='<div class="th"><h2>Map Layers</h2><select id="layerSection" aria-label="Layer Section">'+GROUPS.map(([id,name])=>'<option value="'+id+'">'+name+'</option>').join('')+'</select><div class="nav" role="group" aria-label="go to">'+GROUPS.map(g=>'<button data-go="'+g[0]+'">'+g[1].split(' ')[0]+'</button>').join('')+'</div><button class="x" aria-label="close">&times;</button></div><div class="sheetZoom" role="group" aria-label="Map Zoom"><button data-zoom="in">Zoom In</button><button data-zoom="out">Zoom Out</button></div><div class="ovs" data-h="h3"></div>';navAt('trees');
$('layerSection').onchange=e=>goLayer(e.target.value);
$('tp').querySelectorAll('[data-zoom]').forEach(button=>button.onclick=()=>{
 const {l,u,r,b}=ins();
 const spot=D.spots[selSpot];
 zoom(button.dataset.zoom==='in'?1.6:1/1.6,spot?mapX(spot.x,spot.y):(l+W-r)/2,spot?mapY(spot.x,spot.y):(u+Hh-b)/2)
});
$('p-lay').innerHTML='<h1>Map Layers</h1><div class="dates">'+dates()+'</div><button class="btn onmap" data-open>Change These on the Map</button><button type="button" class="btn" id="comparePhotos" aria-haspopup="dialog">Compare Photos</button><div class="ovs" data-h="h2"></div><div id="ln"></div>';bindDates($('p-lay'));
// Compare two photographs without changing the map's selection, overlays, or GPS state.
// The comparison has a history entry of its own, so Back closes it and leaves the map as it was.
// Closing it another way takes that entry out again, and that step back is not a choice of view.
let compareEntry=false,droppingEntry=false;
function enterCompare(){
 // While the last comparison's entry is still being taken out, this waits for that step to finish
 if(droppingEntry)return;
 try{history.pushState({compare:true},'');compareEntry=true}catch(e){/* Back leaves the page, as before. */}
}
function installComparison(){
 const dialog=$('compare'),view=$('cmpView'),canvas=$('cmpMap'),ctx=canvas.getContext('2d');
 const slide=$('cmpSlide'),warnings=$('cmpWarnings'),selectors=[$('cmpLeft'),$('cmpRight')];
 const pointers=new Map();
 let sides=[],frame=0,w=0,h=0,x=0,y=0,z=1,fit=true,drag=null,privateCamera=false;
 const request=()=>{if(dialog.open&&!frame)frame=requestAnimationFrame(render)};
 // The browser keeps the 44 px handle inside the view, so its center stops 22 px from each edge.  The line does too.
 // The handle stays inside the view, and the photos meet at its middle.  At either end one photo fills the view.
 const dividerX=()=>22+(w-44)*slide.valueAsNumber/100;
 const meetX=()=>slide.valueAsNumber<=0?0:slide.valueAsNumber>=100?w:dividerX();
 const shown=(t,left,right)=>z*(t.x-x)+w/2<right&&z*(t.x+t.w-x)+w/2>left&&
  z*(t.y-y)+h/2<h&&z*(t.y+t.h-y)+h/2>0;
 const ready=t=>t.i?.complete&&t.i.naturalWidth;
 function fetchPiece(t,src){
  const image=t.i=new Image();
  t.src=src;t.failed=false;
  function finish(ok){
   if(t.i!==image)return;
   image.onload=image.onerror=null;clearTimeout(t.timer);
   if(ok){if(t.mask)t.m=blank(image,t)}
   else {releasePiece(t);t.failed=true}
   request()
  }
  image.onload=()=>finish(true);image.onerror=()=>finish(false);
  t.timer=setTimeout(()=>finish(false),PHOTO_TIMEOUT);
  image.src=src
 }
 function side(id){
  return {id,pieces:photoPieces(id,fetchPiece)}
 }
 function setDates(a,b){
  const old=sides;
  sides=[a,b].map((id,i)=>{
   selectors[i].value=id;
   const label=selectors[i].parentElement;
   label.querySelector('span').textContent=(i?'Right':'Left')+(OLD[id]?.fc?' · False Color':' Photo');
   label.querySelector('strong').textContent=YEARS[id].name.replace(/^(January|February|March|April|May|June|July|August|September|October|November|December)(?= )/,m=>m.slice(0,3));
   return old.find(p=>p.id===id)||side(id)
  });
  for(const p of old)if(!sides.includes(p))p.pieces.forEach(releasePiece);
  $('cmpGap').hidden=!sides.some(p=>OLD[p.id]?.b);
  warnings.replaceChildren();updateSlider()
 }
 function updateSlider(){
  const ratio=Number(slide.value)/100;
  view.style.setProperty('--ratio',ratio);
  view.classList.toggle('onePhoto',ratio<=0||ratio>=1);
  w=view.clientWidth;tellShares();request()
 }
 // The spoken shares are those on the screen, so a change of size changes them too.
 function tellShares(){
  const left=w?Math.round(100*meetX()/w):slide.valueAsNumber;
  const text=left+'% '+SHORT(sides[0].id)+', '+(100-left)+'% '+SHORT(sides[1].id);
  if(slide.getAttribute('aria-valuetext')!==text)slide.setAttribute('aria-valuetext',text)
 }
 function retry(p){
  for(const t of p.pieces)if(t.failed){
   t.failed=false;
   if(!t.u)fetchPiece(t,t.src)
  }
  slide.focus({preventScroll:true});request()
 }
 function notice(p,i,failed,loading){
  const before=warnings.querySelector('[data-side="'+i+'"]');
  const label=i?'Right':'Left';
  const text=failed?label+(failed.main?' photo missing':' detail missing')+' · Retry':loading?'Loading '+label.toLowerCase()+'…':'';
  if(before?.textContent===text&&before.photo===p)return;
  before?.remove();
  if(!text)return;
  const item=document.createElement(failed?'button':'span');
  item.textContent=text;item.dataset.side=i;item.photo=p;
  if(failed)item.onclick=()=>retry(p);
  warnings.append(item)
 }
 function render(){
  frame=0;if(!dialog.open)return;
  const q=Math.min(3,window.devicePixelRatio||1);
  w=view.clientWidth;h=view.clientHeight;
  if(!w||!h)return;
  tellShares();
  if(fit){x=1008;y=940;z=Math.min((w-16)/2016,(h-16)/1880)}
  if(canvas.width!==Math.round(w*q))canvas.width=Math.round(w*q);
  if(canvas.height!==Math.round(h*q))canvas.height=Math.round(h*q);
  ctx.setTransform(1,0,0,1,0,0);
  ctx.fillStyle=BG;ctx.fillRect(0,0,canvas.width,canvas.height);
  const mid=Math.min(canvas.width,Math.round(meetX()*q));
  const X=u=>Math.round(((u-x)*z+w/2)*q),Y=v=>Math.round(((v-y)*z+h/2)*q);
  for(const [i,p] of sides.entries()){
   const l=i?mid:0,r=i?canvas.width:mid;
   const pending=[],needed=[];
   const missing=p.pieces.find(t=>t.main&&t.failed);
   const loading=p.pieces.some(t=>t.main&&!t.failed&&!ready(t));
   ctx.save();ctx.beginPath();ctx.rect(l,0,r-l,canvas.height);ctx.clip();
   // A date with partial coverage must never reveal the other photograph.
   if(OLD[p.id]?.b){
    ctx.strokeStyle='#4a5749';ctx.lineWidth=q;ctx.beginPath();
    for(let n=-canvas.height;n<canvas.width;n+=10*q){ctx.moveTo(n,canvas.height);ctx.lineTo(n+canvas.height,0)}
    ctx.stroke()
   }
   for(const t of p.pieces){
    const visible=r>l&&shown(t,l/q,r/q)&&(!t.u||(z*q>=t.at&&!(t.zoomed&&fit)));
    if(!visible){if(t.u&&t.i)releasePiece(t);continue}
    if(t.u)needed.push(t);
    if(!ready(t)){
     if(t.u&&!t.failed)pending.push(t);
     continue
    }
    const a=X(t.x),b=Y(t.y),width=X(t.x+t.w)-a,height=Y(t.y+t.h)-b;
    ctx.drawImage(t.i,a,b,width,height);
    if(t.m)ctx.drawImage(t.m,a,b,width,height)
   }
   ctx.restore();
   if(!loading&&!missing){
    const available=3-pending.filter(t=>t.i).length;
    const distance=t=>(X(t.x+t.w/2)-(l+r)/2)**2+(Y(t.y+t.h/2)-canvas.height/2)**2;
    for(const t of pending.filter(t=>!t.i).sort((a,b)=>distance(a)-distance(b)).slice(0,Math.max(0,available)))fetchPiece(t,t.u)
   }
   const failed=missing||p.pieces.find(t=>!t.u&&t.failed)||needed.find(t=>t.failed);
   notice(p,i,r>l&&failed,r>l&&loading)
  }
 }
 function move(cx,cy,scale,dx=0,dy=0){
  if(!w||!h)return;
  const min=Math.min((w-16)/2016,(h-16)/1880);
  const next=Math.max(min,Math.min(30,z*scale));
  const rect=canvas.getBoundingClientRect();
  const a=cx-rect.left-w/2,b=cy-rect.top-h/2;
  x=Math.max(0,Math.min(2016,x+(a-dx)/z-a/next));
  y=Math.max(0,Math.min(1880,y+(b-dy)/z-b/next));
  z=next;fit=false;request()
 }
 function center(scale,dx=0,dy=0){
  const rect=canvas.getBoundingClientRect();
  move(rect.left+w/2,rect.top+h/2,scale,dx,dy)
 }
 function gesture(){
  const [a,b]=pointers.values();
  return b?[(a[0]+b[0])/2,(a[1]+b[1])/2,Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1]))]:a?[...a,1]:null
 }
 // The whole separator can be dragged.  A second finger always takes over for pinch zoom.
 let divider=null;
 function nearDivider(e){
  const gap=e.clientX-canvas.getBoundingClientRect().left-dividerX();
  return Math.abs(gap)<=(e.pointerType==='mouse'?9:22)
 }
 canvas.onpointerdown=e=>{
  if(e.button!==0||pointers.size>=2||!w)return;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId,[e.clientX,e.clientY]);drag=gesture();
  divider=pointers.size===1&&nearDivider(e)?{left:e.clientX,percent:slide.valueAsNumber}:null
 };
 canvas.onpointermove=e=>{
  if(!pointers.has(e.pointerId)){
   if(!pointers.size&&e.pointerType==='mouse')canvas.classList.toggle('onDivider',nearDivider(e));
   return
  }
  pointers.set(e.pointerId,[e.clientX,e.clientY]);
  const next=gesture();
  if(divider){
   slide.valueAsNumber=divider.percent+100*(e.clientX-divider.left)/Math.max(1,w-44);
   updateSlider()
  }else move(next[0],next[1],next[2]/drag[2],next[0]-drag[0],next[1]-drag[1]);
  drag=next
 };
 canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>{
  if(!pointers.delete(e.pointerId))return;
  divider=null;drag=gesture();canvas.classList.remove('onDivider')
 };
 canvas.onwheel=e=>{e.preventDefault();move(e.clientX,e.clientY,Math.exp(-e.deltaY*.002))};
 canvas.onkeydown=e=>{
  if(e.ctrlKey||e.altKey||e.metaKey)return;
  const dir={ArrowUp:[0,48],ArrowDown:[0,-48],ArrowLeft:[48,0],ArrowRight:[-48,0]}[e.key];
  if(dir)center(1,...dir);
  else if(['+','=','-'].includes(e.key))center(e.key==='-'?1/1.6:1.6);
  else if(e.key==='0'){$('cmpFit').click()}
  else return;
  e.preventDefault()
 };
 for(const [i,select] of selectors.entries()){
  for(const id of D.order)select.add(new Option(SHORT(id),id));
  select.onchange=()=>{
   const ids=sides.map(p=>p.id);
   if(select.value===ids[1-i])ids.reverse();else ids[i]=select.value;
   setDates(...ids)
  }
 }
 slide.oninput=updateSlider;
 $('cmpSwap').onclick=()=>setDates(sides[1].id,sides[0].id);
 $('cmpFit').onclick=()=>{fit=true;request()};
 $('cmpIn').onclick=()=>center(1.6);
 $('cmpOut').onclick=()=>center(1/1.6);
 $('cmpShare').onclick=()=>{
  const q=new URLSearchParams({compare:sides.map(p=>p.id).join(','),split:slide.value});
  if(!fit&&!privateCamera&&!gpsWanted&&!privateView&&!meas){
   const area=[Math.round(x/5)*5,Math.round(y/5)*5,Number(z.toFixed(4))].join(',');
   if(comparisonArea(area))q.set('area',area);
  }
  openShare('#'+q,true)
 };
 $('cmpClose').onclick=()=>dialog.close();
 dialog.onkeydown=e=>{if(e.key==='Escape')e.stopPropagation()};
 const resize=new ResizeObserver(request);
 dialog.onclose=()=>{
  if(dialog.open)return;
  resize.disconnect();cancelAnimationFrame(frame);frame=0;
  pointers.clear();drag=divider=null;canvas.classList.remove('onDivider');
  sides.forEach(p=>p.pieces.forEach(releasePiece));sides=[];
  canvas.width=canvas.height=0;warnings.replaceChildren();
  const opener=$('comparePhotos');
  (opener.getClientRects().length?opener:cv).focus({preventScroll:true});
  // Only from its own entry:  a second step back would leave the page
  if(compareEntry&&history.state?.compare){droppingEntry=true;history.back()}
  compareEntry=false
 };
 function open(shared){
  endTurn();
  privateCamera=!!(gpsWanted||privateView||meas);
  fit=shared?!shared.area:home!=null;
  [x,y,z]=shared?(shared.area||[1008,940,1]):[landX(W/2,Hh/2),landY(W/2,Hh/2),s];
  w=h=0;
  slide.value=shared?shared.split:'50';
  const other=photo==='dec'?'jan':'dec';
  dialog.showModal();resize.observe(view);
  if(!shared)enterCompare();
  setDates(...(shared?shared.dates:[photo==='dec'?other:photo,photo==='dec'?photo:other]));
  slide.focus({preventScroll:true})
 }
 $('comparePhotos').onclick=()=>open();
 return open
}
const openComparison=installComparison();
function comparisonArea(raw){
 if(!raw||!/^-?\d+,-?\d+,\d+(?:\.\d+)?$/.test(raw))return null;
 const [x,y,z]=raw.split(',').map(Number);
 return x>=-2016&&x<=4032&&y>=-1880&&y<=3760&&z>=.05&&z<=30?[x,y,z]:null
}
const covers=()=>{const c=ins();map.style.setProperty('--sc',c.b+'px');map.style.setProperty('--sr',c.r+'px');refreshTractBadges();return c};let listAt=0,sheetClusterShift=null;
// on a phone the panel is a sheet at the bottom, or at the right when held sideways.  The map moves so the same ground stays in the part that shows.
function tpSet(v){
 if(v)dismissKey();
 const t=$('tp'),L=t.querySelector('.ovs');
 if(t.classList.contains('on')===v){boxFit();return}
 endTurn();
 if(v){
  tip.style.display='none';
  if(phone()){
   if(selSpot<0)closeCard();
   if(scrollY)scrollTo(0,0);
  }
 }else{
  listAt=L.scrollTop;letGo();
 }
 const before=ins();
 t.classList.toggle('on',v);
 document.body.classList.toggle('sheet',v);
 positionPhotoAlert();
 $('zl').setAttribute('aria-expanded',v);
 if(v){ovSync();L.scrollTop=listAt}
 boxFit();
 const after=covers();
 const nextX=(before.r-after.r)/2,nextY=(before.b-after.b)/2;
 if(home!=null){
  sheetClusterShift=null;
  if(nextX||nextY)fit(ALLB,home);
  return;
 }
 ox+=nextX;oy+=nextY;
 if(v&&phone()&&selSpot>=0){
  // Keep the selected number in the space between the date box and sheet.
  const spot=D.spots[selSpot],pad=16;
  const shift=(point,low,high)=>low<=high?Math.max(low,Math.min(point,high))-point:0;
  const dx=shift(mapX(spot.x,spot.y),after.l+pad,W-after.r-pad);
  const dy=shift(mapY(spot.x,spot.y),after.u+pad,Hh-after.b-pad);
  sheetClusterShift=[dx,dy,W,Hh];
  ox+=dx;oy+=dy;
 }else if(!v&&sheetClusterShift){
  // Undo the temporary pan and preserve any zoom or drag applied in the sheet.
  const [dx,dy,width,height]=sheetClusterShift;
  sheetClusterShift=null;
  ox-=dx;oy-=dy;
  if(selSpot>=0&&phone()&&(width!==W||height!==Hh))revealCardPoint();
 }
 draw()
}
$('tp').querySelector('.ovs').addEventListener('scroll',e=>{const L=e.target,y=L.getBoundingClientRect().top+60;let g='trees';if(L.scrollTop+L.clientHeight>=L.scrollHeight-2&&L.scrollTop>0)return;L.querySelectorAll('section').forEach(q=>{if(q.getBoundingClientRect().top<=y)g=q.dataset.g});navAt(g)},{passive:true});
$('zl').onclick=e=>{tpSet(!$('tp').classList.contains('on'));if(!e.detail&&$('tp').classList.contains('on'))($('layerSection').offsetWidth?$('layerSection'):$('tp').querySelector('.nav button')).focus({preventScroll:true})};$('tp').querySelector('.x').onclick=()=>{tpSet(false);$('zl').focus({preventScroll:true})};
$('tp').addEventListener('wheel',e=>e.stopPropagation(),{passive:true});$('tp').addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();tpSet(false);$('zl').focus({preventScroll:true})}});
// an open window takes Escape for itself, so a measurement or a panel behind it stays.  Share without a modal window has to be closed here
addEventListener('keydown',e=>{if(e.key==='Escape'&&!modalOpen()){if(shareDialog.hasAttribute('open'))closeShare();else if(card.style.display==='block'&&card.contains(document.activeElement)){e.stopPropagation();closeCard()}else if($('tp').classList.contains('on')){tpSet(false);$('zl').focus({preventScroll:true})}else if(meas){setMeas(false);$('zm').focus({preventScroll:true})}else if(document.body.classList.contains('full'))setFull(false)}});
const toMap=()=>{if(phone())scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})};$('tomap').onclick=focusMap;
addEventListener('scroll',()=>{
 const lifted=phone()&&scrollY>0;
 document.body.classList.toggle('read',lifted&&scrollY>map.offsetHeight*.45);
 sheetHandle.setAttribute('aria-expanded',sheetLifted());
 fitTitle();
 clearControls()
},{passive:true});
// On an upright phone the sheet slides over the sticky map, and larger text makes every control bigger.  A map control keeps clear of the sheet's edge and of the controls before it in CONTROL_ORDER: the foot controls ride above the edge (the stylesheet reads --lift), and one that would cross the edge or meet another hides until there is room again.  An open key was asked for, so it lies over the others and hides none of them.  The ruler's readout is no map control while Layers holds it.  The card and the strip of headline numbers stay put and slide under the sheet.  The strip goes first when the room above it would not hold a foot control or a card.  Full Screen has no strip and an older date has no headline numbers, so neither keeps room for one; the layer sheet only hides it, and the card behind the sheet keeps its height.
// The least a card needs there is its top row, two lines of text and its position buttons.
const cardNeeds=()=>Math.max(110,44+2*parseFloat(getComputedStyle(card).lineHeight)+(card.querySelector('.go')?.offsetHeight||0));
function clearControls(){
 const on=peekView.matches&&!document.body.classList.contains('full'),lift=on?Math.min(scrollY,map.offsetHeight):0;
 map.style.setProperty('--lift',lift+'px');
 const top=map.getBoundingClientRect().top,edge=map.offsetHeight-lift,kept=[];
 // a cover is an overlap; the loading message may sit right under the date box
 const meets=(r,q)=>r.left<q.right-0.5&&r.right>q.left+0.5&&r.top<q.bottom-0.5&&r.bottom>q.top+0.5;
 let ceiling=0;
 for(const id of CONTROL_ORDER){
  const e=$(id);
  if(!on||!e.offsetWidth||e.parentNode===$('tp')||(getComputedStyle(e).visibility!=='visible'&&!e.classList.contains('cut'))){e.classList.remove('cut');if(id==='peekFigures'&&!(on&&e.firstChild))map.style.setProperty('--strip','0px');continue}
  const r=e.getBoundingClientRect(),strip=id==='peekFigures',openKey=id==='ml'&&!e.classList.contains('min'),answer=openKey?[]:ANSWERS_TO[id];
  let blocked;
  if(strip){
   // a foot control is 48 px high and keeps the map's inset above the strip; a card sits 228 px from the top of the map
   blocked=r.top-top-($('card').offsetWidth?256+cardNeeds():ceiling+66)<0;
   map.style.setProperty('--strip',blocked?'0px':e.offsetHeight+'px')
  }else blocked=id!=='card'&&(r.bottom-top>edge+0.5&&r.top-top<edge-0.5||r.top-top<-0.5&&r.bottom-top>0.5)||kept.some(([k,q])=>(!answer||answer.includes(k))&&meets(r,q));
  e.classList.toggle('cut',blocked);
  if(!blocked&&!openKey){kept.push([id,r]);if(id!=='peekFigures')ceiling=Math.max(ceiling,r.bottom-top)}
 }
}

const F=D.facts,al=F.all,ps=(a,c)=>a.map(t=>'<p'+(c?' class="mut"':'')+'>'+rich(t)+'</p>').join('');
const kpi=(v,lab,col)=>'<div class="kpi"><div class="big" style="color:'+col+'">'+v+'</div><div class="lab">'+lab+'</div></div>';
// the state catalog lists its photos as CC0; a photo from anywhere else gets only its credit
const cc0=o=>o.cr.includes('Texas Geographic Information Office')||o.cr.startsWith('Texas Orthoimagery')?(o.areas?'  The USDA photo':'  It')+' is in the public domain (CC0).':'';
// The photo underneath can be years away from the observations in this panel.
function dateContext(){
 if(photo===yr)return '';
 const kind=HDT[yr]?'Heights':RD[yr]?'Readings':'Figures';
 const action=!hid&&HAS(photo)?'<button type="button" id="matchPhoto">Use Photo Date</button>':'';
 return '<div class="dateContext"><div><span>Photo</span><strong>'+SHORT(photo)+'</strong><span>'+kind+'</span><strong>'+(HDT[yr]?.w||SHORT(yr))+'</strong></div>'+action+'</div>'
}
function photoDetail(){
 const o=OLD[photo],note=SHARP[photo]?.note;
 if(photo===yr&&(!note||photo==='dec'))return '';
 const info=o?'<p>'+YEARS[photo].why+'</p><p class="mut">'+o.cr+'.'+cc0(o)+'</p>':
  note?'<p>'+note+'</p>':YEARS[photo].why?'<p>'+YEARS[photo].why+'</p>':'';
 if(!info)return '';
 return summaryTopic('summary-source-'+photo,'Photo Detail · '+YEARS[photo].name,info)
}
const areaTable=(A,z)=>'<table class="ar"><thead><tr><th>acres</th>'+[1,2,3,4,5,6].map(i=>'<th>'+i+'</th>').join('')+'<th>all</th></tr></thead><tbody>'+A.c.map((c,j)=>'<tr><td><span class="an">'+areaSw(c)+aName(yr,c)+'</span></td>'+A.a.map((r,i)=>'<td'+(i===6?' style="font-weight:600"':'')+'>'+r[j].toFixed(1)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
// from 2015 on, a photo's hardwood acres could be mistaken for today's
const hwNote=id=>+YEARS[id].name.slice(-4)>=2015&&AREAS[id].c.includes(2)?'<p><b>The hardwood acres are for this photo alone.</b>  They do not replace the December 2026 map:'+FG(['likely hardwood: '+HWD.a[6][0].toFixed(1)+' acres','possible hardwood: '+HWD.a[6][1].toFixed(1)+' acres'])+'</p>':'';
// Keep the scope of each estimate next to its range, even on a narrow phone.
// Said wherever Tract 3's standing dead estimate stands as a figure of its own, not on its dots.
const DEAD3=D.txt.dead_low[3];
// Live pines per pine acre leave the rest of a tract's land out.  Tract 5 was cut and grew back mixed, so its own pine acres hold hardwoods.
const PINEAC=D.txt.pine_acres.all+'\u00a0 '+D.txt.pine_acres[5];
const expandedSummary=new Set();
function pineOverview(){
 const total=(label,scope,e,kind,seen)=>'<div class="estimate '+kind+'"><strong>'+label+'</strong><span>'+scope+'</span><b>~'+fmt(e[0])+'</b>'+(seen?'<span>pines seen from above</span><span class="rg">(roughly <span class="rg">'+fmt(e[1])+'–'+fmt(e[2])+')</span></span>':rng(e))+'</div>';
 const mark=(k,v)=>'<div class="mark">'+swatch(BYK[k])+'<dt>'+BYK[k].name+'</dt><dd>'+fmt(v)+'</dd></div>';
 return '<div class="survey summaryIntro"><div><h2>'+YEARS.dec.name+'</h2><span>'+al.ac.toFixed(1)+' mapped acres</span></div><button type="button" class="summaryJump" id="b-statistics" aria-controls="summary-topics">Statistics</button></div>'
  +'<div class="estimates" role="group" aria-label="Estimated pine counts">'
  +total('Live Pines','Estimate · All 6 tracts',al.est,'live',true)+total('Standing Dead','Estimate · Tracts 2–4',al.est_dead,'dead')+'</div>'
  +'<p class="mut">These estimates and map dots come from earlier AI analysis of drone photos.\u00a0 A tree-by-tree review is pending.\u00a0 No trees were checked on the ground.</p>'+dateContext()
  +'<h2 class="markTitle">Map Dots <span>All six tracts</span></h2>'
  +'<dl class="marks">'+mark(1,al.live)+mark(0,al.likely)+mark(5,al.dead-al.likely)+'</dl>'
  +'<p class="mut">The '+fmt(al.dead)+' dead pine dots include possible ones.\u00a0 Some may be hardwoods that lost their leaves.\u00a0 Only Tracts 2 to 4 had enough checks to estimate missed dead pines.</p>'
  +'<details class="countNotes" id="summary-counts"'+(expandedSummary.has('summary-counts')?' open':'')+'>'
  +'<summary>Why the Counts Differ</summary><p>'+FEWER+'</p>'
  +'<p>AI readers counted 338 random squares without seeing the live dots.</p>'
  +'<p>In Tracts 2 to 4, two AI readers looking at the photos agreed with 82% (74–89) of likely dead dots and about a third of possible ones.\u00a0 There were too few checks to give rates for Tracts 1, 5 or 6.</p></details>'
}
function summaryTopic(id,title,content){
 const open=expandedSummary.has(id)?' open':'';
 return '<details class="summaryTopic" id="'+id+'"'+open+'><summary>'+title+'</summary><div>'+content+'</div></details>';
}
function focusSummary(target){
 target.focus({preventScroll:true});
 target.scrollIntoView({block:'start',behavior:'instant'})
}
// Only a table that actually overflows needs a tab stop. Place its hint
// outside the observed box so showing it cannot resize that same box.
const tableWatches=new WeakMap();
function fitTables(root,label,widthGuide){
 tableWatches.get(root)?.disconnect();
 const rows=Array.from(root.querySelectorAll('table'),(table,i)=>{
  const box=document.createElement('div'),hint=document.createElement('span');
  hint.textContent='Scroll across for more columns →';
  hint.className='tableHint';hint.hidden=true;hint.setAttribute('aria-hidden','true');
  box.className='tableScroll';
  table.before(hint,box);box.append(table);
  return {table,box,hint,name:label+' table '+(i+1)}
 });
 if(!rows.length){tableWatches.delete(root);return}
 const observer=new ResizeObserver(()=>{
  for(const {table,box,hint,name} of rows){
   const scroll=table.offsetWidth>box.offsetWidth;
   if(scroll===box.hasAttribute('tabindex'))continue;
   hint.hidden=!scroll;
   if(scroll){
    box.tabIndex=0;
    box.setAttribute('role','region');
    box.setAttribute('aria-label',name+', scroll across for more columns')
   }else{
    box.removeAttribute('tabindex');
    box.removeAttribute('role');
    box.removeAttribute('aria-label')
   }
  }
 });
 tableWatches.set(root,observer);
 for(const {table,box} of rows){observer.observe(table);observer.observe(widthGuide||box)}
}
// What likely killed the pines that died since February 2026.  The first map had it, and the owner says it was right.  Photos alone can’t prove it, so it stays “likely”.
const CAUSE='Drought stress, then engraver (Ips) beetles',BARK='https://tfsweb.tamu.edu/forest-land/forest-health/southern-pine-beetle-pine-engraver-ips-bark-beetle/',
 RAIN='https://www.drought.gov/'; // read December 26, 2026:  14th driest January to November in 132 years, 10.64 inches from normal
function causeOf(green){
 return '<h2 id="cause-title">Likely Cause Since February 2026</h2>'
  +'<p id="cause"><b>'+CAUSE+'.</b>\u00a0 These beetles mostly kill pines that are already weak, often from drought.</p>'
  +'<details class="dotNotes" id="summary-cause"'+(expandedSummary.has('summary-cause')?' open':'')+'><summary>Why, and What to Look For</summary>'
  +'<p>'+fmt(green)+' of the '+fmt(al.likely)+' likely dead pines still looked green in February 2026.\u00a0 The likely dead pines stand alone or in many small groups, the biggest with '+Math.max(...D.spots.map(s=>s.k))+', not in one big patch.\u00a0 Engraver beetles in a drought often leave that pattern.</p>'
  +'<p>From January through November 2026 this area had ~10.6 inches less rain than normal.\u00a0 Only 13 of the past 132 years were drier over those months, according to <a href="'+RAIN+'" target="_blank" rel="noopener">drought.gov</a>.</p>'
  +'<p>Signs of these beetles on a trunk:</p><ul><li>reddish-brown dust in the bark cracks or at the base</li><li>holes no wider than a pencil lead</li><li>tunnels under the bark, shaped like a Y, H or\u00a0I</li><li>small reddish-brown lumps of pitch, often missing in a drought</li></ul>'
  +'<p>S-shaped tunnels point to southern pine beetle instead, which can spread to healthy pines.\u00a0 <a href="'+BARK+'" target="_blank" rel="noopener">Texas A&amp;M Forest Service has more on both</a>.</p>'
  +'<p class="mut">Photos alone can’t prove a cause.\u00a0 A Texas A&amp;M Forest Service forester can confirm it on site.</p></details>'
}
function sumPane(){let h='';const rd=RD[yr];
 // Keep the reader’s choices across dates, including topics absent on older photos.
 for(const item of $('p-sum').querySelectorAll('details[id^="summary-"]')){
  if(item.open)expandedSummary.add(item.id);else expandedSummary.delete(item.id)
 }
 if(yr==='dec'){const gr=febGreen(0);
  h+=pineOverview()
  // The two sentences a reader must see stay in view.  The long explanation after them folds, as the reader left it across dates.
  +'<p><b>More dead pine dots than before means better marking, not more deaths.</b></p>'
  +'<details class="dotNotes" id="summary-dots"'+(expandedSummary.has('summary-dots')?' open':'')+'><summary>Dead Pine Dots Since February 2026</summary><p>They were marked again on the new December 2026 photo.\u00a0 The estimated number of standing dead pines stayed the same.</p><p>'+fmt(gr)+' of the likely dead pines read as green in February 2026.\u00a0 One AI reader judged that by eye on the original photos.\u00a0 Those that are dead pines died or browned between then and December 2026.\u00a0 The photos do not show when the others did.</p></details><button class="btn" id="b-spots">See the Largest Clusters</button>'
  +causeOf(gr)
  +'<section class="summaryTopics" id="summary-topics" aria-labelledby="summary-statistics"><div class="summaryHead"><h2 id="summary-statistics" tabindex="-1">Detailed Statistics</h2><button type="button" class="summaryJump up" id="b-summary-top" aria-label="Back to Summary Overview">Overview</button></div>'
  +summaryTopic('summary-dead','Dead Pines in Tracts 2 to 4','<p>These estimates add dead pines the map missed and leave out dots that weren’t dead pines:'+FG(['all three: '+est(al.est_dead)].concat(F.tracts.filter(t=>t.est_dead).map(t=>t.n+': '+est(t.est_dead))))+'Missed ones were not counted in Tracts 1, 5 and 6.</p><p class="mut">These ranges allow only for which squares happened to be picked.\u00a0 Differences between readers would make them wider.\u00a0 A tract’s figure is rougher than the total.\u00a0 Figures are rounded, so they may not add up exactly.\u00a0 '+DEAD3+'</p>')
  +summaryTopic('summary-acre','Live Pines per Acre','<div class="row"><b>~'+al.est_acre[0]+'</b><span>'+rng(al.est_acre)+' per pine acre<br><span class="mut">'+PINEAC+FG(['pine acres: '+al.pine_ac.toFixed(0),'live pines on them: '+est(al.est_stand),'per acre over all the land: '+est(al.est_land)])+'This assumes the dots count the same share of trees on pine acres as on the rest of the land.'+'</span></span></div>')
  +summaryTopic('summary-survival','Planting and Survival','<p>Satellite pictures show open grass on the pine ground of Tracts 2, 3 and 4 until early 2002, and pines green in Winter by late 2004.  Tract 3 was cut in July 2016 and planted again in 2017.  '+THIN+'  Fewer pines there on a later date doesn’t mean trees died.</p><p>Spacing was measured in Tract 3 on the January 2022 photo:'+FG(['rows apart: 10.1 ft','trees apart in the row: ~6.5 ft'])+'</p>'+svTable()+svWords()+svTable2()+'<p class="mut" style="margin-top:10px">Nothing was checked on the ground.  Before the dead pines were marked again, two AI readers looked at 240 of these spots without knowing the result:'+FG(['live crown, agreed: 82 and 80 of 90','dead pine, agreed: 40 of 47'])+'The ~9700 Tract 3 pines added later and the pines followed from December 2019 were not part of that check.</p><button class="btn" id="b-sv">Show This on the Map</button>')
  +summaryTopic('summary-sorting','How the Dead Pines Were Sorted',ps(D.txt.sorted))
  +summaryTopic('summary-trust','How Reliable Are the Counts?',ps(D.txt.trust))
  +(SHARP.dec&&photo==='dec'?summaryTopic('summary-photo','Photo Source and Detail','<p class="mut">'+SHARP.dec.note+'</p>'):'')+'</section>'}
 else if(rd){const c=rc(yr,-1);h+='<p class="mut">December 2026 trees, as they read in '+rd.when+'</p>'+dateContext()+'<p>December 2026 has '+fmt(al.dead)+' likely and possible dead pines, and '+fmt(rcN(yr,-1))+' of them were checked on the '+rd.when+' photo.\u00A0 '+(rd.no?'Another '+fmt(rcNo(yr,-1))+' had no usable photo and were not read.  ':'')+'The map shows those, colored by how the spot read in '+rd.when+'.  <b>This is not a count of trees standing then.</b></p><table><tbody>'+rd.cat.map(w=>'<tr><td><div class="lg" style="margin:0">'+swR(rd.w[w])+rd.w[w].name+'</div></td><td>'+fmt(c[w])+'</td></tr>').join('')+'</tbody></table><p style="margin-top:12px">'
  +(yr==='jan'?D.txt.jan:'Of the ones that read as green, '+fmt(febGreen(0))+' are likely dead pines now and '+fmt(febGreen(5))+' are possible ones.  Likely ones that are dead pines died or browned between then and December 2026.  A green reading does not show that a possible one is a dead pine.  A bare tree may be a hardwood, or a pine that was already dead.  Color on the blurred map can show that a tree was probably green, not what kind of tree it is.'+(photo==='feb'?'  '+YEARS.feb.why:''))+'</p><p class="mut">'+(yr==='feb'?'One AI reader':'Software')+' made these readings, and they can be wrong for a single tree.</p>'+dotText()}
 else if(AREAS[yr]){const A=AREAS[yr];h+='<p class="mut">Tracts 1 to 6, '+YEARS[yr].name+'</p>'+dateContext()+'<h2>Acres by Tract</h2>'+areaTable(A)+(OLD[yr].areas?'<p style="margin-top:10px">The areas were read on '+OLD[yr].areas+'.</p>':'')+'<div style="margin-top:12px">'+hwNote(yr)+'</div><p>'+A.l+'</p>'+dotText()+'<h2>How Far to Trust It</h2><p>'+A.m+'</p><p>'+rich(A.k)+'</p>'+(OLD[yr].sat?'':'<p>Readings by eye were made by AI looking at the photo, not by a person.</p>')+(photo===yr?'<h2>The Photo</h2><p class="mut">'+YEARS[yr].why+'</p><p class="mut">Photo: '+YEARS[yr].old.cr+'.'+cc0(YEARS[yr].old)+'</p>':'')}
 else if(HDT[yr])h=dateContext()+canSum();
 else if(onlyT(yr)){const A=onlyT(yr),p=A.pine[0];h+='<p class="mut">Tract '+p[0]+' only, '+YEARS[yr].name+'</p>'+dateContext()+'<div class="kpis one">'+kpi('~'+fmt(A.est[0]),rng(A.est)+'<br>live pines in Tract '+p[0],'var(--acc)')+kpi('~'+A.acre,'live pines per pine acre','var(--acc)')+'</div>'+FG(['live pine dots on the map: '+fmt(p[1]),'pine acres: '+p[2].toFixed(1)])+'<p>'+GAPS+'  Nothing was counted outside the planted outline.  The other tracts are not on this date.</p>'+svTable2()+'<p class="mut" style="margin-top:10px">'+SVMOST+'</p><p class="mut">'+SVNONE+'</p><button class="btn" id="b-sv2">Follow These Pines on the Map</button><h2>How Far to Trust It</h2><table class="dt"><thead><tr><th>tract</th><th>clear trees found</th><th>dots on a real tree</th></tr></thead><tbody><tr><td>'+p[0]+'</td><td>'+p[3]+'</td><td>'+p[4]+'</td></tr></tbody></table><p style="margin-top:10px">'+A.note+'</p><p>'+LOWER+'</p>'+(photo===yr?'<h2>The Photo</h2><p class="mut">'+YEARS[yr].why+'</p><p class="mut">Photo: '+YEARS[yr].old.cr+'.</p>':'')}
 else if(onlyTot(yr)){const A=onlyTot(yr);h+='<p class="mut">Tracts 2, 3 and 4, '+YEARS[yr].name+'</p>'+dateContext()+'<h2>Live Pines in All</h2>'+FG(A.tot.map(p=>'Tract '+p[0]+': '+est(p.slice(1))))+'<p>'+A.without+'</p>'+carText()+'<h2>How Far to Trust It</h2><p>'+A.note+'</p>'+(photo===yr?'<h2>The Photo</h2><p class="mut">'+YEARS[yr].why+'</p><p class="mut">Photo: '+YEARS[yr].old.cr+'.</p>':'')}
 else h+='<p class="mut">'+SHORT(yr)+'</p><p>There is no tree data for this date, so the map shows only the photo and the tract lines.</p><p class="mut">'+YEARS[yr].why+'</p><p class="mut">Photo: '+YEARS[yr].old.cr+'.'+cc0(YEARS[yr].old)+'</p>';
 $('p-sum').innerHTML=h+photoDetail()+(yr==='dec'?'':'<button class="btn" id="b-2026">Show the December 2026 Dots</button>');
 // An upright phone shows the two headline numbers in a strip over the foot of the map too: one compact copy, for the eye only.
 const headline=$('p-sum').querySelector('.estimates');
 // Photo Only also hides the note naming the dots' date, so figures from another date would read as the photo's own.
 // Keep the scope on one line on small phones so both zoom buttons remain within reach.
 $('peekFigures').innerHTML=headline&&!(hid&&photo!==yr)?headline.outerHTML
  .replace('<span>pines seen from above</span>','').replaceAll('<span>Estimate · ','<span>Est. · ')
  .replace('class="estimates"','class="peekRow"').replace(/class="estimate /g,'class="peekFigure '):'';
 const match=$('matchPhoto');
 if(match)match.onclick=()=>{
  setOverlayDate('');
  const summary=$('p-sum');
  summary.scrollTop=0;
  summary.tabIndex=-1;
  focusSummary(summary);
  ann('Showing data for '+YEARS[photo].name+'.')
 };
 fitTables($('p-sum'),'Summary');
 if(yr==='dec'){
  const statistics=$('b-statistics');
  statistics.onclick=()=>focusSummary($('summary-statistics'));
  $('b-summary-top').onclick=()=>focusSummary(statistics)
 }
 const a=$('b-spots'),b=$('b-2026'),v=$('b-sv'),w=$('b-sv2');if(w)w.onclick=()=>{showOn();ov=photo==='dec'?'':'dec';svEarly=true;refresh();svSet(true);toMap()};if(v)v.onclick=()=>{showOn();svSet(true);toMap()};if(a)a.onclick=()=>{resetSpots();tab('spots');$('p-spots').scrollTop=0;$('t-spots').focus({preventScroll:true})};if(b)b.onclick=()=>{showOn();ov=photo==='dec'?'':'dec';refresh();toMap()};const c=$('b-can');if(c)c.onclick=()=>{showOn();ovSet(BYO.can,!canOn);toMap()}}


const shadesOf=()=>yr==='dec'?['den']:[];
const swatch=l=>l.dead&&l.k!==0?'<span class="dot" style="background:#333;border:3px solid '+l.col+';box-shadow:0 0 0 1px #0006"></span>':'<span class="dot'+(l.dead?' x':'')+'" style="background:'+l.col+'"></span>';
function shadeLeg(S){return'<div class="leg">'+S.cols.map(c=>'<span style="background:'+c+'"></span>').join('')+'</div><div class="legl">'+S.labs.map(l=>'<span>'+l+'</span>').join('')+'</div>'}
const FN=(k,v)=>'<span>'+k+': <b>'+v+'</b></span>';
// Fold the key on narrow maps, including desktop views beside the reading pane.
let keyMin=true;
const compactKey=()=>phone()||map.clientWidth<540;
function dismissKey(){if(!keyMin){keyMin=true;legend();clearControls()}}
document.addEventListener('pointerdown',e=>{if(!$('ml').contains(e.target))dismissKey()});
// Escape closes only a window opened as a modal one.  Older browsers show Share without that, and some do not know the word.
const modalOpen=()=>[...document.querySelectorAll('dialog[open]')].some(d=>{try{return d.matches(':modal')}catch{return false}});
document.addEventListener('keydown',e=>{
 // An open window closes first.
 if(e.key!=='Escape'||keyMin||!compactKey()||modalOpen())return;
 e.preventDefault();e.stopPropagation();dismissKey();$('mk').focus({preventScroll:true})
},true);
function legend(){const rd=RD[yr],m=$('ml');let h;if(!OV.some(live))h='<b>'+SHORT(photo)+'</b><div class="lg">The overlays are off.</div>';else if(rd&&!readOn)h='<b>'+YEARS[yr].name+'</b>'+dotKey();else if(rd)h='<b>December 2026 Trees, as Read in '+rd.when+'</b>'+rd.cat.filter(w=>rd.on[w]).map(w=>'<div class="lg">'+swR(rd.w[w])+FN(rd.w[w].name,fmt(rc(yr,-1)[w]))+'</div>').join('')+'<div style="margin-top:4px">likely dead pines, solid<br>possible dead pines, open</div>'+dotKey();
 else if(AREAS[yr])h='<b>'+YEARS[yr].name+'</b>'+AREAS[yr].c.map((c,j)=>areasOn&&aOn[c]?'<div class="lg">'+areaSw(c)+FN(aName(yr,c),AREAS[yr].a[6][j].toFixed(1)+' acres')+'</div>':'').join('')+dotKey()+(hNote()?'<div class="hn" id="kn">'+hNote()+'</div>':'');else if(HDT[yr])h=canLive()?canKey():'<b>'+YEARS[yr].name+'</b><div class="lg">'+(canOn?(canAt(yr)===1?'Its picture is loading.':'Its picture could not be loaded.'):'The canopy height layer is off.')+'</div>';

 else if(onlyT(yr))h='<b>'+YEARS[yr].name+'</b><div class="lg">Tract 3 only</div>'+dotKey();
 else if(onlyTot(yr))h='<b>'+YEARS[yr].name+'</b>'+dotKey();
 else if(yr!=='dec')h='<b>'+SHORT(yr)+'</b><div class="lg">no overlay for this date</div>';
 else h='<b>December 2026</b>'+LAYERS.filter(l=>vis(l.k)).map(l=>'<div class="lg">'+swatch(l)+FN(l.keyName||l.name,fmt(count[l.k]))+'</div>').join('')+(clus?'<div class="lg"><span class="dot" style="background:none;border:2px solid #ffd9c9;border-radius:4px"></span>'+FN('clusters',D.spots.length)+'</div>':'')+(svOn?svKey():'')+(hwOn?'<div style="margin-top:8px"><b>Hardwood Areas</b></div>'+[1,2,3].map(c=>'<div class="lg">'+hwSw(c)+FN(HWC[c].name,HWD.a[6][c-1].toFixed(1)+' acres')+'</div>').join(''):'')+(shade?'<div style="margin-top:8px"><b>'+title(SHADES[shade].name)+'</b>'+shadeLeg(SHADES[shade])+'</div>':'');
 if(svOn&&!isDec()&&BYO.surv.has())h+=svKey();h+=noKey()+wideKey();
 const compact=compactKey(),button=$('mk');
 button.hidden=!compact;button.setAttribute('aria-expanded',!compact||!keyMin);
 button.textContent=keyMin?'Key':'Close Key';
 $('keyContent').innerHTML=h+topoKey()+watKey();
 ovSync();m.classList.toggle('min',keyMin&&compact);m.classList.toggle('sh',!!shade&&isDec())}
$('mk').onclick=()=>{$('ml').scrollTop=0;if(!keyMin)return dismissKey();keyMin=false;legend()};
function layPane(){let h='';
 if(HDT[yr])h='<h2>Canopy Height by Tract</h2>'+canTable();else if(isDec())h='<h2>Pine Survival by Tract</h2>'+svTable()+svWords(1)+svTable2()+'<h2>Hardwood Acres by Tract</h2>'+hwTable()+'<div style="margin-top:10px">'+ps(D.txt.hw,1)+'</div>';
 else if(onlyT(yr))h='<h2>Single Trees</h2><p class="mut">Pines are '+INSIDE.toLowerCase()+MORE(yr)+'  '+GAPS+'  '+LOWER+'</p>';
 else if(onlyTot(yr))h='';
 else if(DOTS[yr])h='<h2>'+(yr==='jan'?'Trees Seen in January 2022':'Single Trees')+'</h2><p class="mut">'+(yr==='jan'?'These are trees standing in January 2022.  They are apart from the December 2026 dead pines above.  ':'')+(DOTS[yr].pine.length?'Pines are '+INSIDE.toLowerCase()+MORE(yr)+'  '+LOWER:'')+'</p><p class="mut">'+CLEAR+(DOTS[yr].seen?'':'  '+RINGS)+'</p>'+(CAR[yr]?'<p class="mut">'+carNote()+'</p>':'');
 if(!isDec()&&SV2.n[yr])h+=svTable2()+'<p class="mut" style="margin-top:10px">'+SVMOST+'</p>';
 if(!h&&CAR[yr])h='<h2>'+carH2()+'</h2><p class="mut">'+carNote()+'</p>';$('ln').innerHTML=h+'<h2>About the Topography</h2><p class="mut">'+TOPO_WHEN+'  The flight date comes from GPS times on laser returns over these tracts.\u00a0 The ground may have changed since.</p><p class="mut">Regional elevation tests put the 95% margin of error on open ground at ~4 inches.\u00a0 In vegetation, 95% of the test points were within ~6 inches.\u00a0 Local errors can be larger.</p><p class="mut">Contour lines are 2 ft apart, with a heavier labeled line every 10 ft.  Zoomed out, only the 10 ft lines show.  Heights are feet above sea level.</p><p class="mut">The two old maps are scans of paper maps.  The 1983 map was drawn from aerial photos taken in 1975 and checked on the ground in 1977.  The 1958 map was drawn from aerial photos taken in 1954.  The 1983 map is the last one from before the pines in Tracts 2 to 4 were planted.  Its roads and ponds sit within ~25 ft of the 2017 survey.  Roads on the 1958 map sit within ~50 ft, and its creeks are less exact.  '+COARSE+'</p><p class="mut">'+TOPO_CR+'  Old maps: U.S. Geological Survey, Historical Topographic Map Collection.</p><h2>Water Over the Years</h2><p class="mut">~1100 acres (1090–1110) drain onto or across the six tracts, and about two thirds of that lies outside them.\u00a0 95% of the creek length on the federal stream map in the tracts sits within ~65 ft of these lines.</p><p class="mut">Ponds are the change that shows.\u00a0 Land in the tracts that drains to one of their ponds first: ~15 acres (14–16) by 1960, ~18 (17–19) by 1968, ~37 (35–39) by 1984 and ~93 (92–96) by 1995, of ~364.\u00a0 The ponds come from the photos and the ground from 2017.\u00a0 The ranges cover laser error only.</p><p class="mut">In the model, the Tract 2 dam, built between 1984 and 1995, moved one draw.\u00a0 The well pads and the road joining them moved no flow line that can be told apart from error in the model.</p><p class="mut">Satellite pictures show when the ground was cleared.\u00a0 The Tract 4 pad and the road up to it: between April 24 and May 26, 2006.\u00a0 The road on through Tract 3 and the Tract 2 pad: between January 21 and February 6, 2007.\u00a0 Five culverts under that road show on photos: one in Tract 4, three in Tract 3 and one by the Tract 2 pad.\u00a0 If those are open, no low spot in the model is held back by the road.</p><p class="mut">No laser data was found from before 2017, so older flow was not measured.\u00a0 Nothing was checked on the ground.</p>';
 fitTables($('ln'),'Layers');ovSync()}

$('p-spots').innerHTML='<h1>Clusters of Likely Dead Pines</h1>'
 +'<details class="countNotes" id="clusterNotes"><summary>December 2026 Details</summary><p>All Six Tracts</p>'
 +FG(['clusters: '+fmt(al.spots),'likely dead pines in them: '+fmt(F.in_spots)+' of '+fmt(al.likely)])
 +'<p>A cluster is 5 or more likely dead pines, each within ~30 ft of others in it.\u00a0 Outlines were drawn again from better dots, so a new or bigger one doesn’t mean new deaths.</p>'
 +'<p>Possible dead pines are counted inside the outline.\u00a0 '+nearbyNote+'\u00a0 A dot can be near more than one cluster.\u00a0 Acres include a 13 ft margin around the outermost trees.</p>'
 +'<p>A yellow bar flags the '+F.flag+' clusters that may hold hardwoods.\u00a0 At least a quarter of the likely dead pines in each were not green in January 2022.</p>'
 +'<p>A cluster keeps its old number where the new outline covers most of the old one.\u00a0 Some numbers are missing.</p>'
 +'<p id="clusterCause">Likely cause since February 2026: '+CAUSE.toLowerCase().replace('ips','Ips')+'.\u00a0 The Summary says why.</p></details>'
 +'<div class="clusterTools"><label>Tract<select id="sf" aria-label="Show Clusters In"><option value="">All Tracts</option>'+D.tracts.map((p,i)=>'<option value="'+(i+1)+'">'+p.n+'</option>').join('')+'</select></label>'
 +'<label>Cluster Number<input type="search" inputmode="numeric" id="clusterFind" enterkeyhint="go" autocomplete="off" placeholder="e.g. 12"></label>'
 +'<label class="clusterSort">Sort By<select id="clusterOrder" aria-label="Sort Clusters"><option value="count">Most Likely Dead Pines</option><option value="number">Cluster Number</option><option value="acres">Largest Area</option></select></label></div>'
 +'<div class="clusterResults"><span id="clusterResult" role="status" aria-atomic="true"></span><button hidden id="clusterReset">Reset Filters</button></div>'
 +'<p class="sr" id="clusterKeys">Use the up and down arrow keys to browse clusters and Enter to open one.</p>'
 +'<table id="clusterTable" aria-label="December 2026 clusters" aria-describedby="clusterKeys"><thead><tr>'
 +'<th scope="col">no.</th><th scope="col">likely dead</th><th scope="col" aria-label="Possible dead pines inside">possible</th><th scope="col">live nearby</th><th scope="col">acres</th><th scope="col">tract</th></tr></thead><tbody id="sp"></tbody></table>';
const spotList=$('sp'),spotSearch=$('clusterFind'),spotOrder=$('clusterOrder'),spotTract=$('sf');
function fillSpots(){
 const tract=spotTract.value,query=spotSearch.value.trim(),sort=spotOrder.value;
 const match=/^\d+$/.test(query)?D.spots.find(p=>p.n===Number(query)):null;
 // Keep the map's original indices stable while filtering or reordering the list.
 const rows=D.spots.filter(p=>(!tract||p.t===tract)&&(!query||p===match));
 if(sort==='number')rows.sort((a,b)=>a.n-b.n);
 if(sort==='acres')rows.sort((a,b)=>b.a-a.a||a.n-b.n);
 let message;
 if(!query)message=rows.length?fmt(rows.length)+(rows.length===1?' cluster':' clusters')+' · Select a row to view it.':
  'No clusters in Tract '+tract+'.\u00a0 Individual dead pines may still be marked.';
 else if(!/^\d+$/.test(query))message='Enter a cluster number using digits only.';
 else if(!match)message='No cluster numbered '+query+'.';
 else if(!rows.length)message='Cluster '+match.n+' is in Tract '+match.t+'.';
 else message='1 cluster · Select it to view the map.';
 $('clusterResult').textContent=message;
 $('clusterReset').hidden=!tract&&!query&&sort==='count';
 $('clusterTable').hidden=!rows.length;
 const current=rows.includes(D.spots[selSpot])?D.spots[selSpot]:rows[0];
 spotList.innerHTML=rows.map(p=>'<tr class="s'+(p.q?' fl':'')+(D.spots[selSpot]===p?' sel':'')+'" tabindex="'+(p===current?0:-1)+'" data-n="'+p.n+'">'
  +'<td'+(p.q?' aria-label="Cluster '+p.n+', possible hardwoods"':'')+'>'+p.n+'</td><td>'+p.k+'</td><td>'+(p.d-p.k)+'</td><td>'+p.l+'</td><td>'+p.a.toFixed(1)+'</td><td>'+p.t+'</td></tr>').join('');
}
function resetSpots(){
 spotSearch.value='';spotTract.value='';spotOrder.value='count';fillSpots();
}
const clusterTable=$('clusterTable');
// The scrolling cluster list changes height when it gains a tab stop.
// Watch the equal-width filters above it so that change cannot retrigger the observer.
fitTables($('p-spots'),'Clusters',$('p-spots').querySelector('.clusterTools'));
const clusterLayout=new ResizeObserver(()=>{
 clusterTable.style.setProperty('--nav-height',navStays()+'px');
 clusterTable.style.setProperty('--head-height',clusterTable.tHead.offsetHeight+'px');
});
clusterLayout.observe($('panelNav'));
clusterLayout.observe(clusterTable.tHead);
spotTract.onchange=spotOrder.onchange=spotSearch.oninput=fillSpots;
$('clusterReset').onclick=()=>{resetSpots();spotTract.focus({preventScroll:true})};
spotSearch.onkeydown=e=>{
 if(e.key==='Enter'&&!e.isComposing&&spotSearch.value.trim()&&spotList.rows.length===1){
  e.preventDefault();spotList.rows[0].click();
 }
};
spotList.onclick=e=>{
 const row=e.target.closest('tr[data-n]');
 if(row)goSpot(+row.dataset.n);
};
// Keep one Tab stop in a list that can contain hundreds of clusters.
spotList.onfocusin=e=>{
 const row=e.target.closest('tr[data-n]');
 if(!row)return;
 const prior=spotList.querySelector('[tabindex="0"]');
 if(prior&&prior!==row)prior.tabIndex=-1;
 row.tabIndex=0;
};
spotList.onkeydown=e=>{
 const row=e.target.closest('tr[data-n]');
 if(!row)return;
 if(e.key==='Enter'||e.key===' '){e.preventDefault();goSpot(+row.dataset.n);return}
 const rows=spotList.rows;
 const next=e.key==='Home'?rows[0]:e.key==='End'?rows[rows.length-1]:
  e.key==='ArrowDown'?row.nextElementSibling:e.key==='ArrowUp'?row.previousElementSibling:null;
 if(next){
  e.preventDefault();
  next.focus({preventScroll:true});
  next.scrollIntoView({block:'nearest'});
 }
};
fillSpots();
// Fit the outline to the space that remains after the details have opened.
// A margin based on the full screen can consume nearly all of a short map.
function fitCluster(p){
 const m=map.getBoundingClientRect(),c=card.getBoundingClientRect();
 const dates=$('tl').getBoundingClientRect(),buttons=$('zc').getBoundingClientRect();
 // The compass stands beside the buttons while a card is open on a phone, and below them on a short screen.
 const near=$('zn').offsetWidth?$('zn').getBoundingClientRect().left:buttons.left;
 const landscape=side(),pad=14;
 const left=landscape?Math.max(c.right,dates.right)-m.left+pad:pad;
 const top=landscape?buttons.bottom-m.top+pad:dates.bottom-m.top+pad;
 const right=landscape?($('zn').offsetWidth?near-m.left:W)-pad:Math.min(W-pad,Math.min(near,buttons.left)-m.left-pad);
 const bottom=landscape?Hh-pad:c.top-m.top-pad;
 const [x0,y0,x1,y1]=turnedBox(bb(p.r),p.r);
 const width=Math.max(40,right-left),height=Math.max(40,bottom-top);
 endTurn();home=null;
 s=Math.min(24,width/(x1-x0),height/(y1-y0));
 ox=left+width/2-(x0+x1)/2*s;
 oy=top+height/2-(y0+y1)/2*s;
 tip.style.display='none';draw();revealCardPoint()
}
function goSpot(nm){showOn();if(yr!=='dec'){ov=photo==='dec'?'':'dec';refresh()}const i=D.spots.findIndex(p=>p.n===nm);if(i<0)return;const p=D.spots[i];selSpot=i;sel=-1;if(!clus)on[0]=true;layPane();legend();if(!phone())fit(bb(p.r),Math.min(W,Hh)*.28,p.r);
 document.querySelectorAll('#sp tr').forEach(e=>e.classList.toggle('sel',+e.dataset.n===nm));
 openCard(spotHtml(p),[p.x,p.y]);
 if(phone()){
  if(!side()){
   const room=Math.max(110,Math.min(Hh-boxH()-124,Hh-$('zc').offsetTop-$('zc').offsetHeight-14));
   // A notice can move into the date row before its observer reports the new
   // height. Pin this limit now so the card cannot grow over the outline.  On an
   // upright phone the stylesheet keeps the card below the map buttons instead.
   if(!peekView.matches)card.style.maxHeight=room+'px';card.style.overflow='auto';
  }
  fitCluster(p);
 }
 // Move focus and the viewport together. A smooth scroll can keep moving
 // a few pixels after a quick Escape has returned to the original row.
 if(phone())scrollTo({top:0,behavior:'instant'})
}

const most=p=>{const A=AREAS[yr],r=A.a[p===al?6:F.tracts.indexOf(p)],j=r.indexOf(Math.max(...r));return aName(yr,A.c[j])+': '+r[j].toFixed(1)+' acres'};
function tractPane(){const T=F.tracts,row=(cells,i)=>'<tr'+(i==null?' style="font-weight:600"':' class="s'+(i===selTract?' sel':'')+'" tabindex="0" data-i="'+i+'"')+'>'+cells.map((c,n)=>'<td data-of="'+heads[n]+'"><span>'+c+'</span></td>').join('')+'</tr>';
 const col=yr==='dec'?['live pines','likely dead pine dots','possible dead pine dots']:RD[yr]?RD[yr].cat.map(w=>RD[yr].w[w].short||RD[yr].w[w].name):AREAS[yr]?['mostly']:HDT[yr]?['canopy height']:onlyT(yr)||onlyTot(yr)?['live pines']:['tree data'],heads=['tract','mapped acres',...col];
 const val=(p,i)=>HDT[yr]?['most acres in: '+(i<0?(()=>{const j=[1,2,3,4,5,6,7,8].reduce((b,n)=>hAcre(n,[yr])>hAcre(b,[yr])?n:b,1);return hLab(j)+' ('+hAcre(j,[yr]).toFixed(1)+' acres)'})():HDT[yr].t[i+1]?hTop(HDT[yr].t[i+1]):(HDT[yr].u||[]).includes(String(i+1))?'in the picture, no acres by range':'none tested')]:yr==='dec'?['~'+fmt(p.est[0])+'<br>'+rng(p.est)+'<br><span class="rg">'+fmt(p.live)+' dots</span>',fmt(p.likely),fmt(p.dead-p.likely)]:RD[yr]?RD[yr].cat.map(w=>fmt(rc(yr,F.tracts.indexOf(p))[w])):AREAS[yr]?[most(p)]:onlyT(yr)?[F.tracts.indexOf(p)+1===onlyT(yr).pine[0][0]?est(onlyT(yr).est)+'<br><span class="rg">'+fmt(dotSum(yr))+' dots</span>':p===al?'Tract 3 only':'not on this date']:onlyTot(yr)?[totOf(yr,i+1)?est(totOf(yr,i+1).slice(1)):i<0?'Tracts 2 to 4 only':'not counted']:['no data'];
 // A height picture can arrive late and draw the same card again:  a Show button keeps the focus, by date and place in the list.
 const a=document.activeElement,of=yr+' '+selTract,date=$('p-tracts').dataset.of===of&&a?.closest('#tdates')&&a.dataset.date,nth=date?dateButtons(date).indexOf(a):0;
 $('p-tracts').dataset.of=of;
 $('p-tracts').innerHTML='<div id="td" tabindex="-1" role="region" aria-label="Selected Tract"></div><h1>Tract by Tract</h1><p class="mut">'+(RD[yr]?'These are the likely and possible dead pines of December 2026 that were read on the '+RD[yr].when+' photo.'+(RD[yr].no?'  Those under “no photo” had no usable photo and were not read.':''):AREAS[yr]?'This is the kind of ground that covers the most acres in each tract in '+YEARS[yr].name+'.  Pick a tract to go there.':HDT[yr]?'This is the canopy height range with the most acres in each tract in '+HDT[yr].w+'.  Pick a tract to go there.':onlyT(yr)?YEARS[yr].name+' covers Tract 3 only.  Nothing was counted outside the planted outline.  '+GAPS+'  Pick a tract to go there.':onlyTot(yr)?'Live pines are likely totals for '+YEARS[yr].name+', with their range.  '+onlyTot(yr).without+'  Pick a tract to go there.':yr!=='dec'?'There is no tree data for '+YEARS[yr].name+'.':'Each live pine estimate sits above its map dot count.\u00a0 The last two columns count dots for likely and possible dead pines.  Pick a tract to go there.')+'</p><p class="mut">Mapped acres measure the drawn outlines.  Panola CAD lists 91.336 acres each for Tracts 2, 3 and 4.</p><table class="byTract"><thead><tr>'+heads.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'
  +T.map((p,i)=>row([i+1,p.ac.toFixed(1),...val(p,i)],i)).join('')+row(['all',al.ac.toFixed(1),...val(al,-1)])+'</tbody></table>'+(yr==='dec'?'<p class="mut" style="margin-top:10px">'+FEWER+'</p><h2>Live Pines per Pine Acre</h2><p class="mut">'+PINEAC+'</p><table><thead><tr><th>tract</th><th>pine acres</th><th>live pines per pine acre</th></tr></thead><tbody>'+T.concat(al).map((p,i)=>'<tr'+(i>5?' style="font-weight:600"':'')+'><td>'+(i>5?'all':i+1)+'</td><td>'+p.pine_ac.toFixed(1)+'</td><td>'+(p.est_acre?est(p.est_acre):'too few pines')+'</td></tr>').join('')+'</tbody></table>':'')+dlBox();
 fitTables($('p-tracts'),'Tracts');
 $('p-tracts').querySelectorAll('tr.s').forEach(e=>{const f=()=>goTract(+e.dataset.i);e.onclick=f;e.onkeydown=k=>{if(k.key==='Enter'||k.key===' '){k.preventDefault();f()}}});tractCard();
 if(date)dateButtons(date)[nth]?.focus({preventScroll:true})}
// ---- where a chosen tract's figures come from, for the newest photo:  one closed line, like the downloads.  It says only what the card above it and Summary do not say for this tract, then points to Summary.
// HDS runs from the newest height date, so the first date with figures for a tract is its last reading
const lastHeight=k=>HDS.find(h=>h.t[k])||null;
// how many random squares the live estimate of a tract rests on, from the page's own sentence
const squaresOf=i=>{const m=D.txt.trust.join(' ').match(new RegExp('Tract '+(i+1)+': (\\d+) squares'));return m?+m[1]:0};
// the line stays open or closed as the reader left it when another tract is chosen
const notesOpen=()=>{globalThis.TSOpen=globalThis.TSOpen||false;return globalThis.TSOpen};
// Summary's topic on how far the counts can be trusted, opened from a tract
function toSummary(){
 tab('sum');
 const t=$('summary-trust');
 if(t){expandedSummary.add('summary-trust');t.open=true;focusSummary(t.querySelector('summary')||t)}else $('t-sum').focus()
}
function tractSummary(i){
 const k=String(i+1),h=lastHeight(k),n=squaresOf(i),T=h&&h.t[k];
 return '<details id="ts" class="dlBox tractNotes"'+(notesOpen()?' open':'')+'><summary>Where These Figures Come From</summary><p>'
 +(n?'The live estimate for this tract comes from '+n+' squares read without seeing the dots.':'The page gives no square count for the estimate of this tract.')
 +(T?'\u00a0 The last canopy reading with figures for this tract is from '+h.w+', over '+Math.round(T[1]*100)+'% of the tract.':'\u00a0 No canopy reading gives figures for this tract.')
 +'</p><p>Nothing was checked on the ground, and heights are in ranges, not single feet.\u00a0 <button type="button" class="btn" id="ts-summary">How Reliable Are the Counts?</button></p></details>';
}
// ---- a tract across the dates that count it: a second closed line under its card, on every date.  Newest first, with the counts of dots and the best estimates in two labeled groups, and no word on what a difference between two dates means.  A date that only carries rings from another photo has no row.
const DATES_NOTE='A lower count on a later date does not mean trees died.\u00a0 Growing crowns hide smaller trees, and rows were thinned out of Tract 4 and likely Tract 2.';
// the line stays open or closed as the reader left it when another tract or date is chosen
const datesOpen=()=>{globalThis.TDOpen=globalThis.TDOpen||false;return globalThis.TDOpen};
// a photo's pixel size, when the page says it in two words
const fine=id=>{const o=YEARS[id].old;return o&&/^[\d.]+ (inches|ft)$/.test(o.px)?' <span class="mut">'+o.px+'</span>':''};
// the page's words for a count's two tests are the column heads of its table in Summary
const dateRows=(head,rows)=>'<strong class="tractMarks">'+head+'</strong><div class="dateBody">'+rows.map(r=>'<div class="dateRow" data-date="'+r[0]+'"><div class="dateTop"><span'+(photo===r[0]?' class="now" aria-current="true"':'')+'>'+YEARS[r[0]].name+fine(r[0])+'</span><button type="button" class="btn" data-date="'+r[0]+'" aria-label="Show '+YEARS[r[0]].name+', '+head+'">Show</button></div><p>'+r[1]+'</p>'+(r[2]?'<p class="mut">'+r[2]+'</p>':'')+'</div>').join('')+'</div>';
function tractDates(i){
 const k=i+1,t=F.tracts[i],dots=[],estimates=[];
 for(const id of D.order){
  const A=DOTS[id],q=A&&A.pine.find(p=>p[0]===k),tot=totOf(id,k),one=onlyT(id);
  if(q)dots.push([id,fmt(q[1])+' pine dots on '+q[2].toFixed(1)+' acres','Clear trees found: '+q[3]+' \u00b7 Dots on a real tree: '+q[4]]);
  const e=id==='dec'?t.est:tot?tot.slice(1):one&&one.pine[0][0]===k?one.est:null;
  if(e)estimates.push([id,est(e)+' live pines'])
 }
 if(!dots.length&&!estimates.length)return'';
 return '<details id="tdates" class="dlBox tractDates"'+(datesOpen()?' open':'')+'><summary>Counts by Date</summary><p>'+DATES_NOTE+'</p>'
  +(dots.length?dateRows('Pine Dots on the Photo',dots):'')
  +(estimates.length?dateRows('Estimated Live Pines',estimates):'')+'</details>'
}
// Show opens a date over the tract, with the overlay back on its own photo, as the photo menu does.  The card is drawn again, so the map takes the focus, as it does for Back to Map.
function showTractDate(id,i){
 const land=D.tracts[i].r.flat();
 showOn();restoreOverlays();ov='';
 selTract=i;selSpot=-1;closeCard();setPhoto(id);
 fit(bb(land),30,land);focusMap()
}
function tractCard(){if(selTract<0){$('td').innerHTML='';return}const p=F.tracts[selTract];let h='<div class="kpi"><div class="tractTitle"><h2>'+p.n+'</h2><button class="btn" id="tractList">All Tracts ↓</button></div><div class="mut">'+YEARS[yr].name+'</div>'+([1,2,3].includes(selTract)?'<p class="cadArea">Panola CAD lists 91.336 acres for this tract.</p>':'')+'<p style="margin:6px 0 0">';const size='mapped area: '+p.ac.toFixed(1)+' acres';
 if(yr==='dec')h+=FG([size,'estimated live pines: '+est(p.est),p.est_dead&&'estimated standing dead pines: '+est(p.est_dead),p.est_acre&&'pine acres: '+p.pine_ac.toFixed(1),p.est_acre&&'live pines per pine acre: '+est(p.est_acre)])
  +(p.est_acre?'<span class="mut">'+(D.txt.pine_acres[selTract+1]?D.txt.pine_acres[selTract+1]+'\u00a0 ':'')+'The per-acre figure counts only the pines on pine acres.\u00a0 '+fmt(p.live_stand)+' of the '+fmt(p.live)+' live dots are on them, so it uses that share of the live pine estimate.</span>':'')
  +'<strong class="tractMarks">Mapped Dots</strong>'
  +FG(['live pines: '+fmt(p.live),'likely dead pines: '+fmt(p.likely),'possible dead pines: '+fmt(p.dead-p.likely),p.spots&&'clusters: '+p.spots])
  +(p.est_dead?'<span class="mut">The standing dead estimate accounts for missed trees and mistaken dots.'+(selTract===2?'\u00a0 '+DEAD3:'')+'</span>':D.txt.tract[selTract+1]?'':'<span class="mut">Too few dots were checked here to estimate standing dead pines.</span>')
  +(p.w?'<strong class="tractMarks">January 2022 Photo</strong>'+fmt(rcN('jan',selTract))+' likely and possible dead pine marks could be checked on that photo:'+FG(['green: '+fmt(p.w[1]),'not green: '+fmt(p.w[0]),'unclear: '+fmt(p.w[2])]):'')+(D.txt.tract[selTract+1]?rich(D.txt.tract[selTract+1]):'');
 else h+=RD[yr]?'Likely and possible dead pines here, as read on the '+RD[yr].when+' photo:'+FG(['read: '+fmt(rcN(yr,selTract))].concat(RD[yr].cat.filter(w=>w!==RD[yr].no).map(w=>RD[yr].w[w].name+': '+fmt(rc(yr,selTract)[w]))))+(RD[yr].no?'Not read:'+FG(RD[yr].cat.filter(w=>w===RD[yr].no).map(w=>RD[yr].w[w].name+': '+fmt(rc(yr,selTract)[w]))):''):HDT[yr]?(HDT[yr].t[selTract+1]?FG(['canopy height: '+HDT[yr].w,'median where trees stand over 15 ft: '+canMid(HDT[yr],String(selTract+1)),'tallest 5% reach: '+hFt(HDT[yr].t[selTract+1][3]),'measured: '+Math.round(HDT[yr].t[selTract+1][1]*100)+'%','most acres in: '+hTop(HDT[yr].t[selTract+1])])+(HDT[yr].t[selTract+1][6]?'<br>'+HDT[yr].t[selTract+1][6]:''):(HDT[yr].n||'No tested height for this tract on this date.')):AREAS[yr]?FG([size].concat(DOTS[yr]?DOTS[yr].pine.filter(q=>q[0]===selTract+1).map(q=>'pine dots: '+fmt(q[1])).concat(totOf(yr,selTract+1)?['live pines: '+est(totOf(yr,selTract+1).slice(1))]:[],CAR[yr]?CAR[yr].n.filter(q=>q[0]===selTract+1).map(q=>carName()+': '+fmt(q[1])):[],'hardwood '+(DOTS[yr].seen?'dots':'rings')+': '+DOTS[yr].hardwood[selTract]):[],AREAS[yr].c.map((c,j)=>[aName(yr,c),AREAS[yr].a[selTract][j]]).filter(v=>v[1]>=.05).sort((a,b)=>b[1]-a[1]).map(v=>v[0]+': '+v[1].toFixed(1)+' acres'))):onlyT(yr)?(A=>selTract+1===A.pine[0][0]?FG([size,'live pines: '+est(A.est),'live pine dots on the map: '+fmt(dotSum(yr)),'pine acres: '+A.pine[0][2].toFixed(1),'live pines per pine acre: ~'+A.acre]):FG([size])+' This tract is not on this date.')(onlyT(yr)):onlyTot(yr)?FG([size].concat(totOf(yr,selTract+1)?['live pines: '+est(totOf(yr,selTract+1).slice(1))]:[],CAR[yr]?CAR[yr].n.filter(q=>q[0]===selTract+1).map(q=>carName()+': '+fmt(q[1])):[]))+(totOf(yr,selTract+1)?'':' It was not counted on this date.'):'There is no tree data for this date.';
 $('td').innerHTML=h+'</p></div>'+(yr==='dec'?tractSummary(selTract):'')+tractDates(selTract);
 const link=$('ts-summary');if(link)link.onclick=toSummary;
 // only the button opens a date, so a drag that copies a figure does not
 $('tdates')?.querySelectorAll('button[data-date]').forEach(b=>b.onclick=()=>showTractDate(b.dataset.date,selTract));
 $('tractList').onclick=()=>{
  const row=$('p-tracts').querySelector('tr.sel');
  row.focus({preventScroll:true});row.scrollIntoView({block:'center',behavior:'instant'})
 }
}
function goTract(i){
 const land=D.tracts[i].r.flat();
 selTract=i;selSpot=-1;closeCard();fit(bb(land),30,land);tractPane();
 const panel=$('p-tracts');
 if(panel.classList.contains('on')){
  panel.scrollTop=0;$('td').focus({preventScroll:true});
  if(phone()){
   // Preserve as much map as possible while leaving room for the header,
   // even when a location warning takes several lines above the tabs.
   const bottom=$('tractList').getBoundingClientRect().bottom+scrollY;
   const height=window.visualViewport?.height||innerHeight;
   scrollTo({top:Math.max(0,Math.ceil(bottom+8-height)),behavior:'instant'});
   return
  }
 }
 toMap()
}

const protectedMap=['https://farm.jays.services','https://treetracts.com'].includes(location.origin);
$('p-help').innerHTML='<h1>How to Use This Map</h1>'
 +(protectedMap?'<p><a id="lockMaps" class="btn" href="/_tt/logout" aria-describedby="lockNote">Lock Maps</a> <span id="lockNote">You’ll need the PIN to reopen maps on '+location.hostname+' in this browser.</span></p>':'')
 +'<p><b>Photo</b> at the top left picks the date of the photo.  <b>Overlay</b> picks the date of the dots or areas drawn on it.  The overlay follows the photo until you pick another date.  Choose “same as photo” to go back.\u00A0 When the dates differ, Summary shows both dates and offers Use Photo Date when the photo has data.</p>'
 +'<p><b>Photo Only</b> hides every overlay.  The next tap brings the same ones back.  They stay hidden when you change the photo.</p>'
 +'<p>The December 2026 map uses drone photos taken November 30 through December 2.\u00a0 Some trees have no dot.\u00a0 The February 2026 and January 2022 overlays show how suspected dead pines looked on those dates.\u00a0 Set the overlay to December 2026 to see its dots on an older photo.</p>'
 +(Object.keys(AREAS).length?'<p>Older dates show areas: pine, hardwood, open ground and so on, judged from that date alone.</p>':'')
 +'<p><b>Older photos</b> go back to '+D.old[D.old.length-1].name.slice(-4)+'.  Most were taken from planes, and single trees show clearly in only a few of them.  The two dates from 1973 to 1983 are very coarse satellite pictures.  December 2019 is the sharpest one and covers Tract 3 only.  Slanted lines mark ground with no photo.</p>'
 +'<p><b>Surrounding imagery</b> fills gaps and extends beyond the selected photo.  When it comes from another date, the map key gives its date and source.</p>'
 +'<p><b>Canopy here</b> on a tree’s card is the canopy height around its dot in December 2026, to the nearest 5 ft.  It comes from photos.  In 65 checks against tree shadows, not measured trees, it was typically within 3 ft, and 90% were within 14 ft.</p>'
 +(Object.keys(DOTS).length?'<p><b>Yellow dots</b> mark likely pines where the photo is clear enough to show individual crowns.  A dashed outline shows the area covered by those marks.  <b>Violet dots and rings</b> are the clearest hardwoods.  <b>Light blue rings</b>, on a few dates, are pines known from another photo.  They show once you zoom in, and they are not in the pine count.  Turn dots or area colors on and off under Layers.</p>':'')
 +(HDS.length?'<p><b>Canopy height</b>, under Layers, draws tree heights in ranges over any photo.  Its dates are in the overlay list, with no photo of their own: '+HDS.map(h=>h.w).join(' and ')+'.  Tap the map for the range at a spot.  The heights come from laser or from photos, and nothing was checked on the ground.</p>':'')
 +'<p><b>Pine survival</b>, under Layers, follows pines in Tracts 2, 3 and 4 from an older photo to December 2026.  Tract 3 can start in January 2022 or December 2019.  With the overlay on January 2022 or Early 2024, it shows the December 2019 pines on that date.</p>'
 +'<p><b>The layers button</b>, below the ruler, lists every overlay: trees, areas, topo, water, and lines and labels.  Each one that is on has a fade slider, from solid at the left to see-through at the right.  Tap the value beside a slider, or double-tap the slider, to put it back.  Contour lines also have a row of colors.  Your slider and color settings are kept on this device only.</p>'
 +'<p><b>Drag the map</b> to move.  Scroll, pinch, or use + and &minus; to zoom.  To turn it, twist two fingers, or hold Shift and drag or press the left or right arrow.  The compass puts north back up.  On a phone, open Map Layers and Zoom for Zoom In and Zoom Out.  When tract names would overlap, green circles show the tract numbers.\u00A0 Zoom in to see the names and individual crowns.</p>'
 +'<p><b>Tap a tree dot</b> for its mapped type and approximate position.  Copy the coordinates or open the area in Google Maps.</p>'
 +'<p><b>Share Map View</b> beside the title copies a link to the current photo, visible layers and map area.\u00a0 Use Back and Forward to revisit a date, layer, tract or cluster.\u00a0 Measurements, device location, fade sliders and contour colors stay on this device.</p>'
 +'<p><b>My Location</b> uses your device’s location while the map is open.\u00a0 The blue dot marks the reported position.\u00a0 The circle shows your device’s estimated accuracy, which can vary under trees.\u00a0 Photos and parcel lines can be off by a different amount.\u00a0 A gray dot is the last position, over 15 seconds old.\u00a0 It disappears at 30 seconds.\u00a0 Tap the target again to stop.\u00a0 The page does not save or share your location.  <b>The ruler</b> measures a distance in feet, or an area in acres once you tap three or more points.</p>'
 +'<h2>Keep in Mind</h2>'
 +'<p class="mut">Nothing here was checked on the ground.\u00a0 Some large crowns have two circles.\u00a0 Some pines have none.\u00a0 Pine totals are estimates.</p>'
 +'<p class="mut">A tree dot marks an approximate spot in a photo.\u00a0 Look for the tree nearby.\u00a0 No one measured its position on the ground.</p>'
 +'<p class="mut">'+PARCEL_NOTE+'</p>'
 +'<p class="mut">Contour heights come from laser data flown '+DAY+'.  Its makers state heights within ~4 inches on open ground and ~6 inches under trees, for 95% of their check points.  Do not use the contour or water lines for grading or drainage work without a ground survey.</p>'
 +'<p class="mut">A leafless hardwood or one in Fall color can look like a dead pine from above.  Photos alone cannot prove the cause of death.  The likely one is on the December 2026 Summary, and a Texas A&amp;M Forest Service forester can check it on site.</p>'
 +'<p class="mut">This page was updated '+D.updated+'.</p>'
 +(/(^|\.)treetracts\.com$/.test(location.hostname)?'':'<p class="mut">This map is also at <a href="https://treetracts.com/familyfarm/">treetracts.com/familyfarm</a>.</p>');

$('lockMaps')?.addEventListener('click',e=>{
 if(e.defaultPrevented||e.button!==0||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
 // On a cached Back after locking this tab, ask the gate for the page again.
 addEventListener('pageshow',back=>{if(back.persisted)location.reload()},{once:true});
});

function userMoved(){moved=1;if(gpsSession)gpsSession.center=null}
for(const e of['pointerdown','wheel','keydown'])map.addEventListener(e,userMoved,true);
$('side').addEventListener('click',userMoved,true);
new ResizeObserver(()=>requestAnimationFrame(resized)).observe(map);
const knownPhoto=id=>D.order.includes(id);
const knownOverlay=id=>knownPhoto(id)&&HAS(id)||HDS.some(h=>h.id===id);
const listOf=v=>(v||'').split(',').filter(Boolean);
// Validate the complete link before starting even the first photo request.  A link lists every layer that is on, also those its date has nothing for.  The ground and old map layers are the same on every date, so one of those that has nothing to show is missing from this edition, like a layer the page does not know.
function validView(q){
 const overlay=q.get('overlay');
 return q.get('map')==='1'&&knownPhoto(q.get('photo'))&&(!overlay||knownOverlay(overlay))&&
  q.has('layers')&&listOf(q.get('layers')).every(k=>OV.some(o=>o.k===k&&(o.g!=='topo'||o.has())));
}
const firstParams=new URLSearchParams(location.hash.slice(1,2049));
const firstPhoto=firstParams.has('compare')||firstParams.has('map')&&!validView(firstParams)?'dec':firstParams.get('photo');
tab('sum');setPhoto(knownPhoto(firstPhoto)?firstPhoto:'dec');size();fit(ALLB,20);
// Freeze the current view before the print layout resizes it.  The scale
// and image share a single bitmap so they always scale together on paper.
// The photo and projected features share their screen coordinates.  Paint them
// again at paper resolution without changing the map camera or fetching tiles.
function paperFrame(crop,ratio,screenOnly=false){
 const dest=$('paper'),w=Math.round(crop.w*ratio),h=Math.round(crop.h*ratio);
 // One landscape sheet has room for about 745 by 743 CSS pixels beside the key.
 const unit=Math.max(w,h)/704;
 const foot=Math.round(42*unit);
 const old=g,oldSheet=sheet,oldBounds=CLB,oldBadges=concealedTractBadges;
 let raster=null;
 try{
  if(!screenOnly){
   raster=document.createElement('canvas');
   raster.width=Math.round(W*ratio);raster.height=Math.round(Hh*ratio);
   g=raster.getContext('2d');
   if(!g||g.isContextLost?.())throw Error('Print surface unavailable');
   sheet=null;printRatio=ratio;printUnit=unit/ratio;
   paint();
  }else{
   // Never copy the previous live frame. It can contain a current or stale GPS fix.
   // paint() clears the whole canvas first and suppresses location during printing.
   paint();
  }
  dest.width=0;dest.height=h+foot;dest.width=w;
  const pen=dest.getContext('2d');
  if(!pen||pen.isContextLost?.()||g.isContextLost?.())throw Error('Print surface unavailable');
  const src=screenOnly?(window.devicePixelRatio||1):ratio;
  pen.drawImage(g.canvas,Math.round(crop.x*src),Math.round(crop.y*src),Math.round(crop.w*src),Math.round(crop.h*src),0,0,w,h);
  pen.setTransform(unit,0,0,unit,0,h);
  const span=w/unit;
  pen.fillStyle='#fff';pen.fillRect(0,0,span,foot/unit);
  pen.fillStyle='#1b1f1a';pen.font='600 15px system-ui';
  const perFoot=.3048*s*ratio/unit;
  let feet=1;
  for(const n of [1,2,5,10,20,50,100,200,500,1000,2000,5000])if(n*perFoot<=Math.min(150,span-76))feet=n;
  pen.fillText(fmt(feet)+' ft',4,20);
  pen.fillRect(4,26,feet*perFoot,4);
  pen.textAlign='right';
  pen.fillText('N',span-26,26);
  pen.save();pen.translate(span-13,21);pen.rotate(turn);
  pen.beginPath();pen.moveTo(0,9);pen.lineTo(0,-9);pen.moveTo(-5,-3);pen.lineTo(0,-9);pen.lineTo(5,-3);
  pen.strokeStyle='#1b1f1a';pen.lineWidth=2;pen.stroke();pen.restore();
  if(pen.isContextLost?.())throw Error('Print surface lost');
 }finally{
  g=old;printRatio=0;printUnit=1;CLB=oldBounds;concealedTractBadges=oldBadges;
  if(!screenOnly){
   if(sheet&&sheet!==oldSheet)sheet.width=0;
   sheet=oldSheet
  }
  if(printMask){printMask.width=0;printMask=null}
  if(raster)raster.width=0;
 }
}
let printExpiry=0;
function clearPrintSheet(){
 clearTimeout(printExpiry);printExpiry=0;
 map.classList.remove('printReady');
 $('paper').width=0;
 $('printDates').textContent='';
 $('printScope').textContent='';
 $('printEstimates').replaceChildren();
}
function printMap(){
 // Preview can ask for another sheet before the first afterprint.
 // Release the old bitmap before allocating any new rendering surfaces.
 clearPrintSheet();
 map.classList.add('printing');
 try{
  if(preparePrint())map.classList.add('printReady');
 }catch{
  // Never offer a partially drawn map or a link from a failed preview.
  clearPrintSheet();
 }finally{draw()}
}
function preparePrint(){
 endTurn();
 const dpr=window.devicePixelRatio||1,farm=turnedBox(ALLB,ALLP);
 const x=home==null?0:Math.max(0,Math.floor(sx(farm[0])-24));
 const y=home==null?0:Math.max(0,Math.floor(sy(farm[1])-24));
 const right=home==null?W:Math.min(W,Math.ceil(sx(farm[2])+24));
 const bottom=home==null?Hh:Math.min(Hh,Math.ceil(sy(farm[3])+24));
 const crop={x,y,w:right-x,h:bottom-y};
 if(!(crop.w>0&&crop.h>0))return false;
 // Bound intermediate layers as well as the final page.  On allocation
 // failure, print the same crop from the normal screen renderer.
 const target=Math.min(6,1800/Math.max(crop.w,crop.h),2600/Math.max(W,Hh),Math.sqrt(4e6/(W*Hh)));
 try{paperFrame(crop,target)}
 catch{
  // Repaint at screen resolution without the device marker.
  paperFrame(crop,Math.min(target,dpr),true)
 }
 printCaption();
 return true;
}
function printCaption(){
  $('printDates').textContent='Photo · '+SHORT(photo);
  const december=yr==='dec'&&!hid&&OV.some(o=>o.g==='trees'&&live(o)&&AL(o.k)>0);
  const visible=o=>live(o)&&AL(o.k)>0;
  const parcelOnly=!hid&&visible(BYO.tract)&&(selSpot<0||AL('clus')===0)&&OV.every(o=>!visible(o)||o.k==='names'||o.k==='tract');
  const heading=$('printHeading');
  heading.classList.toggle('parcelSheet',parcelOnly);
  if(parcelOnly){
   const caption=document.createElement('p');
   caption.textContent='Tract outlines come from county parcel records.';
   const warning=document.createElement('p');
   warning.textContent='The lines are approximate.\u00a0 Use a survey to locate the boundary on the ground.';
   const link=document.createElement('a');
   const view=new URLSearchParams(mapLink().slice(1));
   view.set('layers',visible(BYO.names)?'tract,names':'tract');
   view.delete('spot');
   link.href='https://treetracts.com/familyfarm/#'+view;
   link.textContent='Open This Map';
   const address=document.createElement('p');
   address.textContent='treetracts.com/familyfarm';
   $('printEstimates').replaceChildren(caption,warning,link,address);
  }
  $('printScope').textContent=december?'Map Key · All Six Tracts':'';
  if(!parcelOnly)$('printEstimates').innerHTML=december?
   '<h2>Estimated Pines · December 2026</h2><p>Live, all six tracts<br><b>~'+fmt(al.est[0])+'</b> pines seen from above <span class="rg">(roughly '+fmt(al.est[1])+'–'+fmt(al.est[2])+')</span></p>'+
   '<p>Standing dead, Tracts 2 to 4<br><b>'+est(al.est_dead)+'</b></p>':'';
}
addEventListener('beforeprint',printMap);
addEventListener('afterprint',()=>{
 // Some print dialogs can still need the finished sheet after this event.
 // Restore the interactive renderer independently of the print-only bitmap.
 if(!map.classList.contains('printing'))return;
 map.classList.remove('printing');
 if(map.classList.contains('printReady'))printExpiry=setTimeout(clearPrintSheet,120000);
 resized();draw();
});
for(const name of ['pointerdown','keydown','wheel','click','input','change','hashchange','popstate','pagehide']){
 addEventListener(name,()=>{if(printExpiry)clearPrintSheet()},{capture:true,passive:true});
}
// ---- Share and browser navigation.  Only public map choices enter a link.
// Device fixes, measurements, card coordinates and saved styling stay local.
const shareDialog=$('shareDialog'),shareInput=$('shareLink');

const groupChoices=()=>OV.filter(o=>o.subs&&o.has()).flatMap(o=>o.subs().map(q=>[o.k+'.'+q.c,q]));
function mapLink(){
 endTurn();
 const q=new URLSearchParams({map:'1',photo});
 if(ov)q.set('overlay',ov);
 const layers=OV.filter(o=>hid?hid.has(o.k):o.on()).map(o=>o.k);
 q.set('layers',layers.join(','));
 if(hid)q.set('only','1');
 if(svEarly)q.set('early','1');
 if(hwHid?.length)q.set('under',hwHid.join(','));
 if(svAside?.length)q.set('aside',svAside.join(','));
 const off=groupChoices().filter(([,choice])=>!choice.on()).map(([k])=>k);
 if(off.length)q.set('off',off.join(','));
 if(selSpot>=0&&yr==='dec'&&!hid)q.set('spot',String(D.spots[selSpot].n));
 else if(selTract>=0)q.set('tract',String(selTract+1));
 if(home==null&&!gpsWanted&&!privateView){
  const round=v=>Math.round(v/5)*5;
  const x=round(landX(W/2,Hh/2)),y=round(landY(W/2,Hh/2));
  if(x>=-2016&&x<=4032&&y>=-1880&&y<=3760)q.set('view',[x,y,Number(s.toFixed(4))].join(','));
 }
 return '#'+q.toString();
}
// A link always opens with north up.  Back and Forward keep the angle, unless the view they return to has its own map area.
function restoreView(q,keepTurn=false){
 const id=q.get('photo'),overlay=q.get('overlay')||'';
 if(!validView(q))return false;
 // A turn that is still under way arrives first.  fit() sees to that too, but nothing here should lean on it.
 endTurn();
 const enabled=new Set(listOf(q.get('layers')));
 const cells=listOf(q.get('view')).map(Number);
 const [x,y,z]=cells;
 const camera=cells.length===3&&cells.every(Number.isFinite)&&x>=-2016&&x<=4032&&y>=-1880&&y<=3760&&z>=.05&&z<=30;
 const spot=Number(q.get('spot')),tract=Number(q.get('tract'))-1;
 const only=q.get('only')==='1';
 dismissKey();tpSet(false);closeCard();selTract=-1;
 if(camera||!keepTurn)turnTo(0);
 hid=only?enabled:null;
 hwHid=q.has('under')?listOf(q.get('under')).map(Number).filter(n=>LAYERS.some(l=>l.k===n)):null;
 svAside=q.has('aside')?listOf(q.get('aside')).filter(k=>['read','pine','hard','back'].includes(k)):null;
 svEarly=q.get('early')==='1';
 ov=overlay;
 // Establish the requested overlay before restoring date-dependent filters.
 // setPhoto performs the cross-date cleanup when its refresh sees the change.
 const previous=yr;
 yr=ov||id;
 for(const o of OV){
  const v=!only&&enabled.has(o.k);
  if(o.g==='topo')topoSet(o.k,v);
  else o.put(v);
 }
 const off=new Set(listOf(q.get('off')));
 for(const [key,choice] of groupChoices())choice.put(!off.has(key));
 yr=previous;
 if(hwOn)hwLoad();
 setPhoto(id);
 moved=1;
 if(!only&&yr==='dec'&&D.spots.some(p=>p.n===spot))goSpot(spot);
 else if(Number.isInteger(tract)&&tract>=0&&tract<D.tracts.length)goTract(tract);
 else fit(ALLB,phone()?10:20);
 if(camera){
  // Apply the shared scale on every screen. Only a selected cluster needs
  // a minimal pan when its number would be hidden at the requested center.
  home=null;s=z;ox=W/2-x*z;oy=Hh/2-y*z;draw();
  if(selSpot>=0)revealCardPoint()
 }
 return true;
}
function restoreLegacy(q){
 const ph=q.get('photo'),oq=q.get('overlay'),sh=q.get('shade'),cn=q.get('canopy');
 const tr=Number(q.get('tract'))-1,sp=Number(q.get('spot'));
 if(knownOverlay(oq))ov=oq;
 if(knownPhoto(ph)&&ph!==photo)setPhoto(ph);else if(ov)refresh();
 if(sh&&shadesOf().includes(sh)){shade=sh;refresh()}
 if(q.has('hardwood')){if(yr!=='dec'){ov='dec';refresh()}hwSet(true)}
 if(q.has('canopy')&&HDS.length){ov=HDS.some(h=>h.id===cn)?cn:HDS[0].id;canPick(ov);refresh()}
 if(Number.isInteger(tr)&&tr>=0&&tr<D.tracts.length)goTract(tr);
 if(sp>0&&D.spots.some(p=>p.n===sp))goSpot(sp);
 if(q.toString()){moved=1;draw()}
}
const startParams=new URLSearchParams(mapLink().slice(1));
startParams.set('photo','dec');
const startLink='#'+startParams.toString();
function readMapLink(keepTurn=false,previousHash){
 const q=new URLSearchParams(location.hash.slice(1,2049));
 if(q.has('compare')){
  const dates=q.get('compare').split(','),split=q.get('split');
  if(location.hash.length<=2048&&dates.length===2&&dates[0]!==dates[1]&&dates.every(knownPhoto)&&
     /^(?:100|[1-9]?\d)$/.test(split)&&[...q.keys()].every(k=>['compare','split','area'].includes(k)&&q.getAll(k).length===1)){
   const hash=location.hash,saved=history.state?.backHash;
   const base=typeof saved==='string'?saved:previousHash??startLink;
   if(previousHash===undefined&&saved!==undefined)restoreView(new URLSearchParams(base.slice(1)));
   // A first visit needs a map entry underneath. A fragment navigation already has one.
   try{
    const fresh=previousHash===undefined&&saved===undefined;
    if(fresh)remember('replaceState',base);
    history[fresh?'pushState':'replaceState']({compare:true,backHash:base,place},'',hash);
    compareEntry=true;viewHash=base
   }catch{/* The dialog still works without history. */}
   openComparison({dates,split,area:comparisonArea(q.get('area'))});
  }else{
   restoreView(new URLSearchParams(startLink.slice(1)));
   say('This comparison is unavailable.\u00a0 Showing the whole property.',4500)
  }
 }else if(q.has('map')){
  if(!restoreView(q,keepTurn)){
   restoreView(new URLSearchParams(startLink.slice(1)),keepTurn);
   say('This view is unavailable.\u00a0 Showing the whole property.',4500);
  }
 }else{endTurn();turnTo(0);restoreLegacy(q)}
}
let priorView=null,choiceEvent=null,shownRow=null,viewHash=location.hash;   // the address the map last answered to
// Each entry has a number, so one step Back can be told from Forward and from a jump.
let place=history.state?.place||0;
readMapLink();
function remember(method,hash,shown,again){
 const n=method==='pushState'?place+1:place;
 try{
  history[method]({farmView:hash,place:n,shown,again},'',hash);
  // Back returns to the Show button by itself, and Safari would then put its own saved scroll over that.
  history.scrollRestoration=shown?'manual':'auto';
  place=n;viewHash=location.hash
 }catch(e){/* Sharing still works if browser history is unavailable. */}
}
// The Show buttons of one date in Counts by Date:  a date can have one in each of its two lists.
const dateButtons=date=>[...$('td').querySelectorAll('#tdates button[data-date]')].filter(b=>b.dataset.date===date);
// Back from a date opened in Counts by Date returns to the button that opened it, with the sheet up on an upright phone.
function backToRow(date,nth){
 const button=dateButtons(date)[nth];
 if(!button||document.body.classList.contains('full'))return false;
 tab('tracts');$('tdates').open=true;
 button.focus({preventScroll:true});button.scrollIntoView({block:'center',behavior:'instant'});
 if(peekView.matches&&scrollY<map.offsetHeight)scrollTo(0,map.offsetHeight);
 return true
}
const historyActions='select[data-s],[data-ov],[data-sub],[data-po],[data-sv],[data-spot],#sp tr[data-n],#p-tracts tr[data-i],#tdates button[data-date],#b-2026,#b-sv,#b-sv2,#matchPhoto,#zf';
function mapChoice(e){
 if(!e.target.closest)return false;
 const button=e.target.closest(historyActions);
 if(!button)return false;
 const field=button.matches('select,input');
 return field?e.type==='change':e.type==='click'||e.type==='keydown'&&(e.key==='Enter'||e.key===' ');
}
// One entry per deliberate navigation.  Camera motion alone adds no entries.
for(const type of ['change','click','keydown']){
 document.addEventListener(type,e=>{
  if(!mapChoice(e))return;
  priorView=mapLink();choiceEvent=e;
  const b=e.target.closest('#tdates button[data-date]');
  shownRow=b?[b.dataset.date,dateButtons(b.dataset.date).indexOf(b)]:null
 },true);
 document.addEventListener(type,e=>{
  if(!priorView||choiceEvent!==e)return;
  const before=priorView,after=mapLink();priorView=choiceEvent=null;
  // A Show button that moves the focus out of the list is a step too, though the date may be open already.  The same button pressed again adds none.
  const row=shownRow?.join(),step=row&&history.state?.again!==row&&!document.activeElement?.closest('#tdates');
  if(before!==after||step){remember('replaceState',before,shownRow);remember('pushState',after,undefined,row)}
 });
}
window.addEventListener('popstate',e=>{
 const previousHash=viewHash,comparing=$('compare').open,dropped=droppingEntry;
 // Forward to a dismissed shared comparison returns to its map.
 if(e.state?.compare&&typeof e.state.backHash==='string'){
  history.replaceState({place:e.state.place},'',e.state.backHash||location.pathname+location.search)
 }
 const same=location.hash===viewHash;
 const shown=e.state?.place===place-1&&e.state.shown;
 viewHash=location.hash;droppingEntry=false;place=e.state?.place||0;
 if(same&&dropped){if(comparing)enterCompare();return}
 if(shareDialog.open)closeShare();
 if(comparing){compareEntry=false;$('compare').close()}
 // The address names the same view, so only the comparison's own entry came or went:  the map stays as it is.
 if(same&&(comparing||e.state?.compare))return;
 priorView=null;
 // The page's own entries say so, the comparison's too.  A link opened in this tab does not.
 const ours=!!(e.state?.farmView||e.state?.compare);
 if(!location.hash)restoreView(new URLSearchParams(startLink.slice(1)),ours);
 else readMapLink(ours,previousHash);
 // Except on an entry that returns to a Show button, the browser puts back its own saved scroll after this event, so the page moves a frame later.
 requestAnimationFrame(()=>{
  if(shown&&backToRow(...shown))return;
  // On a phone a restored tract can leave the focus on its card, or a button in it, below the screen.  The map takes it then.
  const a=document.activeElement,card=$('td'),r=a.getBoundingClientRect();
  if(phone()&&card.contains(a)&&(r.top>=innerHeight||r.bottom<=0))cv.focus({preventScroll:true})
 });
});
function closeShare(){
 if(shareDialog.close)shareDialog.close();else shareDialog.removeAttribute('open');
 ($('compare').open?$('cmpShare'):$('share')).focus({preventScroll:true});
}
$('share').onclick=()=>openShare(mapLink(),false);
function openShare(link,comparison){
 $('shareTitle').textContent=comparison?'Share Comparison':'Share Map View';
 shareInput.setAttribute('aria-label',comparison?'Comparison link':'Map link');
 shareInput.value=location.origin+location.pathname+link;
 $('shareResult').textContent='';
 $('shareNative').hidden=typeof navigator.share!=='function';
 const q=new URLSearchParams(link.slice(1));
 $('shareNote').textContent=(comparison?(q.has('area')?
  'Includes both photos, the divider and the comparison area.':'Includes both photos and the divider.\u00a0 The link opens at the whole property, without your area or zoom.'):q.has('view')?
  'Includes this map area, photo and layers.':(gpsWanted||privateView)?
  'Includes the selected photo and layers, without your map center or zoom.':'Includes the selected photo and layers.')+
  '\u00a0 Your location and measurements stay private.';
 if(shareDialog.showModal)shareDialog.showModal();else shareDialog.setAttribute('open','');
 $('copyView').focus({preventScroll:true});
}
$('closeShare').onclick=closeShare;
$('copyView').onclick=async()=>{
 try{
  await navigator.clipboard.writeText(shareInput.value);
  $('shareResult').textContent=$('compare').open?'Comparison link copied.':'Map link copied.';
 }catch(e){
  shareInput.focus();shareInput.select();shareInput.setSelectionRange(0,shareInput.value.length);
  $('shareResult').textContent='Copy the selected link using your device controls.';
 }
};
$('shareNative').onclick=async()=>{
 try{await navigator.share({title:document.title,url:shareInput.value})}
 catch(e){if(e.name!=='AbortError')$('shareResult').textContent='Sharing is unavailable.\u00a0 Choose Copy Link instead.'}
};

// ---- downloads.  The Tracts tab shows one closed line, "Download These Tables", that opens the list of the table files of this build.  The list comes from exports/index.json, which pack.py writes beside the page's data in the same run.  It is used only while it names the build of the page's own data, and a file is saved only after its bytes match the sha256 in that list.  So a table from another build, or one that came through changed, never reaches the reader.  Without a list, or without a way to check a file, the line stays hidden:  no dead link.
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
// the state lives on the page, because the Tracts tab is drawn before this end of the script has run
function dlState(){return globalThis.DL||(globalThis.DL={files:null,open:false,note:'',busy:''})}
const HEX64=/^[0-9a-f]{64}$/;
// the list as the page may use it:  whole, and naming the build b of the page that reads it
function dlTake(list,b){
 if(!list||typeof list!=='object'||list.build!==b||!Array.isArray(list.files)||!list.files.length)return null;
 const seen=new Set();
 for(const x of list.files){
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).sort().join()!=='about,bytes,name,rows,sha256,title')return null;
  if(typeof x.name!=='string'||!/^[A-Za-z0-9-]+\.(csv|txt)$/.test(x.name)||seen.has(x.name)||typeof x.title!=='string'||typeof x.about!=='string'||x.title.length>80||x.about.length>160)return null;
  if(typeof x.sha256!=='string'||!HEX64.test(x.sha256)||!Number.isInteger(x.bytes)||x.bytes<0||!(x.rows===null||Number.isInteger(x.rows)&&x.rows>=0))return null;
  seen.add(x.name);
 }
 return list.files.map(x=>({name:x.name,title:x.title,about:x.about,sha256:x.sha256,bytes:x.bytes}));
}
function dlLabel(x){return x.title+(dlState().busy===x.name?' (downloading…)':'')}
function dlItems(){const s=dlState();return s.files?s.files.map(x=>'<li><button type="button" data-file="'+esc(x.name)+'"'+(s.busy?' aria-disabled="true"':'')+'><span>'+esc(dlLabel(x))+'</span><small>'+esc(x.about)+'</small></button></li>').join(''):''}
function dlBox(){const s=dlState();return '<details id="dl" class="dlBox"'+(s.files?'':' hidden')+(s.open?' open':'')+'><summary>Download These Tables</summary><p id="dlNote" class="dlNote" role="status"></p><ul>'+dlItems()+'</ul></details>'}
// whether the buttons on the page already say what the list says
function dlSame(ul){const f=dlState().files||[],b=[...ul.querySelectorAll('[data-file]')];return b.length===f.length&&b.every((e,i)=>e.dataset.file===f[i].name&&e.querySelector('span').textContent===dlLabel(f[i])&&e.querySelector('small').textContent===f[i].about)}
// The list is asked for again each time it opens.  The same list leaves the buttons alone, so a press or the keyboard's place is not lost when the answer comes.  Another list keeps the place on the same file, or on the line above when that file is gone
function dlShow(){
 const d=$('dl');if(!d)return;
 const s=dlState(),ul=d.querySelector('ul');
 d.hidden=!s.files;if(!s.files)d.open=false;
 if(!dlSame(ul)){
  const held=ul.contains(document.activeElement)&&document.activeElement.dataset.file;
  ul.innerHTML=dlItems();
  if(held&&s.files)([...ul.querySelectorAll('[data-file]')].find(b=>b.dataset.file===held)||d.querySelector('summary')).focus({preventScroll:true});
 }
 dlNote()
}
function dlNote(){const n=$('dlNote');if(n)n.textContent=dlState().note}
function dlType(name){return /\.csv$/.test(name)?'text/csv':/\.json$/.test(name)?'application/json':'text/plain'}
// One file is saved at a time.  Meanwhile every button says it is unavailable, but keeps its focus and still answers a click.  The buttons are changed in place, so the list is not redrawn under the finger
function dlBusy(){const s=dlState();for(const b of document.querySelectorAll('#dl [data-file]')){const f=s.files&&s.files.find(x=>x.name===b.dataset.file);if(!f)continue;if(s.busy)b.setAttribute('aria-disabled','true');else b.removeAttribute('aria-disabled');b.querySelector('span').textContent=dlLabel(f)}}
function dlLoad(){
 const b=D.build,s=dlState();
 if(typeof b!=='string'||!HEX64.test(b)||!globalThis.crypto||!crypto.subtle){s.files=null;dlShow();return Promise.resolve(false)}
 return fetch('exports/index.json?b='+b,{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null).then(list=>{
  s.files=dlTake(list,b);if(!s.files)s.open=false;
  dlShow();
  return !!s.files;
 });
}
const DL_WAIT=30000;  // a file that has not come through whole by then is given up, so the list is free again
async function dlSave(name){
 const s=dlState(),b=D.build,f=s.files&&s.files.find(x=>x.name===name);
 if(!f)return;
 if(s.busy){s.note=s.busy===name?'That file is still downloading.':'Another file is still downloading.\u00a0 Choose this one when it finishes.';dlNote();return}
 s.busy=name;s.note='';dlNote();dlBusy();
 let note='';
 const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),DL_WAIT);
 try{
  const r=await fetch('exports/'+name+'?b='+b,{cache:'no-store',signal:stop.signal});
  if(!r.ok)throw new Error('missing');
  const data=await r.arrayBuffer();
  const sum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('');
  if(sum!==f.sha256||data.byteLength!==f.bytes)throw new Error('changed');
  // each file is saved as its own type, so a browser keeps the name's ending
  const url=URL.createObjectURL(new Blob([data],{type:dlType(name)}));
  const a=document.createElement('a');a.href=url;a.download=name;a.hidden=true;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 }catch(e){
  note=stop.signal.aborted?'That file took too long.\u00a0 Try again when your connection is better.':e.message==='changed'?'That file did not come through whole.\u00a0 Try again.':'That file could not be fetched just now.\u00a0 Try again, or reload the page for the latest tables.';
 }finally{
  clearTimeout(timer);
  // the list may have gone while the file was on its way, and the next save must still be free to start
  s.busy='';s.note=note;dlBusy();dlNote();
 }
}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('#dl [data-file]');if(b)dlSave(b.dataset.file)});
// opening the line asks for the list again, so a page left open across a new edition shows what that edition still has
document.addEventListener('toggle',e=>{if(e.target.id==='dl'){dlState().open=e.target.open;if(e.target.open)dlLoad()}},true);
document.addEventListener('toggle',e=>{if(e.target.id==='ts')globalThis.TSOpen=e.target.open},true);
document.addEventListener('toggle',e=>{if(e.target.id==='tdates')globalThis.TDOpen=e.target.open},true);
dlLoad();

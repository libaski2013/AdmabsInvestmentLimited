// Top-view vehicle artwork, copied from Babstech Tracking (public/asset-icons.js) so the
// Admabs fleet map shows the same icons. Each vehicle's nose points north; the map
// rotates it to the direction of travel. Keep in step with Babstech when it changes.
const KINDS=new Set(['vehicle','pickup','van','truck','tanker','trailer','bus','motorcycle','bicycle','construction','boat','container','generator','fixed','suv','taxi','ambulance','minibus','schoolbus','flatbed','tipper','tractor','forklift','tricycle','articulated','excavator','other']);
const rect=(x,y,w,h,fill,rx=3)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`;
const line=(d,stroke='#183b4e',w=1.5)=>`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const wheel=(x,y,h=12)=>rect(x,y,5,h,'#18222a',2);
const wheels=(ys)=>ys.map(y=>wheel(7,y)+wheel(36,y)).join('');
const light=(x,y)=>rect(x,y,6,3,'#f4e8b0',1);
const windshield=(y=15)=>`<path d="M13 ${y} Q24 ${y-4} 35 ${y} L33 ${y+9} Q24 ${y+7} 15 ${y+9}Z" fill="#293f52" stroke="#101e2b" stroke-width=".8"/>`;
const cab=(color,top=5,bottom=29)=>rect(10,top,28,bottom-top,color,6)+windshield(top+6)+light(12,top+1)+light(30,top+1)+rect(14,bottom-5,20,3,'#9cb1bd',1);
const car=(color,kind='vehicle')=>{
 const tall=['suv','van','ambulance','minibus','bus','schoolbus'].includes(kind);
 const bottom=tall?68:59,top=tall?7:12;
 const ext=kind==='pickup'?rect(13,38,22,17,'#263d4d',2)+line('M15 42h18M15 47h18M15 52h18','#738c9d',.9):kind==='taxi'?rect(19,31,10,5,'#ffdf71',1):kind==='ambulance'?rect(19,35,10,4,'#d83a42',1)+rect(22,32,4,10,'#d83a42',1):['bus','schoolbus','minibus'].includes(kind)?[29,37,45,53].map(y=>rect(12,y,3,5,'#283e50',1)+rect(33,y,3,5,'#283e50',1)).join(''):rect(14,35,20,13,color,2);
 return wheels([top+7,bottom-12])+rect(10,top,28,bottom-top,color,kind==='bus'||kind==='schoolbus'?4:9)+windshield(top+8)+light(12,top+3)+light(30,top+3)+rect(13,bottom-5,7,3,'#c72f39',1)+rect(28,bottom-5,7,3,'#c72f39',1)+ext+(kind==='pickup'?'':rect(15,bottom-12,18,6,'#476373',3))+(kind==='ambulance'?rect(13,top+22,7,3,'#d34038',1)+rect(28,top+22,7,3,'#388ad5',1):'');
};
const truck=(color,kind)=>{
 const tank=kind==='tanker',artic=kind==='articulated'||kind==='trailer';
 let load;
 if(tank)load=rect(10,29,28,43,'#aabac4',10)+rect(12,30,24,41,'#cbd6dc',9)+rect(16,30,5,41,'#f0f4f6',3)+rect(30,33,4,36,'#8297a4',2)+line('M12 43h24M12 55h24','#e06b2c',2)+[37,50,63].map(y=>`<circle cx="24" cy="${y}" r="3.7" fill="#798d9c" stroke="#edf0f0" stroke-width="1.2"/>`).join('')+line('M14 33V68M34 33V68','#657b8b',.8);
 else if(kind==='flatbed')load=rect(9,29,30,43,'#708594',2)+[34,41,48,55,62,69].map(y=>line(`M11 ${y}h26`,'#b4bdc4',1)).join('');
 else if(kind==='tipper')load=rect(9,28,30,44,'#ce9137',3)+rect(13,32,22,36,'#74563c',2)+line('M13 32l22 36M35 32L13 68','#c6a177',1);
 else load=rect(9,artic?27:29,30,artic?45:43,kind==='trailer'?'#ba7652':color,3)+rect(13,31,22,39,'#afc2ce',2)+line('M13 35h22M13 40h22M13 45h22M13 50h22M13 55h22M13 60h22M13 65h22','#728d9e',1)+line('M24 31v39','#d5e0e4',1.2);
 return wheels([11,48,62])+rect(18,17,12,50,'#1b2933',2)+(kind==='trailer'?rect(19,16,10,13,'#8294a0',2):cab(tank?'#f2f5f7':color))+load+rect(12,70,6,2,'#d43b3e',1)+rect(30,70,6,2,'#d43b3e',1);
};
export function mapAssetIcon(category,custom=[]){
 const c=custom.find(x=>x.id===category),k=c?.icon||category,color=c?.color||({vehicle:'#1b9ebe',pickup:'#2777bc',suv:'#476a91',taxi:'#e6bb37',ambulance:'#f4f6f7',van:'#e3e9ed',minibus:'#1c9c80',bus:'#106fa5',schoolbus:'#ffc64a',truck:'#256aaf',articulated:'#338ba7'}[k]||'#24a08d');
 const body=KINDS.has(k)&&k!=='other'?k:'other';
 let art;
 if(['vehicle','pickup','suv','taxi','ambulance','van','minibus','bus','schoolbus'].includes(body))art=car(color,body);
 else if(['tanker','truck','trailer','flatbed','tipper','articulated'].includes(body))art=truck(color,body);
 else if(['motorcycle','bicycle','tricycle'].includes(body)){
  art=rect(21,8,6,17,'#182a36',3)+rect(21,51,6,17,'#182a36',3)+line('M13 21H35M24 20v37','#162b38',3)+rect(18,25,12,24,body==='bicycle'?'#b4c5ce':color,5)+rect(19,42,10,9,'#2c3e4a',3)+light(21,17)+(body==='tricycle'?wheel(9,46,15)+wheel(33,46,15)+rect(12,36,24,19,color,5):'');
 }else if(['construction','excavator','tractor','forklift'].includes(body)){
  art=rect(6,22,9,42,'#2a343b',3)+rect(33,22,9,42,'#2a343b',3)+rect(12,25,24,35,'#d69a32',4)+rect(15,30,18,16,'#3b5668',3)+(body==='forklift'?line('M18 27V7M30 27V7','#303d47',4):body==='tractor'?rect(19,10,10,25,'#479b59',3):body==='construction'?rect(5,12,38,8,'#758893',2)+line('M14 20l4 17M34 20l-4 17','#dea840',3):line('M24 42L25 18 34 8','#e1ab41',7)+rect(28,5,14,8,'#647780',2));
 }else if(body==='boat')art='<path d="M24 5Q40 24 36 66H12Q8 24 24 5Z" fill="#eef3f5" stroke="#164766" stroke-width="1.7"/>'+rect(15,28,18,25,'#4791ac',5)+rect(18,30,12,10,'#244a65',3);
 else if(body==='container')art=rect(9,9,30,60,'#bc7252',3)+Array.from({length:7},(_,i)=>line(`M12 ${17+i*7}h24`,'#e6b698')).join('');
 else if(body==='generator')art=rect(9,16,30,44,'#b2c3cc',4)+rect(12,21,24,12,'#34495a',3)+line('M25 37l-7 10h7l-2 8 8-12h-7z','#eabc45',2);
 else if(body==='fixed')art='<path d="M7 31L24 14 41 31v32H7Z" fill="#d1e0e7" stroke="#34566b" stroke-width="2"/>'+rect(18,42,12,21,'#56748c',2);
 else art=rect(10,21,28,34,'#8ba4b5',5)+line('M10 31h28M24 21v34','#415d6d');
 return `<svg class="map-vehicle-art" viewBox="0 0 48 76" width="48" height="76" aria-hidden="true" focusable="false">${art}</svg>`;
}

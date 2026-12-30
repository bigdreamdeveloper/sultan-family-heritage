import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
const PREVIEW = false;
const $=q=>document.querySelector(q), $$=q=>[...document.querySelectorAll(q)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0'), branchName=b=>b?'Cabang '+pad(b):'Generasi pertama';
const normalize=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
const initials=s=>(s||'?').replace(/\b(bin|binti|haji|hajjah)\b/gi,'').trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
const uid=()=>globalThis.crypto?.randomUUID?.()||'id-'+Date.now()+'-'+Math.random().toString(36).slice(2);
const now=()=>new Date().toISOString();
let view='home',radialBranch=1,treeMode='radial',branch=0,role='pending',memberBranch=0,query='',filterBranch='all',zoom=1,modalClose=null,activeFocus=null,toastTimer;
let state={people:[],requests:[],access:[]}, account=null, versions=new Map(), photoUrls=new Map(), syncing=false;
const person=id=>state.people.find(p=>p.id===id);
const active=()=>state.people.filter(p=>!p.archived);
const named=id=>person(id)?.name||'Belum dinyatakan';
const primary=b=>{const p=person('b'+pad(b));return p&&!p.archived?p:active().find(p=>p.branch===b&&p.gen===2&&hasLineage(p));};
const hasLineage=p=>{if(!p)return false;let seen=new Set();function check(q){if(!q||seen.has(q.id))return false;seen.add(q.id);return q.gen===1||check(person(q.father))||check(person(q.mother))}return check(p)};
const childrenOf=id=>active().filter(p=>p.father===id||p.mother===id);
const spouseIds=p=>Array.isArray(p?.spouses)?p.spouses:(p?.spouse?[p.spouse]:[]);
const spousesOf=p=>spouseIds(p).map(person).filter(q=>q&&!q.archived);
const spouseNames=p=>spouseIds(p).map(named).join(', ')||'Belum dinyatakan';
const familyChildren=p=>childrenOf(p.id);
const branchPeople=b=>active().filter(p=>p.branch===b);
const canEdit=p=>!!p&&!p.archived&&(role==='admin'||(role==='member'&&memberBranch>0&&p.branch===memberBranch&&p.gen!==1));
const canAddBranch=b=>role==='admin'||(role==='member'&&memberBranch>0&&(!b||Number(b)===memberBranch));
const canReview=()=>role==='admin';
const label=p=>p?.gen===1?'Generasi 1':hasLineage(p)?'Generasi '+p.gen:'Pasangan · G'+p.gen;
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),3500)}
// A crop is presentation metadata, not a replacement for the uploaded photo.
const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
function safeCrop(raw){
 if(!raw||typeof raw!=='object')return null;
 const ratio=Number(raw.ratio),zoom=Number(raw.zoom),x=Number(raw.x),y=Number(raw.y);
 if(![ratio,zoom,x,y].every(Number.isFinite)||ratio<.01||ratio>100)return null;
 return {ratio,zoom:clamp(zoom,1,12),x:clamp(x,0,1),y:clamp(y,0,1)};
}
function cropVars(raw){
 const c=safeCrop(raw);if(!c)return '';
 const w1=(100*c.zoom).toFixed(4), w2=(100*c.zoom*c.ratio).toFixed(4);
 const h1=(100*c.zoom/c.ratio).toFixed(4), h2=w1;
 return '--cw:min('+w1+'cqw,'+w2+'cqh);--ch:min('+h1+'cqw,'+h2+'cqh);--cx:'+c.x.toFixed(5)+';--cy:'+c.y.toFixed(5)+';--posx:'+(c.x*100).toFixed(3)+'%;--posy:'+(c.y*100).toFixed(3)+'%';
}
function photoMarkup(src,crop,alt=''){
 const attrs=' alt="'+esc(alt)+'" referrerpolicy="no-referrer" draggable="false" src="'+esc(src)+'"';
 if(!safeCrop(crop))return '<img loading="lazy"'+attrs+'>';
 return '<span class="crop-image" style="'+cropVars(crop)+'"><img'+attrs+'></span>';
}
function avatar(p,cls='',overrideSrc=''){
 const v=(p?.branch||0)%6;const src=overrideSrc||photoUrls.get(p?.photo)||'';
 return '<span class="avatar p'+v+' '+cls+'" aria-hidden="true">'+(src?photoMarkup(src,p?.photoCrop):esc(initials(p?.name)))+'</span>';
}
const tag=(text,style='')=>'<span class="tag '+style+'">'+esc(text)+'</span>';
function metrics(){const a=active(),lineage=a.filter(p=>p.gen>1&&hasLineage(p));const gens=new Set(a.map(p=>p.gen));return '<div class="summary-cards">'+metric('Cabang keluarga',16,'♧','Daripada generasi pertama')+metric('Ahli berdaftar',a.length,'▦','Termasuk pasangan')+metric('Keturunan',lineage.length,'♙','Anak, cucu dan cicit')+metric('Generasi',Math.max(...gens,0),'◫','Dalam rekod semasa')+'</div>'}
function metric(k,n,ic,s){return '<div class="metric"><div class="metric-label">'+esc(k)+'<span class="metric-icon">'+ic+'</span></div><strong>'+n+'</strong><small>'+esc(s)+'</small></div>'}
function page(title,sub,actions=''){return '<div class="pagehead"><div><h1>'+esc(title)+'</h1><p>'+esc(sub)+'</p></div><div class="actions">'+actions+'</div></div>'}
const addButton=(data='',b=0)=>!canAddBranch(b)?'':'<button class="btn primary" data-action="add" '+data+'><span aria-hidden="true">＋</span> Tambah ahli</button>';
function founder(p){if(!p)return '';return '<button class="founder polaroid" data-profile="'+esc(p.id)+'"><span class="photo-tape" aria-hidden="true"></span><div class="portrait-window">'+avatar(p)+'</div><div class="portrait-caption"><b>'+esc(p.nickname)+'</b><small>'+esc(p.name)+'</small></div></button>'}
function rootPage(){
 const a=person('root-a'),b=person('root-b'),membersAll=active(),generations=Math.max(...membersAll.map(p=>p.gen),0);
 const cards=Array.from({length:16},(_,i)=>{let p=primary(i+1),members=branchPeople(i+1),desc=members.filter(q=>hasLineage(q)&&q.gen>2);if(!p)return '<button class="branch-card" data-branch="'+(i+1)+'"><span class="branch-code">Cabang '+pad(i+1)+'</span><strong>Belum diisi</strong></button>';
 return '<button class="branch-card album-card tone-'+(i%4)+'" data-branch="'+(i+1)+'"><div class="album-image">'+avatar(p)+'<div class="album-corner">'+pad(i+1)+'</div><span class="album-edge" aria-hidden="true"></span></div><div class="album-caption"><strong>Keluarga '+esc(p.nickname)+'</strong><small>'+esc(p.name!==p.nickname?p.name:spousesOf(p).map(sp=>sp.nickname).join(' & '))+'</small><div class="card-foot"><span>'+members.length+' ahli</span><span class="foot-dot">·</span><span>'+desc.length+' keturunan</span></div></div></button>'}).join('');
 return '<section class="heritage-hero"><div class="hero-copy"><div class="hero-kicker">Salasilah keluarga</div><h1>Satu akar.<br><em>Seribu cerita.</em></h1><p>Kenali asal usul kita, terokai setiap cabang dan sambung kisah The Sultan Family dari generasi ke generasi.</p><div class="hero-actions"><a class="btn primary" data-nav="tree" href="#tree">Terokai salasilah</a>'+addButton()+'</div><div class="heritage-stats"><span><b>16</b> cabang</span><span class="stat-dot"></span><span><b>'+membersAll.length+'</b> ahli</span><span class="stat-dot"></span><span><b>'+generations+'</b> generasi</span></div></div><div class="hero-album"><div class="album-mat"><div class="album-label">Di sinilah segalanya bermula</div><div class="founders">'+founder(a)+'<span class="union" aria-label="Pasangan">♡</span>'+founder(b)+'</div><div class="album-note">Atuk &amp; Nenek · Generasi pertama</div></div></div></section><section id="cabang" class="branch-collection"><div class="collection-heading"><div><h2>16 cabang, satu keluarga.</h2><p>Pilih album keluarga dari anak sulung hingga anak bongsu.</p></div></div><div class="branch-grid">'+cards+'</div></section>';
}
function nodeCard(p,b){if(!p||p.archived)return '';const cross=p.branch!==b&&p.branch!==0;return '<button class="node-card '+(cross?'cross':'')+'" data-profile="'+esc(p.id)+'">'+avatar(p)+'<div><strong>'+esc(p.nickname||p.name)+'</strong><small>'+(cross?esc(branchName(p.branch)):'G'+p.gen)+'</small></div></button>'}
function familyNode(p,b,depth=0,seen=new Set()){
 if(!p||p.archived||seen.has(p.id)||depth>7)return '';
 const next=new Set(seen);next.add(p.id);
 const spouses=spousesOf(p);spouses.forEach(sp=>next.add(sp.id));
 const children=familyChildren(p).filter(c=>c.gen>p.gen&&!next.has(c.id));
 const childTree=kids=>kids.length?'<div class="child-list">'+kids.map(c=>familyNode(c,b,depth+1,next)).join('')+'</div>':'';
 const otherParent=c=>c.father===p.id?c.mother:c.father;
 if(spouses.length<2){
   const sp=spouses[0];return '<div class="family-node"><div class="family-pair">'+nodeCard(p,b)+(sp?'<span class="marriage-line" aria-label="Pasangan">♡</span>'+nodeCard(sp,b):'')+'</div>'+childTree(children)+'</div>';
 }
 const groups=spouses.map(sp=>'<div class="family-node partner-group"><div class="partner-label">♡ Pasangan</div>'+nodeCard(sp,b)+childTree(children.filter(c=>otherParent(c)===sp.id))+'</div>');
 const other=children.filter(c=>!spouses.some(sp=>sp.id===otherParent(c)));
 if(other.length)groups.push('<div class="family-node partner-group"><div class="partner-label">Ibu / bapa lain belum dikaitkan</div>'+childTree(other)+'</div>');
 return '<div class="family-node multi-family"><div class="family-pair">'+nodeCard(p,b)+'</div><div class="child-list partner-groups">'+groups.join('')+'</div></div>';
}
function branchPage(){
 const p=primary(branch),list=branchPeople(branch);const name=p?.nickname||branchName(branch);
 return '<div class="backrow"><button class="btn outline sm" data-action="allbranches">Semua cabang</button>'+tag(branchName(branch),'sand')+'</div>'+page(name+' · '+branchName(branch),'Keturunan keluarga ini dan hubungan dengan cabang lain.'+(role==='member'&&branch!==memberBranch?' · Paparan sahaja untuk cabang ini.':''),addButton('data-prebranch="'+branch+'"',branch))+'<section class="panel"><div class="panel-head"><div><h2>Salasilah '+esc(name)+'</h2><p>Sentuh profil untuk lihat butiran. Leret carta ke kiri atau kanan jika perlu.</p></div><div class="actions"><button class="iconbtn" data-action="zoomout" aria-label="Kecilkan carta">−</button><button class="btn outline sm" data-action="zoomreset">'+Math.round(zoom*100)+'%</button><button class="iconbtn" data-action="zoomin" aria-label="Besarkan carta">＋</button></div></div><div class="tree-scroll"><div class="tree-inner" style="zoom:'+zoom+'">'+(p?familyNode(p,branch):'<div class="empty"><strong>Cabang belum lengkap</strong><p>Tambah ahli untuk membina salasilah.</p></div>')+'</div></div><div class="legend"><span><i></i>Ahli cabang ini</span><span><i class="goldkey"></i>Hubungan cabang lain</span><span>♡ Pasangan</span></div></section><section class="panel"><div class="panel-head"><div><h2>Ahli cabang</h2><p>'+list.length+' rekod dalam cabang ini</p></div></div><div class="panel-body"><div class="people-grid">'+list.map(personCard).join('')+'</div></div></section>';
}
function personCard(p){return '<button class="person-card" data-profile="'+esc(p.id)+'">'+avatar(p)+'<div><strong>'+esc(p.name)+'</strong><small>'+esc(branchName(p.branch))+' · G'+p.gen+'</small></div>'+tag(hasLineage(p)?'Keturunan':'Pasangan',hasLineage(p)?'':'sand')+'</button>'}
function directory(){return page('Direktori ahli','Cari nama dan lihat profil semua ahli keluarga.',addButton())+'<div class="toolbar"><label class="searchbox"><span class="magnify"></span><input type="search" id="dirSearch" aria-label="Cari nama atau panggilan" placeholder="Cari nama atau panggilan" value="'+esc(query)+'"></label><select id="dirBranch" aria-label="Tapis cabang"><option value="all">Semua cabang</option><option value="0" '+(filterBranch==='0'?'selected':'')+'>Generasi pertama</option>'+Array.from({length:16},(_,i)=>'<option value="'+(i+1)+'" '+(filterBranch===String(i+1)?'selected':'')+'>'+branchName(i+1)+'</option>').join('')+'</select></div><div id="dirResults"></div>'}
function dirResults(){const el=$('#dirResults');if(!el)return;const q=normalize(query);let list=active().filter(p=>(filterBranch==='all'||String(p.branch)===filterBranch)&&(!q||normalize(p.name+' '+p.nickname).includes(q)));el.innerHTML='<p class="subheading">'+list.length+' ahli ditemui</p>'+(list.length?'<div class="people-grid">'+list.map(personCard).join('')+'</div>':'<div class="panel empty"><strong>Tiada padanan</strong><p>Cuba kata carian yang lain atau pilih semua cabang.</p></div>')}
function overview(){let a=active();let bars=Array.from({length:16},(_,i)=>{let n=branchPeople(i+1).length,max=Math.max(...Array.from({length:16},(_,j)=>branchPeople(j+1).length),1);return '<div class="bar-row"><span>'+branchName(i+1)+'</span><div class="bar-track"><div class="bar-fill" style="width:'+n/max*100+'%"></div></div><b>'+n+'</b></div>'}).join('');let gens=[...new Set(a.map(p=>p.gen))].sort((x,y)=>x-y);return page('Ringkasan','Statistik keluarga yang dikemas kini daripada rekod semasa.',addButton())+metrics()+'<div class="overview-grid"><section class="panel"><div class="panel-head"><div><h2>Ahli mengikut cabang</h2><p>Bilangan profil unik</p></div></div><div class="panel-body bars">'+bars+'</div></section><section class="panel"><div class="panel-head"><div><h2>Generasi keluarga</h2><p>Termasuk pasangan</p></div></div><div class="panel-body bars">'+gens.map(g=>{const n=a.filter(p=>p.gen===g).length;return '<div class="bar-row"><span>Generasi '+g+'</span><div class="bar-track"><div class="bar-fill" style="width:'+n/a.length*100+'%"></div></div><b>'+n+'</b></div>'}).join('')+'<div class="notice" style="margin-top:22px">Hubungan antara dua cabang dikira sekali sahaja, kerana satu individu mempunyai satu profil unik.</div></div></section></div>'}
function statusLabel(s){return ({pending:'Menunggu',approved:'Diluluskan',rejected:'Ditolak',revoked:'Akses ditarik balik'})[s]||s}
function reviewPage(){const pending=state.requests.filter(r=>r.status==='pending');return page('Semakan rekod','Semak cadangan ahli sebelum dimasukkan ke salasilah.')+'<section class="panel"><div class="panel-head"><div><h2>Menunggu kelulusan</h2><p>'+pending.length+' permintaan aktif</p></div></div><div class="panel-body">'+(!canReview()?'<div class="empty"><strong>Akses admin diperlukan</strong></div>':pending.length?pending.map(r=>{
 const old=person(r.data.id), d=r.data;
 if(r.type==='archive')return '<div class="proposal"><h4>'+esc(old?.name||d.name)+'</h4><p>Permohonan padam / arkib · '+esc(r.by)+(old?' · '+esc(branchName(old.branch)):'')+'</p><p>Jika diluluskan, rekod dikeluarkan daripada salasilah tetapi boleh dipulihkan dalam tong kitar semula.</p><div class="actions"><button class="btn danger sm" data-action="approve" data-request="'+esc(r.id)+'">Luluskan arkib</button><button class="btn outline sm" data-action="reject" data-request="'+esc(r.id)+'">Tolak</button></div></div>';
 const info=(k,v)=>'<div><small>'+esc(k)+'</small>'+esc(v||'Tidak dinyatakan')+'</div>';
 const photo=photoUrls.get(d.photo);
 return '<div class="proposal"><h4>'+esc(d.name)+'</h4><p>'+esc(r.type==='add'?'Permintaan tambah ahli':'Permintaan kemas kini')+' · '+esc(r.by)+'</p>'+(photo?'<div class="request-image">'+avatar(d,'review-photo')+'</div>':'')+'<div class="request-diff"><div><strong>Rekod asal</strong>'+(old?info('Nama',old.name)+info('Panggilan',old.nickname)+info('Bapa',named(old.father))+info('Ibu',named(old.mother))+info('Pasangan',spouseNames(old))+info('Tahun lahir',old.year)+info('Catatan',old.notes):'<p>Ahli baharu</p>')+'</div><div><strong>Cadangan</strong>'+info('Nama',d.name)+info('Panggilan',d.nickname)+info('Bapa',named(d.father))+info('Ibu',named(d.mother))+info('Pasangan',spouseNames(d))+info('Tahun lahir',d.year)+info('Catatan',d.notes)+'</div></div><div class="actions"><button class="btn primary sm" data-action="approve" data-request="'+esc(r.id)+'">Luluskan</button><button class="btn outline sm" data-action="reject" data-request="'+esc(r.id)+'">Tolak</button></div></div>';
 }).join(''):'<div class="empty"><strong>Tiada permintaan menunggu</strong><p>Cadangan ahli akan disenaraikan di sini.</p></div>')+'</div></section>'}
function myRequestsPage(){const own=state.requests.filter(r=>r.createdBy===account?.id);return page('Cadangan saya','Jejaki status rekod yang dihantar.')+'<section class="panel"><div class="panel-body">'+(own.length?own.map(r=>'<div class="record"><div><strong>'+esc(r.data.name)+'</strong><div><small>'+esc(r.type==='archive'?'Permohonan padam / arkib':r.type==='add'?'Tambah ahli':'Edit profil')+'</small></div></div>'+tag(statusLabel(r.status),'sand')+'</div>').join(''):'<div class="empty"><strong>Belum ada cadangan</strong><p>Permohonan padam atau arkib akan dipaparkan di sini.</p></div>')+'</div></section>'}
function accessPage(){if(!canReview())return page('Akses pengguna','Hanya pentadbir boleh mengurus akses.');return page('Akses pengguna','Luluskan permohonan ahli keluarga dan urus akses mereka.')+'<section class="panel"><div class="panel-head"><div><h2>Akaun keluarga</h2><p>'+state.access.filter(r=>r.status==='pending').length+' menunggu kelulusan</p></div></div><div class="panel-body">'+(state.access.length?state.access.map(r=>{
 const action=(dec,label,cls)=>'<button class="btn '+cls+' sm" data-action="reviewaccess" data-id="'+esc(r.user_id)+'" data-decision="'+dec+'">'+label+'</button>';
 return '<div class="proposal"><h4>'+esc(r.display_name)+' '+tag(statusLabel(r.status),'sand')+'</h4><p>'+esc(r.email)+' · '+esc(branchName(r.branch)+(primary(r.branch)?.nickname?' — Keluarga '+primary(r.branch).nickname:''))+'</p><div class="actions">'+(r.status==='pending'?action('approve','Luluskan','primary')+action('reject','Tolak','outline'):r.status==='approved'?action('revoke','Tarik akses','danger'):action('approve','Luluskan semula','outline'))+'</div></div>';
 }).join(''):'<div class="empty"><strong>Tiada permohonan lagi</strong><p>Permohonan ahli yang telah mengesahkan email akan dipaparkan di sini.</p></div>')+'</div></section>'}
function trashPage(){let list=state.people.filter(p=>p.archived);return page('Tong kitar semula','Rekod yang diarkibkan boleh dipulihkan oleh admin sahaja.')+'<section class="panel"><div class="panel-head"><div><h2>Rekod diarkibkan</h2><p>'+list.length+' ahli</p></div></div><div class="panel-body">'+(!canReview()?'<div class="empty"><strong>Akses admin diperlukan</strong><p>Hanya admin boleh mengarkibkan atau memulihkan rekod.</p></div>':list.length?'<div class="record-list">'+list.map(p=>'<div class="record"><div class="person-line">'+avatar(p)+'<div><strong>'+esc(p.name)+'</strong><small>'+esc(branchName(p.branch))+'</small></div></div><button class="btn outline sm" data-action="restore" data-id="'+esc(p.id)+'">Pulihkan</button></div>').join('')+'</div>':'<div class="empty"><strong>Tiada rekod diarkibkan</strong><p>Rekod yang dipadam daripada paparan akan kekal di sini untuk pemulihan.</p></div>')+'</div></section>'}

function radialPage(){
 const p=primary(radialBranch), rootA=person('root-a'),rootB=person('root-b');
 const nums=Array.from({length:16},(_,i)=>{const a=-Math.PI/2+i*Math.PI/8,n=i+1;return '<button class="radial-dot '+(n===radialBranch?'selected':'')+'" data-radial="'+n+'" style="--x:'+(50+40*Math.cos(a)).toFixed(2)+'%;--y:'+(50+40*Math.sin(a)).toFixed(2)+'%" aria-label="'+esc('Cabang '+pad(n)+' '+(primary(n)?.nickname||''))+'" aria-pressed="'+(n===radialBranch)+'">'+pad(n)+'</button>'}).join('');
 const list=Array.from({length:16},(_,i)=>{const n=i+1,q=primary(n);return '<button class="branch-list-row" data-branch="'+n+'">'+avatar(q)+'<span><strong>'+esc(q?.nickname||branchName(n))+'</strong><small>Cabang '+pad(n)+' · '+branchPeople(n).length+' ahli</small></span><b>›</b></button>'}).join('');
 return page('Salasilah keluarga','Pilih cabang keluarga untuk melihat keturunan.')+'<div class="tree-toggle"><button data-tree-mode="radial" aria-pressed="'+(treeMode==='radial')+'">Bulatan</button><button data-tree-mode="list" aria-pressed="'+(treeMode==='list')+'">Senarai</button></div>'+(treeMode==='list'?'<section class="branch-list-grid">'+list+'</section>':'<section class="radial-layout"><div class="radial-wheel">'+nums+'<div class="radial-center"><div class="radial-founders">'+avatar(rootA)+avatar(rootB)+'</div><strong>Atuk &amp; Nenek</strong><small>16 cabang</small></div></div><div class="radial-detail">'+avatar(p)+'<small>Cabang '+pad(radialBranch)+'</small><h2>'+esc(p?.nickname||branchName(radialBranch))+'</h2><p>'+branchPeople(radialBranch).length+' ahli keluarga</p><button class="btn primary" data-branch="'+radialBranch+'">Buka cabang ›</button></div></section>');
}
function accountPage(){
 return page('Akaun','Urus akses dan rekod keluarga.')+'<section class="account-panel"><h2>'+esc(role==='admin'?'Admin':(primary(memberBranch)?.nickname||'Ahli keluarga'))+'</h2><p>'+esc(account?.email||'')+'</p><button class="btn primary" data-action="refreshui">Muat semula</button><button class="btn outline" data-nav="overview">Ringkasan keluarga</button>'+(role==='admin'?'<button class="btn outline" data-nav="accounts">Akses pengguna</button><button class="btn outline" data-nav="review">Semakan rekod</button><button class="btn outline" data-nav="trash">Tong kitar semula</button>':'<button class="btn outline" data-nav="myrequests">Permohonan saya</button>')+'<button class="btn outline" data-action="logoutui">Log keluar</button></section>';
}

const viewNames={home:'Utama',account:'Akaun',tree:'Salasilah keluarga',directory:'Direktori ahli',overview:'Ringkasan',review:'Semakan rekod',trash:'Tong kitar semula',accounts:'Akses pengguna',myrequests:'Cadangan saya'};
function render(){
 if(!['admin','member'].includes(role)||$('#familyShell').hidden)return;
 if(role!=='admin'&&['review','trash','accounts'].includes(view))view='tree';
 $('#app').innerHTML=view==='home'?rootPage():view==='account'?accountPage():view==='tree'?(branch?branchPage():radialPage()):view==='directory'?directory():view==='overview'?overview():view==='review'?reviewPage():view==='accounts'?accessPage():view==='myrequests'?myRequestsPage():trashPage();
 $('#crumb').textContent=viewNames[view];$$('[data-nav]').forEach(x=>x.classList.toggle('active',x.dataset.nav===view));$('#pendingCount').textContent=state.requests.filter(x=>x.status==='pending').length;$('#accessCount').textContent=state.access.filter(x=>x.status==='pending').length;const pendingAccess=state.access.filter(x=>x.status==='pending').length;const bell=$('#notifyBell'),counter=$('#notifyCounter');bell.hidden=role!=='admin';counter.hidden=role!=='admin'||pendingAccess===0;counter.textContent=pendingAccess>99?'99+':String(pendingAccess);bell.setAttribute('aria-label','Permohonan akses: '+pendingAccess+' menunggu');$('#manageMenu').hidden=role!=='admin';$('#myRequestsNav').hidden=role==='admin';$('#mobileAdd').hidden=!canAddBranch(0);$('#accountRole').textContent=role==='admin'?'Admin':memberBranch?'Ahli · '+(primary(memberBranch)?.nickname||branchName(memberBranch)):'Ahli · Paparan sahaja';
 if(view==='directory'){dirResults();$('#dirSearch').addEventListener('input',e=>{query=e.target.value;dirResults()});$('#dirBranch').addEventListener('change',e=>{filterBranch=e.target.value;dirResults()})}
}
function go(v){view=v;branch=0;zoom=1;query='';filterBranch='all';render();$('#sidebar').classList.remove('open');window.scrollTo({top:0,behavior:'instant'});history.replaceState(null,'','#'+v)}
function openModal(title,sub,content){if(!$('#modalRoot').innerHTML)activeFocus=document.activeElement;$('#modalRoot').innerHTML='<div class="modal-overlay" id="overlay"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle"><header class="modal-header"><div><h2 id="modalTitle">'+esc(title)+'</h2>'+(sub?'<p>'+esc(sub)+'</p>':'')+'</div><button class="iconbtn close" data-action="close" aria-label="Tutup">×</button></header><div class="modal-content">'+content+'</div></section></div>';document.body.style.overflow='hidden';$('#modalRoot .close').focus()}
function closeModal(){if(modalClose)modalClose();modalClose=null;$('#modalRoot').innerHTML='';document.body.style.overflow='';if(activeFocus&&document.contains(activeFocus))activeFocus.focus();activeFocus=null}
function relation(title,id){let p=person(id);return p&&!p.archived?'<button class="relation" data-profile="'+esc(id)+'">'+avatar(p)+'<div><small>'+esc(title)+'</small><b>'+esc(p.name)+'</b></div></button>':'<div class="relation"><div><small>'+esc(title)+'</small><b>Belum dinyatakan</b></div></div>'}
function profile(id){
 const p=person(id);if(!p)return;
 const kids=childrenOf(id);const spouses=spousesOf(p);const xbranch=spouses.some(sp=>sp.branch!==p.branch&&sp.branch!==0);
 openModal('Profil ahli','Maklumat dan hubungan keluarga','<div class="profile-banner">'+avatar(p)+'<div><h3>'+esc(p.name)+'</h3><p>'+esc(p.nickname||'')+' · '+esc(branchName(p.branch))+'</p>'+tag(label(p))+'</div></div>'+(xbranch?'<div class="notice" style="margin-bottom:20px">Pasangan daripada cabang lain. Kedua-duanya mempunyai profil unik dan dihubungkan melalui perkahwinan.</div>':'')+'<div class="plain-info"><div><div class="info-label">Tahun lahir</div><div class="info-value">'+esc(p.year||'Tidak dinyatakan')+'</div></div><div><div class="info-label">Jenis ahli</div><div class="info-value">'+(hasLineage(p)?'Keturunan':'Pasangan')+'</div></div></div><div class="profile-section"><h4>Hubungan keluarga</h4><div class="relation-list">'+relation('Bapa',p.father)+relation('Ibu',p.mother)+(spouses.length?spouses.map(sp=>relation('Pasangan',sp.id)).join(''):relation('Pasangan',''))+'</div></div>'+(kids.length?'<div class="profile-section"><h4>Anak-anak ('+kids.length+')</h4><div class="relation-list">'+kids.map(k=>relation('Anak',k.id)).join('')+'</div></div>':'')+(p.notes?'<div class="profile-section"><h4>Catatan</h4><p>'+esc(p.notes)+'</p></div>':'')+'<div class="actions">'+(canEdit(p)?'<button class="btn primary" data-action="addchild" data-id="'+esc(id)+'">Tambah anak</button>':'')+(canEdit(p)?'<button class="btn outline" data-action="edit" data-id="'+esc(id)+'">Edit profil</button>':'')+(canEdit(p)&&p.gen!==1?'<button class="btn '+(role==='admin'?'danger':'outline')+'" data-action="archive" data-id="'+esc(id)+'">'+(role==='admin'?'Arkibkan':'Mohon padam')+'</button>':'')+'</div>');
}
function options(selected,except='',ownSpouse=false){return '<option value="">Tidak dinyatakan</option>'+active().filter(p=>p.id!==except&&(!ownSpouse||role==='admin'||p.branch===memberBranch||p.id===selected)).sort((a,b)=>a.name.localeCompare(b.name)).map(p=>'<option value="'+esc(p.id)+'" '+(p.id===selected?'selected':'')+'>'+esc(p.name)+' · '+esc(branchName(p.branch))+'</option>').join('')}
const field=(label,html,help='',cls='')=>'<div class="field '+cls+'"><label>'+label+'</label>'+html+(help?'<small>'+esc(help)+'</small>':'')+'</div>';
function spouseRow(id,except){const fixed=role==='member'&&id&&person(id)?.branch!==memberBranch;return '<div class="spouse-row"><select class="spouse-select" aria-label="Pilih pasangan" '+(fixed?'disabled':'')+'>'+options(id,except,true)+'</select>'+(fixed?'<small>Hubungan cabang lain · Admin sahaja</small>':'<button class="btn outline sm remove-spouse" type="button" aria-label="Buang hubungan pasangan">Buang</button>')+'</div>'}
function showForm({id='',prebranch=0,parent=''}={}){
 const old=id?person(id):null;if(id&&!canEdit(old)){toast('Hanya ahli dalam cabang sendiri boleh diedit.');return}
 if(!id&&!canAddBranch(prebranch)){toast('Hanya cabang sendiri boleh menambah ahli.');return}
 if(parent&&!canEdit(person(parent))){toast('Hanya ahli dalam cabang sendiri boleh ditambah anak.');return}
 if(role==='member')prebranch=memberBranch;
 let draft=old?{...old}:{id:uid(),name:'',nickname:'',father:'',mother:'',spouses:[],branch:prebranch||0,gen:0,year:'',gender:'',photo:'',notes:'',archived:false};
 const par=person(parent);if(par){draft.branch=par.branch;const partners=spousesOf(par);const other=partners.length===1?partners[0].id:'';if(par.gender==='f'||par.id==='root-b'){draft.mother=par.id;draft.father=other}else if(par.gender==='m'){draft.father=par.id;draft.mother=other}else{draft.father='';draft.mother=''}}
 const prefix=old?'Edit profil':'Tambah ahli keluarga';
 openModal(prefix,role==='admin'?'Sambungkan ahli kepada profil keluarga sedia ada.':'Perubahan cabang sendiri akan disimpan terus. Padam atau arkib memerlukan kelulusan admin.','<form id="memberForm"><div class="form-grid">'+field('Gambar profil','<div class="photo-row"><div id="photoPreview">'+avatar(draft)+'</div><div class="photo-choices"><label class="btn outline filebtn">Pilih foto<input type="file" accept="image/jpeg,image/png,image/webp" id="photoInput"></label><button type="button" id="adjustPhoto" class="btn outline" '+(draft.photo?'':'hidden')+'>Laraskan gambar</button></div></div><section id="photoEditor" class="photo-editor" hidden aria-label="Editor gambar"><div class="photo-editor-heading"><strong>Laraskan gambar</strong><small>Seret gambar supaya wajah berada dalam bingkai.</small></div><div id="cropStage" class="crop-stage" tabindex="0" aria-label="Preview gambar. Seret atau guna kekunci anak panah untuk melaras kedudukan."></div><div class="crop-controls"><label for="cropZoom">Zoom <output id="zoomValue"></output></label><input id="cropZoom" type="range" min="1" max="6" step="0.02" value="1"><div class="crop-presets"><button id="fitPhoto" type="button" class="btn outline sm">Muat penuh</button><button id="fillPhoto" type="button" class="btn outline sm">Isi bingkai</button><button id="resetPhoto" type="button" class="btn outline sm">Reset</button></div></div><div class="crop-actions"><button type="button" class="btn outline sm" id="cancelCrop">Batal</button><button type="button" class="btn primary sm" id="applyCrop">Gunakan kedudukan</button></div></section>','Pilihan. Foto disimpan dalam storan keluarga private. Pastikan mendapat persetujuan sebelum memuat naik.','full')+field('Nama penuh *','<input id="fName" required maxlength="100" value="'+esc(draft.name)+'" placeholder="Nama penuh">','','full')+field('Nama panggilan','<input id="fNick" maxlength="40" value="'+esc(draft.nickname)+'" placeholder="Nama panggilan">')+field('Tahun lahir','<input id="fYear" type="number" min="1800" max="2027" value="'+esc(draft.year)+'" placeholder="Contoh: 1990">')+field('Bapa','<select id="fFather">'+options(draft.father,draft.id)+'</select>','Pilih profil sedia ada jika diketahui.')+field('Ibu','<select id="fMother">'+options(draft.mother,draft.id)+'</select>','Pilih profil sedia ada jika diketahui.')+field('Pasangan','<div id="spouseRows">'+(spouseIds(draft).length?spouseIds(draft).map(sp=>spouseRow(sp,draft.id)).join(''):spouseRow('',draft.id))+'</div><button type="button" class="btn outline sm" id="addSpouseRow">＋ Tambah pasangan</button>','Pilih profil sedia ada; boleh tambah lebih daripada seorang pasangan.','full')+field('Cabang keluarga','<select id="fBranch" '+(role==='member'?'disabled':'')+'><option value="0">Tentukan melalui hubungan</option>'+Array.from({length:16},(_,i)=>'<option value="'+(i+1)+'" '+(draft.branch===i+1?'selected':'')+'>'+branchName(i+1)+' · '+esc(primary(i+1)?.nickname||'')+'</option>').join('')+'</select>','Cabang ahli ditetapkan mengikut akses yang diluluskan; admin boleh mengurus hubungan rentas cabang.')+field('Catatan','<textarea id="fNotes" maxlength="500" placeholder="Maklumat tambahan (pilihan)">'+esc(draft.notes)+'</textarea>','','full')+'</div><div id="formError" class="form-error" role="alert"></div><div class="form-footer"><button type="button" class="btn outline" data-action="close">Batal</button><button class="btn primary" type="submit">'+'Simpan rekod'+'</button></div></form>');
 const form=$('#memberForm'); let pendingFile=null,loadingPhoto=false,pendingPreview='',editorOpen=false,candidateFile=null,candidateSrc='',workingCrop=null,originalCrop=null,drag=null;
 const submitBtn=form.querySelector('button[type="submit"]');
 const stage=$('#cropStage'), editor=$('#photoEditor'), zoomInput=$('#cropZoom');
 const syncPhotoButtons=()=>{submitBtn.disabled=loadingPhoto||editorOpen||syncing;$('#adjustPhoto').hidden=!(draft.photo||pendingFile);$('#photoInput').disabled=loadingPhoto||editorOpen;$('#adjustPhoto').disabled=loadingPhoto||editorOpen};
 const cropMax=ratio=>Math.min(12,Math.max(4,Math.max(ratio,1/ratio)*2));
 const fillZoom=ratio=>Math.min(cropMax(ratio),Math.max(ratio,1/ratio));
 const centerCrop=(ratio,zoom)=>({ratio,zoom,x:.5,y:.5});
 const cropDimensions=()=>{const rect=stage.getBoundingClientRect(),c=workingCrop;const w=Math.min(rect.width,rect.height*c.ratio)*c.zoom;return {w,h:w/c.ratio,rect}};
 const boundCrop=()=>{const {w,h,rect}=cropDimensions();if(!w||!h)return;
   const bound=(value,frame,image)=>image<=frame ? .5 : clamp(value,frame/(2*image),1-frame/(2*image));
   workingCrop.x=bound(workingCrop.x,rect.width,w);workingCrop.y=bound(workingCrop.y,rect.height,h);
 };
 const drawCrop=()=>{
   if(!workingCrop)return;boundCrop();
   const imgWrap=stage.querySelector('.crop-image');
   if(imgWrap)imgWrap.setAttribute('style',cropVars(workingCrop));else stage.innerHTML=photoMarkup(candidateSrc,workingCrop,'Pratonton foto');
   zoomInput.value=String(workingCrop.zoom);$('#zoomValue').textContent=Math.round(workingCrop.zoom*100)+'%';
 };
 const moveCrop=(dx,dy)=>{if(!workingCrop)return;const {w,h}=cropDimensions();if(!w||!h)return;workingCrop.x-=dx/w;workingCrop.y-=dy/h;drawCrop()};
 const openCrop=(src,ratio,file,previous=null)=>{
   const c=safeCrop(previous);candidateSrc=src;candidateFile=file;
   workingCrop=c?{...c,ratio}:centerCrop(ratio,file?1:fillZoom(ratio));
   workingCrop.zoom=clamp(workingCrop.zoom,1,cropMax(ratio));
   originalCrop={...workingCrop};editorOpen=true;editor.hidden=false;stage.replaceChildren();zoomInput.max=String(cropMax(ratio));drawCrop();syncPhotoButtons();
   stage.focus({preventScroll:true});
 };
 const closeCrop=()=>{editorOpen=false;editor.hidden=true;workingCrop=null;originalCrop=null;candidateFile=null;candidateSrc='';drag=null;stage.replaceChildren();$('#photoInput').value='';syncPhotoButtons()};
 const refreshPreview=()=>{$('#photoPreview').innerHTML=avatar(draft,'',pendingPreview)};
 stage.addEventListener('pointerdown',e=>{if(!editorOpen||e.button!==0&&e.pointerType==='mouse')return;drag={id:e.pointerId,x:e.clientX,y:e.clientY};stage.setPointerCapture?.(e.pointerId);stage.classList.add('dragging');e.preventDefault()});
 stage.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;moveCrop(e.clientX-drag.x,e.clientY-drag.y);drag.x=e.clientX;drag.y=e.clientY});
 const endDrag=e=>{if(drag?.id===e.pointerId){drag=null;stage.classList.remove('dragging')}};
 stage.addEventListener('pointerup',endDrag);stage.addEventListener('pointercancel',endDrag);stage.addEventListener('lostpointercapture',endDrag);
 stage.addEventListener('keydown',e=>{const n=e.shiftKey?24:8;const direction={ArrowLeft:[-n,0],ArrowRight:[n,0],ArrowUp:[0,-n],ArrowDown:[0,n]}[e.key];if(direction){e.preventDefault();moveCrop(...direction)}});
 zoomInput.addEventListener('input',()=>{if(workingCrop){workingCrop.zoom=Number(zoomInput.value);drawCrop()}});
 $('#fitPhoto').addEventListener('click',()=>{if(workingCrop){workingCrop=centerCrop(workingCrop.ratio,1);drawCrop()}});
 $('#fillPhoto').addEventListener('click',()=>{if(workingCrop){workingCrop=centerCrop(workingCrop.ratio,fillZoom(workingCrop.ratio));drawCrop()}});
 $('#resetPhoto').addEventListener('click',()=>{if(workingCrop&&originalCrop){workingCrop={...originalCrop};drawCrop()}});
 $('#cancelCrop').addEventListener('click',closeCrop);
 $('#applyCrop').addEventListener('click',()=>{const c=safeCrop(workingCrop);if(!c)return;draft.photoCrop=c;if(candidateFile){pendingFile=candidateFile;pendingPreview=candidateSrc}refreshPreview();closeCrop()});
 $('#addSpouseRow').addEventListener('click',()=>$('#spouseRows').insertAdjacentHTML('beforeend',spouseRow('',draft.id)));
 $('#spouseRows').addEventListener('click',e=>{const b=e.target.closest('.remove-spouse');if(b)b.closest('.spouse-row').remove()});
 const error=msg=>{const e=$('#formError');e.textContent=msg;e.classList.add('show')};
 // Resize and strip file metadata, but never crop the stored source.
 function imageRatio(src){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(clamp(img.naturalWidth/img.naturalHeight,.01,100));img.onerror=()=>reject(Error('Gambar tidak dapat dimuatkan. Cuba muat semula rekod.'));img.src=src})}
 $('#adjustPhoto').addEventListener('click',async()=>{
   if(!draft.photo&&!pendingFile||editorOpen||loadingPhoto)return;
   loadingPhoto=true;syncPhotoButtons();
   try{let src=pendingPreview;
    if(!src){const {data,error:photoError}=await db.storage.from('family-photos').createSignedUrl(draft.photo,300);if(photoError)throw photoError;src=validPhotoUrl(data?.signedUrl);if(!src)throw Error('Gambar tidak tersedia');photoUrls.set(draft.photo,src)}
    const ratio=await imageRatio(src);if(!form.isConnected)return;openCrop(src,ratio,pendingFile,draft.photoCrop);
   }catch(ex){if(form.isConnected)error(ex.message||'Gambar tidak dapat dimuatkan.')}finally{loadingPhoto=false;if(form.isConnected)syncPhotoButtons()}
 });
 $('#photoInput').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  if(file.size>12*1024*1024){error('Sila pilih foto kurang daripada 12 MB.');e.target.value='';return}
  if(!/^image\/(jpeg|png|webp)$/.test(file.type)){error('Gunakan gambar JPEG, PNG atau WebP.');e.target.value='';return}
  loadingPhoto=true;syncPhotoButtons();
  try{const bitmap=await createImageBitmap(file);let canvas=document.createElement('canvas');let scale=Math.min(1,720/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.86));if(!blob)throw Error('Foto tidak dapat dibaca');const preview=canvas.toDataURL('image/jpeg',.86);if(!form.isConnected)return;openCrop(preview,clamp(canvas.width/canvas.height,.01,100),blob);
  }catch{if(form.isConnected)error('Foto tidak dapat dibaca. Cuba pilih fail lain.')}finally{loadingPhoto=false;if(form.isConnected)syncPhotoButtons()}
 });
 $('#fName').addEventListener('input',()=>{let n=$('#fName').value;let duplicate=active().find(p=>p.id!==draft.id&&p.branch===Number($('#fBranch').value)&&normalize(p.name)===normalize(n));if(duplicate){error('Nama ini sudah wujud. Semak profil sedia ada sebelum menambah.')}else{$('#formError').classList.remove('show')}});
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(syncing||loadingPhoto||editorOpen)return;
  const val=q=>$(q).value.trim();let d={...draft,name:val('#fName'),nickname:val('#fNick')||val('#fName').split(' ')[0],year:val('#fYear'),father:val('#fFather'),mother:val('#fMother'),spouses:[...new Set($$('.spouse-select').map(el=>el.value).filter(Boolean))],branch:Number(val('#fBranch')),notes:val('#fNotes')};
  const submit=form.querySelector('button[type="submit"]');submit.disabled=true;syncing=true;
  try{d=validate(d,old);if(PREVIEW){toast('Preview sahaja — perubahan tidak disimpan.');return}if(pendingFile){d.photo=await uploadPhoto(pendingFile);pendingFile=null;draft.photo=d.photo}
    await commit(d,old);toast(old?'Profil dikemas kini.':'Ahli baharu ditambah.');
    closeModal();render();profile(d.id);
  }catch(ex){error(ex.message||'Tidak dapat menyimpan rekod.');}finally{syncing=false;submit.disabled=false;}
 })

}
function validate(d,old){
 d={...d,spouses:[...new Set(spouseIds(d))]};if(d.photoCrop){const c=safeCrop(d.photoCrop);if(!c)throw new Error('Tetapan gambar tidak sah.');d.photoCrop=c}delete d.spouse;if(!d.name||d.name.length<2)throw new Error('Masukkan nama penuh.');
 if(active().some(p=>p.id!==d.id&&p.branch===d.branch&&normalize(p.name)===normalize(d.name)))throw new Error('Nama ini sudah berdaftar dalam cabang ini. Semak profil sedia ada.');
 if([d.father,d.mother,...d.spouses].includes(d.id))throw new Error('Hubungan tidak boleh merujuk kepada diri sendiri.');
 if(d.father&&d.father===d.mother)throw new Error('Bapa dan ibu perlu rekod yang berbeza.');
 if(d.spouses.some(sp=>sp===d.father||sp===d.mother))throw new Error('Pasangan tidak boleh sama dengan ibu atau bapa.');
 for(const id of [d.father,d.mother,...d.spouses].filter(Boolean))if(!person(id)||person(id).archived)throw new Error('Hubungan mengandungi rekod yang tidak aktif.');
 const descendant=(id,seen=new Set())=>{if(!id||seen.has(id))return false;if(id===d.id)return true;seen.add(id);let p=person(id);return p&&(descendant(p.father,seen)||descendant(p.mother,seen))};
 if(descendant(d.father)||descendant(d.mother))throw new Error('Hubungan ibu/bapa akan membentuk kitaran salasilah.');
 if(d.spouses.some(sp=>descendant(sp)))throw new Error('Pasangan tidak boleh menjadi keturunan sendiri.');
 const sp=d.spouses.map(person).find(hasLineage);
 const knownParents=[person(d.father),person(d.mother)].filter(Boolean),lineParents=knownParents.filter(hasLineage);
 if(old?.gen===1){d.gen=1;d.branch=0}
 else if(lineParents.length){d.gen=Math.max(...lineParents.map(x=>x.gen))+1;
  let possible=[...new Set(lineParents.map(x=>x.branch).filter(Boolean))];if(possible.length===1)d.branch=possible[0];else if(possible.length>1&&!possible.includes(d.branch))d.branch=possible[0];else if(!possible.length&&!d.branch)throw new Error('Pilih cabang untuk anak generasi kedua.')}
 else if(sp&&hasLineage(sp)){d.gen=sp.gen;d.branch=sp.branch}
 else if(old?.gen){d.gen=old.gen;d.branch=old.branch||d.branch}
 else throw new Error('Pilih sekurang-kurangnya seorang ibu/bapa atau pasangan daripada keluarga sedia ada.');
 if(role==='member'&&(d.branch!==memberBranch||!memberBranch))throw Error('Hanya cabang sendiri boleh diedit.');
 if(role==='member'&&old&&d.gen!==old.gen)throw Error('Perubahan generasi perlu dibetulkan oleh admin.');
 if(d.year&&(+d.year<1800||+d.year>2027))throw new Error('Tahun lahir tidak sah.');
 return d;
}
async function commit(d,old,requestId=null){
 if(PREVIEW)throw Error('Preview sahaja.');
 if(role==='member')await dbWrite(db.rpc('family_member_save_profile',{p_profile:d,p_expected_updated_at:old?versions.get(old.id):null}));
 else await dbWrite(db.rpc('family_save_profile',{p_profile:d,p_expected_updated_at:old?versions.get(old.id):null,p_request_id:requestId}));
 await refreshState();return true;
}
function archive(id){const p=person(id);if(!canEdit(p)||p.gen===1)return;
 const admin=role==='admin';
 if(!admin&&state.requests.some(r=>r.type==='archive'&&r.status==='pending'&&r.data.id===id)){toast('Permohonan padam sedang menunggu kelulusan.');return}
 openModal(admin?'Arkibkan ahli':'Mohon padam ahli','Rekod tidak akan dihapuskan secara kekal.', '<p>'+(admin?'Arkibkan':'Hantar permohonan untuk mengarkibkan')+' <strong>'+esc(p.name)+'</strong> daripada paparan? '+(admin?'Hubungan kekal dalam rekod dan boleh dipulihkan melalui tong kitar semula.':'Admin perlu meluluskan permohonan sebelum rekod dikeluarkan.')+'</p><div class="actions" style="justify-content:flex-end;margin-top:22px"><button class="btn outline" data-action="close">Batal</button><button class="btn '+(admin?'danger':'primary')+'" data-action="'+(admin?'confirmarchive':'requestarchive')+'" data-id="'+esc(id)+'">'+(admin?'Arkibkan rekod':'Hantar permohonan')+'</button></div>');
}
async function handleAction(el){
 const a=el.dataset.action,id=el.dataset.id;
 if(syncing)return;
 if(!['confirmarchive','requestarchive','restore','approve','reject','reviewaccess'].includes(a)){
  switch(a){
   case 'close':closeModal();break;case 'refreshui':$('#refreshFamily').click();break;case 'logoutui':$('#signOut').click();break;case 'allbranches':go('tree');break;
   case 'add':showForm({prebranch:Number(el.dataset.prebranch)||0});break;
   case 'edit':showForm({id});break;case 'addchild':showForm({parent:id,prebranch:person(id)?.branch||0});break;
   case 'archive':archive(id);break;
   case 'zoomin':zoom=Math.min(1.4,zoom+.1);render();break;
   case 'zoomout':zoom=Math.max(.55,zoom-.1);render();break;
   case 'zoomreset':zoom=1;render();break;
  }return;
 }
 if(PREVIEW){toast('Preview sahaja — rekod tidak diubah.');return}
 if(a!=='requestarchive'&&!canReview())return;
 if(a==='requestarchive'&&(role!=='member'||!canEdit(person(id))))return;
 syncing=true;el.disabled=true;
 try{
  if(a==='requestarchive'){
   const p=person(id);if(!p||p.gen===1||!canEdit(p))return;
   await dbWrite(db.from('family_requests').insert({id:uid(),kind:'archive',payload:{id:p.id,name:p.name,archived:false},base_updated_at:versions.get(id)}));
   await refreshState();closeModal();toast('Permohonan padam dihantar kepada admin.');
  }else if(a==='confirmarchive'||a==='restore'){
   const p=person(id);if(!p||p.gen===1)return;
   await dbWrite(db.rpc('family_archive_profile',{p_id:id,p_archived:a==='confirmarchive',p_expected_updated_at:versions.get(id)}));await refreshState();closeModal();toast(a==='restore'?'Rekod dipulihkan.':'Rekod diarkibkan.');
  }else if(a==='approve'){
   const r=state.requests.find(x=>x.id===el.dataset.request);if(!r||r.status!=='pending')return;
   if(r.type==='archive'){await dbWrite(db.rpc('family_approve_archive_request',{p_request_id:r.id}));await refreshState();toast('Permohonan arkib diluluskan.');}
   else{const old=r.type==='edit'?person(r.data.id):null;if(r.type==='edit'&&!old)throw Error('Rekod asal tidak dijumpai.');
   const d=validate(r.data,old);await commit(d,old,r.id);toast('Permintaan diluluskan.');}
  }else if(a==='reject'){
   await dbWrite(db.from('family_requests').update({status:'rejected'}).eq('id',el.dataset.request).eq('status','pending'));await refreshState();toast('Permintaan ditolak.');
  }else if(a==='reviewaccess'){
   const action=el.dataset.decision;
   if(action==='revoke'&&!confirm('Tarik balik akses akaun ini?'))return;
   await dbWrite(db.rpc('family_review_access',{p_user_id:id,p_action:action}));await refreshState();toast('Akses pengguna dikemas kini.');
  }
  render();
 }catch(ex){toast(ex.message||'Perubahan gagal. Cuba sekali lagi.');}finally{syncing=false;el.disabled=false;}
}
document.addEventListener('click',e=>{if($('#familyShell').hidden)return;const radial=e.target.closest('[data-radial]');if(radial){radialBranch=Number(radial.dataset.radial);render();$('#app').querySelector('[data-radial="'+radialBranch+'"]')?.focus();return}const mode=e.target.closest('[data-tree-mode]');if(mode){treeMode=mode.dataset.treeMode;render();return}const n=e.target.closest('[data-nav]');if(n){e.preventDefault();go(n.dataset.nav);document.querySelector('.manage-menu')?.removeAttribute('open');return}const br=e.target.closest('[data-branch]');if(br){view='tree';branch=Number(br.dataset.branch);zoom=1;render();window.scrollTo({top:0,behavior:'instant'});return}const p=e.target.closest('[data-profile]');if(p){profile(p.dataset.profile);return}const a=e.target.closest('[data-action]');if(a){handleAction(a);return}if(e.target.id==='overlay')closeModal();if(!e.target.closest('.sidebar')&&!e.target.closest('#menu'))$('#sidebar').classList.remove('open')});
$('#globalSearch').addEventListener('click',()=>{go('directory');$('#dirSearch').focus()});
$('#menu').addEventListener('click',()=>$('#sidebar').classList.toggle('open'));
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if($('#modalRoot').innerHTML)closeModal();else $('#sidebar').classList.remove('open')}if(e.key==='Tab'&&$('#modalRoot').innerHTML){const els=$$('#modalRoot button:not(:disabled),#modalRoot input:not(:disabled),#modalRoot select:not(:disabled),#modalRoot textarea:not(:disabled)').filter(x=>x.offsetParent!==null);if(els.length){if(e.shiftKey&&document.activeElement===els[0]){e.preventDefault();els.at(-1).focus()}else if(!e.shiftKey&&document.activeElement===els.at(-1)){e.preventDefault();els[0].focus()}}}});


// Authentication and private database operations. No family records ship with this code.
// Keep the session in this page if iOS's in-app browser loses sessionStorage.
 // No localStorage or cross-tab session persistence is introduced.
const sessionCache=new Map();
const familySessionStorage={
 getItem(key){if(sessionCache.has(key))return sessionCache.get(key);try{const value=window.sessionStorage.getItem(key);sessionCache.set(key,value);return value}catch{return null}},
 setItem(key,value){sessionCache.set(key,value);try{window.sessionStorage.setItem(key,value)}catch{}},
 removeItem(key){sessionCache.set(key,null);try{window.sessionStorage.removeItem(key)}catch{}}
};
const db = globalThis.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{
 auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storage:familySessionStorage}
});
const gate=$('#authGate'), shell=$('#familyShell'), authContent=$('#authContent');
let authMode='login', sessionEpoch=0, recovery=false, loadTask=null;
const redirectUrl=()=>new URL('./',location.href).href;
function clearFamily(){
 closeModal();
 shell.hidden=true;gate.hidden=false;
 $('#app').replaceChildren();
 state={people:[],requests:[],access:[]};versions.clear();photoUrls.clear();role='pending';memberBranch=0;view='tree';branch=0;query='';filterBranch='all';
}
async function dbWrite(promise){let {data,error}=await promise;if(error)throw Error(error.message||'Permintaan gagal');return data}
function messageArea(){return '<div id="authMessage" class="auth-message" role="status" hidden></div>'}
function authMessage(text,isError=false){const el=$('#authMessage');if(el){el.textContent=text;el.hidden=false;el.className='auth-message'+(isError?' error':'')}}
let branchLabels=new Map(), branchLabelsTask=null;
const branchOpts=(selected='')=>'<option value="">Pilih cabang</option>'+Array.from({length:16},(_,i)=>'<option value="'+(i+1)+'" '+(String(i+1)===String(selected)?'selected':'')+'>Cabang '+pad(i+1)+(branchLabels.get(i+1)?' — Keluarga '+esc(branchLabels.get(i+1)):'')+'</option>').join('');
async function loadBranchLabels(){
 if(branchLabels.size===16)return branchLabels;
 if(!branchLabelsTask)branchLabelsTask=(async()=>{
  try{const {data,error}=await db.from('family_branch_labels').select('branch,label').order('branch');
   if(error||!Array.isArray(data)||data.length!==16)throw Error('Senarai nama cabang tidak dapat dimuatkan. Cuba muat semula halaman.');
   branchLabels=new Map(data.map(r=>[Number(r.branch),String(r.label)]));return branchLabels;
  }finally{branchLabelsTask=null;}
 })();
 return branchLabelsTask;
}
async function populateBranchSelect(selector,selected=''){
 const el=$(selector);if(!el)return;
 const submit=el.closest('form')?.querySelector('button[type="submit"]');
 if(branchLabels.size<16){el.disabled=true;el.innerHTML='<option value="">Memuatkan nama cabang…</option>';if(submit)submit.disabled=true}
 try{await loadBranchLabels();if(!el.isConnected)return;const val=el.value||selected;el.innerHTML=branchOpts(val);el.disabled=false;if(submit)submit.disabled=false}
 catch(e){if(!el.isConnected)return;el.innerHTML='<option value="">Nama cabang belum tersedia</option>';authMessage(e.message,true)}
}
const authField=(label,name,type,attrs='')=>'<div><label for="'+name+'">'+label+'</label><input id="'+name+'" name="'+name+'" type="'+type+'" '+attrs+'></div>';
const emailField=authField('Email','email','email','required autocomplete="email" maxlength="254" placeholder="nama@email.com"');
const passwordField=(newPass=false)=>authField(newPass?'Kata laluan baharu (minimum 12 aksara)':'Kata laluan','password','password','required '+(newPass?'minlength="12" autocomplete="new-password"':'autocomplete="current-password"'));
function showAuth(mode='login',message=''){
 authMode=mode;clearFamily();account=null;
 let title='Log masuk',sub='Hanya ahli keluarga yang telah diluluskan boleh membuka album ini.',form='',links='';
 if(mode==='signup'){
  title='Daftar ahli keluarga';sub='Gunakan email sendiri. Sahkan email dahulu, kemudian tunggu kelulusan admin.';
  form=authField('Nama penuh','displayName','text','required maxlength="100" minlength="2" autocomplete="name"')+'<div><label for="registerBranch">Cabang keluarga</label><select id="registerBranch" required>'+branchOpts()+'</select></div>'+emailField+passwordField(true)+'<button class="btn primary" type="submit">Daftar akaun</button>';
  links='<button type="button" class="auth-link" data-auth="login">Sudah ada akaun? Log masuk</button>';
 }else if(mode==='reset'){
  title='Lupa kata laluan?';sub='Masukkan email akaun. Pautan pemulihan akan dihantar jika akaun layak.';
  form=emailField+'<button class="btn primary" type="submit">Hantar pautan pemulihan</button>';
  links='<button type="button" class="auth-link" data-auth="login">Kembali ke log masuk</button>';
 }else if(mode==='recovery'){
  title='Tetapkan kata laluan';sub='Pilih kata laluan baharu yang unik dan kuat.';
  form=passwordField(true)+authField('Ulang kata laluan baharu','confirmPassword','password','required minlength="12" autocomplete="new-password"')+'<button class="btn primary" type="submit">Simpan kata laluan</button>';
 }else{
  form=emailField+passwordField()+'<button class="btn primary" type="submit">Log masuk</button>';
  links='<button type="button" class="auth-link" data-auth="signup">Daftar akaun</button><button type="button" class="auth-link" data-auth="reset">Lupa kata laluan?</button>';
 }
 authContent.innerHTML='<h2>'+title+'</h2><p>'+sub+'</p>'+messageArea()+'<form id="authForm" class="auth-form">'+form+'</form><div class="auth-links">'+links+'</div>';
 if(message)authMessage(message);
 authContent.querySelectorAll('[data-auth]').forEach(b=>b.addEventListener('click',()=>showAuth(b.dataset.auth)));
 $('#authForm').addEventListener('submit',authenticate);
 if(mode==='signup')populateBranchSelect('#registerBranch');
}
async function authenticate(event){
 event.preventDefault();
 const mode=authMode,btn=event.target.querySelector('button[type="submit"]');btn.disabled=true;
 const val=id=>$(id)?.value||'';
 try{
  if(PREVIEW&&mode!=='login')throw Error('Untuk daftar atau reset kata laluan, gunakan laman asal.');
  if(mode==='signup'){
   const email=val('#email').trim(),password=val('#password'),name=val('#displayName').trim(),branch=Number(val('#registerBranch'));
   if(name.length<2||branch<1||branch>16)throw Error('Isi nama dan pilih cabang.');
   const {data,error}=await db.auth.signUp({email,password,options:{emailRedirectTo:redirectUrl(),data:{display_name:name,branch}}});
   if(error)throw error;
   if(data.session)await openSession(data.session);else showAuth('login','Semak email pengesahan, kemudian log masuk untuk menghantar permohonan akses.');
  }else if(mode==='reset'){
   const {error}=await db.auth.resetPasswordForEmail(val('#email').trim(),{redirectTo:redirectUrl()});
   if(error)throw error;authMessage('Jika akaun ini wujud dan layak, semak peti masuk email.');
  }else if(mode==='recovery'){
   if(val('#password')!==val('#confirmPassword'))throw Error('Kata laluan tidak sepadan.');
   const {error}=await db.auth.updateUser({password:val('#password')});
   if(error)throw error;recovery=false;await db.auth.signOut();showAuth('login','Kata laluan berjaya ditukar. Sila log masuk semula.');
  }else{
   const {data,error}=await db.auth.signInWithPassword({email:val('#email').trim(),password:val('#password')});
   if(error)throw error;await openSession(data.session);
  }
 }catch(e){authMessage(e.message||'Permintaan tidak berjaya. Sila cuba lagi.',true)}finally{btn.disabled=false;}
}
// Never allow an access application to fall back to an anonymous REST request.
async function submitAccessRequest(name,branch){
 if(PREVIEW)throw Error('Mohon akses menggunakan laman asal.');
 if(name.length<2||name.length>100||!Number.isInteger(branch)||branch<1||branch>16)throw Error('Isi nama penuh dan pilih cabang keluarga.');
 const expectedId=account?.id;
 const {data:sessionData,error:sessionError}=await db.auth.getSession();
 const session=sessionData?.session;
 const loginAgain=()=>showAuth('login','Sesi log masuk telah tamat. Log masuk semula dengan email dan kata laluan yang sama, kemudian hantar permohonan.');
 if(sessionError||!session?.access_token||!expectedId||session.user?.id!==expectedId){loginAgain();return}
 const {data:verified,error:verifyError}=await db.auth.getUser(session.access_token);
 const user=verified?.user;
 if(verifyError||!user||user.id!==expectedId||!user.email||!user.email_confirmed_at||account?.id!==expectedId){loginAgain();return}
 let response;
 try{
  response=await fetch(new URL('/rest/v1/family_access_requests',SUPABASE_URL),{
   method:'POST',headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json',Prefer:'return=minimal'},
   body:JSON.stringify({user_id:user.id,email:user.email,display_name:name,branch})
  });
 }catch{throw Error('Sambungan internet terganggu. Sila cuba hantar semula.')}
 if(response.status===401){loginAgain();return}
 if(response.status===409){await openSession(session);return}
 if(!response.ok)throw Error('Permohonan tidak dapat dihantar. Sila cuba semula atau hubungi admin.');
 await openSession(session);
}
function pendingScreen(application){
 clearFamily();
 const status=application?.status;
 const name=account?.user_metadata?.display_name||'', branch=account?.user_metadata?.branch||'';
 if(!application){
  authContent.innerHTML='<h2>Mohon akses keluarga</h2><p>Isi butiran supaya admin dapat mengesahkan akaun kau.</p>'+messageArea()+'<form class="auth-form" id="requestAccessForm">'+authField('Nama penuh','accessName','text','required maxlength="100" minlength="2" value="'+esc(name)+'"')+'<div><label for="accessBranch">Cabang keluarga</label><select id="accessBranch" required>'+branchOpts(branch)+'</select></div><button class="btn primary" type="submit">Hantar permohonan</button></form><div class="auth-links"><button class="auth-link" id="gateLogout">Log keluar</button></div>';
  populateBranchSelect('#accessBranch',branch);
  $('#requestAccessForm').addEventListener('submit',async e=>{
   e.preventDefault();const b=e.target.querySelector('button[type="submit"]');b.disabled=true;
   try{await submitAccessRequest($('#accessName').value.trim(),Number($('#accessBranch').value))}catch(err){authMessage(err.message||'Permohonan gagal. Sila cuba lagi.',true)}finally{b.disabled=false;}
  });
 }else{
  authContent.innerHTML='<h2>'+esc(status==='pending'?'Menunggu kelulusan':status==='rejected'?'Permohonan tidak diluluskan':status==='revoked'?'Akses telah ditarik balik':'Akses belum aktif')+'</h2><p>'+esc(status==='pending'?'Permohonan kau telah dihantar. Admin perlu meluluskannya sebelum salasilah boleh dibuka.':'Hubungi admin keluarga sekiranya perlukan bantuan.')+'</p>'+messageArea()+'<div class="auth-status-actions"><button id="checkAccess" class="btn primary">Semak status</button><button id="gateLogout" class="btn outline">Log keluar</button></div>';
  $('#checkAccess').addEventListener('click',async()=>{const b=$('#checkAccess');b.disabled=true;await openSession((await db.auth.getSession()).data.session);if(b.isConnected)b.disabled=false});
 }
 $('#gateLogout').addEventListener('click',logout);
}
async function logout(){
 sessionEpoch++;clearFamily();account=null;recovery=false;
 try{await db.auth.signOut()}finally{showAuth('login','Kau telah log keluar.')}
}
function validPhotoUrl(url){try{const p=new URL(url);return p.origin===new URL(SUPABASE_URL).origin&&p.protocol==='https:'&&p.pathname.includes('/storage/v1/object/sign/family-photos/')?p.href:''}catch{return ''}}
async function hydratePhotos(people,requests){
 photoUrls.clear();
 const paths=[...new Set([...people.map(p=>p.photo),...requests.map(r=>r.data?.photo)].filter(x=>typeof x==='string'&&x.includes('/')&&!x.startsWith('data:')))];
 for(let i=0;i<paths.length;i+=50){
  const {data,error}=await db.storage.from('family-photos').createSignedUrls(paths.slice(i,i+50),300);
  if(!error)for(const row of data||[]){const src=validPhotoUrl(row.signedUrl);if(src)photoUrls.set(row.path,src)}
 }
}
async function uploadPhoto(blob){
 if(PREVIEW)throw Error('Preview sahaja.');
 if(!account||!['admin','member'].includes(role))throw Error('Akses upload tidak dibenarkan');
 const path=account.id+'/'+uid()+'.jpg';
 await dbWrite(db.storage.from('family-photos').upload(path,blob,{contentType:'image/jpeg',upsert:false,cacheControl:'60'}));
 return path;
}
async function refreshState(){
 if(!account)throw Error('Sesi tamat. Log masuk semula.');
 const membership=await dbWrite(db.from('family_memberships').select('role').eq('user_id',account.id).maybeSingle());
 if(!membership||!['member','admin'].includes(membership.role)){
  const application=await dbWrite(db.from('family_access_requests').select('*').eq('user_id',account.id).maybeSingle());
  pendingScreen(application);throw Error('Akses belum diluluskan atau telah ditarik balik.');
 }
 role=membership.role;
 memberBranch=0;
 if(role==='member'){const application=await dbWrite(db.from('family_access_requests').select('branch,status').eq('user_id',account.id).maybeSingle());if(application?.status==='approved')memberBranch=Number(application.branch)||0;}
 const [people,requests,access]=await Promise.all([
  dbWrite(db.from('family_people').select('id,profile,updated_at').order('id')),
  dbWrite(db.from('family_requests').select('id,kind,payload,status,created_by,created_at,base_updated_at').order('created_at',{ascending:false})),
  role==='admin'?dbWrite(db.from('family_access_requests').select('*').order('created_at',{ascending:false})):Promise.resolve([])
 ]);
 const ids=Object.fromEntries(access.map(r=>[r.user_id,r.display_name]));
 const newPeople=people.map(r=>r.profile);
 const newRequests=requests.map(r=>({id:r.id,type:r.kind,data:r.payload,status:r.status,createdBy:r.created_by,by:ids[r.created_by]||'Ahli keluarga',created:r.created_at,baseUpdated:r.base_updated_at}));
 await hydratePhotos(newPeople,newRequests);
 versions=new Map(people.map(r=>[r.id,r.updated_at]));state={people:newPeople,requests:newRequests,access};
}
async function openSession(session){
 const epoch=++sessionEpoch;
 if(!session||!session.user){showAuth('login');return}
 if(recovery){showAuth('recovery');return}
 clearFamily();account=session.user;
 authContent.innerHTML='<h2>Mengesahkan akses…</h2><p>Sila tunggu.</p>'+messageArea();
 try{
  const {data,error}=await db.auth.getUser();if(error||!data.user)throw Error('Sesi tidak sah. Sila log masuk semula.');
  if(epoch!==sessionEpoch)return;account=data.user;
  const membership=await dbWrite(db.from('family_memberships').select('role').eq('user_id',account.id).maybeSingle());
  if(epoch!==sessionEpoch)return;
  if(!membership||!['admin','member'].includes(membership.role)){
   const application=await dbWrite(db.from('family_access_requests').select('*').eq('user_id',account.id).maybeSingle());
   if(epoch===sessionEpoch)pendingScreen(application);return;
  }
  await refreshState();if(epoch!==sessionEpoch){clearFamily();return}
  if(!state.people.length)throw Error('Data keluarga belum tersedia atau akses telah ditarik balik.');
  gate.hidden=true;shell.hidden=false;
  const hash=location.hash.slice(1);view=viewNames[hash]?hash:'home';render();
 }catch(e){
  if(epoch!==sessionEpoch)return;
  if($('#requestAccessForm')||$('#checkAccess'))return;
  showAuth('login',e.message||'Tidak dapat membuka database. Sila cuba lagi.');
 }
}
$('#signOut').addEventListener('click',logout);
$('#refreshFamily').addEventListener('click',async()=>{
 if(syncing)return;syncing=true;try{await refreshState();render();toast('Rekod dikemas kini.')}catch(e){toast(e.message)}finally{syncing=false;}
});
db.auth.onAuthStateChange((event,session)=>{
 if(event==='PASSWORD_RECOVERY'){recovery=true;setTimeout(()=>showAuth('recovery'),0);return}
 if(event==='SIGNED_OUT'){sessionEpoch++;setTimeout(()=>showAuth('login'),0);return}
 // Sign-in calls and initial session loading are explicitly handled; refresh does not reset navigation.
 if(event==='INITIAL_SESSION'&&session){setTimeout(()=>{if(!recovery&&!account)openSession(session)},0)}
});
window.addEventListener('pageshow',()=>{if(!shell.hidden&&account&&!syncing)$('#refreshFamily').click()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!shell.hidden&&account&&!syncing)$('#refreshFamily').click()});
setInterval(()=>{if(!shell.hidden&&account&&!syncing)$('#refreshFamily').click()},120000);
(async()=>{
 const {data,error}=await db.auth.getSession();
 if(recovery){showAuth('recovery');return}
 if(error)showAuth('login','Tidak dapat memulakan sesi. Sila log masuk semula.');
 else if(data.session&&!account)await openSession(data.session);
 else if(!data.session)showAuth('login');
})();

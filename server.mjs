import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ALL = ['pos.sell','pos.void','inventory.view','inventory.manage','members.view','members.manage','cashups.operate','cashups.manage','reports.view','staff.view','staff.manage','staff.roles','audit.view','store.settings'];
const MODULES = ['pos','inventory','members','cashups','reports'];
const PRESETS = {
 store_manager: ALL,
 supervisor: ALL.filter(p=>!['staff.manage','staff.roles','store.settings'].includes(p)),
 cashier:['pos.sell','pos.void','inventory.view','members.view','members.manage','cashups.operate'],
 budtender:['pos.sell','inventory.view','members.view','cashups.operate']
};
const DEFAULT_BOUNDARY={roles:['cashier','budtender'],permissions:PRESETS.cashier,custom:false};
const now=()=>new Date().toISOString();
const err=(status,message)=>{throw Object.assign(new Error(message),{status})};
const required=(v,name,max=200)=>{if(typeof v!=='string'||!v.trim()||v.length>max)err(400,'Invalid '+name);return v.trim()};
const bounded=(v,name,max=2000)=>{if(v==null)return '';if(typeof v!=='string'||v.length>max)err(400,'Invalid '+name);return v.trim()};
const integer=(v,name,max=1e9)=>{if(!Number.isSafeInteger(v)||v<0||v>max)err(400,'Invalid '+name);return v};
const choice=(v,options,name)=>{if(!options.includes(v))err(400,'Invalid '+name);return v};
const set=(a,allowed)=>{if(!Array.isArray(a)||a.some(x=>!allowed.includes(x)))err(400,'Invalid permission/module/role list');return [...new Set(a)]};
const hash=(s)=>createHash('sha256').update(s).digest('hex');
function password(p,salt=randomBytes(16).toString('hex')){return salt+':'+scryptSync(p,salt,64).toString('hex')}
function verify(p,h){if(typeof p!=='string'||p.length>256)return false;const [salt,digest]=h.split(':');return timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(password(p,salt).split(':')[1],'hex'))}
const cleanUser=({password_hash,...u})=>u;
const root=dirname(fileURLToPath(import.meta.url));
export function createApp({path=':memory:',adminEmail,adminPassword,demo=false}={}){
 if(path!==':memory:')mkdirSync(dirname(resolve(path)),{recursive:true});
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS stores(id TEXT PRIMARY KEY, data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,store_id TEXT NOT NULL REFERENCES stores(id),id TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(kind,store_id,id));
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS records_scope ON records(store_id,kind);
 CREATE TABLE IF NOT EXISTS roles(scope TEXT NOT NULL,key TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,key));`);
 const parse=r=>r?JSON.parse(r.data):null;
 const stores=()=>db.prepare('SELECT data FROM stores ORDER BY id').all().map(parse);
 const store=id=>parse(db.prepare('SELECT data FROM stores WHERE id=?').get(id));
 const user=id=>parse(db.prepare('SELECT data FROM users WHERE id=?').get(id));
 const byEmail=email=>parse(db.prepare('SELECT data FROM users WHERE email=?').get(email));
 const users=()=>db.prepare('SELECT data FROM users').all().map(parse);
 const saveStore=s=>db.prepare('INSERT INTO stores VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(s.id,JSON.stringify(s));
 const saveUser=u=>db.prepare('INSERT INTO users VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,data=excluded.data').run(u.id,u.email,JSON.stringify(u));
 const get=(kind,s,id)=>parse(db.prepare('SELECT data FROM records WHERE kind=? AND store_id=? AND id=?').get(kind,s,id));
 const list=(kind,s)=>db.prepare('SELECT data FROM records WHERE kind=? AND store_id=? ORDER BY rowid DESC').all(kind,s).map(parse);
 const put=(kind,s,r)=>db.prepare('INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(kind,store_id,id) DO UPDATE SET data=excluded.data').run(kind,s,r.id,JSON.stringify(r));
 const roleList=s=>db.prepare('SELECT data FROM roles WHERE scope=? OR scope=?').all('*',s).map(parse);
 const saveRole=r=>db.prepare('INSERT INTO roles VALUES(?,?,?) ON CONFLICT(scope,key) DO UPDATE SET data=excluded.data').run(r.scope,r.key,JSON.stringify(r));
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const out=fn();db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}};
 for(const [key,permissions] of Object.entries(PRESETS)) if(!roleList('*').some(r=>r.key===key))saveRole({scope:'*',key,label:key.replaceAll('_',' '),permissions,system:true});
 const createStore=b=>({id:randomUUID(),name:required(b.name,'store name'),code:required(b.code,'code',30),address:bounded(b.address,'address'),contact_phone:bounded(b.contact_phone,'phone',50),currency:choice(b.currency??'ZAR',['ZAR','USD','EUR','GBP'],'currency'),status:choice(b.status??'trial',['trial','active','suspended'],'status'),billing_plan:choice(b.billing_plan??'starter',['starter','growth','enterprise'],'plan'),monthly_fee:integer(b.monthly_fee??0,'monthly fee'),modules:set(b.modules??MODULES,MODULES),boundary:DEFAULT_BOUNDARY,created_at:now()});
 if(!users().some(u=>u.admin)){
  if(!adminEmail||!adminPassword||adminPassword.length<12)throw Error('Set DAGADATA_ADMIN_EMAIL and a password of at least 12 characters, or run --demo.');
  saveUser({id:randomUUID(),email:adminEmail.toLowerCase(),name:'Platform owner',admin:true,status:'active',password_hash:password(adminPassword)});
 }
 if(demo&&!stores().length){
  const s=createStore({name:'Demo Store',code:'DEMO',status:'active'});saveStore(s);
  for(const [name,price,stock] of [['Sample item A',12900,24],['Sample item B',8500,10],['Sample item C',4500,5],['Sample accessory',5900,20]])put('products',s.id,{id:randomUUID(),name,category:'other',strain_type:'none',price,cost:0,stock_qty:stock,low_stock_at:5,active:true,description:'Synthetic test inventory'});
  saveUser({id:randomUUID(),email:'cashier@example.test',name:'Demo cashier',admin:false,store_id:s.id,role:'cashier',permissions:PRESETS.cashier,status:'active',password_hash:password('DemoCashier!2026')});
 }
 const audit=(s,u,type,target,details)=>put('audit',s.id,{id:randomUUID(),at:now(),actor:u.name,actor_id:u.id,type,target,details});
 const permit=(u,s,p)=>{if(!u.admin&&!u.permissions.includes(p))err(403,'Permission denied: '+p);const m=p.split('.')[0];if(!s.modules.includes(m)&&MODULES.includes(m))err(403,'Module disabled');};
 const find=(kind,s,id)=>{const r=get(kind,s.id,id);if(!r)err(404,'Record not found');return r};
 const liveShift=(s,u)=>list('shifts',s.id).find(x=>x.user_id===u.id&&x.status==='open');
 const totals=(sales)=>sales.filter(s=>s.status==='completed').reduce((a,s)=>({cash:a.cash+s.cash_amount,card:a.card+s.card_amount,total:a.total+s.total,count:a.count+1}),{cash:0,card:0,total:0,count:0});
 const scoped=(u,s)=>u.admin||u.store_id===s.id;
 const manage=(u,s,target)=>{permit(u,s,'staff.manage');if(target&&(target.id===u.id||target.admin||target.store_id!==s.id))err(403,'Protected staff');if(!u.admin&&target&&(!s.boundary.roles.includes(target.role)||target.permissions.some(p=>!s.boundary.permissions.includes(p)||!u.permissions.includes(p))))err(403,'Admin-managed staff')};
 const rates=new Map();
 const cookie='dagadata_session';
 const cookieToken=req=>req.headers.cookie?.split(';').map(v=>v.trim()).find(v=>v.startsWith(cookie+'='))?.slice(cookie.length+1)||'';
 const auth=req=>{const token=cookieToken(req);const row=db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(hash(token),Date.now());const u=row&&user(row.user_id);if(!u||u.status!=='active')err(401,'Sign in required');return u};
 function route(req,url,b,res){
  const path=url.pathname,method=req.method;
  if(path==='/api/login'&&method==='POST'){
   const key=req.socket.remoteAddress, rate=rates.get(key)||{n:0,until:0};if(rate.until<Date.now()){rate.n=0;rate.until=Date.now()+60000;}if(++rate.n>10)err(429,'Try again in a minute');rates.set(key,rate);
   const u=byEmail(required(b.email,'email').toLowerCase());if(!u||!verify(b.password,u.password_hash)||u.status!=='active')err(401,'Invalid credentials');
   const token=randomBytes(32).toString('hex');db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token),u.id,Date.now()+8*3600000);
   res.setHeader('Set-Cookie',cookie+'='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800'+(process.env.DAGADATA_SECURE_COOKIE==='1'?'; Secure':''));
   return cleanUser(u)
  }
  const u=auth(req);
  if(path==='/api/logout'&&method==='POST'){db.prepare('DELETE FROM sessions WHERE token=?').run(hash(cookieToken(req)));res.setHeader('Set-Cookie',cookie+'=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return {ok:true}}
  if(path==='/api/me'&&method==='GET')return {user:cleanUser(u),stores:stores().filter(s=>scoped(u,s))};
  if(path==='/api/stores'&&method==='POST'){if(!u.admin)err(403,'Platform owner only');return tx(()=>{const s=createStore(b);saveStore(s);audit(s,u,'admin_action',s.id,'Store created');return s})}
  const match=path.match(/^\/api\/stores\/([^/]+)\/([a-z-]+)(?:\/([^/]+))?$/);
  if(!match)err(404,'Unknown endpoint');
  const [,sid,action,id]=match,s=store(sid);
  if(!s||!scoped(u,s))err(404,'Store not found');
  if(s.status==='suspended'&&!u.admin)err(403,'Store suspended');
  if(method==='GET'){
   if(action==='member-history'){permit(u,s,'members.view');find('members',s,id);return list('sales',sid).filter(x=>x.member_id===id&&x.status==='completed').slice(0,200);}
   const demand={products:['inventory.view','pos.sell'],members:['members.view'],sales:['cashups.operate','cashups.manage','reports.view'],shifts:['cashups.operate','cashups.manage'],audit:['audit.view'],staff:['staff.view','staff.manage'],roles:['staff.roles','staff.manage','staff.view']};
   if(!demand[action])err(404,'Unknown collection');
   if(!demand[action].some(p=>{try{permit(u,s,p);return true}catch{return false}}))err(403,'Permission denied');
   if(action==='staff')return users().filter(v=>v.store_id===sid&&!v.admin).map(cleanUser);
   if(action==='roles')return roleList(sid);
   const rows=list(action,sid);
   if(!u.admin&&['sales','shifts'].includes(action)&&!u.permissions.includes('cashups.manage')&&!u.permissions.includes('reports.view'))return rows.filter(r=>(r.user_id??r.cashier_id)===u.id);
   return rows;
  }
  if(method!=='POST')err(405,'Method not allowed');
  return tx(()=>{
   if(action==='settings'){
    if(!u.admin)err(403,'Platform owner only');
    const next={...s,...createStore({...s,...b}),id:s.id,created_at:s.created_at,boundary:s.boundary};
    if(b.boundary){next.boundary={roles:set(b.boundary.roles,roleList(sid).map(r=>r.key).filter(k=>k!=='store_manager')),permissions:set(b.boundary.permissions,ALL),custom:b.boundary.custom===true}}
    saveStore(next);audit(s,u,'admin_action',sid,'Store settings/boundary updated');return next;
   }
   if(action==='products'){
    permit(u,s,'inventory.manage');const prev=id?find('products',s,id):null;
    const p={id:prev?.id??randomUUID(),name:required(b.name,'product name'),category:choice(b.category??'other',['flower','preroll','edible','concentrate','beverage','accessory','other'],'category'),strain_type:choice(b.strain_type??'none',['sativa','indica','hybrid','none'],'strain'),price:integer(b.price,'price'),cost:integer(b.cost??0,'cost'),stock_qty:integer(b.stock_qty,'stock'),low_stock_at:integer(b.low_stock_at??5,'threshold'),active:b.active!==false,description:bounded(b.description,'description'),terpenes:bounded(b.terpenes,'terpenes'),thc_pct:integer(b.thc_pct??0,'THC',100),cbd_pct:integer(b.cbd_pct??0,'CBD',100),batch:bounded(b.batch,'batch'),expiry:bounded(b.expiry,'expiry',10)};
    if(p.expiry&&!/^\d{4}-\d{2}-\d{2}$/.test(p.expiry))err(400,'Invalid expiry');
    put('products',sid,p);audit(s,u,'stock_adjustment',p.id,{before:prev,after:p});return p;
   }
   if(action==='stocktake'){
    permit(u,s,'inventory.manage');if(!Array.isArray(b.counts)||!b.counts.length||b.counts.length>500||new Set(b.counts.map(c=>c.id)).size!==b.counts.length)err(400,'Invalid counts');
    const changes=b.counts.map(c=>{const p=find('products',s,c.id);if(p.stock_qty!==c.expected)err(409,'Stock changed: '+p.name);const qty=integer(c.counted,'count');put('products',sid,{...p,stock_qty:qty});return {id:p.id,before:p.stock_qty,after:qty}});
    audit(s,u,'stock_adjustment','stocktake',changes);return {changes};
   }
   if(action==='members'){
    permit(u,s,'members.manage');const prev=id?find('members',s,id):null;
    const m={id:prev?.id??randomUUID(),full_name:required(b.full_name,'name'),member_code:required(b.member_code,'member code',50),tier:choice(b.tier??'bronze',['bronze','silver','gold'],'tier'),email:bounded(b.email,'email'),phone:bounded(b.phone,'phone',50),id_verified:b.id_verified===true,status:choice(b.status??'active',['active','suspended'],'status'),notes:bounded(b.notes,'notes')};
    if(list('members',sid).some(x=>x.id!==m.id&&x.member_code===m.member_code))err(409,'Member code already exists');
    put('members',sid,m);audit(s,u,'member_status',m.id,{status:m.status});return m;
   }
   if(action==='open-shift'){
    permit(u,s,'cashups.operate');if(liveShift(s,u))err(409,'Shift already open');const shift={id:randomUUID(),user_id:u.id,user_name:u.name,status:'open',opening_float:integer(b.opening_float,'float'),opened_at:now(),notes:bounded(b.notes,'notes')};put('shifts',sid,shift);audit(s,u,'shift_open',shift.id,{});return shift;
   }
   if(action==='close-shift'){
    permit(u,s,'cashups.operate');const sh=find('shifts',s,id);if(sh.user_id!==u.id)permit(u,s,'cashups.manage');if(sh.status!=='open')err(409,'Shift already closed');const t=totals(list('sales',sid).filter(x=>x.shift_id===sh.id));const counted=integer(b.counted_cash,'counted cash');const closed={...sh,status:'closed',closed_at:now(),cash_sales:t.cash,card_sales:t.card,expected_cash:sh.opening_float+t.cash,counted_cash:counted,variance:counted-sh.opening_float-t.cash};put('shifts',sid,closed);audit(s,u,'shift_close',id,{variance:closed.variance});return closed;
   }
   if(action==='checkout'){
    permit(u,s,'pos.sell');const key=required(b.idempotency_key,'sale key',100);if(!/^[a-zA-Z0-9_-]+$/.test(key))err(400,'Invalid sale key');const existing=get('sales',sid,key);
    if(existing){if(existing.cashier_id!==u.id)err(409,'Sale key in use');return existing;}
    const shift=liveShift(s,u);if(!shift)err(409,'Open a shift first');
    if(!Array.isArray(b.items)||!b.items.length||b.items.length>100||new Set(b.items.map(x=>x.product_id)).size!==b.items.length)err(400,'Invalid cart');
    const member=b.member_id?find('members',s,b.member_id):null;if(member){permit(u,s,'members.view');if(member.status!=='active'||!member.id_verified)err(409,'Member must be active and verified');}
    const items=b.items.map(x=>{const p=find('products',s,x.product_id),q=integer(x.qty,'quantity',10000);if(!q||!p.active||p.stock_qty<q)err(409,'Unavailable stock: '+p.name);if(p.expiry&&p.expiry<now().slice(0,10))err(409,'Expired stock: '+p.name);if(x.unit_price!==p.price)err(409,'Price changed: '+p.name);put('products',sid,{...p,stock_qty:p.stock_qty-q});return {product_id:p.id,name:p.name,qty:q,unit_price:p.price,line_total:p.price*q}});
    const total=integer(items.reduce((a,x)=>a+x.line_total,0),'total'),cash=integer(b.cash_amount,'cash'),card=integer(b.card_amount,'card'),tender=integer(b.cash_tender??cash,'cash tender');
    if(cash+card!==total||tender<cash||(!cash&&tender))err(400,'Payment must equal total');
    const sale={id:key,shift_id:shift.id,cashier_id:u.id,member_id:member?.id??null,member_name:member?.full_name??'Walk-in',items,total,cash_amount:cash,card_amount:card,cash_tender:tender,change:tender-cash,payment_method:cash&&card?'split':card?'card':'cash',status:'completed',created_at:now(),currency:s.currency,store_name:s.name};
    put('sales',sid,sale);audit(s,u,'sale_complete',sale.id,{total});return sale;
   }
   if(action==='void'){
    permit(u,s,'pos.void');const sale=find('sales',s,id);if(sale.status!=='completed')err(409,'Already voided');const sh=find('shifts',s,sale.shift_id);if(sh.status!=='open')err(409,'Closed shifts cannot be voided; separate returns workflow needed');if(sh.user_id!==u.id)permit(u,s,'cashups.manage');const reason=required(b.reason,'reason',500);
    for(const line of sale.items){const p=find('products',s,line.product_id);put('products',sid,{...p,stock_qty:p.stock_qty+line.qty})}
    const next={...sale,status:'voided',void_reason:reason,voided_at:now()};put('sales',sid,next);audit(s,u,'sale_void',id,{reason,cash:sale.cash_amount,card:sale.card_amount});return next;
   }
   if(action==='staff'){
    const prev=id?user(id):null;if(id&&!prev)err(404,'Staff not found');manage(u,s,prev);
    const r=roleList(sid).find(x=>x.key===b.role);if(!r)err(400,'Unknown role');
    const perms=set(b.permissions??r.permissions,ALL);
    if(!u.admin&&(!s.boundary.roles.includes(r.key)||r.key==='store_manager'||perms.some(p=>!s.boundary.permissions.includes(p)||!u.permissions.includes(p))))err(403,'Outside delegation boundary');
    const email=required(b.email,'email').toLowerCase();if(!email.includes('@'))err(400,'Invalid email');
    if(byEmail(email)&&byEmail(email).id!==id)err(409,'Email already used');
    const pw=b.password;if((!prev||pw)&&(typeof pw!=='string'||pw.length<12||pw.length>256))err(400,'Password must be 12–256 characters');
    const v={id:prev?.id??randomUUID(),email,name:required(b.name,'name'),store_id:sid,admin:false,role:r.key,permissions:perms,status:choice(b.status??'active',['active','suspended'],'status'),password_hash:pw?password(pw):prev.password_hash};saveUser(v);db.prepare('DELETE FROM sessions WHERE user_id=?').run(v.id);audit(s,u,'access_change',v.id,{role:v.role,permissions:perms,status:v.status});return cleanUser(v);
   }
   if(action==='roles'){
    permit(u,s,'staff.roles');const scope=b.global&&u.admin?'*':sid,key=required(b.key,'role key',50);if(!/^[a-z][a-z0-9_]*$/.test(key))err(400,'Invalid role key');
    const prev=roleList(sid).find(x=>x.key===key);if(prev&&prev.scope!==scope||prev?.system)err(403,'Protected role');
    const perms=set(b.permissions,ALL);if(!u.admin&&(!s.boundary.custom||perms.some(p=>!s.boundary.permissions.includes(p)||!u.permissions.includes(p))))err(403,'Outside delegation boundary');
    const r={scope,key,label:required(b.label,'label'),permissions:perms,system:false};saveRole(r);audit(s,u,'role_change',key,{permissions:perms});return r;
   }
   err(404,'Unknown action')
  });
 }
 const server=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  try{
   const url=new URL(req.url,'http://localhost');
   if(!url.pathname.startsWith('/api/')){
    const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};
    const f=assets[url.pathname];if(!f)err(404,'Not found');res.setHeader('Content-Type',f[1]);return res.end(readFileSync(resolve(root,'public',f[0])));
   }
   res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
   let b={};if(req.method==='POST'){
    if(!req.headers['content-type']?.startsWith('application/json'))err(415,'JSON required');
    if(req.headers.origin){const origin=new URL(req.headers.origin);if(origin.host!==req.headers.host)err(403,'Cross-origin requests blocked')}
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>1e6)err(413,'Request too large')}try{b=JSON.parse(raw||'{}')}catch{err(400,'Invalid JSON')}if(!b||typeof b!=='object'||Array.isArray(b))err(400,'Invalid request');
   }
   res.end(JSON.stringify(route(req,url,b,res)));
  }catch(e){res.statusCode=e.status||500;if(!e.status)console.error(e);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error:e.status?e.message:'Internal error'}))}
 });
 return {server,db};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const demo=process.argv.includes('--demo'),{server}=createApp({path:process.env.DAGADATA_DB??'data/dagadata.sqlite',adminEmail:demo?'owner@example.test':process.env.DAGADATA_ADMIN_EMAIL,adminPassword:demo?'DemoOwner!2026':process.env.DAGADATA_ADMIN_PASSWORD,demo});
 server.listen(Number(process.env.PORT??3000),process.env.HOST??'127.0.0.1',()=>console.log('DagaData listening on port '+server.address().port));
}

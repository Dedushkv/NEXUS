const http=require('node:http'), fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto'),{DatabaseSync}=require('node:sqlite')
const port=Number(process.env.NEXUS_PORT||4177),host='127.0.0.1:'+port
const dir=process.env.NEXUS_DATA||path.join(process.env.LOCALAPPDATA||__dirname,'NexusFriends')
fs.mkdirSync(dir,{recursive:true})
const vault=require('./vault.cjs')(dir)
const {db,read}=vault
let s=read()
s.sessions=[]
const reserved=()=>s.invites.filter(i=>i.id&&i.login)
function issue(i){
 const code=crypto.randomBytes(12).toString('hex').toUpperCase()
 i.key=hash(code);i.until=Date.now()+86400000
 return {code:code.match(/.{4}/g).join('-'),login:i.login,name:i.name}
}
const live=new Map(),typing=new Map(),limits=new Map(),calls=new Map()
const uid=()=>crypto.randomBytes(18).toString('hex'),hash=x=>crypto.createHash('sha256').update(x).digest('hex')
const pass=(password,salt)=>crypto.argon2Sync('argon2id',{message:password,nonce:salt,parallelism:1,tagLength:32,memory:32768,passes:3}).toString('hex')
function check(ok,msg='Нет доступа'){if(!ok)throw new Error(msg)}
const clean=(v,n)=>String(v||'').trim().slice(0,n)
const OTP=require('./vendor/otpauth.node.cjs')
const pendingOTP=new Map(),failures=[],rates=new Map()
function rate(key,n){
 const now=Date.now(),a=(rates.get(key)||[]).filter(t=>now-t<60000)
 check(a.length<n,'Слишком много попыток. Подожди минуту.')
 rates.set(key,[...a,now])
}
function validPassword(p){
 check(typeof p==='string'&&p.trim().length>=15&&p.length<=128&&!/^(.)\1+$/.test(p)&&!['123456789012345','1234567890123456','passwordpassword','qwertyuiopasdfgh'].includes(p.toLowerCase()),'Выбери менее предсказуемый пароль длиной от 15 до 128 символов')
}
function same(x,y){return crypto.timingSafeEqual(Buffer.from(x,'hex'),Buffer.from(y,'hex'))}
function checkOTP(u,value,now,allowRecovery=true){
 if(!u.otp)return
 const input=clean(value,60).replace(/[-\s]/g,'').toUpperCase()
 if(allowRecovery&&input.length===24){
  const n=u.codes.findIndex(v=>same(v,hash(input)))
  if(n>=0){u.codes.splice(n,1);return}
 }
 const delta=new OTP.TOTP({secret:OTP.Secret.fromBase32(u.otp)}).validate({token:input,timestamp:now,window:1})
 const step=Math.floor(now/30000)+delta
 check(delta!==null&&step>(u.lastStep||0),'Нужен новый код из приложения или резервный код')
 u.lastStep=step
}
function event(u,label,device){
 u.history=[{time:Date.now(),label,device},...(u.history||[])].slice(0,30)
}
setInterval(()=>{for(const [k,v] of pendingOTP)if(v.until<Date.now())pendingOTP.delete(k);for(const map of [limits,rates])for(const [k,v] of map)if(v.at(-1)<Date.now()-60000)map.delete(k)},60000).unref()
const alive=(x,now)=>x.until>now
const idleMinutes=u=>u.minutes??15
const pinOptions=u=>({pinSet:!!u.pin,minutes:idleMinutes(u)})
function needsLock(session,me,now){
 return session.locked||(idleMinutes(me)>0&&now-session.last>=idleMinutes(me)*60000)
}
function sessionList(now,current,filter){
 return s.sessions.filter(i=>alive(i,now)&&(!filter||i.id===filter)).map(i=>({sid:i.sid,current:i===current,device:i.device,start:i.start,last:i.last,login:s.users.find(u=>u.id===i.id)?.login}))
}
const bootFile=path.join(dir,'owner-code.txt')
if(!s.users.length&&!fs.existsSync(bootFile)){
 const code=uid()
 fs.writeFileSync(bootFile,code,'utf8')
}
let snapshotError=false
function daily(){try{vault.daily();snapshotError=false}catch{snapshotError=true}}
if(s.users.length)daily()
function action(a,b,t,device){
 const now=Date.now(),users=s.users,rooms=s.rooms,find=id=>users.find(u=>u.id===id)
 if(a==='init')return {first:!users.length}
 if(['login','register','activate'].includes(a)){
  rate('auth',30)
  if(a==='register')check(!users.length&&b.first===true&&clean(b.owner,100)===fs.readFileSync(bootFile,'utf8'),'Проверь код владельца. Свободная регистрация закрыта.')
  let invite
  if(a==='activate'){
   const key=hash(clean(b.code,100).toUpperCase().replace(/[-\s]/g,''))
   invite=reserved().find(i=>i.key===key&&i.until>now)
   check(invite&&!Object.hasOwn(b,'login')&&!Object.hasOwn(b,'name'),'Код недействителен, уже использован или истёк')
  }
  const login=invite?.login||clean(b.login,40).toLowerCase(),pw=b.pass
  check(/^[a-z0-9_]{3,24}$/.test(login),'Логин — от 3 до 24 латинских букв, цифр или _')
  check(typeof pw==='string'&&pw.length>=8&&pw.length<=128,'Пароль — от 8 до 128 символов')
  if(a!=='login')validPassword(pw)
  let u=users.find(x=>x.login===login)
  let attempts=(limits.get(login)||[]).filter(x=>now-x<60000)
  check(attempts.length<8,'Повтори через минуту')
  limits.set(login,[...attempts,now])
  if(a!=='login'){
   check(!u,'Этот логин занят')
   if(invite)s.invites.splice(s.invites.indexOf(invite),1)
   const salt=uid()
   u={id:invite?.id||uid(),login,name:invite?.name||clean(b.name,32)||login,salt,pw:pass(pw,salt),admin:!users.length,stars:[],seen:{},bio:'',icon:'',blocked:false}
   u.clubStart=s.seq;users.push(u)
   if(u.admin)rooms.push({id:'club',title:'Общий чат',ids:[],type:'group'})
   rooms[0].ids.push(u.id)
   rooms.push({id:uid(),type:'self',title:'Избранное',ids:[u.id]})
  }else{
   const ok=same(pass(pw,u?.salt||uid()),u?.pw||'0'.repeat(64))
   check(ok&&u&&!u.blocked,'Проверь логин и пароль')
   checkOTP(u,b.otp,now)
   u.legacy=pw.length<15
  }
  event(u,'Вход',device)
  limits.delete(login)
  const token=uid()+uid()
  s.sessions=s.sessions.filter(i=>alive(i,now))
  s.sessions.push({id:u.id,key:hash(token),sid:uid(),device,start:now,last:now,until:now+43200000})
  return {token,login}
 }
 const session=s.sessions.find(i=>i.key===hash(t)&&alive(i,now)),me=find(session?.id)
 check(me&&!me.blocked,'Войди снова')
 const id=me.id
 if(a==='logout'){s.sessions=s.sessions.filter(i=>i!==session); live.delete(id);return {}}
 if(a==='lock'||needsLock(session,me,now)){
  check(me.pin,'Войди снова')
  session.locked=true
  pendingOTP.delete(session.sid)
  if(a==='lock')return {}
  check(a==='unlock','PIN_LOCKED')
  rate('pin:'+id,10)
  const pin=String(b.pin||'')
  if(!/^\d{6,12}$/.test(pin)||!same(pass(pin,me.pin.salt),me.pin.digest)){
   session.misses=(session.misses||0)+1
   if(session.misses>=5){
    s.sessions=s.sessions.filter(i=>i!==session)
    event(me,'Сеанс закрыт после 5 ошибок PIN',device)
    return {expired:true}
   }
   return {remaining:5-session.misses}
  }
  const fresh=uid()+uid()
  session.key=hash(fresh);session.locked=false;session.misses=0;session.last=now
  return {token:fresh}
 }
 if(a==='pinSettings'){
  rate('sensitive:'+id,6)
  check(typeof b.old==='string'&&b.old.length<=128&&same(pass(b.old,me.salt),me.pw),'Неверный пароль')
  const minutes=Number(b.minutes)
  check([0,1,5,15,30,60,360].includes(minutes)&&['pin','exit'].includes(b.method),'Выбери режим и интервал')
  if(b.method==='pin'&&(!me.pin||b.pin||b.repeat)){
   check(typeof b.pin==='string'&&/^\d{6,12}$/.test(b.pin)&&b.pin===b.repeat,'Введи одинаковый PIN из 6–12 цифр')
   check(!/^(\d)\1+$/.test(b.pin)&&!'01234567890123456789'.includes(b.pin)&&!'98765432109876543210'.includes(b.pin),'Выбери менее предсказуемый PIN')
   const salt=uid();me.pin={salt,digest:pass(b.pin,salt)}
  }
  checkOTP(me,b.otp,now)
  if(b.method==='exit')delete me.pin
  me.minutes=minutes;session.last=now
  s.sessions=s.sessions.filter(i=>i.id!==id||i===session)
  event(me,'Настройки блокировки изменены',device)
  return {}
 }
 const room=rooms.find(r=>r.id===b.room&&r.ids.includes(id))
 live.set(id,now)
 if(a==='activity'){session.last=now;return {}}
 if(a==='privacy'){me.privacy={online:b.online==='on',reading:b.reading==='on',typing:b.typing==='on',calls:b.calls==='on'};return {}}
 if(a==='security')return {...pinOptions(me),privacy:me.privacy||{calls:true},enabled:!!me.otp,left:me.codes?.length||0,history:me.history||[],sessions:sessionList(now,session,id),short:!!me.legacy}
 if(a==='revoke'){
  const target=s.sessions.find(i=>i.sid===b.sid)
  check(target&&target!==session&&(target.id===id||me.admin))
  s.sessions=s.sessions.filter(i=>i!==target)
  event(find(target.id),'Сеанс завершён',target.device)
  return {}
 }
 if(a==='revokeOthers'){s.sessions=s.sessions.filter(i=>i.id!==id||i===session);return {}}
 if(a==='backup'){check(me.admin);rate('backup',3);vault.backup();return {}}
 if(['otpStart','otpOff','password'].includes(a)){
  rate('sensitive:'+id,6)
  check(typeof b.old==='string'&&b.old.length<=128&&same(pass(b.old,me.salt),me.pw),'Неверный пароль')
  checkOTP(me,b.otp,now)
  if(a==='otpStart'){
   check(!me.otp)
   const secret=new OTP.Secret({size:20}).base32
   pendingOTP.set(session.sid,{secret,until:now+600000})
   return {secret}
  }
  if(a==='otpOff'){
   check(me.otp);delete me.otp;delete me.codes;delete me.lastStep
   s.sessions=s.sessions.filter(i=>i.id!==id||i===session);event(me,'Второй фактор отключён',session.device);return {}
  }
 }
 if(a==='otpFinish'){
  rate('factor:'+id,6)
  const p=pendingOTP.get(session.sid)
  check(!me.otp&&p?.until>now,'Начни настройку заново')
  const temp={otp:p.secret}
  checkOTP(temp,b.otp,now,false)
  const codes=Array.from({length:8},()=>crypto.randomBytes(12).toString('hex').toUpperCase())
  me.otp=p.secret;me.lastStep=temp.lastStep;me.codes=codes.map(hash)
  pendingOTP.delete(session.sid)
  s.sessions=s.sessions.filter(i=>i.id!==id||i===session)
  event(me,'Второй фактор включён',session.device)
  return {codes:codes.map(x=>x.match(/.{4}/g).join('-'))}
 }
 if(a==='profile'){me.name=clean(b.name,32)||me.login;me.bio=clean(b.bio,90);me.icon=clean(b.icon,8);return {}}
 if(a==='password'){
  validPassword(b.pass);me.legacy=false;pendingOTP.delete(session.sid);event(me,'Смена пароля',session.device)
  me.salt=uid();me.pw=pass(b.pass,me.salt);s.sessions=s.sessions.filter(i=>i.id!==id||i===session);return {}
 }
 const audit=(event,login)=>{s.audit=[{event,login,time:now},...(s.audit||[])].slice(0,100)}
 if(a==='dashboard'){
  check(me.admin)
  return {protection:{backupError:snapshotError,enabled:users.filter(u=>u.otp).length,total:users.length,sessions:sessionList(now,session),failures},members:users.map(({id,name,login,admin,blocked,icon})=>({id,name,login,admin,blocked,icon,online:!blocked&&now-live.get(id)<12000})),
   pending:reserved().map(({id,name,login,until})=>({id,name,login,until})),events:s.audit||[]}
 }
 if(['reserve','renew','cancelCode','pending'].includes(a)){
  check(me.admin)
  s.invites=reserved()
  if(a==='pending')return {list:s.invites.map(({id,name,login,until})=>({id,name,login,until}))}
  if(a==='reserve'){
   const login=clean(b.login,40).toLowerCase(),name=clean(b.name,32)
   check(name&&/^[a-z0-9_]{3,24}$/.test(login),'Укажи имя и логин из 3–24 латинских букв, цифр или _')
   check(![...users,...s.invites].some(u=>u.login===login),'Логин уже занят или зарезервирован')
   const i={id:uid(),name,login};s.invites.push(i);audit('Создан аккаунт',login);return issue(i)
  }
  const i=s.invites.find(i=>i.id===b.id)
  check(i,'Аккаунт уже активирован или отменён')
  if(a==='renew'){audit('Обновлён код',i.login);return issue(i)}
  audit('Отменено приглашение',i.login)
  s.invites.splice(s.invites.indexOf(i),1);return {}
 }
 if(a==='block'){
  const u=find(b.id);check(me.admin&&u&&u!==me)
  u.blocked=!u.blocked;audit(u.blocked?'Доступ заблокирован':'Доступ восстановлен',u.login);s.sessions=s.sessions.filter(i=>i.id!==u.id);live.delete(u.id);return {}
 }
 if(a==='new'){
  const ids=[...new Set([id,...b.ids])];check(ids.length>=2&&ids.every(i=>find(i)&&!find(i).blocked),'Выбери собеседника')
  const title=clean(b.title,50)
  check(title||ids.length===2,'Введи название группы')
  if(!title){const old=rooms.find(r=>r.type==='dm'&&ids.every(i=>r.ids.includes(i)));if(old)return {room:old.id}}
  const r={ids,type:title?'group':'dm',title,id:uid()};rooms.push(r);return {room:r.id}
 }
 if(a==='state'){
  const list=rooms.filter(r=>r.ids.includes(id))
  const visible=s.msgs.filter(m=>list.some(r=>r.id===m.room)&&(m.room!=='club'||m.num>(me.clubStart||0)))
  return {id,...pinOptions(me),protected:!!me.otp,lastLogin:me.history?.find(h=>h.label==='Вход')?.time,users:users.map(({id,login,name,bio,icon,admin,blocked})=>({id,login,name,bio,icon,admin,blocked,online:find(id).privacy?.online?now-live.get(id)<12000:null})),
   rooms:list.map(r=>({...r,read:r.ids.filter(i=>i!==id&&find(i).privacy?.reading).map(i=>find(i).seen[r.id]||0),seen:me.seen[r.id]||0,typing:r.ids.filter(i=>i!==id&&find(i).privacy?.typing&&typing.get(i)?.room===r.id&&typing.get(i).until>now)})),
   msgs:visible,signals:(calls.get(id)||[]).filter(x=>now-x.time<40000&&x.time>b.after)}
 }
 check(room)
 if(a==='signal'){
  check(room.type==='dm'&&JSON.stringify(b.data).length<50000)
  const other=room.ids.find(i=>i!==id)
  check(!find(other).blocked&&find(other).privacy?.calls!==false||b.data.end===true,'Собеседник не принимает звонки')
  const queue=calls.get(other)||[]
  queue.push({room:room.id,from:id,time:now,data:b.data,key:uid()});calls.set(other,queue.slice(-100));return {}
 }
 if(a==='typing'){if(me.privacy?.typing)typing.set(id,{room:room.id,until:now+3000});return {}}
 if(a==='seen'){me.seen[room.id]=Math.max(me.seen[room.id]||0,Math.min(Number(b.num)||0,s.seq));return {}}
 const m=s.msgs.find(x=>x.room===room.id&&x.num===b.num&&(room.id!=='club'||x.num>(me.clubStart||0)))
 if(a==='send'){
  const text=clean(b.text,6000)
  check(text||b.file,'Пустое сообщение')
  const msg={room:room.id,num:++s.seq,by:id,time:now,text,reply:m?.num,reactions:{}}
  if(b.file){
   check(typeof b.file.data==='string','Неверный формат файла')
   const data=Buffer.from(b.file.data,'base64')
   check(data.length&&data.length<=12*1024*1024,'Лимит файла 12 МБ')
   check(db.prepare('SELECT coalesce(sum(length(data)),0) AS bytes FROM files').get().bytes+data.length<=1024**3,'Общий лимит вложений 1 ГиБ. Освободи место.')
   const fid=uid()
   db.prepare('INSERT INTO files VALUES (?,?)').run(fid,vault.seal(data,'file:'+fid))
   msg.file={id:fid,name:clean(b.file.name,100)||'file',type:['image/jpeg','image/webp','image/png','image/gif','audio/webm','audio/ogg','audio/mpeg','video/webm','video/mp4'].includes(b.file.type)?b.file.type:'application/octet-stream'}
  }
  s.msgs.push(msg);typing.delete(id);return {}
 }
 check(m,'Сообщение не найдено')
 if(a==='file'){
  check(m.file);return {bytes:vault.unpack(db.prepare('SELECT data FROM files WHERE id=?').get(m.file.id).data,'file:'+m.file.id),type:m.file.type}
 }
 if(a==='react'){if(m.reactions[id]===b.emoji)delete m.reactions[id];else m.reactions[id]=clean(b.emoji,8);return {}}
 if(a==='pin'){room.pin=room.pin===m.num?null:m.num;return {}}
 check(m.by===id)
 if(a==='edit'){const text=clean(b.text,6000);check(text);m.text=text;m.edited=true;return {}}
 if(a==='delete'){
  if(m.file)db.prepare('DELETE FROM files WHERE id=?').run(m.file.id)
  s.msgs.splice(s.msgs.indexOf(m),1);if(room.pin===m.num)room.pin=null;return {}
 }
 check(false)
}
const assets={'/qrcode.js':'qrcode.js','/protection.js':'protection.js','/admin':'index.html','/admin.js':'admin.js','/admin.css':'admin.css','/':'index.html','/ui.js':'ui.js','/style.css':'style.css','/icon.svg':'icon.svg','/app.webmanifest':'app.webmanifest'}
http.createServer(async(req,res)=>{
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('Cross-Origin-Resource-Policy','same-origin')
 res.setHeader('Permissions-Policy','geolocation=(),camera=(self),microphone=(self),display-capture=(self)')
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob:; media-src blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
 try{
  check(req.headers.host===host)
  let url=req.url.split('?')[0]
  if(url==='/stop'&&req.method==='POST'&&!req.headers.origin&&req.headers['x-nexus-local']==='stop'){
   res.end('Stopped',()=>process.exit(0));return
  }
  if(url==='/health'){res.end('NexusLocal1');return}
  if(req.method==='GET'&&Object.hasOwn(assets,url)){
   res.setHeader('Content-Type',({'/qrcode.js':'text/javascript','/protection.js':'text/javascript','/admin':'text/html','/admin.js':'text/javascript','/admin.css':'text/css','/':'text/html','/style.css':'text/css','/ui.js':'text/javascript','/icon.svg':'image/svg+xml','/app.webmanifest':'application/manifest+json'})[url]+'; charset=utf-8')
   return res.end(fs.readFileSync(path.join(__dirname,'public',assets[url])))
  }
  check(req.method==='POST'&&req.headers.origin==='http://'+host&&req.headers['content-type']==='application/json')
  let chunks=[],size=0
  for await(const part of req){size+=part.length;check(size<(url==='/send'?18000000:75000),'Файл слишком большой');chunks.push(part)}
  const b=JSON.parse(Buffer.concat(chunks)),a=url.slice(1)
  const ua=req.headers['user-agent']||''
  const device=/Edg\//.test(ua)?'Edge':/Firefox/.test(ua)?'Firefox':/Chrome/.test(ua)?'Chrome':'Другой клиент'
  if(s.users.length)daily()
  const write=!['security','activity','backup','dashboard','init','state','file','typing','signal'].includes(a)
  let out
  const before=write?structuredClone(s.sessions):null
  if(write)db.exec('BEGIN')
  try{
   out=action(a,b,req.headers.authorization||'',device)
   if(write){vault.write({...s,sessions:[]});db.exec('COMMIT')}
  }catch(e){
   if(write){db.exec('ROLLBACK');s=read();s.sessions=before}
   if(['login','register','activate'].includes(a)){failures.unshift({time:Date.now(),device});failures.length=Math.min(30,failures.length)}
   throw e
  }
  if(a==='register')try{fs.unlinkSync(bootFile)}catch{}
  if(out.bytes){res.setHeader('Content-Type',out.type);return res.end(out.bytes)}
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(out))
 }catch(e){res.statusCode=400;res.end(JSON.stringify({error:e.constructor===Error&&!e.code?e.message:'Ошибка запроса'}))}
}).listen(port,'127.0.0.1',()=>console.log('NEXUS http://'+host+'   Ctrl+C to stop'))


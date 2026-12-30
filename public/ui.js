const $=q=>document.querySelector(q),dialog=$('dialog'),main=$('main')
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
let token=sessionStorage.nexus||'',S,R,ctx={},draft,rec,renderKey='',toastTimer,busy=false,lastTyping=0,after=0,mode
const user=id=>S.users.find(u=>u.id===id),me=()=>user(S.id),other=r=>user(r.ids.find(i=>i!==S.id)),title=r=>r.title||other(r).name
const messages=r=>S.msgs.filter(m=>m.room===r.id),summary=m=>m?.text||m?.file?.name||'Пока нет сообщений'
const btn=(a,t,id='',cls='')=>'<button class="'+cls+'" data-a="'+a+'" data-id="'+esc(id)+'">'+t+'</button>'
function toast(t){let n=$('#toast');(dialog.open?dialog:document.body).append(n);n.textContent=t;n.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>n.hidden=true,3500)}
window.addEventListener('unhandledrejection',e=>toast(e.reason.message))
async function api(a,b={}){
 const res=await fetch('/'+a,{method:'POST',headers:{Authorization:token,'Content-Type':'application/json'},body:JSON.stringify(b)})
 if(!res.ok){const {error}=await res.json();if(error==='PIN_LOCKED'){location.replace('/?locked');throw Error('Сеанс заблокирован')}
 if(error==='Войди снова'){sessionStorage.clear();location.replace('/')}throw Error(error)}
 return a==='file'?res.blob():res.json()
}
function modal(t,html){document.body.append($('#toast'));dialog.innerHTML='<header><h2>'+esc(t)+'</h2>'+btn('close','×')+'</header><div class="stack">'+html+'</div>';dialog.showModal()}
const field=(key,label,type='text',value='')=>'<label>'+label+'<input name="'+key+'" type="'+type+'" value="'+esc(value)+'" required></label>'
const submit=t=>'<button class="primary">'+t+'</button>'
function gate(first,join){
 mode=first?'first':join?'join':'login'
 const h=first?'Создай администратора':join?'Активировать аккаунт':'С возвращением'
 $('#auth').innerHTML='<div class="tag">NEXUS / LOCAL</div><h2>'+h+'</h2><p>'+(first?'Это твой основной аккаунт с доступом к чатам и панели управления.':join?'Введи код от администратора и задай свой пароль.':'Войди, чтобы продолжить общение.')+'</p><form id="authForm">'+
 (join?field('code','Персональный код','text',location.hash.slice(1)):'')+(first?field('name','Твоё имя')+field('owner','Код из %LOCALAPPDATA%\\NexusFriends\\owner-code.txt'):'')+(join?'':field('login','Логин · латиница, цифры или _'))+field('pass',first||join?'Пароль · минимум 15 символов':'Пароль','password')+(!first&&!join?'<label>Если включена двухфакторная защита<input autocomplete="one-time-code" name="otp" placeholder="Код приложения или резервный код"></label>':'')+submit(first?'Создать администратора':join?'Активировать':'Войти')+'</form>'+
 (first?'':btn(join?'login':'join',join?'Уже есть аккаунт':'У меня есть код активации','','flat'))
}
function avatar(u,symbol){return '<span class="avatar c'+(u?u.login.charCodeAt(0)%4:0)+(u?.online?' online':'')+'">'+esc(symbol||u?.icon||u?.name.slice(0,1).toUpperCase())+'</span>'}
const copy=(name,sub)=>'<span class="copy"><strong>'+esc(name)+'</strong><small>'+esc(sub)+'</small></span>'
function card(r,sub){return avatar(r.type==='dm'?other(r):null,r.type==='self'?'★':r.type==='group'?'#':'')+copy(title(r),sub)}
const urls=new Map()
async function loadFiles(){
 for(const n of document.querySelectorAll('[data-file]')){
 const m=S.msgs.find(x=>x.num==n.dataset.file)
 if(!m)continue
 if(!urls.has(m.num))urls.set(m.num,URL.createObjectURL(await api('file',{room:m.room,num:m.num})))
 n.src=urls.get(m.num)
 }
}
function message(m){
 let mine=m.by===S.id,u=user(m.by),q=S.msgs.find(x=>x.num===m.reply),f=m.file
 let media=f?.type.split('/')[0],tag=media==='image'?'img':['video','audio'].includes(media)?media:''
 let reactions=[...new Set(Object.values(m.reactions))].map(e=>btn('emoji',esc(e)+' '+Object.values(m.reactions).filter(x=>x===e).length,m.num+':'+e)).join('')
 return '<div class="line '+(mine?'mine':'')+'" id="m'+m.num+'"><div class="bubble">'+(!mine&&R.type==='group'?'<b>'+esc(u.name)+'</b>':'')+
 (q?btn('jump','↳ '+esc(summary(q).slice(0,60)),q.num)+'<br>':'')+
 (tag?'<'+tag+' controls preload="metadata" data-file="'+m.num+'"></'+tag+'>':'')+(f?btn('save','↓ '+esc(f.name),m.num)+'<br>':'')+esc(m.text)+
 (reactions?'<br>'+reactions:'')+'<time>'+(m.edited?'изм. ':'')+new Date(m.time).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})+(mine&&R.type!=='self'?(R.read.some(n=>n>=m.num)?' ✓✓':' ✓'):'')+'</time></div>'+btn('actions','•••',m.num,'more')+'</div>'
}
function draw(){
 const mine=me(),query=$('#filter').value.toLowerCase(),ms=messages(R)
 $('#self').innerHTML=avatar(mine)+copy(mine.name,'@'+mine.login)
 $('#inv').hidden=!mine.admin
 const sorted=S.rooms.slice().sort((a,b)=>(messages(b).at(-1)?.num||0)-(messages(a).at(-1)?.num||0))
 $('#rooms').innerHTML=sorted.filter(r=>title(r).toLowerCase().includes(query)).map(r=>{
  let list=messages(r),count=list.filter(m=>m.by!==S.id&&m.num>r.seen).length
  return btn('room',card(r,r.typing.length?'Печатает…':summary(list.at(-1)))+(count?'<span class="count">'+count+'</span>':''),r.id,'item '+(r.id===R.id?'active':''))
 }).join('')||'<p class="date">Нет таких чатов</p>'
 $('#current').innerHTML=card(R,R.typing.length?user(R.typing[0]).name+' печатает…':R.type==='dm'?(other(R).online===null?'Статус скрыт':other(R).online?'В сети':'Не в сети'):R.type==='self'?'Личные заметки':'Участников: '+R.ids.length)
 $('#call').hidden=R.type!=='dm'
 const p=ms.find(m=>m.num===R.pin),pin=$('#pin')
 pin.hidden=!p;if(p){pin.textContent='📌 '+summary(p);pin.dataset.a='jump';pin.dataset.id=p.num}
 const q=$('#search').value.toLowerCase(),feed=$('#feed'),key=JSON.stringify([R.id,ms,q,R.read])
 if(key!==renderKey){
 const bottom=feed.scrollHeight-feed.scrollTop-feed.clientHeight<90||!renderKey
 renderKey=key;let day=''
 feed.innerHTML=ms.filter(m=>summary(m).toLowerCase().includes(q)).map(m=>{
 const d=new Date(m.time).toLocaleDateString('ru',{day:'numeric',month:'long',year:'numeric'})
 const sep=d!==day?'<div class="date">'+d+'</div>':'';day=d;return sep+message(m)
 }).join('')||'<div class="empty"><img src="/icon.svg"><h2>'+(q?'Ничего не найдено':R.type==='self'?'Мои заметки':R.id==='club'?'Свой круг':'Начни разговор')+'</h2><p>'+(q?'Измени запрос':R.type==='self'?'Сохраняй здесь файлы и сообщения':R.id==='club'?'Здесь собираются все друзья':'Напиши первое сообщение')+'</p>'+(!q&&mine.admin&&R.id==='club'?btn('admin','Панель админа','','primary'):'')+'</div>'
 if(bottom)feed.scrollTop=feed.scrollHeight
 loadFiles()
 }
 if(document.hasFocus()&&$('article').offsetWidth&&!q&&ms.length&&R.seen<ms.at(-1).num&&feed.scrollHeight-feed.scrollTop-feed.clientHeight<100)api('seen',{room:R.id,num:ms.at(-1).num})
}
let revision=0
async function refresh(target){
 const serial=++revision,d=await api('state',{after})
 if(serial!==revision)return
 if(S&&localStorage.notify==='yes'&&window.Notification&&Notification.permission==='granted'&&document.hidden){
 const last=d.msgs.at(-1)
 if(last&&last.by!==d.id&&last.num>(S.msgs.at(-1)?.num||0))new Notification('Nexus',{body:'Новое сообщение',icon:'/icon.svg'})
 }
 if(S&&d.lastLogin&&S.lastLogin&&d.lastLogin>S.lastLogin)toast('Новый вход в аккаунт. Проверь сеансы в разделе защиты.')
 S=d;R=S.rooms.find(r=>r.id===(target||R?.id||sessionStorage.room))||S.rooms[0];sessionStorage.room=R.id
 $('#gate').hidden=true;$('#gate').inert=true
 if(location.pathname==='/admin'&&!me().admin){history.replaceState(null,'','/');toast('Панель доступна только администратору')}
 const panel=location.pathname==='/admin'
 main.hidden=panel;$('#admin').hidden=!panel
 if(panel)await renderAdmin()
 else draw()
 for(const sig of S.signals){after=Math.max(after,sig.time);await signal(sig)}
}
function context(){
 const bar=$('#context');bar.hidden=!ctx.num&&!draft
 bar.textContent=(ctx.num?(ctx.edit?'Изменить: ':'Ответ: ')+summary(S.msgs.find(m=>m.num===ctx.num)).slice(0,45):'')+(draft?' 📎 '+draft.name:'')+'   ×'
}
function clear(){ctx={};draft=null;context();$('#text').value='';$('#text').style.height='auto';$('#upload').value=''}
function change(id){
 if(rec?.state==='recording')return toast('Сначала заверши запись')
 clear();renderKey='';$('#search').hidden=true;$('#search').value='';main.classList.add('chat');return refresh(id)
}
function settings(){modal('Настройки',btn('profile','Мой профиль')+btn('theme','Светлая / тёмная тема')+btn('accent','Фиолетовый / синий акцент')+btn('notify',localStorage.notify==='yes'?'Отключить уведомления':'Включить уведомления')+btn('security','Защита аккаунта')+btn('pinOptions','PIN-код и автоблокировка')+(S.pinSet?btn('lockNow','Заблокировать сейчас'):'')+btn('private','Конфиденциальность')+btn('password','Сменить пароль')+(me().admin?btn('admin','Панель админа'):'')+btn('logout','Выйти','','danger'))}
function style(){document.body.className=(localStorage.theme||'')+' '+(localStorage.accent||'')}
function fileData(file){return new Promise((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok({name:file.name,type:file.type.split(';')[0],data:reader.result.split(',')[1]});reader.onerror=no;reader.readAsDataURL(file)})}
document.addEventListener('submit',async e=>{
 e.preventDefault();if(busy)return;busy=true
 const form=e.target,data=new FormData(form),b=Object.fromEntries(data),a=form.id
 try{
 if(a==='unlock'){
 const d=await api('unlock',b)
 form.reset()
 if(d.expired){sessionStorage.clear();location.replace('/');return}
 if(!d.token){$('#pinError').textContent='Неверный PIN. Осталось попыток: '+d.remaining;form.elements.pin.focus();return}
 sessionStorage.nexus=d.token
 location.replace(sessionStorage.backToAdmin==='yes'?'/admin':'/');return
 }else if(a==='authForm'){
 const auth=await api(mode==='login'?'login':mode==='join'?'activate':'register',{...b,first:mode==='first'})
 token=auth.token
 sessionStorage.nexus=token;history.replaceState(null,'',mode==='first'||location.pathname==='/admin'?'/admin':'/');form.reset();await refresh()
 if(mode==='join')modal('Аккаунт активирован','<p>Твой логин для входа</p><strong>@'+esc(auth.login)+'</strong><p>В следующий раз введи логин без @ и свой пароль. Код больше не нужен.</p>'+btn('profile','Изменить профиль','','primary')+btn('close','Перейти к чатам'))
 }else if(['otpStart','otpFinish','otpOff'].includes(a)){await factorForm(a,b)
 }else if(a==='pinSettings'){
 await api(a,b);lastInput=Date.now();dialog.close();await refresh();toast('Настройки блокировки сохранены')
 }else if(a==='reserve'){
 showCode(await api('reserve',b))
 }else if(a==='send'){
 const text=$('#text').value.trim(),room=R.id
 if(!text&&!draft)return
 const file=draft?await fileData(draft):undefined
 await api(ctx.edit?'edit':'send',{room,text,num:ctx.num,file})
 if(room===R.id){clear();renderKey='';$('#text').focus()}
 await refresh()
 }else if(a==='new'){const d=await api('new',{...b,ids:data.getAll('ids')});dialog.close();await change(d.room)}
 else {await api(a,b);dialog.close();await refresh();toast('Сохранено')}
 }finally{busy=false}
})
function showCode(d){
 modal('Код для @'+d.login,'<p>'+esc(d.name)+' · одноразовый код на 24 часа</p><input readonly id="link" value="'+esc(d.code)+'">'+btn('copy','Скопировать код','','primary')+btn('open','Проверить во второй вкладке')+'<small>Передай код лично. Активировать аккаунт сможет первый, кто его введёт. После закрытия окна можно выпустить новый код. Локальная версия доступна только на этом ПК.</small>'+btn('codes','К списку кодов'))
}
document.addEventListener('click',async e=>{
 const el=e.target.closest('[data-a]');if(!el)return
 e.preventDefault()
 const {a,id}=el.dataset,num=Number(id),m=S?.msgs.find(x=>x.num===num),room=R?.id
 if(a==='join'||a==='login')return gate(false,a==='join')
 if(a==='close')return dialog.close()
 if(a==='back')return main.classList.remove('chat')
 if(a==='room')return change(id)
 if(a==='settings')return settings()
 if(a==='theme'||a==='accent'){localStorage[a]=localStorage[a]?'':a==='theme'?'light':'blue';style();return}
 if(a==='notify'){
 if(!window.Notification)throw Error('Браузер не поддерживает уведомления')
 localStorage.notify=localStorage.notify==='yes'?'no':await Notification.requestPermission()==='granted'?'yes':'no'
 settings();return}
 if(a==='logout'){await api('logout');sessionStorage.clear();location.reload();return}
 if(a==='profile')return modal('Мой профиль','<form id="profile">'+field('name','Имя','text',me().name)+'<label>Аватар · эмодзи<input name="icon" maxlength="8" value="'+esc(me().icon)+'"></label><label>О себе<input name="bio" maxlength="90" value="'+esc(me().bio)+'"></label>'+submit('Сохранить')+'</form>')
 if(a==='password')return modal('Сменить пароль','<form id="password">'+field('old','Текущий пароль','password')+field('pass','Новый пароль · от 15 символов','password')+(S.protected?field('otp','Код приложения или резервный код'):'')+'<p>Остальные сеансы завершатся.</p>'+submit('Сохранить')+'</form>')
 if(a==='admin'||a==='messenger')return switchPage(a==='admin')
 if(a==='open')return void window.open('/#'+$('#link').value,'_blank','noopener,noreferrer')
 if(a==='copy'){await navigator.clipboard.writeText($('#link').value);return toast('Код скопирован')}
 const friends=S.users.filter(u=>u.id!==S.id&&!u.blocked)
 if(a==='new')return modal('Новый чат',friends.length?'<form id="new"><input name="title" placeholder="Название для группового чата"><p>Для личного чата выбери одного друга и оставь название пустым.</p>'+friends.map(u=>'<label class="row"><input type="checkbox" name="ids" value="'+u.id+'">'+avatar(u)+copy(u.name,'@'+u.login)+'</label>').join('')+submit('Открыть чат')+'</form>':'<p>Пока нет других участников.</p>'+(me().admin?btn('admin','Панель админа'):''))
 if(a==='search'){const n=$('#search');n.hidden=!n.hidden;n.value='';n.focus();draw();return}
 if(a==='jump'){$('#search').value='';draw();const n=$('#m'+id);n?.scrollIntoView({block:'center'});n?.animate([{opacity:.2},{opacity:1}],600);return}
 if(a==='cancel')return clear()
 if(a==='attach'){if(ctx.edit)return toast('Сначала закончи редактирование');return $('#upload').click()}
 if(a==='save'){
 const link=document.createElement('a');link.download=m.file.name;link.href=URL.createObjectURL(await api('file',{room,num}));link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);return}
 if(a==='actions')return modal('Сообщение','<div class="row">'+['❤️','👍','😂','🔥','👏'].map(v=>btn('emoji',v,num+':'+v)).join('')+'</div>'+btn('reply','Ответить',num)+btn('pin',R.pin===num?'Открепить':'Закрепить',num)+btn('forward','Переслать',num)+(m.by===S.id?btn('edit','Изменить',num)+btn('delete','Удалить у всех',num,'danger'):''))
 if(a==='forward')return modal('Переслать в чат',S.rooms.map(r=>btn('share',esc(title(r)),num+':'+r.id)).join(''))
 if(a==='share'){
 const [n,dest]=id.split(':'),src=S.msgs.find(x=>x.num==n)
 let file
 if(src.file){const blob=await api('file',{room:src.room,num:src.num});file=await fileData(new File([blob],src.file.name,{type:blob.type}))}
 await api('send',{room:dest,text:src.text,file});dialog.close();toast('Переслано');return refresh()}
 if(a==='reply'||a==='edit'){dialog.close();ctx={num,edit:a==='edit'};if(ctx.edit){draft=null;$('#text').value=m.text}context();$('#text').focus();return}
 if(a==='emoji'){const [n,emoji]=id.split(':');await api('react',{room,num:+n,emoji});dialog.close();return refresh()}
 if(a==='delete'||a==='pin'){if(a==='delete'&&!confirm('Удалить сообщение у всех?'))return;await api(a,{room,num});dialog.close();return refresh()}
 if(a==='record'){
 if(rec?.state==='recording'){rec.stop();return}
 if(ctx.edit)return toast('Сначала закончи редактирование')
 const stream=await navigator.mediaDevices.getUserMedia({audio:true}),chunks=[]
 try{rec=new MediaRecorder(stream)}catch(err){stream.getTracks().forEach(x=>x.stop());throw err}
 const capture=rec
 rec.ondataavailable=e=>chunks.push(e.data)
 rec.onstop=()=>{stream.getTracks().forEach(x=>x.stop());$('#rec').textContent='🎙';let f=new File(chunks,'Голосовое.webm',{type:capture.mimeType});if(f.size<=12582912){draft=f;context()}else toast('Запись больше 12 МБ')}
 rec.start();$('#rec').textContent='⏹';setTimeout(()=>{if(capture.state==='recording')capture.stop()},300000);return}
 if(a==='call')return modal('Позвонить',btn('dial','Аудиозвонок','audio')+btn('dial','Видеозвонок','video'))
 if(a==='dial'){dialog.close();return dial(room,id==='video')}
 if(a==='answer')return dial(active.room,active.video,active.offer)
 if(a==='hang')return hang(true)
 if(a==='mute'||a==='cam'){const tr=a==='mute'?active.stream.getAudioTracks()[0]:active.stream.getVideoTracks()[0];tr.enabled=!tr.enabled;el.textContent=(a==='mute'?'Микрофон':'Камера')+(tr.enabled?' ✓':' ×');return}
 if(a==='screen'){
 const c=active,screen=await navigator.mediaDevices.getDisplayMedia({video:true}),tr=screen.getVideoTracks()[0],sender=c.pc.getSenders().find(x=>x.track?.kind==='video')
 if(c!==active||!sender){tr.stop();return}
 c.screen?.stop();c.screen=tr;await sender.replaceTrack(tr);tr.onended=()=>sender.replaceTrack(c.stream.getVideoTracks()[0]);return}
})
let active
function hang(send){
 const c=active;if(!c)return;active=null
 if(send)api('signal',{room:c.room,data:{id:c.id,end:true}}).catch(()=>{})
 c.pc?.close();c.screen?.stop();c.stream?.getTracks().forEach(t=>t.stop())
 $('#talk').hidden=true;$('#remote').srcObject=$('#local').srcObject=null
}
function showCall(c,buttons){
 $('#who').textContent=(c.video?'Видео · ':'Аудио · ')+title(S.rooms.find(r=>r.id===c.room))
 $('#controls').innerHTML=buttons+btn('hang','Завершить','','danger')
 $('#talk').hidden=false
}
async function dial(room,video,offer){
 if(active&&!offer)throw Error('Уже идёт звонок')
 const c=active=active||{room,video,id:crypto.randomUUID()}
 showCall(c,'')
 try{
 const stream=await navigator.mediaDevices.getUserMedia({audio:true,video})
 if(active!==c){stream.getTracks().forEach(t=>t.stop());return}
 c.stream=stream;$('#local').srcObject=stream
 const pc=c.pc=new RTCPeerConnection({iceServers:[]})
 stream.getTracks().forEach(t=>pc.addTrack(t,stream))
 pc.ontrack=e=>{$('#remote').srcObject=e.streams[0];$('#remote').play().catch(()=>toast('Разреши воспроизведение в браузере'))}
 pc.onconnectionstatechange=()=>{if(active===c&&pc.connectionState==='failed'){hang(true);toast('Не удалось соединиться')}}
 if(offer)await pc.setRemoteDescription(offer)
 await pc.setLocalDescription(offer?await pc.createAnswer():await pc.createOffer())
 if(pc.iceGatheringState!=='complete')await new Promise(ok=>{pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')ok()};setTimeout(ok,3500)})
 if(active!==c)return
 await api('signal',{room,data:{video,id:c.id,sdp:pc.localDescription.toJSON()}})
 showCall(c,btn('mute','Микрофон ✓')+(video?btn('cam','Камера ✓')+btn('screen','Экран'):''))
 setTimeout(()=>{if(active===c&&pc.connectionState!=='connected')hang(true)},40000)
 }catch(e){if(c===active)hang(true);throw e}
}
async function signal({room,data}){
 if(data.end&&active?.id===data.id)return hang(false)
 if(data.sdp?.type==='offer'&&!active){
 const c=active={room,id:data.id,offer:data.sdp,video:data.video}
 showCall(c,btn('answer','Ответить','','primary'))
 setTimeout(()=>{if(active===c&&!c.pc)hang(true)},35000)
 }else if(data.sdp?.type==='answer'&&active?.id===data.id&&active.pc?.signalingState==='have-local-offer')await active.pc.setRemoteDescription(data.sdp)
}
$('#upload').onchange=e=>{let f=e.target.files[0];if(!f)return;if(f.size>12582912||!f.size)return toast('Выбери непустой файл до 12 МБ');draft=f;context()}
$('#text').oninput=e=>{e.target.style.height='auto';e.target.style.height=e.target.scrollHeight+'px';if(Date.now()-lastTyping>1500){lastTyping=Date.now();api('typing',{room:R.id})}}
$('#text').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#send').requestSubmit()}}
$('#search').oninput=$('#filter').oninput=()=>draw()
style()
async function start(){
 if(location.hash){token='';sessionStorage.clear()}
 if(token&&location.search==='?locked'){
  await api('lock')
  $('#auth').innerHTML='<div class="tag">NEXUS / LOCAL</div><h2>Чаты заблокированы</h2><p>Для продолжения введи свой PIN-код.</p><form id="unlock"><input name="pin" type="password" inputmode="numeric" minlength="6" maxlength="12" placeholder="PIN-код" aria-label="PIN-код" autocomplete="off" required><small id="pinError" role="alert"></small>'+submit('Разблокировать')+'</form>'+btn('logout','Войти по паролю','','flat')
  $('#unlock input').focus();return
 }
 if(token)await refresh()
 else{const {first}=await api('init');gate(first,!first&&!!location.hash);if(location.hash)history.replaceState(null,'','/')}
 setInterval(()=>{if(token&&!busy)refresh().catch(()=>toast('Нет связи с локальным сервером'))},1200)
}
start()


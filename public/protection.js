const dateLabel=t=>new Date(t).toLocaleString('ru')
const sessionsHtml=rows=>rows.map(i=>'<div class="person">'+copy('@'+i.login+' · '+i.device,'Вход '+dateLabel(i.start))+(i.current?'<small>Этот сеанс</small>':btn('revoke','Завершить',i.sid,'danger'))+'</div>').join('')
function securityPanel(p){
 return '<div class="person"><strong>Мой аккаунт · '+(S.protected?'второй фактор включён':'второй фактор выключен')+'</strong>'+btn('security','Настроить','','primary')+'</div>'+
 '<div class="person"><strong>Хранилище · AES-256-GCM</strong><p>Ключ защищён профилем Windows. Сервер имеет доступ к данным. Сквозного шифрования нет.</p><small>Второй фактор включили '+p.enabled+' из '+p.total+' пользователей.</small></div>'+
 '<div class="person"><strong>Локальные копии</strong><p>'+(p.backupError?'Не удалось обновить автоматическую копию. Проверь свободное место.':'Три чередующиеся копии по дням активности и отдельная ручная копия. Для восстановления нужен тот же профиль Windows.')+'</p>'+btn('backup','Обновить ручную копию')+'</div>'+
 '<h3>Активные сеансы</h3>'+sessionsHtml(p.sessions)+'<h3>Неудачные попытки входа и активации</h3><p>До 30 последних событий с запуска сервера.</p>'+p.failures.map(i=>'<div class="person">'+esc(i.device)+'<small>'+dateLabel(i.time)+'</small></div>').join('')
}
async function mySecurity(){
 const d=await api('security')
 modal('Защита аккаунта','<strong>'+(d.enabled?'Второй фактор включён':'Второй фактор выключен')+'</strong>'+
 (d.enabled?'<p>Осталось резервных кодов: '+d.left+'</p>'+btn('off','Отключить второй фактор','','danger'):btn('setup','Подключить приложение-аутентификатор','','primary'))+
 (d.short?'<p>Старый пароль короче 15 символов. Рекомендуем заменить.</p>':'')+btn('password','Сменить пароль')+
 btn('pinOptions','PIN-код и автоблокировка')+(d.pinSet?btn('lockNow','Заблокировать сейчас'):'')+
 '<strong>Мои сеансы</strong><p>'+(d.minutes?(d.pinSet?'PIN-код':'Выход')+' через '+d.minutes+' мин. бездействия.':'Автоблокировка выключена.')+' Полный вход через 12 часов.</p>'+sessionsHtml(d.sessions)+btn('others','Завершить другие сеансы')+
 '<strong>Последние события</strong>'+d.history.map(i=>'<small>'+esc(i.label)+' · '+esc(i.device)+' · '+dateLabel(i.time)+'</small>').join(''))
}
async function factorForm(action,data){
 const result=await api(action,data)
 if(action==='otpStart'){
  modal('Подключение второго фактора','<p>Сканируй QR-код в приложении-аутентификаторе. Никому не передавай этот код. Настройка действует 10 минут.</p><canvas id="qr"></canvas><details><summary>Ввести ключ вручную</summary><code>'+esc(result.secret)+'</code></details><form id="otpFinish">'+field('otp','Шесть цифр из приложения')+submit('Подтвердить')+'</form>')
  const qr=qrcode(0,'M')
  qr.addData('otpauth://totp/NEXUS:'+encodeURIComponent(me().login)+'?secret='+result.secret+'&issuer=NEXUS&algorithm=SHA1&digits=6&period=30')
  qr.make()
  const n=qr.getModuleCount(),canvas=$('#qr'),ctx=canvas.getContext('2d')
  canvas.width=canvas.height=(n+8)*6
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='black'
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(qr.isDark(i,j))ctx.fillRect((j+4)*6,(i+4)*6,6,6)
  return
 }
 if(action==='otpFinish'){
  modal('Сохрани резервные коды','<p>Второй фактор включён. Перепиши коды или сохрани в менеджере паролей. Они показаны один раз. Каждый заменяет код приложения при одном входе, пароль всё равно нужен.</p><pre class="keys">'+result.codes.join('\n')+'</pre>'+btn('close','Коды сохранены','','primary'))
 }else {dialog.close();toast('Второй фактор отключён')}
 await refresh()
}
dialog.addEventListener('close',()=>{if(!dialog.open){document.body.append($('#toast'));dialog.replaceChildren()}})
document.addEventListener('click',async e=>{
 const el=e.target.closest('[data-a]');if(!el||!token)return
 const {a,id}=el.dataset
 if(a==='pinOptions')return pinOptions()
 if(a==='lockNow')return lockSession()
 if(a==='private'){
  const {privacy:p}=await api('security')
  const toggle=(key,t)=>'<label class="row"><input type="checkbox" name="'+key+'" '+(p[key]?'checked':'')+'>'+t+'</label>'
  return modal('Конфиденциальность','<form id="privacy">'+toggle('online','Показывать статус в сети')+toggle('reading','Показывать прочтение сообщений')+toggle('typing','Показывать набор текста')+toggle('calls','Принимать звонки')+'<small>Администратор видит активные сеансы. При включении отметок прочтения собеседники увидят и прошлые отметки.</small>'+submit('Сохранить')+'</form>')
 }
 if(a==='security')return mySecurity()
 if(a==='setup')return modal('Двухфакторная защита','<p>Понадобится приложение с одноразовыми кодами TOTP. После подтверждения остальные сеансы завершатся.</p><form id="otpStart">'+field('old','Текущий пароль','password')+submit('Показать QR-код')+'</form>')
 if(a==='off')return modal('Отключение защиты','<form id="otpOff">'+field('old','Пароль','password')+field('otp','Новый код приложения или резервный код')+submit('Отключить')+'</form>')
 if(a==='backup'){await api('backup');return toast('Копия сохранена и проверена')}
 if(['others','revoke'].includes(a)&&confirm('Завершить выбранные сеансы?')){
  await api(a==='others'?'revokeOthers':'revoke',{sid:id})
  if(dialog.open)await mySecurity()
  else await renderAdmin()
 }
})
async function pinOptions(){
 const d=await api('security')
 const opts=[[1,'1 минута'],[5,'5 минут'],[15,'15 минут'],[30,'30 минут'],[60,'1 час'],[360,'6 часов'],[0,'Никогда']].map(([n,t])=>'<option value="'+n+'" '+(d.minutes===n?'selected':'')+'>'+t+'</option>').join('')
 const pinField=(name,text)=>'<label>'+text+'<input autocomplete="new-password" type="password" inputmode="numeric" pattern="[0-9]{6,12}" maxlength="12" name="'+name+'"></label>'
 modal('PIN-код и автоблокировка','<form id="pinSettings"><label>Режим<select name="method"><option value="pin">Блокировка по PIN-коду</option><option value="exit">Выход из аккаунта без PIN</option></select></label><label>После бездействия<select name="minutes">'+opts+'</select></label>'+
 '<div class="stack" id="pinFields">'+(d.pinSet?'<small>Чтобы оставить текущий PIN, не заполняй оба поля.</small>':'')+pinField('pin','Новый PIN · 6–12 цифр')+pinField('repeat','Повтори PIN')+'</div><small id="pinHelp"></small>'+
 field('old','Текущий пароль аккаунта','password')+(d.enabled?field('otp','Код приложения или резервный код'):'')+'<small>Изменения завершат другие сеансы этого аккаунта. Полный вход нужен через 12 часов и после перезапуска сервера.</small>'+submit('Сохранить')+'</form>')
 const f=$('#pinSettings').elements
 f.method.value=d.pinSet?'pin':'exit'
 function adjust(){
  const pin=f.method.value==='pin'
  $('#pinFields').hidden=!pin
  for(const n of [f.pin,f.repeat]){n.disabled=!pin;n.required=pin&&!d.pinSet}
  $('#pinHelp').textContent=(pin?'После пяти ошибок понадобится полный вход. ':d.pinSet?'При сохранении PIN будет удалён. ':'')+(f.minutes.value==='0'?'Без автоматической защиты оставленный открытым чат сможет прочитать любой за этим ПК.':'')
 }
 f.method.onchange=f.minutes.onchange=adjust;adjust()
}
let lastInput=Date.now(),lastPing=0,locking=false
async function lockSession(){
 if(locking||!token||!S)return
 locking=true
 sessionStorage.backToAdmin=location.pathname==='/admin'?'yes':'no'
 const pin=S.pinSet
 document.body.hidden=true
 try{
  if(pin){await api('lock');location.replace('/?locked')}
  else{await api('logout');sessionStorage.clear();location.replace('/')}
 }catch{sessionStorage.clear();location.replace('/')}
}
function expire(){
 if(token&&S?.minutes&&Date.now()-lastInput>=S.minutes*60000){lockSession();return true}
 return locking
}
for(const type of ['pointerdown','keydown','wheel','pointermove','touchstart'])document.addEventListener(type,e=>{
 if(!e.isTrusted||expire())return
 lastInput=Date.now()
 if(token&&S&&lastInput-lastPing>2000){
  lastPing=lastInput;api('activity').catch(()=>{})
 }
},{passive:true})
setInterval(expire,1000)
document.addEventListener('visibilitychange',expire)
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})


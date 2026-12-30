const sections={overview:'Обзор',people:'Участники',codes:'Коды доступа',security:'Безопасность',events:'Журнал действий'}
let page='overview',panelData,previous='',requestId=0
function switchPage(admin,pop=false){
 dialog.close()
 if(!pop)history.pushState(null,'',admin?'/admin':'/')
 document.title=admin?'Nexus · Панель администратора':'Nexus · Для друзей'
 previous=''
 return refresh()
}
window.addEventListener('popstate',()=>{if(token)switchPage(location.pathname==='/admin',true)})
function selectSection(next){
 page=next;previous='';dialog.close()
 return renderAdmin()
}
async function renderAdmin(){
 if(!me().admin||location.pathname!=='/admin')return
 const id=++requestId,d=await api('dashboard')
 if(id!==requestId||location.pathname!=='/admin')return
 const key=page+JSON.stringify(d)+Math.floor(Date.now()/60000)
 if(previous===key)return
 previous=key;panelData=d
 document.title='Nexus · Панель администратора'
 $('#heading').textContent=sections[page]
 $('#sections').innerHTML=Object.entries(sections).map(([k,t])=>btn('section',t,k,k===page?'selected':'')).join('')
 if(page==='people'){
  if(!$('#memberQuery')){
   $('#toolbar').innerHTML='<input id="memberQuery" type="search" placeholder="Поиск по имени или логину" aria-label="Поиск участников">'
   $('#memberQuery').oninput=drawPanel
  }
 }else $('#toolbar').innerHTML=''
 drawPanel()
}
function drawPanel(){
 const {members,pending,events}=panelData
 const blank=t=>'<p class="placeholder">'+t+'</p>'
 const member=u=>'<div class="person">'+avatar(u)+copy(u.name,'@'+u.login)+'<small class="badge">'+(u.admin?'Администратор':u.blocked?'Заблокирован':u.online?'В сети':'Не в сети')+'</small>'+(u.admin?'':btn('block',u.blocked?'Разблокировать':'Заблокировать',u.id,u.blocked?'':'danger'))+'</div>'
 const history=events.map(i=>'<div class="person">'+copy(i.event,'@'+i.login)+'<small>'+new Date(i.time).toLocaleString('ru')+'</small></div>')
 let html=''
 if(page==='overview'){
  const tile=(name,count,to)=>btn('section','<small>'+name+'</small><strong>'+count+'</strong>',to,'metric')
  html='<div class="metrics">'+tile('Всего аккаунтов',members.length,'people')+tile('Сейчас в сети',members.filter(u=>u.online).length,'people')+tile('Ждут активации',pending.length,'codes')+'</div><h3>Основной аккаунт</h3>'+member(members.find(u=>u.admin))+'<h3>Последние действия</h3>'+(history.slice(0,5).join('')||blank('Здесь появятся изменения аккаунтов и кодов доступа.'))
 }
 if(page==='people'){
  const q=$('#memberQuery').value.toLowerCase().trim()
  html=members.filter(u=>(u.name+' @'+u.login).toLowerCase().includes(q)).map(member).join('')||blank('Нет совпадений')
 }
 if(page==='overview'&&!S.protected)html='<div class="person"><strong>Второй фактор не включён</strong>'+btn('setup','Настроить','','primary')+'</div>'+html
 if(page==='security')html=securityPanel(panelData.protection)
 if(page==='events')html=history.join('')||blank('Действий пока нет')
 if(page==='codes')html=pending.map(i=>'<div class="person">'+copy(i.name,'@'+i.login)+'<small>'+(i.until<Date.now()?'Код истёк':'До '+new Date(i.until).toLocaleString('ru'))+'</small>'+btn('renew','Новый код',i.id)+btn('cancelCode','Отменить',i.id,'danger')+'</div>').join('')||blank('Нет аккаунтов, ожидающих активации. Чтобы выдать первый код, создай аккаунт друга.')
 $('#content').innerHTML=html
}
document.addEventListener('click',async e=>{
 const el=e.target.closest('[data-a]')
 if(!el||location.pathname!=='/admin'||!S||!me().admin)return
 const {a,id}=el.dataset
 if(a==='section')return selectSection(id)
 if(a==='codes')return selectSection('codes')
 if(a==='create')return modal('Создать аккаунт','<form id="reserve">'+field('name','Имя друга')+field('login','Логин · латиница, цифры или _')+submit('Создать и получить код')+'</form><small>Код действует 24 часа. Друг сам задаст пароль при активации.</small>')
 if(a==='renew'&&confirm('Старый код перестанет действовать. Выпустить новый?'))return showCode(await api('renew',{id}))
 if(a==='cancelCode'&&confirm('Отменить создание аккаунта и аннулировать код?')){await api('cancelCode',{id});await renderAdmin()}
 if(a==='block'){
  const u=panelData.members.find(x=>x.id===id)
  if(u&&!u.admin&&confirm((u.blocked?'Восстановить доступ для @':'Заблокировать и завершить сеансы @')+u.login+'?')){await api('block',{id});await renderAdmin()}
 }
})

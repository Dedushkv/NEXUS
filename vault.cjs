// Windows-only data protection. Keys never pass through command-line arguments.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {DatabaseSync}=require('node:sqlite'),{execFileSync}=require('node:child_process')
function dpapi(bytes,op){
 const script='Add-Type -AssemblyName System.Security; $ErrorActionPreference="Stop"; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::'+op+'($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))'
 const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 return Buffer.from(execFileSync(ps,['-NoProfile','-NonInteractive','-Command',script],{input:Buffer.from(bytes).toString('base64'),windowsHide:true,timeout:30000,encoding:'utf8'}),'base64')
}
const schema='CREATE TABLE state(id INTEGER PRIMARY KEY,body BLOB);CREATE TABLE files(id TEXT PRIMARY KEY,data BLOB);CREATE TABLE vault(id INTEGER PRIMARY KEY,wrapped BLOB)'
function openVault(dir){
 const file=path.join(dir,'nexus.sqlite'),tmp=file+'.'+crypto.randomUUID()+'.new'
 let db=fs.existsSync(file)?new DatabaseSync(file):null
 const ready=db?.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='vault'").get()
 const wrapped=ready?db.prepare('SELECT wrapped FROM vault WHERE id=1').get().wrapped:dpapi(crypto.randomBytes(32),'Protect')
 const key=dpapi(wrapped,'Unprotect')
 if(key.length!==32)throw Error('Windows profile key unavailable')
 function seal(data,label){
  const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv)
  c.setAAD(Buffer.from(label))
  const body=Buffer.concat([c.update(data),c.final()])
  return Buffer.concat([iv,c.getAuthTag(),body])
 }
 function unpack(data,label){
  const d=crypto.createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
  d.setAAD(Buffer.from(label));d.setAuthTag(data.subarray(12,28))
  return Buffer.concat([d.update(data.subarray(28)),d.final()])
 }
 const decode=conn=>JSON.parse(unpack(conn.prepare('SELECT body FROM state WHERE id=1').get().body,'state').toString())
 function verify(name){
  const copy=new DatabaseSync(name,{readOnly:true})
  try{
   if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||!Buffer.from(copy.prepare('SELECT wrapped FROM vault').get().wrapped).equals(wrapped))throw Error('Copy check failed')
   const state=decode(copy)
   for(const f of copy.prepare('SELECT * FROM files').iterate())unpack(f.data,'file:'+f.id)
   return state
  }finally{copy.close()}
 }
 function backup(conn,slot){
  const folder=path.join(dir,'snapshots')
  fs.mkdirSync(folder,{recursive:true})
  const temp=path.join(folder,crypto.randomUUID()+'.tmp')
  conn.prepare('VACUUM INTO ?').run(temp)
  verify(temp)
  fs.renameSync(temp,path.join(folder,slot+'.sqlite'))
 }
 if(!ready){
  const prior=db?.prepare('SELECT body FROM state WHERE id=1').get()
  if(db&&!prior)throw Error('Missing previous state')
  const state=prior?JSON.parse(prior.body):{users:[],rooms:[],msgs:[],sessions:[],invites:[],seq:0}
  state.sessions=[]
  const next=new DatabaseSync(tmp)
  next.exec(schema+';BEGIN')
  next.prepare('INSERT INTO vault VALUES(1,?)').run(wrapped)
  next.prepare('INSERT INTO state VALUES(1,?)').run(seal(JSON.stringify(state),'state'))
  if(db)for(const f of db.prepare('SELECT * FROM files').iterate()){
   const enc=seal(f.data,'file:'+f.id)
   if(!unpack(enc,'file:'+f.id).equals(f.data))throw Error('Attachment mismatch')
   next.prepare('INSERT INTO files VALUES(?,?)').run(f.id,enc)
  }
  next.exec('COMMIT');next.close()
  if(JSON.stringify(verify(tmp))!==JSON.stringify(state))throw Error('State mismatch')
  if(db){
   const staged=new DatabaseSync(tmp)
   backup(staged,'migration')
   staged.close();db.close()
  }
  fs.renameSync(tmp,file)
  db=new DatabaseSync(file)
 }
 db.exec('PRAGMA secure_delete=ON;PRAGMA temp_store=MEMORY')
 const read=()=>decode(db)
 const write=s=>db.prepare('INSERT OR REPLACE INTO state VALUES(1,?)').run(seal(JSON.stringify(s),'state'))
 let lastDay=-1
 function daily(){
  const day=Math.floor(Date.now()/86400000)
  if(day===lastDay)return
  const slot='day-'+day%3
  const m=fs.statSync(path.join(dir,'snapshots',slot+'.sqlite'),{throwIfNoEntry:false})
  if(!m||Math.floor(m.mtimeMs/86400000)!==day)backup(db,slot)
  lastDay=day
 }
 return {db,read,write,seal,unpack,daily,backup:()=>backup(db,'manual'),verify}
}
module.exports=openVault

import {spawn,execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const env={...process.env,SAZACRM_CONFIG_PATH:resolve('php-backend/tests/config.php'),SAZACRM_TEST_PORT:process.env.SAZACRM_TEST_PORT || '33417'};
const email='admin@example.test',password=randomUUID();
execFileSync('php',['php-backend/bin/admin.php',email],{env,input:password});
const host='127.0.0.1:18397',origin='http://'+host;
const server=spawn('php',['-S',host,'php-backend/public/index.php'],{env});
let logs='';
server.stderr.on('data',data=>logs+=data);
let cookie='',csrf='';
async function api(path,body,status=200,method=body?'POST':'GET'){
 const res=await fetch(origin+'/api/'+path,{method,headers:{origin,cookie,'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)});
 const data=await res.json();
 assert.equal(res.status,status,path+' '+JSON.stringify(data).slice(0,120));
 if(path==='auth/login' && status===200){
 cookie=res.headers.getSetCookie().map(item=>item.split(';')[0]).join('; ');
 csrf=cookie.match(/crm_csrf=(\w+)/)[1];
 }
 return data;
}
try{
 await new Promise(r=>setTimeout(r,550));
 assert.equal(server.exitCode,null);
 await api('health'); await api('workspace',undefined,401);
 await api('auth/login',{email:[],password},400);
 await api('auth/login',{email,password});
 const {user}=await api('workspace');
 const token=csrf;csrf='';await api('leads',{},403);csrf=token;
 await api('users',{email:[],name:'Test',role:'sales_rep',status:'active'},400);
 assert.equal((await api('leads/import',{mode:'import',rows:[null]})).stats.errors,1);
 const trackingCode=randomUUID();
 const {data}=await api('leads',{fullName:'آزمایش',trackingCode,nextActionDate:'1405/09/30',assignedTo:user.id});
 const path='leads/'+data.id;
 assert((await api('leads?limit=50&search='+encodeURIComponent(trackingCode))).data.some(item=>item.id===data.id));
 await api(path,{version:data.updatedAt,city:'تهران'},200,'PUT');
 await api(path,{version:data.updatedAt},409,'PUT');
 const report={requestId:randomUUID(),stageAtTime:'تماس اولیه',callOutcome:'تماس'};
 await api(path+'/followup',report);await api(path+'/followup',report);
 assert.equal((await api(path)).followups.length,1);
 await api(path+'/comments',{body:'یادداشت',reportId:report.requestId});
 assert.equal((await api(path+'/comments')).data.length,1);
 const payload={mode:'import',rows:[{fields:{fullName:'جدید',trackingCode:randomUUID()}}]};
 assert.equal((await api('leads/import',payload)).stats.inserted,1);
 assert.equal((await api('leads/import',payload)).stats.skipped,1);
 payload.rows[0].fields.city='تهران';
 assert.equal((await api('leads/import',{...payload,mode:'sync'})).stats.updated,1);
 for(const route of ['stats','users','activity','uuids','leads/export','leads?search=تهران'])await api(route);
 const templateRequest={requestId:randomUUID(),title:'پیام آزمون',body:'سلام {{name}} از {{company}}',active:true};
 const template=(await api('sms/templates',templateRequest)).data;
 assert.equal((await api('sms/templates',templateRequest)).data.id,template.id);
 await api('sms/templates',{...templateRequest,title:'قالب دیگر'},409);
 assert((await api('sms/templates')).data.some(item=>item.id===template.id));
 await api('sms/templates',{title:'نامعتبر',body:'{{unknown}}',active:true},400);
 await api('sms/templates',{id:template.id,title:'ویرایش قالب',body:'سلام {{name}}',active:false},200,'PATCH');
 assert((await api('sms/templates')).data.some(item=>item.id===template.id && Number(item.active)===0));
 const validCsrf=csrf;csrf='';await api('sms/templates',{title:'بدون مجوز',body:'متن',active:true},403);csrf=validCsrf;
 await api(path,{},200,'DELETE');await api('leads/batch',{action:'restore',ids:[data.id]});
 const rep={email:randomUUID()+'@example.test',name:'کارشناس',role:'sales_rep',status:'active',password:randomUUID()};
 await api('users',rep);await api('auth/logout',{});await api('workspace',undefined,401);
 await api('auth/login',rep);await api(path,undefined,404);await api('leads/export',undefined,403);
 assert(!(await api('leads?limit=50&search='+encodeURIComponent(trackingCode))).data.some(item=>item.id===data.id));
 assert(!(await api('sms/templates')).data.some(item=>item.id===template.id));
 await api('sms/templates',{title:'غیرمجاز',body:'متن',active:true},403);
 await api(path,{city:'Test'},404,'PUT');
 await api('leads/import',{mode:'import',rows:[{fields:{fullName:'Test'}}]},403);
 console.log('API checks passed');
}catch(e){console.error(logs.slice(-600));throw e}finally{server.kill()}

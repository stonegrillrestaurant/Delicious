import {createClient} from "npm:@supabase/supabase-js@2.49.4";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
function check(r:any){if(r.error)throw new Error(r.error.message);return r.data;}
const day=()=>new Date(Date.now()+7*3600000).toISOString().slice(0,10);
Deno.serve(async req=>{
if(req.method==="OPTIONS")return new Response(null,{headers});
if(req.method!=="POST")return reply({error:"Method not allowed"},405);
try{
const token=req.headers.get("Authorization")?.replace(/^Bearer /i,"");if(!token)return reply({error:"Sign in required"},401);
const auth=await db.auth.getUser(token);if(auth.error||!auth.data.user)return reply({error:"Invalid session"},401);
const uid=auth.data.user.id;
let staff=check(await db.from("cs_attendance_staff").select("*").eq("user_id",uid).maybeSingle());
if(!staff && auth.data.user.email_confirmed_at && auth.data.user.email?.toLowerCase()==="ninoxx@gmail.com" && !auth.data.user.is_anonymous){
const existing=check(await db.from("cs_attendance_staff").select("user_id").eq("role","admin").limit(1));
if(existing.length===0){
const created=await db.from("cs_attendance_staff").insert({user_id:uid,display_name:"Courtside Administrator",role:"admin",active:true}).select().single();
if(created.error){staff=check(await db.from("cs_attendance_staff").select("*").eq("user_id",uid).maybeSingle());if(!staff)throw new Error("Administrator enrollment failed");}else staff=created.data;
}}
if(!staff||!staff.active||!auth.data.user.email_confirmed_at||auth.data.user.is_anonymous)return reply({error:"Verified, enrolled account required. Contact administrator."},403);
const admin=staff.role==="admin";
const b=await req.json();
const today=day();
if(b.op==="state"){
const settings=check(await db.from("cs_attendance_settings").select("*").single());
const sessions=check(await db.from("cs_attendance_sessions").select("*").eq("user_id",uid).eq("work_day",today).order("clock_in"));
return reply({staff,settings,sessions,today});
}
if(b.op==="punch"){
if(typeof b.photo!=="string"||b.photo.length>1400000||!/^\/9j\//.test(b.photo))return reply({error:"JPEG selfie required"},400);
const bytes=Uint8Array.from(atob(b.photo),c=>c.charCodeAt(0));
const path=uid+"/"+crypto.randomUUID()+".jpg";
check(await db.storage.from("cs-attendance-selfies").upload(path,bytes,{contentType:"image/jpeg",upsert:false}));
const result=await db.rpc("cs_attendance_punch",{p_user:uid,p_expected:b.expected,p_lat:b.lat,p_lon:b.lon,p_accuracy:b.accuracy,p_photo:path});
if(result.error){await db.storage.from("cs-attendance-selfies").remove([path]);throw new Error(result.error.message);}
return reply({session:result.data});
}
if(!admin)return reply({error:"Admin required"},403);
if(b.op==="enroll"){
const email=typeof b.email==="string"?b.email.trim().toLowerCase():"";
const name=typeof b.name==="string"?b.name.trim():"";
if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||name.length<2||name.length>120||!["staff","admin"].includes(b.role))return reply({error:"Enter a valid name, email and role"},400);
let target=null;
for(let page=1;page<=100;page++){
 const result=check(await db.auth.admin.listUsers({page,perPage:100}));
 target=result.users.find((u:any)=>u.email?.toLowerCase()===email);
 if(target||result.users.length<100)break;
 if(page===100)throw Error("Account directory too large; contact support");
}
if(!target){
 const created=check(await db.auth.admin.createUser({email,email_confirm:false}));
 target=created.user;
}
if(!target||target.is_anonymous)throw Error("Unable to enroll account");
const existing=check(await db.from("cs_attendance_staff").select("user_id").eq("user_id",target.id).maybeSingle());
if(existing)return reply({error:"This employee is already enrolled"},409);
check(await db.from("cs_attendance_staff").insert({user_id:target.id,display_name:name,role:b.role,active:true}));
return reply({ok:true,email,name,role:b.role});
}
if(b.op==="employees"){
 const rows=check(await db.from("cs_attendance_staff").select("user_id,display_name,role,active").order("display_name"));
 const employees=await Promise.all(rows.map(async(row:any)=>{
  const u=await db.auth.admin.getUserById(row.user_id);
  return {...row,email:u.data?.user?.email??"",verified:!!u.data?.user?.email_confirmed_at};
 }));
 return reply({employees});
}

if(b.op==="report"){
if(!/^\d{4}-\d{2}-\d{2}$/.test(b.day))return reply({error:"Invalid date"},400);
const rows=check(await db.from("cs_attendance_sessions").select("*").eq("work_day",b.day).order("clock_in"));
const employees=check(await db.from("cs_attendance_staff").select("user_id,display_name,role,active"));
return reply({rows,employees});
}
if(b.op==="settings"){
if(![30,50,80].includes(b.radius)||![30,60,90,180,365].includes(b.retention)||!Number.isFinite(b.lat)||!Number.isFinite(b.lon)||Math.abs(b.lat)>90||Math.abs(b.lon)>180)return reply({error:"Invalid settings"},400);
check(await db.from("cs_attendance_settings").update({latitude:b.lat,longitude:b.lon,radius_m:b.radius,retention_days:b.retention}).eq("id",true));return reply({ok:true});
}
if(b.op==="resolve")return reply({session:check(await db.rpc("cs_attendance_resolve",{p_actor:uid,p_session:b.id,p_end:b.end,p_reason:b.reason}))});
if(b.op==="photo"){
const row=check(await db.from("cs_attendance_sessions").select("in_photo,out_photo").eq("id",b.id).single());const path=b.side==="in"?row.in_photo:row.out_photo;if(!path)return reply({error:"No photo"},404);
return reply({url:check(await db.storage.from("cs-attendance-selfies").createSignedUrl(path,60)).signedUrl});
}
return reply({error:"Unknown operation"},400);
}catch(e){return reply({error:e instanceof Error?e.message:"Request failed"},400);}
});
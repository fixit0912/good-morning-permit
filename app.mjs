import express from "express";
import { serve } from "inngest/express";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { client,createWorkflows } from "./workflow.mjs";
import { styles } from "./policy.mjs";
const dev = process.env.INNGEST_DEV === "1";
if(!dev && (!process.env.INNGEST_SIGNING_KEY || !process.env.INNGEST_EVENT_KEY)) {
  throw new Error("Cloud mode requires signing and event keys. For local development use npm run dev.");
}
const sql=new DatabaseSync(process.env.PERMIT_DB || "permit.sqlite");
sql.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000;
CREATE TABLE IF NOT EXISTS permits (id TEXT PRIMARY KEY, created INTEGER, state TEXT, decision INTEGER, greeting TEXT, score INTEGER, variant TEXT);
CREATE TABLE IF NOT EXISTS audit(id TEXT, label TEXT, detail TEXT, recorded INTEGER, PRIMARY KEY(id,label));`);
const find=sql.prepare("SELECT * FROM permits WHERE id=?");
const audit=sql.prepare("INSERT INTO audit VALUES (?,?,?,?) ON CONFLICT DO NOTHING");
const db={
  log:(id,label,detail)=>{audit.run(id,label,detail,Date.now());return true;},
  exists:id=>Boolean(find.get(id)),
  stateValue:id=>find.get(id)?.state,
  state:(id,state)=>sql.prepare("UPDATE permits SET state=? WHERE id=? AND state NOT IN ('canceled','issued')").run(state,id).changes>0,
  decision:id=>{const v=find.get(id)?.decision;return v===null || v===undefined?null:v===1;},
  issue:(id,greeting,score,variant)=>sql.prepare("UPDATE permits SET state='issued',greeting=?,score=?,variant=? WHERE id=? AND state='cooling'").run(greeting,Number(score),variant,id).changes>0 || find.get(id)?.state==="issued"
};
const app=express();app.disable("x-powered-by");
// Signed workflow callbacks carry execution metadata in addition to the event.
app.use("/api/inngest",express.json({limit:"4mb"}),serve({client,functions:createWorkflows(db)}));
app.use(express.json({limit:"2kb"}));
app.use((req,res,next)=>{
  res.set({"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"});
  if(req.path.startsWith("/api/"))res.set("Cache-Control","no-store");
  if(req.method==="POST" && !req.is("application/json")) return res.status(415).json({error:"JSON required"});
  next();
});
app.use(express.static(fileURLToPath(new URL("./public",import.meta.url))));
app.get("/api/health",(req,res)=>res.json({status:"ok",mode:dev?"local":"cloud"}));
app.post("/api/permit",async(req,res)=>{
  const style=req.body?.style;
  if(!styles.includes(style))return res.status(400).json({error:"Unknown greeting style"});
  const id=randomUUID(), now=Date.now();
  const insert=sql.prepare("INSERT INTO permits (id,created,state) SELECT ?,?,'queued' WHERE (SELECT count(*) FROM permits WHERE created>=?)<60");
  if(!insert.run(id,now,now-86400000).changes)return res.status(429).json({error:"Demo limit reached; no billable spillover"});
  try {
    await client.send([
      ...Array.from({length:3},(_,i)=>({name:"morning/preview.changed",data:{id,style,i}})),
      {id:id+":request",name:"morning/requested",data:{id,style}}
    ]);
    res.status(202).json({id});
  } catch {db.state(id,"offline");res.status(503).json({error:"Workflow engine unavailable"});}
});
app.get("/api/permit/:id",(req,res)=>{
  const permit=find.get(req.params.id);
  if(!permit)return res.status(404).json({error:"Permit not found"});
  const {state,greeting,score,variant}=permit;
  res.json({state,greeting,score,variant,events:sql.prepare("SELECT label,detail FROM audit WHERE id=? ORDER BY recorded,label").all(permit.id)});
});
app.post("/api/permit/:id/action",async(req,res)=>{
  const id=req.params.id, action=req.body?.action;
  const permit=find.get(id);
  if(!permit)return res.status(404).json({error:"Permit not found"});
  if(action==="cancel" && ["queued","waiting","cooling"].includes(permit.state)){
    const changed=sql.prepare("UPDATE permits SET state='canceled' WHERE id=? AND state IN ('queued','waiting','cooling')").run(id).changes;
    if(!changed)return res.status(409).json({error:"State changed"});
    try {await client.send({id:id+":cancel",name:"morning/canceled",data:{id}});}catch {db.log(id,"cancel","withdrawn locally; engine could not be notified");}
    return res.json({ok:true});
  }
  if(["approve","reject"].includes(action) && permit.state==="waiting"){
    const allow=action==="approve";
    const changed=sql.prepare("UPDATE permits SET decision=? WHERE id=? AND state='waiting' AND decision IS NULL").run(Number(allow),id).changes;
    if(!changed)return res.status(409).json({error:"Decision already recorded"});
    db.log(id,"decision",allow?"approved":"rejected");
    try {await client.send({id:id+":decision",name:"morning/reviewed",data:{id,allow}});}catch {db.log(id,"signal","decision saved; engine will read it");}
    return res.json({ok:true});
  }
  return res.status(409).json({error:"Action unavailable"});
});
app.use((error,req,res,next)=>{if(res.headersSent)return next(error);const status=error.status===400||error.status===413?error.status:500;res.status(status).json({error:"Request could not be processed"});});
app.listen(Number(process.env.PORT||3000),process.env.HOST || (dev?"127.0.0.1":"0.0.0.0"),()=>console.log("Good Morning Permit ready"));


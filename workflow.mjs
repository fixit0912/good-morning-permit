import { Inngest, NonRetriableError, experiment, invoke } from "inngest";
import { compose, passes, styles } from "./policy.mjs";
export const client = new Inngest({id:"good-morning-permit"});
export const createWorkflows = (db) => {
  const preview = client.createFunction({id:"preview", triggers:{event:"morning/preview.changed"}, debounce:{period:"2s",key:"event.data.id"}}, async ({event,step}) => {
    await step.run("keep-only-last-preview",()=>db.log(event.data.id,"preview coalesced",event.data.style));
  });
  const inspection = client.createFunction({id:"inspect", triggers:[invoke()]}, async ({event,step}) => {
    const ok = event.data.desk !== "snooze";
    await step.run("record-inspection",()=>db.log(event.data.id,"desk: "+event.data.desk,ok?"passed":"rejected"));
    return {ok};
  });
  // Use integer literals in CEL; JSON numbers read directly from event data can be doubles.
  const printQueue = client.createFunction({id:"print-queue",triggers:{event:"morning/print.requested"},throttle:{limit:6,period:"1m"},priority:{run:"event.data.queueClass == 'ceremonial' ? 180 : 0"}}, async ({event,step}) => {
    const priority=event.data.queueClass==="ceremonial"?180:0;
    await step.run("spool",()=>db.log(event.data.id,"print queue","priority "+priority));
  });
  const audits = client.createFunction({id:"archive-audits",triggers:{event:"morning/audit.requested"},batchEvents:{maxSize:3,timeout:"5s",key:"event.data.id"}},async ({events,step}) => {
    const id=events[0].data.id;
    await step.run("write-one-audit-batch",()=>db.log(id,"audit batch",String(events.length)+" records in one write"));
  });
  const permit = client.createFunction({id:"issue-permit",triggers:{event:"morning/requested"},concurrency:{limit:1,key:"event.data.id"},cancelOn:[{event:"morning/canceled",match:"data.id"}],onFailure:async({event,step})=>{const id=event.data.event?.data?.id;if(id)await step.run("mark-offline",()=>db.state(id,"offline"));}},async ({event,step,group})=>{
    const {id,style}=event.data;
    if(!styles.includes(style) || !db.exists(id))throw new NonRetriableError("Unknown request or style");
    if(await step.run("intake",()=>db.stateValue(id)==="canceled"))return {issued:false};
    await step.run("intake-log",()=>db.log(id,"intake","request accepted"));
    const desks=await Promise.all(["clock","sun","manners"].map((desk,i)=>step.invoke("inspection-"+desk,{function:inspection,data:{id,desk,priority:i===0?180:0},timeout:"35s"})));
    if(desks.some(x=>!x.ok)) { await step.run("reject",()=>db.state(id,"rejected"));return; }
    await step.run("ask-human",()=>db.state(id,"waiting"));
    let decision = null;
    for (let attempt=0; attempt<3 && decision===null; attempt++) {
      const signal=await step.waitForEvent("wait-for-human-"+attempt,{event:"morning/reviewed",match:"data.id",timeout:"15s"});
      decision=signal?.data.allow ?? await step.run("read-decision-"+attempt,()=>db.decision(id));
    }
    if(decision!==true) {await step.run("no-permit",()=>db.state(id,decision===false?"rejected":"expired"));return;}
    await step.run("start-cooling",()=>db.state(id,"cooling"));
    await step.sleep("cooling-period","6s");
    const {result,variant,experimentRef}=await group.experiment("greeting-style",{
      variants:{direct:()=>step.run("direct-template",()=>compose("direct",style)),bureaucratic:()=>step.run("committee-template",()=>compose("bureaucratic",style))},
      select:experiment.bucket(id,{weights:{direct:50,bureaucratic:50}})
    });
    const score=passes(result);
    const issued=await step.run("issue-once",()=>db.issue(id,result,score,variant));
    if(issued) await step.sendEvent("spool-print",{id:id+":print",name:"morning/print.requested",data:{id,queueClass:style==="ceremony"?"ceremonial":"ordinary"}});
    if(issued) await step.sendEvent("audits",["clock","sun","manners"].map(desk=>({id:id+":"+desk,name:"morning/audit.requested",data:{id,desk}})));
    if(process.env.INNGEST_DEV !== "1" && process.env.INNGEST_SIGNING_KEY && issued) await inngestScore({name:"instant-and-short",value:score,experiment:experimentRef});
    return {issued,variant,score};
  });
  async function inngestScore(input){return client.score.experiment(input);}
  return [preview,inspection,printQueue,audits,permit];
};


const by=id=>document.getElementById(id);
const form=by("issue"),submit=form.querySelector("button"),state=by("state"),events=by("events"),greeting=by("greeting");
const actions=[...document.querySelectorAll("[data-action]")];
let id=null,timer=null,pending=false,issuedPolls=0;
const terminal=new Set(["issued","rejected","expired","canceled","offline"]);
const api=async (path,body)=>{
  const r=await fetch(path,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:undefined);
  const data=await r.json();
  if(!r.ok)throw Error(data.error||r.status);
  return data;
};
function message(s){state.textContent=s;}
function refresh(current) {
  clearTimeout(timer);
  if(!id||id!==current)return;
  api("/api/permit/"+current).then(data=>{
    if(id!==current)return;
    message(data.state);
    greeting.textContent=data.greeting ? data.greeting+" · "+data.variant+" · eval "+(data.score?"PASS":"FAIL") : "";
    events.replaceChildren(...data.events.map(x=>Object.assign(document.createElement("li"),{textContent:x.label+" · "+x.detail})));
    for(const btn of actions){
      const action=btn.dataset.action;
      btn.hidden=action==="cancel"?!["queued","waiting","cooling"].includes(data.state):data.state!=="waiting";
    }
    if(!terminal.has(data.state) || data.state==="issued" && issuedPolls++<8 && !data.events.some(x=>x.label==="audit batch"))timer=setTimeout(()=>refresh(current),1400);
    submit.disabled=!terminal.has(data.state);
  }).catch(e=>{message(e.message);submit.disabled=false;});
}
form.addEventListener("submit",async e=>{
  e.preventDefault(); if(submit.disabled)return;submit.disabled=true;
  id=null; issuedPolls=0; clearTimeout(timer); greeting.textContent="";events.replaceChildren();
  for(const btn of actions)btn.hidden=true;
  try {({id}=await api("/api/permit",{style:by("style").value}));refresh(id);}
  catch(error){message(error.message);submit.disabled=false;}
});
for(const bt of actions)bt.addEventListener("click",async()=>{
  if(!id||pending)return;pending=true;
  const current=id;
  try {await api("/api/permit/"+current+"/action",{action:bt.dataset.action});refresh(current);}
  catch(e){message(e.message);}finally{pending=false;}
});

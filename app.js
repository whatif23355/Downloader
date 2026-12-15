const $ = (id) => document.getElementById(id);
const input = $("urlInput"), inspectBtn = $("inspectBtn"), statusBox = $("status"), result = $("result");
let inspectedUrl = "";
$("year").textContent = new Date().getFullYear();
$("clearBtn").addEventListener("click", () => { input.value=""; input.focus(); statusBox.hidden=true; result.hidden=true; });
function showStatus(message, error=false) { statusBox.textContent=message; statusBox.className="status"+(error?" error":""); statusBox.hidden=false; }
inspectBtn.addEventListener("click", inspect);
input.addEventListener("keydown", e => { if(e.key==="Enter") inspect(); });
async function inspect() {
  const url=input.value.trim();
  if(!url) return showStatus("Paste a video or media link first.",true);
  inspectBtn.disabled=true; inspectBtn.querySelector("span:first-child").textContent="Checking…";
  result.hidden=true; statusBox.hidden=true;
  try {
    const r=await fetch("/api/inspect",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url})});
    const data=await r.json(); if(!r.ok||!data.ok) throw new Error(data.error||"Could not inspect this link.");
    const d=data.result; inspectedUrl=d.url;
    $("platformTag").textContent=d.platform;
    $("mediaTitle").textContent=d.title;
    $("mediaAuthor").textContent=d.author?`By ${d.author}`:"";
    $("resultMessage").textContent=d.message;
    $("openLink").href=d.url;
    const thumb=$("thumb"); if(d.thumbnail){thumb.src=d.thumbnail;thumb.hidden=false;}else{thumb.hidden=true;thumb.removeAttribute("src");}
    $("downloadBtn").hidden=true;
    // A direct file URL is only offered after a server-side content-type check by the download route.
    if(/\\.(mp4|webm|mov|m4v|mp3|m4a|wav|ogg)(\\?|$)/i.test(new URL(d.url).pathname+new URL(d.url).search) && d.platformId==="other") $("downloadBtn").hidden=false;
    result.hidden=false; showStatus("Link inspected successfully.");
  } catch(e) { showStatus(e.message,true); }
  finally { inspectBtn.disabled=false; inspectBtn.querySelector("span:first-child").textContent="Inspect link"; }
}
$("downloadBtn").addEventListener("click", async()=>{
  if(!inspectedUrl) return;
  const b=$("downloadBtn"); b.disabled=true;b.textContent="Preparing download…";
  try{
    const r=await fetch("/api/download",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:inspectedUrl})});
    const ct=r.headers.get("content-type")||"";
    if(!r.ok||ct.includes("application/json")){const d=await r.json();throw new Error(d.error||"Download failed.");}
    const blob=await r.blob(), objectUrl=URL.createObjectURL(blob), a=document.createElement("a");
    a.href=objectUrl;a.download="oko-source-media";document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(objectUrl);
    showStatus("Download started. Only save media you own or are authorized to download.");
  }catch(e){showStatus(e.message,true);}
  finally{b.disabled=false;b.textContent="↓ Download direct media file";}
});

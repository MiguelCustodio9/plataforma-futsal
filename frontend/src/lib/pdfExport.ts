import { supabase } from "./supabase";

export type PdfPerson = { name: string; subtitle?: string; number?: string; age?: string; photoUrl?: string; photoPath?: string; leftClub?: boolean };
export type PdfSection = { title: string; rows?: [string, string][]; paragraphs?: string[]; table?: { headers: string[]; rows: (string | number)[][]; logoUrls?: (string | null)[]; groupHeaders?: { rowIndex: number; label: string }[] }; people?: PdfPerson[] };
type PdfExternalLink = { label: string; url: string };

const blobDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Não foi possível ler a imagem do emblema."));
  reader.onerror = () => reject(reader.error ?? new Error("Não foi possível ler a imagem do emblema."));
  reader.readAsDataURL(blob);
});

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[character] ?? character);

export async function openClubPdf(title: string, subtitle: string, sections: PdfSection[], fileName: string) {
  let brandMark = '<span class="crest">N</span>';
  try {
    const { data: platformSettings, error } = await supabase
      .from("platform_settings")
      .select("club_emblem_path")
      .eq("singleton", true)
      .maybeSingle();
    const emblemPath = !error ? platformSettings?.club_emblem_path : null;
    if (!error && emblemPath) {
      const { data: emblemUrl } = supabase.storage.from("platform-branding").getPublicUrl(emblemPath);
      if (emblemUrl.publicUrl) brandMark = `<img class="crest-image" src="${escapeHtml(emblemUrl.publicUrl)}" alt="Emblema do Núcleo">`;
    }
  } catch { /* O relatório mantém o monograma se o emblema não estiver disponível. */ }
  const body = sections.map((section, index) => {
    const rows = section.rows?.length
      ? `<div class="facts">${section.rows.map(([label, value]) => `<div class="fact"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value || "—")}</strong></div>`).join("")}</div>`
      : "";
    const paragraphs = section.paragraphs?.map(value => `<p>${escapeHtml(value)}</p>`).join("") ?? "";
    const table = section.table
      ? `<table><thead><tr>${section.table.headers.map(value => `<th>${escapeHtml(value)}</th>`).join("")}</tr></thead><tbody>${section.table.rows.map(row => `<tr>${row.map(value => `<td>${escapeHtml(String(value ?? "—"))}</td>`).join("")}</tr>`).join("")}</tbody></table>`
      : "";
    const people = section.people?.length ? `<div class="people-grid">${section.people.map(person => `<article class="person-card">${person.photoUrl ? `<img src="${escapeHtml(person.photoUrl)}" alt="">` : `<span class="person-placeholder">SCP</span>`}<div><strong>${escapeHtml(person.name)}</strong><small>${escapeHtml([person.subtitle, person.age].filter(Boolean).join(" · "))}</small></div></article>`).join("")}</div>` : "";
    return `<section class="report-section"><div class="section-kicker">SECÇÃO ${String(index + 1).padStart(2, "0")}</div><h2>${escapeHtml(section.title)}</h2>${rows}${paragraphs}${table}${people}</section>`;
  }).join("");
  const reportHtml = `<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>${escapeHtml(fileName)}</title><style>
    @page{size:A4;margin:17mm 16mm 18mm}
    *{box-sizing:border-box}body{margin:0;color:#14251c;font:10pt/1.55 Arial,sans-serif;background:#fff}
    .cover{min-height:245mm;display:flex;flex-direction:column;justify-content:space-between;padding:18mm 15mm;background:linear-gradient(145deg,#071d13,#0d3b27 66%,#12613a);color:#fff;page-break-after:always;position:relative;overflow:hidden}
    .brand{display:flex;align-items:center;gap:12px;font-size:10pt;font-weight:700;letter-spacing:2px}.crest{width:42px;height:42px;border:1px solid #b7dfc5;border-radius:12px;display:grid;place-items:center;font-size:17pt;color:#fff}.crest-image{width:54px;height:54px;object-fit:contain;background:transparent}
    .cover-label{font-size:9pt;letter-spacing:3px;color:#b8dfc7;font-weight:700}.cover h1{font-size:34pt;line-height:1.08;letter-spacing:-1.3px;max-width:145mm;margin:10mm 0 5mm}.cover p{font-size:12pt;color:#d4eadb;max-width:125mm}.cover-foot{display:flex;justify-content:space-between;border-top:1px solid #ffffff44;padding-top:7mm;color:#c5e0ce;font-size:8pt;letter-spacing:1.2px}
    .report-top{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #087443;padding-bottom:7mm;margin-bottom:12mm}.report-top strong{font-size:9pt;letter-spacing:1.5px;color:#0b5633}.report-top span{font-size:8pt;color:#718278}
    .report-section{margin:0 0 12mm;break-inside:avoid}.section-kicker{font-size:7pt;letter-spacing:2px;color:#14804d;font-weight:700}.report-section h2{font-size:17pt;line-height:1.2;margin:2mm 0 5mm;color:#0b2b1c;letter-spacing:-.4px}.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3mm}.fact{padding:4mm 4.5mm;border:1px solid #dce8df;border-radius:3mm;background:#f7faf8;min-height:17mm}.fact span{display:block;color:#718278;font-size:7.5pt;margin-bottom:1mm}.fact strong{font-size:9.5pt;color:#173c29;overflow-wrap:anywhere}
    p{margin:2mm 0;color:#42564a}.people-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4mm}.person-card{display:flex;align-items:center;gap:4mm;padding:3mm;border:1px solid #dce8df;border-radius:3mm;background:#f7faf8;break-inside:avoid}.person-card img,.person-placeholder{width:20mm;height:20mm;border-radius:50%;object-fit:cover;flex:none}.person-placeholder{display:grid;place-items:center;background:#0b3b26;color:#fff;font-weight:800}.person-card strong,.person-card small{display:block}.person-card small{color:#718278;margin-top:1mm}table{width:100%;border-collapse:collapse;font-size:8.5pt;margin-top:3mm}th{background:#0b3b26;color:#fff;text-align:left;font-size:7.5pt;letter-spacing:.4px}th,td{padding:3mm 2.5mm;border-bottom:1px solid #dce8df;vertical-align:top}tbody tr:nth-child(even){background:#f5f8f6}
    .report-footer{position:fixed;bottom:-10mm;left:0;right:0;border-top:1px solid #dce8df;padding-top:3mm;display:flex;justify-content:space-between;color:#809087;font-size:7pt}
    @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}.cover{min-height:260mm}}
  </style></head><body><div class="cover"><div class="brand">${brandMark}<span>NÚCLEO SPORTING CP CASTELO BRANCO<br><small style="font-weight:400;letter-spacing:1px">SOMOS NÚCLEO · DESDE 1992</small></span></div><div><div class="cover-label">DOCUMENTO OFICIAL · PLATAFORMA DESPORTIVA</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(subtitle)}</p></div><div class="cover-foot"><span>NÚCLEO SPORTING CP CB</span><span>${new Date().toLocaleDateString("pt-PT")}</span></div></div><main><div class="report-top"><strong>NÚCLEO SPORTING CP CASTELO BRANCO</strong><span>${escapeHtml(title.toLocaleUpperCase("pt-PT"))}</span></div>${body}</main><div class="report-footer"><span>SOMOS NÚCLEO · DESDE 1992</span><span>Documento gerado pela plataforma · ${new Date().toLocaleDateString("pt-PT")}</span></div></body></html>`;
  const reportBlob = new Blob([reportHtml], { type: "text/html;charset=utf-8" });
  const reportUrl = URL.createObjectURL(reportBlob);
  const downloadLink = document.createElement("a");
  downloadLink.href = reportUrl;
  downloadLink.download = (fileName.replace(/\.pdf$/i, "").replace(/[^a-z0-9_-]+/gi, "-") || "relatorio") + ".html";
  document.body.appendChild(downloadLink);
  downloadLink.click();
  downloadLink.remove();
  window.setTimeout(() => URL.revokeObjectURL(reportUrl), 1000);
}



export type ConvocationPdfInput = {
  title?: string;
  season: string;
  competition: string;
  stageLabel?: string;
  captainName?: string;
  viceCaptainName?: string;
  advancedGoalkeeperName?: string;
  homeName: string;
  awayName: string;
  matchDate: string;
  matchTime: string;
  matchVenue: string;
  meetingVenue: string;
  meetingTime: string;
  vanVenue: string;
  vanTime: string;
  homeLogoUrl?: string;
  awayLogoUrl?: string;
  players: { number: string; name: string; status: "called_up" | "not_called" | "injured" | "suspended" }[];
  staff: { name: string; role: string }[];
};

export async function downloadConvocationPdf(data: ConvocationPdfInput, fileName: string) {
  const width=1240,height=1754,renderScale=2;
  const canvas=document.createElement("canvas");
  canvas.width=width*renderScale;canvas.height=height*renderScale;
  const ctx=canvas.getContext("2d");
  if(!ctx) throw new Error("Não foi possível preparar o PDF da convocatória.");
  ctx.scale(renderScale,renderScale);
  const green="#087443",dark="#087443",line="#9aa69e",ink="#183327";
  const text=(value:string,x:number,y:number,size=18,bold=false,color=ink,align:CanvasTextAlign="left")=>{
    ctx.font=(bold?"700 ":"400 ")+size+"px Arial,sans-serif";ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline="middle";ctx.fillText(value,x,y);
  };
  const wrapCanvasText=(value:string,maxWidth:number,size:number,bold=false)=>{ctx.font=(bold?"700 ":"400 ")+size+"px Arial,sans-serif";const words=value.replace(/\\s+/g," ").trim().split(" ");const lines:string[]=[];let current="";for(const word of words){const candidate=current?current+" "+word:word;if(current&&ctx.measureText(candidate).width>maxWidth){lines.push(current);current=word;}else current=candidate;}if(current)lines.push(current);return lines.length?lines:["—"];};
  const rect=(x:number,y:number,w:number,h:number,fill:string,stroke?:string,r=0)=>{
    ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.stroke();}
  };
  const lineAt=(x1:number,y1:number,x2:number,y2:number,color=line,thickness=1)=>{
    ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.strokeStyle=color;ctx.lineWidth=thickness;ctx.stroke();
  };
  const loadImage=async(url?:string):Promise<HTMLImageElement|null>=>{
    if(!url)return null;
    try{const response=await fetch(url);if(!response.ok)return null;const image=new Image();image.src=await blobDataUrl(await response.blob());await new Promise<void>((resolve,reject)=>{if(image.complete&&image.naturalWidth)resolve();else{image.onload=()=>resolve();image.onerror=()=>reject(new Error("Logo indisponível"));}});return image;}catch{return null;}
  };
  const [homeLogo,awayLogo]=await Promise.all([loadImage(data.homeLogoUrl),loadImage(data.awayLogoUrl)]);
  ctx.fillStyle="#ffffff";ctx.fillRect(0,0,width,height);
  if(homeLogo){const scale=Math.min(170/homeLogo.naturalWidth,170/homeLogo.naturalHeight);ctx.drawImage(homeLogo,45+(170-homeLogo.naturalWidth*scale)/2,26+(170-homeLogo.naturalHeight*scale)/2,homeLogo.naturalWidth*scale,homeLogo.naturalHeight*scale);}
  if(awayLogo){const scale=Math.min(170/awayLogo.naturalWidth,170/awayLogo.naturalHeight);ctx.drawImage(awayLogo,width-215+(170-awayLogo.naturalWidth*scale)/2,26+(170-awayLogo.naturalHeight*scale)/2,awayLogo.naturalWidth*scale,awayLogo.naturalHeight*scale);}
  text(data.title??"CONVOCATÓRIA",width/2,58,38,true,dark,"center");
  text("ÉPOCA "+data.season,width/2,103,23,true,green,"center");
  text(data.competition,width/2,137,17,true,ink,"center");
  text(data.stageLabel||"Fase/Jornada por definir",width/2,165,15,true,green,"center");
  rect(24,215,width-48,78,"#f4faf6","#248653",12);
  text(data.homeName,55,254,26,true,dark,"left");
  rect(width/2-36,232,72,44,green,undefined,10);
  text("VS",width/2,254,22,true,"#ffffff","center");
  text(data.awayName,width-55,254,26,true,dark,"right");
  const gap=18,cardY=315,cardH=154,cardW=(width-48-gap*2)/3;
  const cards=[
    {title:"JOGO",venue:data.matchVenue,date:data.matchDate,time:data.matchTime},
    {title:"CONCENTRAÇÃO",venue:data.meetingVenue,date:data.matchDate,time:data.meetingTime},
    {title:"CARRINHA",venue:data.vanVenue,date:data.matchDate,time:data.vanTime}
  ];
  cards.forEach((card,index)=>{const x=24+index*(cardW+gap);rect(x,cardY,cardW,cardH,"#ffffff",green,12);rect(x+5,cardY+5,cardW-10,32,green,undefined,7);text(card.title,x+cardW/2,cardY+21,17,true,"#ffffff","center");text("LOCAL",x+17,cardY+55,10,true,green);const venueLines=wrapCanvasText(card.venue||"—",cardW-34,14,true);venueLines.slice(0,3).forEach((value,lineIndex)=>text(value,x+17,cardY+77+lineIndex*19,14,true,ink));text("DATA: "+(card.date||"—"),x+17,cardY+132,12,false,ink);text("HORA: "+(card.time||"—"),x+cardW-17,cardY+132,12,true,ink,"right");});
  const tableX=24,tableW=width-48,tableTitleY=cardY+cardH+12;
  rect(tableX,tableTitleY,tableW,42,dark,undefined,7);text("CONVOCATÓRIA",width/2,tableTitleY+21,21,true,"#ffffff","center");
  const headY=tableTitleY+50,headH=68;
  rect(tableX,headY,tableW,headH,dark);
  const col=[60,390,140,110,110,110,110,162];
  const xs:number[]=[];let running=tableX;col.forEach(w=>{xs.push(running);running+=w;});
  const heads=["N.º","NOME","SITUAÇÃO","ASSINATURA","OBS."];
  text(heads[0],xs[0]+12,headY+25,15,true,"#ffffff");
  text(heads[1],xs[1]+12,headY+25,15,true,"#ffffff");
  text("SITUAÇÃO",xs[2]+(col[2]+col[3]+col[4]+col[5])/2,headY+17,15,true,"#ffffff","center");
  ["CONV","NC","LES","CAST"].forEach((label,i)=>text(label,xs[2+i]+col[2+i]/2,headY+48,14,true,"#ffffff","center"));
  text("ASSINATURA",xs[6]+col[6]/2,headY+25,13,true,"#ffffff","center");
  text("OBS.",xs[7]+col[7]/2,headY+25,13,true,"#ffffff","center");
  const rowH=30;
  data.players.forEach((player,index)=>{
    const y=headY+headH+index*rowH;
    if(index%2===0)rect(tableX,y,tableW,rowH,"#f3f6f4");
    lineAt(tableX,y+rowH,tableX+tableW,y+rowH,"#aab4ad",1);
    text(player.number, xs[0]+12,y+rowH/2,14,false,ink);
    text(player.name.toLocaleUpperCase("pt-PT"),xs[1]+12,y+rowH/2,14,false,ink);
    const statusIndex=player.status==="called_up"?0:player.status==="not_called"?1:player.status==="injured"?2:3;
    text("X",xs[2+statusIndex]+col[2+statusIndex]/2,y+rowH/2,17,true,green,"center");
  });
  const afterPlayers=headY+headH+data.players.length*rowH+18;
  text("Legenda:  CONV = Convocada     |     NC = Não Convocada     |     LES = Lesionada     |     CAST = Castigada",tableX,afterPlayers+3,14,true,ink);
  const leadershipY=afterPlayers+20;
  const leadershipH=48;
  rect(tableX,leadershipY,tableW,leadershipH,"#f1f7f3","#b8d5c3",9);
  const leadershipItems=[
    {label:"CAPITÃ",name:data.captainName||"Por definir"},
    {label:"VICE-CAPITÃ",name:data.viceCaptainName||"Por definir"},
    {label:"GR AVANÇADA",name:data.advancedGoalkeeperName||"Por definir"}
  ];
  const leadershipColW=tableW/3;
  leadershipItems.forEach((item,index)=>{
    const x=tableX+index*leadershipColW;
    if(index>0)lineAt(x,leadershipY+9,x,leadershipY+leadershipH-9,"#c7d9cd",1);
    text(item.label,x+leadershipColW/2,leadershipY+14,11,true,green,"center");
    const nameLines=wrapCanvasText(item.name,leadershipColW-24,14,true);
    text(nameLines[0],x+leadershipColW/2,leadershipY+33,13,true,ink,"center");
  });
  const staffY=leadershipY+leadershipH+10;
  rect(tableX,staffY,tableW,40,dark,undefined,7);text("EQUIPA TÉCNICA",width/2,staffY+20,20,true,"#ffffff","center");
  const staffHeadY=staffY+48;
  rect(tableX,staffHeadY,tableW,42,dark);
  const staffNameW=315,staffRoleW=465;
  text("NOME",tableX+14,staffHeadY+21,15,true,"#ffffff");
  text("FUNÇÃO",tableX+staffNameW+14,staffHeadY+21,15,true,"#ffffff");
  text("ASSINATURA",tableX+staffNameW+staffRoleW+14,staffHeadY+21,15,true,"#ffffff");
  text("OBSERVAÇÕES",tableX+tableW-14,staffHeadY+21,14,true,"#ffffff","right");
  data.staff.forEach((member,index)=>{const y=staffHeadY+42+index*32;if(index%2===0)rect(tableX,y,tableW,32,"#f7f9f8");lineAt(tableX,y+32,tableX+tableW,y+32,"#aab4ad",1);text(member.name.toLocaleUpperCase("pt-PT"),tableX+14,y+16,13,false,ink);text(member.role.toLocaleUpperCase("pt-PT"),tableX+staffNameW+14,y+16,14,false,ink);});
  text("Documento interno de jogo — manter preenchido e assinado pela equipa técnica.",width/2,height-95,14,false,"#6f7772","center");
  lineAt(24,height-58,width-24,height-58,"#d4ddd7",2);
  text("Núcleo do Sporting Clube de Portugal de Castelo Branco",24,height-34,13,true,ink);
  text("Convocatória Oficial",width/2,height-34,13,false,"#52635a","center");
  text("Página 1 de 1",width-24,height-34,13,false,"#52635a","right");
  const jpeg=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Não foi possível compor a convocatória.")),"image/jpeg",0.99));
  const imageBytes=new Uint8Array(await jpeg.arrayBuffer());
  const encoder=new TextEncoder();const ascii=(value:string)=>encoder.encode(value);
  const concat=(parts:Uint8Array[])=>{const total=parts.reduce((sum,part)=>sum+part.length,0);const result=new Uint8Array(total);let offset=0;parts.forEach(part=>{result.set(part,offset);offset+=part.length;});return result;};
  const objects:Uint8Array[]=[];
  const add=(value:Uint8Array|string)=>{objects.push(typeof value==="string"?ascii(value):value);return objects.length;};
  add("<< /Type /Catalog /Pages 2 0 R >>");add("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>");
  const stream=ascii("q 595.28 0 0 841.89 0 0 cm /Im0 Do Q");
  add(concat([ascii("<< /Length "+stream.length+" >>\nstream\n"),stream,ascii("\nendstream")]));
  add(concat([ascii("<< /Type /XObject /Subtype /Image /Width "+width+" /Height "+height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+imageBytes.length+" >>\nstream\n"),imageBytes,ascii("\nendstream")]));
  const parts:Uint8Array[]=[ascii("%PDF-1.4\n%âãÏÓ\n")];const offsets=[0];let cursor=parts[0].length;
  objects.forEach((object,index)=>{offsets.push(cursor);const part=concat([ascii((index+1)+" 0 obj\n"),object,ascii("\nendobj\n")]);parts.push(part);cursor+=part.length;});
  const xref=cursor;let table="xref\n0 "+(objects.length+1)+"\n0000000000 65535 f \n";
  offsets.slice(1).forEach(offset=>{table+=String(offset).padStart(10,"0")+" 00000 n \n";});
  parts.push(ascii(table+"trailer\n<< /Size "+(objects.length+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF"));
  const blob=new Blob(parts,{type:"application/pdf"});const url=URL.createObjectURL(blob);const anchor=document.createElement("a");anchor.href=url;anchor.download=(fileName.replace(/\.pdf$/i,"")||"convocatoria")+".pdf";document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
}

// Gera um PDF verdadeiro no browser, sem abrir pré-visualização nem criar ficheiros HTML.
export async function downloadClubPdf(title: string, subtitle: string, sections: PdfSection[], fileName: string, options: { includeLogo?: boolean; headerLogos?: { homeUrl?: string; awayUrl?: string }; externalLinks?: PdfExternalLink[] } = {}) {
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;
  const pages: string[][] = [];
  const pageLinks: { x:number; y:number; width:number; height:number; url:string }[][] = [];
  let currentPageLinks: { x:number; y:number; width:number; height:number; url:string }[] = [];
  let commands: string[] = [];
  let y = pageHeight - 142;
  let logoRgbBytes: Uint8Array | null = null;
  let logoAlphaBytes: Uint8Array | null = null;
  let logoWidth = 0;
  let logoHeight = 0;
  const headerLogoBytes: { home: Uint8Array | null; away: Uint8Array | null } = { home: null, away: null };
  const tableLogoBytes = new Map<string, Uint8Array>();
  const personPhotoBytes = new Map<string, Uint8Array>();

  const color = (hex: string) => {
    const value = hex.replace("#", "");
    return [0, 2, 4].map(index => (parseInt(value.slice(index, index + 2), 16) / 255).toFixed(3)).join(" ");
  };
  const encodedText = (value: string) => Array.from(value.normalize("NFC")).map(character => {
    const code = character.codePointAt(0) ?? 32;
    const replacements: Record<number, number> = {
      8364:128,8218:130,402:131,8222:132,8230:133,8224:134,8225:135,710:136,8240:137,
      352:138,8249:139,338:140,381:142,8216:145,8217:146,8220:147,8221:148,8226:149,
      8211:150,8212:151,732:152,8482:153,353:154,8250:155,339:156,382:158,376:159
    };
    return (replacements[code] ?? (code <= 255 ? code : 63)).toString(16).padStart(2, "0");
  }).join("").toUpperCase();
  const drawText = (value: string, x: number, top: number, size = 9, fill = "#173c29", bold = false) => {
    const baseline = pageHeight - top - size;
    commands.push("BT /" + (bold ? "F2" : "F1") + " " + size + " Tf " + color(fill) + " rg 1 0 0 1 " + x.toFixed(2) + " " + baseline.toFixed(2) + " Tm <" + encodedText(value) + "> Tj ET");
  };
  const drawRect = (x: number, top: number, width: number, height: number, fill: string, stroke?: string) => {
    const bottom = pageHeight - top - height;
    commands.push(color(fill) + " rg " + (stroke ? color(stroke) + " RG 0.7 w " : "") + x + " " + bottom + " " + width + " " + height + " re " + (stroke ? "B" : "f"));
  };
  const roundedPath = (x: number, top: number, width: number, height: number, radius: number) => {
    const r = Math.max(0, Math.min(radius, width / 2, height / 2)), k = 0.5522847498;
    const b = pageHeight - top - height, t = b + height, l = x, right = x + width;
    return [(l+r)+" "+b+" m",(right-r)+" "+b+" l",(right-r+r*k)+" "+b+" "+right+" "+(b+r-r*k)+" "+right+" "+(b+r)+" c",right+" "+(t-r)+" l",right+" "+(t-r+r*k)+" "+(right-r+r*k)+" "+t+" "+(right-r)+" "+t+" c",(l+r)+" "+t+" l",(l+r-r*k)+" "+t+" "+l+" "+(t-r+r*k)+" "+l+" "+(t-r)+" c",l+" "+(b+r)+" l",l+" "+(b+r-r*k)+" "+(l+r-r*k)+" "+b+" "+(l+r)+" "+b+" c h"].join(" ");
  };
  const drawRoundRect = (x: number, top: number, width: number, height: number, radius: number, fill: string, stroke?: string) => {
    commands.push(color(fill) + " rg " + (stroke ? color(stroke) + " RG 0.7 w " : "") + roundedPath(x, top, width, height, radius) + (stroke ? " B" : " f"));
  };
  const drawAvatar = (x: number, top: number, size: number, name: string) => {
    drawRoundRect(x, top, size, size, size / 2, "#e5f1e8", "#c5dfcd");
    const initials = name.trim().split(/\\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toLocaleUpperCase("pt-PT") || "•";
    const initialsWidth = initials.length * 9 * 0.56;
    drawText(initials, x + (size - initialsWidth) / 2, top + (size - 9) / 2, 9, "#17623a", true);
  };
  const wrapText = (value: string, maxChars: number) => {
    const words = value.replace(/\s+/g, " ").trim().split(" ");
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const candidate = line ? line + " " + word : word;
      if (candidate.length > maxChars && line) { lines.push(line); line = word; }
      else line = candidate;
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  };
  const footer = (pageNumber: number) => {
    drawRoundRect(margin, pageHeight - 47, contentWidth, 24, 12, "#e9f1eb");
    drawText("NÚCLEO SPORTING CP CASTELO BRANCO · DESDE 1992", margin + 12, pageHeight - 39, 6.5, "#607568", true);
    drawText("PÁGINA " + pageNumber, pageWidth - margin - 55, pageHeight - 39, 6.5, "#607568", true);
  };
  const finishPage = () => { footer(pages.length + 1); pages.push(commands); pageLinks.push(currentPageLinks); };
  const beginPage = (continuation = false) => {
    commands = [];
    currentPageLinks = [];
    drawRect(0, 0, pageWidth, pageHeight, "#ffffff");
    drawRoundRect(18, 18, pageWidth - 36, 112, 14, "#092f20");
    drawRoundRect(18, 18, 5, 112, 2.5, "#8bc99a");
    if (headerLogoBytes.home) {
      drawRoundRect(30, 29, 90, 90, 16, "#f5faf6", "#b8d8c3");
      commands.push("q 72 0 0 72 39 " + (pageHeight - 110) + " cm /HomeLogo Do Q");
    } else if (logoRgbBytes) {
      commands.push("q 74 0 0 74 38 " + (pageHeight - 112) + " cm /Logo Do Q");
    }
    if (headerLogoBytes.away) {
      drawRoundRect(pageWidth - 118, 31, 86, 86, 13, "#ffffff");
      commands.push("q 72 0 0 72 " + (pageWidth - 111) + " " + (pageHeight - 110) + " cm /AwayLogo Do Q");
    }
    const headerLeft = options.headerLogos ? 126 : options.includeLogo === false ? margin + 18 : 132;
    const headerRight = options.headerLogos ? pageWidth - 128 : pageWidth - margin - 18;
    const headerCenter = (headerLeft + headerRight) / 2;
    const centeredHeaderText = (value: string, top: number, size: number, fill: string, bold = false) => {
      const estimatedWidth = value.length * size * (bold ? 0.56 : 0.51);
      drawText(value, Math.max(headerLeft, headerCenter - estimatedWidth / 2), top, size, fill, bold);
    };
    centeredHeaderText("NÚCLEO SCP CB", 35, 16, "#ffffff", true);
    centeredHeaderText("SPORTING CLUBE DE PORTUGAL  ·  CASTELO BRANCO", 60, 7.2, "#dcebe1", true);
    const motto = "SOMOS NÚCLEO  ·  DESDE 1992";
    const mottoWidth = motto.length * 7.1 * 0.56 + 24;
    drawRoundRect(headerCenter - mottoWidth / 2, 82, mottoWidth, 19, 9.5, "#1c6241");
    centeredHeaderText(motto, 87, 7.1, "#ffffff", true);
    drawRoundRect(margin, 143, contentWidth, 60, 11, "#f1f5f2");
    drawRoundRect(margin, 143, 4, 60, 2, "#4a9b67");
    drawText(title.toLocaleUpperCase("pt-PT") + (continuation ? "  ·  CONTINUAÇÃO" : ""), margin + 15, 153, 13, "#123e29", true);
    drawText(subtitle, margin + 15, 178, 7.5, "#65776b");
    y = 217;
  };
  const ensureSpace = (height: number) => {
    if (y + height > pageHeight - 58) {
      finishPage();
      beginPage(true);
    }
  };

  try {
    if (options.includeLogo !== false) {
    // Replica o tratamento usado no calendário anual: descarrega o emblema
    // público, compõe-o sobre o verde institucional e incorpora-o no PDF.
    const { data: emblemPath, error } = await supabase.rpc("get_platform_club_emblem_path");
    if (error) throw error;
    if (emblemPath) {
      const { data: emblemBlob, error: emblemDownloadError } = await supabase.storage.from("platform-branding").download(emblemPath);
      if (emblemDownloadError || !emblemBlob) throw emblemDownloadError ?? new Error("Não foi possível descarregar o emblema.");
      const image = new Image();
      image.src = await blobDataUrl(emblemBlob);
      await new Promise<void>((resolve, reject) => {
        if (image.complete && image.naturalWidth) resolve();
        else { image.onload = () => resolve(); image.onerror = () => reject(new Error("Emblema indisponível")); }
      });
      const logoCanvasSize = 240;
      const canvas = document.createElement("canvas");
      canvas.width = logoCanvasSize;
      canvas.height = logoCanvasSize;
      const context = canvas.getContext("2d");
      if (context) {
        // Mantém a transparência original do emblema para o integrar diretamente no cabeçalho verde.
        context.clearRect(0, 0, logoCanvasSize, logoCanvasSize);
        const padding = 20;
        const scale = Math.min((logoCanvasSize - padding * 2) / image.naturalWidth, (logoCanvasSize - padding * 2) / image.naturalHeight);
        const drawWidth = image.naturalWidth * scale;
        const drawHeight = image.naturalHeight * scale;
        context.drawImage(image, (logoCanvasSize - drawWidth) / 2, (logoCanvasSize - drawHeight) / 2, drawWidth, drawHeight);
        const pixels = context.getImageData(0, 0, logoCanvasSize, logoCanvasSize).data;
        logoRgbBytes = new Uint8Array(logoCanvasSize * logoCanvasSize * 3);
        logoAlphaBytes = new Uint8Array(logoCanvasSize * logoCanvasSize);
        for (let source = 0, rgb = 0, alpha = 0; source < pixels.length; source += 4, rgb += 3, alpha += 1) {
          logoRgbBytes[rgb] = pixels[source];
          logoRgbBytes[rgb + 1] = pixels[source + 1];
          logoRgbBytes[rgb + 2] = pixels[source + 2];
          logoAlphaBytes[alpha] = pixels[source + 3];
        }
        logoWidth = logoCanvasSize;
        logoHeight = logoCanvasSize;
      }
    }
    }
  } catch (error) {
    console.warn("Não foi possível incluir o logótipo no PDF.", error);
  }

  const headerLogos = options.headerLogos;
  if (headerLogos) {
    const loadHeaderLogo = async (url?: string): Promise<Uint8Array | null> => {
      if (!url) return null;
      try {
        const response = await fetch(url);
        if (!response.ok) return null;
        const image = new Image();
        image.src = await blobDataUrl(await response.blob());
        await new Promise<void>((resolve, reject) => {
          if (image.complete && image.naturalWidth) resolve();
          else { image.onload = () => resolve(); image.onerror = () => reject(new Error("Emblema indisponível")); }
        });
        const canvas = document.createElement("canvas");
        canvas.width = 180; canvas.height = 180;
        const context = canvas.getContext("2d");
        if (!context) return null;
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, 180, 180);
        const scale = Math.min(156 / image.naturalWidth, 156 / image.naturalHeight);
        const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
        context.drawImage(image, (180-width)/2, (180-height)/2, width, height);
        const jpeg = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Não foi possível preparar o símbolo.")), "image/jpeg", 0.98));
        return new Uint8Array(await jpeg.arrayBuffer());
      } catch (error) {
        console.warn("Não foi possível incluir um símbolo de clube na convocatória.", error);
        return null;
      }
    };
    [headerLogoBytes.home, headerLogoBytes.away] = await Promise.all([
      loadHeaderLogo(headerLogos.homeUrl), loadHeaderLogo(headerLogos.awayUrl)
    ]);
  }

  const tableLogoUrls = [...new Set(sections.flatMap(section => section.table?.logoUrls ?? []).filter((url): url is string => !!url))];
  await Promise.all(tableLogoUrls.map(async (url) => {
    try {
      const loadImage = async (source: string, crossOrigin = false) => {
        const image = new Image();
        if (crossOrigin) image.crossOrigin = "anonymous";
        image.src = source;
        await new Promise<void>((resolve, reject) => {
          if (image.complete && image.naturalWidth) resolve();
          else { image.onload = () => resolve(); image.onerror = () => reject(new Error("Logótipo indisponível")); }
        });
        return image;
      };
      let image: HTMLImageElement;
      try {
        const response = await fetch(url, { mode: "cors", cache: "no-store" });
        if (!response.ok) throw new Error("Falha ao obter logótipo (" + response.status + ").");
        image = await loadImage(await blobDataUrl(await response.blob()));
      } catch {
        // Fallback para URLs assinados do Storage que o browser consiga carregar diretamente.
        image = await loadImage(url, true);
      }
      const canvas = document.createElement("canvas");
      canvas.width = 120; canvas.height = 120;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.fillStyle = "#ffffff"; context.fillRect(0, 0, 120, 120);
      const scale = Math.min(104 / image.naturalWidth, 104 / image.naturalHeight);
      const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
      context.drawImage(image, (120-width)/2, (120-height)/2, width, height);
      const jpeg = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Não foi possível preparar o logótipo.")), "image/jpeg", 0.92));
      tableLogoBytes.set(url, new Uint8Array(await jpeg.arrayBuffer()));
    } catch (error) { console.warn("Não foi possível carregar o logótipo de uma equipa.", error); }
  }));

  const people = sections.flatMap(section => section.people ?? []);
  const peopleWithPhotos = [...new Map(people.filter(person => person.photoPath || person.photoUrl).map(person => [person.photoPath || person.photoUrl!, person])).values()];
  await Promise.all(peopleWithPhotos.map(async (person) => {
    const key = person.photoPath || person.photoUrl;
    if (!key) return;
    try {
      let photoBlob: Blob | null = null;
      if (person.photoPath) {
        const { data, error } = await supabase.storage.from("profile-photos").download(person.photoPath);
        if (!error && data) photoBlob = data;
      }
      if (!photoBlob && person.photoUrl) {
        const response = await fetch(person.photoUrl, { mode: "cors", cache: "no-store" });
        if (!response.ok) throw new Error("Falha ao obter fotografia (" + response.status + ").");
        photoBlob = await response.blob();
      }
      if (!photoBlob) throw new Error("Fotografia indisponível.");
      const image = new Image();
      image.src = await blobDataUrl(photoBlob);
      await new Promise<void>((resolve, reject) => {
        if (image.complete && image.naturalWidth) resolve();
        else { image.onload = () => resolve(); image.onerror = () => reject(new Error("Fotografia inválida")); }
      });
      const canvas = document.createElement("canvas");
      canvas.width = 720; canvas.height = 720;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, 720, 720);
      const scale = Math.max(720 / image.naturalWidth, 720 / image.naturalHeight);
      const width = 720 / scale, height = 720 / scale;
      const sourceX = (image.naturalWidth - width) / 2, sourceY = (image.naturalHeight - height) / 2;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.filter = person.leftClub ? "grayscale(1)" : "none";
      context.drawImage(image, sourceX, sourceY, width, height, 0, 0, 720, 720);
      if (person.leftClub) {
        context.filter = "none";
        context.fillStyle = "rgba(255,255,255,0.58)";
        context.fillRect(0, 0, 720, 720);
      }
      const jpeg = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Não foi possível preparar a fotografia.")), "image/jpeg", 0.94));
      personPhotoBytes.set(key, new Uint8Array(await jpeg.arrayBuffer()));
    } catch (error) {
      console.warn("Não foi possível incluir a fotografia de uma atleta no PDF.", person.name, error);
    }
  }));

  beginPage();
  if (options.externalLinks?.length) {
    drawRect(margin, y, contentWidth, 32, "#e4f2e8", "#b8d7c2");
    let linkX = margin + 12;
    for (const item of options.externalLinks) {
      const label = item.label || "ABRIR LINK";
      drawText(label, linkX, y + 10, 8, "#08723d", true);
      const linkWidth = Math.min(contentWidth - 24, label.length * 4.8 + 8);
      currentPageLinks.push({ x:linkX-2, y:y+7, width:linkWidth, height:18, url:item.url });
      linkX += linkWidth + 12;
    }
    y += 42;
  }
  for (const section of sections) {
    const estimated = 42 + (section.rows?.length ?? 0) * 29 + (section.paragraphs?.length ?? 0) * 18;
    const sectionTitleLines = wrapText(section.title.toLocaleUpperCase("pt-PT"), 68);
    const sectionHeaderHeight = Math.max(29, sectionTitleLines.length * 11 + 14);
    // Mantém sempre o título da posição e a primeira fila de fotografias na mesma página.
    const firstContentHeight = section.people?.length ? sectionHeaderHeight + 7 + 154 + 10 : section.table ? 76 : 30;
    ensureSpace(Math.max(firstContentHeight, Math.min(estimated, 150)));
    drawRoundRect(margin, y, contentWidth, sectionHeaderHeight, 12, "#e6f1e9");
    drawRoundRect(margin + 5, y + 5, 4, sectionHeaderHeight - 10, 2, "#26834d");
    const sectionTextBlockHeight = sectionTitleLines.length * 11;
    const sectionTextTop = y + (sectionHeaderHeight - sectionTextBlockHeight) / 2;
    sectionTitleLines.forEach((line, index) => drawText(line, margin + 12, sectionTextTop + index * 11, 9, "#0b5633", true));
    y += sectionHeaderHeight + 7;
    if (section.title === "Identificação e contactos" && section.people?.length) {
      for (const person of section.people) {
        ensureSpace(88);
        drawRoundRect(margin, y, contentWidth, 78, 10, "#ffffff", "#dce8df");
        const photoSize = 60;
        const photoX = margin + 10;
        const photoY = y + 9;
        const photoKey = person.photoPath || person.photoUrl;
        const photoIndex = photoKey ? [...personPhotoBytes.keys()].indexOf(photoKey) : -1;
        if (photoIndex >= 0) {
          commands.push("q " + roundedPath(photoX, photoY, photoSize, photoSize, 9) + " W n " + photoSize + " 0 0 " + photoSize + " " + photoX + " " + (pageHeight - photoY - photoSize) + " cm /PersonPhoto" + photoIndex + " Do Q");
        } else {
          drawAvatar(photoX, photoY, photoSize, person.name);
        }
        drawText(person.name, photoX + photoSize + 16, y + 31, 15, "#173c29", true);
        y += 87;
      }
    }
    if (section.rows?.length) {
      let rowIndex = 0;
      while (rowIndex < section.rows.length) {
        const [label, value] = section.rows[rowIndex];
        const fullWidth = label.toLocaleLowerCase("pt-PT").includes("pavilhão");
        const pair = fullWidth ? [[label, value] as [string, string]] : section.rows.slice(rowIndex, rowIndex + 2);
        const cardWidth = fullWidth ? contentWidth : contentWidth / 2 - 5;
        const wrapped = pair.map(([rowLabel, rowValue]) => ({
          rowLabel,
          lines: wrapText(rowValue || "—", fullWidth ? 88 : 37),
        }));
        const cardHeight = Math.max(30, ...wrapped.map(item => 20 + item.lines.length * 10));
        ensureSpace(cardHeight + 4);
        pair.forEach(([rowLabel], column) => {
          const x = fullWidth ? margin : margin + column * (contentWidth / 2);
          const item = wrapped[column];
          drawRoundRect(x, y, cardWidth, cardHeight, 9, rowIndex % 4 === 0 ? "#eaf2ec" : "#ffffff", "#dce8df");
          drawText(rowLabel, x + 8, y + 4, 7, "#718278");
          item.lines.slice(0, 4).forEach((line, lineIndex) => drawText(line, x + 8, y + 14 + lineIndex * 10, 8, "#173c29", true));
        });
        y += cardHeight + 4;
        rowIndex += pair.length;
      }
    }
    if (section.paragraphs?.length) {
      for (const paragraph of section.paragraphs) {
        const lines = wrapText(paragraph, 88);
        ensureSpace(lines.length * 13 + 8);
        lines.forEach((line, index) => drawText(line, margin + 2, y + index * 13, 8, "#42564a"));
        y += lines.length * 13 + 5;
      }
    }
    if (section.table) {
      const headers = section.table.headers;
      const hasLogos = !!section.table.logoUrls?.some(Boolean);
      // Standings have one wide team column followed by eight compact numeric columns.
      // Reserve enough room for the crest and team name instead of splitting all nine columns equally.
      const isStandingsTable = headers.length === 10 && headers[0].toLocaleLowerCase("pt-PT").includes("lugar") && headers[1].toLocaleLowerCase("pt-PT").includes("equipa");
      const isCompetitionCalendar = headers.length === 8
        && headers[6].toLocaleLowerCase("pt-PT").includes("pavilhão")
        && headers[7].toLocaleLowerCase("pt-PT").includes("estado");
      const columnWidths = isStandingsTable
        ? [0.075, 0.305, ...Array(8).fill(0.0775)].map(value => value * contentWidth)
        : isCompetitionCalendar
          ? [0.075, 0.055, 0.13, 0.15, 0.08, 0.15, 0.24, 0.12].map(value => value * contentWidth)
          : hasLogos && headers.length === 2
            ? [0.72, 0.28].map(value => value * contentWidth)
            : headers.length === 4
              ? [0.31, 0.2, 0.27, 0.22].map(value => value * contentWidth)
              : headers.map(() => contentWidth / headers.length);
      const rowLines = (row: (string | number)[]) => row.map((value, index) =>
        wrapText(String(value ?? "—"), Math.max(9, Math.floor(columnWidths[index] / 4.2)))
      );
      const headerLines = headers.map((header, index) =>
        wrapText(header, isCompetitionCalendar && index === 6 ? 12 : Math.max(8, Math.floor((columnWidths[index] - 12) / 4.2)))
      );
      const headerHeight = Math.max(23, ...headerLines.map(lines => lines.length * 9 + 10));
      const drawTableHeader = () => {
        drawRoundRect(margin, y, contentWidth, headerHeight, 8, "#0b3b26");
        let headerX = margin;
        headerLines.forEach((lines, index) => {
          const textTop = y + Math.max(5, (headerHeight - lines.length * 9) / 2);
          lines.forEach((line, lineIndex) => drawText(line, headerX + 6, textTop + lineIndex * 9, 7, "#ffffff", true));
          headerX += columnWidths[index];
        });
        y += headerHeight;
      };
      ensureSpace(25);
      drawTableHeader();
      for (let rowIndex = 0; rowIndex < section.table.rows.length; rowIndex++) {
        const groupHeader = section.table.groupHeaders?.find(item => item.rowIndex === rowIndex);
        if (groupHeader) {
          if (y + 23 > pageHeight - 58) {
            finishPage();
            beginPage(true);
            drawTableHeader();
          }
          drawRoundRect(margin, y, contentWidth, 21, 6, "#dcebe0");
          drawRoundRect(margin, y, 4, 21, 2, "#16804b");
          drawText(groupHeader.label, margin + 11, y + 6, 7.2, "#0b5633", true);
          y += 24;
          continue;
        }
        const row = section.table.rows[rowIndex];
        const lines = rowLines(row);
        const hasRowLogo = !!section.table.logoUrls?.[rowIndex];
        const rowHeight = Math.max(isStandingsTable && hasRowLogo ? 30 : 24, ...lines.map(value => value.length * 10 + 10));
        if (y + rowHeight > pageHeight - 58) {
          finishPage();
          beginPage(true);
          drawTableHeader();
        }
        drawRoundRect(margin, y, contentWidth, rowHeight, 6, rowIndex % 2 === 0 ? "#ffffff" : "#f0f5f1");
        let x = margin;
        lines.forEach((cellLines, index) => {
          const logoUrl = index === 0 ? section.table?.logoUrls?.[rowIndex] : null;
          const logoIndex = logoUrl ? [...tableLogoBytes.keys()].indexOf(logoUrl) : -1;
          if (logoUrl && logoIndex >= 0) {
            const logoSize = isStandingsTable ? 20 : 25;
            const logoX = x + 6;
            const logoY = pageHeight - y - (rowHeight + logoSize) / 2;
            commands.push("q " + logoSize + " 0 0 " + logoSize + " " + logoX + " " + logoY + " cm /ClubLogo" + logoIndex + " Do Q");
            cellLines.forEach((line, lineIndex) => drawText(line, x + (isStandingsTable ? 31 : 40), y + 6 + lineIndex * 10, 7, "#173c29"));
          } else {
            cellLines.forEach((line, lineIndex) => drawText(line, x + 6, y + 6 + lineIndex * 10, 7, "#173c29"));
          }
          x += columnWidths[index];
        });
        y += rowHeight;
      }
      y += 10;
    }
    if (section.people?.length && section.title !== "Identificação e contactos") {
      const columns = 3;
      const cardGap = 9;
      const rowGap = 10;
      const cardWidth = (contentWidth - cardGap * (columns - 1)) / columns;
      const cardHeight = 154;
      const photoSize = Math.min(92, cardWidth - 20);
      for (let index = 0; index < section.people.length; index += columns) {
        ensureSpace(cardHeight + rowGap);
        const rowPeople = section.people.slice(index, index + columns);
        const rowOffset = ((columns - rowPeople.length) * (cardWidth + cardGap)) / 2;
        rowPeople.forEach((person, columnIndex) => {
          const cardX = margin + rowOffset + columnIndex * (cardWidth + cardGap);
          const leftClub = !!person.leftClub;
          const faded = leftClub;
          drawRoundRect(cardX, y, cardWidth, cardHeight, 10, faded ? "#f0f2f0" : "#ffffff", faded ? "#cbd3cd" : "#e0e8e2");
          const photoX = cardX + (cardWidth - photoSize) / 2;
          const photoY = y + 4;
          const photoKey = person.photoPath || person.photoUrl;
          const photoIndex = photoKey ? [...personPhotoBytes.keys()].indexOf(photoKey) : -1;
          if (photoIndex >= 0) {
            commands.push("q " + roundedPath(photoX, photoY, photoSize, photoSize, 12) + " W n " + photoSize + " 0 0 " + photoSize + " " + photoX + " " + (pageHeight - photoY - photoSize) + " cm /PersonPhoto" + photoIndex + " Do Q");
          } else {
            drawAvatar(photoX, photoY, photoSize, person.name);
          }
          const nameLines = wrapText(person.name, Math.max(16, Math.floor((cardWidth - 14) / 4.2))).slice(0, 2);
          const nameStartY = y + 97 + (nameLines.length === 1 ? 4 : 0);
          nameLines.forEach((line, lineIndex) => {
            const estimatedWidth = Math.min(cardWidth - 12, line.length * 4.2);
            drawText(line, cardX + (cardWidth - estimatedWidth) / 2, nameStartY + lineIndex * 9,
              7.5, faded ? "#929a94" : "#173c29", true);
          });
          const metaY = y + 119;
          const numberLabel = person.number || "";
          const ageLabel = person.age || "";
          const numberWidth = numberLabel ? Math.max(34, numberLabel.length * 3.4 + 14) : 0;
          const ageWidth = ageLabel ? ageLabel.length * 3.0 : 0;
          const metaGap = 9;
          const totalMetaWidth = numberWidth + (numberLabel && ageLabel ? metaGap : 0) + ageWidth;
          let metaX = cardX + (cardWidth - totalMetaWidth) / 2;
          if (numberLabel) {
            drawRoundRect(metaX, metaY, numberWidth, 14, 7, faded ? "#e8ebe9" : "#e4f1e7");
            const numberTextWidth = numberLabel.length * 6.2 * 0.56;
            drawText(numberLabel, metaX + (numberWidth - numberTextWidth) / 2, metaY + 3.9, 6.2, faded ? "#929a94" : "#17633a", true);
            metaX += numberWidth + metaGap;
          }
          if (ageLabel) {
            drawText(ageLabel, metaX, metaY + 4, 6.1, faded ? "#a0a6a1" : "#52675a", true);
          }
          if (leftClub) {
            drawRoundRect(cardX + 5, y + 10, 3, cardHeight - 20, 1.5, "#b8c2bb");
            const statusText = "DEIXOU O CLUBE";
            const statusWidth = statusText.length * 4.6 + 20;
            const statusX = cardX + (cardWidth - statusWidth) / 2;
            drawRoundRect(statusX, y + 135, statusWidth, 16, 8, "#e7ebe8", "#cbd4ce");
            drawText(statusText, statusX + 10, y + 139.2, 6.2, "#68766d", true);
          } else if (person.subtitle) {
            const detail = wrapText(person.subtitle, Math.max(18, Math.floor((cardWidth - 14) / 3.5))).slice(0, 1)[0];
            const detailWidth = Math.min(cardWidth - 12, detail.length * 3.0);
            drawText(detail, cardX + (cardWidth - detailWidth) / 2, y + 138, 5.2, "#718278");
          }
        });
        y += cardHeight + rowGap;
      }
    }
    y += 13;
  }
  finishPage();

  const encoder = new TextEncoder();
  const ascii = (value: string) => encoder.encode(value);
  const concat = (parts: Uint8Array[]) => {
    const length = parts.reduce((sum, part) => sum + part.length, 0);
    const result = new Uint8Array(length);
    let offset = 0;
    parts.forEach(part => { result.set(part, offset); offset += part.length; });
    return result;
  };
  const objects: Uint8Array[] = [];
  const addObject = (value: Uint8Array | string) => { objects.push(typeof value === "string" ? ascii(value) : value); return objects.length; };
  const catalogId = addObject("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesId = addObject("");
  const fontRegularId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const fontBoldId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  let logoObjectId = 0;
  const imageObject = (bytes: Uint8Array, width: number, height: number) => {
    const prefix = ascii("<< /Type /XObject /Subtype /Image /Width " + width + " /Height " + height + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + bytes.length + " >>\nstream\n");
    return addObject(concat([prefix, bytes, ascii("\nendstream")]));
  };
  if (logoRgbBytes && logoAlphaBytes) {
    const alphaPrefix = ascii("<< /Type /XObject /Subtype /Image /Width " + logoWidth + " /Height " + logoHeight + " /ColorSpace /DeviceGray /BitsPerComponent 8 /Length " + logoAlphaBytes.length + " >>\nstream\n");
    const alphaObjectId = addObject(concat([alphaPrefix, logoAlphaBytes, ascii("\nendstream")]));
    const rgbPrefix = ascii("<< /Type /XObject /Subtype /Image /Width " + logoWidth + " /Height " + logoHeight + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask " + alphaObjectId + " 0 R /Length " + logoRgbBytes.length + " >>\nstream\n");
    logoObjectId = addObject(concat([rgbPrefix, logoRgbBytes, ascii("\nendstream")]));
  }
  const homeLogoObjectId = headerLogoBytes.home ? imageObject(headerLogoBytes.home,180,180) : 0;
  const awayLogoObjectId = headerLogoBytes.away ? imageObject(headerLogoBytes.away,180,180) : 0;
  const tableLogoObjectIds = new Map<string, number>();
  const personPhotoObjectIds = new Map<string, number>();
  [...personPhotoBytes.entries()].forEach(([url, bytes]) => personPhotoObjectIds.set(url, imageObject(bytes, 128, 128)));
  [...tableLogoBytes.entries()].forEach(([url, bytes]) => tableLogoObjectIds.set(url, imageObject(bytes,120,120)));
  const pageIds: number[] = [];
  pages.forEach((pageCommands,pageIndex) => {
    const stream = ascii(pageCommands.join("\n"));
    const contentId = addObject(concat([ascii("<< /Length " + stream.length + " >>\nstream\n"), stream, ascii("\nendstream")]));
    const tableImageEntries = [...tableLogoObjectIds.entries()].map(([url, objectId]) => "/ClubLogo" + [...tableLogoBytes.keys()].indexOf(url) + " " + objectId + " 0 R");
    const personImageEntries = [...personPhotoObjectIds.entries()].map(([url, objectId]) => "/PersonPhoto" + [...personPhotoBytes.keys()].indexOf(url) + " " + objectId + " 0 R");
    const imageEntries = [logoObjectId ? "/Logo " + logoObjectId + " 0 R" : "",homeLogoObjectId ? "/HomeLogo " + homeLogoObjectId + " 0 R" : "",awayLogoObjectId ? "/AwayLogo " + awayLogoObjectId + " 0 R" : "",...tableImageEntries,...personImageEntries].filter(Boolean);
    const imageResource = imageEntries.length ? " /XObject << " + imageEntries.join(" ") + " >>" : "";
    const annotations = (pageLinks[pageIndex] ?? []).map(link => { const x1=link.x, x2=link.x+link.width, y1=pageHeight-link.y-link.height, y2=pageHeight-link.y; const safeUrl=encodeURI(link.url).replaceAll("\\","\\\\").replaceAll("(","\\(").replaceAll(")","\\)"); return addObject("<< /Type /Annot /Subtype /Link /Rect ["+[x1,y1,x2,y2].map(value=>value.toFixed(2)).join(" ")+"] /Border [0 0 0] /A << /S /URI /URI ("+safeUrl+") /NewWindow true >> >>"); });
    const annotationEntries=annotations.length?" /Annots ["+annotations.map(id=>id+" 0 R").join(" ")+"]":"";
    pageIds.push(addObject("<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 " + pageWidth + " " + pageHeight + "] /Resources << /Font << /F1 " + fontRegularId + " 0 R /F2 " + fontBoldId + " 0 R >>" + imageResource + " >> /Contents " + contentId + " 0 R"+annotationEntries+" >>"));
  });
  objects[pagesId - 1] = ascii("<< /Type /Pages /Kids [" + pageIds.map(id => id + " 0 R").join(" ") + "] /Count " + pageIds.length + " >>");
  const parts: Uint8Array[] = [ascii("%PDF-1.4\n%âãÏÓ\n")];
  const offsets = [0];
  let byteLength = parts[0].length;
  objects.forEach((object, index) => {
    offsets.push(byteLength);
    const part = concat([ascii((index + 1) + " 0 obj\n"), object, ascii("\nendobj\n")]);
    parts.push(part); byteLength += part.length;
  });
  const xrefOffset = byteLength;
  let xref = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  offsets.slice(1).forEach(offset => { xref += String(offset).padStart(10, "0") + " 00000 n \n"; });
  xref += "trailer\n<< /Size " + (objects.length + 1) + " /Root " + catalogId + " 0 R >>\nstartxref\n" + xrefOffset + "\n%%EOF";
  parts.push(ascii(xref));
  const blob = new Blob([concat(parts)], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = (Array.from(fileName.replace(/\.pdf$/i, "")).map(character => character.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(character) ? "-" : character).join("").trim() || "relatorio") + ".pdf";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";

type CalendarEvent = { id: string; title: string; description: string | null; event_type: string; event_date: string; start_time: string | null; end_time: string | null; location: string | null };
type MatchRow = { id: string; match_date: string | null; kickoff_time: string | null; pavilion_id: string | null; status: string; match_type: string; home_score: number | null; away_score: number | null; home_is_own_team: boolean; away_is_own_team: boolean; home_participant_id: string | null; away_participant_id: string | null; opponent_club_id: string | null };
type ParticipantRow = { id: string; club_id: string };
type ClubRow = { id: string; name: string; short_name: string | null };
type TrainingRow = { id: string; session_date: string; session_number: number | null; start_time: string | null; end_time: string | null; content: string | null; location: string | null; pavilion_id: string | null };
type PavilionRow = { id: string; name: string; city: string | null };
type CalendarItem = { id: string; title: string; type: string; date: string; time: string; endTime: string; location: string; detail: string; source: "event" | "match" | "training" | "holiday" | "birthday" };
type BirthdayRow = { person_id: string; display_name: string; birth_date: string; person_type: "player" | "staff" };

const EVENT_TYPES = [["meeting","Reunião"],["dinner","Jantar"],["social","Convívio"],["other","Outro"]] as const;
const today = () => new Date().toLocaleDateString("sv-SE");
const svgEscape = (value: string) => value.replace(/[&<>"']/g, char => char === "&" ? "&amp;" : char === "<" ? "&lt;" : char === ">" ? "&gt;" : char === "\"" ? "&quot;" : "&apos;");
const blobDataUrl = (blob: Blob) => new Promise<string>((resolve,reject) => { const reader=new FileReader(); reader.onload=()=>resolve(String(reader.result)); reader.onerror=()=>reject(reader.error); reader.readAsDataURL(blob); });
const emptyDraft = () => ({ title: "", description: "", event_type: "meeting", event_date: today(), start_time: "", end_time: "", location: "" });
const dateLabel = (value: string) => new Date(value + "T12:00:00").toLocaleDateString("pt-PT",{day:"2-digit",month:"long",year:"numeric"});
const monthLabel = (value: Date) => value.toLocaleDateString("pt-PT",{month:"long",year:"numeric"});
const easterSunday = (year: number) => {
  const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31),day=(h+l-7*m+114)%31+1;
  return new Date(year,month-1,day);
};
const isoDate = (date: Date) => [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
const portugueseHolidays = (year: number): CalendarItem[] => {
  const easter=easterSunday(year);
  const move=(days:number)=>{const date=new Date(easter);date.setDate(date.getDate()+days);return isoDate(date);};
  const fixed:[string,string][]=[
    [year+"-01-01","Ano Novo"],
    [year+"-04-25","Dia da Liberdade"],
    [year+"-05-01","Dia do Trabalhador"],
    [year+"-06-10","Dia de Portugal"],
    [year+"-08-15","Assunção de Nossa Senhora"],
    [year+"-10-05","Implantação da República"],
    [year+"-11-01","Dia de Todos os Santos"],
    [year+"-12-01","Restauração da Independência"],
    [year+"-12-08","Imaculada Conceição"],
    [year+"-12-25","Natal"]
  ];
  const national:[string,string][]=[
    ...fixed,[move(-2),"Sexta-feira Santa"],[move(0),"Domingo de Páscoa"],[move(60),"Corpo de Deus"]
  ];
  const municipalDate=move(16);
  return [
    ...national.map(([date,title])=>({id:"holiday-national-"+date,title,type:"holiday",date,time:"",endTime:"",location:"",detail:"Feriado nacional · Portugal",source:"holiday" as const})),
    {id:"holiday-municipal-"+municipalDate,title:"Nossa Senhora de Mércoles",type:"holiday",date:municipalDate,time:"",endTime:"",location:"",detail:"Feriado municipal · Castelo Branco",source:"holiday" as const}
  ];
};

export function CalendarManagement({ canManage, initialEventId }: { canManage: boolean; initialEventId?: string }) {
  const [events,setEvents] = useState<CalendarEvent[]>([]);
  const [matches,setMatches] = useState<MatchRow[]>([]);
  const [trainings,setTrainings] = useState<TrainingRow[]>([]);
  const [participants,setParticipants] = useState<ParticipantRow[]>([]);
  const [clubs,setClubs] = useState<ClubRow[]>([]);
  const [pavilions,setPavilions] = useState<PavilionRow[]>([]);
  const [birthdays,setBirthdays] = useState<BirthdayRow[]>([]);
  const [loading,setLoading] = useState(true);\n  const [exporting,setExporting] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [formOpen,setFormOpen] = useState(false);
  const [editing,setEditing] = useState<string|null>(null);
  const [draft,setDraft] = useState(emptyDraft());
  const [saving,setSaving] = useState(false);
  const [cursor,setCursor] = useState(()=>new Date());
  const [view,setView] = useState<"month"|"list">("month");
  const [typeFilter,setTypeFilter] = useState("all");

  const load = useCallback(async()=>{
    setLoading(true);setError("");
    try{
      const [eventRes,matchRes,trainingRes,participantRes,clubRes,pavilionRes,birthdayRes]=await Promise.all([
        supabase.from("calendar_events").select("id,title,description,event_type,event_date,start_time,end_time,location").order("event_date"),
        supabase.from("competition_matches").select("id,match_date,kickoff_time,pavilion_id,status,match_type,home_score,away_score,home_is_own_team,away_is_own_team,home_participant_id,away_participant_id,opponent_club_id").or("home_is_own_team.eq.true,away_is_own_team.eq.true").not("match_date","is",null),
        supabase.from("training_sessions").select("id,session_date,session_number,start_time,end_time,content,location,pavilion_id").order("session_date"),
        supabase.from("competition_participants").select("id,club_id"),
        supabase.from("clubs").select("id,name,short_name"),
        supabase.from("pavilions").select("id,name,city"),
        supabase.from("calendar_birthdays").select("person_id,person_type,display_name,birth_date")
      ]);
      if(eventRes.error) throw eventRes.error;if(matchRes.error) throw matchRes.error;if(trainingRes.error) throw trainingRes.error;if(participantRes.error) throw participantRes.error;if(clubRes.error) throw clubRes.error;if(pavilionRes.error) throw pavilionRes.error;if(birthdayRes.error) throw birthdayRes.error;
      setEvents((eventRes.data??[]) as CalendarEvent[]);setMatches((matchRes.data??[]) as MatchRow[]);setTrainings((trainingRes.data??[]) as TrainingRow[]);setParticipants((participantRes.data??[]) as ParticipantRow[]);setClubs((clubRes.data??[]) as ClubRow[]);setPavilions((pavilionRes.data??[]) as PavilionRow[]);setBirthdays((birthdayRes.data??[]) as BirthdayRow[]);
    }catch(e){console.error("Erro ao carregar calendário:",e);const message=e&&typeof e==="object"&&"message" in e?String(e.message):"Erro inesperado ao consultar a agenda.";setError("Não foi possível carregar o calendário. "+message);}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{
    if(!initialEventId) return;
    const target=events.find(event=>event.id===initialEventId);
    if(target){setCursor(new Date(target.event_date+"T12:00:00"));setView("list");}
  },[initialEventId,events]);
  useEffect(()=>{
    if(!initialEventId || !events.some(event=>event.id===initialEventId)) return;
    document.getElementById("notification-calendar-"+initialEventId)?.scrollIntoView({behavior:"smooth",block:"center"});
  },[initialEventId,events,view]);

  const items=useMemo<CalendarItem[]>(()=>{
    const clubMap=new Map(clubs.map(club=>[club.id,club.short_name||club.name]));
    const participantMap=new Map(participants.map(participant=>[participant.id,participant.club_id]));
    const pavilionMap=new Map(pavilions.map(pavilion=>[pavilion.id,pavilion.name+(pavilion.city?" · "+pavilion.city:"")]));
    return [
      ...events.map(event=>({id:event.id,title:event.title,type:event.event_type,date:event.event_date,time:event.start_time?.slice(0,5)??"",endTime:event.end_time?.slice(0,5)??"",location:event.location??"",detail:event.description??"",source:"event" as const})),
      ...matches.map(match=>{const homeClub=match.home_is_own_team?"Núcleo SCP CB":clubMap.get(participantMap.get(match.home_participant_id??"")??"")??"Adversário";const awayClub=match.away_is_own_team?"Núcleo SCP CB":match.match_type==="friendly"?clubMap.get(match.opponent_club_id??"")??"Adversário":clubMap.get(participantMap.get(match.away_participant_id??"")??"")??"Adversário";return {id:match.id,title:homeClub+" – "+awayClub,type:"match",date:match.match_date??"",time:match.kickoff_time?.slice(0,5)??"",endTime:"",location:pavilionMap.get(match.pavilion_id??"")??"",detail:match.home_score!==null&&match.away_score!==null?match.home_score+" – "+match.away_score:match.status,source:"match" as const};}),
      ...trainings.map(session=>({id:session.id,title:"Treino #"+(session.session_number??"—"),type:"training",date:session.session_date,time:session.start_time?.slice(0,5)??"",endTime:session.end_time?.slice(0,5)??"",location:pavilionMap.get(session.pavilion_id??"")??session.location??"",detail:session.content??"",source:"training" as const})),
      ...[-1,0,1].flatMap(offset=>{const year=cursor.getFullYear()+offset;const leap=year%4===0&&(year%100!==0||year%400===0);const people:CalendarItem[]=birthdays.filter(person=>person.birth_date&&year>=Number(person.birth_date.slice(0,4))).map(person=>{const birth=new Date(person.birth_date+"T12:00:00");const month=birth.getMonth()+1;const originalDay=birth.getDate();const day=month===2&&originalDay===29&&!leap?28:originalDay;const age=year-birth.getFullYear();const date=year+"-"+String(month).padStart(2,"0")+"-"+String(day).padStart(2,"0");return {id:"birthday-"+person.person_type+"-"+person.person_id+"-"+year,title:"Aniversário · "+person.display_name+" · "+age+" anos",type:"birthday",date,time:"",endTime:"",location:"",detail:person.person_type==="staff"?"Aniversário de elemento do Staff":"Aniversário de atleta",source:"birthday" as const};});const nucleoAge=year-1992;if(year>=1982)people.push({id:"birthday-nucleo-"+year,title:"Aniversário do Núcleo · "+nucleoAge+" anos",type:"birthday",date:year+"-11-07",time:"",endTime:"",location:"",detail:"Fundação do Núcleo Sporting CP Castelo Branco · 07/11/1992",source:"birthday"});return people;}),
      ...[-1,0,1].flatMap(offset=>portugueseHolidays(cursor.getFullYear()+offset))
     ].filter(item=>item.date).sort((a,b)=>(a.date+" "+a.time).localeCompare(b.date+" "+b.time));
  },[events,matches,trainings,clubs,participants,pavilions,birthdays,cursor]);
  const filtered=useMemo(()=>{
    if(typeFilter==="all") return [...items];
    return items.filter(item=>item.type===typeFilter);
  },[items,typeFilter]);
  const monthStart=new Date(cursor.getFullYear(),cursor.getMonth(),1);
  const gridStart=new Date(monthStart);gridStart.setDate(1-((monthStart.getDay()+6)%7));
  const days=Array.from({length:42},(_,index)=>{const date=new Date(gridStart);date.setDate(gridStart.getDate()+index);return date;});
  const saveEvent=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(!canManage)return;
    if(!draft.title.trim()){setError("Indica o nome do evento.");return;}
    setSaving(true);setError("");setNotice("");
    try{
      const payload={title:draft.title.trim(),description:draft.description.trim()||null,event_type:draft.event_type,event_date:draft.event_date,start_time:draft.start_time||null,end_time:draft.end_time||null,location:draft.location.trim()||null};
      const result=editing?await supabase.from("calendar_events").update(payload).eq("id",editing):await supabase.from("calendar_events").insert(payload);
      if(result.error)throw result.error;
      setFormOpen(false);setEditing(null);setDraft(emptyDraft());setNotice(editing?"Evento atualizado.":"Evento adicionado.");await load();
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível guardar o evento.");}
    finally{setSaving(false);}
  };
  const removeEvent=async(id:string)=>{if(!canManage||!window.confirm("Eliminar este evento do calendário?"))return;const {error:deleteError}=await supabase.from("calendar_events").delete().eq("id",id);if(deleteError){setError(deleteError.message);return;}await load();};
  const exportMonthlyCalendar=async()=>{
    setExporting(true);
    try{
      const year=cursor.getFullYear(),month=cursor.getMonth(),monthName=monthLabel(cursor);
      const {data:settings}=await supabase.from("platform_settings").select("club_name,team_name,locality").eq("singleton",true).maybeSingle();
      const clubName=settings?.club_name||"Núcleo do Sporting Clube de Portugal de Castelo Branco";
      const teamName=settings?.team_name||"Calendário desportivo";
      let emblemData="";
      try{
        const {data:path}=await supabase.rpc("get_platform_club_emblem_path");
        if(path){
          const {data:url}=supabase.storage.from("platform-branding").getPublicUrl(path);
          const response=await fetch(url.publicUrl);
          if(response.ok) emblemData=await blobDataUrl(await response.blob());
        }
      }catch(error){console.warn("Não foi possível carregar o emblema para a exportação.",error);}
      const width=1600,height=1160,margin=28,gridTop=330,gridHeight=720,gridWidth=width-margin*2,colWidth=gridWidth/7,rowHeight=gridHeight/6;
      const firstDay=new Date(year,month,1),offset=firstDay.getDay(),daysInMonth=new Date(year,month+1,0).getDate();
      const palette:Record<string,{fill:string;stroke:string;text:string;label:string}>={
        match:{fill:"#d8efdf",stroke:"#2b8a50",text:"#123d25",label:"JOGO"},
        training:{fill:"#edf5ee",stroke:"#639c72",text:"#244b30",label:"TREINO"},
        holiday:{fill:"#f8e3e1",stroke:"#c94d45",text:"#8e2824",label:"FERIADO"},
        birthday:{fill:"#f8edcf",stroke:"#c49328",text:"#72500d",label:"ANIVERSÁRIO"},
        meeting:{fill:"#eee7d8",stroke:"#9a7840",text:"#5b4727",label:"EVENTO"},
        dinner:{fill:"#eee7d8",stroke:"#9a7840",text:"#5b4727",label:"EVENTO"},
        social:{fill:"#eee7d8",stroke:"#9a7840",text:"#5b4727",label:"EVENTO"},
        other:{fill:"#eee7d8",stroke:"#9a7840",text:"#5b4727",label:"EVENTO"}
      };
      const monthItems=items.filter(item=>{const d=new Date(item.date+"T12:00:00");return d.getFullYear()===year&&d.getMonth()===month;});
      const grouped=new Map<number,CalendarItem[]>();
      monthItems.forEach(item=>{const day=Number(item.date.slice(8,10));grouped.set(day,[...(grouped.get(day)??[]),item]);});
      const weekdayNames=["DOM","SEG","TER","QUA","QUI","SEX","SÁB"];
      const header=weekdayNames.map((day,index)=>{const x=margin+index*colWidth;return `<rect x="${x}" y="286" width="${colWidth}" height="44" fill="#dfe8e1"/><text x="${x+colWidth/2}" y="315" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" font-weight="800" fill="#183c28">${day}</text>`;}).join("");
      const cells=Array.from({length:42},(_,index)=>{
        const day=index-offset+1,row=Math.floor(index/7),col=index%7,x=margin+col*colWidth,y=gridTop+row*rowHeight;
        const inMonth=day>=1&&day<=daysInMonth;
        const actualDate=inMonth?new Date(year,month,day):new Date(year,month,day);
        const dateKey=[actualDate.getFullYear(),String(actualDate.getMonth()+1).padStart(2,"0"),String(actualDate.getDate()).padStart(2,"0")].join("-");
        const dayItems=inMonth?(grouped.get(day)??[]):[];
        const dateColor=actualDate.getDay()===0?"#a72f2b":"#17251c";
        const eventsSvg=dayItems.slice(0,4).map((item,eventIndex)=>{
          const style=palette[item.type]??palette.other;
          const ey=y+36+eventIndex*19;
          const time=item.time?item.time+" · ":"";
          const title=(time+item.title).replace(/\s+/g," ").trim();
          const label=title.length>31?title.slice(0,29)+"…":title;
          return `<rect x="${x+7}" y="${ey}" width="${colWidth-14}" height="16" rx="5" fill="${style.fill}" stroke="${style.stroke}" stroke-width="0.8"/><rect x="${x+7}" y="${ey}" width="4" height="16" rx="2" fill="${style.stroke}"/><text x="${x+17}" y="${ey+11.5}" font-family="Arial,sans-serif" font-size="10.5" font-weight="700" fill="${style.text}">${svgEscape(label)}</text>`;
        }).join("");
        const more=dayItems.length>4?`<text x="${x+10}" y="${y+116}" font-family="Arial,sans-serif" font-size="10" font-weight="700" fill="#52665a">+${dayItems.length-4} mais</text>`:"";
        return `<rect x="${x}" y="${y}" width="${colWidth}" height="${rowHeight}" fill="${inMonth?"#ffffff":"#f5f7f5"}" stroke="#d4ddd6" stroke-width="1"/>${inMonth?`<text x="${x+12}" y="${y+25}" font-family="Arial,sans-serif" font-size="20" font-weight="800" fill="${dateColor}">${day}</text>`:""}${eventsSvg}${more}`;
      }).join("");
      const legend=[["TREINO","#edf5ee","#639c72"],["JOGO","#d8efdf","#2b8a50"],["EVENTO","#eee7d8","#9a7840"],["FERIADO","#f8e3e1","#c94d45"],["ANIVERSÁRIO","#f8edcf","#c49328"]];
      const legendSvg=legend.map(([label,fill,stroke],index)=>{const x=520+index*205;return `<rect x="${x}" y="230" width="17" height="17" rx="5" fill="${fill}" stroke="${stroke}"/><text x="${x+26}" y="244" font-family="Arial,sans-serif" font-size="17" font-weight="700" fill="#263c2e">${label}</text>`;}).join("");
      const logo=emblemData?`<image href="${emblemData}" x="48" y="34" width="142" height="142" preserveAspectRatio="xMidYMid meet"/>`:`<circle cx="118" cy="104" r="67" fill="none" stroke="#d8eee0" stroke-width="3"/><text x="118" y="119" text-anchor="middle" font-family="Arial,sans-serif" font-size="48" font-weight="900" fill="#ffffff">SCP</text>`;
      const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <rect width="1600" height="1160" fill="#fdfefd"/>
        <rect width="1600" height="195" fill="#073b25"/>
        <path d="M0 166 Q430 80 810 180 T1600 150 V195 H0Z" fill="#0b5835" opacity=".8"/>
        ${logo}
        <path d="M218 34 V160" stroke="#b8d7c2" stroke-width="2"/>
        <text x="258" y="83" font-family="Arial,sans-serif" font-size="36" font-weight="800" fill="#ffffff">${svgEscape(clubName.length>38?clubName.slice(0,36)+"…":clubName)}</text>
        <text x="258" y="125" font-family="Arial,sans-serif" font-size="21" fill="#d6eadc">${svgEscape(teamName)}</text>
        <text x="258" y="157" font-family="Arial,sans-serif" font-size="15" font-weight="700" letter-spacing="2" fill="#b9d8c4">SOMOS NÚCLEO · CASTELO BRANCO</text>
        <rect x="1080" y="40" width="470" height="52" rx="26" fill="none" stroke="#c2e0cc" stroke-width="2"/>
        <text x="1315" y="74" text-anchor="middle" font-family="Arial,sans-serif" font-size="21" fill="#ffffff">${svgEscape(teamName)}</text>
        <rect x="1080" y="108" width="470" height="58" rx="29" fill="#ffffff"/>
        <text x="1315" y="147" text-anchor="middle" font-family="Arial,sans-serif" font-size="31" font-weight="900" fill="#0b4a2d">${svgEscape(monthName.charAt(0).toLocaleUpperCase("pt-PT")+monthName.slice(1))}</text>
        <text x="28" y="250" font-family="Arial,sans-serif" font-size="34" font-weight="900" fill="#101b14">Calendário Mensal</text>
        <path d="M470 218 V258" stroke="#879b8c" stroke-width="2"/>
        ${legendSvg}
        ${header}${cells}
        <path d="M28 1080 H580 M1020 1080 H1572" stroke="#17643e" stroke-width="2"/>
        <text x="800" y="1088" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" font-weight="700" fill="#233d2d">NÚCLEO SPORTING CP CASTELO BRANCO</text>
        <text x="800" y="1125" text-anchor="middle" font-family="Arial,sans-serif" font-size="12" fill="#718278">Calendário exportado da plataforma · ${new Date().toLocaleDateString("pt-PT")}</text>
      </svg>`;
      const svgBlob=new Blob([svg],{type:"image/svg+xml;charset=utf-8"});
      const svgUrl=URL.createObjectURL(svgBlob);
      try{
        const image=new Image();
        await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(new Error("Não foi possível preparar a imagem."));image.src=svgUrl;});
        const canvas=document.createElement("canvas");canvas.width=width*2;canvas.height=height*2;
        const context=canvas.getContext("2d");if(!context)throw new Error("O navegador não permite criar a imagem.");
        context.scale(2,2);context.drawImage(image,0,0,width,height);
        const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Não foi possível gerar o PNG.")),"image/png"));
        const pngUrl=URL.createObjectURL(png);const link=document.createElement("a");link.href=pngUrl;link.download=`calendario-${year}-${String(month+1).padStart(2,"0")}.png`;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(pngUrl);
      }catch(renderError){
        const link=document.createElement("a");link.href=svgUrl;link.download=`calendario-${year}-${String(month+1).padStart(2,"0")}.svg`;document.body.appendChild(link);link.click();link.remove();
        console.warn("Exportação PNG indisponível; foi descarregada a versão SVG.",renderError);
      }finally{URL.revokeObjectURL(svgUrl);}
    }catch(error){
      console.error("Erro ao exportar calendário:",error);
      window.alert("Não foi possível exportar o calendário. Tenta novamente.");
    }finally{setExporting(false);}
  };
  const openEdit=(event:CalendarEvent)=>{setEditing(event.id);setDraft({title:event.title,description:event.description??"",event_type:event.event_type,event_date:event.event_date,start_time:event.start_time?.slice(0,5)??"",end_time:event.end_time?.slice(0,5)??"",location:event.location??""});setFormOpen(true);};

  return <div className="content calendar-management">
    <header className="calendar-heading"><div className="calendar-heading-copy"><span className="eyebrow">AGENDA · NÚCLEO</span><h2>Calendário geral</h2><p>Jogos, treinos, aniversários, reuniões, jantares, convívios e todos os eventos da equipa.</p></div><div className="calendar-actions"><button className="secondary-button" type="button" onClick={()=>void exportMonthlyCalendar()} disabled={exporting||loading}><span aria-hidden="true">↓</span> {exporting?"A preparar imagem…":"Exportar imagem"}</button>{canManage&&<button className="primary-button" type="button" onClick={()=>{setEditing(null);setDraft(emptyDraft());setFormOpen(true);}}><span aria-hidden="true">＋</span> Novo evento</button>}</div></header>
    <div className="calendar-toolbar"><div className="calendar-month-switch"><button className="calendar-nav-arrow" aria-label="Mês anterior" type="button" onClick={()=>setCursor(new Date(cursor.getFullYear(),cursor.getMonth()-1,1))}>‹</button><strong>{monthLabel(cursor)}</strong><button className="calendar-nav-arrow" aria-label="Mês seguinte" type="button" onClick={()=>setCursor(new Date(cursor.getFullYear(),cursor.getMonth()+1,1))}>›</button><button className="calendar-today-button" type="button" onClick={()=>setCursor(new Date())}>Hoje</button></div><div className="calendar-filters"><select value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}><option value="all">Todos os eventos</option><option value="match">Jogos</option><option value="training">Treinos</option><option value="holiday">Feriados</option><option value="birthday">Aniversários</option><option value="meeting">Reuniões</option><option value="dinner">Jantares</option><option value="social">Convívios</option><option value="other">Outros</option></select><div className="calendar-view-switch"><button type="button" className={view==="month"?"active":""} onClick={()=>setView("month")}>Mês</button><button type="button" className={view==="list"?"active":""} onClick={()=>setView("list")}>Lista</button></div></div></div>
    {error&&<p className="form-error" role="alert">{error}</p>}{notice&&<p className="form-success" role="status">{notice}</p>}
    {loading?<div className="empty-state">A carregar calendário…</div>:view==="month"?<div className="calendar-month-grid"><div className="calendar-weekdays">{["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"].map(day=><span key={day}>{day}</span>)}</div>{days.map(day=>{const key=day.toLocaleDateString("sv-SE");const dayItems=filtered.filter(item=>item.date===key);return <article key={key} className={["calendar-day",day.getMonth()!==cursor.getMonth()?"is-outside":"",key===today()?"is-today":"",dayItems.some(item=>item.source==="holiday")?"has-holiday":"",dayItems.some(item=>item.source==="birthday")?"has-birthday":""].filter(Boolean).join(" ")}><strong>{day.getDate()}</strong><div>{dayItems.map(item=><span key={item.source+item.id} className={"calendar-event-chip calendar-"+item.type} title={item.title}>{item.time?item.time+" · ":""}{item.title}</span>)}</div></article>})}</div>:<div className="calendar-event-list">{filtered.map(item=><article id={item.source==="event"?"notification-calendar-"+item.id:undefined} key={item.source+item.id} className="calendar-event-row"><time><strong>{new Date(item.date+"T12:00:00").getDate()}</strong><span>{new Date(item.date+"T12:00:00").toLocaleDateString("pt-PT",{month:"short"})}</span><small>{dateLabel(item.date)}</small></time><div><span className={"calendar-event-type calendar-"+item.type}>{item.source==="match"?"JOGO":item.source==="training"?"TREINO":item.source==="holiday"?(item.detail.includes("municipal")?"FERIADO MUNICIPAL":"FERIADO NACIONAL"):item.source==="birthday"?"ANIVERSÁRIO":EVENT_TYPES.find(type=>type[0]===item.type)?.[1].toUpperCase()??"EVENTO"}</span><h3>{item.title}</h3>{item.time&&<span>{item.time}{item.endTime?" – "+item.endTime:""}</span>}{item.location&&<span> · {item.location}</span>}{item.detail&&<p>{item.detail}</p>}</div>{item.source==="event"&&canManage&&<div className="calendar-row-actions"><button type="button" onClick={()=>{const event=events.find(value=>value.id===item.id);if(event)openEdit(event);}}>Editar</button><button type="button" onClick={()=>void removeEvent(item.id)}>Eliminar</button></div>}</article>)}</div>}
    {!loading&&filtered.length===0&&<div className="empty-state">Não existem eventos neste filtro.</div>}
    {formOpen&&<div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setFormOpen(false);}}><section className="staff-modal calendar-event-modal" role="dialog" aria-modal="true" aria-labelledby="calendar-event-title"><div className="modal-heading"><div><span className="eyebrow">AGENDA · EVENTO PERSONALIZADO</span><h2 id="calendar-event-title">{editing?"Editar evento":"Adicionar evento"}</h2></div><button className="icon-button" type="button" onClick={()=>setFormOpen(false)} disabled={saving}>×</button></div><form onSubmit={e=>void saveEvent(e)}><div className="form-grid"><label><span>Nome do evento *</span><input value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})} required maxLength={120}/></label><label><span>Tipo</span><select value={draft.event_type} onChange={e=>setDraft({...draft,event_type:e.target.value})}>{EVENT_TYPES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label><span>Data</span><input type="date" value={draft.event_date} onChange={e=>setDraft({...draft,event_date:e.target.value})} required/></label><label><span>Local</span><input value={draft.location} onChange={e=>setDraft({...draft,location:e.target.value})} placeholder="Local do evento"/></label><label><span>Hora de início</span><input type="time" value={draft.start_time} onChange={e=>setDraft({...draft,start_time:e.target.value})}/></label><label><span>Hora de fim</span><input type="time" value={draft.end_time} onChange={e=>setDraft({...draft,end_time:e.target.value})}/></label></div><label className="calendar-description-field"><span>Descrição / informações</span><textarea rows={4} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})} placeholder="Detalhes, participantes, notas…"/></label><div className="modal-actions"><button className="secondary-button" type="button" onClick={()=>setFormOpen(false)} disabled={saving}>Cancelar</button><button className="primary-button" type="submit" disabled={saving}>{saving?"A guardar…":"Guardar evento"}</button></div></form></section></div>}
  </div>;
}

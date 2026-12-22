import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAutoDismissMessage } from "./lib/useAutoDismissMessage";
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
const internationalSportsDays = (year: number): CalendarItem[] => [
  {id:"international-coaches-day-"+year,title:"Dia Internacional dos Treinadores",type:"holiday",date:year+"-09-25",time:"",endTime:"",location:"",detail:"Dia Internacional dos Treinadores · Global Coaches Day (ICCE)",source:"holiday"},
  {id:"olympic-day-"+year,title:"Dia Olímpico · celebração dos atletas",type:"holiday",date:year+"-06-23",time:"",endTime:"",location:"",detail:"Dia Olímpico · celebração mundial do desporto e dos atletas (Comité Olímpico Internacional)",source:"holiday"}
];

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

export function CalendarManagement({ canManage, canExport = false, initialEventId }: { canManage: boolean; canExport?: boolean; initialEventId?: string }) {
  const [events,setEvents] = useState<CalendarEvent[]>([]);
  const [matches,setMatches] = useState<MatchRow[]>([]);
  const [trainings,setTrainings] = useState<TrainingRow[]>([]);
  const [participants,setParticipants] = useState<ParticipantRow[]>([]);
  const [clubs,setClubs] = useState<ClubRow[]>([]);
  const [pavilions,setPavilions] = useState<PavilionRow[]>([]);
  const [birthdays,setBirthdays] = useState<BirthdayRow[]>([]);
  const [loading,setLoading] = useState(true);
  const [exporting,setExporting] = useState(false);
  const [error,setError] = useState("");
  const [notice, setNotice] = useAutoDismissMessage();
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
    const pavilionLocalityMap=new Map(pavilions.map(pavilion=>[pavilion.id,pavilion.city??""]));
    const participantMap=new Map(participants.map(participant=>[participant.id,participant.club_id]));

    return [
      ...events.map(event=>({id:event.id,title:event.title,type:event.event_type,date:event.event_date,time:event.start_time?.slice(0,5)??"",endTime:event.end_time?.slice(0,5)??"",location:event.location??"",detail:event.description??"",source:"event" as const})),
      ...matches.map(match=>{const opponentId=match.home_is_own_team?(match.match_type==="friendly"?match.opponent_club_id:participantMap.get(match.away_participant_id??"")):(match.match_type==="friendly"?match.opponent_club_id:participantMap.get(match.home_participant_id??""));const opponent=clubMap.get(opponentId??"")??"Adversário";const locality=pavilionLocalityMap.get(match.pavilion_id??"");return {id:match.id,title:"vs "+opponent+(locality?" ("+locality+")":""),type:"match",date:match.match_date??"",time:match.kickoff_time?.slice(0,5)??"",endTime:"",location:"",detail:"",source:"match" as const};}),
      ...trainings.map(session=>({id:session.id,title:"Treino #"+(session.session_number??"—"),type:"training",date:session.session_date,time:session.start_time?.slice(0,5)??"",endTime:session.end_time?.slice(0,5)??"",location:"",detail:"",source:"training" as const})),
      ...[-1,0,1].flatMap(offset=>{const year=cursor.getFullYear()+offset;const leap=year%4===0&&(year%100!==0||year%400===0);const people:CalendarItem[]=birthdays.filter(person=>person.birth_date&&year>=Number(person.birth_date.slice(0,4))).map(person=>{const birth=new Date(person.birth_date+"T12:00:00");const month=birth.getMonth()+1;const originalDay=birth.getDate();const day=month===2&&originalDay===29&&!leap?28:originalDay;const age=year-birth.getFullYear();const date=year+"-"+String(month).padStart(2,"0")+"-"+String(day).padStart(2,"0");return {id:"birthday-"+person.person_type+"-"+person.person_id+"-"+year,title:"Aniversário · "+person.display_name+" · "+age+" anos",type:"birthday",date,time:"",endTime:"",location:"",detail:person.person_type==="staff"?"Aniversário de elemento do Staff":"Aniversário de atleta",source:"birthday" as const};});const nucleoAge=year-1992;if(year>=1992)people.push({id:"birthday-nucleo-"+year,title:"Aniversário do Núcleo · "+nucleoAge+" anos",type:"birthday",date:year+"-11-07",time:"",endTime:"",location:"",detail:"Fundação do Núcleo Sporting CP Castelo Branco · 07/11/1992",source:"birthday"});return people;}),
      ...[-1,0,1].flatMap(offset=>portugueseHolidays(cursor.getFullYear()+offset)),
      ...[-1,0,1].flatMap(offset=>internationalSportsDays(cursor.getFullYear()+offset))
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
    if(!canExport||loading||exporting)return;
    setExporting(true);
    try{
      const year=cursor.getFullYear(),month=cursor.getMonth(),monthName=monthLabel(cursor);
      const {data:settings}=await supabase.from("platform_settings").select("team_name").eq("singleton",true).maybeSingle();
      const teamName=settings?.team_name||"Calendário desportivo";
      let emblemData="";
      try{
        const {data:path}=await supabase.rpc("get_platform_club_emblem_path");
        if(path){
          const {data:url}=supabase.storage.from("platform-branding").getPublicUrl(path);
          const response=await fetch(url.publicUrl);
          if(response.ok)emblemData=await blobDataUrl(await response.blob());
        }
      }catch(error){console.warn("Não foi possível carregar o emblema para a exportação.",error);}
      const width=2200,margin=36,gridTop=350,gridWidth=width-margin*2,colWidth=gridWidth/7;
      const daysInMonth=new Date(year,month+1,0).getDate(),offset=new Date(year,month,1).getDay();
      const palette:Record<string,{fill:string;stroke:string;text:string;label:string;icon:string}>={
        match:{fill:"#e1f4d9",stroke:"#169b45",text:"#102b18",label:"JOGO",icon:"ball"},
        training:{fill:"#dceeff",stroke:"#1765d1",text:"#102c55",label:"TREINO",icon:"whistle"},
        holiday:{fill:"#ffe2df",stroke:"#e12620",text:"#9b1713",label:"FERIADO",icon:"calendar"},
        birthday:{fill:"#fff0cf",stroke:"#c18a19",text:"#75500c",label:"ANIVERSÁRIO",icon:"cake"},
        meeting:{fill:"#f0ddff",stroke:"#8219dc",text:"#481078",label:"REUNIÃO",icon:"users"},
        dinner:{fill:"#f0ddff",stroke:"#8219dc",text:"#481078",label:"JANTAR",icon:"utensils"},
        social:{fill:"#f0ddff",stroke:"#8219dc",text:"#481078",label:"CONVÍVIO",icon:"party"},
        other:{fill:"#f0ddff",stroke:"#8219dc",text:"#481078",label:"EVENTO",icon:"calendar-star"}
      };
      const iconArtwork:Record<string,string>={
        ball:'<circle cx="24" cy="24" r="17" fill="none" stroke="currentColor" stroke-width="2.8"/><path d="m24 13 7 5-3 8h-8l-3-8 7-5Zm-7 5-7-2m18 2 7-2m-14 8-5 8m9-8 5 8m-9-18 2-6m7 11 5 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/>',
        whistle:'<path d="M9 19h15a8 8 0 1 1-8 8v-3H9a4 4 0 0 1 0-8Zm15 0v-5h7l4 5-4 5h-7" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24" cy="27" r="3" fill="none" stroke="currentColor" stroke-width="2.4"/>',
        calendar:'<rect x="8" y="10" width="32" height="29" rx="4" fill="none" stroke="currentColor" stroke-width="2.8"/><path d="M15 7v7m18-7v7M8 18h32m-24 8h5m5 0h5m-15 7h5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>',
        cake:'<path d="M10 24h28v15H10zM7 39h34M14 24v-5a4 4 0 0 1 8 0v5m6 0v-5a4 4 0 0 1 8 0v5M18 7v5m14-5v5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M18 12c-3-3 3-4 0-7m14 7c-3-3 3-4 0-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
        users:'<circle cx="18" cy="17" r="6" fill="none" stroke="currentColor" stroke-width="2.8"/><circle cx="33" cy="19" r="5" fill="none" stroke="currentColor" stroke-width="2.8"/><path d="M6 38v-3a12 12 0 0 1 24 0v3H6Zm25-12a9 9 0 0 1 9 9v3h-7" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>',
        utensils:'<path d="M13 7v13m-5-13v8a5 5 0 0 0 10 0V7m-5 13v19M31 7v32m0-32c8 5 8 16 0 19" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>',
        party:'<path d="m10 36 8-24 8 24H10Zm16-1 7-19 7 19H26Z" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linejoin="round"/><path d="M7 8v4m-2-2h4m27-4v5m-2-2h4M24 7v3" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>',
        "calendar-star":'<rect x="7" y="10" width="34" height="29" rx="4" fill="none" stroke="currentColor" stroke-width="2.8"/><path d="M15 7v7m18-7v7M7 18h34" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><path d="m24 23 2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7L24 23Z" fill="currentColor"/>'
      };
      const monthItems=items.filter(item=>{const d=new Date(item.date+"T12:00:00");return d.getFullYear()===year&&d.getMonth()===month;});
      const grouped=new Map<number,CalendarItem[]>();
      monthItems.forEach(item=>{const day=Number(item.date.slice(8,10));grouped.set(day,[...(grouped.get(day)??[]),item]);});
      const wrap=(value:string,max:number)=>{
        const words=value.replace(/\\s+/g," ").trim().split(" ");
        const lines:string[]=[];let line="";
        for(const word of words){const next=line?line+" "+word:word;if(next.length>max&&line){lines.push(line);line=word;}else line=next;}
        if(line)lines.push(line);
        return lines.length?lines:[""];
      };
      const escapeText=(value:string)=>svgEscape(value);
      const dayLayouts=Array.from({length:42},(_,index)=>{
        const day=index-offset+1,row=Math.floor(index/7),col=index%7,x=margin+col*colWidth;
        const inMonth=day>=1&&day<=daysInMonth;
        const dayItems=inMonth?(grouped.get(day)??[]):[];
        const cards=dayItems.map(item=>{
          const style=palette[item.type]??palette.other;
          const titleLines=wrap(item.title,20);
          const metadata=[item.time?(item.endTime?item.time+" – "+item.endTime:item.time):"",...(item.source==="event"?[item.location,item.detail]:[])].filter(Boolean).join(" · ");
          const metaLines=metadata?wrap(metadata,25):[];
          const cardHeight=52+titleLines.length*20+(metaLines.length?6+metaLines.length*17:0);
          return {item,style,titleLines,metaLines,cardHeight};
        });
        const contentHeight=cards.reduce((sum,card)=>sum+card.cardHeight+8,0);
        return {day,row,col,x,inMonth,cards,contentHeight};
      });
      const weekHeights=Array.from({length:6},(_,row)=>Math.max(140,...dayLayouts.filter(day=>day.row===row).map(day=>day.contentHeight+46)));
      const weekTops:number[]=[];let totalGridHeight=0;
      weekHeights.forEach(height=>{weekTops.push(gridTop+totalGridHeight);totalGridHeight+=height;});
      const weekdays=["DOM","SEG","TER","QUA","QUI","SEX","SÁB"];
      const header=weekdays.map((day,index)=>{const x=margin+index*colWidth;return `<rect x="${x}" y="306" width="${colWidth}" height="54" fill="#e7e7e9" stroke="#d1d1d4" stroke-width="1"/><text x="${x+colWidth/2}" y="342" text-anchor="middle" font-family="Arial,sans-serif" font-size="25" font-weight="900" fill="#4a4a4d">${day}</text>`;}).join("");
      const cells=dayLayouts.map(layout=>{
        const {day,row,x,inMonth,cards}=layout;
        const y=weekTops[row],height=weekHeights[row];
        const dateColor="#111111";
        let cardY=y+39;
        const eventsSvg=cards.map(({item,style,titleLines,metaLines,cardHeight})=>{
          const cardX=x+9,cardWidth=colWidth-18;
          const titleSvg=titleLines.map((line,i)=>`<text x="${cardX+59}" y="${cardY+39+i*20}" font-family="Arial,sans-serif" font-size="16" font-weight="800" fill="${style.text}">${escapeText(line)}</text>`).join("");
          const metaStart=cardY+43+titleLines.length*20+2;
          const metaSvg=metaLines.map((line,i)=>`<text x="${cardX+59}" y="${metaStart+i*17}" font-family="Arial,sans-serif" font-size="13" font-weight="600" fill="${style.text}">${escapeText(line)}</text>`).join("");
          const categoryLabel=item.source==="holiday"&&(item.detail.includes("Dia Internacional")||item.detail.includes("Dia Olímpico"))?"DIA INTERNACIONAL":style.label;
          const category=`<text x="${cardX+59}" y="${cardY+20}" font-family="Arial,sans-serif" font-size="10" font-weight="900" letter-spacing="1.2" fill="${style.stroke}">${categoryLabel}</text>`;
          const icon=`<rect x="${cardX+10}" y="${cardY+13}" width="38" height="38" rx="12" fill="${style.stroke}" fill-opacity=".12"/><svg x="${cardX+13}" y="${cardY+16}" width="32" height="32" viewBox="0 0 48 48" style="color:${style.stroke}">${iconArtwork[style.icon]??iconArtwork["calendar-star"]}</svg>`;
          const result=`<rect x="${cardX}" y="${cardY}" width="${cardWidth}" height="${cardHeight}" rx="14" fill="${style.fill}" stroke="${style.stroke}" stroke-opacity=".2" stroke-width="1.2"/><rect x="${cardX}" y="${cardY+10}" width="4" height="${cardHeight-20}" rx="2" fill="${style.stroke}"/>${icon}${category}${titleSvg}${metaSvg}`;
          cardY+=cardHeight+8;
          return result;
        }).join("");
        return `<rect x="${x}" y="${y}" width="${colWidth}" height="${height}" fill="${inMonth?"#ffffff":"#f5f7f5"}" stroke="#d4ddd6" stroke-width="1.2"/>${inMonth?`<text x="${x+13}" y="${y+29}" font-family="Arial,sans-serif" font-size="22" font-weight="900" fill="${dateColor}">${day}</text>`:""}${eventsSvg}`;
      }).join("");
      const legend=[["TREINO","#dceeff","#1765d1"],["JOGO","#e1f4d9","#169b45"],["EVENTO","#f0ddff","#8219dc"],["FERIADO","#ffe2df","#e12620"],["ANIVERSÁRIO","#fff0cf","#c18a19"]];
      const legendSvg=legend.map(([label,fill,stroke],index)=>{const x=820+index*260;return `<rect x="${x}" y="245" width="22" height="22" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="2"/><text x="${x+33}" y="264" font-family="Arial,sans-serif" font-size="21" font-weight="800" fill="#263c2e">${label}</text>`;}).join("");
      const logo=emblemData?`<image href="${emblemData}" x="48" y="35" width="170" height="170" preserveAspectRatio="xMidYMid meet"/>`:`<circle cx="133" cy="120" r="78" fill="none" stroke="#d8eee0" stroke-width="3"/><text x="133" y="137" text-anchor="middle" font-family="Arial,sans-serif" font-size="54" font-weight="900" fill="#ffffff">SCP</text>`;
      const height=gridTop+totalGridHeight+100;
      const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <rect width="${width}" height="${height}" fill="#fdfefd"/>
        <rect width="${width}" height="220" fill="#073b25"/>
        <path d="M0 184 Q520 90 1040 190 T2200 165 V220 H0Z" fill="#0b5835" opacity=".8"/>
        ${logo}
        <path d="M250 36 V184" stroke="#b8d7c2" stroke-width="2"/>
        <text x="295" y="112" font-family="Arial,sans-serif" font-size="58" font-weight="900" fill="#ffffff">Núcleo Sporting CP Castelo Branco</text>
        <text x="295" y="160" font-family="Arial,sans-serif" font-size="25" fill="#d6eadc">SOMOS NÚCLEO · CASTELO BRANCO</text>
        <rect x="1600" y="48" width="550" height="58" rx="29" fill="none" stroke="#c2e0cc" stroke-width="2"/>
        <text x="1875" y="85" text-anchor="middle" font-family="Arial,sans-serif" font-size="23" fill="#ffffff">${svgEscape(teamName)}</text>
        <rect x="1600" y="125" width="550" height="65" rx="32" fill="#ffffff"/>
        <text x="1875" y="168" text-anchor="middle" font-family="Arial,sans-serif" font-size="35" font-weight="900" fill="#0b4a2d">${svgEscape(monthName.charAt(0).toLocaleUpperCase("pt-PT")+monthName.slice(1))}</text>
        <text x="36" y="278" font-family="Arial,sans-serif" font-size="40" font-weight="900" fill="#101b14">Calendário Mensal</text>
        <path d="M710 238 V284" stroke="#879b8c" stroke-width="2"/>
        ${legendSvg}
        ${header}${cells}
        <path d="M36 ${height-66} H790 M1410 ${height-66} H2164" stroke="#17643e" stroke-width="2"/>
        <text x="1100" y="${height-57}" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="800" fill="#233d2d">Núcleo Sporting CP Castelo Branco</text>
        <text x="1100" y="${height-25}" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" fill="#718278">Calendário exportado da plataforma · ${new Date().toLocaleDateString("pt-PT")}</text>
      </svg>`;
      const svgBlob=new Blob([svg],{type:"image/svg+xml;charset=utf-8"}),svgUrl=URL.createObjectURL(svgBlob);
      try{
        const image=new Image();
        await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(new Error("Não foi possível preparar a imagem."));image.src=svgUrl;});
        const exportScale=3;const canvas=document.createElement("canvas");canvas.width=Math.round(width*exportScale);canvas.height=Math.round(height*exportScale);
        const context=canvas.getContext("2d");if(!context)throw new Error("O navegador não permite criar a imagem.");
        context.scale(exportScale,exportScale);context.drawImage(image,0,0,width,height);
        const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Não foi possível gerar o PNG.")),"image/png"));
        const pngUrl=URL.createObjectURL(png),link=document.createElement("a");link.href=pngUrl;link.download=`calendario-${year}-${String(month+1).padStart(2,"0")}.png`;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(pngUrl);
      }catch(renderError){
        const link=document.createElement("a");link.href=svgUrl;link.download=`calendario-${year}-${String(month+1).padStart(2,"0")}.svg`;document.body.appendChild(link);link.click();link.remove();
        console.warn("Exportação PNG indisponível; foi descarregada a versão SVG.",renderError);
      }finally{URL.revokeObjectURL(svgUrl);}
    }catch(error){console.error("Erro ao exportar calendário:",error);window.alert("Não foi possível exportar o calendário. Tenta novamente.");}
    finally{setExporting(false);}
  };
  const exportSeasonCalendar = async () => {
    if (!canExport || loading || exporting) return;
    setExporting(true);
    try {
      const startYear = cursor.getMonth() >= 6 ? cursor.getFullYear() : cursor.getFullYear() - 1;
      const endYear = startYear + 1;
      const startDate = startYear + "-08-01";
      const endDate = endYear + "-07-31";
      const seasonItems = items.filter(item => item.date >= startDate && item.date <= endDate);
      // Aniversários e feriados não definem os limites do calendário da época.
      const activityItems = seasonItems.filter(item => item.source !== "birthday" && item.source !== "holiday");
      if (!activityItems.length) {
        window.alert("Não existem jogos, treinos ou eventos nesta época para exportar.");
        return;
      }
      const firstActivity = activityItems.reduce((first, item) => item.date < first ? item.date : first, activityItems[0].date);
      const lastActivity = activityItems.reduce((last, item) => item.date > last ? item.date : last, activityItems[0].date);
      const firstMonth = new Date(Number(firstActivity.slice(0, 4)), Number(firstActivity.slice(5, 7)) - 1, 1);
      const lastMonth = new Date(Number(lastActivity.slice(0, 4)), Number(lastActivity.slice(5, 7)) - 1, 1);
      const monthCount = (lastMonth.getFullYear() - firstMonth.getFullYear()) * 12 + lastMonth.getMonth() - firstMonth.getMonth() + 1;
      const monthSections = Array.from({ length: monthCount }, (_, index) => {
        const monthDate = new Date(firstMonth.getFullYear(), firstMonth.getMonth() + index, 1);
        const monthItems = seasonItems.filter(item => {
          const date = new Date(item.date + "T12:00:00");
          return date.getFullYear() === monthDate.getFullYear() && date.getMonth() === monthDate.getMonth();
        });
        return { title: monthDate.toLocaleDateString("pt-PT", { month: "long", year: "numeric" }), items: monthItems };
      });

      const typeInfo = (item: CalendarItem) => {
        if (item.source === "match") return { label: "JOGO", color: "#168447" };
        if (item.source === "training") return { label: "TREINO", color: "#27745a" };
        if (item.source === "holiday") return { label: "FERIADO", color: "#b65b42" };
        if (item.source === "birthday") return { label: "ANIVERSÁRIO", color: "#a47718" };
        const label = EVENT_TYPES.find(type => type[0] === item.type)?.[1] ?? "Evento";
        return { label: label.toLocaleUpperCase("pt-PT"), color: "#536c5d" };
      };
      const pageWidth = 842, pageHeight = 595, left = 42, right = 800;
      const pages: string[][] = [];
      let commands: string[] = [];
      const pdfColor = (hex: string) => {
        const value = hex.replace("#", "");
        return [0, 2, 4].map(index => (parseInt(value.slice(index, index + 2), 16) / 255).toFixed(3)).join(" ");
      };
      const pdfText = (value: string) => Array.from(value.normalize("NFC")).map(char => {
        const code = char.codePointAt(0) ?? 32;
        const replacements: Record<number, number> = {
          8364:128,8218:130,402:131,8222:132,8230:133,8224:134,8225:135,710:136,8240:137,
          352:138,8249:139,338:140,381:142,8216:145,8217:146,8220:147,8221:148,8226:149,
          8211:150,8212:151,732:152,8482:153,353:154,8250:155,339:156,382:158,376:159
        };
        return (replacements[code] ?? (code <= 255 ? code : 63)).toString(16).padStart(2, "0");
      }).join("").toUpperCase();
      const text = (value: string, x: number, y: number, size: number, color = "#173c29", bold = false) => {
        commands.push("BT /" + (bold ? "F2" : "F1") + " " + size + " Tf " + pdfColor(color) + " rg 1 0 0 1 " + x.toFixed(2) + " " + y.toFixed(2) + " Tm <" + pdfText(value) + "> Tj ET");
      };
      const rect = (x: number, y: number, w: number, h: number, fill: string) => {
        commands.push(pdfColor(fill) + " rg " + x + " " + y + " " + w + " " + h + " re f");
      };
      let logoBytes: Uint8Array | null = null;
      let logoWidth = 0, logoHeight = 0;
      try {
        const { data: emblemPath, error: emblemError } = await supabase.rpc("get_platform_club_emblem_path");
        if (!emblemError && emblemPath) {
          const { data: emblemUrl } = supabase.storage.from("platform-branding").getPublicUrl(emblemPath);
          const response = await fetch(emblemUrl.publicUrl);
          if (response.ok) {
            const image = new Image();
            image.src = await blobDataUrl(await response.blob());
            await new Promise<void>((resolve, reject) => {
              if (image.complete && image.naturalWidth) resolve();
              else { image.onload = () => resolve(); image.onerror = () => reject(new Error("Emblema indisponível")); }
            });
            // Compor o emblema sobre o mesmo verde do cabeçalho para preservar
            // transparências sem as converter num retângulo preto no PDF.
            const logoCanvasSize = 240;
            const canvas = document.createElement("canvas");
            canvas.width = logoCanvasSize;
            canvas.height = logoCanvasSize;
            const context = canvas.getContext("2d");
            if (context) {
              context.fillStyle = "#073b25";
              context.fillRect(0, 0, logoCanvasSize, logoCanvasSize);
              const padding = 12;
              const scale = Math.min((logoCanvasSize - padding * 2) / image.naturalWidth, (logoCanvasSize - padding * 2) / image.naturalHeight);
              const drawWidth = image.naturalWidth * scale;
              const drawHeight = image.naturalHeight * scale;
              context.drawImage(image, (logoCanvasSize - drawWidth) / 2, (logoCanvasSize - drawHeight) / 2, drawWidth, drawHeight);
              const jpeg = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Não foi possível preparar o emblema.")), "image/jpeg", 0.94));
              logoBytes = new Uint8Array(await jpeg.arrayBuffer());
              logoWidth = logoCanvasSize;
              logoHeight = logoCanvasSize;
            }
          }
        }
      } catch (logoError) {
        console.warn("Não foi possível incluir o logótipo no calendário anual.", logoError);
      }
      const beginPage = (monthTitle: string, pageNumber: number, continuation = false) => {
        commands = [];
        rect(0, 0, pageWidth, pageHeight, "#f3f7f4");
        rect(0, pageHeight - 112, pageWidth, 112, "#073b25");
        rect(0, pageHeight - 116, pageWidth, 4, "#78bd8b");
        if (logoBytes) commands.push("q 58 0 0 58 42 " + (pageHeight - 83) + " cm /Logo Do Q");
        else {
          rect(42, pageHeight - 82, 52, 52, "#ffffff");
          text("SCP", 51, pageHeight - 61, 15, "#0b5633", true);
        }
        text("NÚCLEO SPORTING CP CASTELO BRANCO", 116, pageHeight - 43, 16, "#ffffff", true);
        text("CALENDÁRIO DA ÉPOCA " + startYear + "/" + endYear, 116, pageHeight - 66, 10, "#cce5d4");
        text("AGENDA OFICIAL · EQUIPA", 116, pageHeight - 87, 7, "#a9d2b7", true);
        text(monthTitle.toLocaleUpperCase("pt-PT") + (continuation ? " · CONTINUAÇÃO" : ""), left, pageHeight - 151, 22, "#0b5633", true);
        text("Jogos, treinos, eventos, feriados e aniversários", left, pageHeight - 172, 9, "#607568");
        rect(left, pageHeight - 194, right - left, 1, "#c8d8ce");
        rect(left, pageHeight - 222, right - left, 22, "#e5eee8");
        text("DATA", left + 9, pageHeight - 215, 7, "#476454", true);
        text("HORA", left + 112, pageHeight - 215, 7, "#476454", true);
        text("TIPO", left + 174, pageHeight - 215, 7, "#476454", true);
        text("DESCRIÇÃO / LOCAL", left + 270, pageHeight - 215, 7, "#476454", true);
        rect(left, 39, right - left, 1, "#c8d8ce");
        text("NÚCLEO SPORTING CP CASTELO BRANCO · DESDE 1992", left, 24, 7, "#607568", true);
        text("PÁGINA " + pageNumber, right - 60, 24, 7, "#607568");
      };
      const finishPage = () => { pages.push(commands); };
      let pageNumber = 0;
      for (const section of monthSections) {
        pageNumber++;
        beginPage(section.title, pageNumber);
        let y = pageHeight - 237;
        if (!section.items.length) {
          rect(left, y - 25, right - left, 28, "#ffffff");
          text("Sem registos neste mês.", left + 10, y - 10, 9, "#718278");
        } else {
          for (const [index, item] of section.items.entries()) {
            const date = new Date(item.date + "T12:00:00").toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric" });
            const info = typeInfo(item);
            const description = [item.title, item.location, item.detail].filter(Boolean).join(" · ");
            const words = description.split(/\s+/);
            const wrapped: string[] = [];
            let currentLine = "";
            words.forEach(word => {
              const candidate = currentLine ? currentLine + " " + word : word;
              if (candidate.length > 66 && currentLine) { wrapped.push(currentLine); currentLine = word; }
              else currentLine = candidate;
            });
            if (currentLine) wrapped.push(currentLine);
            const rowHeight = Math.max(31, wrapped.length * 11 + 12);
            if (y - rowHeight < 49) {
              finishPage();
              pageNumber++;
              beginPage(section.title, pageNumber, true);
              y = pageHeight - 237;
            }
            if (index % 2 === 0) rect(left, y - rowHeight + 4, right - left, rowHeight, "#ffffff");
            rect(left, y - rowHeight + 4, 3, rowHeight, info.color);
            text(date, left + 10, y - 10, 8, "#173c29", true);
            text(item.time || "—", left + 112, y - 10, 8, "#42564a");
            text(info.label, left + 174, y - 10, 7, info.color, true);
            wrapped.slice(0, 4).forEach((line, lineIndex) => text(line.trim(), left + 270, y - 10 - lineIndex * 11, 8, "#173c29"));
            y -= rowHeight;
          }
        }
        finishPage();
      }

      const encoder = new TextEncoder();
      const ascii = (value: string) => encoder.encode(value);
      const concatBytes = (parts: Uint8Array[]) => {
        const length = parts.reduce((sum, part) => sum + part.length, 0);
        const result = new Uint8Array(length);
        let offset = 0;
        parts.forEach(part => { result.set(part, offset); offset += part.length; });
        return result;
      };
      const objects: Uint8Array[] = [];
      const addObject = (value: Uint8Array | string) => {
        objects.push(typeof value === "string" ? ascii(value) : value);
        return objects.length;
      };
      const catalogId = addObject("<< /Type /Catalog /Pages 2 0 R >>");
      const pagesId = addObject("");
      const fontRegularId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
      const fontBoldId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
      let logoObjectId = 0;
      if (logoBytes && logoWidth > 0 && logoHeight > 0) {
        const prefix = ascii("<< /Type /XObject /Subtype /Image /Width " + logoWidth + " /Height " + logoHeight + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + logoBytes.length + " >>\nstream\n");
        const suffix = ascii("\nendstream");
        logoObjectId = addObject(concatBytes([prefix, logoBytes, suffix]));
      }
      const pageIds: number[] = [];
      pages.forEach(pageCommands => {
        const stream = pageCommands.join("\n");
        const contentBytes = ascii(stream);
        const contentId = addObject(concatBytes([ascii("<< /Length " + contentBytes.length + " >>\nstream\n"), contentBytes, ascii("\nendstream")]));
        const xObjectResource = logoObjectId ? " /XObject << /Logo " + logoObjectId + " 0 R >>" : "";
        const pageId = addObject("<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 " + pageWidth + " " + pageHeight + "] /Resources << /Font << /F1 " + fontRegularId + " 0 R /F2 " + fontBoldId + " 0 R >>" + xObjectResource + " >> /Contents " + contentId + " 0 R >>");
        pageIds.push(pageId);
      });
      objects[pagesId - 1] = ascii("<< /Type /Pages /Kids [" + pageIds.map(id => id + " 0 R").join(" ") + "] /Count " + pageIds.length + " >>");
      const fileParts: Uint8Array[] = [ascii("%PDF-1.4\n%âãÏÓ\n")];
      const offsets = [0];
      let byteLength = fileParts[0].length;
      objects.forEach((object, index) => {
        offsets.push(byteLength);
        const part = concatBytes([ascii((index + 1) + " 0 obj\n"), object, ascii("\nendobj\n")]);
        fileParts.push(part);
        byteLength += part.length;
      });
      const xrefOffset = byteLength;
      let xref = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
      offsets.slice(1).forEach(offset => { xref += String(offset).padStart(10, "0") + " 00000 n \n"; });
      xref += "trailer\n<< /Size " + (objects.length + 1) + " /Root " + catalogId + " 0 R >>\nstartxref\n" + xrefOffset + "\n%%EOF";
      fileParts.push(ascii(xref));
      const pdfBytes = concatBytes(fileParts);
      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "calendario-epoca-" + startYear + "-" + endYear + ".pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (error) {
      console.error("Erro ao exportar calendário anual:", error);
      window.alert("Não foi possível exportar o calendário anual. Tenta novamente.");
    } finally {
      setExporting(false);
    }
  };
  const openEdit=(event:CalendarEvent)=>{setEditing(event.id);setDraft({title:event.title,description:event.description??"",event_type:event.event_type,event_date:event.event_date,start_time:event.start_time?.slice(0,5)??"",end_time:event.end_time?.slice(0,5)??"",location:event.location??""});setFormOpen(true);};

  return <div className="content calendar-management">
    <header className="calendar-heading"><div className="calendar-heading-copy"><span className="eyebrow">AGENDA · NÚCLEO</span><h2>Calendário geral</h2><p>Jogos, treinos, aniversários, reuniões, jantares, convívios e todos os eventos da equipa.</p></div><div className="calendar-actions">{canExport&&<><button className="secondary-button" type="button" onClick={()=>void exportSeasonCalendar()} disabled={loading||exporting}>{exporting?"A preparar calendário…":"↓ Exportar época completa"}</button><button className="secondary-button" type="button" onClick={()=>void exportMonthlyCalendar()} disabled={exporting||loading}><span aria-hidden="true">↓</span> {exporting?"A preparar imagem…":"Exportar imagem"}</button></>}{canManage&&<button className="primary-button" type="button" onClick={()=>{setEditing(null);setDraft(emptyDraft());setFormOpen(true);}}><span aria-hidden="true">＋</span> Novo evento</button>}</div></header>
    <div className="calendar-toolbar"><div className="calendar-month-switch"><button className="calendar-nav-arrow" aria-label="Mês anterior" type="button" onClick={()=>setCursor(new Date(cursor.getFullYear(),cursor.getMonth()-1,1))}>‹</button><strong>{monthLabel(cursor)}</strong><button className="calendar-nav-arrow" aria-label="Mês seguinte" type="button" onClick={()=>setCursor(new Date(cursor.getFullYear(),cursor.getMonth()+1,1))}>›</button><button className="calendar-today-button" type="button" onClick={()=>setCursor(new Date())}>Hoje</button></div><div className="calendar-filters"><select value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}><option value="all">Todos os eventos</option><option value="match">Jogos</option><option value="training">Treinos</option><option value="holiday">Feriados</option><option value="birthday">Aniversários</option><option value="meeting">Reuniões</option><option value="dinner">Jantares</option><option value="social">Convívios</option><option value="other">Outros</option></select><div className="calendar-view-switch"><button type="button" className={view==="month"?"active":""} onClick={()=>setView("month")}>Mês</button><button type="button" className={view==="list"?"active":""} onClick={()=>setView("list")}>Lista</button></div></div></div>
    {error&&<p className="form-error" role="alert">{error}</p>}{notice&&<p className="form-success" role="status">{notice}</p>}
    {loading?<div className="empty-state">A carregar calendário…</div>:view==="month"?<div className="calendar-month-grid"><div className="calendar-weekdays">{["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"].map(day=><span key={day}>{day}</span>)}</div>{days.map(day=>{const key=day.toLocaleDateString("sv-SE");const dayItems=filtered.filter(item=>item.date===key);return <article key={key} className={["calendar-day",day.getMonth()!==cursor.getMonth()?"is-outside":"",key===today()?"is-today":"",dayItems.some(item=>item.source==="holiday")?"has-holiday":"",dayItems.some(item=>item.source==="birthday")?"has-birthday":""].filter(Boolean).join(" ")}><strong>{day.getDate()}</strong><div>{dayItems.map(item=><span key={item.source+item.id} className={"calendar-event-chip calendar-"+item.type} title={item.title}>{item.time?item.time+" · ":""}{item.title}</span>)}</div></article>})}</div>:<div className="calendar-event-list">{filtered.map(item=><article id={item.source==="event"?"notification-calendar-"+item.id:undefined} key={item.source+item.id} className="calendar-event-row"><time><strong>{new Date(item.date+"T12:00:00").getDate()}</strong><span>{new Date(item.date+"T12:00:00").toLocaleDateString("pt-PT",{month:"short"})}</span><small>{dateLabel(item.date)}</small></time><div><span className={"calendar-event-type calendar-"+item.type}>{item.source==="match"?"JOGO":item.source==="training"?"TREINO":item.source==="holiday"?(item.detail.includes("Dia Internacional")||item.detail.includes("Dia Olímpico")?"DIA INTERNACIONAL":item.detail.includes("municipal")?"FERIADO MUNICIPAL":"FERIADO NACIONAL"):item.source==="birthday"?"ANIVERSÁRIO":EVENT_TYPES.find(type=>type[0]===item.type)?.[1].toUpperCase()??"EVENTO"}</span><h3>{item.title}</h3>{item.time&&<span>{item.time}{item.endTime?" – "+item.endTime:""}</span>}{item.location&&<span> · {item.location}</span>}{item.detail&&<p>{item.detail}</p>}</div>{item.source==="event"&&canManage&&<div className="calendar-row-actions"><button type="button" onClick={()=>{const event=events.find(value=>value.id===item.id);if(event)openEdit(event);}}>Editar</button><button type="button" onClick={()=>void removeEvent(item.id)}>Eliminar</button></div>}</article>)}</div>}
    {!loading&&filtered.length===0&&<div className="empty-state">Não existem eventos neste filtro.</div>}
    {formOpen&&<div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setFormOpen(false);}}><section className="staff-modal calendar-event-modal" role="dialog" aria-modal="true" aria-labelledby="calendar-event-title"><div className="modal-heading"><div><span className="eyebrow">AGENDA · EVENTO PERSONALIZADO</span><h2 id="calendar-event-title">{editing?"Editar evento":"Adicionar evento"}</h2></div><button className="icon-button" type="button" onClick={()=>setFormOpen(false)} disabled={saving}>×</button></div><form onSubmit={e=>void saveEvent(e)}><div className="form-grid"><label><span>Nome do evento *</span><input value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})} required maxLength={120}/></label><label><span>Tipo</span><select value={draft.event_type} onChange={e=>setDraft({...draft,event_type:e.target.value})}>{EVENT_TYPES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label><span>Data</span><input type="date" value={draft.event_date} onChange={e=>setDraft({...draft,event_date:e.target.value})} required/></label><label><span>Local</span><input value={draft.location} onChange={e=>setDraft({...draft,location:e.target.value})} placeholder="Local do evento"/></label><label><span>Hora de início</span><input type="time" value={draft.start_time} onChange={e=>setDraft({...draft,start_time:e.target.value})}/></label><label><span>Hora de fim</span><input type="time" value={draft.end_time} onChange={e=>setDraft({...draft,end_time:e.target.value})}/></label></div><label className="calendar-description-field"><span>Descrição / informações</span><textarea rows={4} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})} placeholder="Detalhes, participantes, notas…"/></label><div className="modal-actions"><button className="secondary-button" type="button" onClick={()=>setFormOpen(false)} disabled={saving}>Cancelar</button><button className="primary-button" type="submit" disabled={saving}>{saving?"A guardar…":"Guardar evento"}</button></div></form></section></div>}
  </div>;
}

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";
import { ClubManagement } from "./ClubManagement";
import { ConfirmDialog } from "./ConfirmDialog";
import { CompetitionCalendar } from "./CompetitionCalendar";
import { CompetitionStandings } from "./CompetitionStandings";
import { downloadClubPdf } from "./lib/pdfExport";

type Competition = {
  id: string;
  name: string;
  season_label: string;
  sport: string;
  gender: string;
  age_group: string | null;
  competition_format: "championship" | "cup" | "groups_final" | "tournament" | "custom";
  created_at: string;
};
type Club = { id: string; name: string; short_name: string | null; country: string | null; city: string | null; sport: string | null; logo_path: string | null };
type Participant = { id: string; competition_id: string; club_id: string; age_group: string | null; created_at: string };
type CompetitionPhase = { id: string; competition_id: string; name: string; phase_type: "league" | "groups" | "knockout"; legs_per_tie: 1 | 2; order_index: number; created_at: string };
type CompetitionGroup = { id: string; phase_id: string; name: string; order_index: number; created_at: string };
type ConfirmDialog = { title: string; message: string; confirmLabel: string; onConfirm: () => Promise<void> };
const AGE_GROUPS = ["Seniores", "Juniores", "Juvenis", "Iniciados", "Infantis", "Benjamins", "Traquinas", "Petizes"] as const;
type CompetitionFormat = Competition["competition_format"];
type Draft = { name: string; season_label: string; gender: string; age_group: string; competition_format: CompetitionFormat };
const emptyDraft = (): Draft => ({ name: "", season_label: "2026/2027", gender: "Feminino", age_group: "Seniores", competition_format: "championship" });

export function CompetitionManagement({ canManage, initialCompetitionId, onInitialCompetitionOpened }: { canManage: boolean; initialCompetitionId?: string | null; onInitialCompetitionOpened?: () => void }) {
  const [activeTab, setActiveTab] = useState<"competitions" | "clubs">("competitions");
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [phases, setPhases] = useState<CompetitionPhase[]>([]);
  const [groups, setGroups] = useState<CompetitionGroup[]>([]);
  const [ownClubName, setOwnClubName] = useState("");
  const [ownTeamName, setOwnTeamName] = useState("");
  const [structureCompetition, setStructureCompetition] = useState<Competition | null>(null);
  const [structureTab, setStructureTab] = useState<"summary" | "participants" | "structure" | "calendar" | "standings">("summary");
  const [phaseName, setPhaseName] = useState("");
  const [phaseType, setPhaseType] = useState<CompetitionPhase["phase_type"]>("league");
  const [phaseLegs, setPhaseLegs] = useState<1 | 2>(1);
  const [groupDrafts, setGroupDrafts] = useState<Record<string, string>>({});
  const [structureSaving, setStructureSaving] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialog | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [saving, setSaving] = useState(false);
  const [participantCompetition, setParticipantCompetition] = useState<Competition | null>(null);
  const [participantClub, setParticipantClub] = useState("");
  const [participantAgeGroup, setParticipantAgeGroup] = useState("Seniores");
  const [participantSaving, setParticipantSaving] = useState(false);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [competitionResult, clubResult, participantResult, phaseResult, groupResult, settingsResult] = await Promise.all([
        supabase.from("competitions").select("id,name,season_label,sport,gender,age_group,competition_format,created_at").order("season_label", { ascending: false }).order("name"),
        supabase.from("clubs").select("id,name,short_name,country,city,sport,logo_path").order("name"),
        supabase.from("competition_participants").select("id,competition_id,club_id,age_group,created_at").order("created_at"),
        supabase.from("competition_phases").select("id,competition_id,name,phase_type,legs_per_tie,order_index,created_at").order("order_index"),
        supabase.from("competition_groups").select("id,phase_id,name,order_index,created_at").order("order_index"),
        supabase.from("platform_settings").select("club_name,team_name").eq("singleton", true).maybeSingle()
      ]);
      if (competitionResult.error) throw competitionResult.error;
      if (clubResult.error) throw clubResult.error;
      if (participantResult.error) throw participantResult.error;
      if (phaseResult.error) throw phaseResult.error;
      if (groupResult.error) throw groupResult.error;
      setCompetitions((competitionResult.data ?? []) as Competition[]);
      setClubs((clubResult.data ?? []) as Club[]);
      setParticipants((participantResult.data ?? []) as Participant[]);
      setPhases((phaseResult.data ?? []) as CompetitionPhase[]);
      setGroups((groupResult.data ?? []) as CompetitionGroup[]);
      setOwnClubName(String(settingsResult.data?.club_name ?? "Núcleo Sporting CP Castelo Branco").trim());
      setOwnTeamName(String(settingsResult.data?.team_name ?? "").trim());
    } catch (loadError) {
      console.error("Erro ao carregar competições:", loadError);
      setError("Não foi possível carregar as competições. Confirma se a migration do módulo foi aplicada e tenta novamente.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => competitions.filter((item) =>
    [item.name, item.season_label, item.sport, item.gender].join(" ").toLocaleLowerCase("pt-PT").includes(query.trim().toLocaleLowerCase("pt-PT"))
  ), [competitions, query]);

  const openCreate = () => { setEditing(null); setDraft(emptyDraft()); setError(""); setModalOpen(true); };
  const openEdit = (item: Competition) => {
    setEditing(item.id);
    setDraft({ name: item.name, season_label: item.season_label, gender: item.gender, age_group: item.age_group ?? "Seniores", competition_format: item.competition_format ?? "custom" });
    setError(""); setModalOpen(true);
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage) return;
    const name = draft.name.trim();
    const season = draft.season_label.trim();
    const sport = "Futsal";
    if (name.length < 2 || season.length < 4) { setError("Preenche o nome e a época."); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      const payload = { name, season_label: season, sport, gender: draft.gender, age_group: draft.age_group, competition_format: draft.competition_format };
      const result = editing
        ? await supabase.from("competitions").update(payload).eq("id", editing)
        : await supabase.from("competitions").insert(payload);
      if (result.error) throw result.error;
      if (editing && structureCompetition?.id === editing) {
        setStructureCompetition({ ...structureCompetition, ...payload });
        if (payload.competition_format === "cup") { setPhaseType("knockout"); setPhaseLegs(2); }
      }
      setModalOpen(false);
      setNotice(editing ? "Competição atualizada." : "Competição criada.");
      await load();
    } catch (saveError) {
      console.error("Erro ao guardar competição:", saveError);
      const message = saveError instanceof Error ? saveError.message : "";
      setError(message.toLowerCase().includes("duplicate") ? "Já existe uma competição com esta identificação para a época indicada." : message || "Não foi possível guardar a competição.");
    } finally { setSaving(false); }
  };

  const addParticipant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || !participantCompetition) return;
    if (!participantClub || registeredParticipantClubIds.has(participantClub)) return;
    setParticipantSaving(true); setError("");
    try {
      const { error: insertError } = await supabase.from("competition_participants").insert({
        competition_id: participantCompetition.id, club_id: participantClub, age_group: participantAgeGroup
      });
      if (insertError) throw insertError;
      setParticipantAgeGroup(participantCompetition.age_group ?? "Seniores");
      await load();
    } catch (saveError) {
      console.error("Erro ao adicionar participante:", saveError);
      const message = saveError instanceof Error ? saveError.message : "";
      setError(message.toLowerCase().includes("duplicate") ? "Esta equipa já está inscrita nesta competição." : message || "Não foi possível adicionar a equipa.");
    } finally { setParticipantSaving(false); }
  };

  const removeParticipant = (participant: Participant) => {
    if (!canManage) return;
    setConfirmDialog({
      title: "Retirar equipa",
      message: `Queres retirar ${participantClubName(participant.club_id)} — ${participant.age_group ?? "escalão não definido"} desta competição? Esta ação não pode ser anulada.`,
      confirmLabel: "Retirar equipa",
      onConfirm: async () => {
        const { error: deleteError } = await supabase.from("competition_participants").delete().eq("id", participant.id);
        if (deleteError) throw deleteError;
        setConfirmDialog(null);
        await load();
      }
    });
  };

  const addPhase = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || !structureCompetition || !phaseName.trim()) return;
    setStructureSaving(true); setError("");
    try {
      const current = phases.filter((phase) => phase.competition_id === structureCompetition.id);
      const { error: insertError } = await supabase.from("competition_phases").insert({
        competition_id: structureCompetition.id,
        name: phaseName.trim(),
        phase_type: phaseType,
        legs_per_tie: structureCompetition.competition_format === "cup" ? phaseLegs : 1,
        order_index: current.length + 1
      });
      if (insertError) throw insertError;
      setPhaseName("");
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível adicionar a fase.");
    } finally { setStructureSaving(false); }
  };

  const addGroup = async (phase: CompetitionPhase) => {
    if (!canManage) return;
    const name = (groupDrafts[phase.id] ?? "").trim();
    if (!name) return;
    setStructureSaving(true); setError("");
    try {
      const current = groups.filter((group) => group.phase_id === phase.id);
      const { error: insertError } = await supabase.from("competition_groups").insert({ phase_id: phase.id, name, order_index: current.length + 1 });
      if (insertError) throw insertError;
      setGroupDrafts((value) => ({ ...value, [phase.id]: "" }));
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível adicionar a série/grupo.");
    } finally { setStructureSaving(false); }
  };

  const askDelete = (title: string, message: string, confirmLabel: string, onConfirm: () => Promise<void>) => {
    if (!canManage) return;
    setConfirmDialog({ title, message, confirmLabel, onConfirm });
  };

  const updatePhaseLegs = async (phase: CompetitionPhase, legs: 1 | 2) => {
    if (!canManage || !structureCompetition || structureCompetition.competition_format !== "cup") return;
    setStructureSaving(true); setError("");
    try {
      const { error: updateError } = await supabase.from("competition_phases").update({ legs_per_tie: legs }).eq("id", phase.id);
      if (updateError) throw updateError;
      await load();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Não foi possível atualizar o número de mãos.");
    } finally { setStructureSaving(false); }
  };

  const confirmDeletePhase = (phase: CompetitionPhase) => askDelete("Eliminar fase", `Queres eliminar a fase «${phase.name}» e os respetivos grupos?`, "Eliminar fase", async () => {
    const { error: deleteError } = await supabase.from("competition_phases").delete().eq("id", phase.id);
    if (deleteError) throw deleteError;
    setConfirmDialog(null); await load();
  });

  const confirmDeleteGroup = (group: CompetitionGroup) => askDelete("Eliminar série/grupo", `Queres eliminar «${group.name}» desta fase?`, "Eliminar grupo", async () => {
    const { error: deleteError } = await supabase.from("competition_groups").delete().eq("id", group.id);
    if (deleteError) throw deleteError;
    setConfirmDialog(null); await load();
  });

  const runConfirmation = async () => {
    if (!confirmDialog || confirmBusy) return;
    setConfirmBusy(true); setError("");
    try { await confirmDialog.onConfirm(); }
    catch (actionError) { setError(actionError instanceof Error ? actionError.message : "Não foi possível concluir a ação."); }
    finally { setConfirmBusy(false); }
  };

  const participantClubName = (id: string) => clubs.find((club) => club.id === id)?.name ?? "Clube não encontrado";
  const normalizedClubName = (value: string) => value.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").trim().toLocaleLowerCase("pt-PT");
  const availableClubs = clubs.filter((club) => !ownClubName || normalizedClubName(club.name) !== normalizedClubName(ownClubName));
  const registeredParticipantClubIds = new Set(participants
    .filter((entry) => entry.competition_id === participantCompetition?.id && entry.age_group === participantAgeGroup)
    .map((entry) => entry.club_id));
  const availableParticipantClubs = availableClubs.filter((club) => !registeredParticipantClubIds.has(club.id));
  const openStructure = (item: Competition) => {
    setStructureCompetition(item);
    setParticipantCompetition(item);
    setParticipantAgeGroup(item.age_group ?? "Seniores");
    setParticipantClub("");
    setStructureTab("summary");
    setPhaseName("");
    setPhaseType(item.competition_format === "cup" ? "knockout" : "league");
    setPhaseLegs(item.competition_format === "cup" ? 2 : 1);
    setError("");
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  };
  const exportCompetition = async (competition: Competition) => {
    try {
      const [matchResult, ownResult, pavilionResult, clubLogoResult] = await Promise.all([
        supabase.from("competition_matches").select("match_date,kickoff_time,pavilion_id,home_participant_id,away_participant_id,home_is_own_team,away_is_own_team,home_score,away_score,status,phase_id,group_id").eq("competition_id",competition.id).order("match_date").order("kickoff_time"),
        supabase.from("platform_settings").select("team_name,club_name").eq("singleton",true).maybeSingle(),
        supabase.from("pavilions").select("id,name,city"),
        supabase.from("clubs").select("id,logo_path")
      ]);
      if (matchResult.error) throw matchResult.error; if (pavilionResult.error) throw pavilionResult.error; if (clubLogoResult.error) throw clubLogoResult.error;
      const ownName = String(ownResult.data?.team_name || ownResult.data?.club_name || ownTeamName || "Núcleo SCP CB");
      const participantRows = participants.filter(row => row.competition_id === competition.id);
      const teamName = (id: string | null, isOwn: boolean) => isOwn ? ownName : participantClubName(id ? participantRows.find(row => row.id === id)?.club_id ?? "" : "");
      const matches = (matchResult.data ?? []) as {match_date:string|null;kickoff_time:string|null;pavilion_id:string|null;home_participant_id:string|null;away_participant_id:string|null;home_is_own_team:boolean;away_is_own_team:boolean;home_score:number|null;away_score:number|null;status:string;phase_id:string;group_id:string|null}[];
      const pavilionMap = new Map(((pavilionResult.data??[]) as {id:string;name:string;city:string|null}[]).map(item=>[item.id,item] as const));
      const groupMap = new Map(groups.map(item=>[item.id,item.name] as const));
      const clubRows = (clubLogoResult.data ?? []) as {id:string;logo_path:string|null}[];
      const clubLogoEntries = await Promise.all(clubRows.filter(club=>club.logo_path).map(async club=>{
        const {data,error} = await supabase.storage.from("profile-photos").createSignedUrl(club.logo_path as string,3600);
        return error || !data?.signedUrl ? null : [club.id,data.signedUrl] as const;
      }));
      const clubLogoUrlMap = Object.fromEntries(clubLogoEntries.filter((entry):entry is readonly [string,string]=>entry!==null));
      let ownLogoUrl = "";
      try {
        const {data:emblemPath} = await supabase.rpc("get_platform_club_emblem_path");
        if(emblemPath) ownLogoUrl = supabase.storage.from("platform-branding").getPublicUrl(emblemPath).data.publicUrl;
      } catch { /* O dossier mantém o nome da equipa se o emblema não estiver disponível. */ }
      const ownClubId = clubs.find(club=>normalizedClubName(club.name)===normalizedClubName(ownClubName))?.id ?? "";
      const clubLogoFor = (clubId:string) => clubLogoUrlMap[clubId] ?? "";
      const formatName = (id:string) => phases.find(phase=>phase.id===id)?.name ?? "Fase";
      const formatDate = (value:string|null) => value ? new Date(value+"T12:00:00").toLocaleDateString("pt-PT") : "Por definir";
      const format = ({championship:"Campeonato",cup:"Taça",groups_final:"Grupos + fase final",tournament:"Torneio",custom:"Formato personalizado"} as Record<CompetitionFormat,string>)[competition.competition_format];
      const classificationSections = phases.filter(phase=>phase.phase_type!=="knockout").flatMap(phase=>{
        const phaseMatches = matches.filter(match=>match.phase_id===phase.id);
        const phaseGroups = groups.filter(group=>group.phase_id===phase.id);
        const buckets = phase.phase_type==="groups"
          ? [...phaseGroups.map(group=>({id:group.id,name:group.name,rows:phaseMatches.filter(match=>match.group_id===group.id)})),...(phaseMatches.some(match=>!match.group_id)?[{id:"ungrouped",name:"Jogos sem grupo",rows:phaseMatches.filter(match=>!match.group_id)}]:[])]
          : [{id:"all",name:"Classificação geral",rows:phaseMatches}];
        return buckets.map(bucket=>{
          const teamIds = new Set<string>();
          if(phase.phase_type==="league"){teamIds.add("own");participantRows.forEach(row=>teamIds.add(row.id));}
          bucket.rows.forEach(match=>{
            if(match.home_is_own_team) teamIds.add("own"); else if(match.home_participant_id) teamIds.add(match.home_participant_id);
            if(match.away_is_own_team) teamIds.add("own"); else if(match.away_participant_id) teamIds.add(match.away_participant_id);
          });
          const tableRows = [...teamIds].map(id=>{
            const participant = participantRows.find(row=>row.id===id);
            const clubId = id==="own" ? ownClubId : participant?.club_id ?? "";
            return {id,clubId,name:id==="own"?ownName:participantClubName(clubId),played:0,wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0,points:0};
          });
          const byId = new Map(tableRows.map(row=>[row.id,row]));
          bucket.rows.filter(match=>match.status==="completed"&&match.home_score!==null&&match.away_score!==null).forEach(match=>{
            const homeId=match.home_is_own_team?"own":match.home_participant_id;
            const awayId=match.away_is_own_team?"own":match.away_participant_id;
            const home=homeId?byId.get(homeId):undefined,away=awayId?byId.get(awayId):undefined;
            if(!home||!away)return;
            const hg=Number(match.home_score),ag=Number(match.away_score);
            home.played++;away.played++;home.goalsFor+=hg;home.goalsAgainst+=ag;away.goalsFor+=ag;away.goalsAgainst+=hg;
            if(hg>ag){home.wins++;home.points+=3;away.losses++;}else if(hg<ag){away.wins++;away.points+=3;home.losses++;}else{home.draws++;away.draws++;home.points++;away.points++;}
          });
          tableRows.sort((a,b)=>b.points-a.points||(b.goalsFor-b.goalsAgainst)-(a.goalsFor-a.goalsAgainst)||b.goalsFor-a.goalsFor||a.name.localeCompare(b.name,"pt-PT"));
          return {title:"Classificação · "+phase.name+(bucket.name==="Classificação geral"?"":" · "+bucket.name),table:{headers:["Equipa","J","V","E","D","GM","GS","DG","Pts"],rows:tableRows.map(row=>[row.name,row.played,row.wins,row.draws,row.losses,row.goalsFor,row.goalsAgainst,row.goalsFor-row.goalsAgainst,row.points]),logoUrls:tableRows.map(row=>row.id==="own"?(ownLogoUrl||clubLogoFor(row.clubId)):clubLogoFor(row.clubId))}};
        });
      }).filter(section=>section.table.rows.length>0);
      downloadClubPdf("Dossier da competição",competition.name,[
        {title:"Identificação",rows:[["Competição",competition.name],["Época",competition.season_label],["Modalidade",competition.sport],["Género",competition.gender],["Escalão",competition.age_group??"—"],["Formato",format],["Equipas inscritas",String(participantRows.length+1)],["Fases",String(phases.filter(phase=>phase.competition_id===competition.id).length)],["Grupos / séries",String(groups.filter(group=>phases.some(phase=>phase.id===group.phase_id&&phase.competition_id===competition.id)).length)]]},
        {title:"Equipas participantes",table:{headers:["Clube","Escalão"],rows:[[ownName,competition.age_group??"—"],...participantRows.map(row=>[participantClubName(row.club_id),row.age_group??competition.age_group??"—"])],logoUrls:[ownLogoUrl,...participantRows.map(row=>clubLogoFor(row.club_id))]}},
        {title:"Fases e grupos",table:{headers:["Fase","Tipo","Grupo / série"],rows:phases.filter(phase=>phase.competition_id===competition.id).flatMap(phase=>{const phaseGroups=groups.filter(group=>group.phase_id===phase.id);return (phaseGroups.length?phaseGroups:[null]).map(group=>[phase.name,phase.phase_type==="league"?"Liga":phase.phase_type==="groups"?"Grupos":"Eliminatória",group?.name??"—"]);})}},
        ...classificationSections,
        {title:"Calendário, locais e resultados",table:{headers:["Data","Hora","Fase / grupo","Casa","Resultado","Fora","Pavilhão / localidade","Estado"],rows:matches.map(match=>{const pavilion=pavilionMap.get(match.pavilion_id??"");return [formatDate(match.match_date),match.kickoff_time?.slice(0,5)??"—",formatName(match.phase_id)+(match.group_id?" · "+(groupMap.get(match.group_id)??""):""),teamName(match.home_participant_id,match.home_is_own_team),match.home_score===null||match.away_score===null?"—":match.home_score+" – "+match.away_score,teamName(match.away_participant_id,match.away_is_own_team),[pavilion?.name,pavilion?.city].filter(Boolean).join(" · ")||"Por definir",match.status==="completed"?"Concluído":match.status==="scheduled"?"Por disputar":match.status];})}}
      ],"competicao-"+competition.name.toLocaleLowerCase("pt-PT").replace(/[^a-z0-9]+/g,"-")+"-"+competition.season_label.replace("/","-"));
    } catch (error) {
      console.error("Erro ao exportar competição:",error); window.alert("Não foi possível gerar o dossier da competição.");
    }
  };

  const closeCompetition = () => {
    setStructureCompetition(null);
    setParticipantCompetition(null);
    setError("");
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  };
  useEffect(() => {
    if (!initialCompetitionId || loading) return;
    const item = competitions.find((competition) => competition.id === initialCompetitionId);
    if (!item) { onInitialCompetitionOpened?.(); return; }
    setStructureCompetition(item);
    setParticipantCompetition(item);
    setParticipantAgeGroup(item.age_group ?? "Seniores");
    setParticipantClub("");
    setStructureTab("standings");
    setPhaseName("");
    setPhaseType(item.competition_format === "cup" ? "knockout" : "league");
    setPhaseLegs(item.competition_format === "cup" ? 2 : 1);
    setError("");
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    onInitialCompetitionOpened?.();
  }, [initialCompetitionId, loading, competitions, onInitialCompetitionOpened]);
  const ownClubId = clubs.find((club) => normalizedClubName(club.name) === normalizedClubName(ownClubName))?.id ?? "";

  return <div className="content competition-module">
    <div className="competition-module-tabs" role="tablist" aria-label="Secções de competições">
      <button type="button" role="tab" aria-selected={activeTab === "competitions"} className={activeTab === "competitions" ? "is-active" : ""} onClick={() => setActiveTab("competitions")}>Competições</button>
      <button type="button" role="tab" aria-selected={activeTab === "clubs"} className={activeTab === "clubs" ? "is-active" : ""} onClick={() => setActiveTab("clubs")}>Clubes</button>
    </div>
    {activeTab === "clubs" ? <ClubManagement canManage={canManage} /> : structureCompetition ? <section className="competition-detail-page" aria-labelledby="competition-detail-title">
      <div className="competition-detail-topbar">
        <button type="button" className="secondary-button" onClick={closeCompetition}>← Voltar às competições</button>
        <div className="competition-detail-topbar-actions"><button type="button" className="secondary-button competition-export-button" onClick={() => void exportCompetition(structureCompetition)} aria-label="Exportar dossier da competição em PDF"><svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 2.5v9m0 0 3.5-3.5M10 11.5 6.5 8M3.5 13.5v3h13v-3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg><span>Exportar dossier PDF</span></button>{canManage && <button type="button" className="secondary-button" onClick={() => openEdit(structureCompetition)}>Editar competição</button>}<button type="button" className="secondary-button" onClick={() => void load()} disabled={loading}>↻ Atualizar</button></div>
      </div>
      <header className="competition-detail-hero">
        <div className="competition-detail-mark"><svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M15 8h18v9c0 8-4 13-9 13s-9-5-9-13V8Z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"/><path d="M15 12H8v4c0 6 3 9 9 10M33 12h7v4c0 6-3 9-9 10M24 30v7m-8 4h16m-12-4h8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/><path d="m24 13 1.5 3.2 3.5.5-2.5 2.4.6 3.4-3.1-1.6-3.1 1.6.6-3.4-2.5-2.4 3.5-.5L24 13Z" fill="currentColor" opacity=".8"/></svg></div>
        <div><span className="eyebrow">COMPETIÇÃO · {structureCompetition.season_label}</span><h2 id="competition-detail-title">{structureCompetition.name}</h2><div className="competition-card-meta"><span>{structureCompetition.sport}</span><span>{structureCompetition.gender}</span><span>{structureCompetition.age_group ?? "Escalão não definido"}</span><span>{({championship:"Campeonato",cup:"Taça",groups_final:"Grupos + fase final",tournament:"Torneio",custom:"Formato personalizado"} as Record<CompetitionFormat,string>)[structureCompetition.competition_format]}</span></div></div>
      </header>
      <div className="competition-workspace-tabs competition-detail-tabs" role="tablist" aria-label="Secções da competição">
        <button type="button" role="tab" aria-selected={structureTab === "summary"} className={structureTab === "summary" ? "is-active" : ""} onClick={() => setStructureTab("summary")}>Resumo</button>
        <button type="button" role="tab" aria-selected={structureTab === "participants"} className={structureTab === "participants" ? "is-active" : ""} onClick={() => setStructureTab("participants")}>Equipas participantes</button>
        <button type="button" role="tab" aria-selected={structureTab === "structure"} className={structureTab === "structure" ? "is-active" : ""} onClick={() => setStructureTab("structure")}>Fases e grupos</button>
        <button type="button" role="tab" aria-selected={structureTab === "calendar"} className={structureTab === "calendar" ? "is-active" : ""} onClick={() => setStructureTab("calendar")}>{structureCompetition.competition_format === "cup" ? "Calendário e mãos" : "Calendário e jornadas"}</button>
        <button type="button" role="tab" aria-selected={structureTab === "standings"} className={structureTab === "standings" ? "is-active" : ""} onClick={() => setStructureTab("standings")}>Classificações</button>
      </div>
      {structureTab === "summary" ? <div className="competition-detail-summary">
        <div className="staff-stats competition-stats">
          <article><span>Equipas inscritas</span><strong>{participants.filter(entry => entry.competition_id === structureCompetition.id).length + 1}</strong></article>
          <article><span>Fases criadas</span><strong>{phases.filter(phase => phase.competition_id === structureCompetition.id).length}</strong></article>
          <article><span>Grupos / séries</span><strong>{groups.filter(group => phases.some(phase => phase.id === group.phase_id && phase.competition_id === structureCompetition.id)).length}</strong></article>
        </div>
        <div className="competition-detail-quicklinks">
          <button type="button" onClick={() => setStructureTab("participants")}><strong>Equipas participantes</strong><span>Consultar e gerir as equipas inscritas</span><b>→</b></button>
          <button type="button" onClick={() => setStructureTab("structure")}><strong>Fases e grupos</strong><span>Organizar a estrutura da competição</span><b>→</b></button>
          <button type="button" onClick={() => setStructureTab("calendar")}><strong>{structureCompetition.competition_format === "cup" ? "Calendário e mãos" : "Calendário e jornadas"}</strong><span>Registar jogos, datas, locais e resultados</span><b>→</b></button>
          <button type="button" onClick={() => setStructureTab("standings")}><strong>Classificações</strong><span>Consultar as tabelas atualizadas pelos resultados</span><b>→</b></button>
        </div>
      </div> : structureTab === "participants" ? <section className="competition-detail-panel">
        <div className="competition-detail-section-heading"><div><h3>Equipas participantes</h3><p>Equipas inscritas nesta competição e respetivo escalão.</p></div><span>{participants.filter(entry => entry.competition_id === structureCompetition.id).length + 1} equipas</span></div>
        {canManage && <form className="competition-participant-form" onSubmit={(event) => void addParticipant(event)}>
          <label><span>Clube</span><select required value={participantClub} onChange={(event) => setParticipantClub(event.target.value)}><option value="">Selecionar clube</option>{availableParticipantClubs.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}</select></label>
          <label><span>Escalão da equipa</span><select required value={participantAgeGroup} onChange={(event) => { setParticipantAgeGroup(event.target.value); setParticipantClub(""); }}>{AGE_GROUPS.map((ageGroup) => <option key={ageGroup} value={ageGroup}>{ageGroup}</option>)}</select></label>
          <button type="submit" className="primary-button" disabled={participantSaving || availableParticipantClubs.length === 0}>{participantSaving ? "A adicionar…" : "Adicionar equipa"}</button>
        </form>}
        <div className="competition-participant-list">
          <div className="competition-participant-row competition-own-participant"><div><strong>{ownClubName}</strong><span>{ownTeamName || ownClubName || "Núcleo Sporting CP Castelo Branco"} · {structureCompetition.age_group ?? "Escalão por definir"}</span></div><span className="competition-own-auto-label">Participação automática</span></div>
          {participants.filter((entry) => entry.competition_id === structureCompetition.id && entry.club_id !== ownClubId).map((entry) => <div className="competition-participant-row" key={entry.id}><div><strong>{participantClubName(entry.club_id)}</strong><span>{entry.age_group ?? "Escalão não definido"}</span></div>{canManage && <button type="button" className="text-danger-button competition-danger-action competition-remove-participant" onClick={() => void removeParticipant(entry)}>Retirar</button>}</div>)}
          {participants.filter((entry) => entry.competition_id === structureCompetition.id && entry.club_id !== ownClubId).length === 0 && <div className="competition-own-club-note">A tua equipa já está incluída automaticamente. Ainda não foram adicionadas equipas adversárias.</div>}
          {availableParticipantClubs.length === 0 && canManage && <p className="competition-own-club-note">Não existem clubes disponíveis para este escalão. As equipas já inscritas não aparecem nesta lista.</p>}
        </div>
      </section> : structureTab === "calendar" ? <CompetitionCalendar competition={structureCompetition} canManage={canManage} /> : structureTab === "standings" ? <CompetitionStandings competition={structureCompetition} /> : <section className="competition-detail-panel">
        {canManage && <form className="competition-phase-form" onSubmit={(event) => void addPhase(event)}>
          <label><span>Nome da fase</span><input required maxLength={120} value={phaseName} onChange={(event) => setPhaseName(event.target.value)} placeholder="Ex.: Fase regular, Série de apuramento…" /></label>
          <label><span>Tipo de fase</span><select value={phaseType} onChange={(event) => setPhaseType(event.target.value as CompetitionPhase["phase_type"])}>{structureCompetition.competition_format === "cup" ? <option value="knockout">Eliminatórias</option> : <><option value="league">Fase regular</option><option value="groups">Fase de grupos/séries</option><option value="knockout">Eliminatórias</option></>}</select></label>
          {structureCompetition.competition_format === "cup" && <label><span>Número de mãos</span><select value={phaseLegs} onChange={(event) => setPhaseLegs(Number(event.target.value) as 1 | 2)}><option value={1}>Uma mão</option><option value={2}>Duas mãos</option></select></label>}
          <button type="submit" className="primary-button" disabled={structureSaving}>{structureSaving ? "A guardar…" : "Adicionar fase"}</button>
        </form>}
        <div className="competition-phase-list">
          {phases.filter((phase) => phase.competition_id === structureCompetition.id).map((phase) => <article className="competition-phase-card" key={phase.id}>
            <header><div><span className="competition-phase-kind">{phase.phase_type === "league" ? "FASE REGULAR" : phase.phase_type === "groups" ? "FASE DE GRUPOS / SÉRIES" : "ELIMINATÓRIAS"}</span><h3>{phase.order_index.toString().padStart(2,"0")} · {phase.name}</h3>{structureCompetition.competition_format === "cup" && <small>{phase.legs_per_tie === 2 ? "Duas mãos" : "Uma mão"}</small>}</div>{canManage && <div className="competition-phase-card-actions">{structureCompetition.competition_format === "cup" && <label className="competition-phase-legs"><span>Mãos</span><select aria-label={"Número de mãos da fase " + phase.name} value={phase.legs_per_tie ?? 1} disabled={structureSaving} onChange={(event) => void updatePhaseLegs(phase, Number(event.target.value) as 1 | 2)}><option value={1}>Uma mão</option><option value={2}>Duas mãos</option></select></label>}<button type="button" className="text-danger-button competition-danger-action competition-delete-phase" onClick={() => confirmDeletePhase(phase)}>Eliminar fase</button></div>}</header>
            {phase.phase_type === "groups" && <div className="competition-groups-area">
              <h4>Séries / grupos</h4>
              <div className="competition-group-tags">{groups.filter((group) => group.phase_id === phase.id).map((group) => <span key={group.id}>{group.name}{canManage && <button type="button" onClick={() => confirmDeleteGroup(group)} aria-label={`Eliminar ${group.name}`}>×</button>}</span>)}</div>
              {canManage && <div className="competition-group-add"><input value={groupDrafts[phase.id] ?? ""} onChange={(event) => setGroupDrafts((value) => ({ ...value, [phase.id]: event.target.value }))} placeholder="Nome da série/grupo" maxLength={80} /><button type="button" className="secondary-button" disabled={structureSaving || !(groupDrafts[phase.id] ?? "").trim()} onClick={() => void addGroup(phase)}>Adicionar grupo</button></div>}
            </div>}
            {phase.phase_type === "knockout" && <p className="competition-phase-description">Fase de eliminatórias. Regista manualmente cada jogo, {structureCompetition.competition_format === "cup" ? "mão" : "ronda"} e resultado no separador {structureCompetition.competition_format === "cup" ? "Calendário e mãos" : "Calendário e jornadas"}.</p>}
            {phase.phase_type === "league" && <p className="competition-phase-description">Fase regular com classificação geral. Os jogos e resultados são registados manualmente no separador Calendário e jornadas.</p>}
          </article>)}
          {phases.filter((phase) => phase.competition_id === structureCompetition.id).length === 0 && <div className="empty-state"><strong>A estrutura ainda não foi definida.</strong><span>Adiciona as fases pela ordem em que a competição decorre.</span></div>}
        </div>
      </section>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section> : <>
    <div className="staff-heading competition-management-heading">
      <div className="competition-management-heading-copy"><span className="eyebrow">COMPETIÇÕES · ORGANIZAÇÃO DESPORTIVA</span><h2>Competições</h2><p>Regista as provas oficiais, associa as equipas e organiza fases, grupos, jornadas, calendário e resultados.</p></div>
      <div className="staff-heading-actions competition-management-heading-actions">{canManage && <button className="primary-button" type="button" onClick={openCreate}>+ Criar competição</button>}<button className="secondary-button" type="button" onClick={() => void load()} disabled={loading}>↻ Atualizar</button></div>
    </div>
    <section className="staff-stats competition-stats" aria-label="Resumo de competições">
      <article><span>Total de competições</span><strong>{competitions.length}</strong></article>
      <article><span>Equipas inscritas</span><strong>{participants.length}</strong></article>
      <article><span>Clubes na base central</span><strong>{clubs.length}</strong></article>
    </section>
    <section className="staff-toolbar"><label className="search-field"><span>Pesquisar competição</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome, época, modalidade ou género…" /></label></section>
    {notice && <p className="club-notice" role="status">{notice}</p>}
    {error && !modalOpen && <p className="form-error" role="alert">{error}</p>}
    <section className="staff-table-wrap">
      <div className="table-title"><div><h3>Competições registadas</h3><span>{filtered.length} resultado(s)</span></div></div>
      {loading ? <div className="empty-state"><strong>A carregar competições…</strong></div>
        : error && competitions.length === 0 ? <div className="empty-state"><strong>{error}</strong><button className="secondary-button" onClick={() => void load()}>Tentar novamente</button></div>
        : filtered.length === 0 ? <div className="empty-state"><strong>Ainda não existem competições.</strong><span>Cria a primeira competição para começar a organizar as equipas participantes.</span></div>
        : <div className="competition-list">{filtered.map((item) => {
          const entries = participants.filter((entry) => entry.competition_id === item.id && entry.club_id !== ownClubId);
          return <article className="competition-card" key={item.id}>
            <div className="competition-card-main"><div className="competition-card-mark"><svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M15 8h18v9c0 8-4 13-9 13s-9-5-9-13V8Z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"/><path d="M15 12H8v4c0 6 3 9 9 10M33 12h7v4c0 6-3 9-9 10M24 30v7m-8 4h16m-12-4h8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/><path d="m24 13 1.5 3.2 3.5.5-2.5 2.4.6 3.4-3.1-1.6-3.1 1.6.6-3.4-2.5-2.4 3.5-.5L24 13Z" fill="currentColor" opacity=".8"/></svg></div><div className="competition-card-copy"><h3>{item.name}</h3><div className="competition-card-meta"><span>{item.season_label}</span><span>{item.sport}</span><span>{item.gender}</span><span>{item.age_group ?? "Escalão não definido"}</span><span>{({championship:"Campeonato",cup:"Taça",groups_final:"Grupos + fase final",tournament:"Torneio",custom:"Formato personalizado"} as Record<CompetitionFormat,string>)[item.competition_format]}</span></div><p>{entries.length + 1} equipa(s) inscrita(s)</p></div></div>
            <div className="competition-card-actions"><button type="button" className="primary-button" onClick={() => openStructure(item)}>Abrir competição →</button></div>
          </article>;
        })}</div>}
    </section>


    </>}

    {modalOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setModalOpen(false); }}>
      <section className="staff-modal roster-modal competition-editor-modal" role="dialog" aria-modal="true" aria-labelledby="competition-editor-title">
        <div className="modal-heading"><div><span className="eyebrow">NOVA PROVA DESPORTIVA</span><h2 id="competition-editor-title">{editing ? "Editar competição" : "Criar competição"}</h2><p>Identifica a competição e a época a que pertence.</p></div><button type="button" className="icon-button" onClick={() => setModalOpen(false)} disabled={saving} aria-label="Fechar">×</button></div>
        <form className="competition-editor-form" onSubmit={(event) => void save(event)}>
          <label><span>Nome da competição <b>Obrigatório</b></span><input required minLength={2} maxLength={160} value={draft.name} onChange={(event) => setDraft((current) => ({...current,name:event.target.value}))} placeholder="Ex.: Campeonato Distrital" autoFocus /></label>
          <div className="competition-form-grid">
            <label><span>Época <b>Obrigatório</b></span><input required maxLength={20} value={draft.season_label} onChange={(event) => setDraft((current) => ({...current,season_label:event.target.value}))} placeholder="2026/2027" /></label>
            <label><span>Género <b>Obrigatório</b></span><select required value={draft.gender} onChange={(event) => setDraft((current) => ({...current,gender:event.target.value}))}><option>Feminino</option><option>Masculino</option><option>Misto</option></select></label>
            <label><span>Escalão da competição <b>Obrigatório</b></span><select required value={draft.age_group} onChange={(event) => setDraft((current) => ({...current,age_group:event.target.value}))}>{AGE_GROUPS.map((ageGroup) => <option key={ageGroup} value={ageGroup}>{ageGroup}</option>)}</select></label>
            <label><span>Formato da competição <b>Obrigatório</b></span><select required value={draft.competition_format} onChange={(event) => setDraft((current) => ({...current,competition_format:event.target.value as CompetitionFormat}))}><option value="championship">Campeonato (uma ou duas voltas)</option><option value="cup">Taça (eliminatórias)</option><option value="groups_final">Grupos + fase final</option><option value="tournament">Torneio</option><option value="custom">Formato personalizado</option></select></label>
          </div>
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setModalOpen(false)} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : editing ? "Guardar alterações" : "Criar competição"}</button></div>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    </div>}

    <ConfirmDialog open={Boolean(confirmDialog)} title={confirmDialog?.title ?? ""} message={confirmDialog?.message ?? ""} confirmLabel={confirmDialog?.confirmLabel ?? "Confirmar"} busy={confirmBusy} error={error} onCancel={()=>setConfirmDialog(null)} onConfirm={()=>void runConfirmation()}/>
  </div>;
}
import { useEffect, useState, type FormEvent } from "react";
import { useAutoDismissMessage } from "./lib/useAutoDismissMessage";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";
import { ConfirmDialog } from "./ConfirmDialog";
import { PlayerPhysicalEvaluation } from "./PlayerPhysicalEvaluation";
import { PlayerTechnicalEvaluation } from "./PlayerTechnicalEvaluation";
import { PlayerTacticalEvaluation } from "./PlayerTacticalEvaluation";
import { PlayerCareerSection } from "./PlayerCareerSection";
import { PlayerLifeDetails } from "./PlayerLifeDetails";

type MedicalType = "injury" | "health" | "medication";
type MedicalRecord = {
  id: string;
  player_id: string;
  record_type: MedicalType;
  title: string;
  details: string | null;
  event_date: string | null;
  start_date: string | null;
  end_date: string | null;
  dosage: string | null;
  frequency: string | null;
  is_current: boolean;
  created_at: string;
};
type Draft = {
  record_type: MedicalType;
  title: string;
  details: string;
  event_date: string;
  start_date: string;
  end_date: string;
  dosage: string;
  frequency: string;
  is_current: boolean;
};
const emptyDraft = (): Draft => ({ record_type: "injury", title: "", details: "", event_date: "", start_date: "", end_date: "", dosage: "", frequency: "", is_current: false });
const typeLabels: Record<MedicalType,string> = { injury: "Lesão", health: "Problema de saúde", medication: "Medicação" };
const dateLabel = (record: MedicalRecord) => record.record_type === "medication" ? record.start_date : record.event_date;

export function PlayerMedicalData({ playerId, canManage, sectionNumber = "12" }: { playerId: string; canManage: boolean; sectionNumber?: string }) {
  const [records,setRecords] = useState<MedicalRecord[]>([]);
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const [notice, setNotice] = useAutoDismissMessage();
  const [formOpen,setFormOpen] = useState(false);
  const [editingId,setEditingId] = useState<string|null>(null);
  const [draft,setDraft] = useState<Draft>(emptyDraft());
  const [deleteTarget,setDeleteTarget] = useState<MedicalRecord|null>(null);
  const [deleteBusy,setDeleteBusy] = useState(false);

  const load = async () => {
    setLoading(true); setError("");
    try {
      const { data, error: loadError } = await supabase.from("player_medical_records")
        .select("id,player_id,record_type,title,details,event_date,start_date,end_date,dosage,frequency,is_current,created_at")
        .eq("player_id",playerId).order("created_at",{ascending:false});
      if (loadError) setError("Não foi possível carregar os dados médicos. Confirma se a migration dos dados médicos está aplicada.");
      else setRecords((data ?? []) as MedicalRecord[]);
    } catch (loadError) {
      console.error("Erro inesperado ao carregar dados médicos.", loadError);
      setError("Ocorreu um erro ao carregar os dados médicos. Tenta novamente.");
    } finally { setLoading(false); }
  };
  useEffect(()=>{ void load(); },[playerId]);

  const openNew = () => { if (!canManage) return; setEditingId(null); setDraft(emptyDraft()); setError(""); setNotice(""); setFormOpen(true); };
  const openEdit = (record: MedicalRecord) => {
    if (!canManage) return;
    setEditingId(record.id);
    setDraft({record_type:record.record_type,title:record.title,details:record.details??"",event_date:record.event_date??"",start_date:record.start_date??"",end_date:record.end_date??"",dosage:record.dosage??"",frequency:record.frequency??"",is_current:record.is_current});
    setError(""); setNotice(""); setFormOpen(true);
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || saving) return;
    if (draft.record_type === "medication" ? !draft.start_date : !draft.event_date) {
      setError(draft.record_type === "medication" ? "Indica a data de início da medicação." : "Indica a data em que ocorreu.");
      return;
    }
    if (draft.record_type === "medication" && draft.end_date && draft.end_date < draft.start_date) {
      setError("A data de fim não pode ser anterior à data de início.");
      return;
    }
    setSaving(true); setError(""); setNotice("");
    const payload = {
      player_id: playerId, record_type: draft.record_type, title: draft.title.trim(),
      details: draft.details.trim() || null,
      event_date: draft.record_type === "medication" ? null : draft.event_date,
      start_date: draft.record_type === "medication" ? draft.start_date : null,
      end_date: draft.record_type === "medication" ? (draft.end_date || null) : null,
      dosage: draft.record_type === "medication" ? (draft.dosage.trim() || null) : null,
      frequency: draft.record_type === "medication" ? (draft.frequency.trim() || null) : null,
      is_current: draft.record_type === "medication" ? draft.is_current : false,
    };
    try {
      const result = editingId
        ? await supabase.from("player_medical_records").update(payload).eq("id",editingId).eq("player_id",playerId)
        : await supabase.from("player_medical_records").insert(payload);
      if (result.error) setError("Não foi possível guardar o registo médico. Verifica as permissões e tenta novamente.");
      else { setFormOpen(false); setDraft(emptyDraft()); setEditingId(null); setNotice("Registo médico guardado."); await load(); }
    } catch (saveError) {
      console.error("Erro inesperado ao guardar registo médico.", saveError);
      setError("Ocorreu um erro ao guardar o registo médico. Tenta novamente.");
    } finally { setSaving(false); }
  };
  const remove = (record: MedicalRecord) => { if (canManage) setDeleteTarget(record); };
  const confirmRemove = async () => {
    if (!canManage || !deleteTarget || deleteBusy) return;
    setDeleteBusy(true); setError(""); setNotice("");
    try {
      const {error:deleteError}=await supabase.from("player_medical_records").delete().eq("id",deleteTarget.id).eq("player_id",playerId);
      if(deleteError)setError("Não foi possível eliminar o registo médico.");
      else {setDeleteTarget(null);setNotice("Registo médico eliminado.");await load();}
    } catch (deleteError) {
      console.error("Erro inesperado ao eliminar registo médico.", deleteError);
      setError("Ocorreu um erro ao eliminar o registo médico. Tenta novamente.");
    } finally { setDeleteBusy(false); }
  };
  const groups: {type:MedicalType; title:string; empty:string}[] = [
    {type:"injury",title:"Histórico de lesões",empty:"Não existem lesões registadas."},
    {type:"health",title:"Histórico de problemas de saúde",empty:"Não existem problemas de saúde registados."},
    {type:"medication",title:"Medicação",empty:"Não existe medicação registada."},
  ];

  return <section className="roster-detail-section medical-data-panel">
    <div className="roster-detail-section-title"><span>{sectionNumber}</span><div><h3>Dados médicos</h3><p>Registos de saúde associados à ficha da atleta</p></div></div>
    <div className="medical-privacy-note"><strong>Informação confidencial</strong><span>A atleta pode consultar os seus próprios registos. A criação, alteração e eliminação estão reservadas ao staff autorizado.</span></div>
    {canManage && <div className="medical-toolbar"><button type="button" className="primary-button" onClick={openNew}>Adicionar registo médico</button></div>}
    {notice && <p className="physical-evaluation-notice" role="status">{notice}</p>}
    {error && !formOpen && <p className="form-error" role="alert">{error}</p>}
    {formOpen && <form className="medical-record-form" onSubmit={save}>
      <div className="medical-form-heading"><h4>{editingId ? "Editar registo médico" : "Novo registo médico"}</h4><button type="button" className="physical-history-open" onClick={()=>setFormOpen(false)} disabled={saving}>Cancelar</button></div>
      <label><span>Tipo de registo</span><select value={draft.record_type} onChange={e=>setDraft(current=>({...current,record_type:e.target.value as MedicalType}))}><option value="injury">Lesão</option><option value="health">Problema de saúde</option><option value="medication">Medicação</option></select></label>
      <label><span>{draft.record_type==="injury"?"Qual foi a lesão?":draft.record_type==="health"?"Qual foi o problema de saúde?":"Nome da medicação"}</span><input required maxLength={160} value={draft.title} onChange={e=>setDraft(current=>({...current,title:e.target.value}))} placeholder={draft.record_type==="injury"?"Ex.: Entorse do tornozelo":draft.record_type==="health"?"Ex.: Asma":"Nome do medicamento"}/></label>
      {draft.record_type!=="medication" ? <label><span>Data em que ocorreu</span><input type="date" required value={draft.event_date} onChange={e=>setDraft(current=>({...current,event_date:e.target.value}))}/></label> : <>
        <div className="medical-form-grid"><label><span>Data de início</span><input type="date" required value={draft.start_date} onChange={e=>setDraft(current=>({...current,start_date:e.target.value}))}/></label><label><span>Data de fim (opcional)</span><input type="date" min={draft.start_date||undefined} value={draft.end_date} onChange={e=>setDraft(current=>({...current,end_date:e.target.value}))}/></label></div>
        <div className="medical-form-grid"><label><span>Dose (opcional)</span><input maxLength={100} value={draft.dosage} onChange={e=>setDraft(current=>({...current,dosage:e.target.value}))} placeholder="Ex.: 1 comprimido"/></label><label><span>Frequência (opcional)</span><input maxLength={100} value={draft.frequency} onChange={e=>setDraft(current=>({...current,frequency:e.target.value}))} placeholder="Ex.: 2 vezes por dia"/></label></div>
        <label className="medical-current-toggle"><input type="checkbox" checked={draft.is_current} onChange={e=>setDraft(current=>({...current,is_current:e.target.checked}))}/><span>Medicação atualmente em toma</span></label>
      </>}
      <label><span>{draft.record_type==="medication"?"Indicação / observações (opcional)":"Detalhes adicionais (opcional)"}</span><textarea rows={3} maxLength={2000} value={draft.details} onChange={e=>setDraft(current=>({...current,details:e.target.value}))} placeholder="Informação complementar relevante"/></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="medical-form-actions"><button type="submit" className="primary-button" disabled={saving}>{saving?"A guardar…":editingId?"Guardar alterações":"Guardar registo"}</button><button type="button" className="secondary-button" onClick={()=>setFormOpen(false)} disabled={saving}>Cancelar</button></div>
    </form>}
    {loading ? <div className="roster-empty-history">A carregar dados médicos…</div> : <div className="medical-record-groups">
      {groups.map(group=>{
        const entries=records.filter(record=>record.record_type===group.type).sort((a,b)=>(dateLabel(b)??"").localeCompare(dateLabel(a)??""));
        return <section className="medical-record-group" key={group.type}><header><h4>{group.title}</h4><span>{entries.length}</span></header>
          {entries.length===0 ? <p className="roster-empty-history">{group.empty}</p> : entries.map(record=><article className="medical-record-card" key={record.id}>
            <div className="medical-record-main"><div><span className="medical-record-type">{typeLabels[record.record_type]}</span><h5>{record.title}</h5></div><time>{formatDatePt(dateLabel(record)??"")}</time></div>
            {record.record_type==="medication" && <div className="medical-medication-meta"><span>Início: {formatDatePt(record.start_date??"—")}</span>{record.end_date&&<span>Fim: {formatDatePt(record.end_date)}</span>}{record.dosage&&<span>Dose: {record.dosage}</span>}{record.frequency&&<span>Frequência: {record.frequency}</span>}{record.is_current&&<strong>Em toma</strong>}</div>}
            {record.details&&<p className="medical-record-details">{record.details}</p>}
            {canManage&&<div className="medical-record-actions"><button type="button" onClick={()=>openEdit(record)}>Editar</button><button type="button" className="danger-text-button" onClick={()=>void remove(record)}>Eliminar</button></div>}
          </article>)}
        </section>;
      })}
    </div>}
    <ConfirmDialog open={Boolean(deleteTarget)} title="Eliminar registo médico?" message={deleteTarget ? `Queres eliminar definitivamente «${deleteTarget.title}»? Esta ação não pode ser anulada.` : ""} confirmLabel="Eliminar registo" busy={deleteBusy} error={error} onCancel={()=>setDeleteTarget(null)} onConfirm={()=>void confirmRemove()} />
  </section>;
}

type PlayerSelfProfile = {
  id:string; name:string; full_name:string; birth_date:string; sex:string|null; birth_country:string|null; birth_locality:string|null;
  nationality:string|null; second_nationality:string|null; dominant_foot:string|null; preferred_number:number|null;
  positions:string[]|null; status:string; photo_path:string|null; contact_phone:string|null; contact_email:string|null;
  previous_club:string|null; previous_club_id:string|null; other_sports:string|null;
  weight_kg:number|null; height_cm:number|null; abdominal_perimeter:number|null; bmi:number|null;
};
export function PlayerMedicalProfile({ profileId }: { profileId: string }) {
  const [player,setPlayer] = useState<PlayerSelfProfile|null>(null);
  const [photoUrl,setPhotoUrl] = useState("");
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  useEffect(()=>{
    let cancelled=false;
    const load=async()=>{
      setLoading(true);setError("");setPhotoUrl("");
      try {
        const {data,error:loadError}=await supabase.from("players").select("id,name,full_name,birth_date,sex,birth_country,birth_locality,nationality,second_nationality,dominant_foot,preferred_number,positions,status,photo_path,contact_phone,contact_email,previous_club,previous_club_id,other_sports,weight_kg,height_cm,abdominal_perimeter,bmi").eq("profile_id",profileId).maybeSingle();
        if(cancelled)return;
        if(loadError){setError("Não foi possível carregar a tua ficha.");setPlayer(null);}
        else {
          const row=data as PlayerSelfProfile|null; setPlayer(row);
          if(row?.photo_path){const {data:signed,error:signedError}=await supabase.storage.from("profile-photos").createSignedUrl(row.photo_path,3600);if(cancelled)return;if(!signedError)setPhotoUrl(signed.signedUrl);}
        }
      } catch (loadError) {
        if(!cancelled){console.error("Erro inesperado ao carregar a ficha da atleta.",loadError);setError("Ocorreu um erro ao carregar a tua ficha. Tenta novamente.");setPlayer(null);}
      } finally { if(!cancelled)setLoading(false); }
    };
    if(profileId)void load();else{setError("Não foi possível identificar a conta da atleta.");setLoading(false);}
    return()=>{cancelled=true;};
  },[profileId]);
  const age=player?.birth_date?(()=>{const birth=new Date(player.birth_date+"T00:00:00");const now=new Date();let value=now.getFullYear()-birth.getFullYear();if(now.getMonth()<birth.getMonth()||(now.getMonth()===birth.getMonth()&&now.getDate()<birth.getDate()))value--;return value;})():null;
  return <div className="content player-self-profile">
    <div className="section-heading"><div><span className="eyebrow">ÁREA DA ATLETA</span><h2>O meu perfil</h2><p>Consulta a tua ficha individual e os teus registos médicos.</p></div></div>
    {loading?<div className="roster-empty-history">A carregar a tua ficha…</div>:error?<p className="form-error" role="alert">{error}</p>:!player?<div className="roster-empty-history">Não foi encontrada uma ficha de atleta associada a esta conta. Contacta o Treinador Principal.</div>:<>
      <section className="staff-profile-header player-self-header">
        {photoUrl?<img className="staff-profile-photo" src={photoUrl} alt={`Fotografia de ${player.name}`}/>:<span className="staff-profile-photo staff-profile-photo-placeholder">{player.name.split(" ").map(part=>part[0]).slice(0,2).join("").toLocaleUpperCase("pt-PT")}</span>}
        <div><strong>{player.full_name||player.name}</strong><span>{(player.positions??[]).join(" · ")||"Posição por definir"}</span><span className={`status-pill status-${player.status}`}>{player.status.charAt(0).toLocaleUpperCase("pt-PT")+player.status.slice(1)}</span></div>
      </section>
      <section className="staff-profile-grid player-self-fields">
        <div><span>Nome apresentado</span><strong>{player.name}</strong></div><div><span>Nome completo</span><strong>{player.full_name||"—"}</strong></div>
        <div><span>Data de nascimento</span><strong>{formatDatePt(player.birth_date)}</strong></div><div><span>Idade</span><strong>{age===null?"—":age+" anos"}</strong></div>
        <div><span>Naturalidade</span><strong>{[player.birth_locality,player.birth_country].filter(Boolean).join(", ")||"—"}</strong></div><div><span>Nacionalidade</span><strong>{[player.nationality,player.second_nationality].filter(Boolean).join(" · ")||"—"}</strong></div>
        <div><span>Pé dominante</span><strong>{player.dominant_foot||"—"}</strong></div><div><span>Número preferido</span><strong>{player.preferred_number??"—"}</strong></div>
        <div><span>Contacto telefónico</span><strong>{player.contact_phone||"—"}</strong></div><div><span>Email de contacto</span><strong>{player.contact_email||"—"}</strong></div>
        <div><span>Peso</span><strong>{player.weight_kg===null?"—":player.weight_kg+" kg"}</strong></div><div><span>Altura</span><strong>{player.height_cm===null?"—":player.height_cm+" cm"}</strong></div>
        <div><span>Perímetro abdominal</span><strong>{player.abdominal_perimeter===null?"—":player.abdominal_perimeter+" cm"}</strong></div><div><span>IMC</span><strong>{player.bmi??"—"}</strong></div>
      </section>
      <PlayerCareerSection playerId={player.id} previousClub={player.previous_club} previousClubId={player.previous_club_id} canManage={false} isGoalkeeper={(player.positions??[]).includes("GR")} onPreviousClubChange={async () => Promise.resolve()} sectionNumber="05"/>
      <PlayerLifeDetails playerId={player.id} otherSports={player.other_sports} canManage={false} onSportsChange={async () => Promise.resolve()} sectionNumber="06"/>
      <PlayerPhysicalEvaluation playerId={player.id} canManage={false} sectionNumber="09"/>
      <PlayerTechnicalEvaluation playerId={player.id} canManage={false} sectionNumber="10"/>
      <PlayerTacticalEvaluation playerId={player.id} canManage={false} sectionNumber="11"/>
      <PlayerMedicalData playerId={player.id} canManage={false}/>
    </>}
  </div>;
}

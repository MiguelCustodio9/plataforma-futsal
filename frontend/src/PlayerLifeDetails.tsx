import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";

export function PlayerLifeDetails({playerId,otherSports,canManage,onSportsChange,sectionNumber="06"}:{playerId:string;otherSports:string|null;canManage:boolean;onSportsChange:(value:string)=>Promise<void>;sectionNumber?:string}) {
 const [sports,setSports]=useState<string[]>([]);const [sport,setSport]=useState("");
 const [student,setStudent]=useState(false);const [school,setSchool]=useState("");const [course,setCourse]=useState("");const [favorite,setFavorite]=useState("");const [periodType,setPeriodType]=useState("periodo");const [periodCount,setPeriodCount]=useState("3");
 const [workStatus,setWorkStatus]=useState("nao_trabalha");const [job,setJob]=useState("");const [workplace,setWorkplace]=useState("");
 const [grades,setGrades]=useState<Array<{id:string;period_number:number;subject:string;grade:string}>>([]);const [period,setPeriod]=useState("1");const [subject,setSubject]=useState("");const [grade,setGrade]=useState("");const [busy,setBusy]=useState(false);const [error,setError]=useState("");
 useEffect(()=>setSports(otherSports?otherSports.split(/[|,;]/).map(x=>x.trim()).filter(Boolean):[]),[otherSports]);
 useEffect(()=>{void (async()=>{const [ed,work,marks]=await Promise.all([supabase.from("player_education").select("*").eq("player_id",playerId).maybeSingle(),supabase.from("player_employment").select("*").eq("player_id",playerId).maybeSingle(),supabase.from("player_academic_grades").select("id,period_number,subject,grade").eq("player_id",playerId).order("period_number")]);if(ed.error||work.error||marks.error)throw ed.error??work.error??marks.error;if(ed.data){setStudent(ed.data.is_student);setSchool(ed.data.institution??"");setCourse(ed.data.year_course??"");setFavorite(ed.data.favorite_subject??"");setPeriodType(ed.data.period_type??"periodo");setPeriodCount(String(ed.data.period_count??3));}if(work.data){setWorkStatus(work.data.situation);setJob(work.data.job_title??"");setWorkplace(work.data.workplace??"");}setGrades(marks.data??[]);})().catch(e=>setError(e instanceof Error?e.message:"Erro ao carregar dados escolares e profissionais."));},[playerId]);
 const save=async()=>{setBusy(true);setError("");try{const ed=await supabase.from("player_education").upsert({player_id:playerId,is_student:student,institution:school.trim()||null,year_course:course.trim()||null,favorite_subject:favorite.trim()||null,period_type:student?periodType:null,period_count:student?Number(periodCount)||null:null},{onConflict:"player_id"});if(ed.error)throw ed.error;const w=await supabase.from("player_employment").upsert({player_id:playerId,situation:workStatus,job_title:job.trim()||null,workplace:workplace.trim()||null},{onConflict:"player_id"});if(w.error)throw w.error;await onSportsChange(sports.join(" | "));}catch(e){setError(e instanceof Error?e.message:"Não foi possível guardar.");}finally{setBusy(false);}};
 const addGrade=async()=>{if(!subject.trim()||!grade.trim())return;const r=await supabase.from("player_academic_grades").insert({player_id:playerId,period_number:Number(period),subject:subject.trim(),grade:grade.trim()}).select("id,period_number,subject,grade").single();if(r.error){setError(r.error.message);return;}setGrades(v=>[...v,r.data].sort((a,b)=>a.period_number-b.period_number));setSubject("");setGrade("");};
 const deleteGrade=async(id:string)=>{const r=await supabase.from("player_academic_grades").delete().eq("id",id);if(r.error){setError(r.error.message);return;}setGrades(v=>v.filter(x=>x.id!==id));};
 return <section className="roster-detail-section roster-life-section">
  <div className="roster-detail-section-title"><span>{sectionNumber}</span><div><h3>Estudos e atividade profissional</h3><p>Informação escolar, percurso profissional e atividades complementares</p></div></div>

  <div className="roster-life-overview">
   <article className={student?"roster-life-status-card is-active":"roster-life-status-card"}>
    <div className="roster-life-status-icon">▤</div><div><span>FORMAÇÃO</span><strong>{student?"Estudante":"Não estuda atualmente"}</strong><small>{student?(school||"Estabelecimento por indicar"):"Sem percurso escolar ativo indicado"}</small></div>
   </article>
   <article className={workStatus==="a_trabalhar"?"roster-life-status-card is-active":"roster-life-status-card"}>
    <div className="roster-life-status-icon">▣</div><div><span>SITUAÇÃO PROFISSIONAL</span><strong>{workStatus==="a_trabalhar"?"A trabalhar":workStatus==="desempregada"?"Desempregada":"Não trabalha"}</strong><small>{workStatus==="a_trabalhar"?(workplace||"Local de trabalho por indicar"):workStatus==="desempregada"?"Disponível para trabalhar":"Sem atividade profissional"}</small></div>
   </article>
  </div>

  <div className="roster-life-grid">
   <section className="roster-life-card">
    <div className="roster-life-card-heading"><div><span className="roster-life-kicker">PERCURSO ESCOLAR</span><h4>Estudos</h4></div><label className="roster-life-toggle"><input type="checkbox" checked={student} disabled={!canManage} onChange={e=>setStudent(e.target.checked)}/><span>{student?"A estudar":"Não estuda"}</span></label></div>
    {student?<><div className="roster-life-fields form-grid">
      <label><span>Estabelecimento de ensino</span><input disabled={!canManage} value={school} onChange={e=>setSchool(e.target.value)} placeholder="Nome da escola ou instituição"/></label>
      <label><span>Ano / curso</span><input disabled={!canManage} value={course} onChange={e=>setCourse(e.target.value)} placeholder="Ex.: 12.º ano · Ciências e Tecnologias"/></label>
      <label><span>Disciplina favorita</span><input disabled={!canManage} value={favorite} onChange={e=>setFavorite(e.target.value)} placeholder="Exceto Educação Física"/></label>
      <label><span>Organização do ano letivo</span><select disabled={!canManage} value={periodType} onChange={e=>setPeriodType(e.target.value)}><option value="periodo">Períodos</option><option value="modulo">Módulos</option><option value="semestre">Semestres</option></select></label>
      <label><span>Número de {periodType==="modulo"?"módulos":periodType==="semestre"?"semestres":"períodos"}</span><input disabled={!canManage} type="number" min="1" max="20" value={periodCount} onChange={e=>setPeriodCount(e.target.value)}/></label>
     </div>
     <div className="roster-grade-manager roster-grade-manager-embedded">
      <div className="roster-life-subheading"><div><span className="roster-life-kicker">AVALIAÇÃO ESCOLAR</span><h5>Notas por disciplina</h5></div><span className="roster-grade-count">{grades.length} {grades.length===1?"registo":"registos"}</span></div>
      {canManage&&<div className="roster-grade-composer">
       <label><span>{periodType==="modulo"?"Módulo":periodType==="semestre"?"Semestre":"Período"}</span><select value={period} onChange={e=>setPeriod(e.target.value)}>{Array.from({length:Math.max(1,Number(periodCount)||1)},(_,i)=><option key={i+1} value={i+1}>{i+1}.º</option>)}</select></label>
       <label className="roster-grade-subject"><span>Disciplina</span><input value={subject} onChange={e=>setSubject(e.target.value)} placeholder="Nome da disciplina"/></label>
       <label className="roster-grade-mark"><span>Nota</span><input value={grade} onChange={e=>setGrade(e.target.value)} placeholder="—"/></label>
       <button type="button" className="primary-button" disabled={!subject.trim()||!grade.trim()} onClick={()=>void addGrade()}>Adicionar nota</button>
      </div>}
      {grades.length? <div className="roster-grade-list">{grades.map(g=><div className="roster-grade-row" key={g.id}><span className="roster-grade-period">{g.period_number}.º</span><span className="roster-grade-subject-name">{g.subject}</span><strong>{g.grade}</strong>{canManage&&<button type="button" className="text-danger-button" onClick={()=>void deleteGrade(g.id)}>Remover</button>}</div>)}</div>:<div className="roster-grade-empty"><strong>Ainda não existem notas registadas</strong><span>Adiciona as disciplinas e respetivas notas para acompanhar a evolução escolar.</span></div>}
     </div>
    </>:<div className="roster-life-empty"><strong>Sem estudos registados</strong><span>Ativa a opção acima para indicar a escola, o ano ou curso e as notas.</span></div>}
   </section>

   <section className="roster-life-card roster-work-card">
    <div className="roster-life-card-heading"><div><span className="roster-life-kicker">PERCURSO PROFISSIONAL</span><h4>Trabalho</h4></div><span className="roster-life-card-symbol">▣</span></div>
    <label className="roster-life-full-field"><span>Situação profissional</span><select disabled={!canManage} value={workStatus} onChange={e=>setWorkStatus(e.target.value)}><option value="nao_trabalha">Não trabalha</option><option value="a_trabalhar">A trabalhar</option><option value="desempregada">Desempregada</option></select></label>
    {workStatus==="a_trabalhar"?<div className="roster-life-fields form-grid">
      <label><span>Função / profissão</span><input disabled={!canManage} value={job} onChange={e=>setJob(e.target.value)} placeholder="Função desempenhada"/></label>
      <label><span>Local de trabalho</span><input disabled={!canManage} value={workplace} onChange={e=>setWorkplace(e.target.value)} placeholder="Empresa ou instituição"/></label>
     </div>:<div className="roster-life-empty roster-work-empty"><strong>{workStatus==="desempregada"?"Sem emprego neste momento":"Sem atividade profissional"}</strong><span>{workStatus==="desempregada"?"A situação profissional pode ser atualizada quando necessário.":"Se começar a trabalhar, seleciona «A trabalhar» para indicar a função e o local."}</span></div>}
    {canManage&&<div className="roster-life-save"><button type="button" className="primary-button" disabled={busy} onClick={()=>void save()}>{busy?"A guardar…":"Guardar estudos e trabalho"}</button></div>}
   </section>
  </div>

  <section className="roster-sports-editor roster-life-card">
   <div className="roster-life-card-heading"><div><span className="roster-life-kicker">ATIVIDADES COMPLEMENTARES</span><h4>Outros desportos e atividades</h4></div></div>
   <p>Regista outras modalidades ou atividades praticadas pela atleta. Podes adicionar mais do que uma.</p>
   <div className="roster-sport-add"><input disabled={!canManage} value={sport} onChange={e=>setSport(e.target.value)} placeholder="Ex.: Natação, música, dança…"/><button type="button" className="secondary-button" disabled={!canManage||!sport.trim()} onClick={()=>{setSports(v=>[...v,sport.trim()]);setSport("");}}>Adicionar</button></div>
   <div className="roster-sport-tags">{sports.map((s,i)=><span key={s+"-"+i}>{s}{canManage&&<button type="button" onClick={()=>setSports(v=>v.filter((_,j)=>j!==i))} aria-label={"Remover "+s}>×</button>}</span>)}</div>
   {canManage&&<div className="roster-life-save"><button type="button" className="primary-button" disabled={busy} onClick={()=>void save()}>Guardar atividades</button></div>}
  </section>
  {error&&<p className="form-error" role="alert">{error}</p>}
 </section>;
}

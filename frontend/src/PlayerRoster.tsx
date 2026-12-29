import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { useAutoDismissMessage } from "./lib/useAutoDismissMessage";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";
import { PlayerCareerSection } from "./PlayerCareerSection";
import { PlayerLifeDetails } from "./PlayerLifeDetails";
import { PlayerPhysicalEvaluation } from "./PlayerPhysicalEvaluation";
import { PlayerTechnicalEvaluation } from "./PlayerTechnicalEvaluation";
import { PlayerTacticalEvaluation } from "./PlayerTacticalEvaluation";
import { PlayerMedicalData } from "./PlayerMedicalData";
import { PlayerEvolutionReport } from "./PlayerEvolutionReport";
import geo from "countrycitystatejson/client";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { ConfirmDialog } from "./ConfirmDialog";
import { downloadClubPdf, type PdfSection } from "./lib/pdfExport";

type PlayerStatus = "ativa" | "lesionada" | "inativa" | "arquivada";
type PlayerTrainingStat = { session_id: string; session_date: string; session_number: number | null; status: "present" | "absent" | "injured" | "excused"; rpe: number | null };
const PLAYER_STAT_LABELS:Record<string,string>={goal:"Golos",own_goal:"Autogolos",assist:"Assistências",shot_on_target:"Remates à baliza",shot_off_target:"Remates para fora",shot_post:"Remates ao poste",shot_blocked:"Remates bloqueados",pass_success:"Passes certos",pass_failed:"Passes falhados",dribble_success:"Dribles certos",dribble_failed:"Dribles falhados",recovery:"Recuperações",anticipation:"Antecipações",interception:"Interceções",tackle:"Desarmes",turnover:"Perdas de bola",foul_committed:"Faltas cometidas",foul_suffered:"Faltas sofridas",big_chance_converted:"Grandes oportunidades aproveitadas",big_chance_missed:"Grandes oportunidades falhadas",error_causing_goal:"Erros que originaram golos",keeper_save_incomplete:"Defesas incompletas da GR",keeper_save_complete:"Defesas completas da GR",keeper_difficult_save:"Defesas difíceis da GR",keeper_big_chance_saved:"Grandes oportunidades defendidas",keeper_goal_conceded:"Golos sofridos pela GR",keeper_distribution_success:"Reposições certas da GR",keeper_distribution_failed:"Reposições falhadas da GR",keeper_exit_success:"Saídas certas da GR",keeper_exit_failed:"Saídas falhadas da GR",keeper_foot_play_success:"Saídas de pés certas da GR",keeper_foot_play_failed:"Saídas de pés falhadas da GR",yellow_card:"Cartões amarelos",red_card:"Cartões vermelhos",five_appearances:"Partes com presença no cinco",second_five_appearances:"Presenças no 2.º cinco",starting_five_appearances:"Titularidades",position_appearances_gr:"Presenças na baliza",position_appearances_fixo:"Presenças a fixo",position_appearances_ala_e:"Presenças a ala esquerda",position_appearances_ala_d:"Presenças a ala direita",position_appearances_pivot:"Presenças a pivot"};
type PlayerMatchStat = { match_id:string; season_label:string; match_date:string|null; rating:number|null; minutes_played:number|null; goals:number|null; assists:number|null; goals_conceded:number|null; stats:Record<string,number>|null; position_minutes:Record<string,number>|null; is_starting:boolean; substitute_appearances:number };
type PlayerConvocationStat = { match_id:string; status:string };
type Player = {
  id: string; profile_id: string | null; name: string; full_name: string; sex: string | null; positions: string[];
  birth_date: string; birth_country: string | null; birth_locality: string | null;
  nationality: string | null; second_nationality: string | null; dominant_foot: string | null;
  preferred_number: number | null; practice_years: number | null;
  previous_club: string | null; previous_club_id: string | null; other_sports: string | null;
  weight_kg: number | null; height_cm: number | null; bmi: number | null;
  photo_path: string | null; status: PlayerStatus; contact_phone: string | null; contact_email: string | null;
};
type GuardianContacts = { father_name: string; father_phone: string; mother_name: string; mother_phone: string; guardian_email: string };
type CareerEntry = { id?: string; club_name: string; team_name: string; team_hierarchy?: string; sport?: string; other_sport?: string; season_label: string; start_date: string; end_date: string; games_played: string; goals: string; assists: string; goals_conceded: string };
const CURRENT_SEASON_LABEL = "2026/2027";
const positions = ["GR", "Fixo", "Ala", "Pivot", "Universal"];
const countries = geo.getCountries().map(country => {
  const localized = new Intl.DisplayNames(["pt-PT"], { type: "region" }).of(country.shortName);
  return { code: country.shortName, name: String(localized && localized !== country.shortName ? localized : country.name ?? country.shortName), sourceName: country.name ?? country.shortName, dialCode: country.phone ?? "", emoji: country.emoji ?? "" };
}).sort((a, b) => a.name.localeCompare(b.name, "pt-PT"));
const countryCodeForName = (name: string | null | undefined) => countries.find(country => country.name === name || country.sourceName === name)?.code ?? "";
const positionLabels: Record<string, string> = { GR: "Guarda-Redes", Fixo: "Fixo", Ala: "Ala", Pivot: "Pivot", Universal: "Universal" };
const statusLabels: Record<PlayerStatus, string> = {
  ativa: "Ativa", lesionada: "Lesionada", inativa: "Inativa", arquivada: "Arquivada",
};
const statusIcons: Record<PlayerStatus, string> = { ativa: "✓", lesionada: "+", inativa: "Ⅱ", arquivada: "▣" };
function PlayerSportStatus({ status }: { status: PlayerStatus }) {
  return <span className={`player-sport-status player-sport-status-${status}`}><span aria-hidden="true">{statusIcons[status]}</span>{statusLabels[status]}</span>;
}

function PlayerStatusSelect({ playerName, status, disabled, onChange }: { playerName: string; status: PlayerStatus; disabled: boolean; onChange: (status: PlayerStatus) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: globalThis.PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);
  return <div ref={rootRef} className={`roster-status-picker roster-status-control-${status}`}>
    <button type="button" className="roster-status-trigger" aria-label={`Estado desportivo de ${playerName}`} aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={() => setOpen(value => !value)}>
      <span className="roster-status-indicator" aria-hidden="true" />
      <span className="roster-status-current">{statusLabels[status]}</span>
      <span className={`roster-status-chevron${open ? " is-open" : ""}`} aria-hidden="true" />
    </button>
    {open && <div className="roster-status-menu" role="listbox" aria-label={`Escolher estado de ${playerName}`}>
      {(Object.entries(statusLabels) as [PlayerStatus, string][]).map(([value, label]) => <button type="button" role="option" aria-selected={status === value} key={value} className={`roster-status-option roster-status-option-${value}`} onClick={() => { setOpen(false); if (status !== value) onChange(value); }}>
        <span className="roster-status-option-dot" aria-hidden="true" />
        <span>{label}</span>
        {status === value && <span className="roster-status-option-check" aria-hidden="true">✓</span>}
      </button>)}
    </div>}
  </div>;
}
const emptyForm = {
  name: "", full_name: "", sex: "Feminino", positions: [] as string[], birth_date: "",
  birth_country: "", birth_locality: "", nationality: "Portuguesa", second_nationality: "",
  dominant_foot: "Direito", preferred_number: "", practice_years: "", previous_club: "",
  other_sports: "", weight_kg: "", height_cm: "", status: "ativa" as PlayerStatus,
  contact_phone: "", contact_email: "",
};
const emptyGuardianContacts = (): GuardianContacts => ({ father_name: "", father_phone: "", mother_name: "", mother_phone: "", guardian_email: "" });
const emptyCareer = (): CareerEntry => ({ club_name: "", team_name: "", season_label: "", start_date: "", end_date: "", games_played: "", goals: "", assists: "", goals_conceded: "" });

function parseDatePt(date: string) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date.trim());
  if (!match) throw new Error("Indica a data no formato dd/mm/aaaa.");
  const [, day, month, year] = match;
  const parsed = new Date(Number(year), Number(month)-1, Number(day));
  if (parsed.getFullYear() !== Number(year) || parsed.getMonth() !== Number(month)-1 || parsed.getDate() !== Number(day)) throw new Error("Indica uma data válida.");
  return `${year}-${month}-${day}`;
}

function ageFromDate(date: string) {
  if (!date) return "—";
  const birth = new Date(`${date}T00:00:00`);
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  if (now.getMonth() < birth.getMonth() || (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())) age--;
  return age >= 0 ? String(age) : "—";
}


type EditableDetailFieldProps = {
  label: string;
  value: string | number | null | undefined;
  canEdit: boolean;
  type?: "text" | "date" | "number" | "email" | "tel" | "select" | "positions" | "country" | "locality" | "phone";
  options?: string[];
  suffix?: string;
  countryCode?: string;
  onSave: (value: string) => Promise<void>;
};
function EditableDetailField({ label, value, canEdit, type = "text", options = [], suffix = "", countryCode = "", onSave }: EditableDetailFieldProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value == null ? "" : String(value));
  const [secondaryPosition, setSecondaryPosition] = useState((String(value ?? "").split(/[·,]/)[1] ?? "").trim());
  const [phoneCountry, setPhoneCountry] = useState("PT");
  const [phoneDraft, setPhoneDraft] = useState("");
  const [localityOptions, setLocalityOptions] = useState<string[]>([]);
  const [localitySearch, setLocalitySearch] = useState("");
  const [localitiesLoading, setLocalitiesLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!editing) {
      setDraft(value == null ? "" : type === "date" ? formatDatePt(String(value)) : String(value));
      setSecondaryPosition((String(value ?? "").split(/[·,]/)[1] ?? "").trim());
      if (type === "phone") {
        const parsed = value ? parsePhoneNumberFromString(String(value), "PT") : undefined;
        setPhoneCountry(parsed?.country ?? "PT");
        setPhoneDraft(parsed?.nationalNumber ?? String(value ?? ""));
      }
    }
  }, [value, editing, type]);
  useEffect(() => {
    if (!editing || type !== "locality" || !countryCode) { setLocalityOptions([]); return; }
    let cancelled = false;
    setLocalitiesLoading(true);
    const load = async () => {
      try {
        const states = geo.getStatesByShort(countryCode) ?? [];
        const groups = await Promise.all(states.map((state: string) => geo.getCities(countryCode, state)));
        const names = [...new Set(groups.flatMap((cities: string[] | null) => cities ?? []))].sort((a,b) => a.localeCompare(b, "pt-PT"));
        if (!cancelled) setLocalityOptions(names);
      } catch (e) {
        console.error("Não foi possível carregar as localidades:", e);
        if (!cancelled) setLocalityOptions([]);
      } finally { if (!cancelled) setLocalitiesLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [editing, type, countryCode]);
  const commit = async () => {
    setBusy(true); setError("");
    try {
      let nextValue = type === "positions" ? [draft, secondaryPosition].filter(Boolean).join(" · ") : type === "date" ? (draft.trim() ? parseDatePt(draft) : "") : draft;
      if (type === "phone" && phoneDraft.trim()) {
        const parsed = parsePhoneNumberFromString(phoneDraft, phoneCountry as never);
        if (!parsed || !parsed.isValid() || parsed.country !== phoneCountry) throw new Error("Indica um número válido para o país selecionado.");
        nextValue = parsed.number;
      } else if (type === "phone") nextValue = "";
      await onSave(nextValue);
      setEditing(false);
    }
    catch (e) { setError(e instanceof Error ? e.message : "Não foi possível guardar."); }
    finally { setBusy(false); }
  };
  return <div className="roster-editable-field">
    <span>{label}</span>
    {editing ? <div className="roster-editable-control">
      {type === "select" || type === "country" ? <select autoFocus value={draft} onChange={e => setDraft(e.target.value)}><option value="">{type === "country" ? (label === "Segunda nacionalidade" ? "Sem segunda nacionalidade" : "Selecionar país") : "Por definir"}</option>{type === "country" && draft && !countries.some(c => c.name === draft) && <option value={draft}>{draft}</option>}{(type === "country" ? countries.map(c => c.name) : options).map(option => <option key={option} value={option}>{type === "select" && label === "Estado desportivo" ? statusLabels[option as PlayerStatus] : option}</option>)}</select>
        : type === "positions" ? <><label className="roster-position-edit"><span>Posição principal</span><select autoFocus value={draft} onChange={e => { setDraft(e.target.value); if (e.target.value === "Universal") setSecondaryPosition(""); }}><option value="">Selecionar posição</option>{options.map(option => <option key={option} value={option}>{positionLabels[option] ?? option}</option>)}</select></label><label className="roster-position-edit"><span>Posição secundária</span><select value={secondaryPosition} disabled={!draft || draft === "Universal"} onChange={e => setSecondaryPosition(e.target.value)}><option value="">Sem posição secundária</option>{options.filter(option => option !== draft && option !== "Universal").map(option => <option key={option} value={option}>{positionLabels[option] ?? option}</option>)}</select></label></>
        : type === "locality" ? <><input type="search" value={localitySearch} onChange={e=>setLocalitySearch(e.target.value)} placeholder="Pesquisar localidade…"/><select autoFocus value={draft} onChange={e=>setDraft(e.target.value)} disabled={!countryCode||localitiesLoading}><option value="">{localitiesLoading ? "A carregar localidades…" : !countryCode ? "Seleciona primeiro o país" : "Selecionar localidade"}</option>{localityOptions.filter(city=>city.toLocaleLowerCase("pt-PT").includes(localitySearch.toLocaleLowerCase("pt-PT"))).map(city=><option key={city} value={city}>{city}</option>)}</select></>
        : type === "phone" ? <div className="roster-phone-control"><select aria-label="Indicativo telefónico" value={phoneCountry} onChange={e=>setPhoneCountry(e.target.value)}>{countries.filter(c=>c.dialCode).map(c=><option key={c.code} value={c.code}>{c.name} (+{c.dialCode})</option>)}</select><input autoFocus type="tel" inputMode="tel" value={phoneDraft} onChange={e=>setPhoneDraft(e.target.value)} placeholder="Número de telemóvel"/></div>
        : <input autoFocus type={type === "date" ? "text" : type} inputMode={type === "date" ? "numeric" : undefined} placeholder={type === "date" ? "dd/mm/aaaa" : undefined} min={type === "number" && label === "Número preferido" ? 1 : undefined} max={type === "number" && label === "Número preferido" ? 99 : undefined} step={type === "number" ? "any" : undefined} value={draft} onChange={e => setDraft(e.target.value)} />}
      <div className="roster-editable-actions">
        <button type="button" className="roster-field-save" onClick={() => void commit()} disabled={busy}>{busy ? "…" : "Guardar"}</button>
        <button type="button" className="roster-field-cancel" onClick={() => { setEditing(false); setError(""); }} disabled={busy}>Cancelar</button>
      </div>
      {error && <small className="roster-field-error">{error}</small>}
    </div> : <div className="roster-editable-value">
      <strong>{value == null || value === "" ? "—" : (type === "positions" ? String(value).split(/[·,]/).map(p=>positionLabels[p.trim()] ?? p.trim()).join(" · ") : type === "phone" && value ? (parsePhoneNumberFromString(String(value), "PT")?.formatInternational() ?? value) : type === "date" ? formatDatePt(String(value)) : type === "select" && label === "Estado desportivo" ? (statusLabels[String(value) as PlayerStatus] ?? String(value)) : String(value)) + suffix}</strong>
      {canEdit && <button type="button" className="roster-field-pencil" aria-label={`Editar ${label}`} title={`Editar ${label}`} onClick={() => setEditing(true)}>✎</button>}
    </div>}
  </div>;
}

export function PlayerRoster({ canManage, playerProfileId, initialPlayerId, initialDetailTab }: { canManage: boolean; playerProfileId?: string; initialPlayerId?: string; initialDetailTab?: string }) {
  const [players, setPlayers] = useState<Player[]>([]);
  const [statusSaving, setStatusSaving] = useState<Record<string, boolean>>({});
  const [statusErrors, setStatusErrors] = useState<Record<string, string>>({});
  const [teamLeadership, setTeamLeadership] = useState({ captain_player_id: "", vice_captain_player_id: "", third_captain_player_id: "" });
  const [leadershipLoading, setLeadershipLoading] = useState(true);
  const [leadershipSaving, setLeadershipSaving] = useState(false);
  const [leadershipError, setLeadershipError] = useState("");
  const [leadershipMessage, setLeadershipMessage] = useAutoDismissMessage();
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [cropSource, setCropSource] = useState("");
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const [photoPreview, setPhotoPreview] = useState<{ file: File; url: string } | null>(null);
  const cropStageRef = useRef<HTMLDivElement>(null);
  const cropImageRef = useRef<HTMLImageElement>(null);
  const cropDragRef = useRef<{ pointerId: number; x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const [accountStatuses, setAccountStatuses] = useState<Record<string, string>>({});
  const [playersWhoLeftDuringSeason, setPlayersWhoLeftDuringSeason] = useState<string[]>([]);
  const [clubDepartureTarget, setClubDepartureTarget] = useState<Player | null>(null);
  const [clubDepartureBusy, setClubDepartureBusy] = useState(false);
  const [clubDepartureError, setClubDepartureError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Todas");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [creationEmail, setCreationEmail] = useState("");
  const [pendingCreatedPlayerId, setPendingCreatedPlayerId] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<Player | null>(null);
  const [playerTrainingStats, setPlayerTrainingStats] = useState<PlayerTrainingStat[]>([]);
  const [trainingStatsLoading, setTrainingStatsLoading] = useState(false);
  const [trainingStatsError, setTrainingStatsError] = useState("");
  const [playerMatchStats,setPlayerMatchStats]=useState<PlayerMatchStat[]>([]);
  const [playerConvocationStats,setPlayerConvocationStats]=useState<PlayerConvocationStat[]>([]);
  const [matchStatsLoading,setMatchStatsLoading]=useState(false);
  const [matchStatsError,setMatchStatsError]=useState("");
  useEffect(() => () => {
    try {
      sessionStorage.removeItem("futsal-roster-player-id");
      sessionStorage.removeItem("futsal-roster-detail-tab");
      sessionStorage.removeItem("futsal-roster-scroll-y");
    } catch { /* O armazenamento da sessão pode estar indisponível. */ }
  }, []);
  const [guardianContacts, setGuardianContacts] = useState<GuardianContacts>(emptyGuardianContacts());
  const [careerHistory, setCareerHistory] = useState<CareerEntry[]>([]);
  const [detailGuardianContacts, setDetailGuardianContacts] = useState<GuardianContacts>(emptyGuardianContacts());
  const [accountInfo,setAccountInfo]=useState<{email:string;status:string}|null>(null);
  const [accountEmail,setAccountEmail]=useState("");
  const [accountBusy,setAccountBusy]=useState(false);
  const [accountMessage, setAccountMessage] = useAutoDismissMessage();
  const [accountError,setAccountError]=useState("");
  const [confirmDeleteAccount,setConfirmDeleteAccount]=useState(false);
  const [archiveTarget,setArchiveTarget]=useState<Player|null>(null);
  const [archiveBusy,setArchiveBusy]=useState(false);
  const [activeDetailTab,setActiveDetailTab] = useState("dados");

  const loadPlayers = useCallback(async () => {
    setLoading(true); setError("");
    try {
      let playerQuery = supabase.from("players")
        .select("id,profile_id,name,full_name,sex,positions,birth_date,birth_country,birth_locality,nationality,second_nationality,dominant_foot,preferred_number,practice_years,previous_club,previous_club_id,other_sports,weight_kg,height_cm,bmi,photo_path,status,contact_phone,contact_email")
        .order("name", { ascending: true });
      if (playerProfileId) playerQuery = playerQuery.eq("profile_id", playerProfileId);
      const { data, error: loadError } = await playerQuery;
      if (loadError) throw loadError;
      const rows = (data ?? []) as Player[];
      const photoPaths = [...new Set(rows.flatMap((player) => player.photo_path ? [player.photo_path] : []))];
      const photoUrlByPath = new Map<string, string>();
      if (photoPaths.length) {
        const { data: signedPhotos, error: photoError } = await supabase.storage.from("profile-photos").createSignedUrls(photoPaths, 3600);
        if (photoError) console.warn("Não foi possível carregar as fotografias do Plantel:", photoError.message);
        for (const photo of signedPhotos ?? []) if (photo.path && photo.signedUrl) photoUrlByPath.set(photo.path, photo.signedUrl);
      }
      setPhotoUrls(Object.fromEntries(rows.flatMap((player) => {
        const url = player.photo_path ? photoUrlByPath.get(player.photo_path) : undefined;
        return url ? [[player.id, url]] : [];
      })));
      setPlayers(rows);
      if (!playerProfileId) {
        const { data: clubStatusData, error: clubStatusError } = await supabase.functions.invoke("manage-player-account", {
          body: { action: "get_club_statuses", seasonLabel: CURRENT_SEASON_LABEL }
        });
        if (clubStatusError || clubStatusData?.error) {
          console.warn("Não foi possível consultar o histórico de saídas do clube:", clubStatusData?.error || clubStatusError?.message);
        } else {
          setPlayersWhoLeftDuringSeason(Array.isArray(clubStatusData?.leftPlayerIds) ? clubStatusData.leftPlayerIds.filter((id: unknown): id is string => typeof id === "string") : []);
        }
      }
      if (playerProfileId) setSelected(rows.find(player => player.id === initialPlayerId) ?? rows[0] ?? null);
      else if (initialPlayerId) setSelected(rows.find(player => player.id === initialPlayerId) ?? null);
      if (initialDetailTab && ["dados","fisica","tecnica","tatica","medicos","estatisticas","evolucao","treinos"].includes(initialDetailTab)) setActiveDetailTab(initialDetailTab);
      setLeadershipLoading(!playerProfileId);
      const leadershipResult = playerProfileId ? null : await supabase.from("team_season_leadership")
        .select("captain_player_id,vice_captain_player_id,third_captain_player_id")
        .eq("season_label", CURRENT_SEASON_LABEL)
        .maybeSingle();
      if (leadershipResult?.error) {
        console.error("Não foi possível carregar as capitanias:", leadershipResult.error);
        setLeadershipError("Não foi possível carregar as capitanias. Confirma se a migration das capitanias foi aplicada.");
        setTeamLeadership({ captain_player_id: "", vice_captain_player_id: "", third_captain_player_id: "" });
      } else {
        setLeadershipError("");
        setTeamLeadership({
          captain_player_id: leadershipResult?.data?.captain_player_id ?? "",
          vice_captain_player_id: leadershipResult?.data?.vice_captain_player_id ?? "",
          third_captain_player_id: leadershipResult?.data?.third_captain_player_id ?? "",
        });
      }
      setLeadershipLoading(false);
      const statusEntries = playerProfileId ? [] : await Promise.all(rows.map(async (player) => {
        if (!player.profile_id) return [player.id, "Sem conta"] as const;
        const { data: account, error: accountError } = await supabase.functions.invoke("manage-player-account", { body: { action: "get", playerId: player.id } });
        if (accountError || account?.error) {
          console.warn("Não foi possível carregar o estado da conta:", accountError?.message ?? account?.error);
          return [player.id, "Indisponível"] as const;
        }
        return [player.id, typeof account?.status === "string" ? account.status : "Indisponível"] as const;
      }));
      setAccountStatuses(Object.fromEntries(statusEntries));
    } catch (loadError) {
      console.error("Erro ao carregar Plantel:", loadError);
      setError("Não foi possível carregar o Plantel. Confirma se a migration do módulo foi aplicada e se tens permissões.");
    } finally { setLoading(false); }
  }, [playerProfileId, initialPlayerId, initialDetailTab]);

  useEffect(() => { void loadPlayers(); }, [loadPlayers]);


  const saveTeamLeadership = async () => {
    if (!canManage) return;
    const assigned = [teamLeadership.captain_player_id, teamLeadership.vice_captain_player_id, teamLeadership.third_captain_player_id].filter(Boolean);
    if (new Set(assigned).size !== assigned.length) {
      setLeadershipError("Cada função deve ser atribuída a uma jogadora diferente.");
      return;
    }
    const validPlayerIds = new Set(players.map(player => player.id));
    if (assigned.some(playerId => !validPlayerIds.has(playerId))) {
      setLeadershipError("Seleciona jogadoras que pertençam ao plantel.");
      return;
    }
    setLeadershipSaving(true);
    setLeadershipError("");
    setLeadershipMessage("");
    try {
      const { error: saveError } = await supabase.from("team_season_leadership").upsert({
        season_label: CURRENT_SEASON_LABEL,
        captain_player_id: teamLeadership.captain_player_id || null,
        vice_captain_player_id: teamLeadership.vice_captain_player_id || null,
        third_captain_player_id: teamLeadership.third_captain_player_id || null,
      }, { onConflict: "season_label" });
      if (saveError) throw saveError;
      setLeadershipMessage("Capitanias guardadas para a época " + CURRENT_SEASON_LABEL + ".");
    } catch (saveError) {
      console.error("Erro ao guardar capitanias:", saveError);
      setLeadershipError(saveError instanceof Error ? saveError.message : "Não foi possível guardar as capitanias.");
    } finally {
      setLeadershipSaving(false);
    }
  };

  const filtered = useMemo(() => players.filter((player) =>
    [player.name, player.full_name, ...(player.positions ?? [])].join(" ").toLocaleLowerCase("pt-PT")
      .includes(query.toLocaleLowerCase("pt-PT")) &&
    (statusFilter === "Todas" || player.status === statusFilter)
  ), [players, query, statusFilter]);


  const saveBirthCountry = async (countryName: string) => {
    if (!canManage || !selected) return;
    if ((countryName || null) === selected.birth_country) return;
    const { error } = await supabase.from("players").update({ birth_country: countryName || null, birth_locality: null }).eq("id", selected.id);
    if (error) throw error;
    const updated = { ...selected, birth_country: countryName || null, birth_locality: null };
    setSelected(updated);
    setPlayers(current => current.map(player => player.id === selected.id ? updated : player));
  };

  const changePlayerStatus = async (player: Player, status: PlayerStatus) => {
    if (!canManage || player.status === status || statusSaving[player.id]) return;
    setStatusSaving(current => ({ ...current, [player.id]: true }));
    setStatusErrors(current => ({ ...current, [player.id]: "" }));
    try {
      const { data, error: updateError } = await supabase.from("players")
        .update({ status })
        .eq("id", player.id)
        .select("id,status")
        .single();
      if (updateError) throw updateError;
      if (!data || data.status !== status) throw new Error("A alteração não foi confirmada pela base de dados.");
      setPlayers(current => current.map(item => item.id === player.id ? { ...item, status } : item));
      setSelected(current => current?.id === player.id ? { ...current, status } : current);
    } catch (saveError) {
      console.error("Erro ao alterar estado desportivo da atleta:", saveError);
      setStatusErrors(current => ({ ...current, [player.id]: saveError instanceof Error ? saveError.message : "Não foi possível alterar o estado." }));
    } finally {
      setStatusSaving(current => ({ ...current, [player.id]: false }));
    }
  };

  const savePlayerDetailField = async (field: keyof Player, rawValue: string) => {
    if (!canManage || !selected) return;
    let value: unknown = rawValue.trim() || null;
    if (["preferred_number", "practice_years", "weight_kg", "height_cm"].includes(field)) {
      value = rawValue.trim() === "" ? null : Number(rawValue.replace(",", "."));
      if (value !== null && !Number.isFinite(value as number)) throw new Error("Indica um valor numérico válido.");
      if (field === "preferred_number" && value !== null && (!Number.isInteger(value as number) || (value as number) < 1 || (value as number) > 99)) throw new Error("O número preferido tem de estar entre 1 e 99.");
    }
    if (field === "positions") value = rawValue.split(/[·,]/).map(x => x.trim()).filter(Boolean);
    const { error } = await supabase.from("players").update({ [field]: value }).eq("id", selected.id);
    if (error) throw error;
    const updated = { ...selected, [field]: value } as Player;
    if (field === "weight_kg" || field === "height_cm") {
      const weight = field === "weight_kg" ? value as number | null : selected.weight_kg;
      const height = field === "height_cm" ? value as number | null : selected.height_cm;
      const bmi = weight && height ? Number((weight / Math.pow(height / 100, 2)).toFixed(2)) : null;
      const bmiResult = await supabase.from("players").update({ bmi }).eq("id", selected.id);
      if (bmiResult.error) throw bmiResult.error;
      updated.bmi = bmi;
    }
    setSelected(updated);
    setPlayers(current => current.map(player => player.id === selected.id ? updated : player));
  };
  const savePlayerClub = async (clubId: string | null, clubName: string) => {
    if (!canManage || !selected) return;
    const payload = { previous_club_id: clubId, previous_club: clubName.trim() || null };
    const { error } = await supabase.from("players").update(payload).eq("id", selected.id);
    if (error) throw error;
    const updated = { ...selected, ...payload };
    setSelected(updated);
    setPlayers(current => current.map(player => player.id === selected.id ? updated : player));
  };

  const saveGuardianDetailField = async (field: keyof GuardianContacts, value: string) => {
    if (!canManage || !selected) return;
    const next = { ...detailGuardianContacts, [field]: value };
    const payload = { player_id: selected.id, father_name: next.father_name.trim() || null, father_phone: next.father_phone.trim() || null, mother_name: next.mother_name.trim() || null, mother_phone: next.mother_phone.trim() || null, guardian_email: next.guardian_email.trim() || null };
    const { error } = await supabase.from("player_guardian_contacts").upsert(payload, { onConflict: "player_id" });
    if (error) throw error;
    setDetailGuardianContacts(next);
  };

  const loadRelated = async (playerId: string) => {
    const [gc, cr] = await Promise.all([
      supabase.from("player_guardian_contacts").select("father_name,father_phone,mother_name,mother_phone,guardian_email").eq("player_id", playerId).maybeSingle(),
      supabase.from("player_career_history").select("id,club_name,team_name,team_hierarchy,sport,other_sport,season_label,start_date,end_date,games_played,goals,assists,goals_conceded").eq("player_id", playerId).order("season_label", { ascending: false }).order("start_date", { ascending: false }),
    ]);
    if (gc.error) throw gc.error;
    if (cr.error) throw cr.error;
    return {
      guardianContacts: {
        father_name: gc.data?.father_name ?? "", father_phone: gc.data?.father_phone ?? "",
        mother_name: gc.data?.mother_name ?? "", mother_phone: gc.data?.mother_phone ?? "",
        guardian_email: gc.data?.guardian_email ?? "",
      },
      career: (cr.data ?? []).map((x) => ({...x,team_name:x.team_name ?? "",season_label:x.season_label ?? "",start_date:x.start_date ?? "",end_date:x.end_date ?? "",games_played:x.games_played?.toString() ?? "",goals:x.goals?.toString() ?? "",assists:x.assists?.toString() ?? "",goals_conceded:x.goals_conceded?.toString() ?? ""})) as CareerEntry[],
    };
  };

  const managePlayerAccount = async (action:"get"|"create"|"update_email"|"delete", player: Player | null = selected, emailOverride = accountEmail) => {
    if(!player||(action!=="get"&&!canManage))return;
    setAccountBusy(true);setAccountError("");setAccountMessage("");
    try{
      const {data,error}=await supabase.functions.invoke("manage-player-account",{body:{action,playerId:player.id,...(action==="create"||action==="update_email"?{email:emailOverride}:{})}});
      if(error||data?.error)throw new Error(data?.error||error?.message||"Não foi possível concluir a operação.");
      setAccountMessage(data?.message||"");
      if(action==="get"){setAccountInfo({email:data.email||"",status:data.status||""});setAccountEmail(data.email||"");setSelected(current=>current?.id===player.id?{...current,contact_email:data.email||null}:current);}
      else if(action==="create"){const createdEmail=data.email||emailOverride;setAccountInfo({email:createdEmail,status:"convite_pendente"});setAccountEmail(createdEmail);setSelected(current=>current?.id===player.id?{...current,profile_id:data.profileId||current.profile_id,contact_email:createdEmail}:current);setAccountStatuses(current=>({...current,[player.id]:"convite_pendente"}));await loadPlayers();}
      else if(action==="update_email"){const updatedEmail=data.email||emailOverride.trim().toLowerCase();setAccountInfo(current=>current?{...current,email:updatedEmail}:{email:updatedEmail,status:data?.status||""});setAccountEmail(updatedEmail);setSelected(current=>current?.id===player.id?{...current,contact_email:updatedEmail}:current);}
      else if(action==="delete"){setAccountInfo(null);setSelected(current=>current?.id===player.id?{...current,profile_id:null,contact_email:null}:current);setAccountStatuses(current=>({...current,[player.id]:"Sem conta"}));await loadPlayers();}
    }catch(e){const message=e instanceof Error?e.message:"Erro inesperado.";setAccountError(message);if(!selected)setError(message);if(action==="update_email")throw e;}
    finally{setAccountBusy(false);}
  };
  useEffect(()=>{if(selected?.profile_id)void managePlayerAccount("get");else{setAccountInfo(null);setAccountEmail("");setAccountMessage("");setAccountError("");}},[selected?.id,selected?.profile_id]);
  const openNew = () => {
    if(!canManage)return;
    setEditingId(null); setForm(emptyForm); setCreationEmail(""); setPendingCreatedPlayerId(null); setGuardianContacts(emptyGuardianContacts()); setCareerHistory([]);
    setFormError(""); setShowForm(true);
  };


  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if(!canManage)return; setFormError("");
    if (!editingId) {
      const email = creationEmail.trim().toLowerCase();
      if (!form.name.trim() || !form.full_name.trim() || !form.birth_date || !email) {
        setFormError("Preenche o nome, nome completo, data de nascimento e email.");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
        setFormError("Indica um endereço de email válido.");
        return;
      }
      setSaving(true);
      try {
        let playerId = pendingCreatedPlayerId;
        if (!playerId) {
          const createdPlayer = await supabase.from("players").insert({
            name: form.name.trim(),
            full_name: form.full_name.trim(),
            birth_date: form.birth_date,
          }).select("id").single();
          if (createdPlayer.error) throw createdPlayer.error;
          playerId = createdPlayer.data.id;
          setPendingCreatedPlayerId(playerId);
        }
        const { data, error: accountError } = await supabase.functions.invoke("manage-player-account", {
          body: { action: "create", playerId, email },
        });
        if (accountError || data?.error) {
          throw new Error(data?.error || accountError?.message || "A ficha foi criada, mas não foi possível criar a conta. Corrige o email ou tenta novamente.");
        }
        setPendingCreatedPlayerId(null);
        await loadPlayers();
        setShowForm(false);
      } catch (saveError) {
        console.error("Erro ao criar jogadora e conta:", saveError);
        const message = saveError && typeof saveError === "object" && "message" in saveError && typeof saveError.message === "string"
          ? saveError.message
          : "Erro inesperado ao criar a ficha ou a conta de acesso.";
        setFormError(message);
      } finally {
        setSaving(false);
      }
      return;
    }
    if (!form.name.trim() || !form.full_name.trim() || !form.birth_date) {
      setFormError("Preenche o nome, nome completo e data de nascimento."); return;
    }
    const number = form.preferred_number ? Number(form.preferred_number) : null;
    const years = form.practice_years ? Number(form.practice_years) : null;
    const weight = form.weight_kg ? Number(form.weight_kg.replace(",", ".")) : null;
    const height = form.height_cm ? Number(form.height_cm.replace(",", ".")) : null;
    if (number !== null && (!Number.isInteger(number) || number < 1 || number > 99)) { setFormError("O número preferido deve estar entre 1 e 99."); return; }
    if (years !== null && (!Number.isInteger(years) || years < 0 || years > 80)) { setFormError("Confirma os anos de prática."); return; }
    if (weight !== null && (!Number.isFinite(weight) || weight < 1 || weight > 300)) { setFormError("Confirma o peso em quilogramas (1–300)."); return; }
    if (height !== null && (!Number.isFinite(height) || height < 50 || height > 250)) { setFormError("Confirma a altura em centímetros (50–250)."); return; }
    if ((weight === null) !== (height === null)) { setFormError("Para calcular o IMC, preenche o peso e a altura."); return; }
    if (form.positions.length > 2 || (form.positions[0] === "Universal" && form.positions.length > 1)) { setFormError("Define uma posição principal e, opcionalmente, uma posição secundária. Universal não permite posição secundária."); return; }
    const invalidCareerStat = careerHistory.some(h => [h.games_played,h.goals,h.assists,h.goals_conceded].some(value => value !== "" && (!Number.isInteger(Number(value)) || Number(value) < 0)));
    if (invalidCareerStat) { setFormError("Os jogos, golos, assistências e golos sofridos do histórico de carreira têm de ser números inteiros iguais ou superiores a zero."); return; }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(), full_name: form.full_name.trim(), sex: form.sex || null, positions: form.positions,
        birth_date: form.birth_date, birth_country: form.birth_country.trim() || null,
        birth_locality: form.birth_locality.trim() || null, nationality: form.nationality.trim() || null,
        second_nationality: form.second_nationality.trim() || null, dominant_foot: form.dominant_foot || null,
        preferred_number: number, practice_years: years, previous_club: form.previous_club.trim() || null,
        other_sports: form.other_sports.trim() || null, weight_kg: weight, height_cm: height, status: form.status,
        contact_phone: form.contact_phone.trim() || null, contact_email: form.contact_email.trim() || null,
      };
      let playerId = editingId;
      if (editingId) {
        const result = await supabase.from("players").update(payload).eq("id", editingId);
        if (result.error) throw result.error;
      } else {
        const result = await supabase.from("players").insert(payload).select("id").single();
        if (result.error) throw result.error;
        playerId = result.data.id;
      }
      if (!playerId) throw new Error("ID da jogadora indisponível.");
      const guardianValues = { player_id: playerId, father_name: guardianContacts.father_name.trim() || null,
        father_phone: guardianContacts.father_phone.trim() || null, mother_name: guardianContacts.mother_name.trim() || null,
        mother_phone: guardianContacts.mother_phone.trim() || null, guardian_email: guardianContacts.guardian_email.trim() || null };
      const hasGuardianData = Object.entries(guardianValues).some(([key,value]) => key !== "player_id" && value !== null);
      if (hasGuardianData) {
        const savedGuardian = await supabase.from("player_guardian_contacts").upsert(guardianValues, { onConflict: "player_id" });
        if (savedGuardian.error) throw savedGuardian.error;
      } else {
        const removedGuardian = await supabase.from("player_guardian_contacts").delete().eq("player_id", playerId);
        if (removedGuardian.error) throw removedGuardian.error;
      }
      const careerRows = careerHistory.filter(h=>h.club_name.trim()).map(h=>({
        ...(h.id ? {id:h.id}:{}),player_id:playerId,club_name:h.club_name.trim(),team_name:h.team_name.trim() || null,
        season_label:h.season_label.trim() || null,start_date:h.start_date || null,end_date:h.end_date || null,
        games_played:h.games_played === "" ? null : Number(h.games_played), goals:h.goals === "" ? null : Number(h.goals),
        assists:h.assists === "" ? null : Number(h.assists), goals_conceded:h.goals_conceded === "" ? null : Number(h.goals_conceded),
      }));
      const syncRows = async (table:"player_career_history",rows:Array<Record<string,unknown>>) => {
        const ids=rows.flatMap(row=>typeof row.id==="string" ? [row.id] : []);
        let del=supabase.from(table).delete().eq("player_id",playerId);
        if(ids.length) del=del.not("id","in","("+ids.join(",")+")");
        const deleted=await del;if(deleted.error)throw deleted.error;
        if(rows.length){const saved=await supabase.from(table).upsert(rows);if(saved.error)throw saved.error;}
      };
      await syncRows("player_career_history",careerRows);
      await loadPlayers(); setSelected(current => current ? {...current,...payload} : current); setShowForm(false);
    } catch (saveError) {
      console.error("Erro ao guardar jogadora:", saveError);
      setFormError("Não foi possível guardar a ficha. Verifica os dados e as permissões do Treinador Principal.");
    } finally { setSaving(false); }
  };

  const loadPlayerTrainingStats = async (playerId: string) => {
    setTrainingStatsLoading(true);
    setTrainingStatsError("");
    try {
      const attendanceResult = await supabase.from("training_attendance").select("session_id,status,rpe").eq("player_id", playerId);
      if (attendanceResult.error) throw attendanceResult.error;
      const rows = (attendanceResult.data ?? []) as { session_id: string; status: PlayerTrainingStat["status"]; rpe: number | null }[];
      const ids = [...new Set(rows.map(row => row.session_id))];
      let sessions: { id: string; session_date: string; session_number: number | null }[] = [];
      if (ids.length) {
        const sessionResult = await supabase.from("training_sessions").select("id,session_date,session_number").in("id", ids);
        if (sessionResult.error) throw sessionResult.error;
        sessions = (sessionResult.data ?? []) as typeof sessions;
      }
      const sessionMap = new Map(sessions.map(session => [session.id, session]));
      setPlayerTrainingStats(rows.flatMap(row => {
        const session = sessionMap.get(row.session_id);
        return session ? [{ ...row, session_date: session.session_date, session_number: session.session_number }] : [];
      }).sort((a, b) => b.session_date.localeCompare(a.session_date)));
    } catch (loadError) {
      console.error("Erro ao carregar assiduidade dos treinos:", loadError);
      setTrainingStatsError("Não foi possível carregar os registos de treinos.");
      setPlayerTrainingStats([]);
    } finally {
      setTrainingStatsLoading(false);
    }
  };

  const loadPlayerMatchStats = async (playerId: string) => {
    setMatchStatsLoading(true); setMatchStatsError("");
    try {
      const [ratingsResult, completedMatchesResult] = await Promise.all([
        supabase.from("match_player_ratings").select("match_id,season_label,match_date,rating,minutes_played,goals,assists,goals_conceded,stats,position_minutes,is_starting,substitute_appearances").eq("player_id", playerId).order("match_date", { ascending: false, nullsFirst: false }),
        supabase.from("competition_matches").select("id").eq("status", "completed").or("home_is_own_team.eq.true,away_is_own_team.eq.true")
      ]);
      if (ratingsResult.error) throw ratingsResult.error;
      if (completedMatchesResult.error) throw completedMatchesResult.error;
      const completedMatchIds = new Set((completedMatchesResult.data ?? []).map(row => row.id));
      const completedRatings = (ratingsResult.data ?? []).filter(row => completedMatchIds.has(row.match_id));
      let squadRows: PlayerConvocationStat[] = [];
      if (completedMatchIds.size) {
        const { data, error: squadError } = await supabase.from("match_squad").select("match_id,status").eq("player_id", playerId).in("match_id", [...completedMatchIds]);
        if (squadError) throw squadError;
        squadRows = (data ?? []) as PlayerConvocationStat[];
      }
      setPlayerMatchStats(completedRatings as PlayerMatchStat[]);
      setPlayerConvocationStats([...new Map(squadRows.filter(row => ["called_up","not_called","injured"].includes(row.status)).map(row=>[row.match_id,{match_id:row.match_id,status:row.status}] as const)).values()]);
    } catch (loadError) { console.error("Erro ao carregar estatísticas individuais:", loadError); setMatchStatsError("Não foi possível carregar as tuas estatísticas de jogo."); setPlayerMatchStats([]); }
    finally { setMatchStatsLoading(false); }
  };

  const openDetails = async (player: Player) => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    setSelected(player);
    setActiveDetailTab("dados");
    void loadPlayerTrainingStats(player.id);
    void loadPlayerMatchStats(player.id);
    try { const related=await loadRelated(player.id);setDetailGuardianContacts(related.guardianContacts); setCareerHistory(related.career); }
    catch(e){console.error("Erro ao carregar detalhe:",e);setError("Não foi possível carregar todos os dados da ficha.");}
  };

  useEffect(() => {
    if (!playerProfileId || !selected) return;
    void loadPlayerTrainingStats(selected.id);
    void loadPlayerMatchStats(selected.id);
    void loadRelated(selected.id).then(related => {setDetailGuardianContacts(related.guardianContacts);setCareerHistory(related.career);}).catch(loadError => { console.error("Erro ao carregar dados pessoais associados:", loadError); setError("Não foi possível carregar todos os dados da tua ficha."); });
  }, [playerProfileId, selected?.id]);

  const createAccountFromRow = async (player: Player) => {
    if(!canManage)return;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    setError("");
    setAccountEmail("");
    setAccountMessage("");
    setAccountError("");
    setSelected(player);
    try {
      const related = await loadRelated(player.id);
      setDetailGuardianContacts(related.guardianContacts); setCareerHistory(related.career);
    } catch (e) {
      console.error("Erro ao abrir gestão da conta:", e);
      setError("Não foi possível carregar a ficha da atleta.");
    }
  };

  const choosePlayerPhoto = (file: File) => {
    setPhotoError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return setPhotoError("A fotografia tem de estar em formato JPG, PNG ou WEBP.");
    if (file.size > 5 * 1024 * 1024) return setPhotoError("A fotografia não pode ultrapassar 5 MB.");
    if (cropSource) URL.revokeObjectURL(cropSource);
    if (photoPreview?.url) URL.revokeObjectURL(photoPreview.url);
    setPhotoPreview(null); setCropSource(URL.createObjectURL(file)); setCropZoom(1); setCropOffset({ x: 0, y: 0 });
  };
  const closePlayerCrop = () => { if (cropSource) URL.revokeObjectURL(cropSource); setCropSource(""); cropDragRef.current = null; };
  const startPlayerCropDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!cropStageRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    cropDragRef.current = { pointerId:event.pointerId,x:event.clientX,y:event.clientY,offsetX:cropOffset.x,offsetY:cropOffset.y };
  };
  const movePlayerCropDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag=cropDragRef.current, stage=cropStageRef.current, image=cropImageRef.current;
    if(!drag||drag.pointerId!==event.pointerId||!stage||!image?.naturalWidth||!image.naturalHeight)return;
    const size=stage.clientWidth, scale=Math.max(size/image.naturalWidth,size/image.naturalHeight)*cropZoom;
    const maxX=Math.max(0,(image.naturalWidth*scale-size)/2), maxY=Math.max(0,(image.naturalHeight*scale-size)/2);
    setCropOffset({x:Math.max(-maxX,Math.min(maxX,drag.offsetX+event.clientX-drag.x)),y:Math.max(-maxY,Math.min(maxY,drag.offsetY+event.clientY-drag.y))});
  };
  const finishPlayerCropDrag = (event: PointerEvent<HTMLDivElement>) => { if(cropDragRef.current?.pointerId===event.pointerId)cropDragRef.current=null; };
  const applyPlayerCrop = () => {
    const image=cropImageRef.current,stage=cropStageRef.current;
    if(!image?.naturalWidth||!image.naturalHeight||!stage){setPhotoError("Não foi possível preparar a fotografia. Tenta novamente.");return;}
    const size=stage.clientWidth,baseScale=Math.max(size/image.naturalWidth,size/image.naturalHeight),scale=baseScale*cropZoom;
    const left=(size-image.naturalWidth*scale)/2+cropOffset.x,top=(size-image.naturalHeight*scale)/2+cropOffset.y;
    const sx=Math.max(0,Math.min(image.naturalWidth,-left/scale)),sy=Math.max(0,Math.min(image.naturalHeight,-top/scale));
    const sourceSize=Math.min(size/scale,image.naturalWidth-sx,image.naturalHeight-sy),outputSize=Math.max(1,Math.min(1024,Math.round(sourceSize)));
    const canvas=document.createElement("canvas");canvas.width=outputSize;canvas.height=outputSize;
    const context=canvas.getContext("2d");
    if(!context||sourceSize<=0){setPhotoError("Não foi possível preparar a fotografia. Tenta novamente.");return;}
    context.imageSmoothingEnabled=true;context.imageSmoothingQuality="high";
    context.drawImage(image,sx,sy,sourceSize,sourceSize,0,0,outputSize,outputSize);
    canvas.toBlob(blob=>{
      if(!blob){setPhotoError("Não foi possível processar a fotografia. Tenta novamente.");return;}
      setPhotoPreview({file:new File([blob],"fotografia-atleta.jpg",{type:"image/jpeg",lastModified:Date.now()}),url:URL.createObjectURL(blob)});
      closePlayerCrop();setPhotoError("");
    },"image/jpeg",0.94);
  };
  const cancelPlayerPhotoPreview = () => { if(photoPreview?.url)URL.revokeObjectURL(photoPreview.url);setPhotoPreview(null); };
  const savePlayerPhoto = async () => {
    if(!selected||!canManage||!photoPreview)return;
    setPhotoBusy(true);setPhotoError("");
    const previousPath=selected.photo_path,path=`players/${selected.id}/${crypto.randomUUID()}.jpg`;
    try{
      const uploaded=await supabase.storage.from("profile-photos").upload(path,photoPreview.file,{cacheControl:"3600",contentType:photoPreview.file.type,upsert:false});
      if(uploaded.error)throw uploaded.error;
      const updated=await supabase.from("players").update({photo_path:path}).eq("id",selected.id);
      if(updated.error){await supabase.storage.from("profile-photos").remove([path]);throw updated.error;}
      const signed=await supabase.storage.from("profile-photos").createSignedUrl(path,3600);
      if(signed.error||!signed.data?.signedUrl)throw signed.error??new Error("Não foi possível apresentar a fotografia.");
      setSelected({...selected,photo_path:path});setPlayers(current=>current.map(player=>player.id===selected.id?{...player,photo_path:path}:player));
      setPhotoUrls(current=>({...current,[selected.id]:signed.data.signedUrl}));cancelPlayerPhotoPreview();
      if(previousPath?.startsWith(`players/${selected.id}/`)&&previousPath!==path){
        const removed=await supabase.storage.from("profile-photos").remove([previousPath]);
        if(removed.error)console.warn("A fotografia anterior não foi removida:",removed.error.message);
      }
    }catch(error){console.error("Erro ao guardar fotografia da atleta:",error);setPhotoError(error instanceof Error?error.message:"Não foi possível guardar a fotografia. Confirma as permissões e tenta novamente.");}
    finally{setPhotoBusy(false);}
  };

  const closePlayerDetails = () => {
    setSelected(null);
    try {
      sessionStorage.removeItem("futsal-roster-player-id");
      sessionStorage.removeItem("futsal-roster-detail-tab");
      sessionStorage.removeItem("futsal-roster-scroll-y");
    } catch { /* O armazenamento da sessão pode estar indisponível. */ }
  };

  const archive = (player: Player) => {if(canManage)setArchiveTarget(player);};
  const confirmArchive = async () => {
    if (!canManage || !archiveTarget || archiveBusy) return;
    setArchiveBusy(true);
    const { error: archiveError } = await supabase.from("players").update({ status: "arquivada" }).eq("id", archiveTarget.id);
    if (archiveError) setError("Não foi possível arquivar a ficha.");
    else { setArchiveTarget(null); closePlayerDetails(); await loadPlayers(); }
    setArchiveBusy(false);
  };

  const saveClubDeparture = async () => {
    if (!canManage || !clubDepartureTarget || clubDepartureBusy) return;
    const player = clubDepartureTarget;
    const leftClub = !playersWhoLeftDuringSeason.includes(player.id);
    setClubDepartureBusy(true);
    setClubDepartureError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("manage-player-account", {
        body: { action: "set_club_status", playerId: player.id, leftClub, seasonLabel: CURRENT_SEASON_LABEL }
      });
      if (invokeError || data?.error) throw new Error(data?.error || invokeError?.message || "Não foi possível atualizar a situação da jogadora no clube.");
      setPlayersWhoLeftDuringSeason(current => leftClub ? [...new Set([...current, player.id])] : current.filter(id => id !== player.id));
      setClubDepartureTarget(null);
    } catch (saveError) {
      setClubDepartureError(saveError instanceof Error ? saveError.message : "Não foi possível guardar a alteração.");
    } finally {
      setClubDepartureBusy(false);
    }
  };

  const exportRosterPdf = async () => {
    const currentPlayers = players.filter(player => player.status !== "arquivada");
    const photoPaths = [...new Set(currentPlayers.flatMap(player => player.photo_path ? [player.photo_path] : []))];
    const signedPhotoByPath = new Map<string, string>();
    if (photoPaths.length) {
      const { data, error } = await supabase.storage.from("profile-photos").createSignedUrls(photoPaths, 600);
      if (error) console.warn("Não foi possível renovar os endereços das fotografias para o PDF:", error.message);
      for (const item of data ?? []) if (item.path && item.signedUrl) signedPhotoByPath.set(item.path, item.signedUrl);
    }
    const orderedPositions = ["GR","Fixo","Ala","Pivot","Universal"];
    const sections = orderedPositions.map(position => ({
      title: positionLabels[position],
      people: currentPlayers.filter(player => player.positions?.[0] === position).sort((a,b)=>(a.preferred_number??99)-(b.preferred_number??99)||a.name.localeCompare(b.name,"pt-PT")).map(player => ({
        name: player.name,
        number: "N.º " + (player.preferred_number ?? "—"),
        subtitle: player.positions?.[1] ? "Secundária: " + (positionLabels[player.positions[1]] ?? player.positions[1]) : "Sem posição secundária.",
        age: ageFromDate(player.birth_date) + " anos",
        photoUrl: player.photo_path ? signedPhotoByPath.get(player.photo_path) : photoUrls[player.id],
        photoPath: player.photo_path ?? undefined,
        leftClub: playersWhoLeftDuringSeason.includes(player.id)
      }))
    })).filter(section => section.people.length);
    await downloadClubPdf("Plantel da época " + CURRENT_SEASON_LABEL, "Lista oficial de jogadoras organizada exclusivamente pela posição principal", sections, "PLANTEL-" + CURRENT_SEASON_LABEL.replace("/","-"));
  };

  const exportPlayerPdf = async () => {
    if (!selected) return;
    try {
      const [physicalRes,technicalRes,tacticalRes,medicalRes,ratingsRes,educationRes,employmentRes,gradesRes,completedMatchesRes,attendanceRes] = await Promise.all([
        supabase.from("player_physical_evaluations").select("evaluation_id,category,score,evaluated_at,weight_kg,height_cm,bmi").eq("player_id",selected.id).order("evaluated_at",{ascending:false}),
        supabase.from("player_technical_evaluations").select("group_name,subcategory,item_name,score,evaluated_at").eq("player_id",selected.id).order("evaluated_at",{ascending:false}),
        supabase.from("player_tactical_evaluations").select("item_name,score,evaluated_at").eq("player_id",selected.id).order("evaluated_at",{ascending:false}),
        supabase.from("player_medical_records").select("record_type,title,details,event_date,start_date,end_date,dosage,frequency,is_current").eq("player_id",selected.id).order("created_at",{ascending:false}),
        supabase.from("match_player_ratings").select("match_id,season_label,match_date,rating,minutes_played,goals,assists,goals_conceded,stats,position_minutes,is_starting,substitute_appearances").eq("player_id",selected.id).order("match_date",{ascending:false,nullsFirst:false}),
        supabase.from("player_education").select("is_student,institution,year_course,favorite_subject,period_type,period_count").eq("player_id",selected.id).maybeSingle(),
        supabase.from("player_employment").select("situation,job_title,workplace").eq("player_id",selected.id).maybeSingle(),
        supabase.from("player_academic_grades").select("period_number,subject,grade").eq("player_id",selected.id).order("period_number").order("subject"),
        supabase.from("competition_matches").select("id").eq("status","completed").or("home_is_own_team.eq.true,away_is_own_team.eq.true"),
        supabase.from("training_attendance").select("session_id,status,rpe").eq("player_id",selected.id)
      ]);
      for (const result of [physicalRes,technicalRes,tacticalRes,medicalRes,ratingsRes,educationRes,employmentRes,gradesRes,completedMatchesRes,attendanceRes]) if(result.error) throw result.error;
      const physical=(physicalRes.data??[]) as {evaluation_id:string;category:string;score:number;evaluated_at:string;weight_kg:number|null;height_cm:number|null;bmi:number|null}[];
      const technical=(technicalRes.data??[]) as {group_name:string;subcategory:string;item_name:string;score:number;evaluated_at:string}[];
      const tactical=(tacticalRes.data??[]) as {item_name:string;score:number;evaluated_at:string}[];
      const medical=(medicalRes.data??[]) as {record_type:string;title:string;details:string|null;event_date:string|null;start_date:string|null;end_date:string|null;dosage:string|null;frequency:string|null;is_current:boolean}[];
      const completedIds=new Set((completedMatchesRes.data??[]).map(row=>row.id));
      const matches=(ratingsRes.data??[]).filter(row=>completedIds.has(row.match_id)) as PlayerMatchStat[];
      const education=educationRes.data;
      const employment=employmentRes.data;
      const grades=(gradesRes.data??[]) as {period_number:number;subject:string;grade:string}[];
      const groupedEvaluationRows = <T extends {evaluated_at:string},>(items:T[], buildRows:(group:T[]) => (string|number)[][]) => {
        const byDate=new Map<string,T[]>();
        items.forEach(item=>{const key=item.evaluated_at;const group=byDate.get(key)??[];group.push(item);byDate.set(key,group);});
        const rows:(string|number)[][]=[];
        const groupHeaders:{rowIndex:number;label:string}[]=[];
        [...byDate.entries()].sort((a,b)=>b[0].localeCompare(a[0])).forEach(([day,group])=>{
          groupHeaders.push({rowIndex:rows.length,label:formatDatePt(day)});
          rows.push([]);
          rows.push(...buildRows(group));
        });
        return {rows,groupHeaders};
      };
      const physicalTable=groupedEvaluationRows(physical,group=>{
        const rows:(string|number)[][]=[];
        const seenSessions=new Set<string>();
        group.forEach(row=>{
          if(!seenSessions.has(row.evaluation_id)){
            seenSessions.add(row.evaluation_id);
            const bmi=row.bmi??(row.weight_kg!==null&&row.height_cm!==null&&row.height_cm>0?Number((row.weight_kg/((row.height_cm/100)**2)).toFixed(2)):null);
            if(row.weight_kg!==null)rows.push(["Peso",row.weight_kg+" kg"]);
            if(row.height_cm!==null)rows.push(["Altura",row.height_cm+" cm"]);
            if(bmi!==null)rows.push(["IMC",bmi.toFixed(2)]);
          }
          rows.push([row.category,row.score+"/5"]);
        });
        return rows;
      });
      const technicalTable=groupedEvaluationRows(technical,group=>group.map(row=>[row.group_name,[row.item_name,row.subcategory].filter(Boolean).join(" · "),row.score+"/5"]));
      const tacticalTable=groupedEvaluationRows(tactical,group=>group.map(row=>[row.item_name,row.score+"/5"]));
      const formatPhone=(value:string|null|undefined)=>value?((parsePhoneNumberFromString(value,"PT")?.formatInternational())??value):"Não tem número de telemóvel registado.";
      const date=(value:string|null|undefined)=>value?formatDatePt(value):"—";
      const relatedData=await loadRelated(selected.id);
      const careerRows=relatedData.career.map(row=>[row.season_label||"—",row.club_name||"—",[[row.team_name,row.team_hierarchy].filter(Boolean).join(" · "),row.sport==="Outra"?(row.other_sport||"Outra"):row.sport].filter(Boolean).join(" · ")||"—",[date(row.start_date),date(row.end_date)].filter(value=>value!=="—").join(" — ")||"—",["Jogos: "+(row.games_played||"—"),"Golos: "+(row.goals||"—"),"Assist.: "+(row.assists||"—"),"Golos sofr.: "+(row.goals_conceded||"—")].join(" · ")]);
      
      const medicalRows=medical.map(row=>[row.record_type==="injury"?"Lesão":row.record_type==="health"?"Problema de saúde":"Medicação",row.title,date(row.event_date??row.start_date),date(row.end_date),[row.details,row.dosage,row.frequency].filter(Boolean).join(" · ")||"—",row.is_current?"Em curso":""]);
      const statKeys=[...new Set([...Object.keys(PLAYER_STAT_LABELS),...matches.flatMap(row=>Object.keys(row.stats??{}))])];
      const positionKeys=[...new Set(matches.flatMap(row=>Object.keys(row.position_minutes??{})))];
      const statLabel=(key:string)=>PLAYER_STAT_LABELS[key]??key.replaceAll("_"," ").replace(/\b\w/g,c=>c.toLocaleUpperCase("pt-PT"));
      const totalMinutes=matches.reduce((sum,row)=>sum+(row.minutes_played??0),0);
      const totalGoals=matches.reduce((sum,row)=>sum+(row.goals??0),0);
      const totalAssists=matches.reduce((sum,row)=>sum+(row.assists??0),0);
      const totalConceded=matches.reduce((sum,row)=>sum+(row.goals_conceded??0),0);
      const gradeRows=grades.map(row=>[String(row.period_number)+".º",row.subject,row.grade]);
      const attendanceRows=(attendanceRes.data??[]) as {session_id:string;status:PlayerTrainingStat["status"];rpe:number|null}[];
      const sessionIds=[...new Set(attendanceRows.map(row=>row.session_id))];
      const sessionsRes=sessionIds.length?await supabase.from("training_sessions").select("id,session_date,session_number").in("id",sessionIds):{data:[],error:null};
      if(sessionsRes.error)throw sessionsRes.error;
      const sessionMap=new Map((sessionsRes.data??[]).map(row=>[row.id,row]));
      const exportedTrainingRows=attendanceRows.flatMap(row=>{const session=sessionMap.get(row.session_id);return session?[[session.session_number??"—",date(session.session_date),row.status==="present"?"Presente":row.status==="absent"?"Falta":row.status==="excused"?"Falta justificada":"Lesionada",row.rpe===null?"—":row.rpe+"/5"]]:[];}).sort((a,b)=>String(b[1]).localeCompare(String(a[1])));
      const photoPath=selected.photo_path;
      let signedPhoto=photoUrls[selected.id];
      if(photoPath){const signed=await supabase.storage.from("profile-photos").createSignedUrl(photoPath,600);if(!signed.error&&signed.data?.signedUrl)signedPhoto=signed.data.signedUrl;}
      const statCategory=(key:string)=>{
        if(key.startsWith("keeper_"))return "Guarda-redes";
        if(["goal","own_goal"].includes(key)||key.startsWith("shot_")||key.startsWith("big_chance_"))return "Ataque e finalização";
        if(key==="assist"||key.startsWith("pass_")||key.startsWith("dribble_")||key.startsWith("keeper_distribution_"))return "Construção e criação";
        if(["yellow_card","red_card","foul_committed","foul_suffered"].includes(key))return "Disciplina";
        if(["recovery","anticipation","interception","tackle","turnover","error_causing_goal","block","clearance"].includes(key))return "Ações defensivas";
        return "Participação e outros";
      };
      const statCategoryOrder=["Ataque e finalização","Construção e criação","Ações defensivas","Guarda-redes","Disciplina","Participação e outros"];
      const isCountStat=(key:string)=>key.includes("appearance")||key.includes("card")||key.includes("foul")||key.includes("pass_")||key.includes("shot_")||key.includes("dribble_")||key.includes("chance_")||key.includes("keeper_")||["recovery","anticipation","interception","tackle","turnover","error_causing_goal","block","clearance"].includes(key);
      const statSections:PdfSection[]=statCategoryOrder.map(category=>{
        const rows=statKeys.filter(key=>statCategory(key)===category).map(key=>[
          statLabel(key),
          (isCountStat(key)?String(matches.reduce((sum,row)=>sum+(Number(row.stats?.[key])||0),0)):(matches.length?(matches.reduce((sum,row)=>sum+(Number(row.stats?.[key])||0),0)/matches.length).toFixed(2):"0"))
        ] as [string,string]).filter(([,value])=>Number(value)!==0);
        return {title:"Estatísticas competitivas — "+category,table:{headers:["Indicador","Média / total"],rows:rows.length?rows:[["Dados","Não tem dados de "+category.toLocaleLowerCase("pt-PT")+"."]]}};
      }).filter(section=>section.table?.rows.length);
      const positionRows=positionKeys.map(key=>[statLabel(key),String(matches.reduce((sum,row)=>sum+(Number(row.position_minutes?.[key])||0),0))] as [string,string]).filter(([,value])=>Number(value)>0);
      statSections.push({title:"Estatísticas competitivas — Minutos por posição",table:{headers:["Posição","Minutos"],rows:positionRows.length?positionRows:[["Dados","Não tem dados de minutos por posição."]]}});
      const sections:PdfSection[]=[
        {title:"Identificação e contactos",people:[{name:selected.name,photoUrl:signedPhoto,photoPath:photoPath??undefined}],rows:[["Nome completo",selected.full_name||"Não tem nome completo registado."],["Nascimento",date(selected.birth_date)],["Idade",ageFromDate(selected.birth_date)+" anos"],["Sexo",selected.sex||"Não tem sexo registado."],["País / localidade de nascimento",[selected.birth_country,selected.birth_locality].filter(Boolean).join(" · ")||"Não tem local de nascimento registado."],["Nacionalidade",[selected.nationality,selected.second_nationality].filter(Boolean).join(" / ")||"Não tem nacionalidade registada."],["Telemóvel",formatPhone(selected.contact_phone)],["Email",accountInfo?.email||selected.contact_email||"Não tem email registado."]]},
        {title:"Dados desportivos",rows:[["Posição principal",selected.positions?.[0]?positionLabels[selected.positions[0]]??selected.positions[0]:"Não tem posição principal registada."],["Posição secundária",selected.positions?.[1]?positionLabels[selected.positions[1]]??selected.positions[1]:"Não tem posição secundária registada."],["Pé dominante",selected.dominant_foot||"Não tem pé dominante registado."],["Número preferido",String(selected.preferred_number??"Não tem número preferido registado.")],["Anos de prática",String(selected.practice_years??"Não tem anos de prática registados.")],["Clube anterior",selected.previous_club||"Não tem clube anterior registado."],["Outras atividades",selected.other_sports||"Não tem outras atividades registadas."]]},
        {title:"Contactos parentais",rows:Number(ageFromDate(selected.birth_date))>=18?[["Situação","Maior de idade — contactos parentais não aplicáveis."]]:[["Pai / encarregado de educação",relatedData.guardianContacts.father_name||"Não tem nome do pai/encarregado registado."],["Telemóvel do pai",formatPhone(relatedData.guardianContacts.father_phone)],["Mãe / encarregada de educação",relatedData.guardianContacts.mother_name||"Não tem nome da mãe/encarregada registado."],["Telemóvel da mãe",formatPhone(relatedData.guardianContacts.mother_phone)],["Email dos encarregados de educação",relatedData.guardianContacts.guardian_email||"Não tem email parental registado."]]},
        {title:"Percurso desportivo",table:{headers:["Época","Clube","Equipa / modalidade","Período","Estatísticas"],rows:careerRows.length?careerRows:[["—","Não tem dados de percurso desportivo registados.","—","—","—"]]}},
        {title:"Percurso escolar e formação",rows:[["Situação escolar",education?(education.is_student?"Estudante":"Não estuda atualmente"):"Não tem situação escolar registada."],["Escola / instituição",education?.institution||"Não tem escola/instituição registada."],["Ano / curso",education?.year_course||"Não tem ano/curso registado."],["Disciplina favorita",education?.favorite_subject||"Não tem disciplina favorita registada."],["Organização do ano letivo",education?.period_type==="modulo"?"Módulos":education?.period_type==="semestre"?"Semestres":education?.period_type==="periodo"?"Períodos":"Não tem organização do ano letivo registada."],["Número de períodos / módulos / semestres",education?.period_count?String(education.period_count):"Não tem número de períodos registado."]]},
        {title:"Notas escolares",table:{headers:["Período / módulo","Disciplina","Nota"],rows:gradeRows.length?gradeRows:[["—","Não tem dados de notas escolares registados.","—"]]}},
        {title:"Situação profissional e trabalho",rows:[["Situação profissional",employment?.situation?(employment.situation==="a_trabalhar"?"A trabalhar":employment.situation==="desempregada"?"Desempregada":employment.situation==="nao_trabalha"?"Não trabalha":employment.situation):"Não tem situação profissional registada."],["Profissão / função",employment?.job_title||"Não tem profissão/função registada."],["Local de trabalho",employment?.workplace||"Não tem local de trabalho registado."]]},
        {title:"Avaliação física",table:{headers:["Parâmetro","Valor / classificação"],rows:physicalTable.rows.length?physicalTable.rows:[["Dados","Não tem dados de avaliações físicas registados."]],groupHeaders:physicalTable.groupHeaders}},
        {title:"Avaliação técnica",table:{headers:["Grupo","Indicador / fundamento","Classificação"],rows:technicalTable.rows.length?technicalTable.rows:[["Dados","Não tem dados de avaliações técnicas registados.","—"]],groupHeaders:technicalTable.groupHeaders}},
        {title:"Avaliação tática",table:{headers:["Indicador","Classificação"],rows:tacticalTable.rows.length?tacticalTable.rows:[["Dados","Não tem dados de avaliações táticas registados."]],groupHeaders:tacticalTable.groupHeaders}},
        {title:"Resumo das estatísticas competitivas",rows:[["Jogos com registo",String(matches.length)],["Minutos jogados",String(totalMinutes)],["Golos",String(totalGoals)],["Assistências",String(totalAssists)],["Golos sofridos na baliza",String(totalConceded)],["Média de classificação",matches.some(row=>row.rating!==null)?(matches.reduce((sum,row)=>sum+(row.rating??0),0)/matches.filter(row=>row.rating!==null).length).toFixed(2):"Não tem classificações registadas."]]},
        ...statSections,
        {title:"Histórico de treinos",table:{headers:["Treino","Data","Estado","RPE"],rows:exportedTrainingRows.length?exportedTrainingRows:[["—","Não tem dados de histórico de treinos registados.","—","—"]]}},
        {title:"Dados médicos",table:{headers:["Tipo","Registo","Data início","Data fim","Detalhes","Estado"],rows:medicalRows.length?medicalRows:[["Dados médicos","Não tem dados médicos registados.","—","—","—","—"]]}}
      ];
      void downloadClubPdf("Ficha de atleta",`${selected.name} · Época ${CURRENT_SEASON_LABEL}`,sections,"ficha-atleta-"+selected.name.trim());
    } catch(error) {
      console.error("Erro ao preparar PDF da atleta:",error);
      window.alert("Não foi possível preparar a ficha da atleta. Tenta novamente.");
    }
  };

  return <main className="content roster-content">
    <div className="staff-heading">
      <div><span className="eyebrow">{playerProfileId ? "ÁREA PESSOAL · FICHA DESPORTIVA" : "GESTÃO DESPORTIVA · JOGADORAS"}</span><h2>{playerProfileId ? "O meu perfil" : "Plantel"}</h2><p>{playerProfileId ? "Consulta todos os dados e registos da tua ficha individual." : "Fichas desportivas permanentes, com consulta pela equipa técnica e gestão exclusiva do Treinador Principal."}</p></div>
      {!playerProfileId && <div className="staff-heading-actions"><button className="secondary-button" onClick={() => void loadPlayers()} disabled={loading}>↻ Atualizar</button>{canManage && <><button type="button" className="secondary-button pdf-export-button" onClick={exportRosterPdf}>↓ Exportar plantel PDF</button><button className="primary-button" onClick={openNew}>+ Adicionar jogadora</button></>}</div>}
    </div>

    {!selected && !playerProfileId && <section className="roster-leadership-panel" aria-label="Capitanias da época atual">
      <div className="roster-leadership-heading">
        <div>
          <span className="eyebrow">LIDERANÇA DA EQUIPA · ÉPOCA 2026/2027</span>
          <h3>Capitãs</h3>
          <p>Define três jogadoras diferentes para representar a equipa durante esta época.</p>
        </div>
        <span className="roster-leadership-season">2026/2027</span>
      </div>
      <div className="roster-leadership-fields">
        <label>
          <span><b>01</b> Capitã</span>
          <select value={teamLeadership.captain_player_id} disabled={!canManage || leadershipLoading || leadershipSaving}
            onChange={event => { setTeamLeadership(current => ({ ...current, captain_player_id: event.target.value })); setLeadershipMessage(""); }}>
            <option value="">Por definir</option>
            {players.map(player => <option key={player.id} value={player.id} disabled={player.id !== teamLeadership.captain_player_id && [teamLeadership.vice_captain_player_id, teamLeadership.third_captain_player_id].includes(player.id)}>{player.name}</option>)}
          </select>
        </label>
        <label>
          <span><b>02</b> Vice-capitã</span>
          <select value={teamLeadership.vice_captain_player_id} disabled={!canManage || leadershipLoading || leadershipSaving}
            onChange={event => { setTeamLeadership(current => ({ ...current, vice_captain_player_id: event.target.value })); setLeadershipMessage(""); }}>
            <option value="">Por definir</option>
            {players.map(player => <option key={player.id} value={player.id} disabled={player.id !== teamLeadership.vice_captain_player_id && [teamLeadership.captain_player_id, teamLeadership.third_captain_player_id].includes(player.id)}>{player.name}</option>)}
          </select>
        </label>
        <label>
          <span><b>03</b> 3.ª capitã</span>
          <select value={teamLeadership.third_captain_player_id} disabled={!canManage || leadershipLoading || leadershipSaving}
            onChange={event => { setTeamLeadership(current => ({ ...current, third_captain_player_id: event.target.value })); setLeadershipMessage(""); }}>
            <option value="">Por definir</option>
            {players.map(player => <option key={player.id} value={player.id} disabled={player.id !== teamLeadership.third_captain_player_id && [teamLeadership.captain_player_id, teamLeadership.vice_captain_player_id].includes(player.id)}>{player.name}</option>)}
          </select>
        </label>
      </div>
      {leadershipLoading && <p className="roster-leadership-feedback">A carregar capitanias…</p>}
      {leadershipError && <p className="roster-leadership-feedback is-error" role="alert">{leadershipError}</p>}
      {leadershipMessage && <p className="roster-leadership-feedback is-success" role="status">{leadershipMessage}</p>}
      {canManage && <div className="roster-leadership-actions">
        <span>As designações ficam guardadas no histórico da época.</span>
        <button type="button" className="primary-button" onClick={() => void saveTeamLeadership()} disabled={leadershipLoading || leadershipSaving}>
          {leadershipSaving ? "A guardar…" : "Guardar capitanias"}
        </button>
      </div>}
      {!canManage && <p className="roster-leadership-readonly">Consulta das designações da época atual.</p>}
    </section>}
    <section className="staff-stats roster-stats" aria-label="Resumo do Plantel">
      <article><span>Total de fichas</span><strong>{players.length}</strong></article>
      <article><span>Ativas</span><strong>{players.filter(p => p.status === "ativa").length}</strong></article>
      <article><span>Lesionadas</span><strong>{players.filter(p => p.status === "lesionada").length}</strong></article>
      <article><span>Inativas / arquivadas</span><strong>{players.filter(p => p.status === "inativa" || p.status === "arquivada").length}</strong></article>
    </section>
    <section className="staff-toolbar" aria-label="Pesquisa e filtros do Plantel">
      <label className="search-field"><span>Pesquisar</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Nome, nacionalidade ou posição..." /></label>
      <label><span>Estado</span><select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="Todas">Todos os estados</option>{Object.entries(statusLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    </section>
    {loading ? <div className="empty-state"><strong>A carregar Plantel…</strong></div> : error && players.length === 0 ? <div className="empty-state"><strong>{error}</strong><button className="secondary-button" onClick={() => void loadPlayers()}>Tentar novamente</button></div> : filtered.length === 0 ? <div className="empty-state"><strong>Não existem jogadoras para apresentar.</strong><span>{canManage ? "Adiciona a primeira ficha ou altera os filtros." : "As fichas serão apresentadas quando forem criadas pelo Treinador Principal."}</span></div> :
      <section className="staff-table-wrap" aria-label="Lista de jogadoras">
        <div className="table-title"><div><h3>Jogadoras registadas</h3><span>{filtered.length} resultado(s)</span></div></div>
        <div className="staff-list staff-directory-list roster-directory-list">
          <div className="staff-row staff-directory-head" aria-hidden="true"><span>Jogadora</span><span>Posição</span><span>Estado desportivo</span><span>Estado da conta</span><span>Ações</span></div>
          {filtered.map(player => {
            const accountStatus = accountStatuses[player.id] ?? (player.profile_id ? "A carregar…" : "Sem conta");
            const hasLeftDuringSeason = playersWhoLeftDuringSeason.includes(player.id);
            const accountStatusLabel: Record<string, string> = { ativo: "Ativa", convite_pendente: "Por ativar", suspenso: "Suspensa", arquivado: "Arquivada", "Sem conta": "Sem conta", "Indisponível": "Indisponível", "A carregar…": "A carregar…" };
            const accountStatusClass = accountStatus.toLocaleLowerCase("pt-PT").replaceAll(" ", "-").replaceAll("…", "");
            return <article className="staff-row" key={player.id}>
              <div className="staff-person">{photoUrls[player.id] ? <img className="staff-avatar staff-avatar-photo" src={photoUrls[player.id]} alt={`Fotografia de ${player.name}`} /> : <span className="staff-avatar">{player.name.split(" ").map(part => part[0]).slice(0, 2).join("").toLocaleUpperCase("pt-PT")}</span>}<div><strong>{player.name}</strong><span>{player.full_name || "Nome completo por preencher"}</span>{hasLeftDuringSeason && <small className="roster-left-club-tag">Saiu durante a época</small>}</div></div>
              <div className="staff-roles">{player.positions?.length ? player.positions.map(position => <span key={position}>{position}</span>) : <span>Por definir</span>}</div>
              <div className="roster-status-cell">{canManage ? <><PlayerStatusSelect playerName={player.name} status={player.status} disabled={Boolean(statusSaving[player.id])} onChange={status => void changePlayerStatus(player, status)} />{statusSaving[player.id] && <small className="roster-status-saving" role="status">A guardar…</small>}{statusErrors[player.id] && <small className="form-error" role="alert">{statusErrors[player.id]}</small>}</> : <PlayerSportStatus status={player.status} />}</div>
              <div><span className={`status-pill status-${accountStatusClass}`}>{accountStatusLabel[accountStatus] ?? accountStatus}</span></div>
              <div className="staff-actions roster-actions"><button onClick={() => void openDetails(player)}>Abrir ficha</button>{canManage && !player.profile_id && <button onClick={() => void createAccountFromRow(player)} disabled={accountBusy}>Criar conta</button>}</div>
            </article>;
          })}
        </div>
      </section>}
    {!canManage && <p className="demo-notice">O Staff pode consultar as fichas. Apenas o Treinador Principal pode criar, editar ou alterar o estado das jogadoras.</p>}
    {showForm && <div className={editingId ? "roster-edit-inline" : "modal-backdrop"} role={editingId ? undefined : "presentation"} onMouseDown={e => { if (!editingId && e.target === e.currentTarget && !saving) setShowForm(false); }}>
      <section className={editingId ? "roster-edit-inline-panel" : "staff-modal roster-modal"} {...(!editingId ? {role:"dialog" as const,"aria-modal":true} : {})} aria-labelledby="player-form-title">
        <div className={editingId ? "roster-edit-inline-heading" : "modal-heading"}><div><span className="eyebrow">{editingId ? "EDIÇÃO NA FICHA INDIVIDUAL" : "FICHA DESPORTIVA PERMANENTE"}</span><h2 id="player-form-title">{editingId ? "Editar dados da atleta" : "Adicionar jogadora"}</h2></div><button type="button" className={editingId ? "secondary-button" : "icon-button"} onClick={() => setShowForm(false)} aria-label={editingId ? "Cancelar edição" : "Fechar"} disabled={saving}>{editingId ? "Cancelar edição" : "×"}</button></div>
        <form onSubmit={save}>
          <div className={`roster-form-section ${!editingId ? "roster-create-section" : ""}`}><h3>Identificação</h3><div className={`form-grid ${!editingId ? "roster-create-grid" : ""}`}>
            <label><span>Nome *</span><input value={form.name} onChange={e => setForm({...form,name:e.target.value})} required maxLength={120}/></label>
            <label><span>Nome completo *</span><input value={form.full_name} onChange={e => setForm({...form,full_name:e.target.value})} required maxLength={200}/></label>
            <label><span>Data de nascimento *</span><input type="date" lang="pt-PT" value={form.birth_date} onChange={e => setForm({...form,birth_date:e.target.value})} required/></label>
            {!editingId && <label><span>Email de acesso *</span><input type="email" value={creationEmail} onChange={e => setCreationEmail(e.target.value)} required maxLength={254}/></label>}
            {editingId && <>
            <label><span>Sexo *</span><select value={form.sex} onChange={e => setForm({...form,sex:e.target.value})}><option value="">Por definir</option><option>Feminino</option><option>Masculino</option><option>Outro</option></select></label>
            <label><span>País de nascimento</span><input value={form.birth_country} onChange={e => setForm({...form,birth_country:e.target.value})}/></label>
            <label><span>Localidade de nascimento</span><input value={form.birth_locality} onChange={e => setForm({...form,birth_locality:e.target.value})}/></label>
            <label><span>Nacionalidade *</span><input value={form.nationality} onChange={e => setForm({...form,nationality:e.target.value})} required/></label>
            <label><span>Segunda nacionalidade</span><input value={form.second_nationality} onChange={e => setForm({...form,second_nationality:e.target.value})}/></label>
            </>}
          </div></div>
          {editingId && <>
          <div className="roster-form-section"><h3>Contactos da atleta</h3><div className="form-grid">
            <label><span>Telemóvel</span><input type="tel" value={form.contact_phone} onChange={e=>setForm({...form,contact_phone:e.target.value})} maxLength={40}/></label>
            <label><span>Email</span><input type="email" value={form.contact_email} onChange={e=>setForm({...form,contact_email:e.target.value})} maxLength={254}/></label>
          </div></div>
          <div className="roster-form-section"><h3>Características desportivas</h3><div className="form-grid">
            <label><span>Pé dominante *</span><select value={form.dominant_foot} onChange={e => setForm({...form,dominant_foot:e.target.value})}><option value="">Por definir</option><option>Direito</option><option>Esquerdo</option><option>Ambidestro</option></select></label>
            <label><span>Número preferido (1–99)</span><input type="number" min="1" max="99" value={form.preferred_number} onChange={e => setForm({...form,preferred_number:e.target.value})}/></label>
            <label><span>Anos de prática</span><input type="number" min="0" max="80" value={form.practice_years} onChange={e => setForm({...form,practice_years:e.target.value})}/></label>
            <label><span>Clube anterior</span><input value={form.previous_club} onChange={e => setForm({...form,previous_club:e.target.value})}/><small>A associação à lista central de clubes será ligada no módulo Clubes.</small></label>
            <label><span>Outras atividades</span><input value={form.other_sports} onChange={e => setForm({...form,other_sports:e.target.value})}/></label>
          </div><div className="form-grid position-selects">
            <label><span>Posição principal *</span><select required value={form.positions[0] ?? ""} onChange={e=>setForm(current=>({ ...current, positions: e.target.value ? [e.target.value, ...(current.positions[1] && current.positions[1] !== e.target.value && e.target.value !== "Universal" ? [current.positions[1]] : [])] : [] }))}><option value="">Selecionar posição</option>{positions.map(position=><option key={position} value={position}>{position}</option>)}</select></label>
            <label><span>Posição secundária</span><select value={form.positions[0] === "Universal" ? "" : (form.positions[1] ?? "")} disabled={!form.positions[0] || form.positions[0] === "Universal"} onChange={e=>setForm(current=>({ ...current, positions: [current.positions[0], ...(e.target.value ? [e.target.value] : [])] }))}><option value="">Sem posição secundária</option>{positions.filter(position=>position !== "Universal" && position !== form.positions[0]).map(position=><option key={position} value={position}>{position}</option>)}</select></label>
          </div><small>Universal é uma posição principal exclusiva e não permite posição secundária.</small></div>
          <div className="roster-form-section"><h3>Encarregados de Educação</h3>
            <p className="field-note">Contactos do pai, da mãe e endereço de email do Encarregado de Educação. Não são criadas contas de acesso à plataforma.</p>
            <div className="form-grid">
              <label><span>Nome do pai</span><input value={guardianContacts.father_name} onChange={e=>setGuardianContacts(v=>({...v,father_name:e.target.value}))} maxLength={200}/></label>
              <label><span>Contacto do pai</span><input type="tel" value={guardianContacts.father_phone} onChange={e=>setGuardianContacts(v=>({...v,father_phone:e.target.value}))} maxLength={40}/></label>
              <label><span>Nome da mãe</span><input value={guardianContacts.mother_name} onChange={e=>setGuardianContacts(v=>({...v,mother_name:e.target.value}))} maxLength={200}/></label>
              <label><span>Contacto da mãe</span><input type="tel" value={guardianContacts.mother_phone} onChange={e=>setGuardianContacts(v=>({...v,mother_phone:e.target.value}))} maxLength={40}/></label>
              <label><span>Email do EE</span><input type="email" value={guardianContacts.guardian_email} onChange={e=>setGuardianContacts(v=>({...v,guardian_email:e.target.value}))} maxLength={254}/></label>
            </div>
          </div>
          <div className="roster-form-section"><div className="roster-section-heading"><h3>Histórico de carreira</h3><button type="button" className="secondary-button" onClick={()=>setCareerHistory(v=>[...v,emptyCareer()])}>+ Adicionar percurso</button></div>
            <p className="field-note">Clubes, equipas e épocas anteriores. A ligação à lista central de clubes será integrada no módulo Clubes.</p>
            {careerHistory.map((h,i)=><div className="roster-related-card" key={h.id ?? ("career-"+i)}><div className="form-grid">
              <label><span>Clube *</span><input value={h.club_name} onChange={e=>setCareerHistory(v=>v.map((x,j)=>j===i?{...x,club_name:e.target.value}:x))}/></label>
              <label><span>Equipa</span><input value={h.team_name} onChange={e=>setCareerHistory(v=>v.map((x,j)=>j===i?{...x,team_name:e.target.value}:x))}/></label>
              <label><span>Época</span><input value={h.season_label} onChange={e=>setCareerHistory(v=>v.map((x,j)=>j===i?{...x,season_label:e.target.value}:x))} placeholder="2024/2025"/></label>
              <label><span>Data de início</span><input type="date" lang="pt-PT" value={h.start_date} onChange={e=>setCareerHistory(v=>v.map((x,j)=>j===i?{...x,start_date:e.target.value}:x))}/></label>
              <label><span>Data de fim</span><input type="date" lang="pt-PT" value={h.end_date} onChange={e=>setCareerHistory(v=>v.map((x,j)=>j===i?{...x,end_date:e.target.value}:x))}/></label>
              <label><span>Jogos realizados</span><input type="number" min="0" step="1" value={h.games_played} onChange={e=>setCareerHistory(v=>v.map((x,j)=>j===i?{...x,games_played:e.target.value}:x))}/></label>
              <label><span>Golos</span><input type="number" min="0" step="1" value={h.goals} onChange={e=>setCareerHistory(v=>v.map((x,j)=>j===i?{...x,goals:e.target.value}:x))}/></label>
              <label><span>Assistências</span><input type="number" min="0" step="1" value={h.assists} onChange={e=>setCareerHistory(v=>v.map((x,j)=>j===i?{...x,assists:e.target.value}:x))}/></label>\n              {form.positions.includes("GR") && <label><span>Golos sofridos</span><input type="number" min="0" step="1" value={h.goals_conceded} onChange={e=>setCareerHistory(v=>v.map((x,j)=>j===i?{...x,goals_conceded:e.target.value}:x))}/></label>}
            </div><button type="button" className="text-danger-button" onClick={()=>setCareerHistory(v=>v.filter((_,j)=>j!==i))}>Remover registo</button></div>)}
          </div>
          <div className="roster-form-section"><h3>Estado desportivo</h3><label className="roster-status-field"><span>Estado</span><select value={form.status} onChange={e => setForm({...form,status:e.target.value as PlayerStatus})}>{Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label></div>
          </>}
          {formError && <p className="form-error" role="alert">{formError}</p>}
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setShowForm(false)} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : editingId ? "Guardar alterações" : "Criar jogadora e conta"}</button></div>
        </form>
      </section>
    </div>}
      {cropSource && <div className="trainer-crop-backdrop" role="presentation"><section className="trainer-crop-dialog" role="dialog" aria-modal="true" aria-labelledby="player-crop-title">
        <div className="trainer-crop-heading"><div><span className="eyebrow">FOTOGRAFIA DA ATLETA</span><h3 id="player-crop-title">Ajustar enquadramento</h3></div><button type="button" className="secondary-button" onClick={closePlayerCrop}>Fechar</button></div>
        <p>Arrasta a imagem para escolher o enquadramento e ajusta o zoom. A fotografia só será guardada depois da tua confirmação.</p>
        <div ref={cropStageRef} className="trainer-crop-stage" onPointerDown={startPlayerCropDrag} onPointerMove={movePlayerCropDrag} onPointerUp={finishPlayerCropDrag} onPointerCancel={finishPlayerCropDrag} onLostPointerCapture={finishPlayerCropDrag} role="img" aria-label="Pré-visualização do enquadramento da fotografia; arrasta para posicionar">
          <img ref={cropImageRef} src={cropSource} alt="Imagem para enquadrar" style={{transform:`translate(${cropOffset.x}px,${cropOffset.y}px) scale(${cropZoom})`}}/><div className="trainer-crop-guide"/>
        </div>
        <label className="trainer-crop-zoom">Zoom · {cropZoom.toFixed(2)}×<input type="range" min="1" max="3" step="0.05" value={cropZoom} onChange={event=>setCropZoom(Number(event.target.value))}/></label>
        <div className="trainer-crop-actions"><button type="button" className="secondary-button" onClick={closePlayerCrop}>Cancelar</button><button type="button" className="primary-button" onClick={applyPlayerCrop}>Pré-visualizar fotografia</button></div>
      </section></div>}
    {playerProfileId && !loading && !selected && <div className="empty-state"><strong>Não foi encontrada uma ficha de atleta associada a esta conta.</strong><span>Contacta o Treinador Principal para verificar a associação da conta.</span></div>}
    {selected && <section className="roster-detail-page" aria-labelledby="player-detail-title">
      <div className="roster-detail-topbar">
        {!playerProfileId && <button className="secondary-button" onClick={closePlayerDetails}>← Voltar ao Plantel</button>}
        <div className="roster-detail-topbar-actions"><PlayerSportStatus status={selected.status} /><button type="button" className="secondary-button pdf-export-button" onClick={()=>void exportPlayerPdf()}>↓ Descarregar ficha</button></div>
      </div>

      <header className="roster-profile-hero">
        <div className="roster-profile-intro">
          <div className="roster-profile-photo-column">
            <div className="roster-profile-photo-frame">
              {photoUrls[selected.id]
                ? <img src={photoUrls[selected.id]} alt={`Fotografia de ${selected.name}`} />
                : <div className="roster-profile-photo-empty"><span>{selected.name.split(" ").map(part => part[0]).slice(0, 2).join("").toLocaleUpperCase("pt-PT")}</span><small>Sem fotografia</small></div>}
            </div>
            {canManage && <label className="roster-photo-upload">
              <input type="file" accept="image/jpeg,image/png,image/webp" disabled={photoBusy} onChange={event => {
                const file=event.currentTarget.files?.[0]; if(file) choosePlayerPhoto(file); event.currentTarget.value="";
              }} />
              <span>{photoPreview?"Escolher outra fotografia":selected.photo_path?"Alterar fotografia":"＋ Adicionar fotografia"}</span>
            </label>}
            {canManage && <small className="roster-photo-hint">JPG, PNG ou WEBP · Máximo 5 MB</small>}
            {photoPreview && <div className="staff-photo-review"><img src={photoPreview.url} alt="Pré-visualização da fotografia da atleta"/><div><strong>Pré-visualização</strong><span>Confirma o enquadramento antes de guardar.</span></div><div className="staff-photo-review-actions"><button type="button" className="secondary-button" disabled={photoBusy} onClick={cancelPlayerPhotoPreview}>Cancelar</button><button type="button" className="primary-button" disabled={photoBusy} onClick={()=>void savePlayerPhoto()}>{photoBusy?"A guardar…":"Guardar fotografia"}</button></div></div>}
            {photoError && <p className="form-error" role="alert">{photoError}</p>}
          </div>
          <div className="roster-profile-copy">
            <span className="eyebrow">FICHA DESPORTIVA INDIVIDUAL</span>
            <h2 id="player-detail-title">{selected.name}</h2>
            <p className="roster-profile-fullname">{selected.full_name}</p>
            <div className="roster-profile-quickfacts">
              <span><small>Idade</small><strong>{ageFromDate(selected.birth_date)} anos</strong></span>
              <span><small>Posição</small><strong>{selected.positions?.map(p=>positionLabels[p] ?? p).join(" · ") || "Por definir"}</strong></span>
              <span><small>N.º preferido</small><strong>{selected.preferred_number ?? "—"}</strong></span>
            </div>
          </div>
        </div>
      </header>

      <nav className="roster-detail-tabs" aria-label="Separadores da ficha da atleta">
        <button type="button" className={activeDetailTab==="dados"?"active":""} onClick={()=>setActiveDetailTab("dados")}>Dados da atleta</button>
        <button type="button" className={activeDetailTab==="fisica"?"active":""} onClick={()=>setActiveDetailTab("fisica")}>Avaliação física</button>
        <button type="button" className={activeDetailTab==="tecnica"?"active":""} onClick={()=>setActiveDetailTab("tecnica")}>Avaliação técnica</button>
        <button type="button" className={activeDetailTab==="tatica"?"active":""} onClick={()=>setActiveDetailTab("tatica")}>Avaliação tática</button>
        <button type="button" className={activeDetailTab==="medicos"?"active":""} onClick={()=>setActiveDetailTab("medicos")}>Dados médicos</button>
        <button type="button" className={activeDetailTab==="estatisticas"?"active":""} onClick={()=>setActiveDetailTab("estatisticas")}>Estatísticas da época</button>
        <button type="button" className={activeDetailTab==="evolucao"?"active":""} onClick={()=>setActiveDetailTab("evolucao")}>Evolução</button>
        <button type="button" className={activeDetailTab==="treinos"?"active":""} onClick={()=>setActiveDetailTab("treinos")}>Treinos</button>
      </nav>
      {activeDetailTab==="dados" && <>
      <section className="roster-detail-section">
        <div className="roster-detail-section-title"><span>01</span><div><h3>Identificação</h3><p>Dados pessoais e identificação da atleta</p></div></div>
        <div className="roster-detail-grid">
          <EditableDetailField label="Nome" value={selected.name} canEdit={canManage} onSave={v=>savePlayerDetailField("name",v)}/>
          <EditableDetailField label="Nome completo" value={selected.full_name} canEdit={canManage} onSave={v=>savePlayerDetailField("full_name",v)}/>
          <EditableDetailField label="Data de nascimento" value={selected.birth_date} type="date" canEdit={canManage} onSave={v=>savePlayerDetailField("birth_date",v)}/>
          <EditableDetailField label="Sexo" value={selected.sex} type="select" options={["Feminino","Masculino","Outro"]} canEdit={canManage} onSave={v=>savePlayerDetailField("sex",v)}/>
          <EditableDetailField label="País de nascimento" value={selected.birth_country} type="country" canEdit={canManage} onSave={saveBirthCountry}/><EditableDetailField label="Localidade de nascimento" value={selected.birth_locality} type="locality" countryCode={countryCodeForName(selected.birth_country)} canEdit={canManage} onSave={v=>savePlayerDetailField("birth_locality",v)}/>
          <EditableDetailField label="Nacionalidade" value={selected.nationality} type="country" canEdit={canManage} onSave={v=>savePlayerDetailField("nationality",v)}/><EditableDetailField label="Segunda nacionalidade" value={selected.second_nationality} type="country" canEdit={canManage} onSave={v=>savePlayerDetailField("second_nationality",v)}/>
        </div>
      </section>

      <section className="roster-detail-section">
        <div className="roster-detail-section-title"><span>02</span><div><h3>Contactos da atleta</h3><p>Meios de contacto próprios</p></div></div>
        <div className="roster-detail-grid roster-detail-grid-compact">
          <EditableDetailField label="Telemóvel" value={selected.contact_phone} type="phone" canEdit={canManage} onSave={v=>savePlayerDetailField("contact_phone",v)}/>
          <div className="roster-editable-field"><span>Email</span><div className="roster-editable-value"><strong>{accountInfo?.email || (selected.profile_id ? selected.contact_email : "") || "Sem conta de acesso"}</strong></div><small className="roster-field-hint">Sincronizado automaticamente com o email de acesso</small></div>
        </div>
      </section>

      <section className="roster-detail-section">
        <div className="roster-detail-section-title"><span>03</span><div><h3>Dados desportivos</h3><p>Posicionamento, experiência e percurso na modalidade</p></div></div>
        <div className="roster-detail-grid">
          <EditableDetailField label="Posição" value={selected.positions?.join(" · ") ?? ""} type="positions" options={positions} canEdit={canManage} onSave={v=>savePlayerDetailField("positions",v)}/>
          
          <EditableDetailField label="Pé dominante" value={selected.dominant_foot} type="select" options={["Direito","Esquerdo","Ambidestro"]} canEdit={canManage} onSave={v=>savePlayerDetailField("dominant_foot",v)}/>
          <EditableDetailField label="Número preferido" value={selected.preferred_number} type="number" canEdit={canManage} onSave={v=>savePlayerDetailField("preferred_number",v)}/>
          <EditableDetailField label="Anos de prática" value={selected.practice_years} type="number" canEdit={canManage} onSave={v=>savePlayerDetailField("practice_years",v)}/>
        </div>
        <div className="roster-club-status">
          <div><span>Situação no clube</span><strong>{playersWhoLeftDuringSeason.includes(selected.id) ? "Saiu durante a época" : "Integrada no plantel"}</strong><small>Registo independente do estado desportivo e da conta de acesso.</small></div>
          {canManage && <button type="button" className={playersWhoLeftDuringSeason.includes(selected.id) ? "secondary-button" : "danger-button"} onClick={() => { setClubDepartureError(""); setClubDepartureTarget(selected); }}>{playersWhoLeftDuringSeason.includes(selected.id) ? "Registar regresso" : "Registar saída do clube"}</button>}
        </div>
      </section>

      {Number(ageFromDate(selected.birth_date)) < 18 && <section className="roster-detail-section">
        <div className="roster-detail-section-title"><span>04</span><div><h3>Encarregados de Educação</h3><p>Contactos familiares associados à atleta</p></div></div>
        <div className="roster-detail-grid roster-detail-grid-compact">
          <EditableDetailField label="Nome do pai" value={detailGuardianContacts.father_name} canEdit={canManage} onSave={v=>saveGuardianDetailField("father_name",v)}/><EditableDetailField label="Contacto do pai" value={detailGuardianContacts.father_phone} type="phone" canEdit={canManage} onSave={v=>saveGuardianDetailField("father_phone",v)}/>
          <EditableDetailField label="Nome da mãe" value={detailGuardianContacts.mother_name} canEdit={canManage} onSave={v=>saveGuardianDetailField("mother_name",v)}/><EditableDetailField label="Contacto da mãe" value={detailGuardianContacts.mother_phone} type="phone" canEdit={canManage} onSave={v=>saveGuardianDetailField("mother_phone",v)}/>
          <EditableDetailField label="Email do EE" value={detailGuardianContacts.guardian_email} type="email" canEdit={canManage} onSave={v=>saveGuardianDetailField("guardian_email",v)}/>
        </div>
      </section>}

      <PlayerCareerSection playerId={selected.id} previousClub={selected.previous_club} previousClubId={selected.previous_club_id} canManage={canManage} isGoalkeeper={selected.positions?.includes("GR") ?? false} onPreviousClubChange={savePlayerClub} sectionNumber={Number(ageFromDate(selected.birth_date))<18?"05":"04"}/>
      <PlayerLifeDetails playerId={selected.id} otherSports={selected.other_sports} canManage={canManage} onSportsChange={value=>savePlayerDetailField("other_sports",value)} sectionNumber={Number(ageFromDate(selected.birth_date))<18?"06":"05"}/>

      {canManage && <section className="roster-detail-section roster-account-section">
        <div className="roster-detail-section-title"><span>{Number(ageFromDate(selected.birth_date))<18?"07":"06"}</span><div><h3>Conta de acesso</h3><p>Gestão das credenciais da atleta na plataforma</p></div></div>
        {!selected.profile_id ? <div className="roster-account-create">
          <p>Esta atleta ainda não tem conta de acesso.</p>
          <label><span>Email de acesso</span><input type="email" value={accountEmail} onChange={e=>setAccountEmail(e.target.value)} placeholder="atleta@exemplo.pt"/></label>
          <button className="primary-button" disabled={accountBusy||!accountEmail.trim()} onClick={()=>void managePlayerAccount("create")}>{accountBusy?"A criar…":"Criar conta"}</button>
        </div> : <div className="roster-detail-grid roster-detail-grid-compact">
          <EditableDetailField label="Email de acesso" value={accountInfo?.email||""} type="email" canEdit={Boolean(accountInfo?.email)&&!accountBusy} onSave={async value=>{await managePlayerAccount("update_email",selected,value);}}/>
          <div><span>Estado da conta</span><strong>{accountInfo?.status==="ativo"?"Ativa":accountInfo?.status==="convite_pendente"?"Por ativar":accountInfo?.status||"A carregar…"}</strong></div>
          <div className="roster-account-action"><button className="danger-button" disabled={accountBusy} onClick={()=>setConfirmDeleteAccount(true)}>Eliminar conta</button></div>
        </div>}
        {accountMessage && (accountMessage.startsWith("Conta da atleta criada") ? <div className="roster-account-success" role="status"><span className="roster-account-success-icon" aria-hidden="true">✓</span><div><strong>Conta criada com sucesso</strong><p>Já pode definir a palavra-passe no primeiro acesso.</p></div></div> : <div className="roster-account-notice" role="status">{accountMessage}</div>)}{accountError&&<p className="form-error" role="alert">{accountError}</p>}
        <small>A gestão da conta não altera o estado desportivo da atleta nem elimina a ficha ou o histórico.</small>
      </section>}

      </>}
      {activeDetailTab==="fisica" && <PlayerPhysicalEvaluation playerId={selected.id} canManage={canManage} isGoalkeeper={selected.positions[0] === "GR"} sectionNumber={Number(ageFromDate(selected.birth_date))<18?(canManage?"08":"07"):(canManage?"07":"06")} />}
      {activeDetailTab==="tecnica" && <PlayerTechnicalEvaluation playerId={selected.id} canManage={canManage} isGoalkeeper={selected.positions[0] === "GR"} sectionNumber={Number(ageFromDate(selected.birth_date))<18?(canManage?"09":"08"):(canManage?"08":"07")} />}
      {activeDetailTab==="tatica" && <PlayerTacticalEvaluation playerId={selected.id} canManage={canManage} isGoalkeeper={selected.positions[0] === "GR"} sectionNumber={Number(ageFromDate(selected.birth_date))<18?(canManage?"10":"09"):(canManage?"09":"08")}/>}
      {activeDetailTab==="medicos" && <PlayerMedicalData playerId={selected.id} canManage={canManage} sectionNumber={Number(ageFromDate(selected.birth_date))<18?(canManage?"11":"10"):(canManage?"10":"09")}/>}
      {activeDetailTab==="estatisticas" && <section className="roster-detail-section roster-evaluation-panel player-season-statistics">
        <div className="roster-detail-section-title"><span>{Number(ageFromDate(selected.birth_date))<18?(canManage?"12":"11"):(canManage?"11":"10")}</span><div><h3>Estatísticas da época</h3><p>Resumo competitivo, convocatórias e indicadores detalhados por jogo.</p></div></div>
        {(() => {
          const called=playerConvocationStats.filter(row=>row.status==="called_up").length;
          const notCalled=playerConvocationStats.filter(row=>row.status==="not_called").length;
          const injured=playerConvocationStats.filter(row=>row.status==="injured").length;
          const recorded=called+notCalled+injured;
          return <section className="player-season-block player-callup-block">
            <div className="player-season-block-heading"><div><span>01</span><div><h4>Convocatórias</h4><p>Presença nas convocatórias da época</p></div></div><strong>{recorded} registos</strong></div>
            <div className="player-convocation-stat-grid">
              <article><span>Convocada</span><strong>{called}</strong></article>
              <article><span>Não convocada</span><strong>{notCalled}</strong></article>
              <article><span>Lesionada</span><strong>{injured}</strong></article>
              <article><span>Taxa de convocação</span><strong>{recorded?Math.round(called/recorded*100)+"%":"—"}</strong></article>
            </div>
          </section>;
        })()}
        {matchStatsLoading ? <div className="roster-empty-history">A carregar as tuas estatísticas…</div> : matchStatsError ? <p className="form-error" role="alert">{matchStatsError}</p> : playerMatchStats.length === 0 ? <div className="roster-empty-history">Ainda não existem estatísticas individuais registadas nos jogos.</div> : <>
          <section className="player-season-block">
            <div className="player-season-block-heading"><div><span>02</span><div><h4>Resumo competitivo</h4><p>Indicadores globais dos jogos com registo individual</p></div></div><strong>{playerMatchStats.length} jogos com ficha</strong></div>
            <div className="player-season-overview-grid">
              <article><span>Jogos realizados</span><strong>{playerMatchStats.filter(row=>Number(row.minutes_played??0)>0).length}</strong></article>
              <article><span>Minutos jogados</span><strong>{Math.round(playerMatchStats.reduce((sum,row)=>sum+Number(row.minutes_played??0),0))}</strong></article>
              <article><span>Golos</span><strong>{playerMatchStats.reduce((sum,row)=>sum+Number(row.goals??0),0)}</strong></article>
              <article><span>Assistências</span><strong>{playerMatchStats.reduce((sum,row)=>sum+Number(row.assists??0),0)}</strong></article>
              <article><span>Golos sofridos na baliza</span><strong>{playerMatchStats.reduce((sum,row)=>sum+Number(row.goals_conceded??0),0)}</strong></article>
              <article><span>Rating médio</span><strong>{(()=>{const rated=playerMatchStats.filter(row=>Number(row.minutes_played??0)>0&&row.rating!==null);return rated.length?(rated.reduce((sum,row)=>sum+Number(row.rating),0)/rated.length).toFixed(2):"—";})()}</strong></article><article><span>Titularidades</span><strong>{playerMatchStats.filter(row=>row.is_starting).length}</strong></article><article><span>Entradas como suplente</span><strong>{playerMatchStats.reduce((sum,row)=>sum+(row.substitute_appearances??0),0)}</strong></article>
            </div>
          </section>
          {(() => {
            const statValue=(row:PlayerMatchStat,key:string)=>{
              const value=row.stats?.[key];
              if(value!==undefined&&value!==null)return Number(value)||0;
              if(key==="goal")return Number(row.goals??0);
              if(key==="assist")return Number(row.assists??0);
              if(key==="keeper_goal_conceded")return Number(row.goals_conceded??0);
              return 0;
            };
            const statLabel=(key:string)=>PLAYER_STAT_LABELS[key]??key.replaceAll("_"," ").replace(/\b[a-z]/g,letter=>letter.toUpperCase());
            const statKeys=[...new Set([...Object.keys(PLAYER_STAT_LABELS),...playerMatchStats.flatMap(row=>Object.keys(row.stats??{}))])].filter(key=>playerMatchStats.some(row=>row.stats?.[key]!==undefined||((key==="goal"||key==="assist"||key==="keeper_goal_conceded")&&statValue(row,key)!==0))).sort((a,b)=>statLabel(a).localeCompare(statLabel(b),"pt-PT"));
            const groupFor=(key:string)=>{
              if(key.startsWith("keeper_"))return "Guarda-redes";
              if(["goal","own_goal","assist"].includes(key)||key.startsWith("shot_")||key.startsWith("big_chance_"))return "Finalização e golos";
              if(key.startsWith("pass_")||key.startsWith("dribble_")||key.startsWith("keeper_distribution_"))return "Construção e circulação";
              if(["recovery","anticipation","interception","tackle","turnover","foul_committed","foul_suffered","error_causing_goal"].includes(key))return "Ações defensivas";
              if(key==="yellow_card"||key==="red_card")return "Disciplina";
              return "Participação e outros";
            };
            const groups=["Finalização e golos","Construção e circulação","Ações defensivas","Guarda-redes","Disciplina","Participação e outros"].map(label=>({label,keys:statKeys.filter(key=>groupFor(key)===label)})).filter(group=>group.keys.length);
            const positionKeys=[...new Set(playerMatchStats.flatMap(row=>Object.keys(row.position_minutes??{})))].sort((a,b)=>a.localeCompare(b,"pt-PT"));
            const positionTotals=positionKeys.map(key=>({key,total:playerMatchStats.reduce((sum,row)=>sum+(Number(row.position_minutes?.[key])||0),0)})).filter(item=>item.total>0);
            return <section className="player-season-block">
              <div className="player-season-block-heading"><div><span>03</span><div><h4>Estatísticas detalhadas</h4><p>Todos os indicadores registados, organizados por dimensão do jogo</p></div></div><strong>{statKeys.length} indicadores</strong></div>
              <div className="player-season-stat-groups">
                {groups.map(group=><section className="player-season-stat-group" key={group.label}>
                  <header><h5>{group.label}</h5><span>{group.keys.length} indicadores</span></header>
                  <div className="player-personal-stat-grid">{group.keys.map(key=><article key={key}><span>{statLabel(key)}</span><strong>{playerMatchStats.reduce((sum,row)=>sum+statValue(row,key),0)}</strong></article>)}</div>
                </section>)}
                {positionTotals.length>0&&<section className="player-season-stat-group"><header><h5>Minutos por posição</h5><span>Distribuição em campo e na baliza</span></header><div className="player-personal-stat-grid">{positionTotals.map(item=><article key={item.key}><span>{item.key}</span><strong>{Math.round(item.total)} min</strong></article>)}</div></section>}
              </div>
              <div className="player-season-block-heading player-match-list-heading"><div><span>04</span><div><h4>Desempenho por jogo</h4><p>Consulta cada partida e expande os indicadores completos.</p></div></div><strong>{playerMatchStats.length} jogos</strong></div>
              <div className="player-match-stat-list">
                {playerMatchStats.map(row=><article className="player-match-stat-card" key={row.match_id}>
                  <header><div><strong>{row.match_date?formatDatePt(row.match_date):"Data por definir"}</strong><span>{row.season_label} · {row.is_starting?"Titular":"Suplente"}</span></div><b>{row.minutes_played??0} min</b></header>
                  <div className="player-match-stat-highlights">
                    <div><span>Golos</span><strong>{row.goals??0}</strong></div>
                    <div><span>Assistências</span><strong>{row.assists??0}</strong></div>
                    <div><span>Golos sofridos</span><strong>{row.goals_conceded??0}</strong></div>
                    <div><span>Rating</span><strong>{row.rating===null?"—":Number(row.rating).toFixed(2)}</strong></div>
                  </div>
                  <div className="player-match-stat-meta"><span>Entradas como suplente: <strong>{row.substitute_appearances}</strong></span><span>Posições: <strong>{Object.entries(row.position_minutes??{}).map(([position,minutes])=>position+" "+Math.round(Number(minutes))+"m").join(" · ")||"—"}</strong></span></div>
                  <details className="player-match-stat-details">
                    <summary>Ver estatísticas completas deste jogo <span>{statKeys.length} indicadores</span></summary>
                    <div className="player-match-detail-grid">{statKeys.map(key=><div key={key}><span>{statLabel(key)}</span><strong>{statValue(row,key)}</strong></div>)}</div>
                  </details>
                </article>)}
              </div>
            </section>;
          })()}
        </>}
      </section>}
      {activeDetailTab==="evolucao" && <PlayerEvolutionReport playerId={selected.id} playerName={selected.name} matchStats={playerMatchStats} trainingStats={playerTrainingStats} matchStatsLoading={matchStatsLoading} trainingStatsLoading={trainingStatsLoading} matchStatsError={matchStatsError} trainingStatsError={trainingStatsError}/>}
      {activeDetailTab==="treinos" && <section className="roster-detail-section roster-evaluation-panel">
        <div className="roster-detail-section-title"><span>{Number(ageFromDate(selected.birth_date))<18?(canManage?"13":"12"):(canManage?"12":"11")}</span><div><h3>Treinos</h3><p>Assiduidade e esforço registados nas sessões de treino</p></div></div>
        <div className="training-player-profile-heading"><span className="eyebrow">PREPARAÇÃO · TREINOS</span><h4>Assiduidade e esforço</h4></div>
        {trainingStatsLoading ? <div className="roster-empty-history">A carregar os registos de treinos…</div> : trainingStatsError ? <p className="form-error" role="alert">{trainingStatsError}</p> : (() => {
          const present = playerTrainingStats.filter(row => row.status === "present").length;
          const absent = playerTrainingStats.filter(row => row.status === "absent" || row.status === "excused").length;
          const injured = playerTrainingStats.filter(row => row.status === "injured").length;
          const rated = playerTrainingStats.filter(row => row.status === "present" && row.rpe !== null);
          const averageRpe = rated.length ? rated.reduce((sum, row) => sum + Number(row.rpe), 0) / rated.length : null;
          const attendanceRate = playerTrainingStats.length ? Math.round(present / playerTrainingStats.length * 100) : null;
          return <>
            <div className="roster-training-stats-grid">
              <article><span>Presenças</span><strong>{present}</strong><small>{attendanceRate === null ? "Sem registos" : attendanceRate + "% dos registos"}</small></article>
              <article><span>Faltas</span><strong>{absent}</strong><small>Inclui faltas justificadas</small></article>
              <article><span>Lesionada</span><strong>{injured}</strong><small>Treinos assinalados</small></article>
              <article><span>Esforço médio</span><strong>{averageRpe === null ? "—" : averageRpe.toFixed(2) + "/5"}</strong><small>{rated.length} avaliações RPE</small></article>
            </div>
            <div className="roster-training-history"><h4>Histórico de treinos</h4>
              {playerTrainingStats.length ? <div className="advanced-stat-table-wrap player-training-history-wrap"><table className="advanced-stat-table player-training-history-table"><thead><tr><th>Treino</th><th>Data</th><th>Estado</th><th>Esforço (RPE)</th></tr></thead><tbody>{playerTrainingStats.map(row => <tr key={row.session_id}><td>#{row.session_number ?? "—"}</td><td>{new Date(row.session_date + "T12:00:00").toLocaleDateString("pt-PT")}</td><td><span className={`player-training-status player-training-status-${row.status}`}><i aria-hidden="true">{row.status === "present" ? "✓" : row.status === "absent" ? "×" : row.status === "excused" ? "−" : "＋"}</i><span>{row.status === "present" ? "Presente" : row.status === "absent" ? "Falta injustificada" : row.status === "excused" ? "Falta justificada" : "Lesionada"}</span></span></td><td>{row.rpe === null ? <span className="player-training-rpe-empty">Sem avaliação</span> : <div className="player-training-rpe-card"><div className="player-training-rpe-top"><span className="player-training-rpe-scale" aria-label={`RPE ${row.rpe} em 5`}>{[1,2,3,4,5].map(level=><i key={level} className={level <= row.rpe! ? "filled" : ""}/>)}</span><strong>{row.rpe}<small>/5</small></strong></div><span className="player-training-rpe-description">{["Muito leve","Leve","Moderado","Intenso","Máximo"][row.rpe-1]}</span></div>}</td></tr>)}</tbody></table></div> : <div className="roster-empty-history">Ainda não existem registos de assiduidade para esta atleta.</div>}
            </div>
            <p className="field-note">O esforço é registado pela equipa técnica numa escala de 1 (muito leve) a 5 (máximo). A média considera apenas os treinos com presença e RPE registado.</p>
          </>;
        })()}
      </section>}
      <div className="roster-detail-footer">
        {canManage && <button className="danger-button" onClick={() => void archive(selected)}>Arquivar ficha</button>}
        <button className="secondary-button" onClick={closePlayerDetails}>Voltar ao Plantel</button>
      </div>
    </section>}
    <ConfirmDialog open={Boolean(clubDepartureTarget)} eyebrow="SITUAÇÃO NO CLUBE" title={clubDepartureTarget && playersWhoLeftDuringSeason.includes(clubDepartureTarget.id) ? "Registar regresso ao clube?" : "Registar saída do clube?"} message={clubDepartureTarget ? (playersWhoLeftDuringSeason.includes(clubDepartureTarget.id) ? `Queres registar o regresso de ${clubDepartureTarget.name} ao plantel?` : `Queres registar que ${clubDepartureTarget.name} deixou o clube? A ficha e o histórico desportivo serão preservados.`) : ""} confirmLabel={clubDepartureTarget && playersWhoLeftDuringSeason.includes(clubDepartureTarget.id) ? "Registar regresso" : "Confirmar saída"} busy={clubDepartureBusy} error={clubDepartureError} onCancel={() => setClubDepartureTarget(null)} onConfirm={() => void saveClubDeparture()}/>
    <ConfirmDialog open={confirmDeleteAccount} eyebrow="CONFIRMAÇÃO DE SEGURANÇA" title="Eliminar conta de acesso?" message="Apenas a conta de acesso será eliminada. A ficha da atleta, os dados pessoais e todo o histórico serão preservados." confirmLabel="Eliminar conta" busy={accountBusy} error={accountError} onCancel={()=>setConfirmDeleteAccount(false)} onConfirm={()=>{setConfirmDeleteAccount(false);void managePlayerAccount("delete");}}/>
    <ConfirmDialog open={Boolean(archiveTarget)} title="Arquivar ficha da atleta?" message={archiveTarget ? `Queres arquivar a ficha de ${archiveTarget.name}? O registo histórico será preservado.` : ""} confirmLabel="Arquivar ficha" busy={archiveBusy} error={error} onCancel={()=>setArchiveTarget(null)} onConfirm={()=>void confirmArchive()}/>
  </main>;
}

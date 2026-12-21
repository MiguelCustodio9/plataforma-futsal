import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";

type MatchRow = {
  id: string; match_date: string | null; kickoff_time: string | null; status: string;
  home_is_own_team: boolean; away_is_own_team: boolean; home_score: number | null; away_score: number | null;
  competition_id: string | null; pavilion_id: string | null; home_participant_id: string | null;
  away_participant_id: string | null; opponent_club_id: string | null; match_type: string;
};
type PlayerRow = { id: string; name: string; status: string; positions: string[] | null; photo_path: string | null };
type ClubRow = { id: string; name: string; short_name: string | null; logo_path: string | null };
type ParticipantRow = { id: string; club_id: string };
type NamedRow = { id: string; name: string };
type CompetitionRow = { id: string; name: string; season_label: string };
type SquadRow = { player_id: string; status: string; shirt_number: number | null };
type TrainingRow = { id: string; session_number: number | null; content: string | null; session_date: string; start_time: string | null; end_time: string | null; location: string | null };

const dateLabel = (value: string | null) => value
  ? new Date(value + "T12:00:00").toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
  : "Data por definir";
const timeLabel = (value: string | null) => value ? value.slice(0, 5) : "Hora por definir";
const isCompleted = (match: MatchRow) => match.status === "completed";

export function TeamHomeDashboard({ onNavigate, onOpenCompetition }: { onNavigate: (area: string) => void; onOpenCompetition: (competitionId: string) => void }) {
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [staffCount, setStaffCount] = useState(0);
  const [competitions, setCompetitions] = useState<CompetitionRow[]>([]);
  const [pavilions, setPavilions] = useState<NamedRow[]>([]);
  const [clubs, setClubs] = useState<ClubRow[]>([]);
  const [playerPhotoUrls, setPlayerPhotoUrls] = useState<Record<string, string>>({});
  const [clubLogoUrls, setClubLogoUrls] = useState<Record<string, string>>({});
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [squad, setSquad] = useState<SquadRow[]>([]);
  const [trainingSessions, setTrainingSessions] = useState<TrainingRow[]>([]);
  const [heroLogoUrl, setHeroLogoUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void supabase.rpc("get_platform_club_emblem_path").then(({ data, error }) => {
      if (!active || error || !data) return;
      setHeroLogoUrl(supabase.storage.from("platform-branding").getPublicUrl(data).data.publicUrl);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setError("");
      try {
        const [matchRes, playerRes, staffRes, competitionRes, pavilionRes, clubRes, participantRes, trainingRes] = await Promise.all([
          supabase.from("competition_matches").select("id,match_date,kickoff_time,status,home_is_own_team,away_is_own_team,home_score,away_score,competition_id,pavilion_id,home_participant_id,away_participant_id,opponent_club_id,match_type").or("home_is_own_team.eq.true,away_is_own_team.eq.true").order("match_date", { ascending: true }),
          supabase.from("players").select("id,name,status,positions,photo_path").neq("status", "arquivada").order("name"),
          supabase.from("staff_members").select("id", { count: "exact", head: true }).eq("status", "ativo"),
          supabase.from("competitions").select("id,name,season_label").order("season_label", { ascending: false }),
          supabase.from("pavilions").select("id,name").eq("is_active", true).order("name"),
          supabase.from("clubs").select("id,name,short_name,logo_path").order("name"),
          supabase.from("competition_participants").select("id,club_id"),
          supabase.from("training_sessions").select("id,session_number,content,session_date,start_time,end_time,location").gte("session_date", new Date().toLocaleDateString("sv-SE")).order("session_date", { ascending: true }).order("start_time", { ascending: true }).limit(4)
        ]);
        for (const result of [matchRes, playerRes, staffRes, competitionRes, pavilionRes, clubRes, participantRes, trainingRes]) {
          if (result.error) throw result.error;
        }
        const ownMatches = (matchRes.data ?? []) as MatchRow[];
        const today = new Date().toLocaleDateString("sv-SE");
        const upcoming = ownMatches.filter(match => !isCompleted(match) && match.status !== "cancelled" && match.status !== "interrupted" && match.match_date && match.match_date >= today);
        const nextMatch = upcoming[0];
        let nextSquad: SquadRow[] = [];
        if (nextMatch) {
          const squadRes = await supabase.from("match_squad").select("player_id,status,shirt_number").eq("match_id", nextMatch.id);
          if (squadRes.error) throw squadRes.error;
          nextSquad = (squadRes.data ?? []) as SquadRow[];
        }
        if (!active) return;
        setMatches(ownMatches);
        const playerRows = (playerRes.data ?? []) as PlayerRow[];
        const clubRows = (clubRes.data ?? []) as ClubRow[];
        const playerPhotoPaths = [...new Set(playerRows.flatMap(player => player.photo_path ? [player.photo_path] : []))];
        const clubLogoPaths = [...new Set(clubRows.flatMap(club => club.logo_path ? [club.logo_path] : []))];
        const [playerSigned, clubSigned] = await Promise.all([
          playerPhotoPaths.length ? supabase.storage.from("profile-photos").createSignedUrls(playerPhotoPaths, 3600) : Promise.resolve({ data: [], error: null }),
          clubLogoPaths.length ? supabase.storage.from("profile-photos").createSignedUrls(clubLogoPaths, 3600) : Promise.resolve({ data: [], error: null })
        ]);
        if (playerSigned.error) console.warn("Não foi possível carregar as fotografias das atletas:", playerSigned.error.message);
        if (clubSigned.error) console.warn("Não foi possível carregar os emblemas dos clubes:", clubSigned.error.message);
        const playerUrlByPath = new Map((playerSigned.data ?? []).flatMap(photo => photo.path && photo.signedUrl ? [[photo.path, photo.signedUrl] as const] : []));
        const clubUrlByPath = new Map((clubSigned.data ?? []).flatMap(logo => logo.path && logo.signedUrl ? [[logo.path, logo.signedUrl] as const] : []));
        if (!active) return;
        setPlayerPhotoUrls(Object.fromEntries(playerRows.flatMap(player => player.photo_path && playerUrlByPath.has(player.photo_path) ? [[player.id, playerUrlByPath.get(player.photo_path)!]] : [])));
        setClubLogoUrls(Object.fromEntries(clubRows.flatMap(club => club.logo_path && clubUrlByPath.has(club.logo_path) ? [[club.id, clubUrlByPath.get(club.logo_path)!]] : [])));
        setPlayers(playerRows);
        setStaffCount(staffRes.count ?? 0);
        setCompetitions((competitionRes.data ?? []) as CompetitionRow[]);
        setPavilions((pavilionRes.data ?? []) as NamedRow[]);
        setClubs(clubRows);
        setParticipants((participantRes.data ?? []) as ParticipantRow[]);
        setSquad(nextSquad);
        setTrainingSessions((trainingRes.data ?? []) as TrainingRow[]);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar o painel inicial.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const playerMap = useMemo(() => new Map(players.map(player => [player.id, player])), [players]);
  const clubMap = useMemo(() => new Map(clubs.map(club => [club.id, club.short_name || club.name])), [clubs]);
  const participantClubMap = useMemo(() => new Map(participants.map(participant => [participant.id, participant.club_id])), [participants]);
  const competitionMap = useMemo(() => new Map(competitions.map(item => [item.id, item.name])), [competitions]);
  const pavilionMap = useMemo(() => new Map(pavilions.map(item => [item.id, item.name])), [pavilions]);
  const today = new Date().toLocaleDateString("sv-SE");
  const upcoming = useMemo(() => matches.filter(match => !isCompleted(match) && match.status !== "cancelled" && match.status !== "interrupted" && match.match_date && match.match_date >= today).sort((a, b) => (a.match_date || "").localeCompare(b.match_date || "") || (a.kickoff_time || "").localeCompare(b.kickoff_time || "")), [matches, today]);
  const nextMatch = upcoming[0] ?? null;
  const ownClub = clubs.find(club => club.short_name === "Núcleo SCP CB") ?? clubs.find(club => club.name.toLocaleLowerCase("pt-PT").includes("núcleo do sporting clube de portugal de castelo branco"));
  const ownClubLogoUrl = ownClub?.id ? clubLogoUrls[ownClub.id] : undefined;
  const previousMatch = useMemo(() => matches.filter(match => isCompleted(match) && match.match_date).sort((a, b) => (b.match_date || "").localeCompare(a.match_date || ""))[0] ?? null, [matches]);
  const injured = players.filter(player => player.status.toLocaleLowerCase("pt-PT").includes("lesion") || player.status.toLocaleLowerCase("pt-PT").includes("injur"));
  const squadPlayers = players.filter(player => player.status === "ativa" || player.status.toLocaleLowerCase("pt-PT").includes("lesion") || player.status.toLocaleLowerCase("pt-PT").includes("injur"));
  const opponentClubId = (match: MatchRow) => {
    if (match.opponent_club_id) return match.opponent_club_id;
    const opponentParticipant = match.home_is_own_team ? match.away_participant_id : match.home_participant_id;
    return opponentParticipant ? participantClubMap.get(opponentParticipant) ?? null : null;
  };
  const opponentName = (match: MatchRow) => {
    const clubId = opponentClubId(match);
    if (clubId) return clubMap.get(clubId) || "Adversário por identificar";
    return "Adversário por identificar";
  };
  const resultFor = (match: MatchRow) => {
    const own = match.home_is_own_team ? match.home_score : match.away_score;
    const opponent = match.home_is_own_team ? match.away_score : match.home_score;
    return own === null || opponent === null ? "Resultado não registado" : own + " – " + opponent;
  };
  const calledUp = squad.filter(item => item.status === "called_up");
  const missingCallup = nextMatch && squad.length === 0;
  const alerts = [
    ...(injured.length ? [injured.length + (injured.length === 1 ? " atleta indisponível por lesão" : " atletas indisponíveis por lesão")] : []),
    ...(missingCallup ? ["Convocatória ainda não registada para o próximo jogo"] : []),
    ...(nextMatch && !nextMatch.pavilion_id ? ["Pavilhão do próximo jogo por definir"] : [])
  ];

  if (loading) return <div className="content team-home"><div className="empty-state">A carregar o painel da equipa…</div></div>;

  return <div className="content team-home">
    <section className="team-home-hero">
      <div><span className="eyebrow">CENTRO DE CONTROLO · EQUIPA</span><h2>O trabalho da equipa, num só lugar.</h2><p>Agenda, preparação e estado atual da equipa, com informação sincronizada com os módulos da plataforma.</p></div>
      {heroLogoUrl && <div className="team-home-hero-mark"><img src={heroLogoUrl} alt="Emblema do Núcleo do Sporting Clube de Portugal de Castelo Branco" /></div>}
    </section>
    {error && <p className="form-error" role="alert">{error}</p>}
    <section className="team-home-match-grid" aria-label="Resumo de jogos">
      <article className="team-home-feature-card team-home-next-match-card">
        <div className="team-home-card-heading"><h3>Próximo jogo</h3><button type="button" onClick={() => onNavigate("Jogos")}>Ver calendário ↗</button></div>
        {nextMatch ? <>
          <span className="team-home-match-date">{dateLabel(nextMatch.match_date)} · {timeLabel(nextMatch.kickoff_time)}</span>
          <div className="team-home-versus team-home-versus-named">
            <div className="team-home-team-identity"><span className={"team-home-crest" + (!nextMatch.home_is_own_team && opponentName(nextMatch).toLocaleLowerCase("pt-PT").includes("avisenses") ? " team-home-crest-avisenses" : "")}>{nextMatch.home_is_own_team
              ? <span className="team-home-own-crest">{ownClubLogoUrl ? <img src={ownClubLogoUrl} alt="Emblema do Núcleo" /> : "NS"}</span>
              : clubLogoUrls[opponentClubId(nextMatch) || ""] ? <img src={clubLogoUrls[opponentClubId(nextMatch) || ""]} alt={opponentName(nextMatch)} /> : <span>{opponentName(nextMatch).slice(0, 2).toLocaleUpperCase("pt-PT")}</span>}</span><strong>{nextMatch.home_is_own_team ? ownClub?.short_name || "Núcleo SCP CB" : opponentName(nextMatch)}</strong></div>
            <b>VS</b>
            <div className="team-home-team-identity"><span className={"team-home-crest" + (!nextMatch.away_is_own_team && opponentName(nextMatch).toLocaleLowerCase("pt-PT").includes("avisenses") ? " team-home-crest-avisenses" : "")}>{nextMatch.away_is_own_team
              ? <span className="team-home-own-crest">{ownClubLogoUrl ? <img src={ownClubLogoUrl} alt="Emblema do Núcleo" /> : "NS"}</span>
              : clubLogoUrls[opponentClubId(nextMatch) || ""] ? <img src={clubLogoUrls[opponentClubId(nextMatch) || ""]} alt={opponentName(nextMatch)} /> : <span>{opponentName(nextMatch).slice(0, 2).toLocaleUpperCase("pt-PT")}</span>}</span><strong>{nextMatch.away_is_own_team ? ownClub?.short_name || "Núcleo SCP CB" : opponentName(nextMatch)}</strong></div>
          </div>
          <div className="team-home-next-match-info"><p>{competitionMap.get(nextMatch.competition_id || "") || (nextMatch.match_type === "friendly" ? "Jogo amigável" : "Competição não identificada")}</p><small>{nextMatch.pavilion_id ? pavilionMap.get(nextMatch.pavilion_id) || "Pavilhão não identificado" : "Pavilhão por definir"}</small></div>
        </> : <div className="team-home-empty"><strong>Sem jogos agendados</strong><span>Quando existir um próximo jogo, aparecerá aqui.</span></div>}
      </article>
      <article className="team-home-feature-card team-home-last-result">
        <div className="team-home-card-heading"><h3>Último resultado</h3><button type="button" onClick={() => onNavigate("Jogos")}>Ver jogos ↗</button></div>
        {previousMatch ? <>
          <span className="team-home-match-date">{dateLabel(previousMatch.match_date)}</span>
          <div className="team-home-opponent-heading">{clubLogoUrls[opponentClubId(previousMatch) || ""] ? <img src={clubLogoUrls[opponentClubId(previousMatch) || ""]} alt="" /> : <span>{opponentName(previousMatch).slice(0, 2).toLocaleUpperCase("pt-PT")}</span>}<h3>{opponentName(previousMatch)}</h3></div>
          <div className="team-home-result-score">{resultFor(previousMatch)}</div>
          <p>{competitionMap.get(previousMatch.competition_id || "") || "Jogo registado"}</p>
          <small>{previousMatch.match_type === "friendly" ? "Amigável" : "Oficial"}</small>
        </> : <div className="team-home-empty"><strong>Sem resultados registados</strong><span>Os resultados dos jogos concluídos serão apresentados aqui.</span></div>}
      </article>
    </section>
    <section className="team-home-kpis" aria-label="Estado da equipa">
      <article><span>Atletas no plantel</span><strong>{squadPlayers.length}</strong><button onClick={() => onNavigate("Plantel")}>Abrir plantel ↗</button></article>
      <article><span>Indisponibilidades</span><strong>{injured.length}</strong><button onClick={() => onNavigate("Plantel")}>Ver plantel ↗</button></article>
      <article><span>Jogos por disputar</span><strong>{upcoming.length}</strong><button onClick={() => onNavigate("Jogos")}>Abrir calendário ↗</button></article>
      <article><span>Elementos Staff ativos</span><strong>{staffCount}</strong><button onClick={() => onNavigate("Staff")}>Ver Staff ↗</button></article>
    </section>
    <section className="team-home-lower-grid">
      <article className="team-home-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">PREPARAÇÃO</span><h3>Convocatória do próximo jogo</h3></div><button onClick={() => onNavigate("Jogos")}>Gerir ↗</button></div>
        {!nextMatch ? <p className="team-home-muted">Sem próximo jogo agendado.</p> : squad.length === 0 ? <p className="team-home-muted">A convocatória ainda não foi registada.</p> : <>
          <div className="team-home-callup-summary"><strong>{calledUp.length}</strong><span>atletas convocadas</span></div>
          <ul className="team-home-player-list team-home-player-visual-list">{calledUp.slice(0, 8).map(item => <li key={item.player_id}><span className="team-home-player-identity">{playerPhotoUrls[item.player_id] ? <img src={playerPhotoUrls[item.player_id]} alt="" /> : <span className="team-home-player-placeholder">{(playerMap.get(item.player_id)?.name || "A").slice(0, 1).toLocaleUpperCase("pt-PT")}</span>}<span>{playerMap.get(item.player_id)?.name || "Atleta"}</span></span><b>{item.shirt_number ? "N.º " + item.shirt_number : "Convocada"}</b></li>)}</ul>
          {calledUp.length > 8 && <small>+ {calledUp.length - 8} atletas convocadas</small>}
        </>}
      </article>
      <article className="team-home-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">ESTADO DO PLANTEL</span><h3>Indisponibilidades</h3></div><button onClick={() => onNavigate("Plantel")}>Ver todas ↗</button></div>
        {injured.length === 0 ? <p className="team-home-muted">Não existem indisponibilidades por lesão registadas.</p> : <ul className="team-home-player-list team-home-player-visual-list">{injured.map(player => <li key={player.id}><span className="team-home-player-identity">{playerPhotoUrls[player.id] ? <img src={playerPhotoUrls[player.id]} alt="" /> : <span className="team-home-player-placeholder">{player.name.slice(0, 1).toLocaleUpperCase("pt-PT")}</span>}<span>{player.name}</span></span><b>Lesionada</b></li>)}</ul>}
      </article>
      <article className="team-home-panel team-home-upcoming-games-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">CALENDÁRIO</span><h3>Próximos jogos</h3></div><button onClick={() => onNavigate("Jogos")}>Calendário ↗</button></div>
        {upcoming.length === 0 ? <p className="team-home-muted">Não existem jogos futuros agendados.</p> : <ul className="team-home-fixture-list">{upcoming.slice(0, 4).map(match => {
          const opponentId = opponentClubId(match) || "";
          const opponentLogo = clubLogoUrls[opponentId];
          const homeName = match.home_is_own_team ? (ownClub?.short_name || "Núcleo SCP CB") : opponentName(match);
          const awayName = match.away_is_own_team ? (ownClub?.short_name || "Núcleo SCP CB") : opponentName(match);
          const homeLogo = match.home_is_own_team ? ownClubLogoUrl : opponentLogo;
          const awayLogo = match.away_is_own_team ? ownClubLogoUrl : opponentLogo;
          return <li key={match.id} className="team-home-fixture-card">
            <div className="team-home-fixture-teams">
              <div className="team-home-fixture-side">{homeLogo ? <img src={homeLogo} alt="" /> : <span>{homeName.slice(0,2).toLocaleUpperCase("pt-PT")}</span>}<strong>{homeName}</strong></div>
              <b>VS</b>
              <div className="team-home-fixture-side">{awayLogo ? <img src={awayLogo} alt="" /> : <span>{awayName.slice(0,2).toLocaleUpperCase("pt-PT")}</span>}<strong>{awayName}</strong></div>
            </div>
            <div className="team-home-fixture-details"><span>{dateLabel(match.match_date)} · {timeLabel(match.kickoff_time)}</span><span>{competitionMap.get(match.competition_id || "") || (match.match_type === "friendly" ? "Jogo amigável" : "Competição não identificada")}</span><span>{match.pavilion_id ? pavilionMap.get(match.pavilion_id) || "Pavilhão não identificado" : "Pavilhão por definir"}</span><em>{match.match_type === "friendly" ? "Amigável" : "Oficial"}</em></div>
          </li>;
        })}</ul>}
      </article>
      <article className="team-home-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">COMPETIÇÕES</span><h3>Épocas e competições</h3></div><button onClick={() => onNavigate("Competições")}>Abrir ↗</button></div>
        {competitions.length === 0 ? <p className="team-home-muted">Ainda não existem competições registadas.</p> : <ul className="team-home-player-list">{competitions.slice(0, 5).map(item => <li key={item.id}><span>{item.name}<small className="team-home-competition-season">{item.season_label}</small></span><button type="button" className="team-home-competition-link" onClick={() => onOpenCompetition(item.id)}>Classificação ↗</button></li>)}</ul>}
      </article>
      <article className="team-home-panel team-home-training-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">MICROCICLO</span><h3>Próximos treinos</h3></div><button type="button" onClick={() => onNavigate("Treinos")}>Abrir treinos ↗</button></div>
        {trainingSessions.length === 0 ? <p className="team-home-muted">Não existem treinos futuros agendados.</p> : <ul className="team-home-fixture-list team-home-training-list">{trainingSessions.map(session => <li key={session.id}><div><strong>Treino #{session.session_number ?? "—"}</strong><small>{dateLabel(session.session_date)} · {timeLabel(session.start_time)}{session.end_time ? "–" + timeLabel(session.end_time) : ""}</small>{session.content && <small>{session.content}</small>}</div><span>{session.location || "Pavilhão por definir"}</span></li>)}</ul>}
      </article>
      <article className="team-home-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">ALERTAS DA EQUIPA</span><h3>Atenção necessária</h3></div></div>
        {alerts.length === 0 ? <p className="team-home-muted">Não existem alertas operacionais neste momento.</p> : <ul className="team-home-alert-list">{alerts.map(alert => <li key={alert}>{alert}</li>)}</ul>}
        <div className="team-home-section-heading team-home-notifications-heading"><div><span className="eyebrow">ATIVIDADE</span><h3>Notificações recentes</h3></div></div>
        <p className="team-home-muted">O histórico de notificações ainda não está ligado a este painel.</p>
      </article>
    </section>
    <section className="team-home-shortcuts">
      <div className="team-home-section-heading"><div><span className="eyebrow">ACESSO RÁPIDO</span><h3>Áreas de trabalho</h3></div></div>
      <div>{["Staff", "Plantel", "Competições", "Jogos", "Análise", "Treinos", "Biblioteca de vídeos"].map((item, index) => <button key={item} type="button" onClick={() => onNavigate(item)}><span>{String(index + 1).padStart(2, "0")}</span><strong>{item}</strong><i>↗</i></button>)}</div>
    </section>
    <footer className="page-footer"><span>Plataforma Futsal</span><span>Painel operacional · Informação sincronizada com os registos disponíveis.</span></footer>
  </div>;
}

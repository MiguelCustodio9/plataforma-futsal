import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { CompetitionStandings } from "./CompetitionStandings";

type MatchRow = {
  id: string; match_date: string | null; kickoff_time: string | null; status: string;
  home_is_own_team: boolean; away_is_own_team: boolean; home_score: number | null; away_score: number | null;
  competition_id: string | null; pavilion_id: string | null; home_participant_id: string | null;
  away_participant_id: string | null; opponent_club_id: string | null; match_type: string;
};
type PlayerRow = { id: string; name: string; status: string; positions: string[] | null };
type ClubRow = { id: string; name: string; short_name: string | null };
type ParticipantRow = { id: string; club_id: string };
type NamedRow = { id: string; name: string };
type CompetitionRow = { id: string; name: string; season_label: string };
type SquadRow = { player_id: string; status: string; shirt_number: number | null };

const dateLabel = (value: string | null) => value
  ? new Date(value + "T12:00:00").toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
  : "Data por definir";
const timeLabel = (value: string | null) => value ? value.slice(0, 5) : "Hora por definir";
const isCompleted = (match: MatchRow) => match.status === "completed";

export function TeamHomeDashboard({ onNavigate }: { onNavigate: (area: string) => void }) {
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [staffCount, setStaffCount] = useState(0);
  const [competitions, setCompetitions] = useState<CompetitionRow[]>([]);
  const [selectedCompetition, setSelectedCompetition] = useState<CompetitionRow | null>(null);
  const [pavilions, setPavilions] = useState<NamedRow[]>([]);
  const [clubs, setClubs] = useState<ClubRow[]>([]);
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [squad, setSquad] = useState<SquadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setError("");
      try {
        const [matchRes, playerRes, staffRes, competitionRes, pavilionRes, clubRes, participantRes] = await Promise.all([
          supabase.from("competition_matches").select("id,match_date,kickoff_time,status,home_is_own_team,away_is_own_team,home_score,away_score,competition_id,pavilion_id,home_participant_id,away_participant_id,opponent_club_id,match_type").or("home_is_own_team.eq.true,away_is_own_team.eq.true").order("match_date", { ascending: true }),
          supabase.from("players").select("id,name,status,positions").neq("status", "arquivada").order("name"),
          supabase.from("staff_members").select("id", { count: "exact", head: true }).eq("status", "ativo"),
          supabase.from("competitions").select("id,name,season_label").order("season_label", { ascending: false }),
          supabase.from("pavilions").select("id,name").eq("is_active", true).order("name"),
          supabase.from("clubs").select("id,name,short_name").order("name"),
          supabase.from("competition_participants").select("id,club_id")
        ]);
        for (const result of [matchRes, playerRes, staffRes, competitionRes, pavilionRes, clubRes, participantRes]) {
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
        setPlayers((playerRes.data ?? []) as PlayerRow[]);
        setStaffCount(staffRes.count ?? 0);
        setCompetitions((competitionRes.data ?? []) as CompetitionRow[]);
        setPavilions((pavilionRes.data ?? []) as NamedRow[]);
        setClubs((clubRes.data ?? []) as ClubRow[]);
        setParticipants((participantRes.data ?? []) as ParticipantRow[]);
        setSquad(nextSquad);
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
  const previousMatch = useMemo(() => matches.filter(match => isCompleted(match) && match.match_date).sort((a, b) => (b.match_date || "").localeCompare(a.match_date || ""))[0] ?? null, [matches]);
  const injured = players.filter(player => player.status.toLocaleLowerCase("pt-PT").includes("lesion") || player.status.toLocaleLowerCase("pt-PT").includes("injur"));
  const activePlayers = players.filter(player => !["arquivada", "inativa", "inactive", "lesionada", "injured"].includes(player.status.toLocaleLowerCase("pt-PT")));
  const opponentName = (match: MatchRow) => {
    if (match.opponent_club_id) return clubMap.get(match.opponent_club_id) || "Adversário por identificar";
    const opponentParticipant = match.home_is_own_team ? match.away_participant_id : match.home_participant_id;
    const clubId = opponentParticipant ? participantClubMap.get(opponentParticipant) : null;
    return clubId ? clubMap.get(clubId) || "Adversário por identificar" : "Adversário por identificar";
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
      <div className="team-home-hero-mark" aria-hidden="true"><span>NS</span><i></i></div>
    </section>
    {error && <p className="form-error" role="alert">{error}</p>}
    <section className="team-home-match-grid" aria-label="Resumo de jogos">
      <article className="team-home-feature-card">
        <div className="team-home-card-heading"><h3>Próximo jogo</h3><button type="button" onClick={() => onNavigate("Jogos")}>Ver calendário ↗</button></div>
        {nextMatch ? <>
          <span className="team-home-match-date">{dateLabel(nextMatch.match_date)} · {timeLabel(nextMatch.kickoff_time)}</span>
          <h3>vs {opponentName(nextMatch)}</h3>
          <div className="team-home-versus"><span>{nextMatch.home_is_own_team ? "NS" : opponentName(nextMatch).slice(0, 2).toLocaleUpperCase("pt-PT")}</span><b>VS</b><span>{nextMatch.home_is_own_team ? opponentName(nextMatch).slice(0, 2).toLocaleUpperCase("pt-PT") : "NS"}</span></div>
          <p>{competitionMap.get(nextMatch.competition_id || "") || (nextMatch.match_type === "friendly" ? "Jogo amigável" : "Competição não identificada")}</p>
          <small>{nextMatch.pavilion_id ? pavilionMap.get(nextMatch.pavilion_id) || "Pavilhão não identificado" : "Pavilhão por definir"}</small>
        </> : <div className="team-home-empty"><strong>Sem jogos agendados</strong><span>Quando existir um próximo jogo, aparecerá aqui.</span></div>}
      </article>
      <article className="team-home-feature-card team-home-last-result">
        <div className="team-home-card-heading"><h3>Último resultado</h3><button type="button" onClick={() => onNavigate("Jogos")}>Ver jogos ↗</button></div>
        {previousMatch ? <>
          <span className="team-home-match-date">{dateLabel(previousMatch.match_date)}</span>
          <h3>{opponentName(previousMatch)}</h3>
          <div className="team-home-result-score">{resultFor(previousMatch)}</div>
          <p>{competitionMap.get(previousMatch.competition_id || "") || "Jogo registado"}</p>
          <small>{previousMatch.match_type === "friendly" ? "Amigável" : "Oficial"}</small>
        </> : <div className="team-home-empty"><strong>Sem resultados registados</strong><span>Os resultados dos jogos concluídos serão apresentados aqui.</span></div>}
      </article>
    </section>
    <section className="team-home-kpis" aria-label="Estado da equipa">
      <article><span>Atletas no plantel</span><strong>{activePlayers.length}</strong><button onClick={() => onNavigate("Plantel")}>Abrir plantel ↗</button></article>
      <article><span>Indisponibilidades</span><strong>{injured.length}</strong><button onClick={() => onNavigate("Plantel")}>Ver plantel ↗</button></article>
      <article><span>Jogos por disputar</span><strong>{upcoming.length}</strong><button onClick={() => onNavigate("Jogos")}>Abrir calendário ↗</button></article>
      <article><span>Elementos Staff ativos</span><strong>{staffCount}</strong><button onClick={() => onNavigate("Staff")}>Ver Staff ↗</button></article>
    </section>
    <section className="team-home-lower-grid">
      <article className="team-home-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">PREPARAÇÃO</span><h3>Convocatória do próximo jogo</h3></div><button onClick={() => onNavigate("Jogos")}>Gerir ↗</button></div>
        {!nextMatch ? <p className="team-home-muted">Sem próximo jogo agendado.</p> : squad.length === 0 ? <p className="team-home-muted">A convocatória ainda não foi registada.</p> : <>
          <div className="team-home-callup-summary"><strong>{calledUp.length}</strong><span>atletas convocadas</span></div>
          <ul className="team-home-player-list">{calledUp.slice(0, 8).map(item => <li key={item.player_id}><span>{playerMap.get(item.player_id)?.name || "Atleta"}</span><b>{item.shirt_number ? "N.º " + item.shirt_number : "Convocada"}</b></li>)}</ul>
          {calledUp.length > 8 && <small>+ {calledUp.length - 8} atletas convocadas</small>}
        </>}
      </article>
      <article className="team-home-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">ESTADO DO PLANTEL</span><h3>Indisponibilidades</h3></div><button onClick={() => onNavigate("Plantel")}>Ver todas ↗</button></div>
        {injured.length === 0 ? <p className="team-home-muted">Não existem indisponibilidades por lesão registadas.</p> : <ul className="team-home-player-list">{injured.map(player => <li key={player.id}><span>{player.name}</span><b>Lesionada</b></li>)}</ul>}
      </article>
      <article className="team-home-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">CALENDÁRIO</span><h3>Próximos jogos</h3></div><button onClick={() => onNavigate("Jogos")}>Calendário ↗</button></div>
        {upcoming.length === 0 ? <p className="team-home-muted">Não existem jogos futuros agendados.</p> : <ul className="team-home-fixture-list">{upcoming.slice(0, 4).map(match => <li key={match.id}><div><strong>{opponentName(match)}</strong><small>{dateLabel(match.match_date)} · {timeLabel(match.kickoff_time)}</small></div><span>{match.match_type === "friendly" ? "Amigável" : "Oficial"}</span></li>)}</ul>}
      </article>
      <article className="team-home-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">COMPETIÇÕES</span><h3>Épocas e competições</h3></div><button onClick={() => onNavigate("Competições")}>Abrir ↗</button></div>
        {competitions.length === 0 ? <p className="team-home-muted">Ainda não existem competições registadas.</p> : <ul className="team-home-player-list">{competitions.slice(0, 5).map(item => <li key={item.id}><span>{item.name}<small className="team-home-competition-season">{item.season_label}</small></span><button type="button" onClick={() => setSelectedCompetition(item)}>Classificação ↗</button></li>)}</ul>}
      </article>
      <article className="team-home-panel team-home-training-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">MICROCICLO</span><h3>Treinos e assiduidade</h3></div><button disabled>Em preparação</button></div>
        <p className="team-home-muted">O módulo de Treinos ainda não tem sessões e presenças ligadas à base de dados. Não são apresentados horários ou presenças fictícias.</p>
      </article>
      <article className="team-home-panel">
        <div className="team-home-section-heading"><div><span className="eyebrow">ALERTAS DA EQUIPA</span><h3>Atenção necessária</h3></div></div>
        {alerts.length === 0 ? <p className="team-home-muted">Não existem alertas operacionais neste momento.</p> : <ul className="team-home-alert-list">{alerts.map(alert => <li key={alert}>{alert}</li>)}</ul>}
        <div className="team-home-section-heading team-home-notifications-heading"><div><span className="eyebrow">ATIVIDADE</span><h3>Notificações recentes</h3></div></div>
        <p className="team-home-muted">O histórico de notificações ainda não está ligado a este painel.</p>
      </article>
    </section>
    {selectedCompetition && <section className="team-home-standings"><CompetitionStandings competition={selectedCompetition} onClose={() => setSelectedCompetition(null)} /></section>}
    <section className="team-home-shortcuts">
      <div className="team-home-section-heading"><div><span className="eyebrow">ACESSO RÁPIDO</span><h3>Áreas de trabalho</h3></div></div>
      <div>{["Staff", "Plantel", "Competições", "Jogos", "Análise", "Treinos", "Biblioteca de vídeos"].map((item, index) => <button key={item} type="button" onClick={() => onNavigate(item)}><span>{String(index + 1).padStart(2, "0")}</span><strong>{item}</strong><i>↗</i></button>)}</div>
    </section>
    <footer className="page-footer"><span>Plataforma Futsal</span><span>Painel operacional · Informação sincronizada com os registos disponíveis.</span></footer>
  </div>;
}

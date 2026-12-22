import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";

type Competition = { id: string; name: string; season_label: string };
type Phase = { id: string; name: string; phase_type: "league" | "groups" | "knockout"; order_index: number };
type Group = { id: string; phase_id: string; name: string; order_index: number };
type Participant = { id: string; club_id: string; age_group: string | null };
type Club = { id: string; name: string; short_name: string | null; logo_path: string | null };
type Match = {
  id: string; phase_id: string; group_id: string | null;
  home_participant_id: string | null; away_participant_id: string | null;
  home_is_own_team: boolean; away_is_own_team: boolean;
  home_score: number | null; away_score: number | null; status: string;
};
type TeamRow = {
  id: string; name: string; played: number; wins: number; draws: number; losses: number;
  goalsFor: number; goalsAgainst: number; points: number;
};
type TableBlock = { id: string; phase: Phase; group: Group | null; rows: TeamRow[] };

const completedMatch = (match: Match) => match.status === "completed" && match.home_score !== null && match.away_score !== null;

export function CompetitionStandings({ competition }: { competition: Competition }) {
  const [phases, setPhases] = useState<Phase[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [clubLogoUrls, setClubLogoUrls] = useState<Record<string, string>>({});
  const [matches, setMatches] = useState<Match[]>([]);
  const [ownTeamName, setOwnTeamName] = useState("Núcleo Sporting CP CB");
  const [ownTeamLogoUrl, setOwnTeamLogoUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [phaseRes, groupRes, participantRes, clubRes, matchRes, settingsRes] = await Promise.all([
        supabase.from("competition_phases").select("id,name,phase_type,order_index").eq("competition_id", competition.id).order("order_index"),
        supabase.from("competition_groups").select("id,phase_id,name,order_index").order("order_index"),
        supabase.from("competition_participants").select("id,club_id,age_group").eq("competition_id", competition.id),
        supabase.from("clubs").select("id,name,short_name,logo_path").order("name"),
        supabase.from("competition_matches").select("id,phase_id,group_id,home_participant_id,away_participant_id,home_is_own_team,away_is_own_team,home_score,away_score,status").eq("competition_id", competition.id),
        supabase.from("platform_settings").select("club_name,team_name").eq("singleton", true).maybeSingle()
      ]);
      for (const result of [phaseRes, groupRes, participantRes, clubRes, matchRes]) if (result.error) throw result.error;
      setPhases((phaseRes.data ?? []) as Phase[]);
      setGroups((groupRes.data ?? []) as Group[]);
      setParticipants((participantRes.data ?? []) as Participant[]);
      setClubs((clubRes.data ?? []) as Club[]);
      const logoEntries = await Promise.all(((clubRes.data ?? []) as Club[]).filter((club) => club.logo_path).map(async (club) => {
        const storage = supabase.storage.from("profile-photos");
        const { data: highResolution, error: highResolutionError } = await storage.createSignedUrl(
          club.logo_path as string,
          3600,
          { transform: { width: 1024, height: 1024, resize: "contain", quality: 100 } }
        );
        if (!highResolutionError && highResolution?.signedUrl) return [club.id, highResolution.signedUrl] as const;
        const { data: original, error: originalError } = await storage.createSignedUrl(club.logo_path as string, 3600);
        return originalError || !original?.signedUrl ? null : [club.id, original.signedUrl] as const;
      }));
      const clubLogoUrlMap = Object.fromEntries(logoEntries.filter((entry): entry is readonly [string, string] => entry !== null));
      setClubLogoUrls(Object.fromEntries(logoEntries.filter((entry): entry is readonly [string, string] => entry !== null)));
      setMatches((matchRes.data ?? []) as Match[]);
      const configuredClubName = String(settingsRes.data?.club_name || "").trim().toLocaleLowerCase("pt-PT");
      const ownClub = ((clubRes.data ?? []) as Club[]).find((club) =>
        (configuredClubName !== "" && String(club.name).trim().toLocaleLowerCase("pt-PT") === configuredClubName) ||
        String(club.short_name ?? "").trim().toLocaleLowerCase("pt-PT") === "núcleo scp cb"
      );
      setOwnTeamName("Núcleo Sporting CP CB");
      let ownLogo = ownClub?.logo_path ? clubLogoUrlMap[ownClub.id] ?? "" : "";
      if (!ownLogo) {
        try {
          const { data: emblemPath } = await supabase.rpc("get_platform_club_emblem_path");
          if (emblemPath) ownLogo = supabase.storage.from("platform-branding").getPublicUrl(emblemPath).data.publicUrl;
        } catch { /* Mantém a identificação textual da equipa. */ }
      }
      setOwnTeamLogoUrl(ownLogo);
    } catch (loadError) {
      console.error("Erro ao carregar classificações:", loadError);
      setError("Não foi possível carregar as classificações. Confirma se as migrations de competições e calendário foram aplicadas.");
    } finally {
      setLoading(false);
    }
  }, [competition.id]);

  useEffect(() => { void load(); }, [load]);

  const participantNames = useMemo(() => new Map(participants.map((participant) => {
    const club = clubs.find((entry) => entry.id === participant.club_id);
    const clubName = club?.short_name || club?.name || "Clube não encontrado";
    return [participant.id, clubName] as const;
  })), [participants, clubs]);

  const blocks = useMemo<TableBlock[]>(() => {
    const result: TableBlock[] = [];
    phases.forEach((phase) => {
      if (phase.phase_type === "knockout") return;
      const phaseMatches = matches.filter((match) => match.phase_id === phase.id);
      const groupList = groups.filter((group) => group.phase_id === phase.id);
      const hasSplitGroups = groupList.length > 0;
      const buckets: { id: string; group: Group | null; matches: Match[] }[] = (phase.phase_type === "groups" || hasSplitGroups)
        ? [
            ...groupList.map((group) => ({ id: group.id, group, matches: phaseMatches.filter((match) => match.group_id === group.id) })),
            ...(phaseMatches.some((match) => !match.group_id) ? [{ id: "ungrouped", group: null, matches: phaseMatches.filter((match) => !match.group_id) }] : [])
          ]
        : [{ id: "all", group: null, matches: phaseMatches }];

      buckets.forEach((bucket) => {
        const teamIds = new Set<string>();
        if (phase.phase_type === "league") {
          teamIds.add("own");
          participants.forEach((participant) => teamIds.add(participant.id));
        }
        bucket.matches.forEach((match) => {
          if (match.home_is_own_team) teamIds.add("own");
          else if (match.home_participant_id) teamIds.add(match.home_participant_id);
          if (match.away_is_own_team) teamIds.add("own");
          else if (match.away_participant_id) teamIds.add(match.away_participant_id);
        });
        const rows = new Map<string, TeamRow>();
        teamIds.forEach((id) => rows.set(id, {
          id, name: id === "own" ? ownTeamName : participantNames.get(id) ?? "Equipa não identificada",
          played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, points: 0
        }));
        const validMatches = bucket.matches.filter(completedMatch);
        validMatches.forEach((match) => {
          const homeId = match.home_is_own_team ? "own" : match.home_participant_id;
          const awayId = match.away_is_own_team ? "own" : match.away_participant_id;
          if (!homeId || !awayId) return;
          const home = rows.get(homeId);
          const away = rows.get(awayId);
          if (!home || !away) return;
          const homeGoals = Number(match.home_score);
          const awayGoals = Number(match.away_score);
          home.played += 1; away.played += 1;
          home.goalsFor += homeGoals; home.goalsAgainst += awayGoals;
          away.goalsFor += awayGoals; away.goalsAgainst += homeGoals;
          if (homeGoals > awayGoals) { home.wins += 1; home.points += 3; away.losses += 1; }
          else if (homeGoals < awayGoals) { away.wins += 1; away.points += 3; home.losses += 1; }
          else { home.draws += 1; away.draws += 1; home.points += 1; away.points += 1; }
        });

        const rowList = [...rows.values()];
        const headToHead = new Map<string, { points: number; goalsFor: number; goalsAgainst: number }>();
        rowList.forEach((row) => headToHead.set(row.id, { points: 0, goalsFor: 0, goalsAgainst: 0 }));
        const tiedPoints = new Map<number, Set<string>>();
        rowList.forEach((row) => tiedPoints.set(row.points, new Set([...(tiedPoints.get(row.points) ?? []), row.id])));
        validMatches.forEach((match) => {
          const homeId = match.home_is_own_team ? "own" : match.home_participant_id;
          const awayId = match.away_is_own_team ? "own" : match.away_participant_id;
          if (!homeId || !awayId || rows.get(homeId)?.points !== rows.get(awayId)?.points) return;
          const tied = tiedPoints.get(rows.get(homeId)?.points ?? -1);
          if (!tied || tied.size < 2 || !tied.has(homeId) || !tied.has(awayId)) return;
          const home = headToHead.get(homeId);
          const away = headToHead.get(awayId);
          if (!home || !away) return;
          const homeGoals = Number(match.home_score);
          const awayGoals = Number(match.away_score);
          home.goalsFor += homeGoals; home.goalsAgainst += awayGoals;
          away.goalsFor += awayGoals; away.goalsAgainst += homeGoals;
          if (homeGoals > awayGoals) home.points += 3;
          else if (homeGoals < awayGoals) away.points += 3;
          else { home.points += 1; away.points += 1; }
        });

        rowList.sort((a, b) => {
          const h2hA = headToHead.get(a.id)!;
          const h2hB = headToHead.get(b.id)!;
          const aDiff = a.goalsFor - a.goalsAgainst;
          const bDiff = b.goalsFor - b.goalsAgainst;
          const aH2hDiff = h2hA.goalsFor - h2hA.goalsAgainst;
          const bH2hDiff = h2hB.goalsFor - h2hB.goalsAgainst;
          return b.points - a.points
            || h2hB.points - h2hA.points
            || bH2hDiff - aH2hDiff
            || h2hB.goalsFor - h2hA.goalsFor
            || bDiff - aDiff
            || b.goalsFor - a.goalsFor
            || a.name.localeCompare(b.name, "pt-PT");
        });
        result.push({ id: `${phase.id}:${bucket.id}`, phase, group: bucket.group, rows: rowList });
      });
    });
    return result;
  }, [phases, groups, matches, participants, ownTeamName, participantNames]);

  const exportStandingsPng = async () => {
    if (loading || blocks.length === 0) return;
    try {
      const width = 1600;
      const padding = 72;
      const logoImages = new Map<string, HTMLImageElement>();
      const logoUrls = [...new Set([ownTeamLogoUrl, ...Object.values(clubLogoUrls)].filter(Boolean))];
      await Promise.all(logoUrls.map(async (url) => {
        try {
          const response = await fetch(url);
          if (!response.ok) throw new Error("Emblema indisponível");
          const blobUrl = URL.createObjectURL(await response.blob());
          try {
            const image = new Image();
            image.src = blobUrl;
            await new Promise<void>((resolve, reject) => {
              if (image.complete && image.naturalWidth) resolve();
              else { image.onload = () => resolve(); image.onerror = () => reject(new Error("Emblema indisponível")); }
            });
            logoImages.set(url, image);
          } finally {
            URL.revokeObjectURL(blobUrl);
          }
        } catch { /* Mantém o nome se o logótipo não estiver acessível. */ }
      }));
      const titleHeight = 250;
      const blockHeaderHeight = 100;
      const tableHeaderHeight = 58;
      const rowHeight = 62;
      const blockGap = 44;
      const tableColumns = [
        { label: "LUGAR", ratio: 0.075 },
        { label: "EQUIPA", ratio: 0.365 },
        { label: "J", ratio: 0.064 },
        { label: "V", ratio: 0.064 },
        { label: "E", ratio: 0.064 },
        { label: "D", ratio: 0.064 },
        { label: "GM", ratio: 0.074 },
        { label: "GS", ratio: 0.074 },
        { label: "DG", ratio: 0.074 },
        { label: "PTS", ratio: 0.102 }
      ];
      const visibleBlocks = blocks.filter(block => block.rows.length > 0);
      const height = titleHeight + visibleBlocks.reduce((sum, block) =>
        sum + blockHeaderHeight + tableHeaderHeight + block.rows.length * rowHeight + blockGap, 0) + 100;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Não foi possível preparar a imagem.");
      context.fillStyle = "#f3f7f4";
      context.fillRect(0, 0, width, height);
      const roundedRect = (x: number, y: number, w: number, h: number, radius: number) => {
        context.beginPath();
        context.roundRect(x, y, w, h, radius);
      };
      context.fillStyle = "#073b25";
      context.fillRect(0, 0, width, titleHeight);
      context.fillStyle = "#70c18a";
      context.fillRect(0, 0, 12, titleHeight);
      context.fillStyle = "#bfe0ca";
      context.font = "700 22px Arial";
      context.fillText("Núcleo Sporting CP CB", padding, 62);
      context.fillStyle = "#ffffff";
      context.font = "700 48px Arial";
      context.fillText("CLASSIFICAÇÃO", padding, 132);
      context.font = "600 26px Arial";
      context.fillStyle = "#d7eadc";
      context.fillText(competition.name, padding, 180);
      context.font = "20px Arial";
      context.fillStyle = "#b7d5c0";
      context.fillText("ÉPOCA " + competition.season_label + "  ·  " + new Date().toLocaleDateString("pt-PT"), padding, 218);

      let y = titleHeight + 34;
      const colWidths = tableColumns.map(column => column.ratio * (width - padding * 2));
      for (const block of visibleBlocks) {
        context.textAlign = "left";
        context.fillStyle = "#ffffff";
        roundedRect(padding, y, width - padding * 2, blockHeaderHeight + tableHeaderHeight + block.rows.length * rowHeight, 18);
        context.fill();
        context.fillStyle = "#e7f1e9";
        roundedRect(padding, y, width - padding * 2, blockHeaderHeight, 18);
        context.fill();
        context.fillStyle = "#16804b";
        context.fillRect(padding, y, 7, blockHeaderHeight);
        context.fillStyle = "#0b5633";
        context.font = "700 17px Arial";
        context.fillText((block.phase.phase_type === "groups" || block.group) ? "FASE DE GRUPOS / SÉRIES" : "FASE REGULAR", padding + 28, y + 29);
        context.font = "700 25px Arial";
        context.fillStyle = "#173c29";
        const blockTitle = block.phase.name + (block.group ? " · " + block.group.name : block.phase.phase_type === "groups" ? " · Jogos sem grupo" : "");
        const maxTitleWidth = width - padding * 2 - 300;
        const titleText = context.measureText(blockTitle).width <= maxTitleWidth ? blockTitle : (() => {
          let shortened = blockTitle;
          while (shortened.length > 8 && context.measureText(shortened + "…").width > maxTitleWidth) shortened = shortened.slice(0, -1);
          return shortened + "…";
        })();
        context.fillText(titleText, padding + 28, y + 68, maxTitleWidth);
        context.font = "600 17px Arial";
        context.fillStyle = "#62766a";
        context.textAlign = "right";
        context.fillText(block.rows.length + " EQUIPAS", width - padding - 24, y + 48);
        context.textAlign = "left";
        y += blockHeaderHeight;

        context.fillStyle = "#0b3b26";
        context.fillRect(padding, y, width - padding * 2, tableHeaderHeight);
        let x = padding;
        tableColumns.forEach((column, index) => {
          context.fillStyle = "#ffffff";
          context.font = "700 17px Arial";
          context.textAlign = index === 1 ? "left" : "center";
          context.fillText(column.label, x + (index === 1 ? 18 : colWidths[index] / 2), y + 36);
          x += colWidths[index];
        });
        y += tableHeaderHeight;

        block.rows.forEach((row, index) => {
          context.fillStyle = row.id === "own" ? "#e5f3e9" : index % 2 === 0 ? "#ffffff" : "#f4f7f5";
          context.fillRect(padding, y, width - padding * 2, rowHeight);
          context.fillStyle = "#dce8df";
          context.fillRect(padding, y + rowHeight - 1, width - padding * 2, 1);
          const values = [
            `${index + 1}º`, row.name, String(row.played), String(row.wins), String(row.draws),
            String(row.losses), String(row.goalsFor), String(row.goalsAgainst),
            (row.goalsFor - row.goalsAgainst > 0 ? "+" : "") + String(row.goalsFor - row.goalsAgainst),
            String(row.points)
          ];
          const clubId = row.id === "own" ? "" : participants.find((participant) => participant.id === row.id)?.club_id ?? "";
          const logoUrl = row.id === "own" ? ownTeamLogoUrl : clubLogoUrls[clubId] ?? "";
          const logo = logoUrl ? logoImages.get(logoUrl) : undefined;
          let cellX = padding;
          values.forEach((value, cellIndex) => {
            context.fillStyle = cellIndex === 9 ? "#0b5633" : "#20372a";
            context.font = (cellIndex === 1 || cellIndex === 9 ? "700 " : "500 ") + (cellIndex === 1 ? "20px" : "19px") + " Arial";
            context.textAlign = cellIndex === 1 ? "left" : "center";
            if (cellIndex === 1 && logo) {
              const scale = Math.min(42 / logo.naturalWidth, 42 / logo.naturalHeight);
              const imageWidth = logo.naturalWidth * scale;
              const imageHeight = logo.naturalHeight * scale;
              context.drawImage(logo, cellX + 31 - imageWidth / 2, y + rowHeight / 2 - imageHeight / 2, imageWidth, imageHeight);
            }
            const textX = cellIndex === 1 ? cellX + (logo ? 58 : 18) : cellX + colWidths[cellIndex] / 2;
            context.fillText(value, textX, y + 39, cellIndex === 1 ? colWidths[cellIndex] - (logo ? 70 : 30) : colWidths[cellIndex] - 8);
            cellX += colWidths[cellIndex];
          });
          y += rowHeight;
        });
        y += blockGap;
      }
      context.textAlign = "left";
      context.fillStyle = "#718278";
      context.font = "16px Arial";
      context.fillText("J · Jogos  |  V · Vitórias  |  E · Empates  |  D · Derrotas  |  GM · Golos marcados  |  GS · Golos sofridos  |  DG · Diferença de golos  |  Pts · Pontos", padding, height - 42);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(value => value ? resolve(value) : reject(new Error("Não foi possível gerar o PNG.")), "image/png")
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = ("classificacao-" + competition.name + "-" + competition.season_label)
        .normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replace(/[^a-z0-9-]+/gi, "-").toLowerCase() + ".png";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (exportError) {
      console.error("Erro ao exportar classificação:", exportError);
      window.alert("Não foi possível gerar a imagem da classificação.");
    }
  };

  const playedCount = matches.filter(completedMatch).length;
  const phaseCount = phases.filter((phase) => phase.phase_type !== "knockout").length;

  return <section className="competition-standings">
    <div className="competition-standings-heading">
      <div className="competition-standings-heading-copy"><span className="eyebrow">CLASSIFICAÇÕES · {competition.season_label}</span><h3>{competition.name}</h3><p>Atualizadas automaticamente com os resultados dos jogos concluídos.</p></div>
      <div className="competition-standings-actions"><button type="button" className="competition-standings-export-button" onClick={() => void exportStandingsPng()} disabled={loading || blocks.length === 0} aria-label="Exportar classificação em imagem PNG"><svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M3 4.5h14v11H3zM6 12l2.2-2.3 2 2 1.8-1.8 2 2.1M7 7.5h.01" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg><span>Exportar PNG</span></button><button type="button" className="secondary-button" onClick={() => void load()} disabled={loading}>↻ Atualizar</button></div>
    </div>
    <div className="competition-standings-summary"><article><span>Jogos concluídos</span><strong>{playedCount}</strong></article><article><span>Fases classificativas</span><strong>{phaseCount}</strong></article><article><span>Critérios de desempate</span><strong>4</strong></article></div>
    <p className="competition-standings-rules"><strong>Desempate:</strong> pontos → confronto direto → diferença de golos → golos marcados.</p>
    {loading ? <div className="empty-state"><strong>A carregar classificações…</strong></div>
      : error ? <div className="empty-state"><strong>{error}</strong><button type="button" className="secondary-button" onClick={() => void load()}>Tentar novamente</button></div>
      : phases.length === 0 ? <div className="empty-state"><strong>Ainda não existem fases.</strong><span>Cria primeiro as fases da competição.</span></div>
      : <div className="competition-standings-list">
        {phases.filter((phase) => phase.phase_type === "knockout").map((phase) => <article className="competition-standings-empty" key={phase.id}><strong>{phase.name} · Eliminatórias</strong><span>Esta fase não tem classificação por pontos. Consulta os jogos e resultados no calendário.</span></article>)}
        {blocks.map((block) => <article className="competition-standings-card" key={block.id}>
          <header><div><span>{(block.phase.phase_type === "groups" || block.group) ? "FASE DE GRUPOS / SÉRIES" : "FASE REGULAR"}</span><h4>{block.phase.name}{block.group ? ` · ${block.group.name}` : block.phase.phase_type === "groups" ? " · Jogos sem grupo" : ""}</h4></div><small>{block.rows.length} equipas</small></header>
          {block.rows.length === 0 ? <div className="competition-standings-empty-state">Ainda não existem jogos associados a esta fase/grupo.</div> : <div className="competition-standings-table-wrap"><table className="competition-standings-table">
            <thead><tr><th>Lugar</th><th className="team-column">Equipa</th><th>J</th><th>V</th><th>E</th><th>D</th><th>GM</th><th>GS</th><th>DG</th><th>Pts</th></tr></thead>
            <tbody>{block.rows.map((row, index) => <tr key={row.id} className={row.id === "own" ? "is-own-team" : ""}><td>{index + 1}º</td><td className="team-column"><span className="competition-standings-team"><span className={"competition-standings-team-crest" + (row.id === "own" ? " competition-standings-team-crest-own" : "") + (row.id !== "own" && (clubs.find((club) => club.id === participants.find((participant) => participant.id === row.id)?.club_id)?.name ?? "").toLocaleLowerCase("pt-PT").includes("avisenses") ? " competition-standings-team-crest-avisenses" : "")}>{row.id === "own" ? (ownTeamLogoUrl ? <img src={ownTeamLogoUrl} alt="Emblema do Núcleo Sporting CP Castelo Branco" /> : "NS") : (clubLogoUrls[participants.find((participant) => participant.id === row.id)?.club_id ?? ""] ? <img src={clubLogoUrls[participants.find((participant) => participant.id === row.id)?.club_id ?? ""]} alt={"Emblema " + row.name} /> : row.name.slice(0, 2).toLocaleUpperCase("pt-PT"))}</span>{row.name}{row.id === "own" && <span className="own-team-tag">A tua equipa</span>}</span></td><td>{row.played}</td><td>{row.wins}</td><td>{row.draws}</td><td>{row.losses}</td><td>{row.goalsFor}</td><td>{row.goalsAgainst}</td><td>{row.goalsFor - row.goalsAgainst > 0 ? "+" : ""}{row.goalsFor - row.goalsAgainst}</td><td><strong>{row.points}</strong></td></tr>)}</tbody>
          </table></div>}
        </article>)}
      </div>}
    <p className="competition-standings-footnote">J = jogos · V = vitórias · E = empates · D = derrotas · GM = golos marcados · GS = golos sofridos · DG = diferença de golos · Pts = pontos. As equipas são apresentadas quando ficam associadas à fase/grupo através de um jogo no calendário.</p>
  </section>;
}

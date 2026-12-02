import { describe, expect, it } from "vitest";
import { calculatePlayerRating, calculateTeamRating, seasonLabelFromDate } from "./matchRatings";
describe("match ratings", () => {
  it("calculates a bounded individual rating and rewards positive actions", () => {
    const baseline = calculatePlayerRating({ playerId:"p1", minutes:20, events:[] });
    const improved = calculatePlayerRating({ playerId:"p1", minutes:20, events:[{player_id:"p1",event_type:"goal"}] });
    expect(baseline).toBe(6);
    expect(improved).toBeGreaterThan(baseline);
    expect(calculatePlayerRating({ playerId:"p1", minutes:10, events:Array.from({length:20},()=>({player_id:"p1",event_type:"goal"})) })).toBe(10);
  });
  it("rewards key passes in the individual rating", () => {
    const baseline = calculatePlayerRating({ playerId:"p1", minutes:20, events:[] });
    const withKeyPass = calculatePlayerRating({ playerId:"p1", minutes:20, events:[{player_id:"p1",event_type:"key_pass"}] });
    expect(withKeyPass).toBeGreaterThan(baseline);
  });
  it("uses goalkeeper actions only when evaluating a goalkeeper", () => {
    const events=[{player_id:"p1",event_type:"keeper_difficult_save"}];
    expect(calculatePlayerRating({playerId:"p1",minutes:20,events,isGoalkeeper:true})).toBeGreaterThan(6);
    expect(calculatePlayerRating({playerId:"p1",minutes:20,events,isGoalkeeper:false})).toBe(6);
  });
  it("calculates a weighted collective rating", () => {
    const win=calculateTeamRating({ownScore:3,opponentScore:1,events:[],ownPossessionPercent:55});
    const loss=calculateTeamRating({ownScore:0,opponentScore:2,events:[],ownPossessionPercent:45});
    expect(win.rating).toBeGreaterThan(loss.rating);
    expect(win.components.result).toBe(9);
  });
  it("maps July to the new season and June to the previous season", () => {
    expect(seasonLabelFromDate("2026-07-01")).toBe("2026/2027");
    expect(seasonLabelFromDate("2026-06-30")).toBe("2025/2026");
  });
});

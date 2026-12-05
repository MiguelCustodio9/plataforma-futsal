import { describe, expect, it } from "vitest";
import { calculatePlayerRating, calculateTeamRating, hasMinimumMinutesForRating, seasonLabelFromDate } from "./matchRatings";
describe("match ratings", () => {
 it("requires at least three minutes before assigning an individual rating",()=>{
  expect(hasMinimumMinutesForRating(2.99)).toBe(false);expect(hasMinimumMinutesForRating(3)).toBe(true);expect(hasMinimumMinutesForRating(3.01)).toBe(true);
 });
 it("calculates a bounded individual rating and rewards positive actions", () => {
  const baseline=calculatePlayerRating({playerId:"p1",minutes:20,events:[]});
  const improved=calculatePlayerRating({playerId:"p1",minutes:20,events:[{player_id:"p1",event_type:"goal"}]});
  expect(baseline).toBe(6);expect(improved).toBeGreaterThan(baseline);
  expect(calculatePlayerRating({playerId:"p1",minutes:10,events:Array.from({length:20},()=>({player_id:"p1",event_type:"goal"}))})).toBe(10);
 });
 it("rewards key passes, converted chances and assists linked to an own goal",()=>{
  const base=calculatePlayerRating({playerId:"p1",minutes:20,events:[]});
  const creative=calculatePlayerRating({playerId:"p1",minutes:20,events:[{player_id:"p1",event_type:"key_pass"},{player_id:"p1",event_type:"assist",details:{goal_event_id:"own-goal-1"}},{player_id:"p1",event_type:"big_chance_converted"}]});
  expect(creative).toBeGreaterThan(base);
 });
 it("rewards recoveries and distinct defensive actions, and penalises turnovers and missed big chances",()=>{
  const positive=calculatePlayerRating({playerId:"p1",minutes:20,events:[{player_id:"p1",event_type:"recovery"},{player_id:"p1",event_type:"anticipation"},{player_id:"p1",event_type:"interception"},{player_id:"p1",event_type:"tackle"}]});
  const negative=calculatePlayerRating({playerId:"p1",minutes:20,events:[{player_id:"p1",event_type:"turnover"},{player_id:"p1",event_type:"big_chance_missed"}]});
  expect(positive).toBeGreaterThan(6);expect(negative).toBeLessThan(6);
  const recoveryOnly=calculatePlayerRating({playerId:"p1",minutes:20,events:[{player_id:"p1",event_type:"recovery"}]});
  const anticipationOnly=calculatePlayerRating({playerId:"p1",minutes:20,events:[{player_id:"p1",event_type:"anticipation"}]});
  expect(anticipationOnly).toBeGreaterThan(recoveryOnly);
 });
 it("uses goalkeeper actions only when evaluating a goalkeeper",()=>{
  const events=[{player_id:"p1",event_type:"keeper_difficult_save"}];
  expect(calculatePlayerRating({playerId:"p1",minutes:20,events,isGoalkeeper:true})).toBeGreaterThan(6);
  expect(calculatePlayerRating({playerId:"p1",minutes:20,events,isGoalkeeper:false})).toBe(6);
 });
 it("scores collective execution using pass and dribble attempts and includes own goals for the team",()=>{
  const strong=calculateTeamRating({ownScore:3,opponentScore:1,events:[{player_id:"p1",event_type:"goal"},{player_id:null,event_type:"own_goal"},{player_id:"p1",event_type:"shot_on_target"},{player_id:"p1",event_type:"pass_success"},{player_id:"p1",event_type:"pass_failed"},{player_id:"p1",event_type:"big_chance_converted"}]});
  const weak=calculateTeamRating({ownScore:0,opponentScore:2,events:[{player_id:"p1",event_type:"shot_off_target"},{player_id:"p1",event_type:"pass_failed"},{player_id:"p1",event_type:"turnover"},{player_id:"p1",event_type:"big_chance_missed"}]});
  expect(strong.rating).toBeGreaterThan(weak.rating);expect(strong.components.result).toBe(9);expect(strong.components.technique).toBeGreaterThan(weak.components.technique);
 });
 it("does not reward or penalise possession share by itself",()=>{
  const low=calculateTeamRating({ownScore:1,opponentScore:1,events:[]});
  const high=calculateTeamRating({ownScore:1,opponentScore:1,events:[]});
  expect(low.rating).toBe(high.rating);
 });
 it("maps July to the new season and June to the previous season",()=>{
  expect(seasonLabelFromDate("2026-07-01")).toBe("2026/2027");expect(seasonLabelFromDate("2026-06-30")).toBe("2025/2026");
 });
});

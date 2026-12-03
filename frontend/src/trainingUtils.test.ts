import { describe, expect, it } from "vitest";
import { summarizeTrainingAttendance } from "./trainingUtils";

describe("summarizeTrainingAttendance", () => {
  it("counts only explicitly recorded statuses", () => {
    expect(summarizeTrainingAttendance([
      { status: "present" },
      { status: "present" },
      { status: "absent" },
      { status: "excused" },
      { status: "injured" },
      { status: "" },
    ])).toEqual({ present: 2, absent: 2, injured: 1, unrecorded: 1 });
  });

  it("returns zeroes for an empty session", () => {
    expect(summarizeTrainingAttendance([])).toEqual({ present: 0, absent: 0, injured: 0, unrecorded: 0 });
  });
});

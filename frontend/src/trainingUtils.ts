export type TrainingAttendanceStatus = "present" | "absent" | "injured" | "excused" | "";

export function summarizeTrainingAttendance(items: { status: TrainingAttendanceStatus }[]) {
  return {
    present: items.filter(item => item.status === "present").length,
    absent: items.filter(item => item.status === "absent" || item.status === "excused").length,
    injured: items.filter(item => item.status === "injured").length,
    unrecorded: items.filter(item => item.status === "").length,
  };
}

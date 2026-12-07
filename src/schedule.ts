export type Schedule = { enabled: boolean; time: string; timezone: 'Asia/Shanghai'; intervalDays: number };

export function normalizeSchedule(value: Partial<Schedule> = {}): Schedule {
  return {
    enabled: value.enabled === true,
    time: typeof value.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.time) ? value.time : '21:00',
    timezone: 'Asia/Shanghai',
    intervalDays: Number.isInteger(value.intervalDays) && value.intervalDays! > 0 ? value.intervalDays! : 3,
  };
}

// Compare Shanghai calendar days rather than elapsed milliseconds from completion.
export function scheduleDue(schedule: Schedule, latest: { date: string; status: string } | null, now = new Date()): boolean {
  if (!schedule.enabled) return false;
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: schedule.timezone }).format(now);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: schedule.timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  if (time < schedule.time) return false;
  if (!latest || ['source_failure', 'reading_failure', 'validation_failure'].includes(latest.status)) return true;
  return Date.parse(date) - Date.parse(latest.date) >= schedule.intervalDays * 86_400_000;
}

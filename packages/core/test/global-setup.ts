// Runs once in the main process before the test workers start, so the workers
// inherit this time zone. America/New_York changes its UTC offset twice a year
// (2026-03-08 and 2026-11-01), which the recurrence tests rely on.
export default function setup() {
    process.env.TZ = 'America/New_York';
}

// Runs once in the main process, before the test workers start, so the workers
// inherit this time zone. America/New_York has daylight saving transitions,
// which the reminder tests rely on.
export default function setup() {
    process.env.TZ = 'America/New_York';
}

// Minimal leveled logger on top of console (so tests can still spy on console.*).
//
// Level order: error < warn < info < debug. Default is `info`.
// Enable debug output with either:
//   LOG_LEVEL=debug in .env      (or error | warn | info | debug)
//   `node . --debug`             (pnpm start:debug)
//
// Never pass secrets or raw payloads (API keys, base64 images, OCR text) to any level.
const moment = require('moment-timezone');
const { TIMEZONE } = require('./constants');

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };
const DEFAULT_LEVEL = 'info';

let overrideLevel = null;

/** Active level name: setLevel() override, then --debug flag, then LOG_LEVEL, then the default. */
function getLevel() {
    if (overrideLevel) return overrideLevel;
    if (process.argv.includes('--debug')) return 'debug';
    const fromEnv = (process.env.LOG_LEVEL || '').toLowerCase();
    return fromEnv in LEVELS ? fromEnv : DEFAULT_LEVEL;
}

/** Forces a level (used by tests); pass null to go back to env/flag detection. */
function setLevel(level) {
    if (level !== null && !(level in LEVELS)) {
        throw new Error(`Unknown log level: ${level}`);
    }
    overrideLevel = level;
}

const isDebug = () => LEVELS[getLevel()] >= LEVELS.debug;

/** Prefixes the first argument with "HH:mm:ss.SSS LEVEL" so a single string stays a single string. */
function write(level, sink, args) {
    if (LEVELS[level] > LEVELS[getLevel()]) return;

    const prefix = `${moment().tz(TIMEZONE).format('HH:mm:ss.SSS')} ${level.toUpperCase().padEnd(5)}`;
    if (typeof args[0] === 'string') {
        sink(`${prefix} ${args[0]}`, ...args.slice(1));
    } else {
        sink(prefix, ...args);
    }
}

module.exports = {
    error: (...args) => write('error', console.error, args),
    warn: (...args) => write('warn', console.warn, args),
    info: (...args) => write('info', console.log, args),
    debug: (...args) => write('debug', console.log, args),
    isDebug,
    getLevel,
    setLevel
};

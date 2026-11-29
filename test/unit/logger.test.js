const logger = require('../../logger');

let log;
let warn;
let error;

beforeEach(() => {
    log = jest.spyOn(console, 'log').mockImplementation(() => {});
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
    logger.setLevel(null);
    delete process.env.LOG_LEVEL;
});

afterEach(() => {
    logger.setLevel(null);
    delete process.env.LOG_LEVEL;
    jest.restoreAllMocks();
});

describe('level selection', () => {
    test('defaults to info', () => {
        expect(logger.getLevel()).toBe('info');
        expect(logger.isDebug()).toBe(false);
    });

    test.each(['error', 'warn', 'info', 'debug', 'DEBUG'])('LOG_LEVEL=%s is honoured', (value) => {
        process.env.LOG_LEVEL = value;
        expect(logger.getLevel()).toBe(value.toLowerCase());
    });

    test('an unknown LOG_LEVEL falls back to info', () => {
        process.env.LOG_LEVEL = 'verbose';
        expect(logger.getLevel()).toBe('info');
    });

    test('the --debug flag enables debug', () => {
        process.argv.push('--debug');
        try {
            expect(logger.getLevel()).toBe('debug');
            expect(logger.isDebug()).toBe(true);
        } finally {
            process.argv.pop();
        }
    });

    test('setLevel overrides the environment and rejects unknown levels', () => {
        process.env.LOG_LEVEL = 'error';
        logger.setLevel('debug');
        expect(logger.getLevel()).toBe('debug');
        expect(() => logger.setLevel('loud')).toThrow('Unknown log level');
    });
});

describe('filtering', () => {
    test('info level prints error, warn and info but not debug', () => {
        logger.error('e');
        logger.warn('w');
        logger.info('i');
        logger.debug('d');

        expect(error).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0][0]).toContain('i');
    });

    test('debug level prints everything', () => {
        logger.setLevel('debug');
        logger.info('i');
        logger.debug('d');
        expect(log).toHaveBeenCalledTimes(2);
    });

    test('error level silences warn, info and debug', () => {
        logger.setLevel('error');
        logger.warn('w');
        logger.info('i');
        logger.debug('d');
        logger.error('e');
        expect(warn).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledTimes(1);
    });
});

describe('formatting', () => {
    test('a string message stays one string, prefixed with time and level', () => {
        logger.info('hello');
        expect(log).toHaveBeenCalledWith(expect.stringMatching(/^\d{2}:\d{2}:\d{2}\.\d{3} INFO  hello$/));
    });

    test('extra arguments are passed through untouched', () => {
        logger.setLevel('debug');
        const payload = { a: 1 };
        logger.debug('with payload', payload);
        expect(log).toHaveBeenCalledWith(expect.stringMatching(/DEBUG with payload$/), payload);
    });

    test('a non-string first argument gets the prefix as its own argument', () => {
        const err = new Error('boom');
        logger.error(err);
        expect(error).toHaveBeenCalledWith(expect.stringMatching(/ERROR$/), err);
    });
});

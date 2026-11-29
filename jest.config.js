module.exports = {
    testEnvironment: 'node',
    testMatch: ['**/test/**/*.test.js'],
    collectCoverageFrom: [
        '*.js',
        '!index.js',
        '!config.js',
        '!jest.config.js'
    ],
    coveragePathIgnorePatterns: [
        '/node_modules/',
        '/test/'
    ]
};

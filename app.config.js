// Adds settings that must not live in a public GitHub repo. app.json holds everything else.
// Set these as EAS environment variables (expo.dev → your project → Environment variables),
// or in a local .env file that is never committed:
//   FIELDCHECK_ANALYZER_URL   address of the photo analysis server
//   FIELDCHECK_ANALYZER_KEY   the APP_KEY you gave the server (mark it "Sensitive")
//   FIELDCHECK_RULEPACK_URL   optional; overrides rulePackUrl in app.json
module.exports = ({ config }) => ({
  ...config,
  extra: {
    ...config.extra,
    analyzerUrl: process.env.FIELDCHECK_ANALYZER_URL || config.extra?.analyzerUrl || '',
    analyzerKey: process.env.FIELDCHECK_ANALYZER_KEY || config.extra?.analyzerKey || '',
    rulePackUrl: process.env.FIELDCHECK_RULEPACK_URL || config.extra?.rulePackUrl || '',
  },
});

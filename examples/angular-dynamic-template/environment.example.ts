export const environment = {
  production: false,
  sdk: {
    baseUrl: '',                     // optional — leave empty unless Omniloy tells you your key needs it
    apiKey: 'YOUR_API_KEY',          // authentication key from Omniloy
    hisVersion: '',                  // optional (SDK 1.0.13+) — your HIS/EMR version, sent as the x-his-version header
    language: 'es',
    isOpen: true,
    debug: true
  },
  // The user id, the patient id, the template id and the doctor's specialty are
  // not here: they are HIS data (src/app/his/his-data.ts).
  // Only for this example: delays the (simulated) requests to the HIS — its
  // catalogs and the patient data — so you can see the loading state. Set it
  // to 0 to load immediately.
  simulatedHisDelayMs: 1200
};

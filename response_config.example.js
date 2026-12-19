// EXAMPLE ONLY. Copy to ~/BD_response_data/response_config.js and edit there.
// That folder is outside the served project folder on purpose: the real file
// will later hold the key to the outside AI service.
//
// Leave a name out and it is off. See response_settings.js for what each does.
module.exports = {
  responses: {
    box:         false,
    sending:     false,
    publishing:  false,
    suggestions: false,
    curator_only: true,   // true: only a browser with the curation code sees any of it
  },
  rewrite: 'off',        // 'off' or 'stand_in' (test only, curation code needed)
  timing: {
    notice_pause_seconds: 0,    // seconds before the notice's button works; 0 = no pause
  },
};

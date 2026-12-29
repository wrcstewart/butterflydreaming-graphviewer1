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
    queue_hold_seconds:   0,    // increment 3 only: how long an accepted response waits before it is dropped
  },
  limits: {
    min_seconds_on_node:  60,   // a text must be open this long before a Send is taken
    per_session:          3,    // sends per visit
    per_network_per_day:  6,    // sends from one network address in a day
    system_per_hour:      60,   // sends from everyone, in an hour
    system_per_day:       500,  // and in a day
    pending_per_node:     5,    // responses waiting on one text
    per_branch_per_day:   10,   // new nodes on one branch (a text and all that answers it) in a day
    hub_max:              99,   // the most responses one hub holds; a full hub gets a second beside it
    curator_exempt:       false, // true: a send with the curation code skips the time and counting limits
  },
  // What is kept of a response once it is decided. Only ever the STRIPPED
  // text, in kept_responses.jsonl beside this file. Off if left out.
  keep: {
    responses: false,           // true: keep the stripped text with its decision record
    declined:  true,            // false: keep only those that were published
    days:      0,               // delete a kept response after this many days; 0 = no limit
  },
  refer: {
    curator_sends: false,       // TEST ONLY: a send with the curation code is referred, not published
  },
  // An email to the curator when a response is referred. It holds no response
  // text. `pass` is an app password from the mail provider, not the account's
  // own password. Never commit a real one: this file's real twin lives
  // outside the project folder.
  mail: {
    enabled: false,
    host:    'smtp.example.com',
    port:    465,
    user:    'sender@example.com',
    pass:    '',
    to:      'curator@example.com',
  },
  // The local layers (increment 4). 'off' or 'trial'. In trial a stage can be
  // tried on /response-trial (curator only) and decides nothing about any
  // response. Stage 2 needs the entity service running
  // (response_stages/entity_service.py); stage 3 needs Ollama.
  stages: {
    entity_model:     'off',      // stage 2, the small entity model
    entity_name:      'gliner',   // gliner | gliner2 | opf
    entity_threshold: 0.5,        // how sure it must be, above 0 and below 1
    local_model:      'off',      // stage 3, the large local model
    local_name:       '',         // its Ollama name, e.g. 'gpt-oss-safeguard:20b'
    // Server model 1's name reader: looks again at single capitalised words
    // the page took out and puts back names of public knowledge ("Thales").
    name_judge:         'off',
    name_judge_name:    '',
    name_judge_think:   true,
    // Server model 1's safety check, read before the two removers above.
    safety_check:       'off',
    safety_name:        '',      // its Ollama name, e.g. 'qwen4:35b-a3b'
    safety_think:       true,       // true: the model reasons before it answers
    // Model 2's judging step, on a local model and on the outside service.
    // Both can be in trial at once: the trial page shows them side by side.
    model2_local:       'off',
    model2_local_name:  '',
    model2_local_think: true,
    model2_cloud:       'off',
    model2_cloud_name:  '',      // e.g. 'claude-haiku-5-5'. The key is a file of
                                    // its own beside this one: model2_key.txt
    // Model 2's rewording step, tried on up to three models side by side.
    reword:             'off',
    reword_local_name:  '',
    reword_local_think: true,
    reword_local_fallback: false,   // true: the local model rewords only when no cloud model gave a usable rewording
    reword_cloud_a:     '',      // e.g. 'claude-sonnet-5-5'
    reword_cloud_b:     '',      // e.g. 'claude-opus-5-5'
    reword_cloud_gold:  '',      // the gold standard, e.g. 'claude-fable-5-2'
    reword_check_name:  '',      // the second reader of every cloud rewording, e.g. 'claude-sonnet-5-6'; empty = model2_cloud_name
  },
  // The most the outside service may cost in a calendar month, in US
  // dollars. The server keeps its own running total and stops calling at
  // this figure. 0: the service is never called.
  spend: {
    cloud_monthly_dollars: 0,
  },
};

// db.js — VPS data layer via /v2/api/ (SQLite backend)
// Depends on auth.js being loaded first (for getSession / API_BASE)

/** Helper: get auth headers for API calls. */
// --- Birth date bounds ----------------------------------------------------
// A bare <input type="date"> accepts any year. On 2026-09-07 a birth year of
// 1893 passed the form, the astrology API, a finished PDF and Cato's approval
// queue without anything objecting, and the client was shown a chart with the
// wrong Moon. Bound it here, at the one point every intake page passes through.
// The server repeats this check; the form must not be the only guard.
var DOB_MIN = '1920-01-01';
var MIN_AGE_YEARS = 16;

function dobMaxDate() {
  var d = new Date();
  d.setFullYear(d.getFullYear() - MIN_AGE_YEARS);
  return d.toISOString().slice(0, 10);
}

function dobError(dob) {
  if (!dob) return 'Please enter your date of birth.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return 'Please enter your date of birth as a full date.';
  if (dob < DOB_MIN) return 'That birth year looks wrong — please check it. It must be ' + DOB_MIN.slice(0, 4) + ' or later.';
  if (dob > dobMaxDate()) return 'That birth date is in the future or too recent — please check it.';
  return null;
}

function _authHeaders() {
  const token = localStorage.getItem('cato_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
  };
}

/** Helper: get current user's email from local storage. */
function _getUserEmail() {
  try {
    const user = JSON.parse(localStorage.getItem('cato_user') || '{}');
    return user.email || '';
  } catch { return ''; }
}

// --- Access Grants ---

/* Record that the intake form turned a client away at its own validation.
   Both dead-ends return before any network call, so before this a stuck client
   left no trace at all: Bogusia Wardein signed in on 2026-09-14 and 2026-09-15,
   made no POST on either day, and sat with nothing for ten days while every
   audit read her as someone who could not be bothered.

   Fire and forget. It must never block, never throw, and never delay the form
   it watches — the client is already stuck when this runs. `typed` is the
   point: it records the place Places would not resolve. */
function reportIntakeBlocked(product, gate, typed) {
  try {
    fetch(`${API_BASE}/v2/api/intake-blocked`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ..._authHeaders() },
      body: JSON.stringify({ product: product, gate: gate, typed: typed || '' }),
      keepalive: true,
    }).catch(function () {});
  } catch (e) { /* never let the beacon break the form */ }
}


async function getBlueprintGrant() {
  const res = await fetch(`${API_BASE}/v2/api/grants/blueprint`, { headers: _authHeaders() });
  if (!res.ok) return null;
  const { data } = await res.json();
  return data;
}

// The transits product is twelve months delivered as four quarterly readings,
// each with its own grant row and its own intake form. quarter_opener.py on the
// server writes the next row only when that quarter comes due, so the NEWEST
// row is always the one she is being asked about.
const TRANSIT_QUARTERS = ['transit_reading', 'transit_q2', 'transit_q3', 'transit_q4'];

/**
 * Her ACTIVE transits quarter, or null when she has bought no transits.
 *
 * Every caller of this used to get transit_reading and nothing else, which was
 * right while a purchase was one reading. It is not any more: a client in month
 * seven would have been shown quarter 1, finished and downloaded, while the
 * quarter 3 form she was emailed about sat invisible.
 *
 * The row is returned unchanged, so transitState(), the dashboard tile and the
 * sell-a-transits-reading check all keep working on it as they are. `product`
 * on the row names the quarter, and `_quarter` is its number for copy.
 */
async function getTransitGrant() {
  const res = await fetch(`${API_BASE}/v2/api/grants`, { headers: _authHeaders() });
  if (!res.ok) return null;
  const { data } = await res.json();
  var mine = (data || []).filter(function (g) {
    return TRANSIT_QUARTERS.indexOf(g.product) !== -1;
  });
  if (!mine.length) return null;
  mine.sort(function (a, b) {
    return TRANSIT_QUARTERS.indexOf(a.product) - TRANSIT_QUARTERS.indexOf(b.product);
  });
  var active = mine[mine.length - 1];
  active._quarter = TRANSIT_QUARTERS.indexOf(active.product) + 1;
  return active;
}

async function getNumerologyGrant() {
  const res = await fetch(`${API_BASE}/v2/api/grants/numerology`, { headers: _authHeaders() });
  if (!res.ok) return null;
  const { data } = await res.json();
  return data;
}

async function getAstrocartographyGrant() {
  const res = await fetch(`${API_BASE}/v2/api/grants/astrocartography`, { headers: _authHeaders() });
  if (!res.ok) return null;
  const { data } = await res.json();
  return data;
}

async function getCosmicProfileGrant() {
  const res = await fetch(`${API_BASE}/v2/api/grants/cosmic_profile`, { headers: _authHeaders() });
  if (!res.ok) return null;
  const { data } = await res.json();
  return data;
}

// --- Profile ---

async function getProfile() {
  const res = await fetch(`${API_BASE}/v2/api/profile`, { headers: _authHeaders() });
  if (!res.ok) return null;
  const { data } = await res.json();
  return data;
}

// --- Intake Submissions ---

/**
 * Trigger a generation pipeline and decide whether the server actually took the job.
 *
 * /blueprint-portal and its three siblings answer HTTP 200 with
 * {"status":"rejected","reason":...} when the Google Places check fails closed,
 * and 200 with {"status":"ignored","reason":...} when the duplicate guard
 * refuses. This call used to be `.catch(err => console.error(...))`, so a
 * rejection body reached nobody: the browser showed the success screen and no
 * reading was ever generated. Halie Devlin sat on that screen for 19 hours
 * (2026-09-09), and could not resubmit because intake_submitted_at had already
 * been stamped.
 *
 * Only {"status":"accepted"} counts as success. A non-OK HTTP status, an
 * unparseable body, a missing or different status field, and a network failure
 * are all failures, and the reason travels back to the client.
 */
/**
 * Turn whatever the API refused with into something a client can read.
 *
 * The pipeline's refusal codes are internal: "already_generated",
 * "already_in_progress". On 2026-09-17 the portal printed "already_generated"
 * straight onto Michelle van Dijk's screen, and she read it as her reading
 * being finished and hidden from her.
 *
 * The rule, not a list: a reason that is a bare snake_case token is internal
 * and never shown. A reason that reads as a sentence is already client-safe —
 * the location checks in geocode_validator.py return real sentences — so it
 * passes through. Unknown codes fall back to the generic line and are logged
 * for us, not for her.
 */
var PIPELINE_REASON_TEXT = {
  already_generated:
    "Your reading has already been prepared, so there is nothing more to submit. " +
    "Cato reviews every reading before it is released, and you will get an email the moment yours is ready.",
  already_in_progress:
    "Your reading is being prepared right now. There is no need to submit again — " +
    "you will get an email as soon as it is ready.",
  already_submitted:
    "Your details are already in and your reading is on its way. Cato reviews every reading " +
    "before it is released, and you will get an email the moment yours is ready.",
};
var PIPELINE_GENERIC =
  "We couldn't start your reading just now. Please try again in a few minutes, " +
  "and if it keeps happening reply to your welcome email.";

function _clientMessage(reason) {
  if (!reason || typeof reason !== 'string') return PIPELINE_GENERIC;
  if (PIPELINE_REASON_TEXT[reason]) return PIPELINE_REASON_TEXT[reason];
  if (/^[a-z0-9]+(_[a-z0-9]+)*$/.test(reason.trim())) {
    console.error('Unmapped internal reason code, showing the generic message:', reason);
    return PIPELINE_GENERIC;
  }
  return reason;
}

async function _triggerPipeline(url, fields) {
  var res, text;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
    });
    text = await res.text();
  } catch (err) {
    console.error('Pipeline trigger failed to reach the server:', url, err);
    return "We couldn't reach the server to start your reading. Check your connection and try again.";
  }

  var data = null;
  try { data = JSON.parse(text); } catch (e) { /* handled below */ }

  if (data && data.status === 'accepted') return null;

  console.error('Pipeline refused the job:', url, 'http=' + res.status, text.slice(0, 500));
  return _clientMessage(data && data.reason);
}

/**
 * Stamp intake_submitted_at, AFTER the pipeline has accepted the job.
 *
 * Never fatal. Once the server is generating, telling the client her submission
 * failed is the same lie in the other direction: she would retry, hit the
 * duplicate guard, and read "already_in_progress" as an error. A missing stamp
 * is visible to the stranded sweeper; a false failure is not.
 */
// intake_submitted_at is stamped server-side by webhook_server._claim_intake_slot()
// at the moment the pipeline accepts the job. It used to be a fire-and-forget POST
// from here, which is lost if the tab closes between the trigger and this call.

async function submitIntake(userId, fields) {
  var _dobErr = dobError(fields.dob);
  if (_dobErr) return { error: _dobErr };
  // No client-side duplicate check: it was advisory, and an advisory check is the
  // shape that let a second submission through. webhook_server._claim_generation()
  // refuses durably from the grant's own intake_submitted_at.

  // 1. Ask the server to take the job FIRST. A refusal is then one round trip away
  // and nothing has been written yet: a rejected submission no longer mutates the
  // profile row, and the client sees the reason immediately.
  const trigErr = await _triggerPipeline(`${API_BASE}/blueprint-portal`, fields);
  if (trigErr) return { error: trigErr };

  // 2. Accepted. Save the profile. intake_submitted_at is already stamped server-side.
  const profileRes = await fetch(`${API_BASE}/v2/api/profile`, {
    method: 'POST',
    headers: _authHeaders(),
    body: JSON.stringify({
      full_name: fields.full_name,
      dob: fields.dob,
      tob: fields.tob || null,
      // Defence in depth on the coordinates. webhook_server._persist_birth_coords()
      // is the primary writer and now upserts, but sending place_id here means the
      // profile row carries the verified location even if that path never runs.
      place_id: fields.place_id,
      city: fields.city,
      country: fields.country,
      business_context: fields.business_context,
      niche: fields.niche,
      clarity: fields.clarity,
    }),
  });
  if (!profileRes.ok) {
    // The reading is generating from the payload it already has, so this is not a
    // failure for her: never turn an accepted job into an error on screen.
    console.error('Profile save failed after the pipeline accepted', profileRes.status);
  }


  return {};
}

async function submitTransitIntake(userId, fields) {
  var _dobErr = dobError(fields.dob);
  if (_dobErr) return { error: _dobErr };
  // No client-side duplicate check: it was advisory, and an advisory check is the
  // shape that let a second submission through. webhook_server._claim_generation()
  // refuses durably from the grant's own intake_submitted_at.

  const profile = await getProfile();
  const profileData = {
    full_name: fields.full_name,
    dob: fields.dob,
    tob: fields.tob || null,
    city: fields.city,
    country: fields.country,
  };
  if (!profile || !profile.submitted_at) {
    profileData.business_context = fields.business_niche;
    profileData.niche = fields.planned_launches;
    profileData.clarity = fields.clarity;
  }

  // Ask the server to take the job FIRST: a refusal is one round trip away and
  // nothing has been written yet.
  const trigErr = await _triggerPipeline(`${API_BASE}/transit-portal`, fields);
  if (trigErr) return { error: trigErr };

  // Accepted. Save the profile; intake_submitted_at is already stamped server-side.
  const profileRes = await fetch(`${API_BASE}/v2/api/profile`, {
    method: 'POST',
    headers: _authHeaders(),
    body: JSON.stringify(profileData),
  });
  if (!profileRes.ok) {
    console.error('Profile save failed after the pipeline accepted', profileRes.status);
  }


  return {};
}

async function submitAstrocartographyIntake(userId, fields) {
  var _dobErr = dobError(fields.dob);
  if (_dobErr) return { error: _dobErr };
  // No client-side duplicate check: it was advisory, and an advisory check is the
  // shape that let a second submission through. webhook_server._claim_generation()
  // refuses durably from the grant's own intake_submitted_at.

  const profile = await getProfile();
  const profileData = {
    full_name: fields.full_name,
    dob: fields.dob,
    tob: fields.tob || null,
    city: fields.city,
    country: fields.country,
  };
  if (!profile || !profile.submitted_at) {
    profileData.business_context = fields.career_context;
  }

  // Ask the server to take the job FIRST: a refusal is one round trip away and
  // nothing has been written yet.
  const trigErr = await _triggerPipeline(`${API_BASE}/astrocartography-portal`, fields);
  if (trigErr) return { error: trigErr };

  // Accepted. Save the profile; intake_submitted_at is already stamped server-side.
  const profileRes = await fetch(`${API_BASE}/v2/api/profile`, {
    method: 'POST',
    headers: _authHeaders(),
    body: JSON.stringify(profileData),
  });
  if (!profileRes.ok) {
    console.error('Profile save failed after the pipeline accepted', profileRes.status);
  }


  return {};
}

// --- Cosmic Profile / Natal Chart ---

async function getNatalChart() {
  const res = await fetch(`${API_BASE}/v2/api/natal-chart`, { headers: _authHeaders() });
  if (!res.ok) return null;
  const { data } = await res.json();
  return data;
}

/**
 * Numerology intake: full name, date of birth, and the same three business
 * questions the Blueprint asks (business_context, niche, clarity). The reading
 * is written against them.
 *
 * Profile write, fill-only-empty (Richard, 2026-09-21): the business answers
 * go to profiles for the audience data, but a client who already answered them
 * for her Blueprint keeps those answers. POST /profile keeps an existing value
 * only when the incoming one is null (COALESCE(excluded, existing)), so this
 * sends a business field ONLY when the profile has none. Name and date of birth
 * are sent as the profile already has them, or from the form when it has none,
 * because the endpoint rejects a missing date of birth. Birth time, city and
 * place are never sent from here: numerology does not collect them, and null
 * leaves the astrology values untouched.
 */
async function submitNumerologyIntake(userId, fields) {
  var _dobErr = dobError(fields.dob);
  if (_dobErr) return { error: _dobErr };

  // Ask the server to take the job FIRST, as the other intakes do: a refusal is
  // one round trip away and nothing has been written yet.
  const trigErr = await _triggerPipeline(`${API_BASE}/numerology-portal`, fields);
  if (trigErr) return { error: trigErr };

  const profile = await getProfile();
  const has = function (k) { return !!(profile && profile[k] && String(profile[k]).trim()); };
  const profileData = {
    full_name: has('full_name') ? profile.full_name : fields.full_name,
    dob: has('dob') ? profile.dob : fields.dob,
  };
  ['business_context', 'niche', 'clarity'].forEach(function (k) {
    if (!has(k) && fields[k]) profileData[k] = fields[k];
  });

  const profileRes = await fetch(`${API_BASE}/v2/api/profile`, {
    method: 'POST',
    headers: _authHeaders(),
    body: JSON.stringify(profileData),
  });
  if (!profileRes.ok) {
    // The reading is generating from the payload it already has, so this is not a
    // failure for her: never turn an accepted job into an error on screen.
    console.error('Profile save failed after the pipeline accepted', profileRes.status);
  }

  return {};
}

async function submitCosmicProfileIntake(userId, fields) {
  var _dobErr = dobError(fields.dob);
  if (_dobErr) return { error: _dobErr };
  const profileRes = await fetch(`${API_BASE}/v2/api/profile`, {
    method: 'POST',
    headers: _authHeaders(),
    body: JSON.stringify({
      full_name: fields.full_name,
      dob: fields.dob,
      tob: fields.tob || null,
      // place_id was collected by the form and then dropped here. The server
      // only runs the Places gate `if place_id`, so for this product it never
      // ran: no birth_lat/birth_lon were stored and the chart re-geocoded the
      // city string through Nominatim. That is the 2026-08-29 incident, where
      // "City of Atwater" resolved to a street in Detroit, 3229 km away.
      // Forwarding it makes this intake behave like the blueprint intake.
      place_id: fields.place_id,
      city: fields.city,
      country: fields.country,
      hopes: fields.hopes || null,
    }),
  });
  if (!profileRes.ok) {
    const err = await profileRes.json().catch(() => ({}));
    return { error: err.detail || 'Profile save failed' };
  }

  const chartRes = await fetch(`${API_BASE}/v2/api/compute-chart`, {
    method: 'POST',
    headers: _authHeaders(),
    body: JSON.stringify({
      full_name: fields.full_name,
      dob: fields.dob,
      // No midnight fallback. Cosmic Profile builds a chart, so a blank birth
      // time must fail rather than silently become 00:00 (2026-09-23).
      tob: fields.tob,
      city: fields.city,
      country: fields.country,
    }),
  });
  if (!chartRes.ok) {
    const err = await chartRes.json().catch(() => ({}));
    return { error: err.detail || 'Failed to compute chart' };
  }

  return {};
}
